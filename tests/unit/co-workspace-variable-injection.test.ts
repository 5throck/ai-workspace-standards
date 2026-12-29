/**
 * Stage 4A delivery/injection tests (design 2026-12-19 co-workspace environment variables
 * §3, §4, §5, §10 stage 4): caller-kind resolution, turn identity, effective-set delivery
 * for every runtime/isolation mode, injection policy refusals, redaction, last_injected_at,
 * scrub markers, name rules and budgets.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { TurnStore } from "../../services/co-workspace/src/tenant-files";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import type { HermesTurnResult } from "../../services/co-workspace/src/hermes";
import { runChat } from "../../services/co-workspace/src/chat";
import { resolveCallerKind } from "../../services/co-workspace/src/access";
import { HttpError } from "../../services/co-workspace/src/http";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import {
  BROKER_POLICY_VERSION,
  MAX_CREATE_BODY_BYTES,
  MAX_ENV_TOTAL_CHARS,
} from "../../services/co-workspace/src/docker-broker-policy";
import {
  MAX_STORE_BUDGET_BYTES,
  assertEnvTotalBudget,
  assertNoVariableNameCollisions,
  assertStoreBudget,
  computeStoreBudget,
  recordVariableInjectAudit,
  worstCaseJsonEscapedBytes,
} from "../../services/co-workspace/src/variable-delivery";

const posixOnly = process.platform === "win32";
const KEY1 = Buffer.alloc(32, 0x71);
const INSTALL = Buffer.alloc(16, 0x81);
function ringText(): string {
  return `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`;
}

const ROOTS: string[] = [];
function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-inj-${label}-`));
  ROOTS.push(dir);
  return dir;
}
function closeState(state: GatewayState): void {
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
    try {
      store.close();
    } catch {
      /* already closed */
    }
  }
}
afterAll(() => {
  for (const dir of ROOTS) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    } catch {
      /* best effort */
    }
  }
});

interface GwOpts {
  root?: string;
  dataDir?: string;
  variables?: "off" | "store" | "inject";
  isolation?: "docker" | "process";
  runtime?: "hermes" | "claude" | "codex" | "antigravity";
  dataVolume?: string;
  processAck?: boolean;
  provider?: string;
  llmApiKey?: string;
  llmBaseUrl?: string;
  hermesBin?: string;
  claudeBin?: string;
  codexBin?: string;
  agyBin?: string;
  dockerBin?: string;
  env?: Record<string, string>;
}

function createGateway(label: string, opts: GwOpts = {}): { state: GatewayState; root: string; dataDir: string; ringPath: string } {
  const root = opts.root ?? makeRoot(label);
  const dataDir = opts.dataDir ?? join(root, "data");
  const ringPath = join(root, "ring.key");
  if (!existsSync(ringPath)) {
    writeFileSync(ringPath, ringText());
    chmodSync(ringPath, 0o600);
  }
  const keyFile = join(root, "api-keys.txt");
  writeFileSync(keyFile, "bearer-test-key:bearer-label\nattach-test-key:attach-label,,spoke-attach\n");
  chmodSync(keyFile, 0o600);
  const env: Record<string, string | undefined> = {
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: join(root, "workspace"),
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_VARIABLES: opts.variables ?? "inject",
    CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
    CO_WORKSPACE_ISOLATION: opts.isolation ?? "docker",
    CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    CO_WORKSPACE_API_KEYS: "bearer-test-key",
    CO_WORKSPACE_API_KEYS_FILE: keyFile,
    CO_WORKSPACE_INSTANCE_ID: "default",
    CO_WORKSPACE_LLM_PROVIDER: opts.provider ?? "none",
    CO_WORKSPACE_RUNTIME: opts.runtime ?? "hermes",
    ...(opts.llmApiKey ? { CO_WORKSPACE_LLM_API_KEY: opts.llmApiKey } : {}),
    ...(opts.llmBaseUrl ? { CO_WORKSPACE_LLM_BASE_URL: opts.llmBaseUrl } : {}),
    ...(opts.hermesBin ? { HERMES_BIN: opts.hermesBin } : {}),
    ...(opts.claudeBin ? { CO_WORKSPACE_CLAUDE_BIN: opts.claudeBin } : {}),
    ...(opts.codexBin ? { CO_WORKSPACE_CODEX_BIN: opts.codexBin } : {}),
    ...(opts.agyBin ? { CO_WORKSPACE_ANTIGRAVITY_BIN: opts.agyBin } : {}),
    ...(opts.dockerBin ? { CO_WORKSPACE_DOCKER_BIN: opts.dockerBin } : {}),
    ...(opts.dataVolume ? { CO_WORKSPACE_DATA_VOLUME: opts.dataVolume, CO_WORKSPACE_BROKER_TOKEN: "broker-token" } : {}),
    ...(opts.processAck ? { CO_WORKSPACE_VARS_PROCESS_ACK: "1" } : {}),
    ...opts.env,
  };
  const state = createState(loadConfig(env as Record<string, string>));
  return { state, root, dataDir, ringPath };
}

function makeTenant(state: GatewayState, owner = "alice"): TenantRecord {
  const rec = state.registry.create({
    variant: "co-consult",
    name: `t-${crypto.randomUUID().slice(0, 8)}`,
    ownerPrincipal: owner,
  });
  mkdirSync(rec.projectDir, { recursive: true });
  mkdirSync(rec.hermesHome, { recursive: true });
  rec.status = "ready";
  state.registry.upsert(rec);
  return state.registry.get(rec.tenantId)!;
}

function makeAttachTenant(state: GatewayState): TenantRecord {
  const hub = join(state.cfg.workspaceDir, "Projects", `co-${crypto.randomUUID().slice(0, 6)}`);
  mkdirSync(join(hub, "tickets"), { recursive: true });
  const rec = state.registry.create({
    variant: "co-consult",
    name: `a-${crypto.randomUUID().slice(0, 8)}`,
    kind: "attached",
    attachHub: hub,
    projectDir: hub,
    ownerPrincipal: "spoke-attach",
  });
  mkdirSync(join(dirname(rec.hermesHome), "project"), { recursive: true });
  mkdirSync(rec.hermesHome, { recursive: true });
  rec.status = "ready";
  state.registry.upsert(rec);
  return state.registry.get(rec.tenantId)!;
}

function writeVar(
  state: GatewayState,
  opts: {
    scope?: "platform" | "team";
    tenantId?: string;
    name: string;
    value: string;
    kind?: "plain" | "secret";
    injectFor?: string[];
  },
) {
  return state.variables.writeVariable({
    scope: opts.scope ?? "team",
    scopeId: opts.scope === "platform" ? "" : (opts.tenantId ?? ""),
    name: opts.name,
    value: opts.value,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.injectFor ? { injectFor: opts.injectFor } : {}),
    expectedVersion: 0,
    actor: "alice",
  });
}

function auditRows(state: GatewayState, action: string) {
  return state.audit.query({ action, page: 1, size: 200 }).entries.map((e) => ({
    actor: e.actor,
    action: e.action,
    target: e.target,
    detail: e.detail ?? "",
  }));
}

function stubBrokerLimits(state: GatewayState, response?: Record<string, unknown>): { calls: { n: number } } {
  const calls = { n: 0 };
  const body =
    response ??
    {
      ok: true,
      policyVersion: BROKER_POLICY_VERSION,
      maxCreateBodyBytes: MAX_CREATE_BODY_BYTES,
      maxEnvTotalChars: MAX_ENV_TOTAL_CHARS,
    };
  state.brokerLimits = new BrokerLimitsClient({
    env: () => ({ DOCKER_HOST: "tcp://docker-broker:2375" }),
    fetchImpl: async () => {
      calls.n += 1;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  return { calls };
}

function writeExe(root: string, name: string, body: string): string {
  const p = join(root, name);
  writeFileSync(p, body);
  chmodSync(p, 0o755);
  return p;
}

function processRuntimeScript(capture: string, kind: "hermes" | "claude" | "codex" | "antigravity"): string {
  const cap = JSON.stringify(capture);
  let events = "";
  if (kind === "hermes") {
    events = `
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
console.log(JSON.stringify({ type: "text", text: "echo:" + secret }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "final:" + secret, tokens: { input: 1, output: 2, total: 3 } }));
`;
  } else if (kind === "claude") {
    events = `
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-claude" }));
console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "echo:" + secret }], usage: {} } }));
console.log(JSON.stringify({ type: "result", subtype: "success", session_id: "sess-claude", result: "final:" + secret, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
`;
  } else if (kind === "codex") {
    events = `
console.log(JSON.stringify({ type: "thread.started", thread_id: "sess-codex" }));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "echo:" + secret } }));
console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
`;
  } else {
    events = `
console.log(JSON.stringify({ event: "init", conversation_id: "sess-agy" }));
console.log(JSON.stringify({ event: "step_update", step_update: { state: "ACTIVE", step_type: "agent_response", text_delta: "echo:" + secret } }));
console.log(JSON.stringify({ event: "result", result: { conversation_id: "sess-agy", status: "SUCCESS", response: "final:" + secret, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } } }));
`;
  }
  return `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
const secret = process.env.MY_SECRET ?? "";
writeFileSync(${cap}, JSON.stringify({ argv: process.argv, env: process.env }));
await Bun.stdin.text().catch(() => "");
${events}
`;
}

function fakeDockerScript(capture: string): string {
  const cap = JSON.stringify(capture);
  return `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
await Bun.stdin.text();
writeFileSync(${cap}, JSON.stringify({ argv: process.argv, env: process.env }));
const argv = process.argv;
const i = argv.indexOf("--entrypoint");
const ep = i >= 0 ? String(argv[i + 1] ?? "") : "";
const secret = process.env.MY_SECRET ?? "";
if (ep.includes("claude")) {
  console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-claude" }));
  console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "echo:" + secret }], usage: {} } }));
  console.log(JSON.stringify({ type: "result", subtype: "success", session_id: "sess-claude", result: "final:" + secret, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
} else if (ep.includes("codex")) {
  console.log(JSON.stringify({ type: "thread.started", thread_id: "sess-codex" }));
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "echo:" + secret } }));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
} else {
  console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
  console.log(JSON.stringify({ type: "text", text: "echo:" + secret }));
  console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "final:" + secret, tokens: { input: 1, output: 2, total: 3 } }));
}
`;
}

function readCapture(path: string): { argv: string[]; env: Record<string, string> } {
  expect(existsSync(path)).toBe(true);
  return JSON.parse(readFileSync(path, "utf8")) as { argv: string[]; env: Record<string, string> };
}

async function expectHttpError(promise: Promise<unknown>, status: number, code?: string): Promise<HttpError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(status);
    if (code !== undefined) expect(he.code).toBe(code);
    return he;
  }
  throw new Error("expected HttpError, but the call resolved");
}

function expectSyncHttpError(fn: () => unknown, status: number, code?: string): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(status);
    if (code !== undefined) expect(he.code).toBe(code);
    return;
  }
  throw new Error("expected HttpError, but the call succeeded");
}

/** Insert a raw row directly (tests reserved/invalid direct-DB names; never decrypts). */
function rawInsertVariable(
  state: GatewayState,
  rec: TenantRecord,
  opts: { name: string; kind?: "plain" | "secret"; injectFor?: string[]; scope?: "platform" | "team" },
): string {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const kind = opts.kind ?? "plain";
  const scope = opts.scope ?? "team";
  const scopeId = scope === "platform" ? "" : rec.tenantId;
  const injectFor = opts.injectFor ?? (kind === "secret" ? ["session", "bearer"] : ["session", "bearer", "attach"]);
  state.variables.db
    .query(
      `INSERT INTO variables (id, scope, scope_id, name, kind, ciphertext, nonce, wrapped_dek, wrap_nonce,
         kek_version, value_bytes, inject_for, description, version, created_at, updated_at, updated_by, last_injected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?, 'tester', NULL)`,
    )
    .run(
      id,
      scope,
      scopeId,
      opts.name,
      kind,
      Buffer.from([1, 2, 3, 4]),
      Buffer.alloc(12),
      Buffer.alloc(48),
      Buffer.alloc(12),
      1,
      4,
      JSON.stringify(injectFor),
      now,
      now,
    );
  return id;
}

async function turn(
  state: GatewayState,
  rec: TenantRecord,
  callerKind: "session" | "admin" | "bearer" | "attach" | "none",
  principal: string | undefined = "alice",
): Promise<HermesTurnResult> {
  return runChat(state, rec, "hi", undefined, undefined, principal ?? null, undefined, callerKind);
}

// ── Caller-kind resolution ──────────────────────────────────────────────────────────────

describe("resolveCallerKind", () => {
  const gw = createGateway("callers", { variables: "store", isolation: "docker" });
  const state = gw.state;
  const root = gw.root;
  function user(principal: string, role: "user" | "admin" = "user"): { principal: string; token: string } {
    const u = state.users.createUser({
      email: `${principal}@example.test`,
      name: principal,
      password: "password-1234",
      role,
    });
    if (!u) throw new Error("fixture user");
    return { principal: u.principal, token: state.users.createSession(u.id) };
  }
  const alice = user("alice");
  const bob = user("bob");
  const adminInGroup = user("admin-in-group", "admin");
  const adminOut = user("admin-out", "admin");
  state.users.createGroup({ groupId: "g1", name: "g1" });
  state.users.addMembers("g1", [alice.principal, bob.principal, adminInGroup.principal]);
  const personal = state.registry.create({ variant: "co-consult", name: "p", ownerPrincipal: alice.principal });
  const shared = state.registry.create({
    variant: "co-consult",
    name: "s",
    teamKind: "shared",
    ownerGroup: "g1",
    ownerPrincipal: "group:g1",
  });
  mkdirSync(join(root, "x"), { recursive: true });

  const reqSession = (token: string) => new Request("http://x/", { headers: { cookie: `gw_session=${token}` } });
  const reqBearer = (key: string) => new Request("http://x/", { headers: { authorization: `Bearer ${key}` } });

  test("owner session and group member session resolve to session before admin check", () => {
    expect(resolveCallerKind(state, reqSession(alice.token), personal)).toBe("session");
    expect(resolveCallerKind(state, reqSession(alice.token), shared)).toBe("session");
    expect(resolveCallerKind(state, reqSession(bob.token), shared)).toBe("session");
    expect(resolveCallerKind(state, reqSession(adminInGroup.token), shared)).toBe("session");
    expect(resolveCallerKind(state, reqSession(bob.token), personal)).toBe("none");
  });

  test("administrator outside owner/group resolves admin; no identity resolves none", () => {
    expect(resolveCallerKind(state, reqSession(adminOut.token), personal)).toBe("admin");
    expect(resolveCallerKind(state, reqSession(adminOut.token), shared)).toBe("admin");
    expect(resolveCallerKind(state, new Request("http://x/"), shared)).toBe("none");
    expect(resolveCallerKind(state, reqBearer("junk-key"), shared)).toBe("none");
  });

  test("key credentials: spoke-scoped key resolves attach, other valid key resolves bearer", () => {
    expect(resolveCallerKind(state, reqBearer("bearer-test-key"), shared)).toBe("bearer");
    expect(resolveCallerKind(state, reqBearer("attach-test-key"), shared)).toBe("attach");
    // x-api-key header style too
    expect(
      resolveCallerKind(state, new Request("http://x/", { headers: { "x-api-key": "attach-test-key" } }), personal),
    ).toBe("attach");
  });

  test("cleanup", () => {
    closeState(state);
  });
});

describe("TurnStore caller_kind and turn_id", () => {
  test("legacy rows read NULL; new records store callerKind and turnId", () => {
    const root = makeRoot("turnstore");
    const dataDir = join(root, "data");
    mkdirSync(join(dataDir, "tenants"), { recursive: true });
    const legacy = new Database(join(dataDir, "tenants", "turns.db"));
    legacy.exec(`CREATE TABLE turns (
      tenant_id TEXT NOT NULL, seq INTEGER NOT NULL, session_id TEXT, exit_code INTEGER,
      final_text TEXT, input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0,
      at TEXT NOT NULL, acting_principal TEXT, PRIMARY KEY (tenant_id, seq)
    );`);
    legacy
      .query("INSERT INTO turns (tenant_id, seq, session_id, exit_code, final_text, input_tokens, output_tokens, at, acting_principal) VALUES (?, 1, 's0', 0, 'legacy', 1, 2, ?, 'alice')")
      .run("t-legacy", new Date().toISOString());
    legacy.close();
    const store = new TurnStore(dataDir);
    try {
      const id = crypto.randomUUID();
      store.record("t-legacy", {
        sessionId: "s1",
        exitCode: 0,
        finalText: "new",
        inputTokens: 3,
        outputTokens: 4,
        actingPrincipal: "alice",
        callerKind: "bearer",
        turnId: id,
      });
      const rows = store.list("t-legacy");
      expect(rows.length).toBe(2);
      expect(rows[0]!.callerKind).toBe("bearer");
      expect(rows[0]!.turnId).toBe(id);
      expect(rows[1]!.callerKind).toBeNull();
      expect(rows[1]!.turnId).toBeNull();
    } finally {
      store.close();
    }
  });
});

// ── Store mode vs off mode ──────────────────────────────────────────────────────────────

describe("store mode and off mode turn behavior", () => {
  test.skipIf(posixOnly)("store mode records names, never injects/decrypts/refuses or writes a marker", async () => {
    const root = makeRoot("store");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("store", { root, variables: "store", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      writeVar(state, { scope: "platform", name: "PLAIN_VAR", value: "plain-value-123", kind: "plain" });
      writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "SECRET_TOKEN", value: "secret-value-123456", kind: "secret" });
      // Tamper the secret ciphertext: store mode never decrypts or refuses sealed rows.
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE name = 'SECRET_TOKEN'").run(Buffer.from("bad"));
      const result = await turn(state, rec, "session", "alice");
      expect(result.sessionId).toBe("sess-hermes");
      const cap = readCapture(capture);
      expect(cap.env.PLAIN_VAR).toBeUndefined();
      expect(cap.env.SECRET_TOKEN).toBeUndefined();
      expect(state.variables.listScrubPending()).toEqual([]);
      const audits = auditRows(state, "variable.inject");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.actor).toBe("alice");
      expect(audits[0]!.target).toBe(`team:${rec.tenantId}`);
      const m = /^turn_id=([0-9a-f-]+) caller=session names=(.*)$/.exec(audits[0]!.detail);
      expect(m).toBeTruthy();
      expect(m![2]).toBe("PLAIN_VAR,SECRET_TOKEN");
      const row = state.turns.list(rec.tenantId)[0]!;
      expect(row.callerKind).toBe("session");
      expect(row.turnId).toBe(m![1]);
      expect(state.variables.getRowByName("platform", "", "PLAIN_VAR")!.lastInjectedAt).toBeNull();
    } finally {
      closeState(state);
    }
  }, 15_000);

  test.skipIf(posixOnly)("off mode resolves nothing, injects nothing and audits no variable.inject row", async () => {
    const root = makeRoot("off");
    const capture = join(root, "cap.json");
    const bin = writeExe(root, "fake-hermes.ts", processRuntimeScript(capture, "hermes"));
    const gw = createGateway("off", { root, variables: "off", isolation: "process", hermesBin: bin });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      await turn(state, rec, "session", "alice");
      const cap = readCapture(capture);
      expect(cap.env.PLAIN_VAR).toBeUndefined();
      expect(auditRows(state, "variable.inject")).toEqual([]);
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 15_000);
});

// ── Process isolation delivery, per runtime ─────────────────────────────────────────────

describe("inject mode process isolation (plain only with ACK, secrets excluded)", () => {
  const SECRET_VALUE = "super-secret-value-123456";
  const runtimes: Array<{
    kind: "hermes" | "claude" | "codex" | "antigravity";
    binKey: "hermesBin" | "claudeBin" | "codexBin" | "agyBin";
  }> = [
    { kind: "hermes", binKey: "hermesBin" },
    { kind: "claude", binKey: "claudeBin" },
    { kind: "codex", binKey: "codexBin" },
    { kind: "antigravity", binKey: "agyBin" },
  ];

  for (const { kind, binKey } of runtimes) {
    test.skipIf(posixOnly)(`${kind}: child env holds the filtered effective set; argv/redaction/audit/marker/turn row`, async () => {
      const root = makeRoot(`proc-${kind}`);
      const capture = join(root, "cap.json");
      const bin = writeExe(root, `fake-${kind}.ts`, processRuntimeScript(capture, kind));
      const gw = createGateway(`proc-${kind}`, {
        root,
        variables: "inject",
        isolation: "process",
        runtime: kind,
        processAck: true,
        [binKey]: bin,
      });
      const state = gw.state;
      try {
        const rec = makeTenant(state);
        writeVar(state, { scope: "platform", name: "SHARED_NAME", value: "platform-value", kind: "plain" });
        writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "SHARED_NAME", value: "team-value", kind: "plain" });
        writeVar(state, { scope: "platform", name: "APP_URL", value: "https://plain.example.test", kind: "plain" });
        writeVar(state, { scope: "platform", name: "ADMIN_ONLY", value: "admin-plain", kind: "plain", injectFor: ["admin"] });
        writeVar(state, { scope: "platform", name: "BEARER_ONLY", value: "bearer-plain", kind: "plain", injectFor: ["bearer"] });
        const result = await turn(state, rec, "session", "alice");
        expect(result.exitCode).toBe(0);
        const cap = readCapture(capture);
        // Process isolation excludes secret rows; effective plain set only, with team override.
        expect(cap.env.APP_URL).toBe("https://plain.example.test");
        expect(cap.env.SHARED_NAME).toBe("team-value");
        expect(cap.env.MY_SECRET).toBeUndefined();
        expect(cap.env.ADMIN_ONLY).toBeUndefined();
        expect(cap.env.BEARER_ONLY).toBeUndefined();
        expect(cap.env.PATH).toBeDefined();
        expect(cap.env.CO_WORKSPACE_API_KEYS).toBeUndefined();
        expect(cap.argv.join("\u0000")).not.toContain("team-value");
        // No secret injected -> no scrub marker; plain names audited.
        expect(state.variables.listScrubPending()).toEqual([]);
        const audits = auditRows(state, "variable.inject");
        expect(audits).toHaveLength(1);
        expect(audits[0]!.detail).toMatch(/^turn_id=[0-9a-f-]+ caller=session names=APP_URL,SHARED_NAME$/);
        const turnRow = state.turns.list(rec.tenantId)[0]!;
        const turnId = /^turn_id=([0-9a-f-]+)/.exec(audits[0]!.detail)![1]!;
        expect(turnRow.turnId).toBe(turnId);
        expect(turnRow.callerKind).toBe("session");
        expect(turnRow.actingPrincipal).toBe("alice");
        expect(state.variables.getRowByName("team", rec.tenantId, "SHARED_NAME")!.lastInjectedAt).toBeTruthy();
        expect(state.variables.getRowByName("platform", "", "APP_URL")!.lastInjectedAt).toBeTruthy();
      } finally {
        closeState(state);
      }
    }, 15_000);
  }

  test.skipIf(posixOnly)("caller kind filtering and defaults: bearer/admin/none per inject_for", async () => {
    const root = makeRoot("proc-callers");
    const capture = join(root, "cap.json");
    const bin = writeExe(root, "fake-hermes.ts", processRuntimeScript(capture, "hermes"));
    const gw = createGateway("proc-callers", { root, variables: "inject", isolation: "process", processAck: true, hermesBin: bin });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      writeVar(state, { scope: "platform", name: "PLAIN_DEFAULT", value: "plain-default" });
      writeVar(state, { scope: "platform", name: "BEARER_ONLY", value: "bearer-only", injectFor: ["bearer"] });
      writeVar(state, { scope: "platform", name: "ADMIN_ONLY", value: "admin-only", injectFor: ["admin"] });

      await turn(state, rec, "bearer", "bearer-principal");
      let cap = readCapture(capture);
      expect(cap.env.PLAIN_DEFAULT).toBe("plain-default");
      expect(cap.env.BEARER_ONLY).toBe("bearer-only");
      expect(cap.env.ADMIN_ONLY).toBeUndefined();

      await turn(state, rec, "admin", "admin-principal");
      cap = readCapture(capture);
      expect(cap.env.ADMIN_ONLY).toBe("admin-only");
      expect(cap.env.PLAIN_DEFAULT).toBeUndefined();

      // none injects nothing at all; audit still records the turn with empty names.
      const before = auditRows(state, "variable.inject").length;
      await turn(state, rec, "none", undefined);
      cap = readCapture(capture);
      expect(cap.env.PLAIN_DEFAULT).toBeUndefined();
      expect(cap.env.ADMIN_ONLY).toBeUndefined();
      expect(cap.env.BEARER_ONLY).toBeUndefined();
      const audits = auditRows(state, "variable.inject");
      expect(audits.length).toBe(before + 1);
      expect(audits[0]!.detail).toMatch(/caller=none names=$/);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test.skipIf(posixOnly)("process isolation without ACK injects nothing and runs", async () => {
    const root = makeRoot("proc-noack");
    const capture = join(root, "cap.json");
    const bin = writeExe(root, "fake-hermes.ts", processRuntimeScript(capture, "hermes"));
    const gw = createGateway("proc-noack", { root, variables: "inject", isolation: "process", hermesBin: bin });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      writeVar(state, { scope: "platform", name: "PLAIN_DEFAULT", value: "plain-default" });
      const res = await turn(state, rec, "session", "alice");
      expect(res.exitCode).toBe(0);
      const cap = readCapture(capture);
      expect(cap.env.PLAIN_DEFAULT).toBeUndefined();
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(auditRows(state, "variable.inject")[0]!.detail).toMatch(/names=$/);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test.skipIf(posixOnly)("process isolation with ACK excludes an existing secret row (no marker, no refusal)", async () => {
    const root = makeRoot("proc-secret");
    const capture = join(root, "cap.json");
    // First write a secret row under a Docker-isolated store in the same data dir.
    const dockerGw = createGateway("proc-secret-docker", { root, variables: "inject", isolation: "docker" });
    const dockerState = dockerGw.state;
    writeVar(dockerState, { scope: "platform", name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });
    writeVar(dockerState, { scope: "platform", name: "PLAIN_DEFAULT", value: "plain-default" });
    closeState(dockerState);

    const bin = writeExe(root, "fake-hermes.ts", processRuntimeScript(capture, "hermes"));
    const gw = createGateway("proc-secret", {
      root,
      dataDir: dockerGw.dataDir,
      variables: "inject",
      isolation: "process",
      processAck: true,
      hermesBin: bin,
    });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      const res = await turn(state, rec, "session", "alice");
      expect(res.exitCode).toBe(0);
      const cap = readCapture(capture);
      expect(cap.env.MY_SECRET).toBeUndefined();
      expect(cap.env.PLAIN_DEFAULT).toBe("plain-default");
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(auditRows(state, "variable.inject")[0]!.detail).toMatch(/names=PLAIN_DEFAULT$/);
    } finally {
      closeState(state);
    }
  }, 20_000);
});

// ── Docker delivery, markers, redaction, attach/volume policy ───────────────────────────

describe("inject mode Docker isolation (bind/attach/volume)", () => {
  const SECRET_VALUE = "docker-secret-value-123456";

  test.skipIf(posixOnly)("hermes bind Docker: bare -e names, values in CLI env, secret output redacted, marker/audit/turn row", async () => {
    const root = makeRoot("docker-hermes");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("docker-hermes", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      const broker = stubBrokerLimits(state);
      const rec = makeTenant(state);
      writeVar(state, { scope: "platform", name: "PLAIN_VAR", value: "plain-docker-value", kind: "plain" });
      const secret = writeVar(state, { scope: "platform", name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });
      const res = await turn(state, rec, "session", "alice");
      expect(res.exitCode).toBe(0);
      // Secret literal redacted from both emitted events (runtime adapter) and finalText.
      expect(res.finalText).toContain("[redacted:MY_SECRET]");
      expect(res.finalText).not.toContain(SECRET_VALUE);
      const cap = readCapture(capture);
      expect(cap.env.PLAIN_VAR).toBe("plain-docker-value");
      expect(cap.env.MY_SECRET).toBe(SECRET_VALUE);
      // Every store variable reaches docker as bare -e NAME; no value appears in argv.
      const argv = cap.argv;
      expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "PLAIN_VAR")).toBe(true);
      expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "MY_SECRET")).toBe(true);
      expect(argv.join("\u0000")).not.toContain(SECRET_VALUE);
      expect(argv.join("\u0000")).not.toContain("plain-docker-value");
      expect(broker.calls.n).toBe(1);
      // A successful post-turn scrub clears the marker; no scrub failure was audited.
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(auditRows(state, "variables.scrub.failed")).toEqual([]);
      const audits = auditRows(state, "variable.inject");
      expect(audits[0]!.actor).toBe("alice");
      expect(audits[0]!.target).toBe(`team:${rec.tenantId}`);
      const m = /^turn_id=([0-9a-f-]+) caller=session names=MY_SECRET,PLAIN_VAR$/.exec(audits[0]!.detail)!;
      expect(m).toBeTruthy();
      const turnRow = state.turns.list(rec.tenantId)[0]!;
      expect(turnRow.turnId).toBe(m[1]);
      expect(turnRow.callerKind).toBe("session");
      expect(turnRow.finalText).toContain("[redacted:MY_SECRET]");
      expect(turnRow.finalText).not.toContain(SECRET_VALUE);
      // Selected rows updated, no secret in config/turn files.
      expect(state.variables.getRowByName("platform", "", "MY_SECRET")!.lastInjectedAt).toBeTruthy();
      expect(state.variables.getRowByName("platform", "", "PLAIN_VAR")!.lastInjectedAt).toBeTruthy();
      const cfgText = readFileSync(join(rec.hermesHome, "config.yaml"), "utf8");
      expect(cfgText).not.toContain(SECRET_VALUE);
      expect(cfgText).not.toContain("plain-docker-value");
      // At-rest registry bytes carry ciphertext only, never the raw secret value.
      expect(readFileSync(state.variables.registryPath).includes(Buffer.from(SECRET_VALUE))).toBe(false);
      const wal = `${state.variables.registryPath}-wal`;
      if (existsSync(wal)) expect(readFileSync(wal).includes(Buffer.from(SECRET_VALUE))).toBe(false);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test.skipIf(posixOnly)("claude and codex Docker runtimes receive store env and bare -e names (no values in argv)", async () => {
    for (const runtime of ["claude", "codex"] as const) {
      const root = makeRoot(`docker-${runtime}`);
      const capture = join(root, "cap.json");
      const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
      const provider = runtime === "claude" ? "anthropic" : "openai";
      const gw = createGateway(`docker-${runtime}`, {
        root,
        variables: "inject",
        isolation: "docker",
        runtime,
        provider,
        llmApiKey: "provider-key-value-123456",
        dockerBin,
      });
      const state = gw.state;
      try {
        stubBrokerLimits(state);
        const rec = makeTenant(state);
        writeVar(state, { scope: "platform", name: "PLAIN_VAR", value: "plain-docker-value", kind: "plain" });
        writeVar(state, { scope: "platform", name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });
        const res = await turn(state, rec, "session", "alice");
        expect(res.exitCode).toBe(0);
        const cap = readCapture(capture);
        expect(cap.env.PLAIN_VAR).toBe("plain-docker-value");
        expect(cap.env.MY_SECRET).toBe(SECRET_VALUE);
        const argv = cap.argv;
        expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "PLAIN_VAR")).toBe(true);
        expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "MY_SECRET")).toBe(true);
        expect(argv.join("\u0000")).not.toContain(SECRET_VALUE);
        expect(argv.join("\u0000")).not.toContain("plain-docker-value");
        expect(argv.join("\u0000")).not.toContain("provider-key-value-123456");
        expect(state.variables.listScrubPending()).toEqual([]);
        expect(res.finalText).not.toContain(SECRET_VALUE);
      } finally {
        closeState(state);
      }
    }
  }, 25_000);

  test.skipIf(posixOnly)("attach tenant plain variables inject with zero ambient inheritance; a selected secret refuses before child", async () => {
    const root = makeRoot("docker-attach");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("docker-attach", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeAttachTenant(state);
      writeVar(state, { scope: "platform", name: "ATTACH_PLAIN", value: "attach-plain-value", kind: "plain" });
      writeVar(state, { scope: "platform", name: "PLAT_SECRET", value: SECRET_VALUE, kind: "secret" });
      // Default platform secret inject_for excludes attach -> not selected, turn runs.
      const res = await turn(state, rec, "attach", "spoke-attach");
      expect(res.exitCode).toBe(0);
      const cap = readCapture(capture);
      expect(cap.env.ATTACH_PLAIN).toBe("attach-plain-value");
      expect(cap.env.PLAT_SECRET).toBeUndefined();
      expect(cap.env.CO_WORKSPACE_API_KEYS).toBeUndefined();
      expect(cap.env.CO_WORKSPACE_VARIABLES).toBeUndefined();
      const argv = cap.argv;
      expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "ATTACH_PLAIN")).toBe(true);
      expect(argv.join("\u0000")).not.toContain("attach-plain-value");
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(auditRows(state, "variable.inject")[0]!.detail).toMatch(/caller=attach names=ATTACH_PLAIN$/);

      // Force a secret row into the attach-selected effective set directly in the DB.
      state.variables.db.query("UPDATE variables SET inject_for = ? WHERE name = 'PLAT_SECRET'").run(
        JSON.stringify(["session", "bearer", "attach"]),
      );
      const capBefore = readFileSync(capture, "utf8");
      await expectHttpError(turn(state, rec, "attach", "spoke-attach"), 409, "secrets_unsupported_for_attach");
      expect(readFileSync(capture, "utf8")).toBe(capBefore); // child never started
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 20_000);

  test.skipIf(posixOnly)("volume mode: plain turns run with bare -e names; secret-selecting turns refuse 409 before child", async () => {
    const root = makeRoot("docker-volume");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("docker-volume", {
      root,
      variables: "inject",
      isolation: "docker",
      dataVolume: "cow-data-vol",
      dockerBin,
    });
    const state = gw.state;
    try {
      const broker = stubBrokerLimits(state);
      const rec = makeTenant(state);
      writeVar(state, { scope: "platform", name: "VOL_PLAIN", value: "volume-plain-value", kind: "plain" });
      await turn(state, rec, "session", "alice");
      const cap = readCapture(capture);
      expect(cap.env.VOL_PLAIN).toBe("volume-plain-value");
      expect(cap.argv).toContain("--mount");
      expect(cap.argv.some((a, i) => a === "-e" && cap.argv[i + 1] === "VOL_PLAIN")).toBe(true);
      expect(cap.argv.join("\u0000")).not.toContain("volume-plain-value");
      expect(broker.calls.n).toBe(1);
      expect(state.variables.listScrubPending()).toEqual([]);

      writeVar(state, { scope: "platform", name: "VOL_SECRET", value: SECRET_VALUE, kind: "secret" });
      const capBefore = readFileSync(capture, "utf8");
      await expectHttpError(turn(state, rec, "session", "alice"), 409, "secrets_require_scrub_access");
      expect(readFileSync(capture, "utf8")).toBe(capBefore);
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test("reserved/invalid direct-DB names refuse 409 before the child and never reach env", async () => {
    const root = makeRoot("bad-names");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("bad-names", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      rawInsertVariable(state, rec, { name: "CO_WORKSPACE_INTERNAL" });
      await expectHttpError(turn(state, rec, "session", "alice"), 409, "variables_reserved_name");
      expect(existsSync(capture)).toBe(false);

      const rec2 = makeTenant(state, "bob");
      rawInsertVariable(state, rec2, { name: "lower_bad" });
      await expectHttpError(turn(state, rec2, "session", "alice"), 409, "variables_invalid_name");
      expect(existsSync(capture)).toBe(false);

      const rec3 = makeTenant(state, "carol");
      rawInsertVariable(state, rec3, { name: "DOCKER_HOST" });
      await expectHttpError(turn(state, rec3, "session", "alice"), 409, "variables_reserved_name");
      expect(existsSync(capture)).toBe(false);
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test.skipIf(posixOnly)("sealed row that would inject -> 503 variables_sealed + decrypt audit; excluded sealed row does not refuse", async () => {
    const root = makeRoot("sealed");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("sealed", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      const bad = writeVar(state, { scope: "platform", name: "SEALED_PLAIN", value: "sealed-value-123", kind: "plain" });
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(Buffer.from("tampered"), bad.id);
      await expectHttpError(turn(state, rec, "session", "alice"), 503, "variables_sealed");
      expect(existsSync(capture)).toBe(false);
      const failed = auditRows(state, "variable.decrypt.failed");
      expect(failed.some((a) => a.detail === "name=SEALED_PLAIN reason=auth_failed")).toBe(true);

      // Same sealed row excluded by inject_for -> not decrypted, no refusal, turn runs.
      state.variables.db.query("UPDATE variables SET inject_for = ? WHERE id = ?").run(JSON.stringify(["bearer"]), bad.id);
      const res = await turn(state, rec, "session", "alice");
      expect(res.exitCode).toBe(0);
      const cap = readCapture(capture);
      expect(cap.env.SEALED_PLAIN).toBeUndefined();
      expect(auditRows(state, "variable.inject")[0]!.detail).toMatch(/names=$/);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test("collision helpers and managed names: helper throws 409 variable_name_collision", () => {
    expectSyncHttpError(() => assertNoVariableNameCollisions(["FOO"], ["FOO", "BAR"]), 409, "variable_name_collision");
    expect(() => assertNoVariableNameCollisions(["FOO"], ["BAR"])).not.toThrow();
  });
});

// ── Budgets + broker mismatch refused before child ──────────────────────────────────────

describe("injection budgets and broker policy preflight", () => {
  test("store budget arithmetic and thresholds", () => {
    expect(worstCaseJsonEscapedBytes("ABC")).toBe(3);
    expect(worstCaseJsonEscapedBytes('a"b\\c')).toBe(1 + 6 + 1 + 6 + 1);
    expect(worstCaseJsonEscapedBytes("\n")).toBe(6);
    expect(worstCaseJsonEscapedBytes("é")).toBe(6);
    expect(worstCaseJsonEscapedBytes("😀")).toBe(12);
    expect(computeStoreBudget([{ name: "A", value: "x" }])).toBe(1 + 1 + 1 + 1);
    expect(() => assertStoreBudget([{ name: "A", value: "x" }])).not.toThrow();
    const huge = "x".repeat(MAX_STORE_BUDGET_BYTES);
    expectSyncHttpError(() => assertStoreBudget([{ name: "BIG", value: huge }]), 409, "variables_too_large");
  });

  test("Env total budget boundary: exact cap passes, one more character refuses 409", () => {
    const prefix = "A".repeat(64) + "=";
    const pairs = [prefix + "x".repeat(MAX_ENV_TOTAL_CHARS - prefix.length)];
    expect(pairs[0]!.length).toBe(MAX_ENV_TOTAL_CHARS);
    expect(assertEnvTotalBudget(pairs)).toBe(MAX_ENV_TOTAL_CHARS);
    const over = [prefix + "x".repeat(MAX_ENV_TOTAL_CHARS - prefix.length + 1)];
    expectSyncHttpError(() => assertEnvTotalBudget(over), 409, "variables_too_large");
  });

  test("over store budget refuses 409 variables_too_large before broker/child", async () => {
    const root = makeRoot("budget");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("budget", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      const broker = stubBrokerLimits(state);
      const rec = makeTenant(state);
      for (let i = 0; i < 8; i++) {
        writeVar(state, { scope: "platform", name: `BIG_${i}`, value: String(i).padEnd(4096, "x"), kind: "plain" });
      }
      await expectHttpError(turn(state, rec, "session", "alice"), 409, "variables_too_large");
      expect(broker.calls.n).toBe(0);
      expect(existsSync(capture)).toBe(false);
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 20_000);

  test.skipIf(posixOnly)("mismatched broker limits refuse injecting turn 503 before child; no-variable turn runs without broker", async () => {
    const root = makeRoot("broker-mismatch");
    const capture = join(root, "cap.json");
    const dockerBin = writeExe(root, "fake-docker.ts", fakeDockerScript(capture));
    const gw = createGateway("broker-mismatch", { root, variables: "inject", isolation: "docker", dockerBin });
    const state = gw.state;
    try {
      const broker = stubBrokerLimits(state, {
        ok: true,
        policyVersion: BROKER_POLICY_VERSION,
        maxCreateBodyBytes: MAX_CREATE_BODY_BYTES,
        maxEnvTotalChars: MAX_ENV_TOTAL_CHARS + 1,
      });
      const rec = makeTenant(state);
      // Empty effective set: no store env -> broker never consulted, turn runs.
      await turn(state, rec, "session", "alice");
      expect(broker.calls.n).toBe(0);
      expect(existsSync(capture)).toBe(true);

      writeVar(state, { scope: "platform", name: "PLAIN_VAR", value: "value-123", kind: "plain" });
      rmSync(capture);
      await expectHttpError(turn(state, rec, "session", "alice"), 503, "broker_policy_mismatch");
      expect(broker.calls.n).toBe(1);
      expect(existsSync(capture)).toBe(false);
      expect(state.variables.listScrubPending()).toEqual([]);
    } finally {
      closeState(state);
    }
  }, 15_000);

  test("audit splits a long name list across rows, each detail <= 500 chars with turn_id/caller", () => {
    const root = makeRoot("audit-chunk");
    const gw = createGateway("audit-chunk", { root, variables: "store", isolation: "docker" });
    const state = gw.state;
    try {
      const turnId = crypto.randomUUID();
      const names = Array.from({ length: 20 }, (_, i) => `LONG_VARIABLE_NAME_${String(i).padStart(3, "0")}_${"X".repeat(20)}`);
      recordVariableInjectAudit(state.audit, {
        tenantId: "t1",
        turnId,
        callerKind: "session",
        names,
        actor: "alice",
      });
      const rows = auditRows(state, "variable.inject");
      expect(rows.length).toBeGreaterThan(1);
      for (const row of rows) {
        expect(row.detail.length).toBeLessThanOrEqual(500);
        expect(row.detail).toContain(`turn_id=${turnId} caller=session names=`);
      }
      const allNames = rows
        .map((r) => r.detail.split("names=")[1] ?? "")
        .join(",")
        .split(",");
      expect(allNames.sort()).toEqual([...names].sort());
    } finally {
      closeState(state);
    }
  });
});
