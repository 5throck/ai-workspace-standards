/**
 * Stream-revocation gate, END TO END over all four chat wirings (fix round 1 review
 * item 1 + item 8): the authorization context is captured at REQUEST ENTRY before any
 * await, re-validated AFTER ensureReady/provisioning (fail CLOSED — 401, no turn), the
 * guard is re-checked before spawning the turn, and the ≤5s heartbeat closes a stream
 * revoked mid-flight.
 *
 * Hermetic: a SLOW fake scaffold (lazy provisioning takes ~1.5s) and a fake hermes that
 * streams immediately then holds the turn open — so revocations can land inside the
 * await windows. Full request pipeline via handleRequest (no socket).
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

const SLOW_SCAFFOLD_MS = 1200;
const HERMES_HOLD_MS = 1500; // keeps the SSE stream open long enough to revoke mid-turn

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `gw-stream-${prefix}-`));
}

const workspaceDir = tempDir("ws");
ROOTS.push(workspaceDir);

// The scaffold sleeps so `await ensureReady` (lazy wires) and the native provisioning
// loop have a real await window in which a revocation can land.
const FAKE_SCAFFOLD = `import { mkdirSync, writeFileSync } from "node:fs";
const name = process.argv[2];
await Bun.sleep(${SLOW_SCAFFOLD_MS});
mkdirSync(\`Projects/\${name}/.hermes\`, { recursive: true });
writeFileSync(\`Projects/\${name}/AGENTS.md\`, "# fake tenant\\n");
`;

// The fake hermes emits its text immediately, holds the turn open (mid-stream revocation
// window), then finishes — the SSE stream is live between the first frame and the result.
const FAKE_HERMES = `const input = await Bun.stdin.text();
console.log('{"type":"system","subtype":"init","model":"fake-model","session_id":"sess-1","timestamp":1}')
console.log('{"type":"text","text":"Hello from fake hermes","timestamp":2}')
// The prompt carries HOLD7 when a test needs the turn to stay live past the 5s heartbeat.
await Bun.sleep(input.includes("HOLD7") ? 7000 : ${HERMES_HOLD_MS});
console.log('{"type":"result","session_id":"sess-1","exit_code":0,"text":"Hello from fake hermes","tokens":{"input":11,"output":7,"total":18},"duration_ms":5,"timestamp":3}')
`;

mkdirSync(join(workspaceDir, "scripts"), { recursive: true });
writeFileSync(join(workspaceDir, "scripts", "new-project.ts"), FAKE_SCAFFOLD);
const hermesBinDir = tempDir("bin");
ROOTS.push(hermesBinDir);
mkdirSync(hermesBinDir, { recursive: true });
const hermesBin = join(hermesBinDir, "fake-hermes.ts");
writeFileSync(hermesBin, FAKE_HERMES);
chmodSync(hermesBin, 0o755);

const cfg = loadConfig({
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
});
const state = createState(cfg);
for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);

afterAll(() => {
  for (const handle of CLOSEABLE) {
    try {
      handle.close();
    } catch {
      /* best effort */
    }
  }
  for (const dir of ROOTS) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmdirIfEmpty(join(workspaceDir, "Projects"));
});

/** True when NO tenant owned by this principal carries a turn row (lazy tenants are
 * keyed by owner; the sweep stays scoped so other tests' completed turns don't bleed in). */
function noTurnsFor(state: GatewayState, principal: string): boolean {
  return state.registry
    .list()
    .filter((t) => t.ownerPrincipal === principal)
    .every((t) => state.turns.list(t.tenantId).length === 0);
}

function makeUser(name: string, opts: { password?: string | null } = {}) {
  const user = state.users.createUser({ email: `${name}@stream.test`, name, password: opts.password ?? "password-1", role: "user" })!;
  return user;
}

function tokenOf(userId: string): string {
  return state.users.createSession(userId);
}

function request(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": "co-workspace" };
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }));
}

/** Drain an SSE body to completion, returning the concatenated text (bounded). */
async function drainSse(res: Response, maxMs = 30_000): Promise<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + maxMs;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("sse drain timed out");
    const chunk = await Promise.race([
      reader.read(),
      Bun.sleep(remaining).then(() => "timeout" as const),
    ]);
    if (chunk === "timeout") throw new Error("sse drain timed out");
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text;
}

// ── The four wirings, end to end ─────────────────────────────────────────────

describe("fix round 1 (item 1) — revocation during the await windows, all four wirings", () => {
  test("OpenAI wire: session destroyed DURING lazy provisioning → 401, no turn", async () => {
    const user = makeUser("openai-revoke");
    const token = tokenOf(user.id);
    const pending = request("/v1/chat/completions", { token, body: { model: "co-consult", stream: true, messages: [{ role: "user", content: "hi" }] } });
    await Bun.sleep(150); // inside resolveLazyTenant's provisioning await now
    state.users.destroySession(token); // revoke during the await
    const res = await pending;
    expect(res.status).toBe(401); // fail closed AFTER ensureReady — no turn started
    const body = await res.json();
    expect((body as { error: string }).error).toBe("sign-in required");
    expect(noTurnsFor(state, user.principal)).toBe(true);
  });

  test("OpenAI wire: entitlement bump DURING lazy provisioning → 401, no turn", async () => {
    const user = makeUser("openai-bump");
    const token = tokenOf(user.id);
    const pending = request("/v1/chat/completions", { token, body: { model: "co-consult", stream: true, messages: [{ role: "user", content: "hi" }] } });
    await Bun.sleep(150);
    state.users.createGroup({ groupId: "bump-oai", name: "Bump OAI" });
    state.users.addMembers("bump-oai", [user.principal]); // entitlement change mid-await
    const res = await pending;
    expect(res.status).toBe(401);
    expect(noTurnsFor(state, user.principal)).toBe(true);
  });

  test("Anthropic wire: session destroyed DURING lazy provisioning → 401, no turn", async () => {
    const user = makeUser("anthropic-revoke");
    const token = tokenOf(user.id);
    const pending = request("/v1/messages", { token, body: { model: "co-consult", stream: true, max_tokens: 64, messages: [{ role: "user", content: "hi" }] } });
    await Bun.sleep(150);
    state.users.destroySession(token);
    const res = await pending;
    expect(res.status).toBe(401);
    expect(noTurnsFor(state, user.principal)).toBe(true);
  });

  test("Gemini wire: session destroyed DURING lazy provisioning → 401, no turn", async () => {
    const user = makeUser("gemini-revoke");
    const token = tokenOf(user.id);
    const pending = request("/v1beta/models/co-consult:streamGenerateContent", { token, body: { contents: [{ role: "user", parts: [{ text: "hi" }] }] } });
    await Bun.sleep(150);
    state.users.destroySession(token);
    const res = await pending;
    expect(res.status).toBe(401);
    expect(noTurnsFor(state, user.principal)).toBe(true);
  });

  test("native chat: session destroyed during the PROVISIONING stream phase → stream closes, no turn", async () => {
    const user = makeUser("native-provision-revoke");
    const token = tokenOf(user.id);
    const created = await request("/sessions", { token, body: { variant: "co-consult", name: "provision-revoke" } });
    expect(created.status).toBe(202);
    const { tenantId } = (await created.json()) as { tenantId: string };
    expect(state.registry.get(tenantId)!.status).toBe("provisioning");
    const pending = request(`/tenants/${tenantId}/chat`, { token, body: { message: "hello" } });
    await Bun.sleep(150); // inside the provisioning stream phase
    state.users.destroySession(token);
    const res = await pending;
    expect(res.status).toBe(200); // the stream OPENED (provisioning progress), then...
    const text = await drainSse(res, 15_000);
    // ...the guard closed it within the provisioning loop — the turn NEVER spawned.
    expect(text).not.toContain('"type":"done"');
    expect(text).not.toContain("Hello from fake hermes");
    expect(state.turns.list(tenantId)).toHaveLength(0); // the turn never spawned
  });

  test("native chat: session destroyed mid-TURN (heartbeat contract) → stream closes without the result", async () => {
    const user = makeUser("native-midstream-revoke");
    const token = tokenOf(user.id);
    const created = await request("/sessions", { token, body: { variant: "co-consult", name: "midstream-revoke" } });
    const { tenantId } = (await created.json()) as { tenantId: string };
    // Wait for provisioning to finish (slow scaffold), then chat.
    for (let i = 0; i < 40; i++) {
      if (state.registry.get(tenantId)!.status === "ready") break;
      await Bun.sleep(100);
    }
    expect(state.registry.get(tenantId)!.status).toBe("ready");
    const pending = request(`/tenants/${tenantId}/chat`, { token, body: { message: "hello HOLD7" } });
    const res = await pending;
    // The turn is now live (fake hermes holds ~7s — past the 5s heartbeat); revoke mid-stream.
    await Bun.sleep(300);
    state.users.destroySession(token);
    const text = await drainSse(res, 20_000);
    // The ≤5s heartbeat guard closes the stream: the done frame must NOT arrive.
    expect(text).toContain("Hello from fake hermes"); // bytes already delivered stay delivered
    expect(text).not.toContain('"type":"done"');
  }, 30_000);

  test("OpenAI wire NON-STREAM: session destroyed before the turn spawns → 401, no turn", async () => {
    const user = makeUser("openai-nonstream-revoke");
    const token = tokenOf(user.id);
    const pending = request("/v1/chat/completions", { token, body: { model: "co-consult", stream: false, messages: [{ role: "user", content: "hi" }] } });
    await Bun.sleep(150);
    state.users.destroySession(token);
    const res = await pending;
    expect(res.status).toBe(401);
    expect(noTurnsFor(state, user.principal)).toBe(true);
  });

  test("the happy path still streams for a live session (the gates did not over-close)", async () => {
    const user = makeUser("happy-stream");
    const token = tokenOf(user.id);
    const created = await request("/sessions", { token, body: { variant: "co-consult", name: "happy-stream" } });
    const { tenantId } = (await created.json()) as { tenantId: string };
    for (let i = 0; i < 40; i++) {
      if (state.registry.get(tenantId)!.status === "ready") break;
      await Bun.sleep(100);
    }
    const res = await request(`/tenants/${tenantId}/chat`, { token, body: { message: "hello" } });
    expect(res.status).toBe(200);
    const text = await drainSse(res, 20_000);
    expect(text).toContain('"type":"done"');
    expect(state.turns.list(tenantId).length).toBe(1);
  }, 30_000);
});
