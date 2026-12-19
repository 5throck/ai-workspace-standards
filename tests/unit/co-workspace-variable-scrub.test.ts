/**
 * Stage 4B transcript scrub, marker lifecycle, boot recovery, retry and health tests
 * (design 2026-12-19 co-workspace environment variables §3 item 10, §7, §10 stage 4).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import { runtimeHomeDir } from "../../services/co-workspace/src/tenant";
import { runChat } from "../../services/co-workspace/src/chat";
import { handleRequest } from "../../services/co-workspace/src/server";
import { HttpError } from "../../services/co-workspace/src/http";
import { buildRedactionSet } from "../../services/co-workspace/src/redaction";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import {
  BROKER_POLICY_VERSION,
  MAX_CREATE_BODY_BYTES,
  MAX_ENV_TOTAL_CHARS,
} from "../../services/co-workspace/src/docker-broker-policy";
import {
  EMPTY_REDACTION_SET,
  RUNTIME_PURGE_PATHS,
  clearScrubSnapshotsForTenant,
  finalizeTurnScrub,
  parseScrubMarkerEntries,
  recoverScrubMarkersAtBoot,
  resolveTenantRuntimeHomes,
  retryPendingScrubsForInjectingTurn,
  scanRuntimeHomeForSentinels,
  scrubClaudeTranscripts,
  scrubCodexTranscripts,
  scrubHermesTranscripts,
  scrubRuntimeTranscripts,
  scrubSnapshotKey,
  scrubSqliteDatabase,
} from "../../services/co-workspace/src/variable-scrub";
import { deleteTenantData } from "../../services/co-workspace/src/lifecycle";

const posixOnly = process.platform === "win32";
const KEY1 = Buffer.alloc(32, 0x5a);
const INSTALL = Buffer.alloc(16, 0x6b);
function ringText(): string {
  return `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`;
}

const ROOTS: string[] = [];
function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-scrub-${label}-`));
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
  variables?: "off" | "store" | "inject";
  isolation?: "docker" | "process";
  runtime?: "hermes" | "claude" | "codex" | "antigravity";
  processAck?: boolean;
  provider?: string;
  llmApiKey?: string;
  hermesBin?: string;
  claudeBin?: string;
  codexBin?: string;
  agyBin?: string;
  dockerBin?: string;
  dataVolume?: string;
  env?: Record<string, string>;
}

function createGateway(label: string, opts: GwOpts = {}) {
  const root = opts.root ?? makeRoot(label);
  const dataDir = join(root, "data");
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
  mkdirSync(runtimeHomeDir(rec, "claude"), { recursive: true });
  mkdirSync(runtimeHomeDir(rec, "codex"), { recursive: true });
  rec.status = "ready";
  state.registry.upsert(rec);
  return state.registry.get(rec.tenantId)!;
}

function writeVar(
  state: GatewayState,
  opts: { scope?: "platform" | "team"; tenantId?: string; name: string; value: string; kind?: "plain" | "secret"; injectFor?: string[]; expectedVersion?: number },
) {
  return state.variables.writeVariable({
    scope: opts.scope ?? "team",
    scopeId: opts.scope === "platform" ? "" : (opts.tenantId ?? ""),
    name: opts.name,
    value: opts.value,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.injectFor ? { injectFor: opts.injectFor } : {}),
    expectedVersion: opts.expectedVersion ?? 0,
    actor: "alice",
  });
}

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

function writeExe(root: string, name: string, body: string): string {
  const p = join(root, name);
  writeFileSync(p, body);
  chmodSync(p, 0o755);
  return p;
}

function dockerScriptWithAction(
  capture: string,
  runtime: "hermes" | "claude" | "codex" | "antigravity",
  actionCode: string,
  opts: { delayMs?: number } = {},
): string {
  const cap = JSON.stringify(capture);
  let events = "";
  if (runtime === "hermes") {
    events = `
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
console.log(JSON.stringify({ type: "text", text: "echo:" + secret }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "final:" + secret, tokens: { input: 1, output: 2, total: 3 } }));
`;
  } else if (runtime === "claude") {
    events = `
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-claude" }));
console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "echo:" + secret }], usage: {} } }));
console.log(JSON.stringify({ type: "result", subtype: "success", session_id: "sess-claude", result: "final:" + secret, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
`;
  } else if (runtime === "codex") {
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
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";
const secret = process.env.MY_SECRET ?? "";
writeFileSync(${cap}, JSON.stringify({ argv: process.argv, env: process.env }));
${opts.delayMs ? `await Bun.sleep(${opts.delayMs});` : ""}
${actionCode}
${events}
`;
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

function turn(state: GatewayState, rec: TenantRecord, callerKind: "session" | "bearer" | "admin" | "none" = "session") {
  return runChat(state, rec, "hi", undefined, undefined, "alice", undefined, callerKind);
}

function auditRows(state: GatewayState, action: string) {
  return state.audit.query({ action, page: 1, size: 200 }).entries;
}

// ── Runtime scrub module ────────────────────────────────────────────────────────────────

describe("runtime transcript scrub", () => {
  const SECRET_VALUE = "sentinel-secret-value-987654321";
  const set = buildRedactionSet([{ name: "MY_SECRET", value: SECRET_VALUE }]);

  test("hermes: updates rows, FTS5 default/external/contentless, WAL/free pages and scan clean", () => {
    const home = makeRoot("hermes");
    const db = new Database(join(home, "state.db"));
    db.exec("PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;");
    db.exec("CREATE TABLE messages (id INTEGER PRIMARY KEY, content TEXT, raw BLOB)");
    db.exec("CREATE VIRTUAL TABLE messages_fts USING fts5(content)");
    db.exec("CREATE TABLE docs (id INTEGER PRIMARY KEY, title TEXT, body TEXT)");
    db.exec("CREATE VIRTUAL TABLE docs_fts USING fts5(title, body, content=docs, content_rowid=id)");
    db.exec(`CREATE VIRTUAL TABLE notes_fts USING fts5(body, content="")`);
    db.query("INSERT INTO messages (content, raw) VALUES (?, ?)").run(
      `hello ${SECRET_VALUE} world`,
      Buffer.from(`raw ${SECRET_VALUE}`),
    );
    db.query("INSERT INTO messages_fts (rowid, content) VALUES (1, ?)").run(`fts ${SECRET_VALUE}`);
    db.query("INSERT INTO docs (title, body) VALUES (?, ?)").run(`doc title ${SECRET_VALUE}`, `doc body ${SECRET_VALUE}`);
    db.query("INSERT INTO docs_fts (rowid, title, body) VALUES (1, ?, ?)").run(
      `doc title ${SECRET_VALUE}`,
      `doc body ${SECRET_VALUE}`,
    );
    db.query("INSERT INTO notes_fts (rowid, body) VALUES (1, ?)").run(`note ${SECRET_VALUE} keep-tail`);
    db.close();

    expect(scanRuntimeHomeForSentinels(home, set).found).toBe(true);
    const res = scrubHermesTranscripts(home, set);
    expect(res).toEqual({ ok: true, changed: true });
    expect(scanRuntimeHomeForSentinels(home, set)).toMatchObject({ ok: true, found: false, files: [] });
    for (const name of ["state.db", "state.db-wal", "state.db-shm"]) {
      const p = join(home, name);
      if (!existsSync(p)) continue;
      const bytes = readFileSync(p);
      expect(bytes.includes(Buffer.from(SECRET_VALUE))).toBe(false);
      expect(bytes.includes(Buffer.from(JSON.stringify(SECRET_VALUE).slice(1, -1)))).toBe(false);
    }
    const db2 = new Database(join(home, "state.db"));
    expect((db2.query("SELECT content FROM messages WHERE id = 1").get() as { content: string }).content).toContain(
      "[redacted:MY_SECRET]",
    );
    const raw = Buffer.from((db2.query("SELECT raw FROM messages WHERE id = 1").get() as { raw: Uint8Array }).raw);
    expect(raw.toString("utf8")).toContain("[redacted:MY_SECRET]");
    for (const table of ["messages_fts", "docs_fts", "notes_fts"]) {
      expect(db2.query(`SELECT rowid FROM ${table} WHERE ${table} MATCH ?`).all("sentinel")).toEqual([]);
    }
    expect(db2.query("SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?").all("tail")).toHaveLength(1);
    db2.close();

    // Missing state.db is a clean no-op.
    const emptyHome = makeRoot("hermes-missing");
    expect(scrubHermesTranscripts(emptyHome, set)).toEqual({ ok: true, changed: false });
  });

  test("hermes: a checkpoint held busy is audited and fails the scrub; retry succeeds", () => {
    const home = makeRoot("busy");
    const dbPath = join(home, "state.db");
    const db = new Database(dbPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
    db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)");
    db.query("INSERT INTO notes (body) VALUES (?)").run(`busy ${SECRET_VALUE}`);
    // Open a second connection with an active read transaction pinning a WAL snapshot.
    const reader = new Database(dbPath);
    reader.exec("BEGIN");
    reader.query("SELECT * FROM notes").all();
    db.close();

    const audits: Array<{ action: string; detail: string | null }> = [];
    const audit = {
      record: (_actor: string, action: string, _target?: string, detail?: string) => {
        audits.push({ action, detail: detail ?? null });
      },
    } as unknown as GatewayState["audit"];
    const failed = scrubSqliteDatabase(dbPath, set, {
      audit,
      checkpointRetries: 2,
      checkpointRetryMs: 5,
      busyTimeoutMs: 20,
    });
    expect(failed.ok).toBe(false);
    expect(failed.reason).toBe("scrub_error");
    expect(audits.some((a) => a.action === "variables.checkpoint.busy" && a.detail === "db=runtime")).toBe(true);
    reader.exec("COMMIT");
    reader.close();

    const retry = scrubSqliteDatabase(dbPath, set, { audit, checkpointRetries: 3, checkpointRetryMs: 5 });
    expect(retry.ok).toBe(true);
    expect(scanRuntimeHomeForSentinels(home, set).found).toBe(false);
  });

  test("claude: rewrites listed files atomically preserving mode, leaves unlisted files alone, scan failure seals", () => {
    const home = makeRoot("claude");
    mkdirSync(join(home, "projects", "p"), { recursive: true });
    mkdirSync(join(home, "file-history"), { recursive: true });
    mkdirSync(join(home, "debug"), { recursive: true });
    mkdirSync(join(home, "shell-snapshots"), { recursive: true });
    mkdirSync(join(home, "todos"), { recursive: true });
    const files = [
      join(home, "projects", "p", "s.jsonl"),
      join(home, "history.jsonl"),
      join(home, "file-history", "snap.txt"),
      join(home, "debug", "log.txt"),
      join(home, "shell-snapshots", "snap.sh"),
      join(home, "todos", "old.json"),
    ];
    files.forEach((f, i) => {
      writeFileSync(f, i % 2 ? `value ${SECRET_VALUE}` : JSON.stringify({ text: `value ${SECRET_VALUE}`, esc: SECRET_VALUE }));
      chmodSync(f, 0o640);
    });
    const unlisted = join(home, "settings.json");
    writeFileSync(unlisted, '{"theme":"dark"}\n');
    const beforeMode = statSync(files[0]!).mode & 0o777;

    const res = scrubClaudeTranscripts(home, set);
    expect(res.ok).toBe(true);
    expect(res.changed).toBe(true);
    for (const f of files) {
      expect(readFileSync(f, "utf8")).not.toContain(SECRET_VALUE);
      expect(readFileSync(f, "utf8")).toContain("[redacted:MY_SECRET]");
      expect(statSync(f).mode & 0o777).toBe(beforeMode);
    }
    expect(readFileSync(unlisted, "utf8")).toBe('{"theme":"dark"}\n');
    expect(scanRuntimeHomeForSentinels(home, set).found).toBe(false);

    // Sentinel in an unlisted application-data path fails the scrub (whole-home scan).
    mkdirSync(join(home, "plans"), { recursive: true });
    writeFileSync(join(home, "plans", "plan.md"), `leak ${SECRET_VALUE}`);
    const failed = scrubClaudeTranscripts(home, set);
    expect(failed.ok).toBe(false);
    expect(failed.reason).toBe("scrub_error");
  });

  test("codex: rewrites sessions/history/log, scrubs a discovered SQLite state DB, scan clean", () => {
    const home = makeRoot("codex");
    mkdirSync(join(home, "sessions", "a"), { recursive: true });
    mkdirSync(join(home, "log"), { recursive: true });
    writeFileSync(join(home, "sessions", "a", "rollout.jsonl"), `roll ${SECRET_VALUE}`);
    writeFileSync(join(home, "history.jsonl"), `hist ${SECRET_VALUE}`);
    writeFileSync(join(home, "log", "codex.log"), `log ${SECRET_VALUE}`);
    const other = join(home, "config.toml");
    writeFileSync(other, "model = 'x'\n");
    const stateDb = join(home, "state_5.sqlite");
    const db = new Database(stateDb);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("CREATE TABLE state (id INTEGER PRIMARY KEY, value TEXT)");
    db.query("INSERT INTO state (value) VALUES (?)").run(`db ${SECRET_VALUE}`);
    db.close();

    const res = scrubCodexTranscripts(home, set);
    expect(res.ok).toBe(true);
    expect(res.changed).toBe(true);
    expect(scanRuntimeHomeForSentinels(home, set).found).toBe(false);
    expect(readFileSync(other, "utf8")).toBe("model = 'x'\n");
    const db2 = new Database(stateDb);
    expect((db2.query("SELECT value FROM state").get() as { value: string }).value).toContain("[redacted:MY_SECRET]");
    db2.close();
  });

  test("antigravity scrub is a no-op success and scrubRuntimeTranscripts resolves tenant homes", () => {
    expect(scrubRuntimeTranscripts("/nonexistent-antigravity-home", "antigravity", set)).toEqual({
      ok: true,
      changed: false,
    });
    const rec = { hermesHome: makeRoot("tenant-home") } as TenantRecord;
    const claudeHome = runtimeHomeDir(rec, "claude");
    mkdirSync(claudeHome, { recursive: true });
    writeFileSync(join(claudeHome, "history.jsonl"), `x ${SECRET_VALUE}`);
    const homes = resolveTenantRuntimeHomes(rec);
    expect(homes.map((h) => h.runtime)).toContain("claude");
    expect(RUNTIME_PURGE_PATHS.claude).toContain("history.jsonl");
    const res = scrubRuntimeTranscripts(rec, "claude", set);
    expect(res.ok).toBe(true);
    expect(readFileSync(join(claudeHome, "history.jsonl"), "utf8")).toContain("[redacted:MY_SECRET]");
  });

  test("marker entry parsing and snapshot cleanup helpers", () => {
    expect(parseScrubMarkerEntries(JSON.stringify(["id1@2", "id2@1"]))).toEqual([
      { id: "id1", version: 2 },
      { id: "id2", version: 1 },
    ]);
    expect(parseScrubMarkerEntries("not-json")).toBeNull();
    expect(parseScrubMarkerEntries("[]")).toBeNull();
    const map = new Map<string, any>();
    map.set(scrubSnapshotKey("t1", "u1"), {});
    map.set(scrubSnapshotKey("t1", "u2"), {});
    map.set(scrubSnapshotKey("t2", "u3"), {});
    expect(clearScrubSnapshotsForTenant(map, "t1")).toBe(2);
    expect(map.size).toBe(1);
    expect(EMPTY_REDACTION_SET.forms).toEqual([]);
  });
});

// ── Turn integration: marker creation/clear/failure/retry, boot recovery ──────────────

describe("transcript scrub turn integration", () => {
  const SECRET_VALUE = "turn-secret-value-1234567890";

  test.skipIf(posixOnly)("hermes turn creates marker before child, scrubs its home and clears the marker", async () => {
    const root = makeRoot("turn-hermes");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    const gw = createGateway("turn-hermes", { root, runtime: "hermes", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      const dbPath = join(rec.hermesHome, "state.db");
      writeExe(
        root,
        "fake-docker.ts",
        dockerScriptWithAction(
          capture,
          "hermes",
          `
mkdirSync(${JSON.stringify(rec.hermesHome)}, { recursive: true });
const db = new Database(${JSON.stringify(dbPath)});
db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY, body TEXT)");
db.query("INSERT INTO msgs (body) VALUES (?)").run("agent saw " + secret);
db.close();
`,
          { delayMs: 80 },
        ),
      );
      writeVar(state, { scope: "platform", name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });

      const p = turn(state, rec);
      // Poll until the child is running: marker exists before scrub, sealed_at NULL.
      for (let i = 0; i < 100; i++) {
        if (existsSync(capture)) break;
        await Bun.sleep(10);
      }
      expect(existsSync(capture)).toBe(true);
      const during = state.variables.listScrubPending();
      expect(during).toHaveLength(1);
      expect(during[0]!.tenantId).toBe(rec.tenantId);
      expect(during[0]!.runtime).toBe("hermes");
      expect(during[0]!.sealedAt).toBeNull();
      expect(state.scrubSnapshots.size).toBe(1);
      const res = await p;
      expect(res.exitCode).toBe(0);
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);
      expect(auditRows(state, "variables.scrub.failed")).toEqual([]);
      expect(scanRuntimeHomeForSentinels(rec.hermesHome, buildRedactionSet([{ name: "MY_SECRET", value: SECRET_VALUE }])).found).toBe(false);
      expect(readFileSync(dbPath).includes(Buffer.from(SECRET_VALUE))).toBe(false);
    } finally {
      closeState(state);
    }
  }, 20_000);

  test.skipIf(posixOnly)("plain-only turn writes no marker and keeps no snapshot", async () => {
    const root = makeRoot("turn-plain");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    const gw = createGateway("turn-plain", { root, runtime: "hermes", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      writeExe(root, "fake-docker.ts", dockerScriptWithAction(capture, "hermes", "", { delayMs: 50 }));
      writeVar(state, { scope: "platform", name: "PLAIN_VAR", value: "plain-value-123", kind: "plain" });
      const p = turn(state, rec);
      for (let i = 0; i < 100; i++) {
        if (existsSync(capture)) break;
        await Bun.sleep(10);
      }
      expect(existsSync(capture)).toBe(true);
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);
      await p;
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(state.chatPending.get(rec.tenantId) ?? 0).toBe(0);
    } finally {
      closeState(state);
    }
  }, 20_000);

  test.skipIf(posixOnly)("runtime scrub failure seals, audits, retains snapshot; retry succeeds or refuses 503; empty turn runs", async () => {
    const root = makeRoot("turn-retry");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    const gw = createGateway("turn-retry", { root, runtime: "claude", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      const leakPath = join(runtimeHomeDir(rec, "claude"), "plans", "leak.md");
      writeExe(
        root,
        "fake-docker.ts",
        dockerScriptWithAction(
          capture,
          "claude",
          `
if (secret) {
  mkdirSync(${JSON.stringify(dirname(leakPath))}, { recursive: true });
  writeFileSync(${JSON.stringify(join(runtimeHomeDir(rec, "claude"), "history.jsonl"))}, "hist " + secret);
  writeFileSync(${JSON.stringify(leakPath)}, "leak " + secret);
}
`,
        ),
      );
      writeVar(state, { scope: "platform", name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });

      const res1 = await turn(state, rec);
      expect(res1.exitCode).toBe(0);
      let markers = state.variables.listScrubPending();
      expect(markers).toHaveLength(1);
      expect(markers[0]!.sealedAt).toBeTruthy();
      expect(state.scrubSnapshots.size).toBe(1);
      const failed1 = auditRows(state, "variables.scrub.failed");
      expect(failed1.length).toBe(1);
      expect(failed1[0]!.target).toBe(`team:${rec.tenantId}`);
      expect(failed1[0]!.detail).toBe("runtime=claude reason=scrub_error");

      // Turn that injects nothing still runs while sealed (caller kind admin excludes session/bearer secret).
      writeFileSync(capture, "{}");
      const emptyRes = await turn(state, rec, "admin");
      expect(emptyRes.exitCode).toBe(0);
      expect(readFileSync(capture, "utf8")).not.toBe("{}");
      // Same snapshot/marker remains.
      expect(state.variables.listScrubPending()).toHaveLength(1);

      // Failed retry refuses 503 variables_scrub_failed and audits again.
      const beforeCap = readFileSync(capture, "utf8");
      await expectHttpError(turn(state, rec), 503, "variables_scrub_failed");
      expect(readFileSync(capture, "utf8")).toBe(beforeCap);
      expect(auditRows(state, "variables.scrub.failed").length).toBe(2);
      expect(state.variables.listScrubPending()[0]!.sealedAt).toBeTruthy();
      expect(state.scrubSnapshots.size).toBe(1);

      // Remove the leak path and stop the fake runtime writing it; the next injecting turn
      // retries with the snapshot, unseals, then runs and scrubs its own new output cleanly.
      rmSync(leakPath, { force: true });
      writeExe(root, "fake-docker.ts", dockerScriptWithAction(capture, "claude", ""));
      const res2 = await turn(state, rec);
      expect(res2.exitCode).toBe(0);
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);
      expect(auditRows(state, "variables.scrub.failed").length).toBe(2);
    } finally {
      closeState(state);
    }
  }, 25_000);

  test("boot recovery re-scrubs unchanged rows, seals snapshot loss, same-name platform/team ids stay separate", () => {
    const root = makeRoot("boot");
    const gw = createGateway("boot", { root, runtime: "claude" });
    const state = gw.state;
    try {
      // Tenant A: pending marker rebuilt from unchanged store rows -> rescrub clears.
      const a = makeTenant(state, "alice");
      const ta = writeVar(state, { scope: "platform", name: "TENANT_A_SECRET", value: "tenant-a-secret-123456", kind: "secret" });
      mkdirSync(join(runtimeHomeDir(a, "claude"), "projects"), { recursive: true });
      writeFileSync(
        join(runtimeHomeDir(a, "claude"), "history.jsonl"),
        `leaked tenant-a-secret-123456`,
      );
      state.variables.createScrubPendingMarker({
        tenantId: a.tenantId,
        turnId: crypto.randomUUID(),
        runtime: "claude",
        entries: [{ id: ta.id, version: ta.version }],
      });

      // Tenant B: marker row replaced -> snapshot_lost, seals.
      const b = makeTenant(state, "bob");
      const tb = writeVar(state, { scope: "team", tenantId: b.tenantId, name: "B_SECRET", value: "tenant-b-secret-123456", kind: "secret" });
      const tbTurn = crypto.randomUUID();
      state.variables.createScrubPendingMarker({
        tenantId: b.tenantId,
        turnId: tbTurn,
        runtime: "claude",
        entries: [{ id: tb.id, version: tb.version }],
      });
      writeVar(state, { scope: "team", tenantId: b.tenantId, name: "B_SECRET", value: "tenant-b-replaced-123456", kind: "secret", expectedVersion: tb.version });

      // Tenant C: same-name platform + team FOO at same version; marker lists team row.
      // Replacing the platform row must not disturb boot re-scrub of the team secret.
      const c = makeTenant(state, "carol");
      const plat = writeVar(state, { scope: "platform", name: "FOO", value: "platform-secret-123456", kind: "secret" });
      const team = writeVar(state, { scope: "team", tenantId: c.tenantId, name: "FOO", value: "team-secret-123456789", kind: "secret" });
      mkdirSync(runtimeHomeDir(c, "claude"), { recursive: true });
      writeFileSync(join(runtimeHomeDir(c, "claude"), "history.jsonl"), `team team-secret-123456789`);
      state.variables.createScrubPendingMarker({
        tenantId: c.tenantId,
        turnId: crypto.randomUUID(),
        runtime: "claude",
        entries: [{ id: team.id, version: team.version }],
      });
      writeVar(state, { scope: "platform", name: "FOO", value: "platform-secret-replaced", kind: "secret", expectedVersion: plat.version });

      // Tenant D: same-name, replace team row -> shared version/id marker now mismatches -> seal.
      const d = makeTenant(state, "dave");
      const teamD = writeVar(state, { scope: "team", tenantId: d.tenantId, name: "BAR", value: "team-bar-secret-123456", kind: "secret" });
      const dTurn = crypto.randomUUID();
      state.variables.createScrubPendingMarker({
        tenantId: d.tenantId,
        turnId: dTurn,
        runtime: "claude",
        entries: [{ id: teamD.id, version: teamD.version }],
      });
      writeVar(state, { scope: "team", tenantId: d.tenantId, name: "BAR", value: "team-bar-replaced-123456", kind: "secret", expectedVersion: teamD.version });

      const summary = recoverScrubMarkersAtBoot(state);
      expect(summary.processed).toBe(4);
      expect(summary.cleared).toBe(2);
      expect(summary.sealed).toBe(2);

      expect(state.variables.listScrubPending().filter((m) => m.tenantId === a.tenantId)).toEqual([]);
      expect(readFileSync(join(runtimeHomeDir(a, "claude"), "history.jsonl"), "utf8")).toContain("[redacted:TENANT_A_SECRET]");
      expect(scanRuntimeHomeForSentinels(runtimeHomeDir(a, "claude"), buildRedactionSet([{ name: "TENANT_A_SECRET", value: "tenant-a-secret-123456" }])).found).toBe(false);

      const sealedB = state.variables.listScrubPending().find((m) => m.tenantId === b.tenantId)!;
      expect(sealedB.sealedAt).toBeTruthy();
      expect(sealedB.turnId).toBe(tbTurn);
      expect(auditRows(state, "variables.scrub.failed").some((r) => r.target === `team:${b.tenantId}` && r.detail === "runtime=claude reason=snapshot_lost")).toBe(true);

      expect(state.variables.listScrubPending().filter((m) => m.tenantId === c.tenantId)).toEqual([]);
      expect(readFileSync(join(runtimeHomeDir(c, "claude"), "history.jsonl"), "utf8")).toContain("[redacted:FOO]");
      expect(state.variables.getRowByName("platform", "", "FOO")!.version).toBe(2);
      void plat;

      expect(state.variables.listScrubPending().find((m) => m.tenantId === d.tenantId)!.sealedAt).toBeTruthy();
      expect(
        auditRows(state, "variables.scrub.failed").some(
          (r) => r.target === `team:${d.tenantId}` && r.detail === "runtime=claude reason=snapshot_lost",
        ),
      ).toBe(true);
    } finally {
      closeState(state);
    }
  });

  test.skipIf(posixOnly)("boot-sealed team has no snapshot: injecting turns refused 503, no retry; delete cleans snapshots/markers", async () => {
    const root = makeRoot("boot-sealed");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    const gw = createGateway("boot-sealed", { root, runtime: "claude", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      const row = writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });
      const turnId = crypto.randomUUID();
      state.variables.createScrubPendingMarker({
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        entries: [{ id: row.id, version: row.version }],
      });
      // Replace row => boot seals snapshot_lost.
      writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "MY_SECRET", value: "replaced-secret-123456", kind: "secret", expectedVersion: row.version });
      recoverScrubMarkersAtBoot(state);
      expect(state.variables.listScrubPending()[0]!.sealedAt).toBeTruthy();
      expect(state.scrubSnapshots.size).toBe(0);

      writeExe(root, "fake-docker.ts", dockerScriptWithAction(capture, "claude", ""));
      await expectHttpError(turn(state, rec), 503, "variables_scrub_failed");
      expect(existsSync(capture)).toBe(false);
      expect(auditRows(state, "variables.scrub.failed").length).toBe(1);
      // Non-injecting turn runs (caller kind none).
      const okRes = await turn(state, rec, "none");
      expect(okRes.exitCode).toBe(0);
      expect(existsSync(capture)).toBe(true);

      // deleteTenantData removes markers and any snapshot entries.
      state.scrubSnapshots.set(scrubSnapshotKey(rec.tenantId, turnId), {
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        redactionSet: EMPTY_REDACTION_SET,
        entries: [{ id: row.id, version: row.version }],
        createdAt: new Date().toISOString(),
      });
      await deleteTenantData(state, state.registry.get(rec.tenantId)!, "alice");
      expect(state.variables.listScrubPending().filter((m) => m.tenantId === rec.tenantId)).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);
    } finally {
      closeState(state);
    }
  }, 20_000);
});

// ── state.chatPending + health/status ───────────────────────────────────────────────────

describe("chatPending bookkeeping and scrub status/health", () => {
  const SECRET_VALUE = "health-secret-value-123456";

  test.skipIf(posixOnly)("queued turn increments before start; counter returns to 0 after success/failure/early return", async () => {
    const root = makeRoot("pending");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    const gw = createGateway("pending", { root, runtime: "hermes", dockerBin });
    const state = gw.state;
    try {
      stubBrokerLimits(state);
      const rec = makeTenant(state);
      writeExe(root, "fake-docker.ts", dockerScriptWithAction(capture, "hermes", "", { delayMs: 120 }));
      const p1 = turn(state, rec, "none");
      const p2 = turn(state, rec, "none");
      // Both turn requests are counted synchronously at lock chaining, before p2 starts.
      expect(state.chatPending.get(rec.tenantId)).toBe(2);
      await Promise.all([p1, p2]);
      expect(state.chatPending.has(rec.tenantId)).toBe(false);
      expect(state.chatPending.size).toBe(0);

      // Early return: tenant removed from registry before the turn starts.
      const dead = makeTenant(state, "bob");
      state.registry.delete(dead.tenantId);
      const early = await turn(state, dead, "none");
      expect(early.exitCode).toBeNull();
      expect(state.chatPending.has(dead.tenantId)).toBe(false);
      expect(state.chatPending.size).toBe(0);

      // Failed turn (spawn error) still decrements.
      const bad = makeTenant(state, "carol");
      const missingBin = join(root, "does-not-exist");
      const gw2 = createGateway("pending-fail", {
        root: makeRoot("pending-fail"),
        runtime: "hermes",
        isolation: "process",
        hermesBin: missingBin,
      });
      try {
        const bad2 = makeTenant(gw2.state);
        const res = await turn(gw2.state, bad2, "none").catch(() => null);
        void res;
        expect(gw2.state.chatPending.has(bad2.tenantId)).toBe(false);
        expect(gw2.state.chatPending.size).toBe(0);
      } finally {
        closeState(gw2.state);
      }
      void bad;
    } finally {
      closeState(state);
    }
  }, 20_000);

  test("health reports degraded for scrub-sealed team with no ids/counts; status lists sealed team; sealed row => sealed", async () => {
    const root = makeRoot("health");
    const gw = createGateway("health", { root, runtime: "claude", variables: "inject" });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      const row = writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "MY_SECRET", value: SECRET_VALUE, kind: "secret" });
      const turnId = crypto.randomUUID();
      state.variables.createScrubPendingMarker({
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        entries: [{ id: row.id, version: row.version }],
      });
      state.variables.markScrubSealed(rec.tenantId, turnId);

      const healthRes = await handleRequest(state, new Request("http://127.0.0.1/health"));
      expect(healthRes.status).toBe(200);
      const healthText = await healthRes.text();
      expect(JSON.parse(healthText).variables).toBe("degraded");
      expect(healthText).not.toContain(rec.tenantId);
      expect(healthText).not.toContain("MY_SECRET");
      expect(healthText).not.toContain("scrubSealed");

      const admin = state.users.createUser({
        email: "admin@example.test",
        name: "admin",
        password: "admin-password-1",
        role: "admin",
      })!;
      const token = state.users.createSession(admin.id);
      const statusRes = await handleRequest(
        state,
        new Request("http://127.0.0.1/admin/variables/status", { headers: { cookie: `gw_session=${token}` } }),
      );
      expect(statusRes.status).toBe(200);
      const status = await statusRes.json();
      expect(status.scrubSealedTeams).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ tenantId: rec.tenantId, runtime: "claude", sealed_at: expect.any(String) }),
        ]),
      );

      // A sealed variable row (tampered ciphertext) reports "sealed" and still carries no counts/ids.
      const rec2 = makeTenant(state, "bob");
      const bad = writeVar(state, { scope: "team", tenantId: rec2.tenantId, name: "TAMPERED", value: "tampered-secret-123456", kind: "secret" });
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(Buffer.from("tampered"), bad.id);
      const health2 = await (await handleRequest(state, new Request("http://127.0.0.1/health"))).json();
      expect(health2.variables).toBe("sealed");
    } finally {
      closeState(state);
    }
  });

  test("direct finalize/retry helpers with sealed marker and missing snapshot", () => {
    const root = makeRoot("helpers");
    const gw = createGateway("helpers", { root, runtime: "claude" });
    const state = gw.state;
    try {
      expect(retryPendingScrubsForInjectingTurn(state, "missing")).toEqual({ ok: true });
      const rec = makeTenant(state);
      const row = writeVar(state, { scope: "team", tenantId: rec.tenantId, name: "S", value: SECRET_VALUE, kind: "secret" });
      const turnId = crypto.randomUUID();
      state.variables.createScrubPendingMarker({
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        entries: [{ id: row.id, version: row.version }],
      });
      // Unsealed pending marker is not retried (not sealed).
      expect(retryPendingScrubsForInjectingTurn(state, rec.tenantId)).toEqual({ ok: true });
      state.variables.markScrubSealed(rec.tenantId, turnId);
      expect(retryPendingScrubsForInjectingTurn(state, rec.tenantId)).toEqual({ ok: false, reason: "snapshot_lost" });
      const snap = {
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        redactionSet: buildRedactionSet([{ name: "S", value: SECRET_VALUE }]),
        entries: [{ id: row.id, version: row.version }],
        createdAt: new Date().toISOString(),
      };
      state.scrubSnapshots.set(scrubSnapshotKey(rec.tenantId, turnId), snap);
      expect(finalizeTurnScrub(state, snap)).toMatchObject({ ok: true });
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);
    } finally {
      closeState(state);
    }
  });
});
