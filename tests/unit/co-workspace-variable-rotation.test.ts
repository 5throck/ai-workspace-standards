/**
 * Stage 6A rotation, sealed rows, restore and purge-sealed tests (design 2026-12-19
 * co-workspace environment variables §5, §7, §10 stage 6): KEK DEK rewrap (idempotent,
 * resumable, CAS against concurrent replace), sealed-row status/health, restore without the
 * matching ring, and admin purge-sealed (normal and install-mismatch recovery).
 */

import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuditLog } from "../../services/co-workspace/src/hardening";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import { handleRequest } from "../../services/co-workspace/src/server";
import { runChat } from "../../services/co-workspace/src/chat";
import { validateBootRequirements } from "../../services/co-workspace/src/boot-check";
import { HttpError } from "../../services/co-workspace/src/http";
import { VariableStore } from "../../services/co-workspace/src/variable-store";
import { parseKeyring } from "../../services/co-workspace/src/variable-ring";
import {
  computeKcv,
  decryptHistoryValue,
  deriveSubkeys,
  kcvMatches,
} from "../../services/co-workspace/src/variable-crypto";

const KEY1 = Buffer.alloc(32, 0x11);
const KEY2 = Buffer.alloc(32, 0x22);
const KEY3 = Buffer.alloc(32, 0x33);
const INSTALL = Buffer.alloc(16, 0x44);
const INSTALL_B = Buffer.alloc(16, 0x55);

function ringText(opts: { install?: Buffer; keys?: Array<[number, Buffer]>; active?: number } = {}): string {
  const install = opts.install ?? INSTALL;
  const keys = opts.keys ?? [[1, KEY1]];
  const active = opts.active ?? keys[keys.length - 1]![0];
  return [`install=${install.toString("base64")}`, ...keys.map(([v, k]) => `${v}:${k.toString("base64")}`), `active=${active}`].join("\n") + "\n";
}

const ROOTS: string[] = [];
function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-rot-${label}-`));
  ROOTS.push(dir);
  return dir;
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

function closeState(state: GatewayState): void {
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
    try {
      store.close();
    } catch {
      /* already closed */
    }
  }
}

function openStore(
  dir: string,
  opts: { ring?: string | null; audit?: AuditLog; isolation?: "process" | "docker" } = {},
): VariableStore {
  const audit = opts.audit ?? new AuditLog(dir);
  const ring = opts.ring === undefined ? ringText() : opts.ring;
  return new VariableStore({
    dataDir: dir,
    audit,
    ring: ring ? parseKeyring(ring) : null,
    ringError: null,
    variablesMode: "store",
    isolation: opts.isolation ?? "docker",
    processAck: false,
  });
}

function auditRows(dir: string, action?: string): Array<{ actor: string; action: string; target: string | null; detail: string | null }> {
  const log = new AuditLog(dir);
  try {
    return log.query({ ...(action ? { action } : {}), page: 1, size: 500 }).entries as Array<{
      actor: string;
      action: string;
      target: string | null;
      detail: string | null;
    }>;
  } finally {
    log.close();
  }
}

function expectHttpError(fn: () => unknown, status: number, code?: string): HttpError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(status);
    if (code !== undefined) expect(he.code).toBe(code);
    return he;
  }
  throw new Error("expected HttpError");
}

function writePlain(store: VariableStore, scopeId: string, name: string, value: string, expectedVersion = 0) {
  return store.writeVariable({
    scope: "team",
    scopeId,
    name,
    value,
    kind: "plain",
    expectedVersion,
    actor: "alice",
  });
}

interface GwOpts {
  root?: string;
  dataDir?: string;
  ringPath?: string;
  ringText?: string | null;
  variables?: "off" | "store" | "inject";
  isolation?: "process" | "docker";
  processAck?: boolean;
  hermesBin?: string;
}

function writeRingFile(path: string, text: string): void {
  writeFileSync(path, text);
  chmodSync(path, 0o600);
}

function createGw(label: string, opts: GwOpts = {}): {
  state: GatewayState;
  root: string;
  dataDir: string;
  ringPath: string;
  env: Record<string, string>;
} {
  const root = opts.root ?? makeRoot(label);
  const dataDir = opts.dataDir ?? join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const ringPath = opts.ringPath ?? join(root, "ring.key");
  if (!existsSync(ringPath) || opts.ringText !== undefined) {
    writeRingFile(ringPath, opts.ringText === null ? "" : (opts.ringText ?? ringText()));
  }
  const keyFile = join(root, "api-keys.txt");
  writeFileSync(keyFile, "attach-test-key:attach-label,,spoke-attach\n");
  chmodSync(keyFile, 0o600);
  const env: Record<string, string> = {
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_VARIABLES: opts.variables ?? "store",
    CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
    CO_WORKSPACE_ISOLATION: opts.isolation ?? "docker",
    CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    CO_WORKSPACE_API_KEYS: "bearer-test-key",
    CO_WORKSPACE_API_KEYS_FILE: keyFile,
    CO_WORKSPACE_CSRF_REQUIRED: "false",
    ...(opts.processAck ? { CO_WORKSPACE_VARS_PROCESS_ACK: "1" } : {}),
    // HERMES_BIN_PREFIX lets the plain .ts fake run on Windows CI via `bun fake-hermes.ts`.
    ...(opts.hermesBin ? { HERMES_BIN: opts.hermesBin, HERMES_BIN_PREFIX: "bun" } : {}),
  };
  const state = createState(loadConfig(env));
  return { state, root, dataDir, ringPath, env };
}

function addUser(state: GatewayState, principal: string, role: "user" | "admin" = "user", pw = "user-password-1") {
  const user = state.users.createUser({
    email: `${principal}@example.test`,
    name: principal,
    password: pw,
    role,
  })!;
  return { user, token: state.users.createSession(user.id) };
}

interface SendOpts {
  method?: string;
  token?: string;
  bearer?: string;
  adminPassword?: string;
  csrf?: boolean;
  body?: unknown;
}

function send(state: GatewayState, path: string, opts: SendOpts = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers["x-requested-with"] = "co-workspace";
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  if (opts.adminPassword !== undefined) headers["x-admin-password"] = opts.adminPassword;
  const init: RequestInit = { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers };
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, init));
}

// ── KEK rewrap ──────────────────────────────────────────────────────────────────────────

describe("stage 6A KEK rewrap", () => {
  test("rewraps live rows and history DEKs only, preserves ciphertext/version/metadata, audits, idempotent", () => {
    const dir = makeRoot("rewrap-full");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    const created = writePlain(s1, "t1", "PLAIN_ROW", "rewrap-value-1");
    writePlain(s1, "t1", "PLAIN_ROW", "rewrap-value-2", created.version);
    const liveBefore = s1.getRowById(created.id)!;
    const histBefore = s1.db
      .query("SELECT * FROM variable_history WHERE variable_id = ? AND version = 1")
      .get(created.id) as {
      ciphertext: Uint8Array;
      nonce: Uint8Array;
      wrapped_dek: Uint8Array;
      wrap_nonce: Uint8Array;
      kek_version: number;
    };
    expect(liveBefore.version).toBe(2);
    expect(liveBefore.kekVersion).toBe(1);
    expect(histBefore.kek_version).toBe(1);
    s1.close();

    const s2 = openStore(dir, {
      ring: ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }),
    });
    const res = s2.rewrapVariableKeys({ actor: "root-admin" });
    expect(res).toEqual({ activeVersion: 2, rewrapped: 2, remainingByVersion: {} });

    const liveAfter = s2.getRowById(created.id)!;
    expect(liveAfter.version).toBe(2);
    expect(liveAfter.kekVersion).toBe(2);
    expect(liveAfter.ciphertext.equals(liveBefore.ciphertext)).toBe(true);
    expect(liveAfter.nonce.equals(liveBefore.nonce)).toBe(true);
    expect(liveAfter.wrappedDek.equals(liveBefore.wrappedDek)).toBe(false);
    expect(liveAfter.wrapNonce.equals(liveBefore.wrapNonce)).toBe(false);
    expect(liveAfter.updatedAt).toBe(liveBefore.updatedAt);
    expect(liveAfter.updatedBy).toBe(liveBefore.updatedBy);
    expect(s2.decryptRowForRead(liveAfter)).toBe("rewrap-value-2");

    const histAfter = s2.db
      .query("SELECT * FROM variable_history WHERE variable_id = ? AND version = 1")
      .get(created.id) as {
      ciphertext: Uint8Array;
      nonce: Uint8Array;
      wrapped_dek: Uint8Array;
      wrap_nonce: Uint8Array;
      kek_version: number;
      version: number;
    };
    expect(Number(histAfter.kek_version)).toBe(2);
    expect(Buffer.from(histAfter.ciphertext).equals(Buffer.from(histBefore.ciphertext))).toBe(true);
    expect(Buffer.from(histAfter.nonce).equals(Buffer.from(histBefore.nonce))).toBe(true);
    expect(Buffer.from(histAfter.wrapped_dek).equals(Buffer.from(histBefore.wrapped_dek))).toBe(false);
    expect(
      decryptHistoryValue({
        kek: s2.getKekForVersion(2)!,
        installId: INSTALL,
        id: created.id,
        version: 1,
        kekVersion: 2,
        ciphertext: Buffer.from(histAfter.ciphertext),
        nonce: Buffer.from(histAfter.nonce),
        wrappedDek: Buffer.from(histAfter.wrapped_dek),
        wrapNonce: Buffer.from(histAfter.wrap_nonce),
      }),
    ).toBe("rewrap-value-1");

    const start = auditRows(dir, "variables.rewrap.start");
    const finish = auditRows(dir, "variables.rewrap.finish");
    expect(start).toHaveLength(1);
    expect(finish).toHaveLength(1);
    expect(start[0]!.actor).toBe("root-admin");
    expect(start[0]!.detail).toBe("from=1 to=2 remaining=2");
    expect(finish[0]!.actor).toBe("root-admin");
    expect(finish[0]!.detail).toBe("from=1 to=2 remaining=0");
    expect(JSON.stringify([...start, ...finish])).not.toContain(KEY1.toString("base64"));
    expect(JSON.stringify([...start, ...finish])).not.toContain("rewrap-value");

    // Idempotent rerun: no state change.
    const beforeRerun = s2.getRowById(created.id)!;
    const rerun = s2.rewrapVariableKeys({ actor: "root-admin" });
    expect(rerun.rewrapped).toBe(0);
    expect(rerun.remainingByVersion).toEqual({});
    expect(s2.getRowById(created.id)!.wrappedDek.equals(beforeRerun.wrappedDek)).toBe(true);
    expect(s2.getVariableStatus().sealed).toEqual({ missing_version: {}, auth_failed: {} });
    s2.close();

    // Old version can be removed once remaining is zero.
    const s3 = openStore(dir, { ring: ringText({ keys: [[2, KEY2]], active: 2 }) });
    expect(s3.decryptRowForRead(s3.getRowById(created.id)!)).toBe("rewrap-value-2");
    expect(s3.getVariableStatus().sealed.missing_version).toEqual({});
    s3.close();
  });

  test("partial rewrap is resumable: missing old KEK rows stay counted and are rewrapped once restored", () => {
    const dir = makeRoot("rewrap-resume");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    writePlain(s1, "t1", "SEED_V1", "value-under-v1");
    s1.close();

    const s2 = openStore(dir, { ring: ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }) });
    writePlain(s2, "t1", "V2_ROW", "value-under-v2");
    s2.close();

    // Version 1 is missing from the ring: v2 rows rewrap to v3, v1 rows stay sealed.
    const s3 = openStore(dir, { ring: ringText({ keys: [[2, KEY2], [3, KEY3]], active: 3 }) });
    const partial = s3.rewrapVariableKeys({ actor: "ops" });
    expect(partial.activeVersion).toBe(3);
    expect(partial.rewrapped).toBe(1);
    expect(partial.remainingByVersion).toEqual({ "1": 1 });
    expect(s3.getRowByName("team", "t1", "V2_ROW")!.kekVersion).toBe(3);
    expect(s3.decryptRowForRead(s3.getRowByName("team", "t1", "V2_ROW")!)).toBe("value-under-v2");
    expect(s3.getRowByName("team", "t1", "SEED_V1")!.kekVersion).toBe(1);
    expect(s3.tryDecrypt(s3.getRowByName("team", "t1", "SEED_V1")!).reason).toBe("missing_version");
    const finishes = auditRows(dir, "variables.rewrap.finish");
    expect(finishes.some((a) => a.detail === "from=2 to=3 remaining=0")).toBe(true);
    expect(finishes.some((a) => a.detail === "from=1 to=3 remaining=1")).toBe(true);
    s3.close();

    // Old key restored: the remaining row rewraps and decrypts.
    const s4 = openStore(dir, { ring: ringText({ keys: [[1, KEY1], [2, KEY2], [3, KEY3]], active: 3 }) });
    const resumed = s4.rewrapVariableKeys({ actor: "ops" });
    expect(resumed.rewrapped).toBe(1);
    expect(resumed.remainingByVersion).toEqual({});
    const seed = s4.getRowByName("team", "t1", "SEED_V1")!;
    expect(seed.kekVersion).toBe(3);
    expect(s4.decryptRowForRead(seed)).toBe("value-under-v1");
    s4.close();
  });

  test("old wrap auth failure leaves the row untouched and reported; no ring / install mismatch throw typed errors", () => {
    const dir = makeRoot("rewrap-fail");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    writePlain(s1, "t1", "GOOD_ROW", "good-value");
    writePlain(s1, "t1", "TAMPER_WRAP", "tampered-value");
    const tampered = s1.getRowByName("team", "t1", "TAMPER_WRAP")!;
    const badWrap = Buffer.from(tampered.wrappedDek);
    badWrap[0] = badWrap[0]! ^ 0xff;
    s1.db.query("UPDATE variables SET wrapped_dek = ? WHERE id = ?").run(badWrap, tampered.id);
    const tamperedBefore = s1.getRowById(tampered.id)!;
    s1.close();

    const s2 = openStore(dir, { ring: ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }) });
    const res = s2.rewrapVariableKeys({ actor: "ops" });
    expect(res.rewrapped).toBe(1);
    expect(res.remainingByVersion).toEqual({ "1": 1 });
    const stillTampered = s2.getRowById(tampered.id)!;
    expect(stillTampered.kekVersion).toBe(1);
    expect(stillTampered.wrappedDek.equals(tamperedBefore.wrappedDek)).toBe(true);
    expect(stillTampered.wrapNonce.equals(tamperedBefore.wrapNonce)).toBe(true);
    expect(s2.decryptRowForRead(s2.getRowByName("team", "t1", "GOOD_ROW")!)).toBe("good-value");
    expect(s2.getVariableStatus().sealed.auth_failed["1"]).toBe(1);
    s2.close();

    // No ring loaded: typed 400 no_keyring, no row changes.
    const sNoRing = openStore(dir, { ring: null });
    const before = sNoRing.listAllRows().map((r) => ({ id: r.id, kek: r.kekVersion, ct: r.ciphertext.toString("hex") }));
    expectHttpError(() => sNoRing.rewrapVariableKeys({ actor: "ops" }), 400, "no_keyring");
    expect(sNoRing.listAllRows().map((r) => ({ id: r.id, kek: r.kekVersion, ct: r.ciphertext.toString("hex") }))).toEqual(before);
    sNoRing.close();

    // Install mismatch: typed 503 variables_sealed, no row changes.
    const sMismatch = openStore(dir, {
      ring: ringText({ install: INSTALL_B, keys: [[1, KEY1], [2, KEY2]], active: 2 }),
    });
    expect(sMismatch.installMismatchState).toBe(true);
    const beforeMismatch = sMismatch.listAllRows().map((r) => ({ id: r.id, kek: r.kekVersion, ct: r.ciphertext.toString("hex") }));
    expectHttpError(() => sMismatch.rewrapVariableKeys({ actor: "ops" }), 503, "variables_sealed");
    expect(sMismatch.listAllRows().map((r) => ({ id: r.id, kek: r.kekVersion, ct: r.ciphertext.toString("hex") }))).toEqual(beforeMismatch);
    sMismatch.close();
  });

  test("concurrent replace during rewrap wins via CAS; hook sees snapshot then update is skipped", () => {
    const dir = makeRoot("rewrap-cas");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    const target = writePlain(s1, "t1", "TARGET", "old-target-value");
    writePlain(s1, "t1", "TARGET", "current-target-value", target.version);
    writePlain(s1, "t1", "OTHER", "other-value");
    s1.close();

    const s2 = openStore(dir, { ring: ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }) });
    const targetId = s2.getRowByName("team", "t1", "TARGET")!.id;
    let hookCalls = 0;
    let winnerRow: ReturnType<VariableStore["getRowById"]> = null;
    const res = s2.rewrapVariableKeys({
      actor: "ops",
      onBeforeCas: (info) => {
        if (info.kind !== "variable" || info.id !== targetId) return;
        hookCalls += 1;
        // Concurrent writer replaces the snapshot row under the active KEK -> version 3.
        s2.writeVariable({
          scope: "team",
          scopeId: "t1",
          name: "TARGET",
          value: "concurrent-winner-value",
          kind: "plain",
          expectedVersion: 2,
          actor: "bob",
        });
        winnerRow = s2.getRowById(targetId);
      },
    });
    expect(hookCalls).toBe(1);
    expect(winnerRow!.version).toBe(3);
    expect(winnerRow!.kekVersion).toBe(2);
    const finalRow = s2.getRowById(targetId)!;
    expect(finalRow.version).toBe(3);
    expect(finalRow.kekVersion).toBe(2);
    expect(finalRow.ciphertext.equals(winnerRow!.ciphertext)).toBe(true);
    expect(finalRow.nonce.equals(winnerRow!.nonce)).toBe(true);
    expect(finalRow.wrappedDek.equals(winnerRow!.wrappedDek)).toBe(true);
    expect(finalRow.wrapNonce.equals(winnerRow!.wrapNonce)).toBe(true);
    expect(finalRow.updatedAt).toBe(winnerRow!.updatedAt);
    expect(s2.decryptRowForRead(finalRow)).toBe("concurrent-winner-value");
    // OTHER live row + TARGET's v1 history row rewrapped; the concurrent live write was skipped.
    expect(res.rewrapped).toBe(2);
    expect(res.remainingByVersion).toEqual({});
    const other = s2.getRowByName("team", "t1", "OTHER")!;
    expect(other.kekVersion).toBe(2);
    expect(s2.decryptRowForRead(other)).toBe("other-value");
    const winnerHist = s2.db
      .query("SELECT * FROM variable_history WHERE variable_id = ? AND version = 2")
      .get(targetId) as { ciphertext: Uint8Array; nonce: Uint8Array; wrapped_dek: Uint8Array; wrap_nonce: Uint8Array; kek_version: number };
    expect(Number(winnerHist.kek_version)).toBe(2);
    expect(
      decryptHistoryValue({
        kek: s2.getKekForVersion(2)!,
        installId: INSTALL,
        id: targetId,
        version: 2,
        kekVersion: 2,
        ciphertext: Buffer.from(winnerHist.ciphertext),
        nonce: Buffer.from(winnerHist.nonce),
        wrappedDek: Buffer.from(winnerHist.wrapped_dek),
        wrapNonce: Buffer.from(winnerHist.wrap_nonce),
      }),
    ).toBe("current-target-value");
    s2.close();
  });

  test("POST /admin/variables/rewrap enforces session/admin/CSRF/reauth and returns metadata only", async () => {
    const root = makeRoot("rewrap-api");
    const ringPath = join(root, "ring.key");
    writeRingFile(ringPath, ringText({ keys: [[1, KEY1]], active: 1 }));
    const gw1 = createGw("rewrap-api-1", { root, ringPath });
    const row = gw1.state.variables.writeVariable({
      scope: "platform",
      scopeId: "",
      name: "ROTATE_ME",
      value: "rotate-me-value-123",
      kind: "plain",
      expectedVersion: 0,
      actor: "system",
    });
    closeState(gw1.state);

    writeRingFile(ringPath, ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }));
    const gw2 = createGw("rewrap-api-2", { root, ringPath });
    const state = gw2.state;
    try {
      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const alice = addUser(state, "alice");

      // Central admin gate before route resolution: a bearer-only call has no admin
      // browser session and is 401 sign-in required.
      const noSession = await send(state, "/admin/variables/rewrap", {
        method: "POST",
        bearer: "bearer-test-key",
      });
      expect(noSession.status).toBe(401);
      expect((await noSession.json()).error).toBe("sign-in required");
      const nonAdmin = await send(state, "/admin/variables/rewrap", { method: "POST", token: alice.token });
      expect(nonAdmin.status).toBe(403);
      const noCsrf = await send(state, "/admin/variables/rewrap", {
        method: "POST",
        token: admin.token,
        adminPassword: "admin-password-1",
        csrf: false,
      });
      expect(noCsrf.status).toBe(403);
      const noReauth = await send(state, "/admin/variables/rewrap", { method: "POST", token: admin.token });
      expect(noReauth.status).toBe(403);
      expect(state.variables.getRowById(row.id)!.kekVersion).toBe(1);

      const ok = await send(state, "/admin/variables/rewrap", {
        method: "POST",
        token: admin.token,
        adminPassword: "admin-password-1",
      });
      expect(ok.status).toBe(200);
      const text = await ok.text();
      const body = JSON.parse(text) as { activeVersion: number; rewrapped: number; remainingByVersion: Record<string, number> };
      expect(body).toEqual({ activeVersion: 2, rewrapped: 1, remainingByVersion: {} });
      expect(text).not.toContain(KEY1.toString("base64"));
      expect(text).not.toContain(KEY2.toString("base64"));
      expect(text).not.toContain("rotate-me-value");
      expect(text).not.toContain("ciphertext");
      const after = state.variables.getRowById(row.id)!;
      expect(after.version).toBe(1);
      expect(after.kekVersion).toBe(2);
      expect(state.variables.decryptRowForRead(after)).toBe("rotate-me-value-123");

      const start = state.audit.query({ action: "variables.rewrap.start", page: 1, size: 50 }).entries;
      const finish = state.audit.query({ action: "variables.rewrap.finish", page: 1, size: 50 }).entries;
      expect(start.some((e) => e.actor === admin.user.principal && e.detail === "from=1 to=2 remaining=1")).toBe(true);
      expect(finish.some((e) => e.actor === admin.user.principal && e.detail === "from=1 to=2 remaining=0")).toBe(true);
    } finally {
      closeState(state);
    }
  });
});

// ── Sealed rows, status, health and restore ─────────────────────────────────────────────

describe("stage 6A sealed rows, status, health and restore", () => {
  test("status splits missing_version and auth_failed; decrypt audit only on reads; /health status only", async () => {
    const root = makeRoot("status");
    const ringPath = join(root, "ring.key");
    writeRingFile(ringPath, ringText({ keys: [[1, KEY1]], active: 1 }));
    const gw1 = createGw("status-1", { root, ringPath });
    writePlain(gw1.state.variables, "t1", "TEAM_MISSING", "hidden-missing-value-123");
    closeState(gw1.state);

    writeRingFile(ringPath, ringText({ keys: [[2, KEY2]], active: 2 }));
    const gw2 = createGw("status-2", { root, ringPath });
    const state = gw2.state;
    try {
      writePlain(state.variables, "t1", "TEAM_OK", "healthy-value-123");
      const tamperedRow = writePlain(state.variables, "t1", "TEAM_TAMPER", "hidden-tampered-value-456");
      const bad = Buffer.from(tamperedRow.id ? state.variables.getRowById(tamperedRow.id)!.ciphertext : Buffer.alloc(0));
      bad[0] = bad[0]! ^ 0x01;
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(bad, tamperedRow.id);

      const status = state.variables.getVariableStatus();
      expect(status.installMismatch).toBe(false);
      expect(status.sealed.missing_version).toEqual({ "1": 1 });
      expect(status.sealed.auth_failed).toEqual({ "2": 1 });
      expect(status.missing_version).toEqual(status.sealed.missing_version);
      expect(status.auth_failed).toEqual(status.sealed.auth_failed);
      // Status computation itself audits no decrypt failures.
      expect(auditRows(root + "/data", "variable.decrypt.failed")).toEqual([]);
      const statusText = JSON.stringify(status);
      expect(statusText).not.toContain("hidden-missing-value");
      expect(statusText).not.toContain("hidden-tampered-value");
      expect(statusText).not.toContain("healthy-value");

      const listed = state.variables.listScope("team", "t1", { revealPlain: true, actor: "admin" });
      const missingEntry = listed.find((e) => e.name === "TEAM_MISSING")!;
      const tamperedEntry = listed.find((e) => e.name === "TEAM_TAMPER")!;
      const okEntry = listed.find((e) => e.name === "TEAM_OK")!;
      expect(missingEntry.sealed).toBe(true);
      expect(missingEntry.sealedReason).toBe("missing_version");
      expect(missingEntry.value).toBeUndefined();
      expect(tamperedEntry.sealed).toBe(true);
      expect(tamperedEntry.sealedReason).toBe("auth_failed");
      expect(tamperedEntry.value).toBeUndefined();
      expect(okEntry.value).toBe("healthy-value-123");
      const fails = auditRows(root + "/data", "variable.decrypt.failed");
      expect(fails.some((e) => e.detail === "name=TEAM_MISSING reason=missing_version")).toBe(true);
      expect(fails.some((e) => e.detail === "name=TEAM_TAMPER reason=auth_failed")).toBe(true);
      expect(JSON.stringify(fails)).not.toContain("hidden-tampered-value");

      const health = await handleRequest(state, new Request("http://127.0.0.1/health"));
      expect(health.status).toBe(200);
      const healthText = await health.text();
      const healthJson = JSON.parse(healthText) as { variables: string };
      expect(healthJson.variables).toBe("sealed");
      for (const forbidden of [
        "missing_version",
        "auth_failed",
        "scrubSealedTeams",
        "TEAM_MISSING",
        "TEAM_TAMPER",
        "hidden-missing-value",
        "hidden-tampered-value",
        '"sealed":',
        "tenantId",
      ]) {
        expect(healthText).not.toContain(forbidden);
      }
    } finally {
      closeState(state);
    }

    // Fresh store: /health reports "ok"; a scrub-sealed team makes it "degraded" with no ids.
    const gw3 = createGw("status-3");
    try {
      const okHealth = await (await handleRequest(gw3.state, new Request("http://127.0.0.1/health"))).json();
      expect((okHealth as { variables: string }).variables).toBe("ok");
      gw3.state.variables.db
        .query(
          "INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at, sealed_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run("hidden-team-id", "turn-1", "hermes", "[]", new Date().toISOString(), new Date().toISOString());
      const degradedRes = await handleRequest(gw3.state, new Request("http://127.0.0.1/health"));
      const degradedText = await degradedRes.text();
      expect((JSON.parse(degradedText) as { variables: string }).variables).toBe("degraded");
      expect(degradedText).not.toContain("hidden-team-id");
      expect(degradedText).not.toContain("scrubSealedTeams");
    } finally {
      closeState(gw3.state);
    }
  });

  test("restore without the matching ring seals rows missing_version and refuses only affected turns", async () => {
    const rootA = makeRoot("restore-a");
    const rootB = makeRoot("restore-b");
    const dataA = join(rootA, "data");
    const ringA = join(rootA, "ring.key");
    const capture = join(rootB, "capture.json");
    writeRingFile(ringA, ringText({ keys: [[1, KEY1]], active: 1 }));

    const fakeHermes = join(rootB, "fake-hermes.ts");
    writeFileSync(
      fakeHermes,
      `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
const secret = process.env.TEAM_VAR ?? "";
writeFileSync(${JSON.stringify(capture)}, JSON.stringify({ argv: process.argv, env: process.env }));
await Bun.stdin.text().catch(() => "");
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-hermes" }));
console.log(JSON.stringify({ type: "text", text: "echo:" + secret }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hermes", exit_code: 0, text: "final:" + secret, tokens: { input: 1, output: 2, total: 3 } }));
`,
    );
    chmodSync(fakeHermes, 0o755);

    const gwA = createGw("restore-a", {
      root: rootA,
      dataDir: dataA,
      ringPath: ringA,
      ringText: ringText({ keys: [[1, KEY1]], active: 1 }),
      variables: "inject",
      isolation: "process",
      processAck: true,
      hermesBin: fakeHermes,
    });
    let tenantA: TenantRecord;
    let tenantB: TenantRecord;
    try {
      const makeTenant = (state: GatewayState, owner: string): TenantRecord => {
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
      };
      tenantA = makeTenant(gwA.state, "alice");
      tenantB = makeTenant(gwA.state, "bob");
      writePlain(gwA.state.variables, tenantA.tenantId, "TEAM_VAR", "restore-secret-value-123");
    } finally {
      closeState(gwA.state);
    }

    // Simulate restore of the backup data dir without the matching ring: new ring active v2,
    // no version 1 key, same install id.
    const dataB = join(rootB, "data");
    cpSync(dataA, dataB, { recursive: true });
    const ringB = join(rootB, "ring.key");
    writeRingFile(ringB, ringText({ keys: [[2, KEY2]], active: 2 }));
    const gwB = createGw("restore-b", {
      root: rootB,
      dataDir: dataB,
      ringPath: ringB,
      ringText: ringText({ keys: [[2, KEY2]], active: 2 }),
      variables: "inject",
      isolation: "process",
      processAck: true,
      hermesBin: fakeHermes,
    });
    const stateB = gwB.state;
    try {
      expect(stateB.variables.installMismatchState).toBe(false);
      const status = stateB.variables.getVariableStatus();
      expect(status.sealed.missing_version).toEqual({ "1": 1 });
      expect(stateB.variables.getRowByName("team", tenantA.tenantId, "TEAM_VAR")!.kekVersion).toBe(1);

      const boot = validateBootRequirements({
        variants: ["co-consult"],
        workspaceDir: join(rootB, "ws"),
        dataDir: dataB,
        env: gwB.env,
        exists: () => true,
        stat: () => null, // POSIX mode/ownership is asserted by boot-validation; Windows has no 0600 bits
        variableChecks: {
          getStoredKcv: (v) => stateB.variables.getStoredKcv(v),
          secretRowCount: stateB.variables.secretRowCount(),
          installMismatch: stateB.variables.installMismatchState,
        },
      });
      expect(boot.ok).toBe(true);

      const recA = stateB.registry.get(tenantA.tenantId)!;
      let refusal: unknown;
      try {
        await runChat(stateB, recA, "hi", undefined, undefined, "alice", undefined, "session");
      } catch (err) {
        refusal = err;
      }
      expect(refusal).toBeInstanceOf(HttpError);
      expect((refusal as HttpError).status).toBe(503);
      expect((refusal as HttpError).code).toBe("variables_sealed");
      // Refused before the child starts; no plaintext or sentinel in audit.
      expect(existsSync(capture)).toBe(false);
      const auditText = JSON.stringify(stateB.audit.query({ page: 1, size: 200 }).entries);
      expect(auditText).not.toContain("restore-secret-value-123");

      const recB = stateB.registry.get(tenantB.tenantId)!;
      const ok = await runChat(stateB, recB, "hi", undefined, undefined, "bob", undefined, "session");
      expect(ok.exitCode).toBe(0);
      expect(existsSync(capture)).toBe(true);
      const cap = JSON.parse(readFileSync(capture, "utf8")) as { env: Record<string, string> };
      expect(cap.env.TEAM_VAR).toBeUndefined();
    } finally {
      closeState(stateB);
    }
  }, 20_000);
});

// ── Purge-sealed ────────────────────────────────────────────────────────────────────────

describe("stage 6A purge-sealed", () => {
  test("POST /admin/variables/purge-sealed guards + deletes only sealed rows/history and audits count", async () => {
    const root = makeRoot("purge-sealed");
    const ringPath = join(root, "ring.key");
    writeRingFile(ringPath, ringText({ keys: [[1, KEY1]], active: 1 }));
    const gw1 = createGw("purge-1", { root, ringPath });
    const oldRow = writePlain(gw1.state.variables, "t1", "SEALED_MISSING", "missing-value-123");
    writePlain(gw1.state.variables, "t1", "SEALED_MISSING", "missing-value-456", oldRow.version);
    closeState(gw1.state);

    writeRingFile(ringPath, ringText({ keys: [[2, KEY2]], active: 2 }));
    const gw2 = createGw("purge-2", { root, ringPath });
    const state = gw2.state;
    try {
      writePlain(state.variables, "t1", "HEALTHY_ROW", "healthy-value-789");
      const tampered = writePlain(state.variables, "t1", "SEALED_TAMPERED", "tampered-value-999");
      const bad = Buffer.from(state.variables.getRowByName("team", "t1", "SEALED_TAMPERED")!.ciphertext);
      bad[0] = bad[0]! ^ 0x01;
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(bad, tampered.id);

      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const alice = addUser(state, "alice");
      expect(state.variables.getVariableStatus().sealed).toEqual({
        missing_version: { "1": 1 },
        auth_failed: { "2": 1 },
      });

      // Central admin gate before route resolution: a bearer-only call has no admin
      // browser session and is 401 sign-in required.
      const noSession = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        bearer: "bearer-test-key",
        csrf: true,
      });
      expect(noSession.status).toBe(401);
      expect((await noSession.json()).error).toBe("sign-in required");
      const nonAdmin = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: alice.token,
        adminPassword: "admin-password-1",
      });
      expect(nonAdmin.status).toBe(403);
      const noCsrf = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: admin.token,
        adminPassword: "admin-password-1",
        csrf: false,
      });
      expect(noCsrf.status).toBe(403);
      const noReauth = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: admin.token,
      });
      expect(noReauth.status).toBe(403);
      const wrongReauth = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: admin.token,
        adminPassword: "wrong-password",
      });
      expect(wrongReauth.status).toBe(403);
      expect(state.variables.listAllRows()).toHaveLength(3);
      expect(auditRows(gw2.dataDir, "variables.purge_sealed")).toEqual([]);

      const ok = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: admin.token,
        adminPassword: "admin-password-1",
      });
      expect(ok.status).toBe(200);
      const text = await ok.text();
      const body = JSON.parse(text) as { count: number; deleted: number };
      expect(body.count).toBe(2);
      expect(body.deleted).toBe(2);
      for (const value of ["missing-value", "tampered-value", "healthy-value"]) {
        expect(text).not.toContain(value);
      }

      expect(state.variables.getRowByName("team", "t1", "SEALED_MISSING")).toBeNull();
      expect(state.variables.getRowByName("team", "t1", "SEALED_TAMPERED")).toBeNull();
      const healthy = state.variables.getRowByName("team", "t1", "HEALTHY_ROW")!;
      expect(state.variables.decryptRowForRead(healthy)).toBe("healthy-value-789");
      const histCount = state.variables.db
        .query("SELECT COUNT(*) AS n FROM variable_history")
        .get() as { n: number };
      expect(Number(histCount.n)).toBe(0);
      expect(state.variables.getVariableStatus().sealed).toEqual({ missing_version: {}, auth_failed: {} });

      const purgeAudits = state.audit.query({ action: "variables.purge_sealed", page: 1, size: 50 }).entries;
      expect(purgeAudits).toHaveLength(1);
      expect(purgeAudits[0]!.actor).toBe(admin.user.principal);
      expect(purgeAudits[0]!.detail).toBe("count=2 history=1 adopted=false");
      const auditText = JSON.stringify(state.audit.query({ page: 1, size: 200 }).entries);
      expect(auditText).not.toContain("missing-value");
      expect(auditText).not.toContain("tampered-value");

      const health = await (await handleRequest(state, new Request("http://127.0.0.1/health"))).json();
      expect((health as { variables: string }).variables).toBe("ok");
    } finally {
      closeState(state);
    }
  });

  test("install mismatch purge-sealed adopts ring install id, resets exposed versions, replaces KCVs; writes and boot work", async () => {
    const root = makeRoot("purge-install");
    const ringPath = join(root, "ring.key");
    writeRingFile(ringPath, ringText({ keys: [[1, KEY1]], active: 1 }));
    const gw1 = createGw("purge-install-1", { root, ringPath });
    const dataDir = gw1.dataDir;
    const oldPlain = gw1.state.variables.writeVariable({
      scope: "platform",
      scopeId: "",
      name: "PLAT_OLD",
      value: "platform-old-value-123",
      kind: "plain",
      expectedVersion: 0,
      actor: "system",
    });
    gw1.state.variables.writeVariable({
      scope: "team",
      scopeId: "t1",
      name: "TEAM_OLD",
      value: "team-old-value-456",
      kind: "plain",
      expectedVersion: 0,
      actor: "system",
    });
    gw1.state.variables.writeVariable({
      scope: "team",
      scopeId: "t1",
      name: "TEAM_OLD_SECRET",
      value: "team-old-secret-value-789",
      kind: "secret",
      expectedVersion: 0,
      actor: "system",
    });
    void oldPlain;
    gw1.state.variables.db
      .query("UPDATE variable_meta SET process_exposed_versions = ? WHERE id = 1")
      .run(JSON.stringify([1]));
    closeState(gw1.state);

    writeRingFile(ringPath, ringText({ install: INSTALL_B, keys: [[3, KEY3]], active: 3 }));
    const gw2 = createGw("purge-install-2", { root, ringPath });
    const state = gw2.state;
    try {
      expect(state.variables.installMismatchState).toBe(true);
      expect(state.variables.getVariableStatus().installMismatch).toBe(true);
      expect(state.variables.getVariableStatus().sealed.missing_version).toEqual({ "1": 3 });
      expectHttpError(
        () =>
          state.variables.writeVariable({
            scope: "team",
            scopeId: "t1",
            name: "BLOCKED",
            value: "blocked-value",
            kind: "plain",
            expectedVersion: 0,
          }),
        503,
        "variables_sealed",
      );
      const healthBefore = await (await handleRequest(state, new Request("http://127.0.0.1/health"))).json();
      expect((healthBefore as { variables: string }).variables).toBe("sealed");

      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const res = await send(state, "/admin/variables/purge-sealed", {
        method: "POST",
        token: admin.token,
        adminPassword: "admin-password-1",
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { count: number };
      expect(body.count).toBe(3);

      expect(state.variables.listAllRows()).toEqual([]);
      const hist = state.variables.db.query("SELECT COUNT(*) AS n FROM variable_history").get() as { n: number };
      expect(Number(hist.n)).toBe(0);
      const meta = state.variables.db
        .query("SELECT install_id, process_exposed_versions FROM variable_meta WHERE id = 1")
        .get() as { install_id: string; process_exposed_versions: string };
      expect(meta.install_id).toBe(INSTALL_B.toString("base64"));
      expect(meta.process_exposed_versions).toBe("[]");
      const keys = state.variables.db
        .query("SELECT kek_version, kcv FROM variable_keys ORDER BY kek_version")
        .all() as Array<{ kek_version: number; kcv: Uint8Array }>;
      expect(keys).toHaveLength(1);
      expect(Number(keys[0]!.kek_version)).toBe(3);
      expect(
        kcvMatches(
          keys[0]!.kcv,
          computeKcv(deriveSubkeys(KEY3, INSTALL_B).kcvKey, INSTALL_B),
        ),
      ).toBe(true);

      expect(state.variables.installMismatchState).toBe(false);
      const bootResult = state.variables.getBootResult();
      expect(bootResult.installMismatch).toBe(false);
      expect(bootResult.failedVersions).toEqual([]);
      expect(bootResult.activeKcvMismatch).toBe(false);
      expect(state.variables.processExposedVersions).toEqual([]);
      const status = state.variables.getVariableStatus();
      expect(status.installMismatch).toBe(false);
      expect(status.processExposedVersions).toEqual([]);
      expect(status.sealed).toEqual({ missing_version: {}, auth_failed: {} });

      const purgeAudits = state.audit.query({ action: "variables.purge_sealed", page: 1, size: 50 }).entries;
      expect(purgeAudits.some((e) => e.actor === admin.user.principal && e.detail === "count=3 history=0 adopted=true")).toBe(true);

      const healthAfter = await (await handleRequest(state, new Request("http://127.0.0.1/health"))).json();
      expect((healthAfter as { variables: string }).variables).toBe("ok");

      const created = state.variables.writeVariable({
        scope: "team",
        scopeId: "t1",
        name: "NEW_SECRET",
        value: "new-secret-value-456",
        kind: "secret",
        expectedVersion: 0,
        actor: "root-admin",
      });
      expect(created.kind).toBe("secret");
      expect(state.variables.decryptRowForRead(state.variables.getRowById(created.id)!)).toBe("new-secret-value-456");
    } finally {
      closeState(state);
    }

    // Next boot: install id and KCVs match the new ring; the new secret still decrypts.
    const gw3 = createGw("purge-install-3", { root, ringPath });
    const state3 = gw3.state;
    try {
      const bootResult = state3.variables.getBootResult();
      expect(bootResult.ringLoaded).toBe(true);
      expect(bootResult.installMismatch).toBe(false);
      expect(bootResult.failedVersions).toEqual([]);
      expect(bootResult.activeKcvMismatch).toBe(false);
      const boot = validateBootRequirements({
        variants: ["co-consult"],
        workspaceDir: join(root, "ws"),
        dataDir: dataDir,
        env: gw3.env,
        exists: () => true,
        stat: () => null, // POSIX mode/ownership is asserted by boot-validation; Windows has no 0600 bits
        variableChecks: {
          getStoredKcv: (v) => state3.variables.getStoredKcv(v),
          secretRowCount: state3.variables.secretRowCount(),
          installMismatch: state3.variables.installMismatchState,
        },
      });
      expect(boot.ok).toBe(true);
      const row = state3.variables.getRowByName("team", "t1", "NEW_SECRET")!;
      expect(state3.variables.decryptRowForRead(row)).toBe("new-secret-value-456");
    } finally {
      closeState(state3);
    }
  });

  test("purge-sealed with no ring loaded deletes all rows/history as missing_version; install id untouched", () => {
    const dir = makeRoot("purge-no-ring");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    writePlain(s1, "t1", "NO_RING_ROW", "no-ring-value");
    writePlain(s1, "t1", "NO_RING_ROW", "no-ring-value-2", 1);
    s1.close();

    const s2 = openStore(dir, { ring: null });
    expect(s2.getVariableStatus().sealed.missing_version).toEqual({ "1": 1 });
    const res = s2.purgeSealed({ actor: "root-admin" });
    expect(res.count).toBe(1);
    expect(res.installAdopted).toBe(false);
    expect(s2.listAllRows()).toEqual([]);
    const hist = s2.db.query("SELECT COUNT(*) AS n FROM variable_history").get() as { n: number };
    expect(Number(hist.n)).toBe(0);
    const meta = s2.db.query("SELECT install_id FROM variable_meta WHERE id = 1").get() as { install_id: string | null };
    expect(meta.install_id).toBe(INSTALL.toString("base64"));
    const audits = auditRows(dir, "variables.purge_sealed");
    expect(audits.some((a) => a.actor === "root-admin" && a.detail === "count=1 history=1 adopted=false")).toBe(true);
    s2.close();
  });

  test("purge-sealed deletes sealed history entries of a surviving healthy row", () => {
    const dir = makeRoot("purge-sealed-history");
    const s1 = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    writePlain(s1, "t1", "LIVE", "live-value");
    s1.close();

    const s2 = openStore(dir, { ring: ringText({ keys: [[2, KEY2]], active: 2 }) });
    writePlain(s2, "t1", "LIVE", "live-value-2", 1);
    const live = s2.getRowByName("team", "t1", "LIVE")!;
    // Insert a sealed history row (missing KEK version 1) attached to the healthy live row.
    s2.db
      .query(
        `INSERT INTO variable_history
          (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by)
         VALUES (?, 1, ?, ?, ?, ?, 1, 4, ?, 'alice')`,
      )
      .run(live.id, Buffer.alloc(20), Buffer.alloc(12), Buffer.alloc(48), Buffer.alloc(12), new Date().toISOString());
    const res = s2.purgeSealed({ actor: "root-admin" });
    expect(res.count).toBe(0);
    expect(res.historyDeleted).toBe(1);
    expect(s2.getRowByName("team", "t1", "LIVE")!.id).toBe(live.id);
    expect(s2.decryptRowForRead(s2.getRowByName("team", "t1", "LIVE")!)).toBe("live-value-2");
    const hist = s2.db.query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?").get(live.id) as { n: number };
    expect(Number(hist.n)).toBe(0);
    s2.close();
  });
});
