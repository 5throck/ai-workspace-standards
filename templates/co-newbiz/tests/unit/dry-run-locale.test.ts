// @version 1.0.0
/**
 * Flow Console dry-run locale / template / compare / pm.flow_suggest (ADR-0230,
 * design 2026-12-16-llm-output-locale §10, §4.2, §5.1-5.3, §6, §12 row 5).
 * Covers outputLocale validation + default viewer locale, templateOverride and
 * user_template variant selection, Hangul override warning + server export
 * block, locale compare pair payload/ledger tags, flow_suggest machine-bar
 * applicability + viewer-locale rationale, and no localized_content writes.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe, beforeEach, afterEach } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-dry-run-locale.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { PM_CATALOG } = await import("../../app/web-next/lib/pm-catalog.generated.ts");
const { PROMPTS, TEMPLATES } = await import("../../app/web-next/lib/prompts.generated.ts");
const { renderPrompt } = await import("../../app/web-next/lib/prompts.ts");
const { completeOrFallback } = await import("../../app/web-next/lib/llm.ts");
const {
  buildExportPackage,
  createDryRunSession,
  defaultCompareLocales,
  executeDryRun,
  suggestDryRunImprovement,
  validateDryRunLocalePair,
  validateImprovementProposal,
} = await import("../../app/web-next/lib/dry-run.ts");

const NOW = new Date().toISOString();
let analystCookie: string;

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

const ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_BASE_URL",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "CO_NEWBIZ_LLM_CAPS",
];
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
let calls: Array<{ url: string; body: Record<string, unknown> }> = [];

function configure(provider: string, model = "test-model") {
  process.env.CO_NEWBIZ_LLM_PROVIDER = provider;
  process.env.CO_NEWBIZ_LLM_API_KEY = "tk-fake";
  process.env.CO_NEWBIZ_LLM_MODEL = model;
  process.env.CO_NEWBIZ_LLM_BASE_URL = "https://llm.test";
  process.env.CO_NEWBIZ_LLM_CAPS = "";
}
function unconfigure() {
  process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
}
function mockReplies(replies: unknown[]) {
  let i = 0;
  globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
    calls.push({ url: String(url), body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}
const openaiText = (text: string, usage: Record<string, unknown> = { prompt_tokens: 50, completion_tokens: 10 }) => ({
  choices: [{ message: { content: text } }],
  usage,
});

function tableCounts(): Map<string, number> {
  const tables = (
    db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{
      name: string;
    }>
  ).map((t) => t.name);
  const out = new Map<string, number>();
  for (const t of tables) out.set(t, (db.query(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c);
  return out;
}

function messagesOf(callIndex: number): Array<{ role: string; content: string }> {
  const body = calls[callIndex]?.body as { messages?: Array<{ role: string; content: string }> } | undefined;
  return body?.messages ?? [];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "alice",
    role: "analyst",
    password: testPassword("alice-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "alice", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("alice", testPassword("alice-12345"));
  unconfigure();
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  calls = [];
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
});

async function errCode(res: Response): Promise<string | undefined> {
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { error?: { code?: string } } | null;
  return body?.error?.code;
}

const VALID_IMPROVED = [
  "# Evidence boundary",
  "Use only the provided evidence.",
  "",
  "# Task",
  "Improve the instruction.",
  "",
  "# Output contract",
  "Return ONE JSON object and nothing else. No prose. No code fences.",
  "",
  "# Language",
  "{{> _shared.language_directive}}",
  "",
  "# Proposal-only disclaimer",
  "This output is a proposal.",
].join("\n");

// ── outputLocale validation / default / persistence ──────────────────────────
describe("dry-run outputLocale (ADR-0230 §10)", () => {
  test("defaults to the registry default, persists a chosen locale, and rejects unsupported codes", () => {
    const def = createDryRunSession({ promptKey: "s2.discover", overrideSystem: "NEW SYSTEM", createdBy: "alice" });
    expect(def.ok).toBe(true);
    if (!def.ok) return;
    expect(def.session.output_locale).toBe("ko");
    expect(def.session.compare_locale).toBeNull();

    const en = createDryRunSession({
      promptKey: "s2.discover",
      overrideSystem: "NEW SYSTEM",
      outputLocale: "en",
      createdBy: "alice",
    });
    expect(en.ok).toBe(true);
    if (!en.ok) return;
    expect(en.session.output_locale).toBe("en");
    expect(en.session.base_system).toContain("Write every narrative value in English.");

    const bad = createDryRunSession({ promptKey: "s2.discover", outputLocale: "zz", createdBy: "alice" });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.code).toBe("invalid_locale");

    expect(validateDryRunLocalePair(["ko", "en"])).toEqual({ ok: true, pair: ["ko", "en"] });
    expect(validateDryRunLocalePair(["ko", "zz"])).toMatchObject({ ok: false, code: "invalid_locale_pair" });
    expect(validateDryRunLocalePair(["ko", "ko"])).toMatchObject({ ok: false, code: "invalid_locale_pair" });
    expect(validateDryRunLocalePair(["ko"])).toMatchObject({ ok: false, code: "invalid_locale_pair" });
    expect(defaultCompareLocales()).toEqual(["ko", "en"]);
  });

  test("execute uses the chosen locale directive and records detail.outputLocale on both ledger rows", async () => {
    const created = createDryRunSession({
      promptKey: "s2.discover",
      overrideSystem: "ENGLISH OVERRIDE",
      outputLocale: "en",
      createdBy: "alice",
    });
    if (!created.ok) throw new Error("create failed");
    configure("openai");
    mockReplies([openaiText("BASE-OUT"), openaiText("OVR-OUT")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.compare).toBeNull();
    expect(r.result.base.locale).toBe("en");
    expect(r.result.override.locale).toBe("en");
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in English.");
    expect(messagesOf(1)[0].content).toBe("ENGLISH OVERRIDE");
    const rows = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
      .all(created.session.id) as Array<{ detail_json: string | null }>;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const detail = JSON.parse(row.detail_json ?? "{}") as Record<string, unknown>;
      expect(detail.outputLocale).toBe("en");
    }
    expect(r.result.session.output_locale).toBe("en");
  });

  test("create route resolves the viewer locale by default and rejects an invalid explicit locale", async () => {
    const headers = { cookie: analystCookie, "accept-language": "en-US,en;q=0.9" };
    const res = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({ promptKey: "s2.discover" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { session: { output_locale: string; compare_locale: string | null } } };
    expect(body.data.session.output_locale).toBe("en");
    expect(body.data.session.compare_locale).toBeNull();

    const bad = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({ promptKey: "s2.discover", outputLocale: "xx" }),
    });
    expect(bad.status).toBe(400);
    expect(await errCode(bad)).toBe("invalid_locale");
  });
});

// ── locale compare mode ──────────────────────────────────────────────────────
describe("locale compare mode (default ko vs en)", () => {
  test("runs the same prompt + input in two locales and tags each ledger row", async () => {
    const created = createDryRunSession({ promptKey: "s2.discover", compareLocales: ["ko", "en"], createdBy: "alice" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.session.output_locale).toBe("ko");
    expect(created.session.compare_locale).toBe("en");
    configure("openai");
    mockReplies([openaiText("KO-OUT"), openaiText("EN-OUT")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.compare).not.toBeNull();
    expect(r.result.compare?.locales).toEqual(["ko", "en"]);
    expect(r.result.compare?.results.map((x) => x.locale)).toEqual(["ko", "en"]);
    expect(r.result.compare?.results.map((x) => x.text)).toEqual(["KO-OUT", "EN-OUT"]);
    expect(r.result.compare?.callIds[0]).toBeTruthy();
    expect(r.result.compare?.callIds[1]).toBeTruthy();
    expect(r.result.compare?.callIds[0]).not.toBe(r.result.compare?.callIds[1]);
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in Korean.");
    expect(messagesOf(1)[0].content).toContain("Write every narrative value in English.");
    expect(messagesOf(0)[1].content).toBe(messagesOf(1)[1].content);
    const rows = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
      .all(created.session.id) as Array<{ detail_json: string | null }>;
    const details = rows.map((row) => JSON.parse(row.detail_json ?? "{}") as Record<string, unknown>);
    expect(details.map((d) => d.outputLocale)).toEqual(["ko", "en"]);
    expect(r.result.session.compare_locale).toBe("en");
    expect(r.result.session.runCount).toBe(1);
    expect(r.result.session.runs[0].baseOutputLocale).toBe("ko");
    expect(r.result.session.runs[0].overrideOutputLocale).toBe("en");
    // templateHash stays the registry SOURCE hash: equal across locales.
    const sourceHash = renderPrompt("s2.discover", { outputLocale: "ko" }).templateHash;
    expect(details[0].templateHash).toBe(sourceHash);
    expect(details[1].templateHash).toBe(sourceHash);
  });

  test("DryRunContext templateOverride replaces the user message and records outputLocale", async () => {
    configure("openai");
    mockReplies([openaiText("OK")]);
    const r = await completeOrFallback(
      [
        { role: "system", content: "SYS" },
        { role: "user", content: "BASE USER" },
      ],
      () => "fb",
      {
        agent: { key: "pm", purpose: "dry-run-context-test" },
        dryRun: { groupId: "dr_ctx_test", templateOverride: "OVERRIDE USER", outputLocale: "en" },
      },
    );
    expect(r.text).toBe("OK");
    expect(messagesOf(0)[1]).toEqual({ role: "user", content: "OVERRIDE USER" });
    const row = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = 'dr_ctx_test' ORDER BY id DESC LIMIT 1")
      .get() as { detail_json: string | null };
    expect((JSON.parse(row.detail_json ?? "{}") as { outputLocale?: string }).outputLocale).toBe("en");
  });

  test("compare mode with an override uses the same effective prompt in both locales", async () => {
    const created = createDryRunSession({
      promptKey: "s2.discover",
      overrideSystem: "SAME OVERRIDE BOTH LOCALES",
      compareLocales: ["ko", "en"],
      createdBy: "alice",
    });
    if (!created.ok) throw new Error("create failed");
    configure("openai");
    mockReplies([openaiText("KO"), openaiText("EN")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(messagesOf(0)[0].content).toBe("SAME OVERRIDE BOTH LOCALES");
    expect(messagesOf(1)[0].content).toBe("SAME OVERRIDE BOTH LOCALES");
    const rows = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
      .all(created.session.id) as Array<{ detail_json: string | null }>;
    expect(rows.map((row) => (JSON.parse(row.detail_json ?? "{}") as { outputLocale?: string }).outputLocale)).toEqual([
      "ko",
      "en",
    ]);
  });

  test("routes accept compare pair (create default and execute override) and reject invalid pairs", async () => {
    const mk = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", compare: true }),
    });
    expect(mk.status).toBe(201);
    const mkBody = (await mk.json()) as {
      data: { session: { id: string; output_locale: string; compare_locale: string | null } };
    };
    expect(mkBody.data.session.output_locale).toBe("ko");
    expect(mkBody.data.session.compare_locale).toBe("en");
    configure("openai");
    mockReplies([openaiText("KO"), openaiText("EN")]);
    const exec = await req(`/api/flows/dry-run/sessions/${mkBody.data.session.id}/execute`, {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ compareLocales: ["ko", "en"] }),
    });
    expect(exec.status).toBe(200);
    const execBody = (await exec.json()) as {
      data: {
        compare: { locales: [string, string]; results: Array<{ callId: string | null; locale: string }> };
        session: { compare_locale: string | null };
      };
    };
    expect(execBody.data.compare.locales).toEqual(["ko", "en"]);
    expect(execBody.data.compare.results.map((r) => r.locale)).toEqual(["ko", "en"]);
    for (const res of execBody.data.compare.results) expect(res.callId).toBeTruthy();
    expect(execBody.data.session.compare_locale).toBe("en");

    const multi = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", overrideSystem: "OVR", outputLocale: "ko" }),
    });
    const multiId = ((await multi.json()) as { data: { session: { id: string } } }).data.session.id;
    const changed = await req(`/api/flows/dry-run/sessions/${multiId}/execute`, {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ compareLocales: ["en", "ko"] }),
    });
    expect(changed.status).toBe(200);
    const changedBody = (await changed.json()) as {
      data: { compare: { locales: [string, string] }; session: { output_locale: string; compare_locale: string } };
    };
    expect(changedBody.data.compare.locales).toEqual(["en", "ko"]);
    expect(changedBody.data.session.output_locale).toBe("en");
    expect(changedBody.data.session.compare_locale).toBe("ko");

    const invalid = await req(`/api/flows/dry-run/sessions/${multiId}/execute`, {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ compareLocales: ["ko", "zz"] }),
    });
    expect(invalid.status).toBe(400);
    expect(await errCode(invalid)).toBe("invalid_locale_pair");
  });
});

// ── template override + user_template variant ────────────────────────────────
describe("user_template variant selection and templateOverride", () => {
  test("selects a user_template as a variant of its parent and overrides its template text", async () => {
    const variantKey = "s3.synergy_ic.test_variant";
    const variantTemplate = "Variant template: {{topic}}";
    const templates = TEMPLATES as unknown as Record<string, unknown>;
    const catalog = PM_CATALOG as unknown as Record<string, Record<string, unknown>>;
    const parentCatalog = catalog["s3.synergy_ic"];
    const baseEntry = (parentCatalog ?? {}) as Record<string, unknown>;
    templates[variantKey] = {
      key: variantKey,
      kind: "user_template",
      parent: "s3.synergy_ic",
      template: variantTemplate,
      params: [{ name: "topic", type: "string", required: true }],
    };
    catalog[variantKey] = { ...baseEntry, promptKey: variantKey };
    try {
      const created = createDryRunSession({
        promptKey: variantKey,
        overrideTemplate: "OVERRIDE USER TEMPLATE",
        outputLocale: "en",
        createdBy: "alice",
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      expect(created.session.base_template).toBe(variantTemplate);
      expect(created.session.purpose).toBe(PROMPTS["s3.synergy_ic"].purpose);
      configure("openai");
      mockReplies([openaiText("BASE"), openaiText("OVERRIDE")]);
      const r = await executeDryRun(created.session.id, { user: "CUSTOM INPUT" });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.result.base.text).toBe("BASE");
      expect(r.result.override.text).toBe("OVERRIDE");
      expect(messagesOf(0)[0].content).toContain("Write every narrative value in English.");
      expect(messagesOf(0)[1].content).toBe("Variant template: CUSTOM INPUT");
      expect(messagesOf(1)[1].content).toBe("OVERRIDE USER TEMPLATE");
      const rows = db
        .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
        .all(created.session.id) as Array<{ detail_json: string | null }>;
      const baseDetail = JSON.parse(rows[0].detail_json ?? "{}") as Record<string, unknown>;
      expect(baseDetail.template).toBe(variantKey);
      expect(baseDetail.outputLocale).toBe("en");
    } finally {
      delete templates[variantKey];
      delete catalog[variantKey];
    }
  });

  test("a real S1 user_template entry is dry-runnable as a variant of its parent (sample params auto-filled)", async () => {
    const variantKey = "s1.sizing_ask_json.value_chain_position";
    expect(Object.keys(TEMPLATES)).toContain(variantKey);
    const created = createDryRunSession({
      promptKey: variantKey,
      overrideTemplate: "OVERRIDE S1 TEMPLATE",
      outputLocale: "en",
      createdBy: "alice",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.session.base_template).toContain("{{relationVocabulary}}");
    expect(created.session.purpose).toBe(PROMPTS["s1.sizing_ask_json"].purpose);
    configure("openai");
    mockReplies([openaiText("BASE"), openaiText("OVERRIDE")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in English.");
    expect(messagesOf(0)[1].content).toContain("Analyze where this industry sits in the value chain");
    expect(messagesOf(0)[1].content).not.toContain("{{");
    expect(messagesOf(1)[1].content).toBe("OVERRIDE S1 TEMPLATE");
    const rows = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
      .all(created.session.id) as Array<{ detail_json: string | null }>;
    const baseDetail = JSON.parse(rows[0].detail_json ?? "{}") as Record<string, unknown>;
    expect(baseDetail.template).toBe(variantKey);
    expect(baseDetail.outputLocale).toBe("en");
  });

  test("real S1 user_template locale compare: same English instruction, ko/en directives and ledger tags", async () => {
    const created = createDryRunSession({
      promptKey: "s1.search_excerpt_extract.anchor_full_text",
      compareLocales: ["ko", "en"],
      createdBy: "alice",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    configure("openai");
    mockReplies([openaiText("KO-OUT"), openaiText("EN-OUT")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in Korean.");
    expect(messagesOf(1)[0].content).toContain("Write every narrative value in English.");
    expect(messagesOf(0)[1].content).toBe(messagesOf(1)[1].content);
    expect(messagesOf(0)[1].content).toContain("Web excerpt quantitative extraction — R2 protocol");
    expect(messagesOf(0)[1].content).not.toContain("{{");
    const rows = db
      .query("SELECT detail_json FROM llm_call_log WHERE dry_run_group_id = ? ORDER BY created_at, id")
      .all(created.session.id) as Array<{ detail_json: string | null }>;
    const details = rows.map((row) => JSON.parse(row.detail_json ?? "{}") as Record<string, unknown>);
    expect(details.map((d) => d.outputLocale)).toEqual(["ko", "en"]);
    expect(details.every((d) => d.template === "s1.search_excerpt_extract.anchor_full_text")).toBe(true);
  });

  test("templateOverride alone satisfies the override requirement; empty template override is rejected", async () => {
    const empty = createDryRunSession({ promptKey: "s2.discover", overrideTemplate: "   ", createdBy: "alice" });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.code).toBe("empty_override_template");

    const created = createDryRunSession({
      promptKey: "s2.discover",
      overrideTemplate: "TEMPLATE ONLY",
      createdBy: "alice",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.session.override_template).toBe("TEMPLATE ONLY");
    configure("openai");
    mockReplies([openaiText("BASE"), openaiText("OVR")]);
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(messagesOf(0)[1].content).toContain("Dry-run sample input");
    expect(messagesOf(1)[1].content).toBe("TEMPLATE ONLY");
  });

  test("create route accepts overrideTemplate and rejects empty template override", async () => {
    const ok = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", overrideTemplate: "ROUTE TEMPLATE" }),
    });
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as { data: { session: { override_template: string | null } } };
    expect(body.data.session.override_template).toBe("ROUTE TEMPLATE");
    const bad = await req("/api/flows/dry-run/sessions", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", overrideTemplate: "" }),
    });
    expect(bad.status).toBe(422);
    expect(await errCode(bad)).toBe("empty_override_template");
  });
});

// ── Hangul warning / export block / no localized rows ───────────────────────
describe("Hangul override warning and server-side export block", () => {
  test("warns on Hangul system/template overrides, allows dry-run execution, blocks export server-side", async () => {
    const created = createDryRunSession({
      promptKey: "s2.discover",
      overrideSystem: "한국어 시스템 오버라이드",
      overrideTemplate: "한국어 템플릿",
      createdBy: "alice",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.session.overrideWarnings.map((w) => w.field).sort()).toEqual(["system", "template"]);
    expect(created.session.overrideWarnings.every((w) => w.code === "hangul_override")).toBe(true);
    expect(created.session.applyBlocked).toBe(true);

    const before = tableCounts();
    unconfigure();
    const r = await executeDryRun(created.session.id);
    expect(r.ok).toBe(true);
    const after = tableCounts();
    for (const [t, c] of before) {
      if (t === "dry_run_session" || t === "llm_call_log") continue;
      expect(after.get(t)).toBe(c);
    }
    expect(after.get("localized_content")).toBe(0);

    const pkg = buildExportPackage(created.session.id);
    expect(pkg.ok).toBe(false);
    if (pkg.ok) return;
    expect(pkg.code).toBe("hangul_override_blocked");
    expect(pkg.reason).toContain("blocked");

    const res = await req(`/api/flows/dry-run/sessions/${created.session.id}/export`, {
      method: "POST",
      headers: { cookie: analystCookie },
    });
    expect(res.status).toBe(422);
    expect(await errCode(res)).toBe("hangul_override_blocked");
  });
});

// ── pm.flow_suggest ──────────────────────────────────────────────────────────
describe("pm.flow_suggest English improvedSystem + viewer-locale rationale", () => {
  test("the prompt source instructs English improvedSystem and viewer-language rationale", () => {
    const system = PROMPTS["pm.flow_suggest"].system;
    expect(system).toContain("improvedSystem is always written in English");
    expect(system).toContain("viewer's language");
    expect(system).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("a failing improvedSystem is returned with violations and applicable=false", async () => {
    configure("openai");
    const missingSection =
      "# Evidence boundary\nUse only the evidence.\n\n# Task\nDo the work.\n\n# Output contract\nReturn ONE JSON object.\n\n# Language\nEnglish.";
    const hangul = VALID_IMPROVED.replace("Improve the instruction.", "한국어 지시");
    mockReplies([
      openaiText(
        JSON.stringify({
          type: "prompt_improvement",
          improvedSystem: missingSection,
          rationale: "Missing disclaimer.",
        }),
      ),
      openaiText(JSON.stringify({ type: "prompt_improvement", improvedSystem: hangul, rationale: "Contains Hangul." })),
    ]);
    const r1 = await suggestDryRunImprovement("s2.discover", {}, { outputLocale: "en" });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.suggestion.available).toBe(true);
    expect(r1.suggestion.proposal?.applicable).toBe(false);
    expect(r1.suggestion.proposal?.violations.some((v) => /missing required section marker/.test(v))).toBe(true);
    expect(r1.suggestion.proposal?.improvedSystem).toBe(missingSection);
    const r2 = await suggestDryRunImprovement("s2.discover", {}, { outputLocale: "en" });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.suggestion.proposal?.applicable).toBe(false);
    expect(r2.suggestion.proposal?.violations.some((v) => /Hangul/.test(v))).toBe(true);
    expect(validateImprovementProposal(hangul).applicable).toBe(false);
    expect(validateImprovementProposal(null).applicable).toBe(false);
  });

  test("a passing improvedSystem passes the shared machine bar and is appliable", async () => {
    configure("openai");
    mockReplies([
      openaiText(
        JSON.stringify({ type: "prompt_improvement", improvedSystem: VALID_IMPROVED, rationale: "Tightened." }),
      ),
    ]);
    const r = await suggestDryRunImprovement("s2.discover", {}, { outputLocale: "en" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.suggestion.available).toBe(true);
    expect(r.suggestion.proposal).toMatchObject({ type: "prompt_improvement", applicable: true, violations: [] });
    expect(validateImprovementProposal(VALID_IMPROVED).applicable).toBe(true);
  });

  test("rationale is requested in the viewer locale, keys/enums stay stable, and ledger tags detail.outputLocale", async () => {
    configure("openai");
    const replies = [
      {
        type: "agent_reassignment",
        rationale: "Korean rationale",
        candidateAgents: [{ key: "risk-officer", rationale: "Korean candidate" }],
      },
      {
        type: "agent_reassignment",
        rationale: "English rationale",
        candidateAgents: [{ key: "financial-analyst", rationale: "English candidate" }],
      },
    ];
    mockReplies([openaiText(JSON.stringify(replies[0])), openaiText(JSON.stringify(replies[1]))]);
    const ko = await suggestDryRunImprovement("s2.discover", {}, { outputLocale: "ko" });
    const en = await suggestDryRunImprovement("s2.discover", {}, { outputLocale: "en" });
    expect(ko.ok && en.ok).toBe(true);
    if (!ko.ok || !en.ok) return;
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in Korean.");
    expect(messagesOf(1)[0].content).toContain("Write every narrative value in English.");
    expect(ko.suggestion.outputLocale).toBe("ko");
    expect(en.suggestion.outputLocale).toBe("en");
    expect(en.suggestion.proposal).toMatchObject({
      type: "agent_reassignment",
      rationale: "English rationale",
      candidateAgents: [{ key: "financial-analyst", rationale: "English candidate" }],
      applicable: true,
      violations: [],
    });
    const ledger = db
      .query(
        "SELECT detail_json, is_dry_run FROM llm_call_log WHERE purpose = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      )
      .get(PM_CATALOG["pm.flow_suggest" as keyof typeof PM_CATALOG].purpose) as {
      detail_json: string | null;
      is_dry_run: number;
    };
    expect(ledger.is_dry_run).toBe(0);
    expect((JSON.parse(ledger.detail_json ?? "{}") as { outputLocale?: string }).outputLocale).toBe("en");
  });

  test("suggest route uses the request locale for rationale and validates explicit locale", async () => {
    configure("openai");
    mockReplies([
      openaiText(
        JSON.stringify({ type: "agent_reassignment", rationale: "English route rationale", candidateAgents: [] }),
      ),
    ]);
    const res = await req("/api/flows/dry-run/suggest", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", locale: "en" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { outputLocale: string; proposal: { rationale: string; applicable: boolean; violations: string[] } };
    };
    expect(body.data.outputLocale).toBe("en");
    expect(body.data.proposal.rationale).toBe("English route rationale");
    expect(messagesOf(0)[0].content).toContain("Write every narrative value in English.");

    const bad = await req("/api/flows/dry-run/suggest", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ promptKey: "s2.discover", locale: "zz" }),
    });
    expect(bad.status).toBe(400);
    expect(await errCode(bad)).toBe("invalid_locale");
  });
});
