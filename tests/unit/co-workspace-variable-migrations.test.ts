/**
 * Stage 6B optional one-shot migrations tests (design 2026-12-19 co-workspace environment
 * variables §8 Optional migrations, §10 stage 6): managed reserved secret rows, turn-config
 * provider key migration into the platform secret, attach per-session keys into team secrets,
 * resumability/idempotency, skip rules (ring absent/process), PUT /admin/turn-config managed
 * path, attach resolution/pool/purge behavior, and raw leak scans.
 */

import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig, maskApiKey, persistTurnOverrides, readTurnOverrides, turnOverridesPath } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { handleRequest } from "../../services/co-workspace/src/server";
import { runOptionalVariableMigrations } from "../../services/co-workspace/src/variable-migrations";
import {
  MANAGED_ATTACH_KEY_NAME,
  MANAGED_PROVIDER_KEY_NAME,
  isManagedSecretName,
} from "../../services/co-workspace/src/variable-store";
import { allocateAttachProviderKey, resolveAttachProviderKey } from "../../services/co-workspace/src/attach";
import { deleteTenantData, provisionTenant } from "../../services/co-workspace/src/lifecycle";
import { runChat } from "../../services/co-workspace/src/chat";
import { HttpError } from "../../services/co-workspace/src/http";

const KEY1 = Buffer.alloc(32, 0x61);
const KEY2 = Buffer.alloc(32, 0x62);
const INSTALL = Buffer.alloc(16, 0x71);
const INSTALL_B = Buffer.alloc(16, 0x72);

function ringText(opts: { install?: Buffer; keys?: Array<[number, Buffer]>; active?: number } = {}): string {
  const install = opts.install ?? INSTALL;
  const keys = opts.keys ?? [[1, KEY1]];
  const active = opts.active ?? keys[keys.length - 1]![0];
  return [`install=${install.toString("base64")}`, ...keys.map(([v, k]) => `${v}:${k.toString("base64")}`), `active=${active}`].join("\n") + "\n";
}

const ROOTS: string[] = [];
function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-mig-${label}-`));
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

function auditRows(state: GatewayState, action?: string): Array<{ actor: string; action: string; target: string | null; detail: string }> {
  return state.audit
    .query({ ...(action ? { action } : {}), page: 1, size: 200 })
    .entries.map((e) => ({ actor: e.actor, action: e.action, target: e.target, detail: e.detail ?? "" }));
}

interface GwOpts {
  root?: string;
  dataDir?: string;
  ringText?: string | null;
  isolation?: "docker" | "process";
  variables?: "off" | "store" | "inject";
  env?: Record<string, string>;
  beforeCreate?: (dataDir: string, root: string) => void;
}

function createGw(label: string, opts: GwOpts = {}): {
  state: GatewayState;
  root: string;
  dataDir: string;
  ringPath: string;
} {
  const root = opts.root ?? makeRoot(label);
  const dataDir = opts.dataDir ?? join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const ringPath = join(root, "ring.key");
  if (opts.ringText === null) {
    /* ring absent */
  } else if (opts.ringText !== undefined) {
    writeFileSync(ringPath, opts.ringText);
    chmodSync(ringPath, 0o600);
  } else if (!existsSync(ringPath)) {
    writeFileSync(ringPath, ringText());
    chmodSync(ringPath, 0o600);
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
    ...(opts.env ?? {}),
  };
  opts.beforeCreate?.(dataDir, root);
  const state = createState(loadConfig(env));
  return { state, root, dataDir, ringPath };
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
  body?: unknown;
}

function send(state: GatewayState, path: string, opts: SendOpts = {}): Promise<Response> {
  const headers: Record<string, string> = { "x-requested-with": "co-workspace" };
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

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

/** Raw byte scan of every SQLite db/WAL/SHM (and optionally all files) for a sentinel. */
function rawSentinelFiles(dir: string, sentinel: string, onlyDb = true): string[] {
  const needle = Buffer.from(sentinel, "utf8");
  const hits: string[] = [];
  for (const file of walkFiles(dir)) {
    if (onlyDb && !/\.(db|db-wal|db-shm)$/.test(file)) continue;
    try {
      if (readFileSync(file).includes(needle)) hits.push(file);
    } catch {
      /* raced/unreadable */
    }
  }
  return hits;
}

function makeAttachRec(state: GatewayState, opts: { key?: string; hubName?: string } = {}) {
  const hub = join(state.cfg.workspaceDir, "Projects", opts.hubName ?? `co-${crypto.randomUUID().slice(0, 6)}`);
  const rec = state.registry.create({
    variant: "co-consult",
    key: opts.key ?? `co-consult::${crypto.randomUUID()}`,
    ownerPrincipal: "spoke-attach",
    kind: "attached",
    attachHub: hub,
    projectDir: hub,
    attachProviderKey: undefined,
  });
  return { rec, hub };
}

// ── Provider key migration (turn-config.json -> platform managed secret) ─────────────────

describe("stage 6B provider key migration", () => {
  const PROVIDER_KEY = "sk-provider-sentinel-1234567890";

  test("moves turn-config apiKey into the platform managed secret, rewrites file 0600 preserving non-secret fields, applies cfg, audits once", () => {
    const gw = createGw("provider-migrate", {
      beforeCreate: (dataDir) => {
        persistTurnOverrides(dataDir, {
          runtime: "claude",
          provider: "anthropic",
          apiKey: PROVIDER_KEY,
          baseUrl: "https://proxy.example.test/v1",
          model: "claude-sentinel-model",
          extraArgs: ["--verbose"],
        });
      },
    });
    const state = gw.state;
    try {
      expect(state.cfg.llmApiKey).toBe(PROVIDER_KEY);
      const summary = runOptionalVariableMigrations(state);
      expect(summary).toEqual({
        skipped: false,
        skipReason: null,
        providerKeyMigrated: true,
        providerKeyFailed: false,
        attachKeysMigrated: 0,
        attachKeysFailed: 0,
      });

      const stored = state.variables.readManagedSecret({
        scope: "platform",
        scopeId: "",
        name: MANAGED_PROVIDER_KEY_NAME,
      });
      expect(stored.exists).toBe(true);
      expect(stored.ok).toBe(true);
      expect(stored.value).toBe(PROVIDER_KEY);
      expect(state.variables.hasManagedSecret({ scope: "platform", scopeId: "", name: MANAGED_PROVIDER_KEY_NAME })).toBe(true);
      const row = state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!;
      expect(row.kind).toBe("secret");
      expect(row.injectFor).toEqual([]);
      expect(row.version).toBe(1);

      const file = readTurnOverrides(gw.dataDir);
      expect("apiKey" in file).toBe(false);
      expect(file.runtime).toBe("claude");
      expect(file.provider).toBe("anthropic");
      expect(file.baseUrl).toBe("https://proxy.example.test/v1");
      expect(file.model).toBe("claude-sentinel-model");
      expect(file.extraArgs).toEqual(["--verbose"]);
      if (process.platform !== "win32") expect(statSync(turnOverridesPath(gw.dataDir)).mode & 0o777).toBe(0o600);
      expect(readFileSync(turnOverridesPath(gw.dataDir), "utf8")).not.toContain(PROVIDER_KEY);
      expect(state.cfg.llmApiKey).toBe(PROVIDER_KEY);

      const audits = auditRows(state, "variable.migrate.provider_key");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.actor).toBe("system");
      expect(audits[0]!.target).toBe("platform:");
      expect(audits[0]!.detail).toBe(`name=${MANAGED_PROVIDER_KEY_NAME}`);
      expect(audits[0]!.detail).not.toContain(PROVIDER_KEY);
      // Managed writes are audited by the migration/PUT event only, not variable.create/replace.
      expect(auditRows(state, "variable.create")).toHaveLength(0);
      expect(auditRows(state, "variable.replace")).toHaveLength(0);

      // Managed row is reserved: normal write/delete paths refuse it; no metadata/value leaks.
      let writeErr: unknown;
      try {
        state.variables.writeVariable({
          scope: "platform",
          scopeId: "",
          name: MANAGED_PROVIDER_KEY_NAME,
          value: "x-new-value-0000",
          expectedVersion: 0,
          actor: "alice",
        });
      } catch (err) {
        writeErr = err;
      }
      expect(writeErr).toBeInstanceOf(HttpError);
      expect((writeErr as HttpError).status).toBe(400);
      expect((writeErr as HttpError).code).toBe("reserved");
      let deleteErr: unknown;
      try {
        state.variables.deleteVariable({ scope: "platform", scopeId: "", name: MANAGED_PROVIDER_KEY_NAME });
      } catch (err) {
        deleteErr = err;
      }
      expect(deleteErr).toBeInstanceOf(HttpError);
      expect((deleteErr as HttpError).code).toBe("reserved");
      expect(isManagedSecretName(MANAGED_PROVIDER_KEY_NAME)).toBe(true);
      expect(isManagedSecretName("USER_VARIABLE")).toBe(false);

      const platformList = JSON.stringify(state.variables.listScope("platform", "", { revealPlain: true }));
      expect(platformList).not.toContain(PROVIDER_KEY);
      expect(platformList).toContain(MANAGED_PROVIDER_KEY_NAME);
      expect(platformList).toContain("sizeBucket");
      const effective = state.variables.listEffectiveForTenant("any-team", { revealPlain: true });
      expect(JSON.stringify(effective)).not.toContain(PROVIDER_KEY);
      // inject_for=[] excludes it from every caller kind (never injected via store delivery).
      for (const kind of ["session", "admin", "bearer", "attach", "none"] as const) {
        const rows = state.variables.listEffectiveForTenant("any-team", { callerKind: kind });
        expect(rows.some((r) => r.name === MANAGED_PROVIDER_KEY_NAME)).toBe(false);
      }

      // Rerun is a no-op: no duplicate audit, no version bump.
      const again = runOptionalVariableMigrations(state);
      expect(again).toEqual({
        skipped: false,
        skipReason: null,
        providerKeyMigrated: false,
        providerKeyFailed: false,
        attachKeysMigrated: 0,
        attachKeysFailed: 0,
      });
      expect(auditRows(state, "variable.migrate.provider_key")).toHaveLength(1);
      expect(state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!.version).toBe(1);

      // DB/WAL/audit raw byte scan: no plaintext provider key anywhere in the data dir.
      expect(rawSentinelFiles(gw.dataDir, PROVIDER_KEY)).toEqual([]);
      expect(rawSentinelFiles(gw.dataDir, PROVIDER_KEY, false)).toEqual([]);
      expect(JSON.stringify(auditRows(state))).not.toContain(PROVIDER_KEY);
    } finally {
      closeState(state);
    }
  });

  test("resumes after interruption between store write and file rewrite (matching row reused, file cleared, one audit)", () => {
    const gw = createGw("provider-resume", {
      beforeCreate: (dataDir) => {
        persistTurnOverrides(dataDir, { runtime: "codex", provider: "openai", apiKey: PROVIDER_KEY, model: "gpt-x" });
      },
    });
    const state = gw.state;
    try {
      // Simulate a crash right after the managed secret write, before the file rewrite.
      state.variables.writeManagedSecret({
        scope: "platform",
        scopeId: "",
        name: MANAGED_PROVIDER_KEY_NAME,
        value: PROVIDER_KEY,
        actor: "system",
      });
      expect(readTurnOverrides(gw.dataDir).apiKey).toBe(PROVIDER_KEY);
      expect(state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!.version).toBe(1);

      const summary = runOptionalVariableMigrations(state);
      expect(summary.providerKeyMigrated).toBe(true);
      expect(summary.providerKeyFailed).toBe(false);
      expect(readTurnOverrides(gw.dataDir).apiKey).toBeUndefined();
      expect(readTurnOverrides(gw.dataDir).runtime).toBe("codex");
      expect(state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!.version).toBe(1);
      expect(auditRows(state, "variable.migrate.provider_key")).toHaveLength(1);
      expect(state.variables.readManagedSecret({ scope: "platform", scopeId: "", name: MANAGED_PROVIDER_KEY_NAME }).value).toBe(PROVIDER_KEY);
    } finally {
      closeState(state);
    }
  });

  test("boot with the managed secret applies it to cfg even without the file key", () => {
    const root = makeRoot("provider-boot");
    const dataDir = join(root, "data");
    const gw1 = createGw("provider-boot-1", { root, dataDir });
    try {
      gw1.state.variables.writeManagedSecret({
        scope: "platform",
        scopeId: "",
        name: MANAGED_PROVIDER_KEY_NAME,
        value: PROVIDER_KEY,
        actor: "system",
      });
    } finally {
      closeState(gw1.state);
    }
    const gw2 = createGw("provider-boot-2", { root, dataDir, env: { CO_WORKSPACE_LLM_API_KEY: "sk-env-old-key-000" } });
    try {
      expect(gw2.state.variables.installMismatchState).toBe(false);
      expect(gw2.state.cfg.llmApiKey).toBe(PROVIDER_KEY);
      expect(existsSync(turnOverridesPath(dataDir))).toBe(false);
    } finally {
      closeState(gw2.state);
    }
  });

  test("skips entirely while the ring is absent: file unchanged, no store row, no audit", () => {
    const gw = createGw("provider-noring", {
      ringText: null,
      beforeCreate: (dataDir) => {
        persistTurnOverrides(dataDir, { runtime: "hermes", provider: "openai", apiKey: PROVIDER_KEY });
      },
    });
    const state = gw.state;
    try {
      const before = readFileSync(turnOverridesPath(gw.dataDir), "utf8");
      const summary = runOptionalVariableMigrations(state);
      expect(summary).toEqual({
        skipped: true,
        skipReason: "no_ring",
        providerKeyMigrated: false,
        providerKeyFailed: false,
        attachKeysMigrated: 0,
        attachKeysFailed: 0,
      });
      expect(readFileSync(turnOverridesPath(gw.dataDir), "utf8")).toBe(before);
      expect(readTurnOverrides(gw.dataDir).apiKey).toBe(PROVIDER_KEY);
      expect(state.variables.listAllRows()).toHaveLength(0);
      expect(auditRows(state, "variable.migrate.provider_key")).toHaveLength(0);
      expect(state.cfg.llmApiKey).toBe(PROVIDER_KEY);
    } finally {
      closeState(state);
    }
  });

  test("skips in process isolation even with a ring: file unchanged, no secret row", () => {
    const gw = createGw("provider-process", {
      isolation: "process",
      beforeCreate: (dataDir) => {
        persistTurnOverrides(dataDir, { apiKey: PROVIDER_KEY });
      },
    });
    const state = gw.state;
    try {
      const before = readFileSync(turnOverridesPath(gw.dataDir), "utf8");
      const summary = runOptionalVariableMigrations(state);
      expect(summary.skipped).toBe(true);
      expect(summary.skipReason).toBe("isolation_not_docker");
      expect(readFileSync(turnOverridesPath(gw.dataDir), "utf8")).toBe(before);
      expect(state.variables.listAllRows()).toHaveLength(0);
      expect(auditRows(state, "variable.migrate.provider_key")).toHaveLength(0);
    } finally {
      closeState(state);
    }
  });
});

// ── PUT /admin/turn-config managed path ──────────────────────────────────────────────────

describe("stage 6B PUT /admin/turn-config", () => {
  const PUT_KEY = "sk-put-sentinel-abcdef123456";
  const PUT_KEY_NO_RING = "sk-put-file-sentinel-abcdef";

  test("with an active ring writes the managed platform secret, omits apiKey from the file, and GET masks cfg", async () => {
    const gw = createGw("put-managed", {
      beforeCreate: (dataDir) => {
        persistTurnOverrides(dataDir, { runtime: "claude", provider: "anthropic" });
      },
    });
    const state = gw.state;
    try {
      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const res = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: {
          apiKey: PUT_KEY,
          model: "claude-new-model",
          baseUrl: "https://proxy2.example.test/v1",
        },
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(PUT_KEY);
      const body = JSON.parse(text) as { apiKeyMasked: string; model: string; runtime: string; applied: string[] };
      expect(body.apiKeyMasked).toBe(maskApiKey(PUT_KEY));
      expect(body.model).toBe("claude-new-model");
      expect(body.runtime).toBe("claude");
      expect(body.applied).toContain("apiKey");

      const file = readTurnOverrides(gw.dataDir);
      expect("apiKey" in file).toBe(false);
      expect(file.runtime).toBe("claude");
      expect(file.provider).toBe("anthropic");
      expect(file.model).toBe("claude-new-model");
      expect(file.baseUrl).toBe("https://proxy2.example.test/v1");
      if (process.platform !== "win32") expect(statSync(turnOverridesPath(gw.dataDir)).mode & 0o777).toBe(0o600);
      expect(readFileSync(turnOverridesPath(gw.dataDir), "utf8")).not.toContain(PUT_KEY);

      const stored = state.variables.readManagedSecret({ scope: "platform", scopeId: "", name: MANAGED_PROVIDER_KEY_NAME });
      expect(stored.ok).toBe(true);
      expect(stored.value).toBe(PUT_KEY);
      expect(stored.version).toBe(1);
      expect(state.cfg.llmApiKey).toBe(PUT_KEY);

      const getRes = await send(state, "/admin/turn-config", { token: admin.token });
      expect(getRes.status).toBe(200);
      const getText = await getRes.text();
      expect(getText).not.toContain(PUT_KEY);
      expect((JSON.parse(getText) as { apiKeyMasked: string }).apiKeyMasked).toBe(maskApiKey(PUT_KEY));

      // Second PUT replaces the managed row: same id, version increments.
      const rowBefore = state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!;
      const PUT_KEY_2 = "sk-put-sentinel-second-9999";
      const res2 = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: { apiKey: PUT_KEY_2 },
      });
      expect(res2.status).toBe(200);
      const rowAfter = state.variables.getRowByName("platform", "", MANAGED_PROVIDER_KEY_NAME)!;
      expect(rowAfter.id).toBe(rowBefore.id);
      expect(rowAfter.version).toBe(2);
      expect(state.variables.readManagedSecret({ scope: "platform", scopeId: "", name: MANAGED_PROVIDER_KEY_NAME }).value).toBe(PUT_KEY_2);
      expect(readFileSync(turnOverridesPath(gw.dataDir), "utf8")).not.toContain(PUT_KEY_2);
      expect(rawSentinelFiles(gw.dataDir, PUT_KEY)).toEqual([]);
      expect(rawSentinelFiles(gw.dataDir, PUT_KEY_2)).toEqual([]);
    } finally {
      closeState(state);
    }
  });

  test("without a ring keeps the legacy behavior: apiKey persisted in turn-config.json", async () => {
    const gw = createGw("put-noring", { ringText: null });
    const state = gw.state;
    try {
      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const res = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: { apiKey: PUT_KEY_NO_RING, runtime: "hermes" },
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(PUT_KEY_NO_RING);
      const file = readTurnOverrides(gw.dataDir);
      expect(file.apiKey).toBe(PUT_KEY_NO_RING);
      expect(file.runtime).toBe("hermes");
      expect(state.cfg.llmApiKey).toBe(PUT_KEY_NO_RING);
      expect(state.variables.listAllRows()).toHaveLength(0);
    } finally {
      closeState(state);
    }
  });

  test("install mismatch returns a typed 503 and never persists the plaintext key", async () => {
    const root = makeRoot("put-mismatch");
    const dataDir = join(root, "data");
    const ringPath = join(root, "ring.key");
    writeFileSync(ringPath, ringText({ install: INSTALL, keys: [[1, KEY1]], active: 1 }));
    chmodSync(ringPath, 0o600);
    const gw1 = createGw("put-mismatch-1", { root, dataDir });
    // gw1 used default ring text; make sure install id differs from gw2 by rewriting ring2 below.
    closeState(gw1.state);
    void ringPath;
    writeFileSync(join(root, "ring.key"), ringText({ install: INSTALL_B, keys: [[1, KEY2]], active: 1 }));
    chmodSync(join(root, "ring.key"), 0o600);
    persistTurnOverrides(dataDir, { runtime: "claude", provider: "anthropic" });
    const gw2 = createGw("put-mismatch-2", { root, dataDir });
    const state = gw2.state;
    try {
      expect(state.variables.installMismatchState).toBe(true);
      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const res = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: { apiKey: PUT_KEY },
      });
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(text).not.toContain(PUT_KEY);
      expect((JSON.parse(text) as { code?: string }).code).toBe("variables_sealed");
      const file = readTurnOverrides(dataDir);
      expect(file.apiKey).toBeUndefined();
      expect(file.runtime).toBe("claude");
      expect(readFileSync(turnOverridesPath(dataDir), "utf8")).not.toContain(PUT_KEY);
      expect(state.variables.listAllRows()).toHaveLength(0);
      expect(state.cfg.llmApiKey).toBeUndefined();
    } finally {
      closeState(state);
    }
  });
});

// ── Attach key migration (TenantRecord.attachProviderKey -> team managed secret) ─────────

describe("stage 6B attach key migration", () => {
  const ATTACH_KEY = "sk-attach-sentinel-1234567890";

  test("round-trips into the team managed secret, clears the old record field, audits once; rerun idempotent; no API leaks", async () => {
    const gw = createGw("attach-migrate");
    const state = gw.state;
    try {
      const { rec, hub } = makeAttachRec(state);
      mkdirSync(join(dirname(rec.hermesHome), "project"), { recursive: true });
      mkdirSync(rec.hermesHome, { recursive: true });
      mkdirSync(join(hub, "tickets"), { recursive: true });
      state.registry.upsert({ ...rec, attachProviderKey: ATTACH_KEY });

      const summary = runOptionalVariableMigrations(state);
      expect(summary).toEqual({
        skipped: false,
        skipReason: null,
        providerKeyMigrated: false,
        providerKeyFailed: false,
        attachKeysMigrated: 1,
        attachKeysFailed: 0,
      });

      const stored = state.variables.readManagedSecret({
        scope: "team",
        scopeId: rec.tenantId,
        name: MANAGED_ATTACH_KEY_NAME,
      });
      expect(stored.ok).toBe(true);
      expect(stored.value).toBe(ATTACH_KEY);
      const row = state.variables.getRowByName("team", rec.tenantId, MANAGED_ATTACH_KEY_NAME)!;
      expect(row.kind).toBe("secret");
      expect(row.injectFor).toEqual([]);
      expect(row.version).toBe(1);

      const reloaded = state.registry.get(rec.tenantId)!;
      expect("attachProviderKey" in reloaded).toBe(false);
      expect(reloaded.attachProviderKey).toBeUndefined();
      expect(resolveAttachProviderKey(state, reloaded)).toBe(ATTACH_KEY);

      const audits = auditRows(state, "variable.migrate.attach_key");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.target).toBe(`team:${rec.tenantId}`);
      expect(audits[0]!.detail).toBe(`name=${MANAGED_ATTACH_KEY_NAME}`);
      expect(JSON.stringify(audits)).not.toContain(ATTACH_KEY);

      // Rerun is a no-op: no duplicate audit, no version bump.
      const again = runOptionalVariableMigrations(state);
      expect(again.attachKeysMigrated).toBe(0);
      expect(again.attachKeysFailed).toBe(0);
      expect(auditRows(state, "variable.migrate.attach_key")).toHaveLength(1);
      expect(state.variables.getRowByName("team", rec.tenantId, MANAGED_ATTACH_KEY_NAME)!.version).toBe(1);

      // Team GET shows metadata + size bucket only, never the value; admin listing likewise.
      const owner = addUser(state, "alice-owner");
      state.registry.upsert({ ...state.registry.get(rec.tenantId)!, ownerPrincipal: owner.user.principal });
      const teamRes = await send(state, `/tenants/${rec.tenantId}/variables`, { token: owner.token });
      expect(teamRes.status).toBe(200);
      const teamText = await teamRes.text();
      expect(teamText).not.toContain(ATTACH_KEY);
      const teamBody = JSON.parse(teamText) as {
        variables: Array<{ name: string; kind: string; value?: string; sizeBucket?: string }>;
      };
      const teamManaged = teamBody.variables.find((v) => v.name === MANAGED_ATTACH_KEY_NAME)!;
      expect(teamManaged.kind).toBe("secret");
      expect(teamManaged.value).toBeUndefined();
      expect(teamManaged.sizeBucket).toBeDefined();

      const admin = addUser(state, "root-admin", "admin", "admin-password-1");
      const adminRes = await send(state, `/admin/variables?tenant=${rec.tenantId}`, { token: admin.token });
      expect(adminRes.status).toBe(200);
      const adminText = await adminRes.text();
      expect(adminText).not.toContain(ATTACH_KEY);
      expect(adminText).toContain(MANAGED_ATTACH_KEY_NAME);

      // Raw byte scan of registry.db/WAL/audit DB: old plaintext attach key is gone.
      expect(rawSentinelFiles(gw.dataDir, ATTACH_KEY)).toEqual([]);
      expect(rawSentinelFiles(gw.dataDir, ATTACH_KEY, false)).toEqual([]);
    } finally {
      closeState(state);
    }
  });

  test("resumes after interruption between store write and record clearance", () => {
    const gw = createGw("attach-resume");
    const state = gw.state;
    try {
      const { rec } = makeAttachRec(state);
      state.registry.upsert({ ...rec, attachProviderKey: ATTACH_KEY });
      // Simulate a crash after the managed secret write, before the record field is cleared.
      state.variables.writeManagedSecret({
        scope: "team",
        scopeId: rec.tenantId,
        name: MANAGED_ATTACH_KEY_NAME,
        value: ATTACH_KEY,
        actor: "system",
      });
      expect(state.registry.get(rec.tenantId)!.attachProviderKey).toBe(ATTACH_KEY);
      expect(state.variables.getRowByName("team", rec.tenantId, MANAGED_ATTACH_KEY_NAME)!.version).toBe(1);

      const summary = runOptionalVariableMigrations(state);
      expect(summary.attachKeysMigrated).toBe(1);
      expect(summary.attachKeysFailed).toBe(0);
      expect(state.registry.get(rec.tenantId)!.attachProviderKey).toBeUndefined();
      expect(state.variables.getRowByName("team", rec.tenantId, MANAGED_ATTACH_KEY_NAME)!.version).toBe(1);
      expect(auditRows(state, "variable.migrate.attach_key")).toHaveLength(1);
      expect(resolveAttachProviderKey(state, state.registry.get(rec.tenantId)!)).toBe(ATTACH_KEY);
      expect(rawSentinelFiles(gw.dataDir, ATTACH_KEY)).toEqual([]);
    } finally {
      closeState(state);
    }
  });

  test("skips while the ring is absent (record field kept) and in process isolation", () => {
    for (const opts of [{ ringText: null }, { isolation: "process" as const }]) {
      const gw = createGw("attach-skip", opts);
      const state = gw.state;
      try {
        const { rec } = makeAttachRec(state);
        state.registry.upsert({ ...rec, attachProviderKey: ATTACH_KEY });
        const summary = runOptionalVariableMigrations(state);
        expect(summary.skipped).toBe(true);
        expect(summary.attachKeysMigrated).toBe(0);
        expect(state.registry.get(rec.tenantId)!.attachProviderKey).toBe(ATTACH_KEY);
        expect(state.variables.listAllRows()).toHaveLength(0);
        expect(auditRows(state, "variable.migrate.attach_key")).toHaveLength(0);
      } finally {
        closeState(state);
      }
    }
  });

  test("pool allocation does not reuse a key held in the migrated team secret", () => {
    const gw = createGw("attach-pool", {
      env: { CO_WORKSPACE_ATTACH_LLM_API_KEYS: "sk-pool-111111,sk-pool-222222" },
    });
    const state = gw.state;
    try {
      const a = makeAttachRec(state);
      state.registry.upsert({ ...a.rec, attachProviderKey: "sk-pool-111111" });
      const summary = runOptionalVariableMigrations(state);
      expect(summary.attachKeysMigrated).toBe(1);
      const recA = state.registry.get(a.rec.tenantId)!;
      expect(recA.attachProviderKey).toBeUndefined();
      expect(resolveAttachProviderKey(state, recA)).toBe("sk-pool-111111");

      // The migrated key is still held: the next attach gets the other pool key.
      expect(allocateAttachProviderKey(state)).toBe("sk-pool-222222");

      // Holding the second key in a legacy record field exhausts the pool.
      const b = makeAttachRec(state);
      state.registry.upsert({ ...b.rec, attachProviderKey: "sk-pool-222222" });
      let err: unknown;
      try {
        allocateAttachProviderKey(state);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(409);
      expect((err as HttpError).code).toBe("attach_provider_key_pool_exhausted");
    } finally {
      closeState(state);
    }
  });

  test("detach purges the managed team row, audits the masked release from the resolved key, and keeps the hub tree", async () => {
    const gw = createGw("attach-delete");
    const state = gw.state;
    try {
      const { rec, hub } = makeAttachRec(state);
      mkdirSync(join(dirname(rec.hermesHome), "project"), { recursive: true });
      mkdirSync(rec.hermesHome, { recursive: true });
      mkdirSync(join(hub, "tickets"), { recursive: true });
      state.registry.upsert({ ...rec, attachProviderKey: ATTACH_KEY });

      runOptionalVariableMigrations(state);
      const afterMigration = state.registry.get(rec.tenantId)!;
      expect(afterMigration.attachProviderKey).toBeUndefined();
      expect(state.variables.listRows("team", rec.tenantId)).toHaveLength(1);

      await deleteTenantData(state, afterMigration, "spoke-attach");
      expect(state.registry.get(rec.tenantId)).toBeUndefined();
      expect(state.variables.listRows("team", rec.tenantId)).toHaveLength(0);
      expect(state.variables.hasManagedSecret({ scope: "team", scopeId: rec.tenantId, name: MANAGED_ATTACH_KEY_NAME })).toBe(false);
      const purge = auditRows(state, "variable.purge").filter((a) => a.target === `team:${rec.tenantId}`);
      expect(purge).toHaveLength(1);
      expect(purge[0]!.detail).toBe("count=1");
      const released = auditRows(state, "attach.providerKey.released").find((a) => a.target === rec.tenantId)!;
      expect(released.detail).toContain(maskApiKey(ATTACH_KEY));
      expect(released.detail).not.toContain(ATTACH_KEY);
      expect(existsSync(hub)).toBe(true);
      expect(rawSentinelFiles(gw.dataDir, ATTACH_KEY)).toEqual([]);
    } finally {
      closeState(state);
    }
  });
});

// ── Review H: sealed managed attach rows fail closed (never deployment fallback) ─────────

describe("stage 6 review H: sealed attach managed keys", () => {
  const DEPLOY_KEY = "sk-deploy-sentinel-999999";
  const ATTACH_KEY = "sk-attach-sealed-sentinel-1234";
  const OTHER_KEY = "sk-attach-recovered-sentinel-5678";

  function seedManagedAttach(state: GatewayState, rec: ReturnType<typeof makeAttachRec>["rec"], key: string, tamper = false) {
    state.variables.writeManagedSecret({
      scope: "team",
      scopeId: rec.tenantId,
      name: MANAGED_ATTACH_KEY_NAME,
      value: key,
      actor: "system",
    });
    if (tamper) {
      const row = state.variables.getRowByName("team", rec.tenantId, MANAGED_ATTACH_KEY_NAME)!;
      const bad = Buffer.from(row.ciphertext);
      bad[0] ^= 0xff;
      state.variables.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(bad, row.id);
    }
  }

  async function expectRejectHttp(p: Promise<unknown>, status: number, code: string): Promise<HttpError> {
    try {
      await p;
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      const he = err as HttpError;
      expect(he.status).toBe(status);
      expect((he as HttpError & { code?: string }).code).toBe(code);
      return he;
    }
    throw new Error("expected HttpError rejection");
  }

  test("healthy managed row resolves, legacy field wins, and absent row is none (deployment fallback allowed)", () => {
    const gw = createGw("attach-resolve");
    const state = gw.state;
    try {
      const healthy = makeAttachRec(state);
      seedManagedAttach(state, healthy.rec, ATTACH_KEY);
      expect(resolveAttachProviderKey(state, healthy.rec)).toBe(ATTACH_KEY);

      const legacy = makeAttachRec(state);
      state.registry.upsert({ ...legacy.rec, attachProviderKey: DEPLOY_KEY });
      expect(resolveAttachProviderKey(state, state.registry.get(legacy.rec.tenantId)!)).toBe(DEPLOY_KEY);

      const none = makeAttachRec(state);
      expect(resolveAttachProviderKey(state, none.rec)).toBeUndefined();
    } finally {
      closeState(state);
    }
  });

  test("tampered managed row is sealed: resolve, chat, provision and pool allocation fail 503; deployment key never used", async () => {
    const gw = createGw("attach-sealed-tamper", {
      env: {
        CO_WORKSPACE_LLM_API_KEY: DEPLOY_KEY,
        CO_WORKSPACE_ATTACH_LLM_API_KEYS: "sk-pool-aaa,sk-pool-bbb",
      },
    });
    const state = gw.state;
    try {
      const { rec } = makeAttachRec(state);
      seedManagedAttach(state, rec, ATTACH_KEY, true);
      expect(resolveAttachProviderKey(state, rec)).toEqual({ sealed: true, reason: "auth_failed" });

      const chatErr = await expectRejectHttp(
        runChat(state, rec, "hi", undefined, undefined, "spoke-attach", undefined, "session"),
        503,
        "variables_sealed",
      );
      expect(chatErr.message).toBe("variables_sealed");
      expect(existsSync(join(rec.hermesHome, "config.yaml"))).toBe(false);

      const provisioning = makeAttachRec(state);
      seedManagedAttach(state, provisioning.rec, ATTACH_KEY, true);
      await expectRejectHttp(provisionTenant(state, provisioning.rec), 503, "variables_sealed");
      expect(existsSync(join(provisioning.rec.hermesHome, "config.yaml"))).toBe(false);
      expect(state.registry.get(provisioning.rec.tenantId)?.status).toBe("failed");

      expect(() => allocateAttachProviderKey(state)).toThrow(HttpError);
      try {
        allocateAttachProviderKey(state);
      } catch (err) {
        expect((err as HttpError).status).toBe(503);
        expect((err as HttpError & { code?: string }).code).toBe("variables_sealed");
      }
    } finally {
      closeState(state);
    }
  });

  test("missing KEK version seals the managed row (chat/provision 503); replacing it under the new active key recovers", async () => {
    const root = makeRoot("attach-sealed-missing");
    const dataDir = join(root, "data");
    let tenantId = "";
    const gw1 = createGw("attach-missing-1", {
      root,
      dataDir,
      env: { CO_WORKSPACE_LLM_API_KEY: DEPLOY_KEY },
    });
    try {
      const { rec } = makeAttachRec(gw1.state);
      tenantId = rec.tenantId;
      seedManagedAttach(gw1.state, rec, ATTACH_KEY);
    } finally {
      closeState(gw1.state);
    }
    // Reopen with a ring that keeps the same install id but drops KEK version 1.
    writeFileSync(join(root, "ring.key"), ringText({ keys: [[2, KEY2]], active: 2 }));
    chmodSync(join(root, "ring.key"), 0o600);
    const gw2 = createGw("attach-missing-2", {
      root,
      dataDir,
      env: { CO_WORKSPACE_LLM_API_KEY: DEPLOY_KEY },
    });
    const state = gw2.state;
    try {
      const rec = state.registry.get(tenantId)!;
      expect(resolveAttachProviderKey(state, rec)).toEqual({ sealed: true, reason: "missing_version" });
      await expectRejectHttp(
        runChat(state, rec, "hi", undefined, undefined, "spoke-attach", undefined, "session"),
        503,
        "variables_sealed",
      );
      await expectRejectHttp(provisionTenant(state, rec), 503, "variables_sealed");
      expect(existsSync(join(rec.hermesHome, "config.yaml"))).toBe(false);

      // Explicit replacement under the new active key recovers the managed row.
      state.variables.writeManagedSecret({
        scope: "team",
        scopeId: tenantId,
        name: MANAGED_ATTACH_KEY_NAME,
        value: OTHER_KEY,
        actor: "root-admin",
      });
      expect(resolveAttachProviderKey(state, state.registry.get(tenantId)!)).toBe(OTHER_KEY);
      expect(state.variables.getRowByName("team", tenantId, MANAGED_ATTACH_KEY_NAME)!.version).toBe(2);
    } finally {
      closeState(state);
    }
  });

  test("install mismatch seals the managed row: resolve sealed, chat 503, detach still deletes row with unresolved audit", async () => {
    const root = makeRoot("attach-sealed-mismatch");
    const dataDir = join(root, "data");
    let tenantId = "";
    const gw1 = createGw("attach-mismatch-1", {
      root,
      dataDir,
      env: { CO_WORKSPACE_LLM_API_KEY: DEPLOY_KEY },
    });
    try {
      const { rec } = makeAttachRec(gw1.state);
      tenantId = rec.tenantId;
      seedManagedAttach(gw1.state, rec, ATTACH_KEY);
    } finally {
      closeState(gw1.state);
    }
    writeFileSync(
      join(root, "ring.key"),
      ringText({ install: INSTALL_B, keys: [[1, KEY2]], active: 1 }),
    );
    chmodSync(join(root, "ring.key"), 0o600);
    const gw2 = createGw("attach-mismatch-2", {
      root,
      dataDir,
      env: { CO_WORKSPACE_LLM_API_KEY: DEPLOY_KEY },
    });
    const state = gw2.state;
    try {
      expect(state.variables.installMismatchState).toBe(true);
      const rec = state.registry.get(tenantId)!;
      expect(resolveAttachProviderKey(state, rec)).toEqual({ sealed: true, reason: "missing_version" });
      await expectRejectHttp(
        runChat(state, rec, "hi", undefined, undefined, "spoke-attach", undefined, "session"),
        503,
        "variables_sealed",
      );

      mkdirSync(join(dirname(rec.hermesHome), "project"), { recursive: true });
      mkdirSync(rec.hermesHome, { recursive: true });
      await deleteTenantData(state, rec, "spoke-attach");
      expect(state.registry.get(tenantId)).toBeUndefined();
      expect(state.variables.listRows("team", tenantId)).toHaveLength(0);
      const audits = auditRows(state);
      const unresolved = audits.find((a) => a.action === "attach.providerKey.unresolved" && a.target === tenantId);
      expect(unresolved).toBeTruthy();
      expect(unresolved!.detail).toContain("unresolved (sealed)");
      expect(audits.some((a) => a.action === "attach.providerKey.released" && a.target === tenantId)).toBe(false);
      expect(JSON.stringify(audits)).not.toContain(ATTACH_KEY);
    } finally {
      closeState(state);
    }
  });
});

// ── Review M1: POST /sessions attach under a usable ring stores the managed secret ───────

describe("stage 6 review M1: attach creation managed key", () => {
  const POOL_KEY_1 = "sk-pool-create-111111";
  const POOL_KEY_2 = "sk-pool-create-222222";

  function makeAttachHub(state: GatewayState, name: string): string {
    const hub = join(state.cfg.workspaceDir, "Projects", name);
    mkdirSync(join(hub, "tickets"), { recursive: true });
    return hub;
  }

  test("with a usable ring POST /sessions attach writes the team-managed secret, leaves no plaintext in registry, audits once, and holds the pool key", async () => {
    const gw = createGw("m1-attach-ring", {
      env: {
        CO_WORKSPACE_ALLOW_ANON_PROVISIONING: "true",
        CO_WORKSPACE_TENANT_MAX_TURNS: "100",
        CO_WORKSPACE_TENANT_MAX_TOKENS: "1000000",
        CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "1000000",
        CO_WORKSPACE_ATTACH_LLM_API_KEYS: `${POOL_KEY_1},${POOL_KEY_2}`,
        CO_WORKSPACE_LLM_API_KEY: "sk-deploy-m1",
      },
    });
    const state = gw.state;
    try {
      makeAttachHub(state, "co-m1-hub");
      const owner = addUser(state, "owner-m1");
      const res = await send(state, "/sessions", {
        method: "POST",
        token: owner.token,
        body: { variant: "co-consult", attach_dir: "Projects/co-m1-hub" },
      });
      expect(res.status).toBe(202);
      const body = (await res.json()) as { tenantId: string };
      await state.provisioning.get(body.tenantId);
      const rec = state.registry.get(body.tenantId)!;
      expect(rec.kind).toBe("attached");
      expect(rec.attachProviderKey).toBeUndefined();
      expect("attachProviderKey" in rec).toBe(false);

      const stored = state.variables.readManagedSecret({
        scope: "team",
        scopeId: rec.tenantId,
        name: MANAGED_ATTACH_KEY_NAME,
      });
      expect(stored.ok).toBe(true);
      expect(stored.value).toBe(POOL_KEY_1);
      const audits = auditRows(state, "variable.migrate.attach_key");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.target).toBe(`team:${rec.tenantId}`);
      expect(audits[0]!.detail).toBe(`name=${MANAGED_ATTACH_KEY_NAME}`);
      expect(JSON.stringify(audits)).not.toContain(POOL_KEY_1);
      expect(rawSentinelFiles(gw.dataDir, POOL_KEY_1)).toEqual([]);
      expect(JSON.stringify(auditRows(state))).not.toContain(POOL_KEY_1);

      // The allocated key is held through the managed row: the next allocation gets key 2.
      expect(allocateAttachProviderKey(state)).toBe(POOL_KEY_2);
    } finally {
      closeState(state);
    }
  });

  test("with an active ring but a failed write/verify POST fails closed, removes the new row, and stores no plaintext", async () => {
    const gw = createGw("m1-attach-fail", {
      env: {
        CO_WORKSPACE_ALLOW_ANON_PROVISIONING: "true",
        CO_WORKSPACE_TENANT_MAX_TURNS: "100",
        CO_WORKSPACE_TENANT_MAX_TOKENS: "1000000",
        CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "1000000",
        CO_WORKSPACE_ATTACH_LLM_API_KEYS: POOL_KEY_1,
      },
    });
    const state = gw.state;
    try {
      makeAttachHub(state, "co-m1-fail");
      const owner = addUser(state, "owner-m1-fail");
      const originalRead = state.variables.readManagedSecret.bind(state.variables);
      state.variables.readManagedSecret = (input) => {
        const res = originalRead(input);
        if (input.name === MANAGED_ATTACH_KEY_NAME) return { ...res, value: "sk-wrong-readback-value" };
        return res;
      };
      const res = await send(state, "/sessions", {
        method: "POST",
        token: owner.token,
        body: { variant: "co-consult", attach_dir: "Projects/co-m1-fail" },
      });
      expect(res.status).toBe(503);
      expect(((await res.json()) as { code?: string }).code).toBe("variables_sealed");
      expect(state.registry.list()).toHaveLength(0);
      expect(
        state.variables.hasManagedSecret({
          scope: "team",
          scopeId: state.registry.list()[0]?.tenantId ?? "none",
          name: MANAGED_ATTACH_KEY_NAME,
        }),
      ).toBe(false);
      expect(auditRows(state, "variable.migrate.attach_key")).toHaveLength(0);
      expect(auditRows(state, "tenant.attach")).toHaveLength(0);
      expect(rawSentinelFiles(gw.dataDir, POOL_KEY_1)).toEqual([]);
    } finally {
      closeState(state);
    }
  });

  test("without a ring POST /sessions attach keeps the legacy plaintext record field", async () => {
    const gw = createGw("m1-attach-noring", {
      ringText: null,
      env: {
        CO_WORKSPACE_ALLOW_ANON_PROVISIONING: "true",
        CO_WORKSPACE_TENANT_MAX_TURNS: "100",
        CO_WORKSPACE_TENANT_MAX_TOKENS: "1000000",
        CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "1000000",
        CO_WORKSPACE_ATTACH_LLM_API_KEYS: POOL_KEY_1,
      },
    });
    const state = gw.state;
    try {
      makeAttachHub(state, "co-m1-noring");
      const owner = addUser(state, "owner-m1-noring");
      const res = await send(state, "/sessions", {
        method: "POST",
        token: owner.token,
        body: { variant: "co-consult", attach_dir: "Projects/co-m1-noring" },
      });
      expect(res.status).toBe(202);
      const body = (await res.json()) as { tenantId: string };
      await state.provisioning.get(body.tenantId);
      const rec = state.registry.get(body.tenantId)!;
      expect(rec.attachProviderKey).toBe(POOL_KEY_1);
      expect(state.variables.listRows("team", body.tenantId)).toHaveLength(0);
      expect(auditRows(state, "variable.migrate.attach_key")).toHaveLength(0);
    } finally {
      closeState(state);
    }
  });
});

// ── Review M2: blocked/sealed store must not break unrelated turn-config edits ───────────

describe("stage 6 review M2: PUT /admin/turn-config on a sealed store with legacy file key", () => {
  const LEGACY_KEY = "sk-legacy-file-sentinel-123456";
  const NEW_KEY = "sk-new-explicit-sentinel-654321";

  test("install mismatch + legacy file apiKey: model-only PUT succeeds (legacy path preserves apiKey); explicit apiKey returns 503 with no file change", async () => {
    const root = makeRoot("m2-sealed-put");
    const dataDir = join(root, "data");
    const ringPath = join(root, "ring.key");
    writeFileSync(ringPath, ringText({ install: INSTALL, keys: [[1, KEY1]], active: 1 }));
    chmodSync(ringPath, 0o600);
    const gw1 = createGw("m2-sealed-1", { root, dataDir });
    closeState(gw1.state);
    writeFileSync(ringPath, ringText({ install: INSTALL_B, keys: [[1, KEY2]], active: 1 }));
    chmodSync(ringPath, 0o600);
    persistTurnOverrides(dataDir, { runtime: "claude", provider: "anthropic", apiKey: LEGACY_KEY });

    const gw2 = createGw("m2-sealed-2", { root, dataDir });
    const state = gw2.state;
    try {
      expect(state.variables.installMismatchState).toBe(true);
      expect(state.variables.hasActiveRing).toBe(true);
      const admin = addUser(state, "root-admin", "admin", "admin-password-1");

      const res = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: { model: "claude-model-only" },
      });
      expect(res.status).toBe(200);
      const file = readTurnOverrides(dataDir);
      expect(file.apiKey).toBe(LEGACY_KEY);
      expect(file.model).toBe("claude-model-only");
      expect(file.runtime).toBe("claude");
      expect(state.cfg.llmApiKey).toBe(LEGACY_KEY);
      expect(state.cfg.hermesModel).toBe("claude-model-only");
      expect(state.variables.listAllRows()).toHaveLength(0);

      const before = readFileSync(turnOverridesPath(dataDir), "utf8");
      const explicit = await send(state, "/admin/turn-config", {
        method: "PUT",
        token: admin.token,
        adminPassword: "admin-password-1",
        body: { apiKey: NEW_KEY },
      });
      expect(explicit.status).toBe(503);
      const text = await explicit.text();
      expect(text).not.toContain(NEW_KEY);
      expect((JSON.parse(text) as { code?: string }).code).toBe("variables_sealed");
      expect(readFileSync(turnOverridesPath(dataDir), "utf8")).toBe(before);
      expect(readTurnOverrides(dataDir).apiKey).toBe(LEGACY_KEY);
      expect(state.cfg.llmApiKey).toBe(LEGACY_KEY);
      expect(state.variables.listAllRows()).toHaveLength(0);
    } finally {
      closeState(state);
    }
  });
});
