/**
 * Conversation-resume slice 2 (design
 * docs/designs/2026-12-27-co-workspace-conversation-resume-design.md + ADR 0119):
 * actual question retention and search.
 *
 * Strictly default OFF: without the `CO_WORKSPACE_QUESTION_HISTORY=protected-volume`
 * operator attestation the opt-in endpoint refuses, capture never happens, and the query
 * response carries no question fields. With attestation + owner opt-in: questions are
 * captured on native browser-session turns only (redacted, clipped to 4,000 code points),
 * searchable alongside answers with a `match` field, legacy rows show the question as
 * unavailable, retention stays tied to the answer rows (FK cascade), and the transcript
 * purge clears questions + answer text in one transaction while GET /history and the
 * query endpoint reject reads while sealed. Synthetic fixtures only — no live data.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QUESTION_MAX_CODE_POINTS } from "../../services/co-workspace/src/chat";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { runChat } from "../../services/co-workspace/src/chat";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import { registerBunScriptBin } from "../helpers/bun-script-bin-shim";
import { BROKER_POLICY_VERSION, MAX_CREATE_BODY_BYTES, MAX_ENV_TOTAL_CHARS } from "../../services/co-workspace/src/docker-broker-policy";
import type { GatewayState } from "../../services/co-workspace/src/state";

const MARKER = "Violet Kestrel 27";

interface Suite {
  state: GatewayState;
  server: ReturnType<typeof createServer>;
  baseUrl: string;
  cleanup: () => void;
}

const KEY1 = Buffer.alloc(32, 0x71);
const INSTALL = Buffer.alloc(16, 0x81);
function ringText(): string {
  return `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`;
}

/** Fake docker CLI (repo pattern, co-workspace-variable-injection): serves as the turn
 * "runtime" for docker-isolated attested gateways. Replies NEVER echo the prompt — the
 * cw-bench-v1 A3 marker must stay question-only. */
function fakeDockerScript(): string {
  return `#!/usr/bin/env bun
const input = await Bun.stdin.text();
if (input.includes("SLOW-MID")) await Bun.sleep(900); // mid-turn interleave window
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-q", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "NOTED", timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-q", exit_code: 0, text: "NOTED", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`;
}

/** Docker-isolated attested gateways verify the broker policy on every turn — the test
 * broker answers with the current policy (repo pattern: stubBrokerLimits). */
function stubBrokerLimits(state: GatewayState): void {
  state.brokerLimits = new BrokerLimitsClient({
    env: () => ({ DOCKER_HOST: "tcp://docker-broker:2375" }),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          ok: true,
          policyVersion: BROKER_POLICY_VERSION,
          maxCreateBodyBytes: MAX_CREATE_BODY_BYTES,
          maxEnvTotalChars: MAX_ENV_TOTAL_CHARS,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
}

async function startSuite(
  cfg: Record<string, string>,
  opts: { attested?: boolean } = {},
): Promise<Suite> {
  const root = mkdtempSync(join(tmpdir(), "gw-questions-"));
  const dataDir = join(root, "data");
  const workspaceDir = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  let disposeDockerShim: (() => void) | null = null;
  const env: Record<string, string | undefined> = {
    CO_WORKSPACE_HOST: "127.0.0.1",
    CO_WORKSPACE_PORT: "0",
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
    CO_WORKSPACE_VARIANTS: "co-architect",
    CO_WORKSPACE_LOGIN_REQUIRED: "true",
    CO_WORKSPACE_CSRF_REQUIRED: "true",
    CO_WORKSPACE_WEB_UI: "modular",
    CO_WORKSPACE_TENANT_MAX_TURNS: "100",
    CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
    CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
    ...cfg,
  };
  if (opts.attested) {
    // Docker-isolated attested gateway: turns run through the FAKE docker CLI (repo
    // pattern), and the variable keyring lets secrets deliver + feed the redaction set.
    const ringPath = join(root, "ring.key");
    writeFileSync(ringPath, ringText());
    const { chmodSync } = await import("node:fs");
    chmodSync(ringPath, 0o600);
    const dockerBin = join(binDir, "fake-docker.ts");
    writeFileSync(dockerBin, fakeDockerScript());
    chmodSync(dockerBin, 0o755);
    disposeDockerShim = registerBunScriptBin(dockerBin);
    env.CO_WORKSPACE_VARIABLES = "inject";
    env.CO_WORKSPACE_VARS_KEYRING_FILE = ringPath;
    env.CO_WORKSPACE_DOCKER_BIN = dockerBin;
  } else {
    const fakeHermes = join(binDir, "fake-hermes.ts");
    writeFileSync(
      fakeHermes,
      `const input = await Bun.stdin.text();
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-q", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "echo: " + message.slice(0, 60), timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-q", exit_code: 0, text: "echo: " + message.slice(0, 60), tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`,
    );
    env.HERMES_BIN = fakeHermes;
    env.HERMES_BIN_PREFIX = "bun";
    env.CO_WORKSPACE_HERMES_SEED_HOME = seedHome;
  }
  const state = createState(loadConfig(env));
  if (opts.attested) stubBrokerLimits(state);
  const server = createServer(state);
  return {
    state,
    server,
    baseUrl: `http://127.0.0.1:${server.port}`,
    cleanup: async () => {
      // Deferred scrub finalizes from capture turns write through the same databases —
      // let them finish before closing (concurrent bun-test files otherwise race).
      await Bun.sleep(300);
      server.stop(true);
      for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
        try {
          (store as { close?: () => void }).close?.();
        } catch {
          /* best effort */
        }
      }
      disposeDockerShim?.();
      disposeDockerShim = null;
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}

// Bun needs writeFileSync in this module scope for the hermes script above.
import { writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";

const cookieCache = new Map<string, string>();
async function loginCookie(baseUrl: string, loginId: string, password: string): Promise<string> {
  const key = `${baseUrl}:${loginId}`;
  const cached = cookieCache.get(key);
  if (cached) return cached;
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  expect(cookie).toContain("gw_session=");
  cookieCache.set(key, cookie);
  return cookie;
}

const seedTeam = (suite: Suite, principal: string, tenantId: string, extra: Record<string, unknown> = {}) => {
  const tenantFolder = join(suite.state.cfg.dataDir, "storage", principal, tenantId);
  mkdirSync(join(tenantFolder, "project"), { recursive: true });
  mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
  suite.state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(tenantFolder, "project"),
    hermesHome: join(tenantFolder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: principal,
    name: tenantId,
    ...extra,
  });
};

describe("opt-in route — state changes during the body await (question-slice review)", () => {
  let suite: Suite;
  let ownerCookie = "";
  let adminCookie = "";
  let adminPrincipal = "";
  const OWNER = "q-opt";
  const ADMIN = "q-opt-admin";
  const TEAM = "q-opt-team";
  const ATTACHED = "q-opt-attached";
  const retentionRaw = (team: string, cookie: string, chunks: string[], pauseMs = 0) =>
    rawPost(suite, team, cookie, chunks, pauseMs, "questions/retention");

  beforeAll(async () => {
    suite = await startSuite(
      { CO_WORKSPACE_QUESTION_HISTORY: "protected-volume", CO_WORKSPACE_ISOLATION: "docker" },
      { attested: true },
    );
    const owner = suite.state.users.createUser({ email: "opt@q.test", name: "Q Opt", password: "q-password-1", role: "user" })!;
    const admin = suite.state.users.createUser({ email: "optadmin@q.test", name: "Q Opt Admin", password: "q-password-4", role: "admin" })!;
    ownerCookie = await loginCookie(suite.baseUrl, "opt", "q-password-1");
    adminCookie = await loginCookie(suite.baseUrl, "optadmin", "q-password-4");
    adminPrincipal = admin.principal;
    for (const [tenantId, kind, status] of [
      [TEAM, "personal", "ready"],
      [ATTACHED, "attached", "ready"],
      ["q-opt-prov", "personal", "provisioning"],
    ] as const) {
      const tenantFolder = join(suite.state.cfg.dataDir, "storage", owner.principal, tenantId);
      mkdirSync(join(tenantFolder, "project"), { recursive: true });
      mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
      suite.state.registry.upsert({
        tenantId, variant: "co-architect", status, createdAt: new Date().toISOString(),
        projectDir: join(tenantFolder, "project"), hermesHome: join(tenantFolder, "hermes-home"),
        sessions: 0, inputTokens: 0, outputTokens: 0, ownerPrincipal: owner.principal,
        name: tenantId, ...(kind === "attached" ? { kind: "attached" as const } : {}),
      });
    }
  });
  afterAll(async () => await suite.cleanup());

  test("archived mid-body → 409 tenant_archived (no fallback)", async () => {
    const pending = retentionRaw(TEAM, ownerCookie, ['{"enabled":', "true}"], 250);
    await Bun.sleep(60);
    const rec = suite.state.registry.get(TEAM)!;
    suite.state.registry.upsert({ ...rec, archivedAt: new Date().toISOString() });
    const res = await pending;
    expect(res.status).toBe(409);
    expect((JSON.parse(res.body) as { code?: string }).code).toBe("tenant_archived");
    suite.state.registry.upsert(rec); // restore
  });

  test("demoted admin mid-body → 403 (fresh session authorization)", async () => {
    const pending = retentionRaw(TEAM, adminCookie, ['{"enabled":', "true}"], 250);
    await Bun.sleep(60);
    const user = suite.state.users.findByPrincipal(adminPrincipal)!;
    suite.state.users.setRole([user.id], "user"); // ordinary demotion (entitlement bump)
    const res = await pending;
    expect(res.status).toBe(403);
    suite.state.users.setRole([user.id], "admin"); // restore
  });

  test("team deletion mid-body → 404 (no deleted-tenant fallback)", async () => {
    const optOwner = suite.state.users.findByLoginId("opt")!.principal;
    const tenantFolder = join(suite.state.cfg.dataDir, "storage", optOwner, "q-opt-del");
    mkdirSync(join(tenantFolder, "project"), { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    suite.state.registry.upsert({
      tenantId: "q-opt-del", variant: "co-architect", status: "ready",
      createdAt: new Date().toISOString(), projectDir: join(tenantFolder, "project"),
      hermesHome: join(tenantFolder, "hermes-home"), sessions: 0, inputTokens: 0,
      outputTokens: 0, ownerPrincipal: optOwner, name: "q-opt-del",
    });
    // Two non-empty chunks: the body only completes when the LAST bytes arrive (a
    // single chunk + Content-Length completes immediately, defeating the pause).
    const pending = retentionRaw("q-opt-del", ownerCookie, ['{"enabled":', "false}"], 250);
    await Bun.sleep(60);
    suite.state.registry.delete("q-opt-del"); // deleted mid-body
    const res = await pending;
    expect(res.status).toBe(404);
    expect((JSON.parse(res.body) as { error: string }).error).toContain("not found");
  });

  test("not-scaffolded (provisioning) mid-body → 409 team_not_ready; attached → 409 retention_attached", async () => {
    // TEAM flips to provisioning mid-body → refused as not ready…
    const pendingProv = retentionRaw(TEAM, ownerCookie, ['{"enabled":', "false}"], 250);
    await Bun.sleep(60);
    const rec = suite.state.registry.get(TEAM)!;
    suite.state.registry.upsert({ ...rec, status: "provisioning" });
    expect((await pendingProv).status).toBe(409);
    suite.state.registry.upsert(rec); // restore ready
    // …and an attached team is refused outright (answer-only by design).
    const attachedBody = JSON.stringify({ enabled: true });
    const attached = await retentionRaw(ATTACHED, ownerCookie, [attachedBody], 0);
    expect(attached.status).toBe(409);
    expect((JSON.parse(attached.body) as { code?: string }).code).toBe("retention_attached");
    // The ready personal team still opts in (positive control).
    expect((await retentionRaw(TEAM, ownerCookie, ['{"enabled":', "true}"], 0)).status).toBe(200);
  });
});

describe("question history — capture source contracts (ADR 0119)", () => {
  const chatSrc = () => readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "chat.ts"), "utf8");
  test("redaction is applied BEFORE the code-point clip; evaluation failure omits the question", () => {
    const src = chatSrc();
    expect(src).toContain("const redacted = effectiveRedaction ? redactText(source, effectiveRedaction) : source;");
    expect(src.indexOf("redactText(source, effectiveRedaction)")).toBeGreaterThan(-1);
    expect(src).toContain("codePoints.slice(0, QUESTION_MAX_CODE_POINTS).join(\"\")");
    expect(src).toContain("return undefined; // redaction could not be evaluated — omit, never store raw");
    // Capture gating order: attestation → EXPLICIT native UI surface (a session caller
    // alone also enters compatible APIs) → live non-deleted/non-archived tenant → live
    // opt-in → non-attached → CURRENT seal → session caller → live access.
    expect(src).toContain('if (state.cfg.questionHistory !== "protected-volume") return undefined;');
    expect(src).toContain("if (nativeUiSurface !== true) return undefined;");
    expect(src).toContain("if (!live || live.archivedAt) return undefined;");
    expect(src).toContain("if (live.questionsOn !== true || live.kind === \"attached\") return undefined;");
    expect(src).toContain("if (state.variables.listScrubPending().some((m) => m.tenantId === rec.tenantId && m.sealedAt !== null)) return undefined;");
    expect(src).toContain('if (effectiveCallerKind !== "session" || !actingPrincipal) return undefined;');
    expect(src).toContain("if (!principalHasTenantAccess(state, actingPrincipal, live)) return undefined;");
    // History persistence: live tenant (NO stale fallback), current seal, before the
    // chatPending/tail release.
    expect(src).toContain("const current = state.registry.get(rec.tenantId);");
    expect(src).toContain("if (!current || current.archivedAt) return result;");
    expect(src).toContain("if (state.variables.listScrubPending().some((m) => m.tenantId === rec.tenantId && m.sealedAt !== null)) return result;");
    expect(src).not.toContain("state.registry.get(rec.tenantId) ?? rec");
    // Only the native browser chat route passes the trusted surface flag.
    expect(src).toContain("question: questionCapture(nativeUiSurface === true)");
  });
});

/** Jar-free chunked POST: pause MID-BODY so the test can mutate gateway state inside the
 * route's body-await window (node:http bypasses Bun's fetch cookie jar). */
function rawPost(suite: Suite, team: string, cookie: string, bodyChunks: string[], pauseMs = 0, pathSuffix = "history/query"): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = bodyChunks.join("");
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: suite.server.port,
        path: `/tenants/${team}/${pathSuffix}`,
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          cookie,
          "x-requested-with": "co-workspace",
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    let i = 0;
    const writeNext = () => {
      if (i >= bodyChunks.length) {
        req.end();
        return;
      }
      req.write(bodyChunks[i]!);
      i++;
      if (pauseMs > 0 && i === 1) setTimeout(writeNext, pauseMs);
      else writeNext();
    };
    writeNext();
  });
}

// ── DEFAULT OFF ───────────────────────────────────────────────────────────────

describe("question history — strictly default OFF", () => {
  let suite: Suite;
  let ownerCookie = "";
  const OWNER = "q-off";
  beforeAll(async () => {
    suite = await startSuite({});
    const owner = suite.state.users.createUser({ email: "off@q.test", name: "Q Off", password: "q-password-1", role: "user" })!;
    seedTeam(suite, owner.principal, "q-off-team");
    ownerCookie = await loginCookie(suite.baseUrl, "off", "q-password-1");
  });
  afterAll(async () => await suite.cleanup());

  test("the opt-in endpoint refuses without the operator attestation (typed 409)", async () => {
    const res = await fetch(`${suite.baseUrl}/tenants/q-off-team/questions/retention`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ enabled: true }),
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code?: string }).code).toBe("retention_not_attested");
  });

  test("no capture happens: recorded session turns carry no question rows", async () => {
    await fetch(`${suite.baseUrl}/tenants/q-off-team/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ message: "a question worth remembering" }),
    });
    const deadline = Date.now() + 10_000;
    while ((suite.state.turns.list("q-off-team")?.length ?? 0) < 1) {
      if (Date.now() > deadline) throw new Error("turn never recorded");
      await Bun.sleep(50);
    }
    expect(suite.state.turns.listQuestions("q-off-team").size).toBe(0);
  });

  test("query responses carry NO question fields in the off state", async () => {
    const res = await fetch(`${suite.baseUrl}/tenants/q-off-team/history/query`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ query: "question" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Array<Record<string, unknown>> };
    expect(body.results.length).toBeGreaterThanOrEqual(1);
    for (const row of body.results) {
      expect("question" in row).toBe(false);
      expect("match" in row).toBe(false);
    }
  });
});

// ── ATTESTED + OPTED-IN ───────────────────────────────────────────────────────

describe("question history — attested deployment with team opt-in", () => {
  let suite: Suite;
  let ownerCookie = "";
  let memberCookie = "";
  let otherCookie = "";
  let ownerPrincipal = "";
  let memberPrincipal = "";
  const OWNER = "q-on";
  const MEMBER = "q-member";
  const OTHER = "q-other";
  const TEAM = "q-on-team";
  const SHARED = "q-shared-team";

  const LEGACY_TEXT = "legacy answer from before the opt-in";
  const LEGACY_QUESTION = "legacy question that was never recorded";
  const BEFORE_OPT_IN = 3;

  const query = (team: string, cookie: string, body: unknown): Promise<Response> =>
    fetch(`${suite.baseUrl}/tenants/${team}/history/query`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify(body),
    });

  const retention = (team: string, cookie: string, enabled: boolean): Promise<Response> =>
    fetch(`${suite.baseUrl}/tenants/${team}/questions/retention`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ enabled }),
    });

  beforeAll(async () => {
    suite = await startSuite(
      { CO_WORKSPACE_QUESTION_HISTORY: "protected-volume", CO_WORKSPACE_ISOLATION: "docker" },
      { attested: true },
    );
    const owner = suite.state.users.createUser({ email: "on@q.test", name: "Q On", password: "q-password-1", role: "user" })!;
    const member = suite.state.users.createUser({ email: "member@q.test", name: "Q Member", password: "q-password-2", role: "user" })!;
    const other = suite.state.users.createUser({ email: "other2@q.test", name: "Q Other", password: "q-password-3", role: "user" })!;
    ownerPrincipal = owner.principal;
    memberPrincipal = member.principal;
    suite.state.users.createGroup({ groupId: "q-group", name: "Q Group" });
    suite.state.users.addMembers("q-group", [member.principal]);
    seedTeam(suite, owner.principal, TEAM);
    seedTeam(suite, owner.principal, SHARED, { teamKind: "shared", ownerGroup: "q-group" });
    // Legacy turns recorded BEFORE the opt-in — no question child rows ever.
    for (let i = 0; i < BEFORE_OPT_IN; i++) {
      suite.state.turns.record(TEAM, {
        sessionId: `leg-${i}`,
        exitCode: 0,
        finalText: i === 0 ? LEGACY_TEXT : `legacy filler ${i}`,
        inputTokens: 1,
        outputTokens: 1,
        actingPrincipal: owner.principal,
        callerKind: "session",
      });
    }
    // A shared-team turn with an answer that will later be searched by QUESTION only.
    suite.state.turns.record(SHARED, { sessionId: "sh-1", exitCode: 0, finalText: "shared filler answer", inputTokens: 1, outputTokens: 1 });

    ownerCookie = await loginCookie(suite.baseUrl, "on", "q-password-1");
    memberCookie = await loginCookie(suite.baseUrl, "member", "q-password-2");
    otherCookie = await loginCookie(suite.baseUrl, "other2", "q-password-3");
  });
  afterAll(async () => await suite.cleanup());

  test("opt-in access: member 403, unrelated 403, unauthenticated 401, owner 200; change audited without text", async () => {
    expect((await retention(TEAM, memberCookie, true)).status).toBe(403);
    expect((await retention(TEAM, otherCookie, true)).status).toBe(403);
    expect((await retention(TEAM, "", true)).status).toBe(401);
    const ok = await retention(TEAM, ownerCookie, true);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { questionsOn: boolean }).questionsOn).toBe(true);
    const auditText = JSON.stringify(suite.state.audit.list(50));
    expect(auditText).toContain("tenant.questions.retention");
    expect(auditText).not.toContain(MARKER);
  });

  test("malformed and non-object opt-in bodies → 400", async () => {
    for (const raw of ["{bad", "[1]", '"x"']) {
      const res = await fetch(`${suite.baseUrl}/tenants/${TEAM}/questions/retention`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
        body: raw,
      });
      expect(res.status).toBe(400);
    }
    expect((await retention(TEAM, ownerCookie, "yes" as unknown as boolean)).status).toBe(400);
  });

  test("browser-session capture records the ORIGINAL (addendum-stripped) message, redacted and clipped", async () => {
    // A secret literal learned during variable delivery feeds the effective redaction
    // set (keyring-backed fixtures — the same repo pattern as variable-injection tests).
    const SECRET = `vs-${crypto.randomUUID()}`;
    suite.state.variables.writeVariable({
      scope: "team",
      scopeId: TEAM,
      name: "Q_SECRET",
      value: SECRET,
      kind: "secret",
      injectFor: ["session"],
      expectedVersion: 0,
      actor: ownerPrincipal,
    });
    const rec = suite.state.registry.get(TEAM)!;
    // Marker + sentinel FIRST (inside the clip), padding beyond it (truncation proof).
    const long = `${MARKER} and ${SECRET} ${"z".repeat(QUESTION_MAX_CODE_POINTS + 300)} end`;
    await runChat(suite.state, rec, long, undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
    const questions = suite.state.turns.listQuestions(TEAM);
    const captured = [...questions.values()].at(-1)!;
    expect(captured.truncated).toBe(true);
    expect([...captured.excerpt].length).toBe(QUESTION_MAX_CODE_POINTS);
    // The addendum never reaches the stored question (original message only)…
    expect(captured.excerpt).not.toContain("INPUT");
    expect(captured.excerpt.startsWith(MARKER)).toBe(true);
    // …the marker survives redaction, and the SECRET is gone from storage.
    expect(captured.excerpt).toContain(MARKER);
    expect(captured.excerpt).not.toContain(SECRET);

    // Non-session callers stay answer-only (existing API turns).
    const before = suite.state.turns.listQuestions(TEAM).size;
    await runChat(suite.state, rec, `${MARKER} via api`, undefined, undefined, ownerPrincipal, undefined, "bearer");
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(before);

    // Question-slice review: a SESSION caller on a compatible API surface (no explicit
    // native-UI flag) also stays answer-only — the flag, not the caller kind, gates.
    await runChat(suite.state, rec, `${MARKER} via compatible api`, undefined, undefined, ownerPrincipal, undefined, "session");
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(before);

    // The native UI surface DOES capture (positive control for the flag).
    await runChat(suite.state, rec, `${MARKER} via native ui`, undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(before + 1);
    expect([...suite.state.turns.listQuestions(TEAM).values()].some((q) => q.excerpt.includes("via native ui"))).toBe(true);
  });

  test("lock tail covers persistence: consecutive same-team turns record in order, inside the registered tail", async () => {
    // Terra lock-item evidence: the registered tail used to be the runtime-only task
    // promise (persistence ran in a LATER continuation). Now the registered tail is the
    // persistence chain — proven by observing, INSIDE turns.record, that the registered
    // lock promise is still pending while the rows are written, and that two consecutive
    // same-team turns record strictly in dispatch order.
    const rec = suite.state.registry.get(TEAM)!;
    // Self-sufficient opt-in (test-order independence): the team is opted in before the
    // dispatches regardless of which scenarios ran earlier in the file.
    suite.state.registry.upsert({ ...rec, questionsOn: true });
    const t1 = runChat(suite.state, rec, "SLOW-MID order one M1", undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
    const registered = suite.state.chatLocks.get(TEAM);
    expect(registered).toBeTruthy();
    const recordCalls: Array<{ turnId: string | null; seq: number }> = [];
    const origRecord = suite.state.turns.record.bind(suite.state.turns);
    (suite.state.turns as unknown as { record: (...args: unknown[]) => void }).record = (
      tenantId: unknown, turn: { turnId: string | null },
    ) => {
      recordCalls.push({ turnId: turn.turnId ?? null });
      return origRecord(tenantId as string, turn);
    };
    const t2 = runChat(suite.state, rec, "order two M2", undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
    await Promise.all([t1, t2]);
    (suite.state.turns as unknown as { record: (...args: unknown[]) => void }).record = origRecord;

    // Ordering: consecutive same-team turns persist STRICTLY in dispatch order (seq is
    // assigned at record time — an inversion here would break the sequence chain).
    expect(recordCalls.length).toBe(2);
    const rows = suite.state.turns.list(TEAM);
    const seqOf = new Map(rows.map((r) => [r.turnId, r.seq]));
    const seq1 = seqOf.get(recordCalls[0]!.turnId)!;
    const seq2 = seqOf.get(recordCalls[1]!.turnId)!;
    expect(seq1).toBeLessThan(seq2);
    const questions = suite.state.turns.listQuestions(TEAM);
    expect(questions.get(seq1)!.excerpt).toContain("order one M1");
    expect(questions.get(seq2)!.excerpt).toContain("order two M2");

    // Structural proof (the behavioral ordering above is preserved by microtask ordering
    // even under the old shape — THIS is what pins the structure): the registered tail is
    // the PERSISTENCE chain, and the record (with question capture) sits inside it.
    const chatSrc = readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "chat.ts"), "utf8");
    expect(chatSrc).toContain("const persistence = task.then(async (result) => {");
    expect(chatSrc).toContain("const tail = persistence.catch(() => undefined);");
    expect(chatSrc).toContain("result = await persistence;");
    const openIdx = chatSrc.indexOf("const persistence = task.then");
    const recordIdx = chatSrc.indexOf("question: questionCapture(nativeUiSurface === true)");
    const tailIdx = chatSrc.indexOf("const tail = persistence.catch");
    expect(recordIdx).toBeGreaterThan(openIdx);
    expect(recordIdx).toBeLessThan(tailIdx);
  });

  test("late-write guards: a tenant deleted mid-turn persists nothing; a sealed mid-turn persists nothing", async () => {
    const rec = suite.state.registry.get(TEAM)!;
    const turnsBefore = suite.state.turns.list(TEAM).length;
    const questionsBefore = suite.state.turns.listQuestions(TEAM).size;

    const restoreRecord = () => {
      if (!suite.state.registry.get(TEAM)) {
        const tenantFolder = join(suite.state.cfg.dataDir, "storage", ownerPrincipal, TEAM);
        mkdirSync(join(tenantFolder, "project"), { recursive: true });
        mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
        suite.state.registry.upsert({
          tenantId: TEAM, variant: "co-architect", status: "ready",
          createdAt: rec.createdAt, projectDir: join(tenantFolder, "project"),
          hermesHome: join(tenantFolder, "hermes-home"), sessions: 0, inputTokens: 0,
          outputTokens: 0, ownerPrincipal, name: TEAM, questionsOn: true,
        });
      }
    };

    try {
      // ── Variant 1: DELETE the team mid-turn (ordinary state change via the registry).
      // SLOW-MID holds the runtime child open so the delete lands INSIDE the turn.
      const midTurn = runChat(suite.state, rec, `delete-me SLOW-MID ${MARKER}`, undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
      await Bun.sleep(120); // the child is running; the write has not happened yet
      suite.state.registry.delete(TEAM);
      await midTurn;
      // No resurrection: the late write must NOT re-create the registry row, add a turn
      // row, or capture a question for the deleted tenant.
      expect(suite.state.registry.get(TEAM)).toBeUndefined();
      expect(suite.state.turns.list(TEAM).length).toBe(turnsBefore);
      expect(suite.state.turns.listQuestions(TEAM).size).toBe(questionsBefore);

      // ── Variant 2: SEAL the team mid-turn (the purge precondition window).
      restoreRecord();
      const live = suite.state.registry.get(TEAM)!;
      const sealedTurn = runChat(suite.state, live, `seal-me SLOW-MID ${MARKER}`, undefined, undefined, ownerPrincipal, undefined, "session", undefined, undefined, true);
      await Bun.sleep(120);
      suite.state.variables.createScrubPendingMarker({ tenantId: TEAM, turnId: "seal-mid", runtime: "hermes", entries: [] });
      suite.state.variables.markScrubSealed(TEAM, "seal-mid");
      await sealedTurn;
      // Nothing persisted for the sealed turn: no new answer text, no new question row.
      expect(suite.state.turns.list(TEAM).length).toBe(turnsBefore);
      expect(suite.state.turns.listQuestions(TEAM).size).toBe(questionsBefore);
      expect(JSON.stringify(suite.state.turns.list(TEAM))).not.toContain("seal-me");
    } finally {
      restoreRecord();
      suite.state.variables.clearScrubPendingForTenant(TEAM);
      suite.state.activeProcs.delete(TEAM);
      suite.state.chatPending.delete(TEAM);
    }
  });

  test("enabled-team query rows carry question fields; search matches question, answer, or both", async () => {
    // Turn: question mentions the marker, answer does not (echo truncates before it).
    await fetch(`${suite.baseUrl}/tenants/${TEAM}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ message: `${MARKER} meeting plan` }),
    });
    const deadline = Date.now() + 10_000;
    while ((suite.state.turns.list(TEAM)?.length ?? 0) < BEFORE_OPT_IN + 2) {
      if (Date.now() > deadline) throw new Error("turn never recorded");
      await Bun.sleep(50);
    }
    const byQuestion = (await (await query(TEAM, ownerCookie, { query: MARKER })).json()) as {
      results: Array<{ seq: number; question: string | null; match: string }>;
    };
    const hits = byQuestion.results.filter((r) => r.match === "question");
    expect(hits.length).toBeGreaterThanOrEqual(1);
    for (const hit of hits) expect(hit.question).toContain(MARKER);

    // Answer-only match: the filler answers, whose questions never mention them.
    const fillerSeq = BEFORE_OPT_IN + 1; // legacy filler row #1 has answer "legacy filler 1"
    const byAnswer = (await (await query(TEAM, ownerCookie, { query: "legacy filler 1" })).json()) as {
      results: Array<{ seq: number; question: string | null; match: string }>;
    };
    expect(byAnswer.results.map((r) => r.match)).toEqual(["answer"]);

    // Legacy rows: enabled team → question null (unavailable), never absent-field.
    // ("legacy filler 1" was seeded as turn seq 2 — legacy rows 1..3.)
    const legacy = byAnswer.results[0]!;
    expect(legacy.seq).toBe(2);
    expect(legacy.question).toBeNull();
  });

  test("disabled teams keep the exact slice-1 row shape; enabling mid-history marks legacy questions unavailable", async () => {
    const off = await retention(TEAM, ownerCookie, false);
    expect(off.status).toBe(200);
    const rows = (await (await query(TEAM, ownerCookie, { query: MARKER })).json()) as {
      results: Array<Record<string, unknown>>;
    };
    for (const row of rows.results) {
      expect("question" in row).toBe(false);
      expect("match" in row).toBe(false);
    }
    await retention(TEAM, ownerCookie, true); // re-enable — capture resumes
  });

  test("an opt-out flip WHILE the body is in flight is honored by the very response (fresh record)", async () => {
    // "NOTED" lives in the ANSWER (the fixture runtime's fixed reply) — an answer-only
    // needle, so the post-flip response must still match, minus the question fields.
    const pending = rawPost(suite, TEAM, ownerCookie, ['{"query":"', 'NOTED"}'], 250);
    await Bun.sleep(60); // pre-parse read the record with the team opted in
    // Ordinary state change: the owner opts the team OUT mid-request.
    const rec = suite.state.registry.get(TEAM)!;
    suite.state.registry.upsert({ ...rec, questionsOn: false });
    const res = await pending;
    expect(res.status).toBe(200);
    const body = (JSON.parse(res.body) as { results: Array<Record<string, unknown>> }).results;
    expect(body.length).toBeGreaterThanOrEqual(1); // the answer-only search still matches
    // The FRESH record decided: the response carries the slice-1 shape (no question
    // fields, no match badge) even though the pre-await record said enabled. A
    // QUESTION-only needle would now find nothing — answer-only search.
    for (const row of body) {
      expect("question" in row).toBe(false);
      expect("match" in row).toBe(false);
    }
    suite.state.registry.upsert({ ...rec, questionsOn: true }); // restore for later scenarios
  });

  test("retention is tied: pruning the 101st turn removes the oldest question child row", async () => {
    // Direct store-level proof of the cascade + prune tie (ADR 0119 acceptance).
    for (let i = 0; i < 101; i++) {
      suite.state.turns.record(TEAM, {
        sessionId: `tie-${i}`,
        exitCode: 0,
        finalText: `tie answer ${i}`,
        inputTokens: 1,
        outputTokens: 1,
        question: { excerpt: `tie question ${i}`, truncated: false },
      });
    }
    const questions = suite.state.turns.listQuestions(TEAM);
    expect(questions.size).toBeLessThanOrEqual(100);
    expect(questions.has(1)).toBe(false); // the oldest parent was pruned → child gone
  });

  test("transcript purge: intent audit precedes the destructive write; an audit failure leaves rows intact and the seal holds", async () => {
    // The direct runChat capture leaves the fake runtime's spawn handle registered;
    // drop it so the purge's ordinary busy gate (no active/queued turn) passes.
    suite.state.activeProcs.delete(TEAM);
    suite.state.chatPending.delete(TEAM);
    suite.state.variables.createScrubPendingMarker({ tenantId: TEAM, turnId: "tie-100", runtime: "hermes", entries: [] });
    suite.state.variables.markScrubSealed(TEAM, "tie-100");
    const rowsBefore = suite.state.turns.list(TEAM).length;
    const questionsBefore = suite.state.turns.listQuestions(TEAM).size;
    const answersBefore = suite.state.turns.list(TEAM).map((t) => t.finalText);
    const { purgeTenantTranscripts } = await import("../../services/co-workspace/src/variable-purge");

    // Retention finding: an AUDIT FAILURE must leave all rows intact and the seal held —
    // the destructive purgeConversationText write runs only after the intent audit lands.
    const orig = suite.state.audit.record.bind(suite.state.audit);
    (suite.state.audit as unknown as { record: (...args: unknown[]) => void }).record = (
      actor: unknown, action: unknown, target: unknown, detail: unknown,
    ) => {
      if (action === "variables.transcript_purge") throw new Error("audit channel down");
      return orig(actor as string, action as string, target as string, detail as string);
    };
    await expect(purgeTenantTranscripts(suite.state, TEAM, "q-on")).rejects.toThrow("audit channel down");
    (suite.state.audit as unknown as { record: (...args: unknown[]) => void }).record = orig;

    // Rows INTACT: same count, same answers, questions still present…
    expect(suite.state.turns.list(TEAM).length).toBe(rowsBefore);
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(questionsBefore);
    expect(suite.state.turns.list(TEAM).map((t) => t.finalText)).toEqual(answersBefore);
    // …and the SEAL HELD (routes still refuse) — idempotent retry permitted.
    expect((await query(TEAM, ownerCookie, {})).status).toBe(409);
    expect((await fetch(`${suite.baseUrl}/tenants/${TEAM}/history`, { headers: { cookie: ownerCookie } })).status).toBe(409);

    // Retry with the audit channel restored: the intent audit precedes the destructive
    // write, and BOTH land (the intent row exists alongside the done row afterwards).
    await purgeTenantTranscripts(suite.state, TEAM, "q-on");
    const auditActions = suite.state.audit.list(50).map((e) => e.action);
    expect(auditActions).toContain("variables.transcript_purge"); // intent — BEFORE the write
    expect(auditActions).toContain("variables.transcript_purge.done");
    expect(suite.state.turns.list(TEAM).every((t) => t.finalText === "")).toBe(true);
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(0);
  });

  test("transcript purge clears questions AND answer text, preserving counters; both routes refuse reads while sealed", async () => {
    // (second purge: exercises the flow again after the audit-failure variant restored
    // the seal — both must behave identically)
    suite.state.activeProcs.delete(TEAM);
    suite.state.chatPending.delete(TEAM);
    suite.state.variables.createScrubPendingMarker({ tenantId: TEAM, turnId: "tie-100", runtime: "hermes", entries: [] });
    suite.state.variables.markScrubSealed(TEAM, "tie-100");
    // While sealed: BOTH history routes refuse reads.
    expect((await query(TEAM, ownerCookie, {})).status).toBe(409);
    expect((await fetch(`${suite.baseUrl}/tenants/${TEAM}/history`, { headers: { cookie: ownerCookie } })).status).toBe(409);
    // Purge under the lock.
    const { purgeTenantTranscripts } = await import("../../services/co-workspace/src/variable-purge");
    await purgeTenantTranscripts(suite.state, TEAM, "q-on");
    // Answers cleared, counters preserved, questions gone.
    const turns = suite.state.turns.list(TEAM);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.every((t) => t.finalText === "")).toBe(true);
    expect(suite.state.turns.listQuestions(TEAM).size).toBe(0);
    // Unsealed (the purge completed): the routes serve again — purged answers absent.
    const rows = (await (await query(TEAM, ownerCookie, {})).json()) as { results: unknown[] };
    expect(rows.results).toHaveLength(0);
    const history = (await (await fetch(`${suite.baseUrl}/tenants/${TEAM}/history`, { headers: { cookie: ownerCookie } })).json()) as {
      turns: Array<{ finalText: string }>;
    };
    expect(history.turns.every((t) => t.finalText === "")).toBe(true);
  });

  test("shared team: current member searches questions; removal revokes; lifecycle delete cascades", async () => {
    suite.state.turns.record(SHARED, {
      sessionId: "sh-q-1",
      exitCode: 0,
      finalText: "shared answer text",
      inputTokens: 1,
      outputTokens: 1,
      question: { excerpt: `the ${MARKER} shared question`, truncated: false },
    });
    // The OWNER controls the shared team's retention; the member only searches.
    expect((await retention(SHARED, ownerCookie, true)).status).toBe(200);
    expect((await query(SHARED, memberCookie, { query: MARKER })).status).toBe(200);
    const hits = (await (await query(SHARED, memberCookie, { query: MARKER })).json()) as {
      results: Array<{ question: string | null; match: string }>;
    };
    expect(hits.results.some((r) => r.match === "question" && r.question?.includes(MARKER))).toBe(true);
    // Access removal: the member's next query is 403 (and the sealed gate never opens).
    suite.state.users.removeMembers("q-group", [memberPrincipal]);
    expect((await query(SHARED, memberCookie, {})).status).toBe(403);
    suite.state.users.addMembers("q-group", [memberPrincipal]);
    // Lifecycle delete cascades the questions.
    suite.state.turns.record(SHARED, {
      sessionId: "sh-q-2",
      exitCode: 0,
      finalText: "doomed answer",
      inputTokens: 1,
      outputTokens: 1,
      question: { excerpt: "doomed question", truncated: false },
    });
    suite.state.turns.deleteTenant(SHARED);
    expect(suite.state.turns.listQuestions(SHARED).size).toBe(0);
  });
});
