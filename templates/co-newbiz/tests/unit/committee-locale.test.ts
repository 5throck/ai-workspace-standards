// Committee locale end to end (ADR-0230 / design 2026-12-16-llm-output-locale
// §4.3 Q4, §7.3-§7.6, §8, §12 row 12): a turn meeting captures the
// convener's locale on process_run.meta_json, renders every prompt on that
// locale, writes localized_content source rows in the SAME transaction as the
// minutes, enqueues eager localization, and serves the minutes overlay with
// fallback/provenance metadata (legacy drafts keep their history and get a
// badge + regenerate action).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-committee-locale.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
const PREV_PROVIDER = process.env.CO_NEWBIZ_LLM_PROVIDER;
const PREV_ENGINE = process.env.CO_NEWBIZ_COMMITTEE_ENGINE;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { deterministicCallAgent } = await import("../../app/web-next/lib/committee-agents.ts");
const session = await import("../../app/web-next/lib/committee-session.ts");
const turns = await import("../../app/web-next/lib/committee-turns.ts");
const chair = await import("../../app/web-next/lib/committee-chair.ts");
const scorecard = await import("../../app/web-next/lib/committee-scorecard.ts");
const manifest = await import("../../app/web-next/lib/localization/manifest.ts");
const sourceWrites = await import("../../app/web-next/lib/localization/source-writes.ts");
const read = await import("../../app/web-next/lib/localization/read.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

import type { CallTurn } from "../../app/web-next/lib/committee-turns.ts";

const NOW = new Date().toISOString();
const COMMITTEE = "group-ic-committee";
const CHAIR = session.getCommittee(COMMITTEE)!.chair;
let cookie = "";
let seq = 0;

beforeAll(async () => {
  await createUser(db, {
    userId: "loc-analyst",
    role: "analyst",
    password: testPassword("loc-analyst-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "loc-analyst", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "loc-analyst", password: testPassword("loc-analyst-12345") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  if (PREV_PROVIDER === undefined) delete process.env.CO_NEWBIZ_LLM_PROVIDER;
  else process.env.CO_NEWBIZ_LLM_PROVIDER = PREV_PROVIDER;
  if (PREV_ENGINE === undefined) delete process.env.CO_NEWBIZ_COMMITTEE_ENGINE;
  else process.env.CO_NEWBIZ_COMMITTEE_ENGINE = PREV_ENGINE;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function createOpportunity(): string {
  const oppId = `opp-loc-${++seq}`;
  db.run("INSERT INTO opportunity (id, name, created_by, created_at) VALUES (?,?,?,?)", [
    oppId,
    `L${seq}`,
    "loc-analyst",
    NOW,
  ]);
  return oppId;
}

function localRows(sessionId: string) {
  return db
    .query(
      "SELECT * FROM localized_content WHERE entity_type = 'committee_minutes' AND entity_id = ? ORDER BY field_path, locale",
    )
    .all(sessionId) as Array<{
    id: string;
    field_path: string;
    locale: string;
    content: string;
    is_source: number;
    provenance: string;
    status: string;
    source_hash: string;
    content_hash: string;
    prompt_key: string | null;
    created_by: string;
    created_at: string;
    superseded_at: string | null;
  }>;
}

describe("committee session on the convener locale", () => {
  let oppId = "";
  let sessionId = "";
  const captured: Array<{ outputLocale?: string; system?: string; kind?: string }> = [];

  beforeAll(async () => {
    oppId = createOpportunity();
    const created = session.createCommitteeSession(
      { entityType: "opportunity", entityId: oppId },
      {
        committeeKey: COMMITTEE,
        decisionMode: "agent_team",
        gate: "group_ic",
        engine: "turns",
        actor: "loc-analyst",
        source: "web",
        outputLocale: "en",
        callAgent: deterministicCallAgent(),
      },
    );
    sessionId = created.sessionId;
    const meta = JSON.parse(
      (db.query("SELECT meta_json FROM process_run WHERE id = ?").get(sessionId) as { meta_json: string }).meta_json,
    ) as { outputLocale?: string; agenda?: Array<{ id: string; title: string }> };
    expect(meta.outputLocale).toBe("en");
    // deterministic agenda in the session locale (no LLM configured)
    session.patchMeta(sessionId, {
      agenda: [
        { id: "I1", title: "Debt structure" },
        { id: "I2", title: "Hiring plan" },
      ],
    });
    const base = turns.deterministicTurnCaller();
    const capture: CallTurn = async (req) => {
      captured.push({
        outputLocale: req.outputLocale,
        system: req.rendered?.messages.find((m) => m.role === "system")?.content,
        kind: req.kind,
      });
      return base(req);
    };
    await session.runCommitteeSession(sessionId, { callTurn: capture });
  });

  test("every turn/consensus/vote LLM request carries the session locale and rendered English directive", () => {
    expect(captured.length).toBeGreaterThan(0);
    for (const c of captured) {
      expect(c.outputLocale).toBe("en");
      expect(c.system).toContain("Write every narrative value in English");
      expect(c.system).toContain(
        c.kind === "consensus"
          ? "You are the committee chair (recorder pattern)"
          : "You are one seat in a live committee meeting",
      );
    }
  });

  test("minutes are stored in the session locale and the deterministic prose renders in English catalogs", () => {
    const meta = session.getCommitteeSession(sessionId)!;
    expect(meta.minutesDraft).not.toBeNull();
    const md = scorecard.buildCommitteeMinutes(db, sessionId, "en")!;
    expect(md).toContain("# Committee minutes —");
    expect(md).toContain("## Open items");
    expect(md).toContain("## Appendix A — full transcript");
    // deterministic turn label in English
    const records = turns.loadTurnRecords(sessionId);
    expect(records.length).toBeGreaterThan(0);
    const transcript = session.getCommitteeSession(sessionId, { locale: "en" })!;
    expect(transcript.turns.every((t) => !t.utteranceMd.includes("payload.committee"))).toBe(true);
    expect(transcript.turns.some((t) => t.utteranceMd.startsWith("Issue 1/2"))).toBe(true);
  });

  test("manifest declares committee_minutes narrative pointers and excludes verbatim quotes", () => {
    const m = manifest.manifestFor("committee_minutes")!;
    expect(m.storage).toBe("inline");
    expect(m.narrativeFields).toContain("/agenda/*/title");
    expect(m.narrativeFields.some((p) => /excerpt/.test(p) || /quote/.test(p))).toBe(false);
    expect(m.narrativeFields.some((p) => /votes/.test(p) || /consensus/.test(p))).toBe(false);
    const payload = { agenda: [{ title: "T" }], minutesDraft: { json: { open_items: [{ text: "Open" }] } } };
    expect(
      manifest
        .localizedFields("committee_minutes", payload)
        .map((f) => f.path)
        .sort(),
    ).toEqual(["/agenda/0/title", "/minutesDraft/json/open_items/0/text"]);
  });

  test("source rows are written in the same transaction with locale/creator/hashes and narrative-only fields", () => {
    const rows = localRows(sessionId);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.locale).toBe("en");
      expect(r.is_source).toBe(1);
      expect(r.provenance).toBe("generated");
      expect(r.status).toBe("fresh");
      expect(r.created_by).toBe("loc-analyst");
      expect(r.superseded_at).toBeNull();
      expect(r.content_hash).toBe(sourceWrites.sha256Hex(r.content));
      expect(r.source_hash).toBe(r.content_hash);
      expect(r.prompt_key).not.toBeNull();
    }
    const paths = rows.map((r) => r.field_path);
    expect(paths).toContain("/agenda/0/title");
    expect(paths).toContain("/agenda/1/title");
    expect(paths.some((p) => p.includes("/open_items/"))).toBe(true);
    expect(paths.some((p) => p.includes("excerpt") || p.includes("consensus") || p.includes("votes"))).toBe(false);
  });

  test("source writes enqueue no automatic localization job (request-only policy)", () => {
    const jobs = db.query("SELECT * FROM execution_job WHERE kind = 'localize_artifact'").all();
    expect(jobs.length).toBe(0);
  });

  test("a failed source-row write rolls back the process_run meta update in regenerate", async () => {
    const beforeMeta = (
      db.query("SELECT meta_json FROM process_run WHERE id = ?").get(sessionId) as { meta_json: string }
    ).meta_json;
    const beforeRows = localRows(sessionId).map((r) => r.id);
    db.run(
      `CREATE TRIGGER fail_loc_insert BEFORE INSERT ON localized_content
       BEGIN SELECT RAISE(ABORT, 'simulated localized_content failure'); END;`,
    );
    let threw = false;
    try {
      await session.regenerateCommitteeMinutes(sessionId, "loc-analyst");
    } catch (err) {
      threw = String(err).includes("simulated localized_content failure");
    }
    db.run("DROP TRIGGER IF EXISTS fail_loc_insert");
    expect(threw).toBe(true);
    const afterMeta = (
      db.query("SELECT meta_json FROM process_run WHERE id = ?").get(sessionId) as { meta_json: string }
    ).meta_json;
    expect(afterMeta).toBe(beforeMeta);
    expect(localRows(sessionId).map((r) => r.id)).toEqual(beforeRows);
  });

  test("read path overlays translations, marks fallback/provenance and GET accepts ?locale=", async () => {
    const rows = localRows(sessionId);
    const openPath = rows.find((r) => r.field_path.startsWith("/minutesDraft/json/open_items/"))!.field_path;
    const source = rows.find((r) => r.field_path === openPath)!;
    const translated = "KOREAN TRANSLATION OF THE OPEN ITEM";
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,?,NULL,'localization-job',?,NULL,NULL)`,
      [
        "tr-open-item",
        "committee_minutes",
        sessionId,
        openPath,
        "ko",
        translated,
        source.content_hash,
        sourceWrites.sha256Hex(translated),
        source.prompt_key,
        now,
      ],
    );
    const koPayload = scorecard.buildCommitteeMinutesJson(db, sessionId, "ko")!;
    const resolved = read.resolveLocalized("committee_minutes", sessionId, "ko");
    const res = resolved.get(openPath)!;
    expect(res.text).toBe(translated);
    expect(res.provenance).toBe("machine_translated");
    expect(res.isFallback).toBe(false);
    const meta = (koPayload as unknown as { _localization: Record<string, unknown> })._localization as {
      requested: string;
      served: Record<string, string>;
      fallbacks: string[];
      provenance: Record<string, string>;
    };
    expect(meta.requested).toBe("ko");
    expect(meta.served[openPath]).toBe("ko");
    expect(meta.provenance[openPath]).toBe("machine_translated");
    // another path with no ko row falls back to the English source
    const otherPath = rows.find((r) => r.field_path === "/agenda/0/title")!.field_path;
    expect(meta.fallbacks).toContain(otherPath);
    expect(meta.served[otherPath]).toBe("en");
    expect((koPayload as unknown as { legacyMinutes: boolean }).legacyMinutes).toBe(false);

    // API route honours ?locale= explicitly
    const api = await nextRequest(
      `/api/opportunities/${oppId}/committee-sessions/${sessionId}/minutes?format=json&locale=ko`,
      { headers: { cookie } },
    );
    expect(api.status).toBe(200);
    const body = (await api.json()) as { data: Record<string, unknown> };
    const loc = body.data._localization as { requested: string; fallbacks: string[] };
    expect(loc.requested).toBe("ko");
    expect(loc.fallbacks.length).toBeGreaterThan(0);

    const md = scorecard.buildCommitteeMinutes(db, sessionId, "ko")!;
    expect(md).toContain(translated);
    expect(md).toContain("## 참석 위원");
  });

  test("transcript read path overlays agenda/minutes and renders deterministic turns in the requested locale", async () => {
    const api = await nextRequest(`/api/opportunities/${oppId}/committee-sessions/${sessionId}?locale=en`, {
      headers: { cookie },
    });
    expect(api.status).toBe(200);
    const data = ((await api.json()) as { data: Record<string, unknown> }).data;
    expect(data.sessionId).toBe(sessionId);
    expect((data._localization as { requested: string }).requested).toBe("en");
    expect((data.agenda as Array<{ title: string }>)[0]!.title).toBe("Debt structure");
    const turnsList = data.turns as Array<{ utteranceMd: string }>;
    expect(turnsList.some((t) => t.utteranceMd.startsWith("Issue 1/2"))).toBe(true);
  });
});

describe("legacy stored minutes and UI badges", () => {
  let legacyId = "";
  let legacyMetaJson = "";

  beforeAll(() => {
    legacyId = "legacy-committee-session-1";
    legacyMetaJson = JSON.stringify({
      committee_key: COMMITTEE,
      decision_mode: "agent_team",
      outputLocale: "en",
      engine: "turns",
      gate: "group_ic",
      synthesized: true,
      agenda: [{ id: "I1", title: "레거시 안건" }],
      minutes_draft: {
        json: {
          agenda: [{ id: "I1", title: "레거시 안건" }],
          discussion: [
            {
              issue_id: "I1",
              exchanges: [{ seat: "risk-officer", act: "rebut", summary: "레거시 요약", position_ref: "p1" }],
              resolution: "unresolved",
            },
          ],
          agreements: [],
          open_questions: [],
          action_items: [],
        },
        fallback: true,
        prompt_version: "committee.minutes@2",
        input_hash: "legacy-hash",
        created_at: NOW,
      },
    });
    db.run(
      `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, meta_json)
       VALUES (?,?,?,NULL,?,?,?,?,?,?,?)`,
      [
        legacyId,
        "opportunity",
        `opp-legacy-${++seq}`,
        "test-spec",
        "group_ic",
        "done",
        "web",
        "loc-analyst",
        NOW,
        legacyMetaJson,
      ],
    );
  });

  test("legacy minutes are served as stored with ko source hint, badges and no rewrite of history", async () => {
    const before = (db.query("SELECT meta_json FROM process_run WHERE id = ?").get(legacyId) as { meta_json: string })
      .meta_json;
    const payload = scorecard.buildCommitteeMinutesJson(db, legacyId, "en")!;
    expect((payload as unknown as { legacyMinutes: boolean }).legacyMinutes).toBe(true);
    const meta = (
      payload as unknown as {
        _localization: { requested: string; fallbacks: string[]; served: Record<string, string> };
      }
    )._localization;
    expect(meta.requested).toBe("en");
    expect(meta.fallbacks.length).toBeGreaterThan(0);
    expect(Object.values(meta.served)).toContain("ko");
    expect((payload as unknown as { legacyProse: { language: string } }).legacyProse.language).toBe("ko");
    const md = scorecard.buildCommitteeMinutes(db, legacyId, "en")!;
    expect(md).toContain("Committee minutes");
    expect(md).toContain("레거시 요약"); // stored narrative kept as is
    expect(localRows(legacyId)).toHaveLength(0); // read never writes source rows
    const after = (db.query("SELECT meta_json FROM process_run WHERE id = ?").get(legacyId) as { meta_json: string })
      .meta_json;
    expect(after).toBe(before);
  });

  test("UI CommitteeLocaleStatus renders fallback/machine badges and legacy badge with regenerate action", async () => {
    const WEB = "../../app/web-next";
    const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
      renderToStaticMarkup: (el: unknown) => string;
    };
    const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
      createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
    };
    const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
      NextIntlClientProvider: unknown;
    };
    const { CommitteeLocaleStatus } = await import(`${WEB}/components/CommitteeLocaleStatus.tsx`);
    const ko = JSON.parse(readFileSync("app/web-next/locales/ko.json", "utf8"));
    const en = JSON.parse(readFileSync("app/web-next/locales/en.json", "utf8"));
    const render = (el: unknown, locale: "ko" | "en", messages: unknown) =>
      renderToStaticMarkup(
        createElement(NextIntlClientProvider, { locale, messages, now: new Date(), timeZone: "Asia/Seoul" }, el),
      );
    const legacy = render(
      createElement(CommitteeLocaleStatus, {
        localization: {
          requested: "en",
          served: { "/agenda/0/title": "ko" },
          fallbacks: ["/agenda/0/title"],
          stale: [],
          provenance: { "/agenda/0/title": "generated" },
        },
        legacyMinutes: true,
        regenerateUrl: "/api/x/minutes",
      }),
      "en",
      en,
    );
    expect(legacy).toContain("Korean (legacy minutes)");
    expect(legacy).toContain("Regenerate in this language");
    expect(legacy).toContain("Shown in Korean");
    const machine = render(
      createElement(CommitteeLocaleStatus, {
        localization: {
          requested: "ko",
          served: { "/x": "ko" },
          fallbacks: [],
          stale: [],
          provenance: { "/x": "machine_translated" },
        },
      }),
      "ko",
      ko,
    );
    expect(machine).toContain("기계 번역");
    expect(machine).not.toContain("이전 회의록");
  });
});
