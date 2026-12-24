/**
 * Stage 2 contracts (design §"Concurrent creation and stream ownership"):
 *
 *  1. Run-scoped cancellation: every chat dispatch issues a server-side run ID (response
 *     header `x-run-id`) bound to tenant + submitting principal. `POST /tenants/:id/runs/
 *     :runId/cancel` authorizes the EXACT run — the owner stops their own run, a
 *     password-set admin may stop any run (audited with the admin actor, independent of
 *     the run owner), anyone else gets a uniform 403. Repeated Stop returns the same
 *     terminal outcome. Cancelling a QUEUED run never spawns a process (distinct from
 *     terminating an active one). The legacy tenant-wide `/tenants/:id/cancel` is kept.
 *
 *  2. Shared-team create idempotency: `Idempotency-Key` on a shared `POST /sessions` is
 *     bound to the authorized principal + operation + payload; a repeat returns the SAME
 *     status + body (`idempotency-replayed: true`); the same key with a different payload
 *     is refused (409 idempotency_key_conflict); another principal's identical key is
 *     independent.
 *
 * Hermetic: slow fake scaffold + a fake hermes that holds the turn open when the prompt
 * contains HOLD (keeps the run RUNNING while the cancel lands).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmdirIfEmpty } from "../helpers/rmdir-if-empty";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];

function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), `gw-runcancel-${prefix}-`));
  ROOTS.push(d);
  return d;
}

const workspaceDir = tempDir("ws");
const FAKE_SCAFFOLD = `import { mkdirSync, writeFileSync } from "node:fs";
const name = process.argv[2];
mkdirSync(\`Projects/\${name}/.hermes\`, { recursive: true });
writeFileSync(\`Projects/\${name}/AGENTS.md\`, "# fake tenant\\n");
`;
const FAKE_HERMES = `const input = await Bun.stdin.text();
console.log('{"type":"system","subtype":"init","model":"fake-model","session_id":"sess-1","timestamp":1}')
console.log('{"type":"text","text":"Hello from fake hermes","timestamp":2}')
if (input.includes("HOLD")) await Bun.sleep(7000);
console.log('{"type":"result","session_id":"sess-1","exit_code":0,"text":"Hello from fake hermes","tokens":{"input":11,"output":7,"total":18},"duration_ms":5,"timestamp":3}')
`;
mkdirSync(join(workspaceDir, "scripts"), { recursive: true });
writeFileSync(join(workspaceDir, "scripts", "new-project.ts"), FAKE_SCAFFOLD);
const hermesBinDir = tempDir("bin");
const hermesBin = join(hermesBinDir, "fake-hermes.ts");
writeFileSync(hermesBin, FAKE_HERMES);
chmodSync(hermesBin, 0o755);

const state = createState(
  loadConfig({
    CO_WORKSPACE_HOST: "127.0.0.1",
    CO_WORKSPACE_PORT: "0",
    CO_WORKSPACE_DATA_DIR: tempDir("data"),
    CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_ALLOW_ANON_PROVISIONING: "true",
    CO_WORKSPACE_TENANT_MAX_TURNS: "100",
    CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
    CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
    HERMES_BIN: hermesBin,
    HERMES_BIN_PREFIX: "bun",
    CO_WORKSPACE_HERMES_SEED_HOME: tempDir("seed"),
  }),
);
for (const s of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(s);

afterAll(async () => {
  // The idempotency tests create teams without awaiting ready — let every in-flight
  // provisioning promise settle BEFORE closing the stores (a late registry write on a
  // closed DB would be an unhandled rejection between later tests).
  await Promise.allSettled([...state.provisioning.values()]);
  for (let i = 0; i < 100; i++) {
    if (state.registry.list().every((t) => t.status !== "provisioning")) break;
    await Bun.sleep(50);
  }
  for (const h of CLOSEABLE) {
    try {
      h.close();
    } catch {
      /* best effort */
    }
  }
  for (const d of ROOTS) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmdirIfEmpty(join(workspaceDir, "Projects"));
});

function makeUser(name: string, role: "user" | "admin" = "user") {
  return state.users.createUser({ email: `${name}@runcancel.test`, name, password: "password-1", role })!;
}
function tokenOf(userId: string): string {
  return state.users.createSession(userId);
}
function request(path: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": "co-workspace", ...(opts.headers ?? {}) };
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }));
}
async function drain(res: Response, maxMs = 30_000): Promise<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + maxMs;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("sse drain timed out");
    const chunk = await Promise.race([reader.read(), Bun.sleep(remaining).then(() => "timeout" as const)]);
    if (chunk === "timeout") throw new Error("sse drain timed out");
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text;
}
/** Read until `needle` arrives, then release the reader so drain() can take the rest. */
async function readUntil(res: Response, needle: string, maxMs = 6_000): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + maxMs;
  while (!text.includes(needle)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`sse never carried ${needle}`);
    const chunk = await Promise.race([reader.read(), Bun.sleep(remaining).then(() => "timeout" as const)]);
    if (chunk === "timeout" || chunk.done) throw new Error(`sse never carried ${needle}`);
    text += decoder.decode(chunk.value, { stream: true });
  }
  reader.releaseLock();
}
async function waitReady(tenantId: string): Promise<void> {
  for (let i = 0; i < 80; i++) {
    if (state.registry.get(tenantId)?.status === "ready") return;
    await Bun.sleep(100);
  }
  throw new Error("tenant never became ready");
}
async function createTenant(token: string, name: string, group?: string): Promise<{ tenantId: string; res: Response }> {
  const res = await request("/sessions", { token, body: { variant: "co-consult", name, ...(group ? { group } : {}) } });
  const body = (await res.json()) as { tenantId: string };
  await waitReady(body.tenantId);
  return { tenantId: body.tenantId, res };
}

// ── 1. Run-scoped cancel ─────────────────────────────────────────────────────

describe("Stage 2 — run-scoped cancel contract", () => {
  test("a chat dispatch issues an x-run-id header (native stream) and the owner starts a live run", async () => {
    const alice = makeUser("alice-run1");
    const tok = tokenOf(alice.id);
    const { tenantId } = await createTenant(tok, "run1");
    const res = await request(`/tenants/${tenantId}/chat`, { token: tok, body: { message: "hello" } });
    expect(res.status).toBe(200);
    const runId = res.headers.get("x-run-id");
    expect(runId).toMatch(/^run-/);
    const text = await drain(res);
    expect(text).toContain('"type":"done"');
    expect(state.runs.get(runId!)?.principal).toBe(alice.principal);
    expect(state.runs.get(runId!)?.tenantId).toBe(tenantId);
    expect(state.runs.get(runId!)?.state).toBe("completed");
  }, 30_000);

  test("OpenAI wire (non-stream + SSE) responses also carry x-run-id", async () => {
    const bob = makeUser("bob-run1");
    const tok = tokenOf(bob.id);
    await createTenant(tok, "run2"); // creates <variant>::<principal> — the wire resolves it
    const nonStream = await request("/v1/chat/completions", { token: tok, body: { model: "co-consult", stream: false, messages: [{ role: "user", content: "hi" }] } });
    expect(nonStream.status).toBe(200);
    expect(nonStream.headers.get("x-run-id")).toMatch(/^run-/);
    const sse = await request("/v1/chat/completions", { token: tok, body: { model: "co-consult", stream: true, messages: [{ role: "user", content: "hi" }] } });
    expect(sse.status).toBe(200);
    expect(sse.headers.get("x-run-id")).toMatch(/^run-/);
    await drain(sse, 15_000);
  }, 30_000);

  test("owner cancels OWN running run: 200 cancelled/running, process killed, repeated Stop same terminal outcome", async () => {
    const alice = makeUser("alice-run-own");
    const tok = tokenOf(alice.id);
    const { tenantId } = await createTenant(tok, "run-own");
    const res = await request(`/tenants/${tenantId}/chat`, { token: tok, body: { message: "HOLD" } });
    const runId = res.headers.get("x-run-id")!;
    expect(runId).toMatch(/^run-/);
    // Wait until the run is actually running (turn spawned).
    for (let i = 0; i < 60; i++) {
      if (state.runs.get(runId)?.state === "running") break;
      await Bun.sleep(50);
    }
    expect(state.runs.get(runId)?.state).toBe("running");
    const cancel = await request(`/tenants/${tenantId}/runs/${runId}/cancel`, { token: tok, method: "POST" });
    expect(cancel.status).toBe(200);
    const cancelBody = (await cancel.json()) as { runId: string; state: string; target: string };
    expect(cancelBody).toEqual({ runId, state: "cancelled", target: "running" });
    // Repeated Stop reports the SAME terminal outcome (no target, no second audit).
    const again = await request(`/tenants/${tenantId}/runs/${runId}/cancel`, { token: tok, method: "POST" });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ runId, state: "cancelled" });
    const auditRows = state.audit.list(100).filter((e) => e.target === runId && (e.action === "run.cancel" || e.action === "admin.run.cancel"));
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]!.actor).toBe(alice.principal);
    // The stream settles (killed turn: exit 143 = SIGTERM) — bytes already delivered stay
    // delivered, and the run record is terminal "cancelled".
    const text = await drain(res, 15_000).catch(() => "");
    expect(text).toContain('"exitCode":143');
    expect(state.runs.get(runId)?.state).toBe("cancelled");
  }, 30_000);

  test("cancelling a QUEUED run never spawns a process (no turn row) — distinct from an active stop", async () => {
    const alice = makeUser("alice-run-queued");
    const tok = tokenOf(alice.id);
    const { tenantId } = await createTenant(tok, "run-queued");
    // Run 1 holds the tenant lock (HOLD ~7s).
    const res1 = await request(`/tenants/${tenantId}/chat`, { token: tok, body: { message: "HOLD first" } });
    const run1 = res1.headers.get("x-run-id")!;
    for (let i = 0; i < 60; i++) {
      if (state.runs.get(run1)?.state === "running") break;
      await Bun.sleep(50);
    }
    // Run 2 queues behind run 1.
    const res2 = await request(`/tenants/${tenantId}/chat`, { token: tok, body: { message: "second" } });
    const run2 = res2.headers.get("x-run-id")!;
    // Cancel run 2 while QUEUED — the target is reported as "queued" and no process is killed.
    const cancel2 = await request(`/tenants/${tenantId}/runs/${run2}/cancel`, { token: tok, method: "POST" });
    expect(cancel2.status).toBe(200);
    expect(((await cancel2.json()) as { target: string }).target).toBe("queued");
    // Stop run 1 only once its process has printed: a turn row needs the session id, and
    // "running" alone can precede the first output on a loaded machine.
    await readUntil(res1, "Hello from fake hermes");
    // Let run 1 finish; run 2's turn must never start (no turn rows for it).
    await cancelRun(run1, tenantId, tok);
    await drain(res1, 15_000).catch(() => "");
    const text2 = await drain(res2, 20_000).catch(() => "");
    expect(text2).not.toContain("Hello from fake hermes"); // run 2 never produced a reply
    expect(state.runs.get(run2)?.state).toBe("cancelled");
    // The killed ACTIVE run 1 settles as a partial turn row (legacy cancel semantics); the
    // QUEUED run 2 spawns nothing and adds no row — exactly one row total.
    const rows = state.turns.list(tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.exitCode).toBe(143);
  }, 40_000);

  test("a shared-team member who is NOT the run owner gets the uniform 403; unknown run is 404", async () => {
    state.users.createGroup({ groupId: "rc-team", name: "RC Team" });
    const alice = makeUser("alice-run-shared");
    const bob = makeUser("bob-run-shared");
    state.users.addMembers("rc-team", [alice.principal, bob.principal]);
    const aTok = tokenOf(alice.id);
    const bTok = tokenOf(bob.id);
    const res = await request("/sessions", { token: aTok, body: { variant: "co-consult", group: "rc-team" } });
    const { tenantId } = (await res.json()) as { tenantId: string };
    await waitReady(tenantId);
    const chat = await request(`/tenants/${tenantId}/chat`, { token: aTok, body: { message: "HOLD shared" } });
    const runId = chat.headers.get("x-run-id")!;
    for (let i = 0; i < 60; i++) {
      if (state.runs.get(runId)?.state === "running") break;
      await Bun.sleep(50);
    }
    const denied = await request(`/tenants/${tenantId}/runs/${runId}/cancel`, { token: bTok, method: "POST" });
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe(JSON.stringify({ error: "forbidden" }, null, 2));
    expect(state.audit.list(100).some((e) => e.action === "run.cancel.denied" && e.actor === bob.principal && e.target === runId)).toBe(true);
    // Unknown run id / run id from another tenant → same 404.
    const unknown = await request(`/tenants/${tenantId}/runs/run-nope/cancel`, { token: aTok, method: "POST" });
    expect(unknown.status).toBe(404);
    // Cleanup the live run.
    await cancelRun(runId, tenantId, aTok);
    await drain(chat, 15_000).catch(() => "");
  }, 40_000);

  test("a password-set admin may stop a run and the audit names the ADMIN actor independently of the run owner", async () => {
    const alice = makeUser("alice-run-adminstop");
    const tok = tokenOf(alice.id);
    const admin = makeUser("root-run-admin", "admin");
    const adminTok = tokenOf(admin.id);
    const { tenantId } = await createTenant(tok, "run-adminstop");
    const chat = await request(`/tenants/${tenantId}/chat`, { token: tok, body: { message: "HOLD adminstop" } });
    const runId = chat.headers.get("x-run-id")!;
    for (let i = 0; i < 60; i++) {
      if (state.runs.get(runId)?.state === "running") break;
      await Bun.sleep(50);
    }
    const stop = await request(`/tenants/${tenantId}/runs/${runId}/cancel`, { token: adminTok, method: "POST" });
    expect(stop.status).toBe(200);
    expect(((await stop.json()) as { state: string }).state).toBe("cancelled");
    const row = state.audit.list(100).find((e) => e.action === "admin.run.cancel" && e.target === runId);
    expect(row).toBeDefined();
    expect(row!.actor).toBe(admin.principal); // admin actor recorded independently
    expect(row!.detail).toContain(`runOwner=${alice.principal}`);
    await drain(chat, 15_000).catch(() => "");
  }, 30_000);
});

async function cancelRun(runId: string, tenantId: string, token: string): Promise<Response> {
  return request(`/tenants/${tenantId}/runs/${runId}/cancel`, { token, method: "POST" });
}

// ── 2. Shared-team create idempotency ────────────────────────────────────────

describe("Stage 2 — shared-team create Idempotency-Key", () => {
  function sharedFixture() {
    const gid = `idem-${crypto.randomUUID().slice(0, 6)}`;
    state.users.createGroup({ groupId: gid, name: `Idem ${gid}` });
    const alice = makeUser(`alice-${gid}`);
    const bob = makeUser(`bob-${gid}`);
    state.users.addMembers(gid, [alice.principal, bob.principal]);
    return { gid, aliceTok: tokenOf(alice.id), bobTok: tokenOf(bob.id) };
  }

  test("a repeated Idempotency-Key returns the SAME stable status + body with idempotency-replayed", async () => {
    const { gid, aliceTok } = sharedFixture();
    const key = "idem-key-1";
    const first = await request("/sessions", { token: aliceTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid } });
    expect(first.status).toBe(202);
    const firstBody = await first.json();
    await waitReady((firstBody as { tenantId: string }).tenantId);
    const second = await request("/sessions", { token: aliceTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid } });
    // Stable response: SAME status (202, not 200 existing) and SAME body, replayed marker.
    expect(second.status).toBe(202);
    expect(second.headers.get("idempotency-replayed")).toBe("true");
    expect(await second.json()).toEqual(firstBody);
    // Without the header the normal idempotent-existing semantics apply (200 existing).
    const plain = await request("/sessions", { token: aliceTok, body: { variant: "co-consult", group: gid } });
    expect(plain.status).toBe(200);
    expect(((await plain.json()) as { existing?: boolean }).existing).toBe(true);
  });

  test("same key + different payload → 409 idempotency_key_conflict", async () => {
    const { gid, aliceTok } = sharedFixture();
    const key = "idem-key-2";
    const first = await request("/sessions", { token: aliceTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid, name: "one" } });
    expect(first.status).toBe(202);
    const conflict = await request("/sessions", { token: aliceTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid, name: "two" } });
    expect(conflict.status).toBe(409);
    const body = (await conflict.json()) as { code?: string };
    expect(body.code).toBe("idempotency_key_conflict");
  });

  test("the key is bound to the principal: another member's identical key is independent", async () => {
    const { gid, aliceTok, bobTok } = sharedFixture();
    const key = "idem-key-3";
    const a = await request("/sessions", { token: aliceTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid } });
    expect(a.status).toBe(202);
    const aBody = await a.json();
    const b = await request("/sessions", { token: bobTok, headers: { "idempotency-key": key }, body: { variant: "co-consult", group: gid } });
    // Bob's key is his own record: the shared team already exists → normal 200 existing,
    // NOT a replay of Alice's stored 202.
    expect(b.status).toBe(200);
    expect(b.headers.get("idempotency-replayed")).toBeNull();
    expect(((await b.json()) as { tenantId: string }).tenantId).toBe((aBody as { tenantId: string }).tenantId);
  });
});
