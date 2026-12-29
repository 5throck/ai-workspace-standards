/**
 * Browser reconnect design (docs/designs/2026-12-28-co-workspace-browser-reconnect-design.md)
 * — deterministic gateway tests (in-process gateway, process isolation, fake local runtime).
 *
 * Covers: default-off flag + eligibility (cookie session + explicit capability only; API
 * key/open-mode/compatible endpoints keep existing disconnect behavior); fixed 30s-class
 * grace (timing override in tests) from FIRST transport loss; exact-run deadline cancel;
 * queued cancel prevents spawn; live authorization guard during grace (revocation ends
 * the run immediately); explicit Stop wins; read-only recovery endpoint (fresh session,
 * live tenant access, principal match, no admin-answer recovery, uniform 404, no-store);
 * archive/deletion/seal/purge-at-read; exact stored turn UUID + acting principal + exit 0
 * gating; missing row / unknown exit / restart fail closed; one runtime start/one row;
 * operational counters without prompt/answer/file content.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { beginRun, finishRun, markRunRunning, RUN_HISTORY_MS } from "../../services/co-workspace/src/runs";
import { RECOVERY_ANSWER_LIMIT } from "../../services/co-workspace/src/recovery";
import { sseStream } from "../../services/co-workspace/src/sse";
import type { GatewayState } from "../../services/co-workspace/src/state";

interface Suite {
  root: string;
  state: GatewayState;
  server: ReturnType<typeof createServer>;
  port: number;
  startsLog: string;
  cfgEnv: Record<string, string>;
}

const SUITES: Suite[] = [];
let rg = 0;

function fakeRuntimeScript(startsLog: string): string {
  return `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const input = await Bun.stdin.text();
const tag = /RUNTIME_TAG=([A-Za-z0-9_-]+)/.exec(input)?.[1] ?? "untagged";
appendFileSync(${JSON.stringify(startsLog)}, tag + "\\n");
// TRAP_TERM: ignore SIGTERM so the runtime still exits 0 after an acknowledged Stop.
if (input.includes("TRAP_TERM")) process.on("SIGTERM", () => {});
const sleepMs = Number(/SLEEP=(\\d+)/.exec(input)?.[1] ?? 0);
const resultOnly = input.includes("RESULT_ONLY");
const exitNull = input.includes("EXIT_NULL");
const noSession = input.includes("NO_SESSION");
const sys = noSession
  ? { type: "system", subtype: "init", model: "fake", timestamp: 1 }
  : { type: "system", subtype: "init", model: "fake", session_id: "sess-rc-" + tag, timestamp: 1 };
console.log(JSON.stringify(sys));
if (!resultOnly) {
  console.log(JSON.stringify({ type: "text", text: "PARTIAL-ONE", timestamp: 2 }));
  if (sleepMs > 0) await Bun.sleep(sleepMs);
  console.log(JSON.stringify({ type: "text", text: " PARTIAL-TWO", timestamp: 3 }));
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: exitNull ? null : input.includes("EXIT_NONZERO") ? 2 : 0, text: "PARTIAL-ONE PARTIAL-TWO", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
  if (input.includes("EXIT_NONZERO")) process.exit(2);
} else {
  if (sleepMs > 0) await Bun.sleep(sleepMs);
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: exitNull ? null : 0, text: "RESULT-ONLY-ANSWER", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
}
`;
}

async function startSuite(overrides: Record<string, string> = {}, opts: { recoveryTiming?: { graceMs?: number; guardMs?: number }; flagOn?: boolean } = {}): Promise<Suite> {
  const root = mkdtempSync(join(tmpdir(), "gw-browser-reconnect-"));
  const dataDir = join(root, "data");
  const ws = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(ws, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const startsLog = join(root, "runtime-starts.log");
  const fake = join(binDir, "fake-hermes.ts");
  writeFileSync(fake, fakeRuntimeScript(startsLog));
  chmodSync(fake, 0o755);
  const flagOn = opts.flagOn !== false;
  const cfgEnv: Record<string, string> = {
    CO_WORKSPACE_HOST: "127.0.0.1",
    CO_WORKSPACE_PORT: "0",
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: ws,
    CO_WORKSPACE_VARIANTS: "co-architect",
    CO_WORKSPACE_LOGIN_REQUIRED: "true",
    CO_WORKSPACE_CSRF_REQUIRED: "true",
    CO_WORKSPACE_WEB_UI: "modular",
    CO_WORKSPACE_TENANT_MAX_TURNS: "100",
    CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
    CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
    HERMES_BIN: fake,
    HERMES_BIN_PREFIX: "bun",
    CO_WORKSPACE_HERMES_SEED_HOME: seedHome,
    ...(flagOn ? { CO_WORKSPACE_BROWSER_RECONNECT: "true" } : {}),
    ...overrides,
  };
  const state = createState(loadConfig(cfgEnv));
  if (opts.recoveryTiming) state.recoveryTiming = opts.recoveryTiming;
  const server = createServer(state);
  const suite: Suite = { root, state, server, port: server.port, startsLog, cfgEnv };
  SUITES.push(suite);
  return suite;
}

afterAll(() => {
  for (const s of SUITES) {
    try { s.server.stop(true); } catch { /* already stopped */ }
    for (const store of [s.state.variables, s.state.registry, s.state.turns, s.state.users, s.state.audit]) {
      try { (store as { close?: () => void }).close?.(); } catch { /* best effort */ }
    }
    rmSync(s.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

interface Res { status: number; headers: Record<string, string | string[] | undefined>; body: string; json: () => unknown }
function raw(s: Suite, method: string, path: string, opts: { cookie?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = {
      "x-requested-with": "co-workspace",
      ...(payload !== undefined ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) } : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.headers ?? {}),
    };
    const req = httpRequest({ host: "127.0.0.1", port: s.port, path, method, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body || "{}") }));
    });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function seedTeam(s: Suite, tenantId: string, principal: string, extra: Record<string, unknown> = {}): void {
  // Shared teams map the group principal to the production `storage/shared` segment
  // (registry-db createTenant); a raw `group:<id>` directory is invalid on Windows.
  const storagePrincipal = principal.startsWith("group:") ? "shared" : principal;
  const folder = join(s.state.cfg.dataDir, "storage", storagePrincipal, tenantId);
  mkdirSync(join(folder, "project"), { recursive: true });
  mkdirSync(join(folder, "hermes-home"), { recursive: true });
  s.state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(folder, "project"),
    hermesHome: join(folder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: principal,
    name: tenantId,
    ...extra,
  });
}

async function login(s: Suite, loginId: string, password: string): Promise<string> {
  const res = await raw(s, "POST", "/auth/login", { body: { loginId, password } });
  expect(res.status).toBe(200);
  return String((res.headers["set-cookie"] as string[] | string | undefined)?.[0] ?? res.headers["set-cookie"] ?? "").split(";")[0] ?? "";
}

const CAP = "browser-reconnect";

/** Open the native chat stream and return an abort-at-first-text helper. */
function openChat(s: Suite, tenantId: string, cookie: string, message: string, opts: { capability?: boolean; extraHeaders?: Record<string, string>; body?: Record<string, unknown> } = {}): {
  headers: Promise<Record<string, string | string[] | undefined>>;
  awaitText: (needle: string) => Promise<void>;
  abortAfter: (needle: string | null) => Promise<void>;
  done: Promise<{ status: number; body: string }>;
} {
  let resolveHeaders!: (h: Record<string, string | string[] | undefined>) => void;
  const headers = new Promise<Record<string, string | string[] | undefined>>((r) => (resolveHeaders = r));
  let req: ReturnType<typeof httpRequest> | null = null;
  let collected = "";
  let aborted = false;
  let seen = "";
  let finish!: (v: { status: number; body: string }) => void;
  const done = new Promise<{ status: number; body: string }>((r) => (finish = r));
  const payload = JSON.stringify({ message, ...(opts.body ?? {}) });
  const awaitText = async (needle: string) => {
    const deadline = Date.now() + 8000;
    while (!seen.includes(needle)) {
      if (Date.now() > deadline) throw new Error(`stream never showed ${needle}`);
      await Bun.sleep(15);
    }
  };
  req = httpRequest(
    {
      host: "127.0.0.1",
      port: s.port,
      path: `/tenants/${encodeURIComponent(tenantId)}/chat`,
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(payload)),
        cookie,
        "x-requested-with": "co-workspace",
        ...(opts.capability === false ? {} : { "x-co-workspace-capabilities": CAP }),
        ...(opts.extraHeaders ?? {}),
      },
    },
    (res) => {
      resolveHeaders(res.headers);
      res.on("data", (chunk) => {
        collected += chunk.toString();
        seen += chunk.toString();
      });
      res.on("end", () => finish({ status: res.statusCode ?? 0, body: collected }));
      res.on("error", () => finish({ status: res.statusCode ?? 0, body: collected }));
      res.on("close", () => finish({ status: res.statusCode ?? 0, body: collected }));
    },
  );
  req.on("error", () => {
    if (aborted) finish({ status: 0, body: collected });
  });
  req.end(payload);
  return {
    headers,
    awaitText,
    done,
    abortAfter: async (needle) => {
      if (needle !== null) await awaitText(needle);
      aborted = true;
      req?.destroy();
      await Bun.sleep(25); // transport loss is synchronous; give the server a tick to observe it
    },
  };
}

async function waitRecovery(s: Suite, tenantId: string, runId: string, cookie: string, pred: (j: Record<string, unknown>) => boolean, timeoutMs = 6000): Promise<{ status: number; headers: Record<string, unknown>; json: Record<string, unknown> }> {
  const deadline = Date.now() + timeoutMs;
  let last: { status: number; headers: Record<string, unknown>; json: Record<string, unknown> } = { status: 0, headers: {}, json: {} };
  for (;;) {
    const res = await raw(s, "GET", `/tenants/${encodeURIComponent(tenantId)}/runs/${encodeURIComponent(runId)}/recovery`, { cookie });
    last = { status: res.status, headers: res.headers as Record<string, unknown>, json: res.status === 200 ? (res.json() as Record<string, unknown>) : {} };
    if (res.status !== 200 || pred(last.json)) return last;
    if (Date.now() > deadline) return last;
    await Bun.sleep(60);
  }
}

function runtimeStarts(s: Suite): string[] {
  return existsSync(s.startsLog) ? readFileSync(s.startsLog, "utf8").split("\n").filter(Boolean) : [];
}

// ── Shared flag-on suite with fast timers ─────────────────────────────────────
let A: Suite;
let ownerCookie = "";
let memberCookie = "";
let otherCookie = "";
let adminCookie = "";
let ownerId = "";
let memberId = "";
let otherId = "";

beforeAll(async () => {
  A = await startSuite({}, { recoveryTiming: { graceMs: 600, guardMs: 120 } });
  const owner = A.state.users.createUser({ email: "rc-owner@rc.test", name: "RC Owner", password: "rc-password-1", role: "user" })!;
  const member = A.state.users.createUser({ email: "rc-member@rc.test", name: "RC Member", password: "rc-password-2", role: "user" })!;
  const other = A.state.users.createUser({ email: "rc-other@rc.test", name: "RC Other", password: "rc-password-3", role: "user" })!;
  const admin = A.state.users.createUser({ email: "rc-admin@rc.test", name: "RC Admin", password: "rc-password-4", role: "admin" })!;
  ownerId = "rc-owner"; memberId = "rc-member"; otherId = "rc-other";
  A.state.users.createGroup({ groupId: "rc-group", name: "RC Group" });
  A.state.users.addMembers("rc-group", [member.principal]);
  seedTeam(A, "rc-team", owner.principal, { questionsOn: false, key: "co-architect::rc-owner" });
  seedTeam(A, "rc-shared", "group:rc-group", { teamKind: "shared", ownerGroup: "rc-group" });
  seedTeam(A, "rc-owner2", other.principal);
  ownerCookie = await login(A, ownerId, "rc-password-1");
  memberCookie = await login(A, memberId, "rc-password-2");
  otherCookie = await login(A, otherId, "rc-password-3");
  adminCookie = await login(A, "rc-admin", "rc-password-4");
  void admin;
});

describe("browser reconnect — flag off keeps existing behavior", () => {
  test("flag off: eligible request gets no reconnect header, endpoint 404, transport loss kills the runtime", async () => {
    const s = await startSuite({}, { flagOn: false });
    const u = s.state.users.createUser({ email: "off@rc.test", name: "Off", password: "off-password-1", role: "user" })!;
    seedTeam(s, "off-team", u.principal);
    const cookie = await login(s, "off", "off-password-1");
    const chat = openChat(s, "off-team", cookie, "RUNTIME_TAG=off SLEEP=5000");
    const headers = await chat.headers;
    expect(headers["x-co-workspace-reconnect"]).toBeUndefined();
    const runId = String(headers["x-run-id"]);
    await chat.abortAfter("PARTIAL-ONE");
    const rec = await raw(s, "GET", `/tenants/off-team/runs/${runId}/recovery`, { cookie });
    expect(rec.status).toBe(404);
    // Existing disconnect behavior: the runtime is killed promptly (no 30s grace).
    await Bun.sleep(250);
    const starts = runtimeStarts(s);
    expect(starts).toHaveLength(1);
    expect(s.state.runs.get(runId)?.recovery).toBeUndefined();
    expect(s.state.recoveryStats.transportLosses).toBe(0);
  });
});

describe("browser reconnect — eligibility matrix", () => {
  test("cookie session + capability gets the header; without capability / API key / compatible endpoints never do", async () => {
    // Eligible request: session + capability → header advertised.
    const elig = openChat(A, "rc-team", ownerCookie, "RUNTIME_TAG=elig-fast");
    const h1 = await elig.headers;
    expect(h1["x-co-workspace-reconnect"]).toBe("1");
    expect(h1["x-run-id"]).toBeTruthy();
    await elig.done;

    // Session without the explicit capability → no reconnect header (legacy/compat behavior).
    const nocap = openChat(A, "rc-team", ownerCookie, "RUNTIME_TAG=nocap", { capability: false });
    expect((await nocap.headers)["x-co-workspace-reconnect"]).toBeUndefined();
    await nocap.abortAfter("PARTIAL-ONE");
    await Bun.sleep(200);
    expect(A.state.recoveryStats.eligibleRuns).toBe(1); // only the eligible run was registered

    // API key caller with the capability header → not eligible (no cookie session).
    const keyed = await startSuite({ CO_WORKSPACE_API_KEYS: "rc-api-key" }, { flagOn: true });
    seedTeam(keyed, "key-team", "default");
    const keyRes = await raw(keyed, "POST", "/tenants/key-team/chat", {
      headers: { authorization: "Bearer rc-api-key", "x-co-workspace-capabilities": CAP },
      body: { message: "RUNTIME_TAG=bearer" },
    });
    expect(keyRes.status).toBe(200);
    expect(keyRes.headers["x-co-workspace-reconnect"]).toBeUndefined();
    // Bearer keys never satisfy the recovery read either: a fresh cookie session is required.
    const keyRead = await raw(keyed, "GET", `/tenants/key-team/runs/${String(keyRes.headers["x-run-id"])}/recovery`, {
      headers: { authorization: "Bearer rc-api-key" },
    });
    expect(keyRead.status).toBe(401);

    // Compatible OpenAI endpoint with the capability header → never eligible.
    const compat = await raw(A, "POST", "/v1/chat/completions", {
      cookie: ownerCookie,
      headers: { "x-co-workspace-capabilities": CAP },
      body: { model: "co-architect", messages: [{ role: "user", content: "RUNTIME_TAG=compat" }], stream: false },
    });
    expect(compat.status).toBe(200);
    expect(compat.headers["x-co-workspace-reconnect"]).toBeUndefined();
    expect(compat.headers["x-run-id"]).toBeTruthy();
  });

  test("open mode (no login required) never advertises reconnect even with the capability header", async () => {
    const s = await startSuite({ CO_WORKSPACE_LOGIN_REQUIRED: "false" }, { flagOn: true });
    seedTeam(s, "open-team", "anonymous");
    const res = await raw(s, "POST", "/tenants/open-team/chat", {
      headers: { "x-co-workspace-capabilities": CAP },
      body: { message: "RUNTIME_TAG=open" },
    });
    expect(res.status).toBe(200);
    expect(res.headers["x-co-workspace-reconnect"]).toBeUndefined();
  });
});

describe("browser reconnect — recovery read (in flight / completed)", () => {
  test("A4 in flight: transport loss keeps the run in a fixed grace; recovery returns the stored answer once", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "inflight@rc.test", name: "Inflight", password: "inflight-password-1", role: "user" })!;
    seedTeam(s, "inflight-team", u.principal);
    const cookie = await login(s, "inflight", "inflight-password-1");
    const chat = openChat(s, "inflight-team", cookie, "RUNTIME_TAG=inflight SLEEP=600");
    const headers = await chat.headers;
    expect(headers["x-co-workspace-reconnect"]).toBe("1");
    const runId = String(headers["x-run-id"]);
    await chat.abortAfter("PARTIAL-ONE");
    // Polling reports status only while queued/running, then the completed saved answer.
    const mid = await raw(s, "GET", `/tenants/inflight-team/runs/${runId}/recovery`, { cookie });
    expect(mid.status).toBe(200);
    expect(["queued", "running"]).toContain((mid.json() as { state: string }).state);
    expect((mid.json() as { answer: unknown }).answer).toBeNull();
    const final = await waitRecovery(s, "inflight-team", runId, cookie, (j) => j.state === "completed");
    expect(final.status).toBe(200);
    expect(final.json).toEqual({ runId, state: "completed", answer: "PARTIAL-ONE PARTIAL-TWO", truncated: false });
    expect(String(final.headers["cache-control"])).toBe("no-store");
    // Exactly one runtime start, one stored turn row, one run; reads never spawn or extend.
    expect(runtimeStarts(s).filter((t) => t === "inflight")).toHaveLength(1);
    expect(s.state.turns.list("inflight-team")).toHaveLength(1);
    expect(s.state.turns.list("inflight-team")[0]!.turnId).toBe(s.state.runs.get(runId)?.turnId);
    for (let i = 0; i < 3; i++) {
      const again = await raw(s, "GET", `/tenants/inflight-team/runs/${runId}/recovery`, { cookie });
      expect((again.json() as { answer: string }).answer).toBe("PARTIAL-ONE PARTIAL-TWO");
    }
    expect(runtimeStarts(s).filter((t) => t === "inflight")).toHaveLength(1);
  });

  test("A4 completed offline (deltas then completion) and result-only answer are both recovered once", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "off2@rc.test", name: "Off2", password: "off2-password-1", role: "user" })!;
    seedTeam(s, "off2-team", u.principal);
    const cookie = await login(s, "off2", "off2-password-1");

    // Completed offline: runtime finishes during the outage.
    const c1 = openChat(s, "off2-team", cookie, "RUNTIME_TAG=deltas SLEEP=150");
    const run1 = String((await c1.headers)["x-run-id"]);
    await c1.abortAfter("PARTIAL-ONE");
    await Bun.sleep(350); // runtime finished while the client was disconnected
    const r1 = await waitRecovery(s, "off2-team", run1, cookie, (j) => j.state === "completed");
    expect(r1.json).toMatchObject({ runId: run1, state: "completed", answer: "PARTIAL-ONE PARTIAL-TWO", truncated: false });

    // Result-only answer: no streamed deltas; recovery publishes the stored answer.
    const c2 = openChat(s, "off2-team", cookie, "RUNTIME_TAG=resultonly RESULT_ONLY SLEEP=200");
    const run2 = String((await c2.headers)["x-run-id"]);
    await c2.abortAfter(null); // abort after headers (nothing streamed yet)
    const r2 = await waitRecovery(s, "off2-team", run2, cookie, (j) => j.state === "completed");
    expect(r2.json).toEqual({ runId: run2, state: "completed", answer: "RESULT-ONLY-ANSWER", truncated: false });
    expect(s.state.turns.list("off2-team")).toHaveLength(2);
  });

  test("reads never extend the fixed deadline; deadline cancels the exact run (queued or running)", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 350, guardMs: 150 } });
    const u = s.state.users.createUser({ email: "deadline@rc.test", name: "Deadline", password: "deadline-password-1", role: "user" })!;
    seedTeam(s, "deadline-team", u.principal);
    const cookie = await login(s, "deadline", "deadline-password-1");
    const c = openChat(s, "deadline-team", cookie, "RUNTIME_TAG=slow SLEEP=5000");
    const runId = String((await c.headers)["x-run-id"]);
    await c.abortAfter("PARTIAL-ONE");
    // A read before the deadline must not extend it.
    await Bun.sleep(120);
    const mid = await raw(s, "GET", `/tenants/deadline-team/runs/${runId}/recovery`, { cookie });
    expect(["queued", "running"]).toContain((mid.json() as { state: string }).state);
    const cancelled = await waitRecovery(s, "deadline-team", runId, cookie, (j) => j.state === "cancelled", 3000);
    expect(cancelled.json).toEqual({ runId, state: "cancelled", answer: null, truncated: false });
    expect(s.state.runs.get(runId)?.cancelRequested).toBe(true);
    expect(s.state.runs.get(runId)?.recovery?.cancelReason).toBe("deadline");
    expect(s.state.runs.get(runId)?.graceTimer).toBeUndefined();
    expect(s.state.runs.get(runId)?.guardTimer).toBeUndefined();
    expect(s.state.recoveryStats.graceCancelled).toBeGreaterThanOrEqual(1);
    const audit = s.state.audit.list(50).map((e) => `${e.action}|${e.detail ?? ""}`).join("\n");
    expect(audit).toContain("run.recovery.deadline");
    expect(audit).not.toContain("RUNTIME_TAG=slow");
    expect(audit).not.toContain("PARTIAL-ONE");
  });

  test("queued cancellation prevents spawn (second same-team turn cancelled during grace never starts a runtime)", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 300, guardMs: 120 } });
    const u = s.state.users.createUser({ email: "queued@rc.test", name: "Queued", password: "queued-password-1", role: "user" })!;
    seedTeam(s, "queued-team", u.principal);
    const cookie = await login(s, "queued", "queued-password-1");
    // Turn A holds the team's chat lock for a while.
    const a = openChat(s, "queued-team", cookie, "RUNTIME_TAG=turnA SLEEP=1200");
    const runA = String((await a.headers)["x-run-id"]);
    await Bun.sleep(120);
    // Turn B queues behind A, then loses its transport.
    const b = openChat(s, "queued-team", cookie, "RUNTIME_TAG=turnB SLEEP=10");
    const runB = String((await b.headers)["x-run-id"]);
    await b.abortAfter(null);
    expect(s.state.runs.get(runB)?.state).toBe("queued");
    const recB = await waitRecovery(s, "queued-team", runB, cookie, (j) => j.state === "cancelled", 3000);
    expect(recB.json).toMatchObject({ state: "cancelled", answer: null });
    // A completes normally; B never spawned a runtime and recorded no row.
    await a.done;
    const recA = await waitRecovery(s, "queued-team", runA, cookie, (j) => j.state === "completed", 3000);
    expect(recA.json).toMatchObject({ state: "completed", answer: "PARTIAL-ONE PARTIAL-TWO" });
    expect(runtimeStarts(s).filter((t) => t === "turnB")).toHaveLength(0);
    expect(runtimeStarts(s).filter((t) => t === "turnA")).toHaveLength(1);
    expect(s.state.turns.list("queued-team")).toHaveLength(1);
  });
});

describe("browser reconnect — authorization during grace and at read time", () => {
  test("revocation (group membership removal) during grace cancels the run as soon as the guard detects it", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 10000, guardMs: 120 } });
    const member = s.state.users.createUser({ email: "g-member@rc.test", name: "G Member", password: "g-password-1", role: "user" })!;
    s.state.users.createGroup({ groupId: "g-team-group", name: "G Group" });
    s.state.users.addMembers("g-team-group", [member.principal]);
    seedTeam(s, "g-shared", "group:g-team-group", { teamKind: "shared", ownerGroup: "g-team-group" });
    const cookie = await login(s, "g-member", "g-password-1");
    const c = openChat(s, "g-shared", cookie, "RUNTIME_TAG=revoke SLEEP=8000");
    const runId = String((await c.headers)["x-run-id"]);
    await c.abortAfter("PARTIAL-ONE");
    await Bun.sleep(120);
    s.state.users.removeMembers("g-team-group", [member.principal]);
    // Revocation ends the run on the next guard tick — NOT at the 10s grace deadline.
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !s.state.runs.get(runId)?.cancelRequested) await Bun.sleep(30);
    expect(s.state.runs.get(runId)?.cancelRequested).toBe(true);
    expect(s.state.runs.get(runId)?.recovery?.cancelReason).toBe("revoked");
    expect(s.state.recoveryStats.graceRevoked).toBeGreaterThanOrEqual(1);
    // Read after revocation: the session is valid but tenant access is gone → 403.
    const read = await raw(s, "GET", `/tenants/g-shared/runs/${runId}/recovery`, { cookie });
    expect(read.status).toBe(403);
  });

  test("revocation (signed-out session) cancels during grace; reads then require a fresh valid session", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 10000, guardMs: 120 } });
    const u = s.state.users.createUser({ email: "signout@rc.test", name: "Signout", password: "signout-password-1", role: "user" })!;
    seedTeam(s, "signout-team", u.principal);
    const cookie = await login(s, "signout", "signout-password-1");
    const c = openChat(s, "signout-team", cookie, "RUNTIME_TAG=signout SLEEP=8000");
    const runId = String((await c.headers)["x-run-id"]);
    await c.abortAfter("PARTIAL-ONE");
    await Bun.sleep(100);
    const out = await raw(s, "POST", "/auth/logout", { cookie });
    expect(out.status).toBe(200);
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !s.state.runs.get(runId)?.cancelRequested) await Bun.sleep(30);
    expect(s.state.runs.get(runId)?.recovery?.cancelReason).toBe("revoked");
    const dead = await raw(s, "GET", `/tenants/signout-team/runs/${runId}/recovery`, { cookie });
    // A GET with a dead session is sent to the sign-in page by the gateway gate (page-navigation
    // redirect); the recovery read itself never resolves a session, so no data is returned.
    expect([302, 401]).toContain(dead.status);
  });

  test("archive, deletion, scrub seal, and post-purge release are enforced at read time", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "readtime@rc.test", name: "ReadTime", password: "readtime-password-1", role: "user" })!;
    seedTeam(s, "rt-team", u.principal);
    const cookie = await login(s, "readtime", "readtime-password-1");
    const c = openChat(s, "rt-team", cookie, "RUNTIME_TAG=rt");
    const runId = String((await c.headers)["x-run-id"]);
    await c.done;
    await waitRecovery(s, "rt-team", runId, cookie, (j) => j.state === "completed");
    // Purge clears the stored answer text; while sealed reads are rejected.
    s.state.variables.createScrubPendingMarker({ tenantId: "rt-team", turnId: "purge", runtime: "hermes", entries: [] });
    s.state.variables.markScrubSealed("rt-team", "purge");
    const sealed = await raw(s, "GET", `/tenants/rt-team/runs/${runId}/recovery`, { cookie });
    expect(sealed.status).toBe(409);
    expect((sealed.json() as { code?: string }).code).toBe("scrub_sealed");
    s.state.turns.purgeConversationText("rt-team");
    s.state.variables.clearScrubPendingForTenant("rt-team"); // seal cleared after purge
    const afterPurge = await raw(s, "GET", `/tenants/rt-team/runs/${runId}/recovery`, { cookie });
    expect(afterPurge.status).toBe(200);
    expect(afterPurge.json()).toEqual({ runId, state: "completed", answer: null, truncated: false, unavailable: true });
    // Archive at read time → 409 tenant_archived; restore works again.
    const rec = s.state.registry.get("rt-team")!;
    s.state.registry.upsert({ ...rec, archivedAt: new Date().toISOString() });
    const archived = await raw(s, "GET", `/tenants/rt-team/runs/${runId}/recovery`, { cookie });
    expect(archived.status).toBe(409);
    expect((archived.json() as { code?: string }).code).toBe("tenant_archived");
    s.state.registry.delete("rt-team");
    expect((await raw(s, "GET", `/tenants/rt-team/runs/${runId}/recovery`, { cookie })).status).toBe(404);
  });

  test("ownership: another shared-team submitter, another tenant, an admin, unknown/expired ids all get uniform 404; the submitter's own session (second tab) reads", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const a = s.state.users.createUser({ email: "own-a@rc.test", name: "Owner A", password: "own-password-1", role: "user" })!;
    const b = s.state.users.createUser({ email: "own-b@rc.test", name: "Owner B", password: "own-password-2", role: "user" })!;
    const admin = s.state.users.createUser({ email: "own-admin@rc.test", name: "Own Admin", password: "own-password-3", role: "admin" })!;
    s.state.users.createGroup({ groupId: "own-group", name: "Own Group" });
    s.state.users.addMembers("own-group", [a.principal, b.principal]);
    seedTeam(s, "own-shared", "group:own-group", { teamKind: "shared", ownerGroup: "own-group" });
    seedTeam(s, "own-other", b.principal);
    const cookA1 = await login(s, "own-a", "own-password-1");
    const cookA2 = await login(s, "own-a", "own-password-1"); // second tab, same submitter
    const cookB = await login(s, "own-b", "own-password-2");
    const cookAdmin = await login(s, "own-admin", "own-password-3");
    // A submits a turn in the shared team and completes it.
    const cA = openChat(s, "own-shared", cookA1, "RUNTIME_TAG=ownA");
    const runA = String((await cA.headers)["x-run-id"]);
    await cA.done;
    const okA = await waitRecovery(s, "own-shared", runA, cookA1, (j) => j.state === "completed");
    expect(okA.json).toMatchObject({ state: "completed", answer: "PARTIAL-ONE PARTIAL-TWO" });
    // Second tab of the same submitter can read the same run.
    expect((await raw(s, "GET", `/tenants/own-shared/runs/${runA}/recovery`, { cookie: cookA2 })).status).toBe(200);
    // Another submitter in the same shared team: uniform 404, no run disclosure.
    expect((await raw(s, "GET", `/tenants/own-shared/runs/${runA}/recovery`, { cookie: cookB })).status).toBe(404);
    // A's runId through another tenant's path → 404.
    expect((await raw(s, "GET", `/tenants/own-other/runs/${runA}/recovery`, { cookie: cookB })).status).toBe(404);
    // Password-set admin with tenant access cannot recover the answer (Stop authority only).
    expect((await raw(s, "GET", `/tenants/own-shared/runs/${runA}/recovery`, { cookie: cookAdmin })).status).toBe(404);
    // ...but the existing admin Stop authority still works on that run.
    const stopByAdmin = await raw(s, "POST", `/tenants/own-shared/runs/${runA}/cancel`, { cookie: cookAdmin });
    expect(stopByAdmin.status).toBe(200);
    // Unknown / expired identifiers are the same 404.
    expect((await raw(s, "GET", `/tenants/own-shared/runs/run_does_not_exist/recovery`, { cookie: cookA1 })).status).toBe(404);
    const run = s.state.runs.get(runA)!;
    run.finishedAtMs = Date.now() - RUN_HISTORY_MS - 1000;
    beginRun(s.state, "own-shared", a.principal); // opportunistic prune drops the expired terminal record
    expect(s.state.runs.has(runA)).toBe(false);
    expect((await raw(s, "GET", `/tenants/own-shared/runs/${runA}/recovery`, { cookie: cookA1 })).status).toBe(404);
    // Same-principal second turn: only the matching run's row is returned (separate turns, ordered).
    const cA2 = openChat(s, "own-shared", cookA1, "RUNTIME_TAG=ownA2 RESULT_ONLY");
    const runA2 = String((await cA2.headers)["x-run-id"]);
    await cA2.done;
    const okA2 = await waitRecovery(s, "own-shared", runA2, cookA1, (j) => j.state === "completed");
    expect(okA2.json).toMatchObject({ state: "completed", answer: "RESULT-ONLY-ANSWER" });
    expect((await raw(s, "GET", `/tenants/own-shared/runs/${runA}/recovery`, { cookie: cookA1 })).status).toBe(404); // first run was expiring/pruned above
    void admin;
  });
});

describe("browser reconnect — Stop, unknown outcomes, restart, bounds, counters", () => {
  test("explicit Stop during grace immediately cancels the exact run, wins over a later successful exit, and clears timers", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 10000, guardMs: 120 } });
    const u = s.state.users.createUser({ email: "stop@rc.test", name: "Stop", password: "stop-password-1", role: "user" })!;
    seedTeam(s, "stop-team", u.principal);
    const cookie = await login(s, "stop", "stop-password-1");
    const c = openChat(s, "stop-team", cookie, "RUNTIME_TAG=stop SLEEP=8000");
    const runId = String((await c.headers)["x-run-id"]);
    await c.abortAfter("PARTIAL-ONE");
    await Bun.sleep(80);
    const stop = await raw(s, "POST", `/tenants/stop-team/runs/${runId}/cancel`, { cookie });
    expect(stop.status).toBe(200);
    expect((stop.json() as { state: string }).state).toBe("cancelled");
    const rec = await waitRecovery(s, "stop-team", runId, cookie, (j) => j.state === "cancelled", 2000);
    expect(rec.json).toEqual({ runId, state: "cancelled", answer: null, truncated: false });
    expect(s.state.runs.get(runId)?.recovery?.cancelReason).toBe("stop");
    expect(s.state.runs.get(runId)?.graceTimer).toBeUndefined();
    expect(s.state.runs.get(runId)?.guardTimer).toBeUndefined();
    // Stop wins over a subsequent successful runtime exit (run outcome stays cancelled).
    const run2 = beginRun(s.state, "stop-team", u.principal);
    run2.cancelRequested = true;
    finishRun(s.state, run2.runId, "completed");
    expect(run2.state).toBe("cancelled");
    // no answer is ever published for a cancelled run.
    expect((rec.json as { answer: unknown }).answer).toBeNull();
  });

  test("missing stored row, unknown exit (null), and gateway restart fail closed to explicit recovery / uniform 404", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "unknown@rc.test", name: "Unknown", password: "unknown-password-1", role: "user" })!;
    seedTeam(s, "unknown-team", u.principal);
    const cookie = await login(s, "unknown", "unknown-password-1");
    // Missing row: runtime completes exit 0 but no session id → no stored row.
    const c1 = openChat(s, "unknown-team", cookie, "RUNTIME_TAG=norow NO_SESSION");
    const run1 = String((await c1.headers)["x-run-id"]);
    await c1.done;
    const r1 = await waitRecovery(s, "unknown-team", run1, cookie, (j) => j.state === "completed" || j.state === "failed");
    expect(r1.json).toMatchObject({ runId: run1, state: "completed", answer: null, unavailable: true });
    // Failed/unknown exit: a non-zero runtime exit is a failed outcome with no answer.
    const c2 = openChat(s, "unknown-team", cookie, "RUNTIME_TAG=exitbad EXIT_NONZERO");
    const run2 = String((await c2.headers)["x-run-id"]);
    await c2.done;
    const r2 = await waitRecovery(s, "unknown-team", run2, cookie, (j) => j.state === "failed" || j.state === "completed");
    expect(r2.json).toMatchObject({ runId: run2, state: "failed", answer: null });
    // A stored row whose exit_code is NULL (unknown exit) is NEVER published as an answer.
    const cUnknown = openChat(s, "unknown-team", cookie, "RUNTIME_TAG=nullrow");
    const runNull = String((await cUnknown.headers)["x-run-id"]);
    await cUnknown.done;
    const doneNull = await waitRecovery(s, "unknown-team", runNull, cookie, (j) => j.state === "completed");
    expect(doneNull.json).toMatchObject({ state: "completed", answer: "PARTIAL-ONE PARTIAL-TWO" });
    const db = (s.state.turns as unknown as { db: { query: (q: string) => { run: (...a: unknown[]) => void } } }).db;
    db.query("UPDATE turns SET exit_code = NULL WHERE tenant_id = ? AND turn_id = ?").run("unknown-team", s.state.runs.get(runNull)?.turnId);
    const rNull = await raw(s, "GET", `/tenants/unknown-team/runs/${runNull}/recovery`, { cookie });
    expect(rNull.status).toBe(200);
    expect(rNull.json()).toMatchObject({ runId: runNull, state: "completed", answer: null, unavailable: true });
    // "Restart": a fresh gateway state over the SAME data dir loses the in-memory run mapping.
    const c3 = openChat(s, "unknown-team", cookie, "RUNTIME_TAG=preRestart");
    const run3 = String((await c3.headers)["x-run-id"]);
    await c3.done;
    const beforeRestart = await raw(s, "GET", `/tenants/unknown-team/runs/${run3}/recovery`, { cookie });
    expect(beforeRestart.status).toBe(200);
    const restarted = createState(loadConfig({ ...s.cfgEnv, CO_WORKSPACE_PORT: "0", CO_WORKSPACE_DATA_DIR: s.state.cfg.dataDir, CO_WORKSPACE_WORKSPACE_DIR: s.state.cfg.workspaceDir }));
    const server2 = createServer(restarted);
    try {
      const cookie2 = await login({ ...s, state: restarted, server: server2, port: server2.port } as Suite, "unknown", "unknown-password-1");
      const afterRestart = await raw({ ...s, state: restarted, server: server2, port: server2.port } as Suite, "GET", `/tenants/unknown-team/runs/${run3}/recovery`, { cookie: cookie2 });
      expect(afterRestart.status).toBe(404);
    } finally {
      server2.stop(true);
      for (const store of [restarted.variables, restarted.registry, restarted.turns, restarted.users, restarted.audit]) {
        try { (store as { close?: () => void }).close?.(); } catch { /* best effort */ }
      }
    }
  });

  test("answer bound: a long stored answer reports truncated at the 4,000-character TurnStore limit", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "bound@rc.test", name: "Bound", password: "bound-password-1", role: "user" })!;
    seedTeam(s, "bound-team", u.principal);
    const cookie = await login(s, "bound", "bound-password-1");
    const c = openChat(s, "bound-team", cookie, "RUNTIME_TAG=bound");
    const runId = String((await c.headers)["x-run-id"]);
    await c.done;
    const run = s.state.runs.get(runId)!;
    // Rewrite the stored row to a 4,000-character excerpt (the TurnStore storage bound) to
    // exercise the clipped-excerpt flag deterministically.
    const db = (s.state.turns as unknown as { db: { query: (q: string) => { run: (...a: unknown[]) => void } } }).db;
    db.query("UPDATE turns SET final_text = ? WHERE tenant_id = ? AND turn_id = ?").run("x".repeat(RECOVERY_ANSWER_LIMIT), "bound-team", run.turnId);
    const rec = await raw(s, "GET", `/tenants/bound-team/runs/${runId}/recovery`, { cookie });
    expect(rec.status).toBe(200);
    const body = rec.json() as { state: string; answer: string; truncated: boolean };
    expect(body.state).toBe("completed");
    expect(body.answer.length).toBe(RECOVERY_ANSWER_LIMIT);
    expect(body.truncated).toBe(true);
    void run;
  });

  test("operational counters record outcomes without prompts, answers, or file content", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 300, guardMs: 120 } });
    const u = s.state.users.createUser({ email: "count@rc.test", name: "Count", password: "count-password-1", role: "user" })!;
    seedTeam(s, "count-team", u.principal);
    const cookie = await login(s, "count", "count-password-1");
    const c = openChat(s, "count-team", cookie, "RUNTIME_TAG=count");
    const runId = String((await c.headers)["x-run-id"]);
    await c.done;
    await waitRecovery(s, "count-team", runId, cookie, (j) => j.state === "completed");
    await raw(s, "GET", `/tenants/count-team/runs/${runId}/recovery`, { cookie });
    await raw(s, "GET", `/tenants/count-team/runs/unknown-id/recovery`, { cookie });
    expect(s.state.recoveryStats.eligibleRuns).toBe(1);
    expect(s.state.recoveryStats.reads.completed).toBeGreaterThanOrEqual(2);
    expect(s.state.recoveryStats.reads.rejected).toBeGreaterThanOrEqual(1);
    const dump = JSON.stringify(s.state.recoveryStats);
    expect(dump).not.toContain("RUNTIME_TAG");
    expect(dump).not.toContain("PARTIAL");
    // No prompt/answer content in any audit entry written by the recovery paths.
    const auditDump = JSON.stringify(s.state.audit.list(100));
    expect(auditDump).not.toContain("RUNTIME_TAG=count");
    expect(auditDump).not.toContain("PARTIAL-ONE");
  });
});

describe("browser reconnect — Terra acceptance edge cases", () => {
  test("answer mapping publishes only after durable persistence; a scrub seal mid-turn skips persistence and stays unavailable after release", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "persist@rc.test", name: "Persist", password: "persist-password-1", role: "user" })!;
    seedTeam(s, "persist-team", u.principal);
    const cookie = await login(s, "persist", "persist-password-1");

    // Normal completed run: persisted marker set only after TurnStore.record committed.
    const c = openChat(s, "persist-team", cookie, "RUNTIME_TAG=persist");
    const runId = String((await c.headers)["x-run-id"]);
    await c.done;
    await waitRecovery(s, "persist-team", runId, cookie, (j) => j.state === "completed");
    const run = s.state.runs.get(runId)!;
    expect(run.recovery?.persistedTurnId).toBe(run.turnId);
    // Without the durable-persistence acknowledgement the completed run is UNPUBLISHABLE
    // even though a matching stored row exists in the TurnStore.
    delete run.recovery!.persistedTurnId;
    const unpub = await raw(s, "GET", `/tenants/persist-team/runs/${runId}/recovery`, { cookie });
    expect(unpub.status).toBe(200);
    expect(unpub.json()).toEqual({ runId, state: "completed", answer: null, truncated: false, unavailable: true });
    run.recovery!.persistedTurnId = run.turnId;
    expect((await raw(s, "GET", `/tenants/persist-team/runs/${runId}/recovery`, { cookie })).json()).toMatchObject({
      state: "completed",
      answer: "PARTIAL-ONE PARTIAL-TWO",
    });

    // Seal during the runtime await: persistence re-checks the live seal and records
    // nothing; after the seal clears the row is still absent (never resurrected).
    const c2 = openChat(s, "persist-team", cookie, "RUNTIME_TAG=sealedmid SLEEP=300");
    const run2 = String((await c2.headers)["x-run-id"]);
    await c2.awaitText("PARTIAL-ONE");
    s.state.variables.createScrubPendingMarker({ tenantId: "persist-team", turnId: "seal-turn", runtime: "hermes", entries: [] });
    s.state.variables.markScrubSealed("persist-team", "seal-turn");
    await c2.done;
    const sealed = await raw(s, "GET", `/tenants/persist-team/runs/${run2}/recovery`, { cookie });
    expect(sealed.status).toBe(409);
    expect((sealed.json() as { code?: string }).code).toBe("scrub_sealed");
    s.state.variables.clearScrubPendingForTenant("persist-team");
    const after = await raw(s, "GET", `/tenants/persist-team/runs/${run2}/recovery`, { cookie });
    expect(after.status).toBe(200);
    expect(after.json()).toEqual({ runId: run2, state: "completed", answer: null, truncated: false, unavailable: true });
    expect(s.state.turns.list("persist-team")).toHaveLength(1); // only the first run's row
    expect(s.state.runs.get(run2)?.recovery?.persistedTurnId).toBeUndefined();
  });

  test("acknowledged exact-run Stop beats a runtime that ignores SIGTERM and exits 0: no success envelope and no recovered answer", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "trap@rc.test", name: "Trap", password: "trap-password-1", role: "user" })!;
    seedTeam(s, "trap-team", u.principal);
    const cookie = await login(s, "trap", "trap-password-1");
    const c = openChat(s, "trap-team", cookie, "RUNTIME_TAG=trap TRAP_TERM SLEEP=500");
    const runId = String((await c.headers)["x-run-id"]);
    await c.awaitText("PARTIAL-ONE");
    const stop = await raw(s, "POST", `/tenants/trap-team/runs/${runId}/cancel`, { cookie });
    expect(stop.status).toBe(200);
    expect(stop.json()).toMatchObject({ runId, state: "cancelled", target: "running" });
    const done = await c.done;
    // The runtime ignored SIGTERM and finished exit 0 — the stream must not report success.
    expect(done.body).toContain('"type":"done"');
    expect(done.body).not.toContain('"exitCode":0');
    expect(done.body).not.toContain('"finalText":"PARTIAL-ONE PARTIAL-TWO"');
    const terminalDeadline = Date.now() + 2000;
    while (Date.now() < terminalDeadline && s.state.runs.get(runId)?.state !== "cancelled") await Bun.sleep(20);
    expect(s.state.runs.get(runId)?.state).toBe("cancelled");
    const rec = await raw(s, "GET", `/tenants/trap-team/runs/${runId}/recovery`, { cookie });
    expect(rec.status).toBe(200);
    expect(rec.json()).toEqual({ runId, state: "cancelled", answer: null, truncated: false });
  });

  test("acknowledged Stop after run promotion but before process registration never spawns, records no row, and fails closed for recovery", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "late@rc.test", name: "Late", password: "late-password-1", role: "user" })!;
    seedTeam(s, "late-team", u.principal);
    const cookie = await login(s, "late", "late-password-1");
    const turnId = "late-turn-1234";
    const owner = { principal: u.principal, tenantId: "late-team", turnId };
    const upload = await s.state.attachments.add(
      owner,
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("hello"));
          controller.close();
        },
      }),
      "a.txt",
    );
    const origClaim = s.state.attachments.claimTurn.bind(s.state.attachments);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let entered = false;
    (s.state.attachments as unknown as { claimTurn: (o: typeof owner, ids: string[]) => Promise<unknown> }).claimTurn = async (o, ids) => {
      if (o.tenantId === "late-team" && o.turnId === turnId) {
        entered = true;
        await gate;
      }
      return origClaim(o, ids);
    };
    try {
      const c = openChat(s, "late-team", cookie, "RUNTIME_TAG=lateB SLEEP=50", { body: { turnId, attachmentIds: [upload.id] } });
      const runId = String((await c.headers)["x-run-id"]);
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !(entered && s.state.runs.get(runId)?.state === "running")) await Bun.sleep(20);
      expect(entered).toBe(true);
      expect(s.state.runs.get(runId)?.state).toBe("running");
      // Stop is acknowledged while the run is promoted but no child has registered yet.
      const stop = await raw(s, "POST", `/tenants/late-team/runs/${runId}/cancel`, { cookie });
      expect(stop.status).toBe(200);
      expect(stop.json()).toMatchObject({ runId, state: "cancelled", target: "running" });
      release();
      const done = await c.done;
      expect(done.body).not.toContain("PARTIAL-ONE");
      expect(runtimeStarts(s).filter((t) => t === "lateB")).toHaveLength(0);
      expect(s.state.runs.get(runId)?.state).toBe("cancelled");
      expect(s.state.turns.list("late-team")).toHaveLength(0);
      const rec = await raw(s, "GET", `/tenants/late-team/runs/${runId}/recovery`, { cookie });
      expect(rec.status).toBe(200);
      expect(rec.json()).toEqual({ runId, state: "cancelled", answer: null, truncated: false });
    } finally {
      release();
    }
  });

  test("recovery read enforces the run TTL directly, without any subsequent beginRun/prune sweep", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "ttl@rc.test", name: "TTL", password: "ttl-password-1", role: "user" })!;
    seedTeam(s, "ttl-team", u.principal);
    const cookie = await login(s, "ttl", "ttl-password-1");
    const c = openChat(s, "ttl-team", cookie, "RUNTIME_TAG=ttl");
    const runId = String((await c.headers)["x-run-id"]);
    await c.done;
    await waitRecovery(s, "ttl-team", runId, cookie, (j) => j.state === "completed");
    expect((await raw(s, "GET", `/tenants/ttl-team/runs/${runId}/recovery`, { cookie })).status).toBe(200);
    // Age the terminal record past the retention window WITHOUT calling beginRun/prune.
    const run = s.state.runs.get(runId)!;
    run.finishedAtMs = Date.now() - RUN_HISTORY_MS - 1000;
    expect(s.state.runs.has(runId)).toBe(true);
    const expired = await raw(s, "GET", `/tenants/ttl-team/runs/${runId}/recovery`, { cookie });
    expect(expired.status).toBe(404);
    expect(s.state.runs.has(runId)).toBe(false); // expired mapping dropped on read too
    expect(s.state.recoveryStats.reads.rejected).toBeGreaterThanOrEqual(1);
  });

  test("run-specific process kill ownership: cancelling one run never kills another run's registered child", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const u = s.state.users.createUser({ email: "killown@rc.test", name: "KillOwn", password: "killown-password-1", role: "user" })!;
    seedTeam(s, "killown-team", u.principal);
    const cookie = await login(s, "killown", "killown-password-1");
    const runA = beginRun(s.state, "killown-team", u.principal);
    markRunRunning(s.state, runA.runId);
    const runB = beginRun(s.state, "killown-team", u.principal);
    markRunRunning(s.state, runB.runId);
    let kills = 0;
    s.state.activeProcs.set("killown-team", { kill: () => { kills++; } });
    s.state.activeProcRuns.set("killown-team", runA.runId);
    // Stop run B: the tenant's active child belongs to run A — must NOT be killed.
    const stopB = await raw(s, "POST", `/tenants/killown-team/runs/${runB.runId}/cancel`, { cookie });
    expect(stopB.status).toBe(200);
    expect(stopB.json()).toMatchObject({ runId: runB.runId, state: "cancelled", target: "running" });
    expect(kills).toBe(0);
    expect(runA.cancelRequested).toBe(false);
    // Stop run A: now its own registered child is killed exactly once.
    const stopA = await raw(s, "POST", `/tenants/killown-team/runs/${runA.runId}/cancel`, { cookie });
    expect(stopA.status).toBe(200);
    expect(kills).toBe(1);
    expect(runA.cancelRequested).toBe(true);
  });

  test("authorization revoked while a queued reconnect run awaits the chat lock fails closed before spawn (transport stays CONNECTED — no outage/guard timer involved)", async () => {
    const s = await startSuite({}, { recoveryTiming: { graceMs: 3000, guardMs: 200 } });
    const holder = s.state.users.createUser({ email: "queue-holder@rc.test", name: "Holder", password: "holder-password-1", role: "user" })!;
    const member = s.state.users.createUser({ email: "queue-member@rc.test", name: "Member", password: "member-password-1", role: "user" })!;
    s.state.users.createGroup({ groupId: "queue-group", name: "Queue Group" });
    s.state.users.addMembers("queue-group", [holder.principal, member.principal]);
    seedTeam(s, "queue-shared", "group:queue-group", { teamKind: "shared", ownerGroup: "queue-group" });
    const holderCookie = await login(s, "queue-holder", "holder-password-1");
    const memberCookie = await login(s, "queue-member", "member-password-1");
    // Holder keeps the team chat lock; member's turn B waits behind it.
    const a = openChat(s, "queue-shared", holderCookie, "RUNTIME_TAG=holderA SLEEP=700");
    const runA = String((await a.headers)["x-run-id"]);
    await a.awaitText("PARTIAL-ONE");
    const b = openChat(s, "queue-shared", memberCookie, "RUNTIME_TAG=memberB SLEEP=10");
    const runB = String((await b.headers)["x-run-id"]);
    await Bun.sleep(150); // B is inside runChat awaiting the team lock
    expect(s.state.runs.get(runB)?.state).toBe("queued");
    s.state.users.removeMembers("queue-group", [member.principal]);
    await a.done;
    const doneB = await b.done;
    expect(doneB.status).toBe(200); // the same open response stream delivered the refusal
    expect(doneB.body).toContain("sign-in required");
    expect(runtimeStarts(s).filter((t) => t === "memberB")).toHaveLength(0);
    expect(s.state.runs.get(runB)?.state).toBe("cancelled");
    expect(s.state.runs.get(runB)?.recovery?.cancelReason).toBe("revoked");
    expect(s.state.turns.list("queue-shared")).toHaveLength(1); // holder's row only
    expect((await raw(s, "GET", `/tenants/queue-shared/runs/${runA}/recovery`, { cookie: holderCookie })).status).toBe(200);
    expect((await raw(s, "GET", `/tenants/queue-shared/runs/${runB}/recovery`, { cookie: memberCookie })).status).toBe(403);
  }, 15_000);

  test("deferred sseStream reports transport loss once and never kills a late-registered process from the dead sink", async () => {
    let losses = 0;
    let killed = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let sinkRef: { onProc: (p: { kill: () => void }) => void } | null = null;
    const stream = sseStream(
      async (sink) => {
        sinkRef = sink;
        sink.enqueue(new TextEncoder().encode('data: {"type":"text","text":"x"}\n\n'));
        await gate;
      },
      undefined,
      { deferTransportCancel: true, onTransportLoss: () => { losses++; } },
    );
    try {
      const reader = stream.getReader();
      const first = await reader.read();
      expect(first.done).toBe(false);
      await reader.cancel();
      expect(losses).toBe(1); // transport loss observed with the sink already detached
      sinkRef!.onProc({ kill: () => { killed++; } });
      expect(killed).toBe(0); // the run-owned grace/guard owns late process registration
      release();
      await Bun.sleep(10);
      expect(losses).toBe(1); // reported exactly once
    } finally {
      release();
    }
  });
});
