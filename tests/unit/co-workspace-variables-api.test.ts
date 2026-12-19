/**
 * Stage 3 variables API route tests (design docs/designs/2026-12-19-co-workspace-environment-
 * variables-design.md §1, §2, §4, §5, §7, §10 stage 3). Full HTTP pipeline through
 * handleRequest over temp data dirs and a valid on-disk keyring file.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { handleRequest } from "../../services/co-workspace/src/server";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import type { UserRecord } from "../../services/co-workspace/src/users";

const KEY1 = Buffer.alloc(32, 0x11);
const KEY2 = Buffer.alloc(32, 0x22);
const INSTALL = Buffer.alloc(16, 0x33);

function ringText(keys: Array<[number, Buffer]> = [[1, KEY1]], active?: number): string {
  const activeVersion = active ?? keys[0]![0];
  return [
    `install=${INSTALL.toString("base64")}`,
    ...keys.map(([version, key]) => `${version}:${key.toString("base64")}`),
    `active=${activeVersion}`,
  ].join("\n") + "\n";
}

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];
let stateSeq = 0;

function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-vars-api-${label}-`));
  ROOTS.push(dir);
  return dir;
}

function uniq(label: string): string {
  return `${label}-${crypto.randomUUID().slice(0, 8)}`;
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
  for (const handle of CLOSEABLE) {
    try {
      handle.close();
    } catch {
      /* best effort */
    }
  }
  for (const dir of ROOTS) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    } catch {
      /* best effort */
    }
  }
});

interface GatewayOpts {
  root?: string;
  dataDir?: string;
  ringPath?: string | null;
  ringText?: string | null;
  variables?: "off" | "store" | "inject";
  isolation?: "docker" | "process";
  env?: Record<string, string>;
}

function createGateway(label: string, opts: GatewayOpts = {}): { state: GatewayState; root: string; dataDir: string; ringPath: string | null } {
  const root = opts.root ?? makeRoot(label);
  const dataDir = opts.dataDir ?? join(root, "data");
  let ringPath: string | null;
  if (opts.ringPath !== undefined) {
    ringPath = opts.ringPath;
  } else if (opts.ringText === null) {
    ringPath = null;
  } else {
    ringPath = join(root, `ring-${stateSeq}.key`);
    writeFileSync(ringPath, opts.ringText ?? ringText());
    chmodSync(ringPath, 0o600);
  }
  const keyFile = join(root, `api-keys-${stateSeq}.txt`);
  writeFileSync(keyFile, "attach-test-key:attach-label,,spoke-attach\n");
  chmodSync(keyFile, 0o600);
  stateSeq += 1;
  const cfg = loadConfig({
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_VARIABLES: opts.variables ?? "store",
    ...(ringPath ? { CO_WORKSPACE_VARS_KEYRING_FILE: ringPath } : {}),
    CO_WORKSPACE_ISOLATION: opts.isolation ?? "docker",
    CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    CO_WORKSPACE_API_KEYS: "bearer-test-key",
    CO_WORKSPACE_API_KEYS_FILE: keyFile,
    CO_WORKSPACE_CSRF_REQUIRED: "false",
    ...opts.env,
  });
  const state = createState(cfg);
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);
  return { state, root, dataDir, ringPath };
}

interface SessionUser {
  user: UserRecord;
  token: string;
}

function addUser(state: GatewayState, principal: string, role: "user" | "admin" = "user", pw = "user-password-1"): SessionUser {
  const user = state.users.createUser({
    email: `${principal}@example.test`,
    name: principal,
    password: pw,
    role,
  });
  if (!user) throw new Error(`fixture: could not create ${principal}`);
  if (user.principal !== principal) throw new Error(`fixture: expected principal ${principal}, got ${user.principal}`);
  return { user, token: state.users.createSession(user.id) };
}

function personalTenant(state: GatewayState, ownerPrincipal: string, label = "personal"): TenantRecord {
  return state.registry.create({ variant: "co-consult", name: uniq(label), ownerPrincipal });
}

function sharedTenant(state: GatewayState, groupId: string, members: string[], label = "shared"): TenantRecord {
  state.users.createGroup({ groupId, name: groupId });
  state.users.addMembers(groupId, members);
  return state.registry.create({
    variant: "co-consult",
    name: uniq(label),
    teamKind: "shared",
    ownerGroup: groupId,
    ownerPrincipal: `group:${groupId}`,
  });
}

function attachTenant(state: GatewayState, label = "attach"): TenantRecord {
  return state.registry.create({
    variant: "co-consult",
    name: uniq(label),
    kind: "attached",
    attachHub: "/w/Projects/co-hub",
    projectDir: "/w/Projects/co-hub",
    ownerPrincipal: "spoke-attach",
  });
}

interface SendOpts {
  method?: string;
  token?: string;
  bearer?: string;
  adminPassword?: string;
  body?: unknown;
  csrf?: boolean;
  headers?: Record<string, string>;
}

function send(state: GatewayState, path: string, opts: SendOpts = {}): Promise<Response> {
  const method = opts.method ?? (opts.body !== undefined ? "PUT" : "GET");
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers["x-requested-with"] = "co-workspace";
  Object.assign(headers, opts.headers ?? {});
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  if (opts.adminPassword !== undefined) headers["x-admin-password"] = opts.adminPassword;
  const init: RequestInit = { method, headers };
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, init));
}

async function jsonOf(res: Response): Promise<Record<string, any>> {
  return (await res.json()) as Record<string, any>;
}

function auditEntries(state: GatewayState, action?: string): Array<{ actor: string; action: string; target: string | null; detail: string | null }> {
  const entries = state.audit.query({ ...(action ? { action } : {}), page: 1, size: 200 }).entries as Array<{
    actor: string;
    action: string;
    target: string | null;
    detail: string | null;
  }>;
  return entries;
}

// ── shared main fixture (docker isolation, ring active v1) ────────────────────────────────
const mainRoot = makeRoot("main");
const mainRingPath = join(mainRoot, "main.ring");
writeFileSync(mainRingPath, ringText());
chmodSync(mainRingPath, 0o600);
const mainGw = createGateway("main", { root: mainRoot, ringPath: mainRingPath });
const main = mainGw.state;
const alice = addUser(main, "alice");
const bob = addUser(main, "bob");
const oscar = addUser(main, "oscar");
const admin = addUser(main, "root-admin", "admin", "admin-password-1");

beforeEach(() => {
  main.variablesWriteLimiter.reset();
  main.variablesImportLimiter.reset();
  main.variablesStopTurnsLimiter.reset();
  main.loginLimiter.reset();
});

const varsPath = (tenantId: string) => `/tenants/${tenantId}/variables`;

describe("stage 3 variables API request controls", () => {
  test("session-only, CSRF unconditional, and flag off", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);

    const bearerGet = await send(main, path, { bearer: "bearer-test-key" });
    expect(bearerGet.status).toBe(401);
    expect((await jsonOf(bearerGet)).code).toBe("session_required");

    const attachGet = await send(main, path, { bearer: "attach-test-key" });
    expect(attachGet.status).toBe(401);
    expect((await jsonOf(attachGet)).code).toBe("session_required");

    const noSession = await send(main, path, {});
    expect([401, 403]).toContain(noSession.status);

    const okGet = await send(main, path, { token: alice.token });
    expect(okGet.status).toBe(200);

    for (const [method, suffix, body] of [
      ["PUT", "/NO_CSRF", { value: "v", expectedVersion: 0 }],
      ["DELETE", "/NO_CSRF?version=1", undefined],
      ["POST", "/import", { text: "A=1" }],
      ["POST", "/stop-turns", {}],
    ] as Array<[string, string, unknown]>) {
      const res = await send(main, `${path}${suffix}`, {
        method,
        token: alice.token,
        csrf: false,
        ...(body !== undefined ? { body } : {}),
      });
      expect(res.status).toBe(403);
      expect((await jsonOf(res)).code).toBe("csrf_required");
    }
    const wrongHeader = await send(main, `${path}/NO_CSRF`, {
      method: "PUT",
      token: alice.token,
      csrf: false,
      headers: { "x-requested-with": "other" },
      body: { value: "v", expectedVersion: 0 },
    });
    expect(wrongHeader.status).toBe(403);

    // Flag off: every tenant and admin variables route is unavailable with a typed error.
    const offGw = createGateway("flag-off", { ringText: null, variables: "off" });
    offGw.state.variablesWriteLimiter.reset();
    const offUser = addUser(offGw.state, "alice");
    const offRec = personalTenant(offGw.state, "alice");
    const offList = await send(offGw.state, varsPath(offRec.tenantId), { token: offUser.token });
    expect(offList.status).toBe(403);
    expect((await jsonOf(offList)).code).toBe("variables_disabled");
    const offPut = await send(offGw.state, `${varsPath(offRec.tenantId)}/X`, {
      method: "PUT",
      token: offUser.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(offPut.status).toBe(403);
    expect((await jsonOf(offPut)).code).toBe("variables_disabled");
    // Flag off with a ready admin session: the admin variables route answers the typed
    // variables_disabled error. A bearer-only /admin/* call hits the central admin gate
    // first (401 sign-in required; admin routes are session-only).
    const offAdminUser = addUser(offGw.state, "off-admin", "admin", "admin-password-1");
    const offAdmin = await send(offGw.state, "/admin/variables/platform", { token: offAdminUser.token });
    expect(offAdmin.status).toBe(403);
    expect((await jsonOf(offAdmin)).code).toBe("variables_disabled");
    const offAdminBearer = await send(offGw.state, "/admin/variables/platform", { bearer: "bearer-test-key" });
    expect(offAdminBearer.status).toBe(401);
    closeState(offGw.state);
  });
});

describe("stage 3 variables permissions and read rules", () => {
  test("personal owner writes own team; shared/attach/platform writer checks and read values", async () => {
    const own = personalTenant(main, "alice");
    const created = await send(main, `${varsPath(own.tenantId)}/GREETING`, {
      method: "PUT",
      token: alice.token,
      body: { value: "hello", expectedVersion: 0 },
    });
    expect(created.status).toBe(200);
    const createdJson = await jsonOf(created);
    expect(createdJson.kind).toBe("plain");
    expect(createdJson.version).toBe(1);
    expect(createdJson.injectFor).toEqual(["session", "bearer", "attach"]);
    expect(createdJson.classification).toEqual({ kind: "plain" });
    expect(createdJson.classificationOverridden).toBe(false);
    expect(createdJson).not.toHaveProperty("valueBytes");
    expect(JSON.stringify(createdJson)).not.toContain("hello");

    const sharedGroup = uniq("team-shared");
    const shared = sharedTenant(main, sharedGroup, ["alice"], "shared");
    const aliceSharedWrite = await send(main, `${varsPath(shared.tenantId)}/BLOCKED`, {
      method: "PUT",
      token: alice.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(aliceSharedWrite.status).toBe(403);
    const refused = auditEntries(main, "variable.write.refused").find(
      (e) => e.target === `team:${shared.tenantId}` && e.detail === "name=BLOCKED reason=forbidden",
    );
    expect(refused).toBeDefined();
    expect(refused?.actor).toBe("alice");

    const alicePlatformWrite = await send(main, "/admin/variables/platform/X", {
      method: "PUT",
      token: alice.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(alicePlatformWrite.status).toBe(403);
    // The central admin gate refuses a non-admin session BEFORE the route runs, so the
    // handler never writes variable.write.refused; the gate records a throttled, value-free
    // admin.access.denied row (one per principal+route-class per window, so an earlier test
    // in this file may already have consumed the window's row).
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === "platform:" && e.detail === "name=X reason=forbidden",
      ),
    ).toBe(false);

    // Shared team: administrator writes; plain values readable by admin and members; secrets never.
    const sharedPlain = await send(main, `${varsPath(shared.tenantId)}/SHARED_PLAIN`, {
      method: "PUT",
      token: admin.token,
      body: { value: "shared-plain-value", expectedVersion: 0 },
    });
    expect(sharedPlain.status).toBe(200);
    const sharedSecret = await send(main, `${varsPath(shared.tenantId)}/SHARED_KEY`, {
      method: "PUT",
      token: admin.token,
      body: { value: "shared-secret-value", expectedVersion: 0 },
    });
    expect(sharedSecret.status).toBe(200);
    const sharedSecretJson = await jsonOf(sharedSecret);
    expect(sharedSecretJson.kind).toBe("secret");
    expect(sharedSecretJson.injectFor).toEqual(["session", "bearer"]);
    expect(sharedSecretJson.sizeBucket).toBe("< 256 B");
    expect(sharedSecretJson).not.toHaveProperty("valueBytes");
    expect(JSON.stringify(sharedSecretJson)).not.toContain("shared-secret-value");

    const sharedAdminRead = await send(main, varsPath(shared.tenantId), { token: admin.token });
    expect(sharedAdminRead.status).toBe(200);
    const sharedAdminJson = await jsonOf(sharedAdminRead);
    const sharedPlainEntry = sharedAdminJson.variables.find((v: any) => v.name === "SHARED_PLAIN");
    expect(sharedPlainEntry.value).toBe("shared-plain-value");
    const sharedSecretEntry = sharedAdminJson.variables.find((v: any) => v.name === "SHARED_KEY");
    expect(sharedSecretEntry.value).toBeUndefined();
    expect(sharedSecretEntry.sizeBucket).toBe("< 256 B");
    expect(JSON.stringify(sharedAdminJson)).not.toContain("shared-secret-value");
    expect(JSON.stringify(sharedAdminJson)).not.toContain("valueBytes");

    const sharedMemberRead = await send(main, varsPath(shared.tenantId), { token: alice.token });
    expect(sharedMemberRead.status).toBe(200);
    const sharedMemberJson = await jsonOf(sharedMemberRead);
    expect(sharedMemberJson.variables.find((v: any) => v.name === "SHARED_PLAIN").value).toBe("shared-plain-value");
    expect(sharedMemberJson.variables.find((v: any) => v.name === "SHARED_KEY").value).toBeUndefined();

    // Personal team via admin bypass: metadata only (no plain value), secrets never; admin cannot write.
    const adminPersonalWrite = await send(main, `${varsPath(own.tenantId)}/ADMIN_WRITE`, {
      method: "PUT",
      token: admin.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(adminPersonalWrite.status).toBe(403);
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === `team:${own.tenantId}` && e.detail === "name=ADMIN_WRITE reason=forbidden",
      ),
    ).toBe(true);

    const ownSecret = await send(main, `${varsPath(own.tenantId)}/PERSONAL_SECRET`, {
      method: "PUT",
      token: alice.token,
      body: { value: "personal-secret-value", expectedVersion: 0 },
    });
    expect(ownSecret.status).toBe(200);
    const ownPlain = await send(main, `${varsPath(own.tenantId)}/PERSONAL_PLAIN`, {
      method: "PUT",
      token: alice.token,
      body: { value: "personal-plain-value", expectedVersion: 0 },
    });
    expect(ownPlain.status).toBe(200);

    const adminPersonalRead = await send(main, varsPath(own.tenantId), { token: admin.token });
    expect(adminPersonalRead.status).toBe(200);
    const adminPersonalJson = await jsonOf(adminPersonalRead);
    expect(adminPersonalJson.variables.find((v: any) => v.name === "PERSONAL_PLAIN").value).toBeUndefined();
    expect(adminPersonalJson.variables.find((v: any) => v.name === "PERSONAL_SECRET").value).toBeUndefined();
    expect(adminPersonalJson.variables.find((v: any) => v.name === "PERSONAL_SECRET").sizeBucket).toBe("< 256 B");
    expect(JSON.stringify(adminPersonalJson)).not.toContain("personal-plain-value");
    expect(JSON.stringify(adminPersonalJson)).not.toContain("personal-secret-value");

    // Owner reads own plain values.
    const ownerRead = await send(main, varsPath(own.tenantId), { token: alice.token });
    const ownerJson = await jsonOf(ownerRead);
    expect(ownerJson.variables.find((v: any) => v.name === "PERSONAL_PLAIN").value).toBe("personal-plain-value");
    expect(ownerJson.variables.find((v: any) => v.name === "PERSONAL_SECRET").value).toBeUndefined();

    // Owner admin can write their own personal team; non-owner admin cannot (checked above).
    const adminOwn = personalTenant(main, "root-admin");
    const adminOwnWrite = await send(main, `${varsPath(adminOwn.tenantId)}/OWN_OK`, {
      method: "PUT",
      token: admin.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(adminOwnWrite.status).toBe(200);

    // Attach tenant: admin writes plain; secrets refused with audit; admin reads plain values.
    const attach = attachTenant(main);
    const attachPlain = await send(main, `${varsPath(attach.tenantId)}/ATTACH_PLAIN`, {
      method: "PUT",
      token: admin.token,
      body: { value: "attach-plain-value", expectedVersion: 0 },
    });
    expect(attachPlain.status).toBe(200);
    const attachSecret = await send(main, `${varsPath(attach.tenantId)}/ATTACH_SECRET`, {
      method: "PUT",
      token: admin.token,
      body: { value: "attach-secret-value", expectedVersion: 0 },
    });
    expect(attachSecret.status).toBe(409);
    expect((await jsonOf(attachSecret)).code).toBe("secrets_unsupported_for_attach");
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) =>
          e.target === `team:${attach.tenantId}` &&
          e.detail === "name=ATTACH_SECRET reason=secrets_unsupported_for_attach",
      ),
    ).toBe(true);
    const attachRead = await send(main, varsPath(attach.tenantId), { token: admin.token });
    const attachJson = await jsonOf(attachRead);
    expect(attachJson.variables.find((v: any) => v.name === "ATTACH_PLAIN").value).toBe("attach-plain-value");

    // Secret whose injectFor contains attach is refused in every scope, with audit.
    const platformSecretAttach = await send(main, "/admin/variables/platform/SECRET_ATTACH", {
      method: "PUT",
      token: admin.token,
      adminPassword: "admin-password-1",
      body: { kind: "secret", value: "platform-secret-value", injectFor: ["session", "attach"], expectedVersion: 0 },
    });
    expect(platformSecretAttach.status).toBe(409);
    expect((await jsonOf(platformSecretAttach)).code).toBe("secrets_unsupported_for_attach");
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === "platform:" && e.detail === "name=SECRET_ATTACH reason=secrets_unsupported_for_attach",
      ),
    ).toBe(true);
  });

  test("platform writes require admin reauth; non-admin refused; metadata only", async () => {
    const body = { value: "platform-greet-value", expectedVersion: 0 };
    const missing = await send(main, "/admin/variables/platform/P_GREET", {
      method: "PUT",
      token: admin.token,
      body,
    });
    expect(missing.status).toBe(403);
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === "platform:" && e.detail === "name=P_GREET reason=forbidden",
      ),
    ).toBe(true);

    const wrong = await send(main, "/admin/variables/platform/P_GREET", {
      method: "PUT",
      token: admin.token,
      adminPassword: "wrong-password",
      body,
    });
    expect(wrong.status).toBe(403);
    main.loginLimiter.reset();

    const ok = await send(main, "/admin/variables/platform/P_GREET", {
      method: "PUT",
      token: admin.token,
      adminPassword: "admin-password-1",
      body,
    });
    expect(ok.status).toBe(200);
    const okJson = await jsonOf(ok);
    expect(okJson.scope).toBe("platform");
    expect(okJson.scopeId).toBe("");
    expect(okJson.version).toBe(1);
    expect(okJson).not.toHaveProperty("valueBytes");
    expect(JSON.stringify(okJson)).not.toContain("platform-greet-value");

    const nonAdmin = await send(main, "/admin/variables/platform/NOPE", {
      method: "PUT",
      token: alice.token,
      body,
    });
    expect(nonAdmin.status).toBe(403);

    const deleteMissingReauth = await send(main, "/admin/variables/platform/P_GREET?version=1", {
      method: "DELETE",
      token: admin.token,
    });
    expect(deleteMissingReauth.status).toBe(403);
    const deleted = await send(main, "/admin/variables/platform/P_GREET?version=1", {
      method: "DELETE",
      token: admin.token,
      adminPassword: "admin-password-1",
    });
    expect(deleted.status).toBe(200);
    expect(await jsonOf(deleted)).toEqual({ deleted: true, name: "P_GREET", version: 1 });
  });

  test("process isolation refuses secret writes with secrets_require_docker", async () => {
    const processGw = createGateway("process-secret", {
      isolation: "process",
      env: { CO_WORKSPACE_VARS_PROCESS_ACK: "1" },
    });
    const user = addUser(processGw.state, "alice");
    const rec = personalTenant(processGw.state, "alice");
    const res = await send(processGw.state, `${varsPath(rec.tenantId)}/PROC_SECRET`, {
      method: "PUT",
      token: user.token,
      body: { value: "long-enough-secret", expectedVersion: 0 },
    });
    expect(res.status).toBe(409);
    expect((await jsonOf(res)).code).toBe("secrets_require_docker");
    expect(
      auditEntries(processGw.state, "variable.write.refused").some(
        (e) =>
          e.target === `team:${rec.tenantId}` && e.detail === "name=PROC_SECRET reason=secrets_require_docker",
      ),
    ).toBe(true);
    closeState(processGw.state);
  });

  test("exposed KEK version refuses secret writes with kek_rotation_required", async () => {
    const root = makeRoot("exposed");
    const ringPath = join(root, "ring.key");
    writeFileSync(ringPath, ringText([[1, KEY1], [2, KEY2]], 2));
    chmodSync(ringPath, 0o600);
    const dataDir = join(root, "data");
    const processGw = createGateway("exposed-process", {
      root,
      dataDir,
      ringPath,
      isolation: "process",
      env: { CO_WORKSPACE_VARS_PROCESS_ACK: "1" },
    });
    expect(processGw.state.variables.processExposedVersions).toEqual([1, 2]);
    closeState(processGw.state);

    const dockerGw = createGateway("exposed-docker", { root, dataDir, ringPath, isolation: "docker" });
    expect(dockerGw.state.variables.processExposedVersions).toEqual([1, 2]);
    expect(dockerGw.state.variables.isActiveVersionExposed()).toBe(true);
    const user = addUser(dockerGw.state, "alice");
    const rec = personalTenant(dockerGw.state, "alice");
    const res = await send(dockerGw.state, `${varsPath(rec.tenantId)}/DOCK_SECRET`, {
      method: "PUT",
      token: user.token,
      body: { value: "long-enough-secret", expectedVersion: 0 },
    });
    expect(res.status).toBe(409);
    expect((await jsonOf(res)).code).toBe("kek_rotation_required");
    expect(
      auditEntries(dockerGw.state, "variable.write.refused").some(
        (e) =>
          e.target === `team:${rec.tenantId}` && e.detail === "name=DOCK_SECRET reason=kek_rotation_required",
      ),
    ).toBe(true);
    closeState(dockerGw.state);
  });
});

describe("stage 3 variables isolation and tamper checks", () => {
  test("cross-team read is 403 with no data", async () => {
    const teamA = sharedTenant(main, uniq("team-a"), ["alice"], "team-a");
    sharedTenant(main, uniq("team-b"), ["bob"], "team-b");
    await send(main, `${varsPath(teamA.tenantId)}/TEAM_A_SECRET`, {
      method: "PUT",
      token: admin.token,
      body: { value: "team-a-secret-value", expectedVersion: 0 },
    });
    await send(main, `${varsPath(teamA.tenantId)}/TEAM_A_PLAIN`, {
      method: "PUT",
      token: admin.token,
      body: { value: "team-a-plain-value", expectedVersion: 0 },
    });
    const cross = await send(main, varsPath(teamA.tenantId), { token: bob.token });
    expect(cross.status).toBe(403);
    const text = await cross.text();
    expect(text).not.toContain("team-a-secret-value");
    expect(text).not.toContain("team-a-plain-value");
    expect(text).not.toContain("TEAM_A_SECRET");
  });

  test("tampered kind / kek_version and swapped wrapped DEKs fail authentication and audit", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);

    const tamperKindCreate = await send(main, `${path}/TAMPER_KIND`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "tamper-secret-value", expectedVersion: 0 },
    });
    expect(tamperKindCreate.status).toBe(200);
    const tamperKindRow = main.variables.getRowByName("team", rec.tenantId, "TAMPER_KIND")!;
    main.variables.db.query("UPDATE variables SET kind = 'plain' WHERE id = ?").run(tamperKindRow.id);

    const tamperKekCreate = await send(main, `${path}/TAMPER_KEK`, {
      method: "PUT",
      token: alice.token,
      body: { value: "kek-tamper-value", expectedVersion: 0 },
    });
    expect(tamperKekCreate.status).toBe(200);
    const tamperKekRow = main.variables.getRowByName("team", rec.tenantId, "TAMPER_KEK")!;
    main.variables.db.query("UPDATE variables SET kek_version = 99 WHERE id = ?").run(tamperKekRow.id);

    const list1 = await send(main, path, { token: alice.token });
    const list1Text = await list1.text();
    expect(list1Text).not.toContain("tamper-secret-value");
    expect(list1Text).not.toContain("kek-tamper-value");
    const list1Json = JSON.parse(list1Text) as { variables: Array<any> };
    const kindEntry = list1Json.variables.find((v) => v.name === "TAMPER_KIND");
    expect(kindEntry.value).toBeUndefined();
    expect(kindEntry.sealed).toBe(true);
    expect(kindEntry.sealedReason).toBe("auth_failed");
    const kekEntry = list1Json.variables.find((v) => v.name === "TAMPER_KEK");
    expect(kekEntry.value).toBeUndefined();
    expect(kekEntry.sealed).toBe(true);
    expect(kekEntry.sealedReason).toBe("missing_version");
    expect(
      auditEntries(main, "variable.decrypt.failed").some(
        (e) => e.detail === "name=TAMPER_KIND reason=auth_failed" && e.target === `team:${rec.tenantId}`,
      ),
    ).toBe(true);
    expect(
      auditEntries(main, "variable.decrypt.failed").some(
        (e) => e.detail === "name=TAMPER_KEK reason=missing_version" && e.target === `team:${rec.tenantId}`,
      ),
    ).toBe(true);

    // Swap wrapped_dek + wrap_nonce between two rows: both fail authentication for both.
    for (const [name, value] of [["SWAP_A", "swap-a-value"], ["SWAP_B", "swap-b-value"]] as const) {
      const res = await send(main, `${path}/${name}`, {
        method: "PUT",
        token: alice.token,
        body: { value, expectedVersion: 0 },
      });
      expect(res.status).toBe(200);
    }
    const rowA = main.variables.getRowByName("team", rec.tenantId, "SWAP_A")!;
    const rowB = main.variables.getRowByName("team", rec.tenantId, "SWAP_B")!;
    main.variables.db
      .query("UPDATE variables SET wrapped_dek = ?, wrap_nonce = ? WHERE id = ?")
      .run(rowB.wrappedDek, rowB.wrapNonce, rowA.id);
    main.variables.db
      .query("UPDATE variables SET wrapped_dek = ?, wrap_nonce = ? WHERE id = ?")
      .run(rowA.wrappedDek, rowA.wrapNonce, rowB.id);
    const list2 = await send(main, path, { token: alice.token });
    const list2Text = await list2.text();
    expect(list2Text).not.toContain("swap-a-value");
    expect(list2Text).not.toContain("swap-b-value");
    const list2Json = JSON.parse(list2Text) as { variables: Array<any> };
    for (const name of ["SWAP_A", "SWAP_B"]) {
      const entry = list2Json.variables.find((v) => v.name === name);
      expect(entry.value).toBeUndefined();
      expect(entry.sealed).toBe(true);
      expect(entry.sealedReason).toBe("auth_failed");
    }
  });
});

describe("stage 3 variables names, limits, versions, classification and history", () => {
  test("reserved/format/size/count refusals; warnings; classification; stale versions; kind change and history purge", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);

    for (const name of ["PATH", "CO_WORKSPACE_X", "DOCKER_HOST", "LD_PRELOAD", "GIT_DIR"]) {
      const res = await send(main, `${path}/${name}`, {
        method: "PUT",
        token: alice.token,
        body: { value: "v", expectedVersion: 0 },
      });
      expect(res.status).toBe(400);
      expect((await jsonOf(res)).code).toBe("reserved");
    }
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === `team:${rec.tenantId}` && e.detail === "name=- reason=reserved",
      ),
    ).toBe(true);

    for (const name of ["lower_name", "1BAD"]) {
      const res = await send(main, `${path}/${name}`, {
        method: "PUT",
        token: alice.token,
        body: { value: "v", expectedVersion: 0 },
      });
      expect(res.status).toBe(400);
      expect((await jsonOf(res)).code).toBe("format");
    }

    const tooBig = await send(main, `${path}/BIG_VAL`, {
      method: "PUT",
      token: alice.token,
      body: { value: "x".repeat(4097), expectedVersion: 0 },
    });
    expect(tooBig.status).toBe(400);
    expect((await jsonOf(tooBig)).code).toBe("size");

    // Short secret warning.
    const shortSecret = await send(main, `${path}/SHORT_SECRET`, {
      method: "PUT",
      token: alice.token,
      body: { value: "short", expectedVersion: 0 },
    });
    expect(shortSecret.status).toBe(200);
    const shortJson = await jsonOf(shortSecret);
    expect(shortJson.kind).toBe("secret");
    expect(shortJson.warnings.length).toBeGreaterThan(0);
    expect(shortJson.warnings.join(" ")).toContain("8");
    expect(shortJson.shortSecretWarning).toBeDefined();
    expect(shortJson.sizeBucket).toBe("< 256 B");
    expect(shortJson).not.toHaveProperty("valueBytes");

    // Classification rule and plain override.
    const classified = await send(main, `${path}/API_TOKEN`, {
      method: "PUT",
      token: alice.token,
      body: { value: "some-token-value", expectedVersion: 0 },
    });
    expect(classified.status).toBe(200);
    const ruleJson = await jsonOf(classified);
    expect(ruleJson.kind).toBe("secret");
    expect(ruleJson.classification).toEqual({ kind: "secret", rule: "name contains TOKEN" });
    expect(ruleJson.classificationRule).toBe("name contains TOKEN");
    expect(ruleJson.classificationOverridden).toBe(false);

    const overridden = await send(main, `${path}/TOKEN_PLAIN`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "plain", value: "plain-override-value", expectedVersion: 0 },
    });
    expect(overridden.status).toBe(200);
    const overriddenJson = await jsonOf(overridden);
    expect(overriddenJson.kind).toBe("plain");
    expect(overriddenJson.classification).toEqual({ kind: "secret", rule: "name contains TOKEN" });
    expect(overriddenJson.classificationOverridden).toBe(true);

    // Version checks on PUT and DELETE.
    const v1 = await send(main, `${path}/VERSIONED`, {
      method: "PUT",
      token: alice.token,
      body: { value: "v1", expectedVersion: 0 },
    });
    expect(v1.status).toBe(200);
    const stalePut = await send(main, `${path}/VERSIONED`, {
      method: "PUT",
      token: alice.token,
      body: { value: "v2", expectedVersion: 0 },
    });
    expect(stalePut.status).toBe(409);
    expect((await jsonOf(stalePut)).code).toBe("version_mismatch");

    const delMissing = await send(main, `${path}/VERSIONED`, { method: "DELETE", token: alice.token });
    expect(delMissing.status).toBe(400);
    const delBad = await send(main, `${path}/VERSIONED?version=abc`, {
      method: "DELETE",
      token: alice.token,
    });
    expect(delBad.status).toBe(400);
    const delStale = await send(main, `${path}/VERSIONED?version=0`, {
      method: "DELETE",
      token: alice.token,
    });
    expect(delStale.status).toBe(409);
    const delOk = await send(main, `${path}/VERSIONED?version=1`, {
      method: "DELETE",
      token: alice.token,
    });
    expect(delOk.status).toBe(200);
    expect(await jsonOf(delOk)).toEqual({ deleted: true, name: "VERSIONED", version: 1 });
    const delGone = await send(main, `${path}/VERSIONED?version=1`, {
      method: "DELETE",
      token: alice.token,
    });
    expect(delGone.status).toBe(404);

    // secret -> plain requires re-entered value.
    const flipSecret = await send(main, `${path}/FLIP_KIND`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "secret-flip-value", expectedVersion: 0 },
    });
    expect(flipSecret.status).toBe(200);
    const flipNoValue = await send(main, `${path}/FLIP_KIND`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "plain", expectedVersion: 1 },
    });
    expect(flipNoValue.status).toBe(400);
    expect((await jsonOf(flipNoValue)).code).toBe("kind_change_requires_value");
    const flipWithValue = await send(main, `${path}/FLIP_KIND`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "plain", value: "now-plain-value", expectedVersion: 1 },
    });
    expect(flipWithValue.status).toBe(200);
    const flipJson = await jsonOf(flipWithValue);
    expect(flipJson.action).toBe("variable.kind.change");
    expect(flipJson.kind).toBe("plain");

    // plain history is purged when kind changes to secret.
    const hist = await send(main, `${path}/HIST_PURGE`, {
      method: "PUT",
      token: alice.token,
      body: { value: "one", expectedVersion: 0 },
    });
    expect(hist.status).toBe(200);
    const histRow = main.variables.getRowByName("team", rec.tenantId, "HIST_PURGE")!;
    const histReplace = await send(main, `${path}/HIST_PURGE`, {
      method: "PUT",
      token: alice.token,
      body: { value: "two", expectedVersion: 1 },
    });
    expect(histReplace.status).toBe(200);
    const countHistory = () =>
      Number(
        (
          main.variables.db
            .query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?")
            .get(histRow.id) as { n: number }
        ).n,
      );
    expect(countHistory()).toBeGreaterThan(0);
    const histKind = await send(main, `${path}/HIST_PURGE`, {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "now-secret-value", expectedVersion: 2 },
    });
    expect(histKind.status).toBe(200);
    const histKindJson = await jsonOf(histKind);
    expect(histKindJson.action).toBe("variable.kind.change");
    expect(histKindJson.kind).toBe("secret");
    expect(countHistory()).toBe(0);

    // 100 rows max per scope: seed a fresh team through the store (route write limiter is 30/min).
    const rec2 = personalTenant(main, "alice");
    for (let i = 1; i <= 100; i++) {
      main.variables.writeVariable({
        scope: "team",
        scopeId: rec2.tenantId,
        name: `ROW_${String(i).padStart(3, "0")}`,
        value: "v",
        expectedVersion: 0,
        actor: "system",
      });
    }
    const row101 = await send(main, `${varsPath(rec2.tenantId)}/ROW_101`, {
      method: "PUT",
      token: alice.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(row101.status).toBe(400);
    expect((await jsonOf(row101)).code).toBe("count");
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === `team:${rec2.tenantId}` && e.detail === "name=ROW_101 reason=count",
      ),
    ).toBe(true);
  });
});

describe("stage 3 variables import and export", () => {
  test("dry-run defaults, groups, no value echoes, version race, atomic confirm, export", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);
    main.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "GREETING",
      value: "old",
      expectedVersion: 0,
      actor: "alice",
    });
    main.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "SAME",
      value: "keep",
      expectedVersion: 0,
      actor: "alice",
    });
    main.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "API_TOKEN",
      value: "old-secret-value",
      expectedVersion: 0,
      actor: "alice",
    });
    main.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "SAFE_KEY",
      value: "plainval",
      kind: "plain",
      expectedVersion: 0,
      actor: "alice",
    });

    // dryRun defaults to true and stores nothing; no values echoed.
    const defaultDry = await send(main, `${path}/import`, {
      method: "POST",
      token: alice.token,
      body: { text: "DRY_ONLY=hello-dry\nDRY_SECRET=sentinel-dry-secret" },
    });
    expect(defaultDry.status).toBe(200);
    const defaultDryJson = await jsonOf(defaultDry);
    expect(defaultDryJson.dryRun).toBe(true);
    expect(defaultDryJson.applied).toBe(false);
    expect(defaultDryJson.added.map((i: any) => i.name).sort()).toEqual(["DRY_ONLY", "DRY_SECRET"]);
    const defaultDryText = JSON.stringify(defaultDryJson);
    expect(defaultDryText).not.toContain("hello-dry");
    expect(defaultDryText).not.toContain("sentinel-dry-secret");
    expect(main.variables.getRowByName("team", rec.tenantId, "DRY_ONLY")).toBeNull();
    expect(main.variables.getRowByName("team", rec.tenantId, "DRY_SECRET")).toBeNull();

    const text = [
      "GREETING=new",
      "SAME=keep",
      "NEW_PLAIN=added-plain",
      "NEW_SECRET=added-secret",
      "API_TOKEN=replacement-secret",
      "SAFE_KEY=incoming",
      "CO_WORKSPACE_X=nope",
      `TOO_BIG=${"x".repeat(4097)}`,
    ].join("\n");
    const dry = await send(main, `${path}/import`, {
      method: "POST",
      token: alice.token,
      body: { text, dryRun: true },
    });
    expect(dry.status).toBe(200);
    const dryJson = await jsonOf(dry);
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.applied).toBe(false);
    expect(dryJson.added.map((i: any) => i.name).sort()).toEqual(["NEW_PLAIN", "NEW_SECRET"]);
    expect(dryJson.changed.map((i: any) => i.name)).toEqual(["GREETING"]);
    expect(dryJson.unchanged.map((i: any) => i.name)).toEqual(["SAME"]);
    expect(dryJson.replace.map((i: any) => i.name)).toEqual(["API_TOKEN"]);
    expect(dryJson.rejected.find((r: any) => r.name === "SAFE_KEY")?.reason).toBe("kind_change_requires_edit");
    expect(dryJson.rejected.find((r: any) => r.name === "CO_WORKSPACE_X")?.reason).toBe("reserved");
    expect(dryJson.rejected.find((r: any) => r.name === "TOO_BIG")?.reason).toBe("size");
    const dryText = JSON.stringify(dryJson);
    for (const value of [
      "old-secret-value",
      "replacement-secret",
      "added-secret",
      "added-plain",
      "incoming",
      "nope",
      "plainval",
    ]) {
      expect(dryText).not.toContain(value);
    }
    // Dry run stores nothing.
    expect(main.variables.getRowByName("team", rec.tenantId, "NEW_PLAIN")).toBeNull();
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "GREETING")!)).toBe("old");
    expect(main.variables.getRowByName("team", rec.tenantId, "API_TOKEN")!.version).toBe(1);

    // Version race: another writer changes GREETING between dry run and confirm -> 409, nothing stored.
    const expectedVersions: Record<string, number> = {};
    for (const item of [...dryJson.added, ...dryJson.changed, ...dryJson.unchanged, ...dryJson.replace]) {
      expectedVersions[item.name] = item.expectedVersion;
    }
    main.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "GREETING",
      value: "raced-change",
      expectedVersion: 1,
      actor: "alice",
    });
    const raced = await send(main, `${path}/import`, {
      method: "POST",
      token: alice.token,
      body: { text, dryRun: false, expectedVersions },
    });
    expect(raced.status).toBe(409);
    expect((await jsonOf(raced)).code).toBe("version_mismatch");
    expect(main.variables.getRowByName("team", rec.tenantId, "NEW_PLAIN")).toBeNull();
    expect(main.variables.getRowByName("team", rec.tenantId, "NEW_SECRET")).toBeNull();
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "GREETING")!)).toBe(
      "raced-change",
    );
    expect(main.variables.getRowByName("team", rec.tenantId, "API_TOKEN")!.version).toBe(1);

    // Fresh dry run -> correct expected versions -> atomic confirm.
    const dry2 = await jsonOf(
      await send(main, `${path}/import`, { method: "POST", token: alice.token, body: { text, dryRun: true } }),
    );
    const expected2: Record<string, number> = {};
    for (const item of [...dry2.added, ...dry2.changed, ...dry2.unchanged, ...dry2.replace]) {
      expected2[item.name] = item.expectedVersion;
    }
    const confirmedRes = await send(main, `${path}/import`, {
      method: "POST",
      token: alice.token,
      body: { text, dryRun: false, expectedVersions: expected2 },
    });
    expect(confirmedRes.status).toBe(200);
    const confirmed = await jsonOf(confirmedRes);
    expect(confirmed.applied).toBe(true);
    expect(confirmed.added.map((i: any) => i.name).sort()).toEqual(["NEW_PLAIN", "NEW_SECRET"]);
    expect(confirmed.changed.map((i: any) => i.name)).toEqual(["GREETING"]);
    expect(confirmed.replace.map((i: any) => i.name)).toEqual(["API_TOKEN"]);
    const confirmedText = JSON.stringify(confirmed);
    for (const value of ["added-plain", "added-secret", "replacement-secret", "raced-change"]) {
      expect(confirmedText).not.toContain(value);
    }
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "GREETING")!)).toBe("new");
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "NEW_PLAIN")!)).toBe(
      "added-plain",
    );
    expect(main.variables.getRowByName("team", rec.tenantId, "NEW_SECRET")!.kind).toBe("secret");
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "API_TOKEN")!)).toBe(
      "replacement-secret",
    );
    expect(main.variables.decryptRowForRead(main.variables.getRowByName("team", rec.tenantId, "SAFE_KEY")!)).toBe(
      "plainval",
    );
    const importAudits = auditEntries(main, "variable.import").filter((e) => e.target === `team:${rec.tenantId}`);
    expect(importAudits.length).toBe(4);
    for (const row of importAudits) {
      expect(row.detail).toContain("name=");
      expect(row.detail).toContain("version=");
      expect(row.detail).not.toMatch(/added-plain|added-secret|replacement-secret/);
    }

    // Export: plain values and secret placeholders only; audit emitted by the store.
    const exported = await send(main, `${path}/export`, { token: alice.token });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-type")).toContain("text/plain");
    const exportText = await exported.text();
    expect(exportText).toContain("GREETING=new");
    expect(exportText).toContain("SAME=keep");
    expect(exportText).toContain("# API_TOKEN=<secret, not exported>");
    expect(exportText).toContain("# NEW_SECRET=<secret, not exported>");
    expect(exportText).not.toContain("replacement-secret");
    expect(exportText).not.toContain("added-secret");
    expect(exportText).not.toContain("old-secret-value");
    expect(
      auditEntries(main, "variable.export").some((e) => e.target === `team:${rec.tenantId}` && e.actor === "alice"),
    ).toBe(true);

    // Admin bypass on a personal team cannot export plain values.
    const adminExport = await send(main, `${path}/export`, { token: admin.token });
    expect(adminExport.status).toBe(403);
  });

  test("confirm requires expectedVersions for every non-rejected row; missing/partial 400, stale 409, nothing stored", async () => {
    const gw = createGateway("import-confirm");
    const st = gw.state;
    const user = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const path = varsPath(rec.tenantId);
    st.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "EXISTING",
      value: "keep",
      expectedVersion: 0,
      actor: "alice",
    });
    const text = ["EXISTING=keep", "NEW_ONE=new-value", "PATH=reserved-value"].join("\n");
    const dry = await jsonOf(
      await send(st, `${path}/import`, { method: "POST", token: user.token, body: { text, dryRun: true } }),
    );
    expect(dry.unchanged.map((i: any) => i.name)).toEqual(["EXISTING"]);
    expect(dry.added.map((i: any) => i.name)).toEqual(["NEW_ONE"]);
    expect(dry.rejected.map((r: any) => r.name)).toEqual(["PATH"]);

    const missing = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text, dryRun: false },
    });
    expect(missing.status).toBe(400);
    const missingJson = await jsonOf(missing);
    expect(missingJson.code).toBe("invalid_request");
    expect(missingJson.error).toBe("expectedVersions is required for every imported variable");
    expect(st.variables.getRowByName("team", rec.tenantId, "NEW_ONE")).toBeNull();

    const partial = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text, dryRun: false, expectedVersions: { NEW_ONE: 0 } },
    });
    expect(partial.status).toBe(400);
    expect((await jsonOf(partial)).error).toBe("expectedVersions is required for every imported variable");
    expect(st.variables.getRowByName("team", rec.tenantId, "NEW_ONE")).toBeNull();

    const stale = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text, dryRun: false, expectedVersions: { EXISTING: 99, NEW_ONE: 0 } },
    });
    expect(stale.status).toBe(409);
    expect((await jsonOf(stale)).code).toBe("version_mismatch");
    expect(st.variables.getRowByName("team", rec.tenantId, "NEW_ONE")).toBeNull();

    const confirmed = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text, dryRun: false, expectedVersions: { EXISTING: 1, NEW_ONE: 0 } },
    });
    expect(confirmed.status).toBe(200);
    const confirmedJson = await jsonOf(confirmed);
    expect(confirmedJson.applied).toBe(true);
    expect(confirmedJson.added.map((i: any) => i.name)).toEqual(["NEW_ONE"]);
    expect(confirmedJson.rejected.some((r: any) => r.name === "PATH" && r.reason === "reserved")).toBe(true);
    expect(JSON.stringify(confirmedJson)).not.toContain("new-value");
    expect(st.variables.decryptRowForRead(st.variables.getRowByName("team", rec.tenantId, "NEW_ONE")!)).toBe(
      "new-value",
    );
    expect(st.variables.getRowByName("team", rec.tenantId, "PATH")).toBeNull();
    closeState(st);
  });

  test("import text byte size and entry count caps refuse without echoing values", async () => {
    const gw = createGateway("import-caps");
    const st = gw.state;
    const user = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const path = varsPath(rec.tenantId);

    const tooLarge = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text: `BIG_VALUE=${"x".repeat(256 * 1024)}`, dryRun: true },
    });
    expect(tooLarge.status).toBe(413);
    expect((await jsonOf(tooLarge)).code).toBe("payload_too_large");

    const tooManyText = Array.from({ length: 501 }, (_, i) => `CAP_NAME_${i}=cap-sentinel-value`).join("\n");
    const tooMany = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text: tooManyText, dryRun: true },
    });
    expect(tooMany.status).toBe(400);
    const tooManyJson = await jsonOf(tooMany);
    expect(tooManyJson.code).toBe("invalid_request");
    expect(tooManyJson.error).toBe("import text has too many entries");
    expect(JSON.stringify(tooManyJson)).not.toContain("cap-sentinel-value");
    expect(st.variables.getRowByName("team", rec.tenantId, "CAP_NAME_0")).toBeNull();
    closeState(st);
  });
});

describe("stage 3 variables stop-turns", () => {
  test("kills an active turn, reports none, audits, and refuses non-writers", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);
    let killed = false;
    main.activeProcs.set(rec.tenantId, {
      kill: () => {
        killed = true;
      },
    });
    const stopped = await send(main, `${path}/stop-turns`, { method: "POST", token: alice.token });
    expect(stopped.status).toBe(200);
    expect(await jsonOf(stopped)).toEqual({ stopped: true });
    expect(killed).toBe(true);
    const auditTrue = auditEntries(main, "variable.stop_turns").find(
      (e) => e.target === `team:${rec.tenantId}` && e.detail === "stopped=true",
    );
    expect(auditTrue?.actor).toBe("alice");

    main.activeProcs.delete(rec.tenantId);
    const none = await send(main, `${path}/stop-turns`, { method: "POST", token: alice.token });
    expect(none.status).toBe(200);
    expect(await jsonOf(none)).toEqual({ stopped: false });
    expect(
      auditEntries(main, "variable.stop_turns").some(
        (e) => e.target === `team:${rec.tenantId}` && e.detail === "stopped=false",
      ),
    ).toBe(true);

    const shared = sharedTenant(main, uniq("team-stop"), ["alice"], "shared-stop");
    const nonWriter = await send(main, `${varsPath(shared.tenantId)}/stop-turns`, {
      method: "POST",
      token: alice.token,
    });
    expect(nonWriter.status).toBe(403);
    expect(
      auditEntries(main, "variable.write.refused").some(
        (e) => e.target === `team:${shared.tenantId}` && e.detail === "name=- reason=forbidden",
      ),
    ).toBe(true);
  });
});

describe("stage 3 admin variables console metadata and status", () => {
  test("admin metadata reads never return values; status carries sealed counts; non-admin 403 / bearer 401", async () => {
    const shared = sharedTenant(main, uniq("team-admin"), ["alice"], "shared-admin");
    main.variables.writeVariable({ scope: "platform", scopeId: "", name: "PLATFORM_PLAIN", value: "platform-plain-value", expectedVersion: 0, actor: "system" });
    main.variables.writeVariable({ scope: "platform", scopeId: "", name: "PLATFORM_SECRET", value: "platform-secret-value", expectedVersion: 0, actor: "system" });
    main.variables.writeVariable({ scope: "team", scopeId: shared.tenantId, name: "TEAM_PLAIN", value: "team-plain-value", expectedVersion: 0, actor: "system" });
    main.variables.writeVariable({ scope: "team", scopeId: shared.tenantId, name: "TEAM_SECRET", value: "team-secret-value", expectedVersion: 0, actor: "system" });

    const platformRead = await send(main, "/admin/variables/platform", { token: admin.token });
    expect(platformRead.status).toBe(200);
    const platformText = await platformRead.text();
    expect(platformText).not.toContain("platform-plain-value");
    expect(platformText).not.toContain("platform-secret-value");
    expect(platformText).not.toContain("valueBytes");
    const platformJson = JSON.parse(platformText) as { variables: Array<any> };
    const pPlain = platformJson.variables.find((v) => v.name === "PLATFORM_PLAIN");
    const pSecret = platformJson.variables.find((v) => v.name === "PLATFORM_SECRET");
    expect(pPlain.value).toBeUndefined();
    expect(pPlain).not.toHaveProperty("valueBytes");
    expect(pSecret.value).toBeUndefined();
    expect(pSecret).not.toHaveProperty("valueBytes");
    expect(pSecret.sizeBucket).toBe("< 256 B");
    expect(
      auditEntries(main, "variable.admin.read").some(
        (e) => e.actor === "root-admin" && e.target === "platform:" && (e.detail ?? "").includes("scope=platform"),
      ),
    ).toBe(true);

    // Single platform item metadata read: never values, audited with the safe name, 404 missing.
    const platformItemRead = await send(main, "/admin/variables/platform/PLATFORM_SECRET", { token: admin.token });
    expect(platformItemRead.status).toBe(200);
    const platformItemText = await platformItemRead.text();
    expect(platformItemText).not.toContain("platform-secret-value");
    expect(platformItemText).not.toContain("valueBytes");
    const platformItemJson = JSON.parse(platformItemText) as { variable: any };
    expect(platformItemJson.variable.name).toBe("PLATFORM_SECRET");
    expect(platformItemJson.variable.value).toBeUndefined();
    expect(platformItemJson.variable.sizeBucket).toBe("< 256 B");
    expect(
      auditEntries(main, "variable.admin.read").some(
        (e) => e.target === "platform:" && e.detail === "scope=platform name=PLATFORM_SECRET",
      ),
    ).toBe(true);
    const missingItem = await send(main, "/admin/variables/platform/NO_SUCH_VAR", { token: admin.token });
    expect(missingItem.status).toBe(404);

    const listRead = await send(main, `/admin/variables?tenant=${shared.tenantId}`, { token: admin.token });
    expect(listRead.status).toBe(200);
    const listText = await listRead.text();
    for (const value of ["platform-plain-value", "platform-secret-value", "team-plain-value", "team-secret-value"]) {
      expect(listText).not.toContain(value);
    }
    expect(listText).not.toContain("valueBytes");
    const listJson = JSON.parse(listText) as { variables: Array<any> };
    expect(listJson.variables.some((v) => v.name === "TEAM_SECRET" && v.scope === "team")).toBe(true);
    expect(listJson.variables.some((v) => v.name === "PLATFORM_SECRET" && v.scope === "platform")).toBe(true);
    expect(
      auditEntries(main, "variable.admin.read").some(
        (e) =>
          e.target === `team:${shared.tenantId}` &&
          (e.detail ?? "").includes(`tenant=${shared.tenantId}`) &&
          (e.detail ?? "").includes("count="),
      ),
    ).toBe(true);

    const missingTenant = await send(main, "/admin/variables?tenant=gw-does-not-exist", { token: admin.token });
    expect(missingTenant.status).toBe(404);

    // Scrub-sealed team listed in status; counts split; no values.
    main.variables.db
      .query(
        "INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at, sealed_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(shared.tenantId, "turn-1", "hermes", "[]", new Date().toISOString(), new Date().toISOString());
    const statusRes = await send(main, "/admin/variables/status", { token: admin.token });
    expect(statusRes.status).toBe(200);
    const statusText = await statusRes.text();
    expect(statusText).not.toContain("platform-secret-value");
    expect(statusText).not.toContain("team-secret-value");
    const statusJson = JSON.parse(statusText) as any;
    expect(statusJson.sealed).toHaveProperty("missing_version");
    expect(statusJson.sealed).toHaveProperty("auth_failed");
    expect(Array.isArray(statusJson.scrubSealedTeams)).toBe(true);
    expect(
      statusJson.scrubSealedTeams.some(
        (t: any) => t.tenantId === shared.tenantId && t.runtime === "hermes" && typeof t.sealedAt === "string",
      ),
    ).toBe(true);
    expect(Array.isArray(statusJson.processExposedVersions)).toBe(true);
    expect(typeof statusJson.installMismatch).toBe("boolean");
    expect(
      auditEntries(main, "variable.admin.read").some(
        (e) => e.target === "status:" && e.detail === "scope=status",
      ),
    ).toBe(true);

    // Non-admin session and bearer-key callers are refused.
    for (const path of [
      "/admin/variables/platform",
      "/admin/variables/platform/PLATFORM_SECRET",
      "/admin/variables/status",
      "/admin/variables",
    ]) {
      const nonAdmin = await send(main, path, { token: alice.token });
      expect(nonAdmin.status).toBe(403);
      // The central admin gate runs before route resolution: a bearer-only call has no
      // admin browser session and is 401 sign-in required.
      const bearer = await send(main, path, { bearer: "bearer-test-key" });
      expect(bearer.status).toBe(401);
    }
  });
});

describe("stage 3 variables leak scan and audit targets", () => {
  test("sentinel never appears in responses, import/export, audit, logs, or DB/WAL raw bytes", async () => {
    const gw = createGateway("leak");
    const st = gw.state;
    const user = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const path = varsPath(rec.tenantId);
    const sentinel = `S3CR3T-"quoted"-SENTINEL-${crypto.randomUUID()}`;
    const escaped = JSON.stringify(sentinel).slice(1, -1);

    const logs: string[] = [];
    const orig = { log: console.log, warn: console.warn, error: console.error };
    console.log = (...args: unknown[]) => {
      logs.push(args.map((a) => String(a)).join(" "));
    };
    console.warn = (...args: unknown[]) => {
      logs.push(args.map((a) => String(a)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      logs.push(args.map((a) => String(a)).join(" "));
    };
    const bodies: string[] = [];
    const readText = async (res: Response) => {
      const text = await res.text();
      bodies.push(text);
      return text;
    };
    try {
      const created = await send(st, `${path}/LEAK_SECRET`, {
        method: "PUT",
        token: user.token,
        body: { kind: "secret", value: sentinel, expectedVersion: 0 },
      });
      expect(created.status).toBe(200);
      await readText(created);

      const listed = await send(st, path, { token: user.token });
      await readText(listed);
      const exported = await send(st, `${path}/export`, { token: user.token });
      await readText(exported);
      const dryImport = await send(st, `${path}/import`, {
        method: "POST",
        token: user.token,
        body: { text: `ANOTHER_KEY=${sentinel}\nLEAK_SECRET=${sentinel}`, dryRun: true },
      });
      await readText(dryImport);

      const replaced = await send(st, `${path}/LEAK_SECRET`, {
        method: "PUT",
        token: user.token,
        body: { kind: "secret", value: `prefix-${sentinel}`, expectedVersion: 1 },
      });
      expect(replaced.status).toBe(200);
      await readText(replaced);

      const stopped = await send(st, `${path}/stop-turns`, { method: "POST", token: user.token });
      await readText(stopped);

      const deleted = await send(st, `${path}/LEAK_SECRET?version=2`, {
        method: "DELETE",
        token: user.token,
      });
      expect(deleted.status).toBe(200);
      await readText(deleted);
    } finally {
      console.log = orig.log;
      console.warn = orig.warn;
      console.error = orig.error;
    }

    const auditText = JSON.stringify(st.audit.list(1000));
    const joinedLogs = logs.join("\n");
    const joinedBodies = bodies.join("\n");
    for (const form of [sentinel, escaped]) {
      expect(joinedBodies).not.toContain(form);
      expect(auditText).not.toContain(form);
      expect(joinedLogs).not.toContain(form);
    }

    closeState(st);
    expect(existsSync(join(gw.dataDir, "tenants", "registry.db"))).toBe(true);
    expect(existsSync(join(gw.dataDir, "tenants", "audit.db"))).toBe(true);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(gw.dataDir);
    expect(files.some((f) => f.endsWith("registry.db"))).toBe(true);
    expect(files.some((f) => f.endsWith("audit.db"))).toBe(true);
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const form of [sentinel, escaped]) {
        expect(bytes.indexOf(Buffer.from(form, "utf8"))).toBe(-1);
      }
    }
  });

  test("invalid path/platform names are never echoed into refusal audits or DB files", async () => {
    const gw = createGateway("invalid-name-leak");
    const st = gw.state;
    const owner = addUser(st, "sentinel-owner");
    const admin = addUser(st, "sentinel-admin", "admin", "admin-password-1");
    const rec = personalTenant(st, "sentinel-owner");
    const sentinel = `sk-live-sentinel-"${crypto.randomUUID()}"`;
    const escaped = JSON.stringify(sentinel).slice(1, -1);
    const invalidName = `API_KEY=${sentinel}`;

    const pathRes = await send(st, `${varsPath(rec.tenantId)}/${encodeURIComponent(invalidName)}`, {
      method: "PUT",
      token: owner.token,
      body: { value: "ignored-value", expectedVersion: 0 },
    });
    expect(pathRes.status).toBe(400);
    const pathJson = await jsonOf(pathRes);
    expect(pathJson.code).toBe("format");
    expect(
      auditEntries(st, "variable.write.refused").some(
        (e) => e.target === `team:${rec.tenantId}` && e.detail === "name=- reason=format",
      ),
    ).toBe(true);

    const platformRes = await send(st, `/admin/variables/platform/${encodeURIComponent(invalidName)}`, {
      method: "PUT",
      token: admin.token,
      adminPassword: "admin-password-1",
      body: { value: "ignored-value", expectedVersion: 0 },
    });
    expect(platformRes.status).toBe(400);
    const platformJson = await jsonOf(platformRes);
    expect(platformJson.code).toBe("format");
    expect(
      auditEntries(st, "variable.write.refused").some(
        (e) => e.target === "platform:" && e.detail === "name=- reason=format",
      ),
    ).toBe(true);

    const auditText = JSON.stringify(auditEntries(st));
    const bodies = JSON.stringify([pathJson, platformJson]);
    for (const form of [sentinel, escaped]) {
      expect(auditText).not.toContain(form);
      expect(bodies).not.toContain(form);
    }

    closeState(st);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(gw.dataDir);
    const targets = files.filter((f) => /(audit|registry)\.db(-wal|-shm)?$/.test(f));
    expect(targets.some((f) => f.endsWith("audit.db") || f.endsWith("audit.db-wal"))).toBe(true);
    expect(targets.some((f) => f.endsWith("registry.db") || f.endsWith("registry.db-wal"))).toBe(true);
    for (const file of targets) {
      const bytes = readFileSync(file);
      for (const form of [sentinel, escaped]) {
        expect(bytes.indexOf(Buffer.from(form, "utf8"))).toBe(-1);
      }
    }
  });

  test("audit events carry scope targets and names/versions/counts only", async () => {
    const rec = personalTenant(main, "alice");
    const path = varsPath(rec.tenantId);
    const values = ["audit-plain-value-1", "audit-plain-value-2", "audit-kind-secret", "audit-import-value"];

    expect((await send(main, `${path}/AUDIT_PLAIN`, { method: "PUT", token: alice.token, body: { value: values[0], expectedVersion: 0 } })).status).toBe(200);
    expect((await send(main, `${path}/AUDIT_PLAIN`, { method: "PUT", token: alice.token, body: { value: values[1], expectedVersion: 1 } })).status).toBe(200);
    expect((await send(main, `${path}/AUDIT_PLAIN`, { method: "PUT", token: alice.token, body: { kind: "secret", value: values[2], expectedVersion: 2 } })).status).toBe(200);
    expect((await send(main, `${path}/AUDIT_PLAIN?version=3`, { method: "DELETE", token: alice.token })).status).toBe(200);
    expect((await send(main, `${path}/PATH`, { method: "PUT", token: alice.token, body: { value: "reserved-value", expectedVersion: 0 } })).status).toBe(400);
    expect((await send(main, `${path}/import`, { method: "POST", token: alice.token, body: { text: `IMPORTED_PLAIN=${values[3]}`, dryRun: false, expectedVersions: { IMPORTED_PLAIN: 0 } } })).status).toBe(200);
    expect((await send(main, `${path}/export`, { token: alice.token })).status).toBe(200);
    expect((await send(main, `${path}/stop-turns`, { method: "POST", token: alice.token })).status).toBe(200);
    expect((await send(main, "/admin/variables/platform", { token: admin.token })).status).toBe(200);

    const all = auditEntries(main);
    const teamEntries = all.filter((e) => e.target === `team:${rec.tenantId}`);
    const actions = new Set(teamEntries.map((e) => e.action));
    for (const action of [
      "variable.create",
      "variable.replace",
      "variable.kind.change",
      "variable.delete",
      "variable.write.refused",
      "variable.import",
      "variable.export",
      "variable.stop_turns",
    ]) {
      expect(actions.has(action)).toBe(true);
    }
    const create = teamEntries.find((e) => e.action === "variable.create" && e.detail?.startsWith("name=AUDIT_PLAIN "));
    expect(create?.detail).toBe("name=AUDIT_PLAIN version=1");
    const replace = teamEntries.find((e) => e.action === "variable.replace" && e.detail?.startsWith("name=AUDIT_PLAIN "));
    expect(replace?.detail).toBe("name=AUDIT_PLAIN version=2");
    const kindChange = teamEntries.find((e) => e.action === "variable.kind.change");
    expect(kindChange?.detail).toBe("name=AUDIT_PLAIN version=3");
    const del = teamEntries.find((e) => e.action === "variable.delete");
    expect(del?.detail).toBe("name=AUDIT_PLAIN version=3");
    const refused = teamEntries.find((e) => e.action === "variable.write.refused");
    expect(refused?.detail).toBe("name=- reason=reserved");
    const imported = teamEntries.find((e) => e.action === "variable.import");
    expect(imported?.detail).toBe("name=IMPORTED_PLAIN version=1");
    const exported = teamEntries.find((e) => e.action === "variable.export");
    expect(exported?.detail).toContain("count=");
    const stopped = teamEntries.find((e) => e.action === "variable.stop_turns");
    expect(stopped?.detail).toBe("stopped=false");
    const adminRead = all.find((e) => e.action === "variable.admin.read" && e.target === "platform:");
    expect(adminRead?.detail).toContain("scope=platform");
    const teamAuditText = JSON.stringify(teamEntries);
    for (const value of values) {
      expect(teamAuditText).not.toContain(value);
      expect(JSON.stringify(adminRead ?? {})).not.toContain(value);
    }
  });
});

describe("stage 3 variables rate limits", () => {
  test("31st write/min, 6th import/min, 11th stop-turns/min return 429", async () => {
    const gw = createGateway("rate-limits");
    const st = gw.state;
    const user = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const path = varsPath(rec.tenantId);

    for (let i = 1; i <= 30; i++) {
      const res = await send(st, `${path}/LIMIT_${String(i).padStart(3, "0")}`, {
        method: "PUT",
        token: user.token,
        body: { value: "v", expectedVersion: 0 },
      });
      expect(res.status).toBe(200);
    }
    const writeLimited = await send(st, `${path}/LIMIT_031`, {
      method: "PUT",
      token: user.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(writeLimited.status).toBe(429);
    expect((await jsonOf(writeLimited)).code).toBe("rate_limited");

    for (let i = 1; i <= 5; i++) {
      const res = await send(st, `${path}/import`, {
        method: "POST",
        token: user.token,
        body: { text: "RATE_IMPORT=ok", dryRun: true },
      });
      expect(res.status).toBe(200);
    }
    const importLimited = await send(st, `${path}/import`, {
      method: "POST",
      token: user.token,
      body: { text: "RATE_IMPORT=ok", dryRun: true },
    });
    expect(importLimited.status).toBe(429);
    expect((await jsonOf(importLimited)).code).toBe("rate_limited");

    for (let i = 1; i <= 10; i++) {
      const res = await send(st, `${path}/stop-turns`, { method: "POST", token: user.token });
      expect(res.status).toBe(200);
    }
    const stopLimited = await send(st, `${path}/stop-turns`, { method: "POST", token: user.token });
    expect(stopLimited.status).toBe(429);
    expect((await jsonOf(stopLimited)).code).toBe("rate_limited");
    closeState(st);
  });
});
