/**
 * Stage 4B transcript purge tests (design 2026-12-19 co-workspace environment variables
 * §5, §10 stage 4): auth/CSRF/reauth/rate limit, sealed precondition, active/queued turn
 * refusal, lock handoff, intent/done/failed audit, exact path deletion and untouched
 * files, partial failure retry, attach-hub isolation, volume mode.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import { runtimeHomeDir } from "../../services/co-workspace/src/tenant";
import { handleRequest } from "../../services/co-workspace/src/server";
import { runChat } from "../../services/co-workspace/src/chat";
import { setTranscriptPurgeTestHooks } from "../../services/co-workspace/src/variable-purge";
import { scrubSnapshotKey } from "../../services/co-workspace/src/variable-scrub";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import {
  BROKER_POLICY_VERSION,
  MAX_CREATE_BODY_BYTES,
  MAX_ENV_TOTAL_CHARS,
} from "../../services/co-workspace/src/docker-broker-policy";

const posixOnly = process.platform === "win32";
const KEY1 = Buffer.alloc(32, 0x4c);
const INSTALL = Buffer.alloc(16, 0x2d);
function ringText(): string {
  return `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`;
}

const ROOTS: string[] = [];
function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-purge-${label}-`));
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
afterEach(() => {
  setTranscriptPurgeTestHooks(null);
});

interface GwOpts {
  root?: string;
  dataVolume?: string;
  dockerBin?: string;
  runtime?: "hermes" | "claude" | "codex" | "antigravity";
  variables?: "off" | "store" | "inject";
}

function createGateway(label: string, opts: GwOpts = {}) {
  const root = opts.root ?? makeRoot(label);
  const dataDir = join(root, "data");
  const ringPath = join(root, "ring.key");
  writeFileSync(ringPath, ringText());
  chmodSync(ringPath, 0o600);
  const keyFile = join(root, "api-keys.txt");
  writeFileSync(keyFile, "bearer-test-key:bearer-label\n");
  chmodSync(keyFile, 0o600);
  const state = createState(
    loadConfig({
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: join(root, "workspace"),
      CO_WORKSPACE_VARIANTS: "co-consult",
      CO_WORKSPACE_VARIABLES: opts.variables ?? "inject",
      CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
      CO_WORKSPACE_ISOLATION: "docker",
      CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
      CO_WORKSPACE_API_KEYS: "bearer-test-key",
      CO_WORKSPACE_API_KEYS_FILE: keyFile,
      CO_WORKSPACE_INSTANCE_ID: "default",
      CO_WORKSPACE_LLM_PROVIDER: "none",
      CO_WORKSPACE_RUNTIME: opts.runtime ?? "hermes",
      ...(opts.dockerBin ? { CO_WORKSPACE_DOCKER_BIN: opts.dockerBin } : {}),
      ...(opts.dataVolume ? { CO_WORKSPACE_DATA_VOLUME: opts.dataVolume, CO_WORKSPACE_BROKER_TOKEN: "broker-token" } : {}),
    } as Record<string, string>),
  );
  const admin = state.users.createUser({
    email: `admin-${crypto.randomUUID().slice(0, 6)}@example.test`,
    name: "admin",
    password: "admin-password-1",
    role: "admin",
  })!;
  const adminToken = state.users.createSession(admin.id);
  const member = state.users.createUser({
    email: `member-${crypto.randomUUID().slice(0, 6)}@example.test`,
    name: "member",
    password: "member-password-1",
    role: "user",
  })!;
  const memberToken = state.users.createSession(member.id);
  return {
    state,
    root,
    dataDir,
    adminToken,
    admin,
    memberToken,
    member,
  };
}

function makeTenant(state: GatewayState, opts: { owner?: string } = {}): TenantRecord {
  const rec = state.registry.create({
    variant: "co-consult",
    name: `t-${crypto.randomUUID().slice(0, 8)}`,
    ownerPrincipal: opts.owner ?? "alice",
  });
  mkdirSync(rec.projectDir, { recursive: true });
  mkdirSync(rec.hermesHome, { recursive: true });
  mkdirSync(runtimeHomeDir(rec, "claude"), { recursive: true });
  mkdirSync(runtimeHomeDir(rec, "codex"), { recursive: true });
  rec.status = "ready";
  state.registry.upsert(rec);
  return state.registry.get(rec.tenantId)!;
}

function sealTeam(state: GatewayState, rec: TenantRecord, runtime = "claude"): string {
  const turnId = crypto.randomUUID();
  state.variables.createScrubPendingMarker({
    tenantId: rec.tenantId,
    turnId,
    runtime,
    entries: ["00000000-0000-4000-8000-000000000001@1"],
  });
  state.variables.markScrubSealed(rec.tenantId, turnId);
  return turnId;
}

function populateListedPaths(rec: TenantRecord): string[] {
  const paths: string[] = [];
  const write = (p: string, content = "secret") => {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
    paths.push(p);
  };
  for (const rel of ["state.db", "state.db-wal", "state.db-shm"]) write(join(rec.hermesHome, rel), rel);
  const claude = runtimeHomeDir(rec, "claude");
  for (const rel of ["projects/a/session.jsonl", "history.jsonl", "file-history/snap", "debug/log", "shell-snapshots/snap.sh", "todos/todo.json"]) {
    write(join(claude, rel), rel);
  }
  const codex = runtimeHomeDir(rec, "codex");
  for (const rel of ["sessions/r.jsonl", "history.jsonl", "log/codex.log"]) {
    write(join(codex, rel), rel);
  }
  return paths;
}

interface SendOpts {
  method?: string;
  token?: string;
  adminPassword?: string;
  csrf?: boolean;
}

function send(state: GatewayState, path: string, opts: SendOpts = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers["x-requested-with"] = "co-workspace";
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  if (opts.adminPassword !== undefined) headers["x-admin-password"] = opts.adminPassword;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { method: opts.method ?? "POST", headers }));
}

function auditRows(state: GatewayState, action: string) {
  return state.audit.query({ action, page: 1, size: 200 }).entries.filter((e) => e.action === action);
}

function purge(
  state: GatewayState,
  tenantId: string,
  adminToken: string,
  opts: { csrf?: boolean; adminPassword?: string | null; token?: string } = {},
): Promise<Response> {
  return send(state, `/admin/variables/transcript-purge?tenant=${encodeURIComponent(tenantId)}`, {
    method: "POST",
    token: opts.token ?? adminToken,
    adminPassword: opts.adminPassword === undefined ? "admin-password-1" : (opts.adminPassword ?? undefined),
    csrf: opts.csrf,
  });
}

describe("POST /admin/variables/transcript-purge", () => {
  test("auth, reauth, CSRF, rate limit, unknown tenant and not scrub-sealed are refused without deletion", async () => {
    const gw = createGateway("auth");
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      const target = join(rec.hermesHome, "state.db");
      writeFileSync(target, "src");
      const path = `/admin/variables/transcript-purge?tenant=${rec.tenantId}`;

      // Non-admin session is refused.
      const nonAdmin = await send(state, path, { token: gw.memberToken, adminPassword: "member-password-1" });
      expect(nonAdmin.status).toBe(403);
      // Missing admin browser session (bearer key only) is refused by the central admin gate:
      // 401 sign-in required before route resolution.
      const noSession = await handleRequest(
        state,
        new Request(`http://127.0.0.1${path}`, {
          method: "POST",
          headers: {
            authorization: "Bearer bearer-test-key",
            "x-requested-with": "co-workspace",
            "x-admin-password": "admin-password-1",
          },
        }),
      );
      expect(noSession.status).toBe(401);
      // Cookie call without CSRF header is refused.
      const noCsrf = await send(state, path, {
        token: gw.adminToken,
        adminPassword: "admin-password-1",
        csrf: false,
      });
      expect(noCsrf.status).toBe(403);
      // Missing or wrong re-auth password is refused.
      const noReauth = await purge(state, rec.tenantId, gw.adminToken, { adminPassword: null });
      expect(noReauth.status).toBe(403);
      const wrongReauth = await purge(state, rec.tenantId, gw.adminToken, { adminPassword: "wrong-password" });
      expect(wrongReauth.status).toBe(403);
      expect(existsSync(target)).toBe(true);

      // Not scrub-sealed (no marker, and unsealed marker) -> 409 not_scrub_sealed.
      const notSealed = await purge(state, rec.tenantId, gw.adminToken);
      expect(notSealed.status).toBe(409);
      expect((await notSealed.json()).code).toBe("not_scrub_sealed");
      state.variables.createScrubPendingMarker({
        tenantId: rec.tenantId,
        turnId: crypto.randomUUID(),
        runtime: "claude",
        entries: ["id@1"],
      });
      const unsealed = await purge(state, rec.tenantId, gw.adminToken);
      expect(unsealed.status).toBe(409);
      expect((await unsealed.json()).code).toBe("not_scrub_sealed");
      expect(existsSync(target)).toBe(true);

      // Unknown tenant -> 404.
      const unknown = await purge(state, "gw-unknown", gw.adminToken);
      expect(unknown.status).toBe(404);

      // Rate limit: 3 per principal per 10 minutes, counted before preconditions.
      state.variablesTranscriptPurgeLimiter.reset();
      const rec2 = makeTenant(state);
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        statuses.push((await purge(state, rec2.tenantId, gw.adminToken)).status);
      }
      expect(statuses.slice(0, 3)).toEqual([409, 409, 409]);
      expect(statuses[3]).toBe(429);
    } finally {
      closeState(state);
    }
  }, 20_000);

  test("volume mode refuses purge with secrets_require_scrub_access and deletes nothing", async () => {
    const gw = createGateway("volume", { dataVolume: "cow-data-vol" });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      sealTeam(state, rec);
      const target = join(rec.hermesHome, "state.db");
      writeFileSync(target, "keep");
      const res = await purge(state, rec.tenantId, gw.adminToken);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("secrets_require_scrub_access");
      expect(existsSync(target)).toBe(true);
      expect(state.variables.listScrubPending()).toHaveLength(1);
    } finally {
      closeState(state);
    }
  });

  test.skipIf(posixOnly)("active and queued turns return turn_active and delete nothing", async () => {
    const root = makeRoot("active");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    writeFileSync(
      dockerBin,
      `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(capture)}, "started");
await Bun.sleep(180);
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "ok", tokens: { input: 1, output: 1, total: 2 } }));
`,
    );
    chmodSync(dockerBin, 0o755);
    const gw = createGateway("active", { root, dockerBin });
    const state = gw.state;
    try {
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
      const rec = makeTenant(state);
      sealTeam(state, rec);
      const target = join(rec.hermesHome, "state.db");
      writeFileSync(target, "keep");

      // Running turn blocks purge.
      const turnP = runChat(state, rec, "hi", undefined, undefined, "alice", undefined, "session");
      for (let i = 0; i < 100; i++) {
        if (state.activeProcs.has(rec.tenantId)) break;
        await Bun.sleep(5);
      }
      expect(state.activeProcs.has(rec.tenantId)).toBe(true);
      const running = await purge(state, rec.tenantId, gw.adminToken);
      expect(running.status).toBe(409);
      expect((await running.json()).code).toBe("turn_active");
      expect(existsSync(target)).toBe(true);
      expect(state.variables.listScrubPending()).toHaveLength(1);
      await turnP;
      expect(state.chatPending.has(rec.tenantId)).toBe(false);

      // Queued turn: counter above 0 with NO activeProcs entry.
      const turnId2 = crypto.randomUUID();
      state.chatPending.set(rec.tenantId, 1);
      expect(state.activeProcs.has(rec.tenantId)).toBe(false);
      const queued = await purge(state, rec.tenantId, gw.adminToken);
      expect(queued.status).toBe(409);
      expect((await queued.json()).code).toBe("turn_active");
      expect(existsSync(target)).toBe(true);
      state.chatPending.delete(rec.tenantId);
      state.variables.clearScrubPending(rec.tenantId, state.variables.listScrubPending()[0]!.turnId);
      void turnId2;
    } finally {
      closeState(state);
    }
  }, 20_000);

  test.skipIf(posixOnly)("success: lock handoff queues a turn behind purge, clears conversationId and markers, deletes only exact paths", async () => {
    const root = makeRoot("success");
    const capture = join(root, "cap.json");
    const dockerBin = join(root, "fake-docker.ts");
    writeFileSync(
      dockerBin,
      `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(capture)}, "started");
await Bun.sleep(80);
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "ok", tokens: { input: 1, output: 1, total: 2 } }));
`,
    );
    chmodSync(dockerBin, 0o755);
    const gw = createGateway("success", { root, dockerBin });
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      const turnId = sealTeam(state, rec, "claude");
      state.scrubSnapshots.set(scrubSnapshotKey(rec.tenantId, turnId), {
        tenantId: rec.tenantId,
        turnId,
        runtime: "claude",
        redactionSet: { forms: [], longestFormBytes: 0 },
        entries: [],
        createdAt: new Date().toISOString(),
      });
      state.variables.createScrubPendingMarker({
        tenantId: rec.tenantId,
        turnId: crypto.randomUUID(),
        runtime: "claude",
        entries: ["id2@1"],
      }); // unsealed marker also cleared on success
      rec.conversationId = "conv-resume-1";
      state.registry.upsert(rec);

      // Project/unlisted files that must remain byte-identical.
      const projectFile = join(rec.projectDir, "README.md");
      writeFileSync(projectFile, "project content\n");
      const hermesUnlisted = join(rec.hermesHome, "other-note.txt");
      writeFileSync(hermesUnlisted, "home keep\n");
      const claudeUnlisted = join(runtimeHomeDir(rec, "claude"), "settings.json");
      writeFileSync(claudeUnlisted, '{"keep":true}\n');
      mkdirSync(join(runtimeHomeDir(rec, "claude"), "plans"), { recursive: true });
      writeFileSync(join(runtimeHomeDir(rec, "claude"), "plans", "keep.md"), "plan keep");
      const codexUnlisted = join(runtimeHomeDir(rec, "codex"), "config.toml");
      writeFileSync(codexUnlisted, "model='x'\n");

      const variableRow = state.variables.writeVariable({
        scope: "team",
        scopeId: rec.tenantId,
        name: "KEEP_VAR",
        value: "keep-value-123456",
        kind: "plain",
        expectedVersion: 0,
        actor: "alice",
      });
      state.audit.record("system", "test.before", "team:x", "row");

      const listed = populateListedPaths(rec);
      expect(listed).toHaveLength(12);
      const beforeUnlisted = new Map(
        [projectFile, hermesUnlisted, claudeUnlisted, codexUnlisted, join(runtimeHomeDir(rec, "claude"), "plans", "keep.md")].map(
          (p) => [p, readFileSync(p)],
        ),
      );
      const beforeTurns = readFileSync(join(gw.dataDir, "tenants", "turns.db"));

      // Pause the purge before its first deletion to observe intent ordering and handoff.
      let releasePurge!: () => void;
      const paused = new Promise<void>((resolve) => {
        releasePurge = resolve;
      });
      let firstDeleteSeen = false;
      let intentBeforeDelete = false;
      let conversationClearedBeforeDelete = false;
      setTranscriptPurgeTestHooks({
        beforeDelete: async (info) => {
          if (!firstDeleteSeen && info.index === 0) {
            firstDeleteSeen = true;
            intentBeforeDelete = auditRows(state, "variables.transcript_purge").length === 1;
            conversationClearedBeforeDelete = state.registry.get(rec.tenantId)!.conversationId === undefined;
            await paused;
          }
        },
      });

      const purgeP = purge(state, rec.tenantId, gw.adminToken);
      // Wait until purge owns the lock/counter.
      for (let i = 0; i < 200; i++) {
        if ((state.chatPending.get(rec.tenantId) ?? 0) > 0) break;
        await Bun.sleep(2);
      }
      expect(state.chatPending.get(rec.tenantId)).toBe(1);

      // A turn requested during the purge chains behind it and does not spawn yet.
      const turnP = runChat(state, rec, "hi", undefined, undefined, "alice", undefined, "none");
      expect(state.chatPending.get(rec.tenantId)).toBe(2);
      // A second concurrent purge sees the counter above 0 and returns turn_active.
      const secondPurge = await purge(state, rec.tenantId, gw.adminToken);
      expect(secondPurge.status).toBe(409);
      expect((await secondPurge.json()).code).toBe("turn_active");
      await Bun.sleep(60);
      expect(existsSync(capture)).toBe(false);
      expect(intentBeforeDelete).toBe(true);
      expect(conversationClearedBeforeDelete).toBe(true);

      releasePurge();
      const res = await purgeP;
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.deleted).toBe(12);
      expect(body.tenantId).toBe(rec.tenantId);
      expect(body.runtimes).toEqual(["hermes", "claude", "codex"]);
      // conversationId was cleared and stays cleared until the queued turn finishes.
      expect(state.registry.get(rec.tenantId)!.conversationId).toBeUndefined();
      expect(state.variables.listScrubPending().filter((m) => m.tenantId === rec.tenantId)).toEqual([]);
      expect(state.scrubSnapshots.size).toBe(0);

      // Listed paths are gone; unlisted files and turns.db stay byte-identical.
      for (const p of listed) expect(existsSync(p)).toBe(false);
      for (const [p, bytes] of beforeUnlisted) expect(readFileSync(p).equals(bytes)).toBe(true);
      expect(readFileSync(join(gw.dataDir, "tenants", "turns.db")).equals(beforeTurns)).toBe(true);
      expect(state.variables.getRowByName("team", rec.tenantId, "KEEP_VAR")!.id).toBe(variableRow.id);
      expect(auditRows(state, "test.before").length).toBe(1);

      const intents = auditRows(state, "variables.transcript_purge");
      expect(intents[0]!.actor).toBe(gw.admin.principal);
      expect(intents[0]!.target).toBe(`team:${rec.tenantId}`);
      expect(intents[0]!.detail).toBe(`tenant=${rec.tenantId} runtime=hermes,claude,codex files=12`);
      const done = auditRows(state, "variables.transcript_purge.done");
      expect(done[0]!.detail).toBe(`tenant=${rec.tenantId} deleted=12`);

      // The queued turn now starts and finishes; counter returns to 0.
      const turnRes = await turnP;
      expect(turnRes.exitCode).toBe(0);
      expect(existsSync(capture)).toBe(true);
      expect(state.chatPending.has(rec.tenantId)).toBe(false);
      expect(state.chatPending.size).toBe(0);
      expect(state.chatLocks.has(rec.tenantId)).toBe(false);
      // Second purge after success -> not scrub-sealed.
      state.variablesTranscriptPurgeLimiter.reset();
      const again = await purge(state, rec.tenantId, gw.adminToken);
      expect(again.status).toBe(409);
      expect((await again.json()).code).toBe("not_scrub_sealed");
    } finally {
      closeState(state);
    }
  }, 25_000);

  test("failed intent audit deletes nothing", async () => {
    const gw = createGateway("audit-fail");
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      sealTeam(state, rec);
      rec.conversationId = "keep-conv";
      state.registry.upsert(rec);
      const listed = populateListedPaths(rec);
      const before = new Map(listed.map((p) => [p, readFileSync(p)]));
      const original = state.audit.record.bind(state.audit);
      state.audit.record = ((actor: string, action: string, target?: string, detail?: string) => {
        if (action === "variables.transcript_purge") throw new Error("audit write failed");
        return original(actor, action, target, detail);
      }) as typeof state.audit.record;
      const res = await purge(state, rec.tenantId, gw.adminToken);
      expect(res.status).toBe(500);
      for (const [p, bytes] of before) {
        expect(existsSync(p)).toBe(true);
        expect(readFileSync(p).equals(bytes)).toBe(true);
      }
      expect(state.registry.get(rec.tenantId)!.conversationId).toBe("keep-conv");
      expect(state.variables.listScrubPending()).toHaveLength(1);
      expect(auditRows(state, "variables.transcript_purge")).toEqual([]);
      expect(state.chatPending.has(rec.tenantId)).toBe(false);
      expect(state.chatPending.size).toBe(0);
      state.audit.record = original;
    } finally {
      closeState(state);
    }
  });

  test("partial deletion failure keeps markers/sealed, audits failed with deleted count, retry deletes rest", async () => {
    const gw = createGateway("partial-fail");
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      sealTeam(state, rec, "claude");
      rec.conversationId = "conv-1";
      state.registry.upsert(rec);
      const listed = populateListedPaths(rec);
      setTranscriptPurgeTestHooks({
        beforeDelete: (info) => {
          if (info.index === 2) {
            const err = new Error("injected") as Error & { code?: string };
            err.code = "injected_failure";
            throw err;
          }
        },
      });
      const res = await purge(state, rec.tenantId, gw.adminToken);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.code).toBe("transcript_purge_failed");
      expect(body.deleted).toBe(2);
      // First two deleted, rest intact; markers still sealed; conversationId cleared.
      expect(existsSync(listed[0]!)).toBe(false);
      expect(existsSync(listed[1]!)).toBe(false);
      for (const p of listed.slice(2)) expect(existsSync(p)).toBe(true);
      expect(state.variables.listScrubPending()[0]!.sealedAt).toBeTruthy();
      expect(state.registry.get(rec.tenantId)!.conversationId).toBeUndefined();
      const failed = auditRows(state, "variables.transcript_purge.failed");
      expect(failed).toHaveLength(1);
      expect(failed[0]!.detail).toBe(`tenant=${rec.tenantId} deleted=2 reason=injected_failure`);
      expect(auditRows(state, "variables.transcript_purge.done")).toEqual([]);
      expect(state.chatPending.has(rec.tenantId)).toBe(false);
      expect(state.chatPending.size).toBe(0);

      // Retry deletes remaining paths, clears markers, writes done.
      setTranscriptPurgeTestHooks(null);
      state.variablesTranscriptPurgeLimiter.reset();
      const retry = await purge(state, rec.tenantId, gw.adminToken);
      expect(retry.status).toBe(200);
      const retryBody = await retry.json();
      expect(retryBody.deleted).toBe(10);
      for (const p of listed) expect(existsSync(p)).toBe(false);
      expect(state.variables.listScrubPending()).toEqual([]);
      expect(auditRows(state, "variables.transcript_purge.done")[0]!.detail).toBe(
        `tenant=${rec.tenantId} deleted=10`,
      );
      const intents = auditRows(state, "variables.transcript_purge");
      expect(intents).toHaveLength(2);
      expect(intents.some((r) => r.detail?.includes("files=10"))).toBe(true);
      expect(intents.some((r) => r.detail?.includes("files=12"))).toBe(true);
    } finally {
      closeState(state);
    }
  });

  test("attach sessions, hub tickets and an attach-hub lock are untouched and never waited on", async () => {
    const gw = createGateway("attach-untouched");
    const state = gw.state;
    try {
      const rec = makeTenant(state);
      sealTeam(state, rec);
      populateListedPaths(rec);

      // An attached tenant with its own home/scratch and hub tickets directory.
      const hub = join(gw.root, "workspace", "Projects", "co-hub");
      const tickets = join(hub, "tickets");
      mkdirSync(tickets, { recursive: true });
      const ticketFile = join(tickets, "t1.yaml");
      writeFileSync(ticketFile, "ticket: keep\n");
      const attach = state.registry.create({
        variant: "co-consult",
        name: "attach-one",
        kind: "attached",
        attachHub: hub,
        projectDir: hub,
        ownerPrincipal: "spoke-attach",
      });
      mkdirSync(attach.hermesHome, { recursive: true });
      mkdirSync(runtimeHomeDir(attach, "claude"), { recursive: true });
      const attachHomeFile = join(attach.hermesHome, "state.db");
      writeFileSync(attachHomeFile, "attach state");
      const attachClaudeFile = join(runtimeHomeDir(attach, "claude"), "history.jsonl");
      writeFileSync(attachClaudeFile, "attach history");
      const scratch = join(dirname(attach.hermesHome), "project", "scratch.txt");
      mkdirSync(dirname(scratch), { recursive: true });
      writeFileSync(scratch, "scratch");
      const before = new Map(
        [ticketFile, attachHomeFile, attachClaudeFile, scratch].map((p) => [p, readFileSync(p)]),
      );

      // A permanently pending attach-hub lock would hang any purge that waits on it.
      const hubKey = `attach-hub:${hub}`;
      const never = new Promise<never>(() => {});
      state.chatLocks.set(hubKey, never);

      const res = await purge(state, rec.tenantId, gw.adminToken);
      expect(res.status).toBe(200);
      expect((await res.json()).deleted).toBe(12);
      for (const [p, bytes] of before) {
        expect(existsSync(p)).toBe(true);
        expect(readFileSync(p).equals(bytes)).toBe(true);
      }
      expect(state.chatLocks.get(hubKey)).toBe(never);
      expect(state.variables.listScrubPending().filter((m) => m.tenantId === attach.tenantId)).toEqual([]);
    } finally {
      closeState(state);
    }
  });
});
