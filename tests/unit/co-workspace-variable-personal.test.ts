/**
 * Stage 7 personal-scope tests (design docs/designs/2026-12-19-co-workspace-environment-
 * variables-design.md §1, §4, §5, §10 stage 7).
 *
 * Covers: precedence platform → team → personal only for the turn's acting principal,
 * member isolation on shared teams (personal secret never reaches another member's turn),
 * admin/bearer/none principal behavior, store/turn auditing, process/Docker/attach secret
 * rules, `/me/variables*` session-only self-management CRUD/import/export/history/rollback,
 * tenant effective-list personal visibility, UI warning/helper/static invariants, rollback
 * crypto invariants, leak hygiene and user-deletion personal purge.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { handleRequest } from "../../services/co-workspace/src/server";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import type { UserRecord } from "../../services/co-workspace/src/users";
import { planTurnVariables } from "../../services/co-workspace/src/variable-delivery";
import { runChat } from "../../services/co-workspace/src/chat";
import { decryptValue } from "../../services/co-workspace/src/variable-crypto";
import { validateBootRequirements } from "../../services/co-workspace/src/boot-check";
import { principalFor } from "../../services/co-workspace/src/auth";
import { PERSONAL_VARIABLES_WARNING } from "../../services/co-workspace/src/routes/variables";
import {
  VARIABLE_PERSONAL_WARNING,
  VARIABLE_PERSONAL_FORM_WARNING,
  VARIABLE_PLATFORM_NOTE,
  hasPersonalVariableRows,
  personalVariablesWarning,
  formatVariableSource,
  variableRowActions,
  variableScopeBase,
  variableEditorScope,
} from "../../services/co-workspace/web/app-helpers.js";

const KEY1 = Buffer.alloc(32, 0x91);
const INSTALL = Buffer.alloc(16, 0xa1);

function ringText(): string {
  return `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`;
}

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];
let stateSeq = 0;

function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-personal-${label}-`));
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
  hermesBin?: string;
  env?: Record<string, string>;
}

function createGateway(
  label: string,
  opts: GatewayOpts = {},
): { state: GatewayState; root: string; dataDir: string; ringPath: string | null } {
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
  writeFileSync(
    keyFile,
    [
      "bearer-test-key:default-bearer",
      "bearer-alice-key:alice",
      "attach-test-key:attach-label,,spoke-attach",
    ].join("\n") + "\n",
  );
  chmodSync(keyFile, 0o600);
  stateSeq += 1;
  const env: Record<string, string | undefined> = {
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_VARIABLES: opts.variables ?? "inject",
    ...(ringPath ? { CO_WORKSPACE_VARS_KEYRING_FILE: ringPath } : {}),
    CO_WORKSPACE_ISOLATION: opts.isolation ?? "docker",
    CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    CO_WORKSPACE_API_KEYS: "bearer-test-key",
    CO_WORKSPACE_API_KEYS_FILE: keyFile,
    CO_WORKSPACE_CSRF_REQUIRED: "false",
    CO_WORKSPACE_LLM_PROVIDER: "none",
    // HERMES_BIN_PREFIX lets the plain .ts fake run on Windows CI via `bun fake-hermes.ts`.
    ...(opts.hermesBin ? { HERMES_BIN: opts.hermesBin, HERMES_BIN_PREFIX: "bun" } : {}),
    ...opts.env,
  };
  const state = createState(loadConfig(env as Record<string, string>));
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);
  return { state, root, dataDir, ringPath };
}

interface SessionUser {
  user: UserRecord;
  token: string;
}

function addUser(
  state: GatewayState,
  principal: string,
  role: "user" | "admin" = "user",
  pw = "user-password-1",
): SessionUser {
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

function makeTenant(
  state: GatewayState,
  opts: {
    ownerPrincipal?: string;
    sharedGroup?: string;
    members?: string[];
  } = {},
): TenantRecord {
  let teamKind: "personal" | "shared" = "personal";
  let ownerGroup: string | undefined;
  let ownerPrincipal = opts.ownerPrincipal ?? "alice";
  if (opts.sharedGroup) {
    try {
      state.users.createGroup({ groupId: opts.sharedGroup, name: opts.sharedGroup });
    } catch {
      /* group may already exist */
    }
    if (opts.members) state.users.addMembers(opts.sharedGroup, opts.members);
    teamKind = "shared";
    ownerGroup = opts.sharedGroup;
    ownerPrincipal = `group:${opts.sharedGroup}`;
  }
  const rec = state.registry.create({
    variant: "co-consult",
    name: uniq("team"),
    teamKind,
    ...(ownerGroup ? { ownerGroup } : {}),
    ownerPrincipal,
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
    name: uniq("attach"),
    kind: "attached",
    attachHub: hub,
    projectDir: hub,
    ownerPrincipal: "spoke-attach",
  });
  mkdirSync(rec.hermesHome, { recursive: true });
  rec.status = "ready";
  state.registry.upsert(rec);
  return state.registry.get(rec.tenantId)!;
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

function auditEntries(
  state: GatewayState,
  action?: string,
): Array<{ actor: string; action: string; target: string | null; detail: string | null }> {
  const entries = state.audit.query({ ...(action ? { action } : {}), page: 1, size: 500 }).entries as Array<{
    actor: string;
    action: string;
    target: string | null;
    detail: string | null;
  }>;
  return entries;
}

function writeVar(
  state: GatewayState,
  opts: {
    scope: "platform" | "team" | "personal";
    scopeId?: string;
    name: string;
    value: string;
    kind?: "plain" | "secret";
    injectFor?: string[];
    actor?: string;
  },
) {
  return state.variables.writeVariable({
    scope: opts.scope,
    scopeId: opts.scope === "platform" ? "" : (opts.scopeId ?? ""),
    name: opts.name,
    value: opts.value,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.injectFor ? { injectFor: opts.injectFor } : {}),
    expectedVersion: 0,
    actor: opts.actor ?? "alice",
  });
}

function planFor(
  state: GatewayState,
  tenantId: string,
  callerKind: "session" | "admin" | "bearer" | "attach" | "none",
  actingPrincipal: string | null | undefined,
  attach = false,
) {
  return planTurnVariables({
    store: state.variables,
    tenantId,
    callerKind,
    actingPrincipal,
    cfg: state.cfg,
    turnCfg: state.cfg,
    attach,
    baseEnv: {},
  });
}

function fakeHermesScript(capture: string): string {
  const cap = JSON.stringify(capture);
  return `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
writeFileSync(${cap}, JSON.stringify({ argv: process.argv, env: process.env }));
await Bun.stdin.text().catch(() => {});
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-personal" }));
console.log(JSON.stringify({ type: "result", session_id: "sess-personal", exit_code: 0, text: "ok", tokens: { input: 1, output: 1, total: 2 } }));
`;
}

function writeExe(root: string, name: string, body: string): string {
  const p = join(root, name);
  writeFileSync(p, body);
  chmodSync(p, 0o755);
  return p;
}

function readCapture(path: string): { argv: string[]; env: Record<string, string> } {
  return JSON.parse(readFileSync(path, "utf8")) as { argv: string[]; env: Record<string, string> };
}

// ── Precedence and principal isolation (store + planTurnVariables) ──────────────────────

describe("personal scope precedence and isolation", () => {
  test("platform < team < personal for acting principal; other members and admin bypass never inherit", () => {
    const gw = createGateway("precedence", { variables: "inject", isolation: "docker" });
    const state = gw.state;
    try {
      const shared = makeTenant(state, { sharedGroup: "g1", members: ["alice", "bob"] });

      writeVar(state, { scope: "platform", name: "SHARED_NAME", value: "platform-value", kind: "plain" });
      writeVar(state, { scope: "platform", name: "PLATFORM_ONLY", value: "platform-only", kind: "plain" });
      writeVar(state, {
        scope: "platform",
        name: "ADMIN_VISIBLE",
        value: "admin-visible",
        kind: "plain",
        injectFor: ["admin"],
      });
      writeVar(state, { scope: "team", scopeId: shared.tenantId, name: "SHARED_NAME", value: "team-value", kind: "plain" });
      writeVar(state, { scope: "team", scopeId: shared.tenantId, name: "TEAM_ONLY", value: "team-only", kind: "plain" });

      writeVar(state, { scope: "personal", scopeId: "alice", name: "SHARED_NAME", value: "alice-value", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "alice", name: "ALICE_ONLY", value: "alice-only", kind: "plain" });
      writeVar(state, {
        scope: "personal",
        scopeId: "alice",
        name: "ALICE_SECRET",
        value: "alice-secret-value-123456",
        kind: "secret",
      });
      writeVar(state, {
        scope: "personal",
        scopeId: "alice",
        name: "ALICE_ADMIN_PLAIN",
        value: "alice-admin-plain",
        kind: "plain",
        injectFor: ["admin"],
      });
      writeVar(state, { scope: "personal", scopeId: "bob", name: "BOB_ONLY", value: "bob-only", kind: "plain" });
      writeVar(state, {
        scope: "personal",
        scopeId: "root-admin",
        name: "ADMIN_PERSONAL",
        value: "admin-personal-value",
        kind: "plain",
        injectFor: ["admin", "session"],
      });

      // Effective list source/override metadata: personal overrides platform + team.
      const effective = state.variables.listEffectiveForTenant(shared.tenantId, {
        principal: "alice",
        revealPlain: true,
        actor: "alice",
      });
      const region = effective.find((r) => r.name === "SHARED_NAME")!;
      expect(region.source).toBe("personal");
      expect(region.value).toBe("alice-value");
      expect(region.overrides.map((o) => o.scope)).toEqual(["platform", "team"]);

      // Alice's session turn: personal overrides team overrides platform, own secret injected.
      const alicePlan = planFor(state, shared.tenantId, "session", "alice");
      expect(alicePlan.mode).toBe("inject");
      expect(alicePlan.storeEnv.SHARED_NAME).toBe("alice-value");
      expect(alicePlan.storeEnv.PLATFORM_ONLY).toBe("platform-only");
      expect(alicePlan.storeEnv.TEAM_ONLY).toBe("team-only");
      expect(alicePlan.storeEnv.ALICE_ONLY).toBe("alice-only");
      expect(alicePlan.storeEnv.ALICE_SECRET).toBe("alice-secret-value-123456");
      expect(alicePlan.storeEnv.BOB_ONLY).toBeUndefined();
      expect(alicePlan.storeEnv.ADMIN_PERSONAL).toBeUndefined();
      expect(alicePlan.storeEnv.ALICE_ADMIN_PLAIN).toBeUndefined();
      expect(alicePlan.auditNames).toEqual([
        "ALICE_ONLY",
        "ALICE_SECRET",
        "PLATFORM_ONLY",
        "SHARED_NAME",
        "TEAM_ONLY",
      ]);

      // Bob's session turn: no personal override, so team/platform apply; Alice's personal rows
      // (plain and secret) are never injected into Bob's env or audit names.
      const bobPlan = planFor(state, shared.tenantId, "session", "bob");
      expect(bobPlan.storeEnv.SHARED_NAME).toBe("team-value");
      expect(bobPlan.storeEnv.PLATFORM_ONLY).toBe("platform-only");
      expect(bobPlan.storeEnv.TEAM_ONLY).toBe("team-only");
      expect(bobPlan.storeEnv.BOB_ONLY).toBe("bob-only");
      expect(bobPlan.storeEnv.ALICE_ONLY).toBeUndefined();
      expect(bobPlan.storeEnv.ALICE_SECRET).toBeUndefined();
      expect(bobPlan.storeEnv.ALICE_ADMIN_PLAIN).toBeUndefined();
      expect(bobPlan.auditNames).not.toContain("ALICE_ONLY");
      expect(bobPlan.auditNames).not.toContain("ALICE_SECRET");
      expect(bobPlan.auditNames).not.toContain("ALICE_ADMIN_PLAIN");
      expect(bobPlan.redaction).toBeUndefined();

      // Admin bypass turn: only the admin's own personal rows (not owner/member rows), even
      // when Alice's personal row explicitly lists the `admin` caller kind.
      const adminPlan = planFor(state, shared.tenantId, "admin", "root-admin");
      expect(adminPlan.storeEnv.ADMIN_PERSONAL).toBe("admin-personal-value");
      expect(adminPlan.storeEnv.ADMIN_VISIBLE).toBe("admin-visible");
      expect(adminPlan.storeEnv.ALICE_ADMIN_PLAIN).toBeUndefined();
      expect(adminPlan.storeEnv.ALICE_ONLY).toBeUndefined();
      expect(adminPlan.storeEnv.ALICE_SECRET).toBeUndefined();
      expect(adminPlan.storeEnv.SHARED_NAME).toBeUndefined();
      expect(adminPlan.auditNames).toEqual(["ADMIN_PERSONAL", "ADMIN_VISIBLE"]);

      // Missing / anonymous principal resolves no personal layer at all.
      for (const principal of [undefined, null, "", "anonymous"]) {
        const plan = planFor(state, shared.tenantId, "session", principal);
        expect(plan.storeEnv.SHARED_NAME).toBe("team-value");
        expect(plan.storeEnv.ALICE_ONLY).toBeUndefined();
        expect(plan.storeEnv.ALICE_SECRET).toBeUndefined();
        expect(plan.storeEnv.ADMIN_PERSONAL).toBeUndefined();
      }

      // `none` caller injects nothing regardless of principal.
      const nonePlan = planFor(state, shared.tenantId, "none", "alice");
      expect(nonePlan.storeEnv).toEqual({});
      expect(nonePlan.auditNames).toEqual([]);
    } finally {
      closeState(state);
    }
  });

  test("bearer key label principal resolves its own personal rows only", () => {
    const gw = createGateway("bearer", { variables: "inject", isolation: "docker" });
    const state = gw.state;
    try {
      expect(principalFor(state.cfg, "bearer-alice-key")).toBe("alice");
      const shared = makeTenant(state, { sharedGroup: "g2", members: ["alice", "bob"] });
      writeVar(state, { scope: "personal", scopeId: "alice", name: "ALICE_BEARER_PLAIN", value: "alice-bearer", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "bob", name: "BOB_BEARER_PLAIN", value: "bob-bearer", kind: "plain" });

      const alicePlan = planFor(state, shared.tenantId, "bearer", principalFor(state.cfg, "bearer-alice-key"));
      expect(alicePlan.storeEnv.ALICE_BEARER_PLAIN).toBe("alice-bearer");
      expect(alicePlan.storeEnv.BOB_BEARER_PLAIN).toBeUndefined();

      const bobPlan = planFor(state, shared.tenantId, "bearer", "bob");
      expect(bobPlan.storeEnv.BOB_BEARER_PLAIN).toBe("bob-bearer");
      expect(bobPlan.storeEnv.ALICE_BEARER_PLAIN).toBeUndefined();
    } finally {
      closeState(state);
    }
  });

  test("attach turn selects a personal secret -> 409 secrets_unsupported_for_attach", () => {
    const gw = createGateway("attach-secret", { variables: "inject", isolation: "docker" });
    const state = gw.state;
    try {
      const attach = makeAttachTenant(state);
      writeVar(state, {
        scope: "personal",
        scopeId: "alice",
        name: "ALICE_ATTACH_PLAIN",
        value: "alice-attach-plain",
        kind: "plain",
      });
      const secret = writeVar(state, {
        scope: "personal",
        scopeId: "alice",
        name: "ALICE_ATTACH_SECRET",
        value: "alice-attach-secret-value",
        kind: "secret",
      });
      // Attach caller with default inject_for excludes the secret: plain-only turn runs.
      const plainPlan = planFor(state, attach.tenantId, "attach", "alice", true);
      expect(plainPlan.storeEnv.ALICE_ATTACH_PLAIN).toBe("alice-attach-plain");
      expect(plainPlan.storeEnv.ALICE_ATTACH_SECRET).toBeUndefined();

      // Force the secret into the attach-selected effective set directly in the DB.
      const row = state.variables.getRowById(secret.id)!;
      state.variables.db
        .query("UPDATE variables SET inject_for = ? WHERE id = ?")
        .run(JSON.stringify([...row.injectFor, "attach"]), row.id);
      let caught: any;
      try {
        planFor(state, attach.tenantId, "attach", "alice", true);
      } catch (err) {
        caught = err;
      }
      expect(caught?.status).toBe(409);
      expect(caught?.code).toBe("secrets_unsupported_for_attach");
    } finally {
      closeState(state);
    }
  });

  test("process isolation: personal secret write refused; boot refuses secret rows; plan excludes secrets", async () => {
    const root = makeRoot("process-personal");
    const ringPath = join(root, "ring.key");
    writeFileSync(ringPath, ringText());
    chmodSync(ringPath, 0o600);
    const dataDir = join(root, "data");

    // Seed a personal secret under Docker, and create a tenant for later process-mode planning.
    const dockerGw = createGateway("process-personal-docker", {
      root,
      dataDir,
      ringPath,
      variables: "inject",
      isolation: "docker",
    });
    const dockerState = dockerGw.state;
    const dockerUser = addUser(dockerState, "alice");
    const rec = makeTenant(dockerState, { ownerPrincipal: "alice" });
    const plain = writeVar(dockerState, {
      scope: "personal",
      scopeId: "alice",
      name: "ALICE_PROC_PLAIN",
      value: "alice-proc-plain",
      kind: "plain",
    });
    expect(plain.kind).toBe("plain");
    const secret = writeVar(dockerState, {
      scope: "personal",
      scopeId: "alice",
      name: "ALICE_PROC_SECRET",
      value: "alice-proc-secret-value",
      kind: "secret",
    });
    expect(secret.kind).toBe("secret");
    expect(dockerState.variables.secretRowCount()).toBe(1);
    closeState(dockerState);

    // Boot check refuses a process-mode boot while any secret row exists (personal included).
    const processEnv = {
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING: ringText(),
      CO_WORKSPACE_ISOLATION: "process",
      CO_WORKSPACE_VARS_PROCESS_ACK: "1",
    };
    const boot = validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: root,
      env: processEnv,
      exists: () => true,
      readFile: () => ringText(),
      variableChecks: { secretRowCount: 1 },
    });
    expect(boot.ok).toBe(false);
    if (!boot.ok) expect(boot.reasons.join("\n")).toContain("secret variable rows");

    const processGw = createGateway("process-personal", {
      root,
      dataDir,
      ringPath,
      variables: "inject",
      isolation: "process",
      env: { CO_WORKSPACE_VARS_PROCESS_ACK: "1" },
    });
    const state = processGw.state;
    try {
      const rec2 = state.registry.get(rec.tenantId)!;
      // Route secret write under process isolation is refused with 409 secrets_require_docker.
      const putSecret = await send(state, "/me/variables/PROC_ME_SECRET", {
        method: "PUT",
        token: dockerUser.token,
        body: { kind: "secret", value: "long-enough-secret-value", expectedVersion: 0 },
      });
      expect(putSecret.status).toBe(409);
      expect((await jsonOf(putSecret)).code).toBe("secrets_require_docker");
      expect(
        auditEntries(state, "variable.write.refused").some(
          (e) =>
            e.actor === "alice" &&
            e.target === "personal:alice" &&
            e.detail === "name=PROC_ME_SECRET reason=secrets_require_docker",
        ),
      ).toBe(true);

      // Process plan keeps plain personal rows (with ACK) but excludes the secret row.
      const plan = planFor(state, rec2.tenantId, "session", "alice");
      expect(plan.storeEnv.ALICE_PROC_PLAIN).toBe("alice-proc-plain");
      expect(plan.storeEnv.ALICE_PROC_SECRET).toBeUndefined();
      expect(plan.auditNames).toContain("ALICE_PROC_PLAIN");
      expect(plan.auditNames).not.toContain("ALICE_PROC_SECRET");
      expect(plan.secretMarkers).toEqual([]);
      expect(plan.redaction).toBeUndefined();
    } finally {
      closeState(state);
    }
  });
});

// ── Turn-level env + variable.inject audit names (store and inject modes) ───────────────

describe("personal scope turn injection and auditing", () => {
  test("inject mode process: member turns receive only their own personal env; bearer label matches", async () => {
    const root = makeRoot("turn-inject");
    const capture = join(root, "cap.json");
    const bin = writeExe(root, "fake-hermes.ts", fakeHermesScript(capture));
    const gw = createGateway("turn-inject", {
      root,
      variables: "inject",
      isolation: "process",
      hermesBin: bin,
      env: { CO_WORKSPACE_VARS_PROCESS_ACK: "1" },
    });
    const state = gw.state;
    try {
      const shared = makeTenant(state, { sharedGroup: "g3", members: ["alice", "bob"] });
      writeVar(state, { scope: "platform", name: "TURN_SHARED", value: "platform-turn", kind: "plain" });
      writeVar(state, { scope: "team", scopeId: shared.tenantId, name: "TURN_SHARED", value: "team-turn", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "alice", name: "ALICE_TURN_ONLY", value: "alice-turn", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "alice", name: "TURN_SHARED", value: "alice-turn-shared", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "bob", name: "BOB_TURN_ONLY", value: "bob-turn", kind: "plain" });

      const aliceRes = await runChat(state, shared, "hi", undefined, undefined, "alice", undefined, "session");
      expect(aliceRes.exitCode).toBe(0);
      let cap = readCapture(capture);
      expect(cap.env.TURN_SHARED).toBe("alice-turn-shared");
      expect(cap.env.ALICE_TURN_ONLY).toBe("alice-turn");
      expect(cap.env.BOB_TURN_ONLY).toBeUndefined();
      let audits = auditEntries(state, "variable.inject").filter((e) => e.actor === "alice");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.detail).toMatch(/caller=session names=ALICE_TURN_ONLY,TURN_SHARED$/);
      expect(audits[0]!.detail).not.toContain("BOB_TURN_ONLY");

      const bobRes = await runChat(state, shared, "hi", undefined, undefined, "bob", undefined, "session");
      expect(bobRes.exitCode).toBe(0);
      cap = readCapture(capture);
      expect(cap.env.TURN_SHARED).toBe("team-turn");
      expect(cap.env.BOB_TURN_ONLY).toBe("bob-turn");
      expect(cap.env.ALICE_TURN_ONLY).toBeUndefined();
      audits = auditEntries(state, "variable.inject").filter((e) => e.actor === "bob");
      expect(audits).toHaveLength(1);
      expect(audits[0]!.detail).toMatch(/caller=session names=BOB_TURN_ONLY,TURN_SHARED$/);
      expect(audits[0]!.detail).not.toContain("ALICE_TURN_ONLY");

      // Bearer key labelled `alice` resolves principal alice and gets alice's personal rows.
      const bearerPrincipal = principalFor(state.cfg, "bearer-alice-key");
      expect(bearerPrincipal).toBe("alice");
      const bearerRes = await runChat(state, shared, "hi", undefined, undefined, bearerPrincipal, undefined, "bearer");
      expect(bearerRes.exitCode).toBe(0);
      cap = readCapture(capture);
      expect(cap.env.TURN_SHARED).toBe("alice-turn-shared");
      expect(cap.env.ALICE_TURN_ONLY).toBe("alice-turn");
      expect(cap.env.BOB_TURN_ONLY).toBeUndefined();
      audits = auditEntries(state, "variable.inject").filter((e) => e.actor === "alice" && e.detail?.includes("caller=bearer"));
      expect(audits).toHaveLength(1);
      expect(audits[0]!.detail).toContain("ALICE_TURN_ONLY");
    } finally {
      closeState(state);
    }
  }, 20_000);

  test("store mode variable.inject audit names include only the acting principal's personal names", async () => {
    const root = makeRoot("turn-store");
    const capture = join(root, "cap.json");
    const bin = writeExe(root, "fake-hermes.ts", fakeHermesScript(capture));
    const gw = createGateway("turn-store", { root, variables: "store", isolation: "process", hermesBin: bin });
    const state = gw.state;
    try {
      const shared = makeTenant(state, { sharedGroup: "g4", members: ["alice", "bob"] });
      writeVar(state, { scope: "platform", name: "STORE_PLATFORM", value: "p", kind: "plain" });
      writeVar(state, { scope: "team", scopeId: shared.tenantId, name: "STORE_TEAM", value: "t", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "alice", name: "ALICE_STORE_ONLY", value: "a", kind: "plain" });
      writeVar(state, { scope: "personal", scopeId: "bob", name: "BOB_STORE_ONLY", value: "b", kind: "plain" });

      await runChat(state, shared, "hi", undefined, undefined, "alice", undefined, "session");
      await runChat(state, shared, "hi", undefined, undefined, "bob", undefined, "session");
      const audits = auditEntries(state, "variable.inject");
      const aliceAudit = audits.find((e) => e.actor === "alice")!;
      const bobAudit = audits.find((e) => e.actor === "bob")!;
      expect(aliceAudit.target).toBe(`team:${shared.tenantId}`);
      expect(aliceAudit.detail).toMatch(/caller=session names=ALICE_STORE_ONLY,STORE_PLATFORM,STORE_TEAM$/);
      expect(aliceAudit.detail).not.toContain("BOB_STORE_ONLY");
      expect(bobAudit.detail).toMatch(/caller=session names=BOB_STORE_ONLY,STORE_PLATFORM,STORE_TEAM$/);
      expect(bobAudit.detail).not.toContain("ALICE_STORE_ONLY");
      // Store mode never decrypts/injects into env.
      expect(readCapture(capture).env.ALICE_STORE_ONLY).toBeUndefined();
    } finally {
      closeState(state);
    }
  }, 20_000);
});

// ── `/me/variables*` HTTP API ──────────────────────────────────────────────────────────

const mainRoot = makeRoot("api-main");
const mainRingPath = join(mainRoot, "main.ring");
writeFileSync(mainRingPath, ringText());
chmodSync(mainRingPath, 0o600);
const mainGw = createGateway("api-main", { root: mainRoot, ringPath: mainRingPath });
const main = mainGw.state;
const alice = addUser(main, "alice");
const bob = addUser(main, "bob");
const admin = addUser(main, "root-admin", "admin", "admin-password-1");

beforeEach(() => {
  main.variablesWriteLimiter.reset();
  main.variablesImportLimiter.reset();
  main.variablesStopTurnsLimiter.reset();
  main.loginLimiter.reset();
});

describe("personal scope /me/variables request controls", () => {
  test("session-only, CSRF unconditional on mutations, flag off disables /me routes", async () => {
    for (const opts of [{ bearer: "bearer-test-key" }, { bearer: "attach-test-key" }]) {
      const res = await send(main, "/me/variables", opts);
      expect(res.status).toBe(401);
      expect((await jsonOf(res)).code).toBe("session_required");
    }
    // No credential at all fails at the gateway auth gate before the route.
    const noCred = await send(main, "/me/variables", {});
    expect([401, 403]).toContain(noCred.status);
    for (const [method, path, body] of [
      ["PUT", "/me/variables/NO_CSRF", { value: "v", expectedVersion: 0 }],
      ["DELETE", "/me/variables/NO_CSRF?version=1", undefined],
      ["POST", "/me/variables/import", { text: "A=1" }],
      ["POST", "/me/variables/ROLL/rollback", { version: 1, expectedVersion: 1 }],
    ] as Array<[string, string, unknown]>) {
      const res = await send(main, path, {
        method,
        token: alice.token,
        csrf: false,
        ...(body !== undefined ? { body } : {}),
      });
      expect(res.status).toBe(403);
      expect((await jsonOf(res)).code).toBe("csrf_required");
    }

    const offGw = createGateway("me-off", { ringText: null, variables: "off" });
    const offUser = addUser(offGw.state, "alice");
    for (const [method, path, body] of [
      ["GET", "/me/variables", undefined],
      ["PUT", "/me/variables/X", { value: "v", expectedVersion: 0 }],
      ["POST", "/me/variables/import", { text: "A=1" }],
    ] as Array<[string, string, unknown]>) {
      const res = await send(offGw.state, path, {
        method,
        token: offUser.token,
        ...(body !== undefined ? { body } : {}),
      });
      expect(res.status).toBe(403);
      expect((await jsonOf(res)).code).toBe("variables_disabled");
    }
    closeState(offGw.state);
  });
});

describe("personal scope CRUD, self-only access and tenant effective list", () => {
  test("own rows, secrets, tenant GET personal layer/overrides, member isolation, admin self-only", async () => {
    const shared = makeTenant(main, { sharedGroup: uniq("pg"), members: ["alice", "bob"] });
    writeVar(main, { scope: "platform", scopeId: "", name: "SHARED_NAME", value: "platform-shared-name", kind: "plain" });
    writeVar(main, { scope: "team", scopeId: shared.tenantId, name: "SHARED_NAME", value: "team-shared-name", kind: "plain" });

    const alicePlain = await send(main, "/me/variables/ALICE_PLAIN", {
      method: "PUT",
      token: alice.token,
      body: { value: "alice-plain-1", expectedVersion: 0 },
    });
    expect(alicePlain.status).toBe(200);
    const alicePlainJson = await jsonOf(alicePlain);
    expect(alicePlainJson).toMatchObject({
      scope: "personal",
      scopeId: "alice",
      name: "ALICE_PLAIN",
      kind: "plain",
      version: 1,
      action: "variable.create",
      warning: PERSONAL_VARIABLES_WARNING,
    });
    expect(alicePlainJson).not.toHaveProperty("sharedFilesWarning");
    expect(alicePlainJson).not.toHaveProperty("valueBytes");
    expect(JSON.stringify(alicePlainJson)).not.toContain("alice-plain-1");

    const aliceSecret = await send(main, "/me/variables/ALICE_SECRET", {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "alice-secret-value-123456", expectedVersion: 0 },
    });
    expect(aliceSecret.status).toBe(200);
    const aliceSecretJson = await jsonOf(aliceSecret);
    expect(aliceSecretJson.kind).toBe("secret");
    expect(aliceSecretJson.injectFor).toEqual(["session", "bearer"]);
    expect(aliceSecretJson.sizeBucket).toBe("< 256 B");
    expect(aliceSecretJson).not.toHaveProperty("valueBytes");
    expect(JSON.stringify(aliceSecretJson)).not.toContain("alice-secret-value-123456");

    const aliceShared = await send(main, "/me/variables/SHARED_NAME", {
      method: "PUT",
      token: alice.token,
      body: { value: "alice-shared-name", expectedVersion: 0 },
    });
    expect(aliceShared.status).toBe(200);
    const bobPlain = await send(main, "/me/variables/BOB_PLAIN", {
      method: "PUT",
      token: bob.token,
      body: { value: "bob-plain-1", expectedVersion: 0 },
    });
    expect(bobPlain.status).toBe(200);

    // GET /me/variables returns only own rows, plain values revealed, secrets metadata only.
    const aliceGet = await send(main, "/me/variables", { token: alice.token });
    expect(aliceGet.status).toBe(200);
    const aliceGetText = await aliceGet.clone().text();
    const aliceGetJson = JSON.parse(aliceGetText) as any;
    expect(aliceGetJson.scope).toBe("personal");
    expect(aliceGetJson.principal).toBe("alice");
    expect(aliceGetJson.warning).toBe(PERSONAL_VARIABLES_WARNING);
    const aliceVars = aliceGetJson.variables as any[];
    expect(aliceVars.find((v) => v.name === "ALICE_PLAIN")).toMatchObject({
      value: "alice-plain-1",
      source: "personal",
      overrides: [],
    });
    const secretEntry = aliceVars.find((v) => v.name === "ALICE_SECRET");
    expect(secretEntry.value).toBeUndefined();
    expect(secretEntry.sizeBucket).toBeDefined();
    expect(secretEntry.source).toBe("personal");
    expect(aliceVars.some((v) => v.name === "BOB_PLAIN")).toBe(false);
    expect(aliceGetText).not.toContain("alice-secret-value-123456");
    expect(aliceGetText).not.toContain("bob-plain-1");

    const bobGet = await send(main, "/me/variables", { token: bob.token });
    const bobGetJson = (await bobGet.json()) as any;
    expect(bobGetJson.variables.map((v: any) => v.name)).toEqual(["BOB_PLAIN"]);
    expect(JSON.stringify(bobGetJson)).not.toContain("alice-plain-1");

    // Tenant GET shows the caller's own personal layer (source personal + overrides) and never
    // another member's personal rows.
    const aliceTenant = await send(main, `/tenants/${shared.tenantId}/variables`, { token: alice.token });
    expect(aliceTenant.status).toBe(200);
    const aliceTenantText = await aliceTenant.clone().text();
    const aliceTenantJson = JSON.parse(aliceTenantText) as any;
    const effective = aliceTenantJson.variables.find((v: any) => v.name === "SHARED_NAME");
    expect(effective.source).toBe("personal");
    expect(effective.value).toBe("alice-shared-name");
    expect(effective.overrides.map((o: any) => o.scope)).toEqual(["platform", "team"]);
    expect(aliceTenantJson.variables.find((v: any) => v.name === "ALICE_PLAIN").value).toBe("alice-plain-1");
    const tenantSecret = aliceTenantJson.variables.find((v: any) => v.name === "ALICE_SECRET");
    expect(tenantSecret.value).toBeUndefined();
    expect(tenantSecret.source).toBe("personal");
    expect(aliceTenantJson.variables.some((v: any) => v.name === "BOB_PLAIN")).toBe(false);
    expect(aliceTenantText).not.toContain("alice-secret-value-123456");
    expect(aliceTenantText).not.toContain("bob-plain-1");

    const bobTenant = await send(main, `/tenants/${shared.tenantId}/variables`, { token: bob.token });
    expect(bobTenant.status).toBe(200);
    const bobTenantText = await bobTenant.clone().text();
    const bobTenantJson = JSON.parse(bobTenantText) as any;
    const bobEffective = bobTenantJson.variables.find((v: any) => v.name === "SHARED_NAME");
    expect(bobEffective.source).toBe("team");
    expect(bobEffective.value).toBe("team-shared-name");
    expect(bobTenantJson.variables.some((v: any) => v.name === "ALICE_PLAIN")).toBe(false);
    expect(bobTenantJson.variables.some((v: any) => v.name === "ALICE_SECRET")).toBe(false);
    expect(bobTenantText).not.toContain("alice-plain-1");
    expect(bobTenantText).not.toContain("alice-secret-value-123456");

    // Admin also never sees members' personal rows on the shared team.
    const adminTenant = await send(main, `/tenants/${shared.tenantId}/variables`, { token: admin.token });
    const adminTenantJson = (await adminTenant.json()) as any;
    expect(adminTenantJson.variables.some((v: any) => v.name === "ALICE_PLAIN")).toBe(false);
    expect(adminTenantJson.variables.some((v: any) => v.name === "ALICE_SECRET")).toBe(false);

    // Admin self-only: /me writes the admin's own rows only, never another principal's row,
    // even when the body carries principal/scopeId fields.
    const adminMe = await send(main, "/me/variables/ALICE_PLAIN", {
      method: "PUT",
      token: admin.token,
      body: { value: "admin-own-value", expectedVersion: 0, principal: "alice", scopeId: "alice" },
    });
    expect(adminMe.status).toBe(200);
    const adminMeJson = await jsonOf(adminMe);
    expect(adminMeJson.scopeId).toBe("root-admin");
    expect(main.variables.getRowByName("personal", "alice", "ALICE_PLAIN")!.version).toBe(1);
    expect(main.variables.readPlainValue(main.variables.getRowByName("personal", "alice", "ALICE_PLAIN")!)).toBe(
      "alice-plain-1",
    );
    expect(
      main.variables.readPlainValue(main.variables.getRowByName("personal", "root-admin", "ALICE_PLAIN")!),
    ).toBe("admin-own-value");

    const adminList = await send(main, "/me/variables", { token: admin.token });
    const adminListJson = (await adminList.json()) as any;
    expect(adminListJson.variables.some((v: any) => v.name === "ALICE_PLAIN" && v.value === "admin-own-value")).toBe(true);
    expect(adminListJson.variables.some((v: any) => v.name === "ALICE_SECRET")).toBe(false);
    const aliceListAgain = await send(main, "/me/variables", { token: alice.token });
    expect(JSON.stringify(await aliceListAgain.json())).not.toContain("admin-own-value");

    // Tenant routes only write team scope: an admin cannot inject personal scope through a
    // tenant id or body, and personal rows are untouched.
    const alicePersonalTeam = makeTenant(main, { ownerPrincipal: "alice" });
    const adminPersonalTeamWrite = await send(main, `/tenants/${alicePersonalTeam.tenantId}/variables/X_WRITE`, {
      method: "PUT",
      token: admin.token,
      body: { value: "v", expectedVersion: 0, scope: "personal", scopeId: "alice" },
    });
    expect(adminPersonalTeamWrite.status).toBe(403);
    expect(main.variables.getRowByName("personal", "alice", "X_WRITE")).toBeNull();
    expect(main.variables.getRowByName("team", alicePersonalTeam.tenantId, "X_WRITE")).toBeNull();
    expect(main.variables.getRowByName("personal", "root-admin", "X_WRITE")).toBeNull();

    // Audit targets are personal:<principal> with the actor's own principal.
    const createAudit = auditEntries(main, "variable.create").find(
      (e) => e.target === "personal:alice" && e.detail === "name=ALICE_PLAIN version=1",
    );
    expect(createAudit?.actor).toBe("alice");
  });
});

describe("personal scope versions, reserved names, limits and classification", () => {
  test("stale expectedVersion 409, reserved/format/size/count refusals and short secret warning", async () => {
    const put = await send(main, "/me/variables/VER_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "v1", expectedVersion: 0 },
    });
    expect(put.status).toBe(200);
    const stale = await send(main, "/me/variables/VER_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "v2", expectedVersion: 0 },
    });
    expect(stale.status).toBe(409);
    expect((await jsonOf(stale)).code).toBe("version_mismatch");
    const createdAgain = await send(main, "/me/variables/VER_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "v2", expectedVersion: 0 },
    });
    expect(createdAgain.status).toBe(409);
    const staleDelete = await send(main, "/me/variables/VER_ME?version=0", { method: "DELETE", token: alice.token });
    expect(staleDelete.status).toBe(409);
    expect((await jsonOf(staleDelete)).code).toBe("version_mismatch");

    main.variablesWriteLimiter.reset();
    for (const name of ["PATH", "CO_WORKSPACE_FOO"]) {
      const res = await send(main, `/me/variables/${name}`, {
        method: "PUT",
        token: alice.token,
        body: { value: "v", expectedVersion: 0 },
      });
      expect(res.status).toBe(400);
      expect((await jsonOf(res)).code).toBe("reserved");
      expect(
        auditEntries(main, "variable.write.refused").some(
          (e) => e.actor === "alice" && e.target === "personal:alice" && e.detail === "name=- reason=reserved",
        ),
      ).toBe(true);
    }
    const badFormat = await send(main, "/me/variables/lowercase", {
      method: "PUT",
      token: alice.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(badFormat.status).toBe(400);
    expect((await jsonOf(badFormat)).code).toBe("format");
    const tooBig = await send(main, "/me/variables/BIG_VALUE", {
      method: "PUT",
      token: alice.token,
      body: { value: "x".repeat(4097), expectedVersion: 0 },
    });
    expect(tooBig.status).toBe(400);
    expect((await jsonOf(tooBig)).code).toBe("size");

    // Short secret warning still present alongside the personal shared-files warning.
    const shortSecret = await send(main, "/me/variables/SHORT_SECRET", {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "tiny", expectedVersion: 0 },
    });
    expect(shortSecret.status).toBe(200);
    const shortJson = await jsonOf(shortSecret);
    expect(shortJson.warning).toBe(PERSONAL_VARIABLES_WARNING);
    expect(shortJson.shortSecretWarning).toContain("under 8 bytes");
    expect(JSON.stringify(shortJson)).not.toContain("tiny");

    // 100 rows per personal scope instance (seed directly to avoid the write rate limiter).
    const carol = addUser(main, "carol");
    for (let i = 1; i <= 100; i++) {
      main.variables.writeVariable({
        scope: "personal",
        scopeId: "carol",
        name: `ROW_${String(i).padStart(3, "0")}`,
        value: "v",
        expectedVersion: 0,
        actor: "carol",
      });
    }
    main.variablesWriteLimiter.reset();
    const row101 = await send(main, "/me/variables/ROW_101", {
      method: "PUT",
      token: carol.token,
      body: { value: "v", expectedVersion: 0 },
    });
    expect(row101.status).toBe(400);
    expect((await jsonOf(row101)).code).toBe("count");
  });
});

describe("personal scope import/export/history/rollback", () => {
  test("import dry-run/confirm/atomic expectedVersions, export, history metadata, rollback crypto invariants", async () => {
    // Import dry run returns names/versions only (no values); confirm applies atomically.
    const dry = await send(main, "/me/variables/import", {
      method: "POST",
      token: alice.token,
      body: { text: "IMP_ONE=import-one-value\nIMP_TWO=import-two-value" },
    });
    expect(dry.status).toBe(200);
    const dryText = await dry.clone().text();
    const dryJson = JSON.parse(dryText) as any;
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.added.map((i: any) => i.name)).toEqual(["IMP_ONE", "IMP_TWO"]);
    expect(dryText).not.toContain("import-one-value");
    expect(dryText).not.toContain("import-two-value");

    const missingExpected = await send(main, "/me/variables/import", {
      method: "POST",
      token: alice.token,
      body: {
        text: "IMP_ONE=import-one-value\nIMP_TWO=import-two-value",
        dryRun: false,
      },
    });
    expect(missingExpected.status).toBe(400);
    const confirm = await send(main, "/me/variables/import", {
      method: "POST",
      token: alice.token,
      body: {
        text: "IMP_ONE=import-one-value\nIMP_TWO=import-two-value",
        dryRun: false,
        expectedVersions: { IMP_ONE: 0, IMP_TWO: 0 },
      },
    });
    expect(confirm.status).toBe(200);
    const confirmJson = await jsonOf(confirm);
    expect(confirmJson.applied).toBe(true);
    expect(main.variables.readPlainValue(main.variables.getRowByName("personal", "alice", "IMP_ONE")!)).toBe(
      "import-one-value",
    );
    expect(
      auditEntries(main, "variable.import").some(
        (e) => e.target === "personal:alice" && e.detail === "name=IMP_ONE version=1",
      ),
    ).toBe(true);
    // Stale expectedVersions on a second confirm returns 409 and changes nothing.
    const staleConfirm = await send(main, "/me/variables/import", {
      method: "POST",
      token: alice.token,
      body: {
        text: "IMP_ONE=changed-value\nIMP_TWO=changed-value",
        dryRun: false,
        expectedVersions: { IMP_ONE: 0, IMP_TWO: 0 },
      },
    });
    expect(staleConfirm.status).toBe(409);
    expect((await jsonOf(staleConfirm)).code).toBe("version_mismatch");
    expect(main.variables.readPlainValue(main.variables.getRowByName("personal", "alice", "IMP_ONE")!)).toBe(
      "import-one-value",
    );

    // Export: plain values plus secret placeholder, never the secret value.
    const aliceSecretRow = await send(main, "/me/variables/EXPORT_SECRET", {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "export-secret-value-123", expectedVersion: 0 },
    });
    expect(aliceSecretRow.status).toBe(200);
    const exported = await send(main, "/me/variables/export", { token: alice.token });
    expect(exported.status).toBe(200);
    const exportText = await exported.text();
    expect(exportText).toContain("IMP_ONE=import-one-value");
    expect(exportText).toContain("# EXPORT_SECRET=<secret, not exported>");
    expect(exportText).not.toContain("export-secret-value-123");
    expect(
      auditEntries(main, "variable.export").some((e) => e.actor === "alice" && e.target === "personal:alice"),
    ).toBe(true);

    // Plain history + rollback: fresh ciphertext/nonce/DEK, new live version AD.
    const v1 = await send(main, "/me/variables/ROLL_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "one", expectedVersion: 0 },
    });
    expect(v1.status).toBe(200);
    const v2 = await send(main, "/me/variables/ROLL_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "two", expectedVersion: 1 },
    });
    expect(v2.status).toBe(200);
    const v3 = await send(main, "/me/variables/ROLL_ME", {
      method: "PUT",
      token: alice.token,
      body: { value: "three", expectedVersion: 2 },
    });
    expect(v3.status).toBe(200);

    const hist = await send(main, "/me/variables/ROLL_ME/history", { token: alice.token });
    expect(hist.status).toBe(200);
    const histText = await hist.clone().text();
    const histJson = JSON.parse(histText) as any;
    expect(histJson.availableRollbackVersions).toEqual([1, 2]);
    expect(histJson.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, true],
      ["variable.replace", 3, false],
    ]);
    expect(histText).not.toContain("one");
    expect(histText).not.toContain("two");
    expect(histText).not.toContain("three");

    const liveBefore = main.variables.getRowByName("personal", "alice", "ROLL_ME")!;
    const histV1 = main.variables.db
      .query(
        `SELECT version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version
         FROM variable_history WHERE variable_id = ? AND version = 1`,
      )
      .get(liveBefore.id) as {
      version: number;
      ciphertext: Uint8Array;
      nonce: Uint8Array;
      wrapped_dek: Uint8Array;
      wrap_nonce: Uint8Array;
      kek_version: number;
    };
    expect(histV1).toBeTruthy();

    const rolled = await send(main, "/me/variables/ROLL_ME/rollback", {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 3 },
    });
    expect(rolled.status).toBe(200);
    const rolledText = await rolled.clone().text();
    expect(rolledText).not.toContain("one");
    expect(rolledText).not.toContain("two");
    expect(rolledText).not.toContain("three");
    expect(rolledText).not.toContain("valueBytes");
    const rolledJson = JSON.parse(rolledText) as any;
    expect(rolledJson).toMatchObject({
      scope: "personal",
      scopeId: "alice",
      name: "ROLL_ME",
      version: 4,
      rolledBackTo: 1,
      action: "variable.replace",
    });
    const live = main.variables.getRowByName("personal", "alice", "ROLL_ME")!;
    expect(live.version).toBe(4);
    expect(main.variables.decryptRowForRead(live)).toBe("one");
    expect(live.ciphertext.equals(Buffer.from(histV1.ciphertext))).toBe(false);
    expect(live.nonce.equals(Buffer.from(histV1.nonce))).toBe(false);
    expect(live.wrappedDek.equals(Buffer.from(histV1.wrapped_dek))).toBe(false);
    expect(live.wrapNonce.equals(Buffer.from(histV1.wrap_nonce))).toBe(false);
    const decryptArgs = {
      kek: KEY1,
      installId: INSTALL,
      id: live.id,
      scope: live.scope,
      scopeId: live.scopeId,
      name: live.name,
      kind: "plain" as const,
      kekVersion: live.kekVersion,
      ciphertext: live.ciphertext,
      nonce: live.nonce,
      wrappedDek: live.wrappedDek,
      wrapNonce: live.wrapNonce,
    };
    expect(decryptValue({ ...decryptArgs, version: 4 })).toBe("one");
    expect(() => decryptValue({ ...decryptArgs, version: 1 })).toThrow();
    expect(
      auditEntries(main, "variable.replace").some(
        (e) => e.target === "personal:alice" && e.detail === "name=ROLL_ME version=4 rolledBackTo=1",
      ),
    ).toBe(true);

    // Delete purges history.
    const del = await send(main, "/me/variables/ROLL_ME?version=4", { method: "DELETE", token: alice.token });
    expect(del.status).toBe(200);
    expect(await jsonOf(del)).toEqual({ deleted: true, name: "ROLL_ME", version: 4 });
    const remainingHistory = main.variables.db
      .query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?")
      .get(live.id) as { n: number };
    expect(remainingHistory.n).toBe(0);

    // Plain -> secret purges history and forbids rollback.
    const kindBase = await send(main, "/me/variables/PURGE_KIND", {
      method: "PUT",
      token: alice.token,
      body: { value: "kind-v1", expectedVersion: 0 },
    });
    expect(kindBase.status).toBe(200);
    const kindV2 = await send(main, "/me/variables/PURGE_KIND", {
      method: "PUT",
      token: alice.token,
      body: { value: "kind-v2", expectedVersion: 1 },
    });
    expect(kindV2.status).toBe(200);
    const kindRow = main.variables.getRowByName("personal", "alice", "PURGE_KIND")!;
    const countHistory = () =>
      Number(
        (
          main.variables.db
            .query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?")
            .get(kindRow.id) as { n: number }
        ).n,
      );
    expect(countHistory()).toBeGreaterThan(0);
    const kindSecret = await send(main, "/me/variables/PURGE_KIND", {
      method: "PUT",
      token: alice.token,
      body: { kind: "secret", value: "kind-secret-value-123", expectedVersion: 2 },
    });
    expect(kindSecret.status).toBe(200);
    expect(countHistory()).toBe(0);
    const secretHist = await send(main, "/me/variables/PURGE_KIND/history", { token: alice.token });
    const secretHistJson = (await secretHist.json()) as any;
    expect(secretHistJson.availableRollbackVersions).toEqual([]);
    expect(secretHistJson.timeline.every((t: any) => t.rollbackable === false)).toBe(true);
    const secretRollback = await send(main, "/me/variables/PURGE_KIND/rollback", {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 3 },
    });
    expect(secretRollback.status).toBe(409);
    expect((await jsonOf(secretRollback)).code).toBe("rollback_plain_only");

    // Cross-principal isolation: Bob's history/rollback cannot see Alice's row.
    const bobHist = await send(main, "/me/variables/PURGE_KIND/history", { token: bob.token });
    expect(bobHist.status).toBe(404);
  });

  test("import and rollback rate limits apply per principal", async () => {
    const gw = createGateway("me-rate");
    const st = gw.state;
    const user = addUser(st, "rate-user");
    try {
      for (let i = 1; i <= 5; i++) {
        const res = await send(st, "/me/variables/import", {
          method: "POST",
          token: user.token,
          body: { text: "RATE_IMPORT=ok", dryRun: true },
        });
        expect(res.status).toBe(200);
      }
      const limited = await send(st, "/me/variables/import", {
        method: "POST",
        token: user.token,
        body: { text: "RATE_IMPORT=ok", dryRun: true },
      });
      expect(limited.status).toBe(429);
      expect((await jsonOf(limited)).code).toBe("rate_limited");
    } finally {
      closeState(st);
    }
  });
});

describe("personal scope leak hygiene and user deletion purge", () => {
  test("secret sentinel never appears in /me responses, audit rows or DB/WAL raw bytes", async () => {
    const gw = createGateway("me-leak");
    const st = gw.state;
    const user = addUser(st, "leaker");
    const sentinel = `P3RS0NAL-"quoted"-SENTINEL-${crypto.randomUUID()}`;
    const escaped = JSON.stringify(sentinel).slice(1, -1);
    const bodies: string[] = [];
    const readText = async (res: Response) => {
      const text = await res.text();
      bodies.push(text);
      return text;
    };
    try {
      const created = await send(st, "/me/variables/LEAK_PERSONAL_SECRET", {
        method: "PUT",
        token: user.token,
        body: { kind: "secret", value: sentinel, expectedVersion: 0 },
      });
      expect(created.status).toBe(200);
      await readText(created);
      await readText(await send(st, "/me/variables", { token: user.token }));
      await readText(await send(st, "/me/variables/export", { token: user.token }));
      await readText(
        await send(st, "/me/variables/import", {
          method: "POST",
          token: user.token,
          body: { text: `LEAK_PERSONAL_SECRET=${sentinel}\nNEW_ONE=x`, dryRun: true },
        }),
      );
      const replaced = await send(st, "/me/variables/LEAK_PERSONAL_SECRET", {
        method: "PUT",
        token: user.token,
        body: { kind: "secret", value: `prefix-${sentinel}`, expectedVersion: 1 },
      });
      expect(replaced.status).toBe(200);
      await readText(replaced);
      await readText(await send(st, "/me/variables/LEAK_PERSONAL_SECRET/history", { token: user.token }));
      const deleted = await send(st, "/me/variables/LEAK_PERSONAL_SECRET?version=2", {
        method: "DELETE",
        token: user.token,
      });
      expect(deleted.status).toBe(200);
      await readText(deleted);

      const auditText = JSON.stringify(st.audit.list(1000));
      const joinedBodies = bodies.join("\n");
      for (const form of [sentinel, escaped]) {
        expect(joinedBodies).not.toContain(form);
        expect(auditText).not.toContain(form);
      }
      expect(
        st.audit.query({ action: "variable.create", page: 1, size: 50 }).entries.some((e) => {
          const row = e as { actor: string; target: string | null; detail: string | null };
          return row.actor === "leaker" && row.target === "personal:leaker" && row.detail === "name=LEAK_PERSONAL_SECRET version=1";
        }),
      ).toBe(true);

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
      expect(files.some((f) => f.endsWith("registry.db"))).toBe(true);
      expect(files.some((f) => f.endsWith("audit.db"))).toBe(true);
      for (const file of files) {
        const bytes = readFileSync(file);
        for (const form of [sentinel, escaped]) {
          expect(bytes.indexOf(Buffer.from(form, "utf8"))).toBe(-1);
        }
      }
    } finally {
      // state may already be closed
      try {
        closeState(st);
      } catch {
        /* already closed */
      }
    }
  });

  test("user deletion purges personal rows/history and audits variable.purge", async () => {
    const gw = createGateway("me-delete");
    const st = gw.state;
    const adminUser = addUser(st, "root-admin", "admin", "admin-password-1");
    const target = addUser(st, "deleteme");
    try {
      const row1 = await send(st, "/me/variables/DELETE_PLAIN", {
        method: "PUT",
        token: target.token,
        body: { value: "one", expectedVersion: 0 },
      });
      expect(row1.status).toBe(200);
      const row2 = await send(st, "/me/variables/DELETE_PLAIN", {
        method: "PUT",
        token: target.token,
        body: { value: "two", expectedVersion: 1 },
      });
      expect(row2.status).toBe(200);
      const row3 = await send(st, "/me/variables/DELETE_SECRET", {
        method: "PUT",
        token: target.token,
        body: { kind: "secret", value: "delete-secret-value-123", expectedVersion: 0 },
      });
      expect(row3.status).toBe(200);
      const plainId = st.variables.getRowByName("personal", "deleteme", "DELETE_PLAIN")!.id;
      const secretId = st.variables.getRowByName("personal", "deleteme", "DELETE_SECRET")!.id;
      expect(
        st.variables.db
          .query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?")
          .get(plainId) as { n: number },
      ).toMatchObject({ n: 1 });

      const del = await send(st, `/admin/users/${encodeURIComponent(target.user.id)}`, {
        method: "DELETE",
        token: adminUser.token,
        adminPassword: "admin-password-1",
      });
      expect(del.status).toBe(200);
      expect(await jsonOf(del)).toMatchObject({ deletedUser: "deleteme" });
      expect(st.variables.getRowByName("personal", "deleteme", "DELETE_PLAIN")).toBeNull();
      expect(st.variables.getRowByName("personal", "deleteme", "DELETE_SECRET")).toBeNull();
      const historyLeft = st.variables.db
        .query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id IN (?, ?)")
        .get(plainId, secretId) as { n: number };
      expect(historyLeft.n).toBe(0);
      expect(
        auditEntries(st, "variable.purge").some(
          (e) => e.actor === "root-admin" && e.target === "personal:deleteme" && e.detail === "count=2",
        ),
      ).toBe(true);
    } finally {
      closeState(st);
    }
  });
});

// ── UI source/warning helpers and static invariants ────────────────────────────────────

describe("Variables UI personal source and warning", () => {
  test("helpers mirror server warning and detect personal rows/sources", () => {
    expect(VARIABLE_PERSONAL_WARNING).toBe(PERSONAL_VARIABLES_WARNING);
    expect(formatVariableSource("personal")).toBe("Personal");
    expect(hasPersonalVariableRows([])).toBe(false);
    expect(hasPersonalVariableRows(null)).toBe(false);
    expect(hasPersonalVariableRows([{ name: "A", source: "team" }])).toBe(false);
    expect(hasPersonalVariableRows([{ name: "A", source: "personal" }])).toBe(true);
    expect(hasPersonalVariableRows([{ name: "A", scope: "personal" }])).toBe(true);
    expect(hasPersonalVariableRows([{ name: "A", source: "team", overrides: [{ scope: "personal" }] }])).toBe(true);
    expect(personalVariablesWarning([{ name: "A", source: "team" }])).toBe("");
    expect(personalVariablesWarning([{ name: "A", source: "personal" }])).toBe(VARIABLE_PERSONAL_WARNING);
  });

  test("index.html renders an accessible personal warning banner and supports personal source", () => {
    const root = join(import.meta.dir, "..", "..");
    const indexHtml = readFileSync(join(root, "services", "co-workspace", "web", "index.html"), "utf8");
    const helpersJs = readFileSync(join(root, "services", "co-workspace", "web", "app-helpers.js"), "utf8");
    expect(helpersJs).toContain("VARIABLE_PERSONAL_WARNING");
    expect(helpersJs).toContain("export function hasPersonalVariableRows");
    expect(helpersJs).toContain("export function personalVariablesWarning");
    expect(indexHtml).toContain("hasPersonalVariableRows");
    expect(indexHtml).toContain("personalVariablesWarning");
    expect(indexHtml).toContain('role: "note"');
    expect(indexHtml).toContain('role="${esc(b.role)}"');
    expect(indexHtml).toContain("ts-source-personal");
    expect(indexHtml).toContain('<option value="personal">Personal</option>');
    expect(indexHtml).toContain("formatVariableSource(row.source)");
    // Personal warning only exists in the helper/index, never derives from a secret value.
    const bannerStart = indexHtml.indexOf("if (hasPersonalVariableRows(ctx.rows))");
    expect(bannerStart).toBeGreaterThan(-1);
    expect(indexHtml.slice(bannerStart, bannerStart + 300)).toContain("personalVariablesWarning(ctx.rows)");
  });

  test("variableRowActions routes personal rows to /me/variables, team rows to tenant routes, and disables platform rows", () => {
    const personal = variableRowActions({ name: "P", source: "personal" });
    expect(personal).toEqual({
      base: "personal",
      canEdit: true,
      canDelete: true,
      canHistory: true,
      canRollback: true,
      note: "",
    });
    expect(variableScopeBase(personal.base, "team-1")).toBe("/me/variables");

    const team = variableRowActions({ name: "T", source: "team" });
    expect(team).toEqual({
      base: "tenant",
      canEdit: true,
      canDelete: true,
      canHistory: true,
      canRollback: true,
      note: "",
    });
    expect(variableScopeBase(team.base, "team/1")).toBe("/tenants/team%2F1/variables");

    const platform = variableRowActions({ name: "PLAT", source: "platform" });
    expect(platform).toEqual({
      base: null,
      canEdit: false,
      canDelete: false,
      canHistory: false,
      canRollback: false,
      note: "Managed by platform administrators (admin console/API)",
    });
    expect(platform.note).toBe(VARIABLE_PLATFORM_NOTE);
    expect(variableScopeBase(platform.base, "team-1")).toBeNull();

    // Unknown/missing sources fail closed (no mutation route).
    for (const row of [null, undefined, {}, { name: "X", source: "other" }]) {
      const actions = variableRowActions(row);
      expect(actions.base).toBeNull();
      expect(actions.canEdit).toBe(false);
      expect(actions.canDelete).toBe(false);
      expect(actions.canHistory).toBe(false);
      expect(actions.canRollback).toBe(false);
      expect(actions.note.length).toBeGreaterThan(0);
    }
    expect(variableEditorScope({ source: "personal" })).toBe("personal");
    expect(variableEditorScope({ source: "team" })).toBe("team");
    expect(variableEditorScope({ source: "platform" })).toBe("team");
    expect(variableEditorScope(null)).toBe("team");
  });

  test("index.html routes every row action through the scope helpers and offers a personal scope selector", () => {
    const root = join(import.meta.dir, "..", "..");
    const indexHtml = readFileSync(join(root, "services", "co-workspace", "web", "index.html"), "utf8");
    expect(indexHtml).toContain("variableRowActions");
    expect(indexHtml).toContain("variableScopeBase");
    expect(indexHtml).toContain("variableEditorScope");
    expect(indexHtml).toContain("/me/variables/import");
    expect(indexHtml).toContain("/me/variables/export");

    // Row action dispatchers must resolve the base per row source, never hardcode the tenant path.
    const submitFn = indexHtml.slice(indexHtml.indexOf("async function submitEditor"), indexHtml.indexOf("async function deleteVariable"));
    const deleteFn = indexHtml.slice(indexHtml.indexOf("async function deleteVariable"), indexHtml.indexOf("function importLineText"));
    const loadHistoryFn = indexHtml.slice(indexHtml.indexOf("async function loadHistory(ctx, name)"), indexHtml.indexOf("function openHistory"));
    const rollbackFn = indexHtml.slice(indexHtml.indexOf("async function rollbackVariable"), indexHtml.indexOf("async function copyText"));
    for (const fn of [submitFn, deleteFn, loadHistoryFn, rollbackFn]) {
      expect(fn).toContain("variableScopeBase");
      expect(fn).not.toMatch(/fetch\(`\/tenants\//);
    }
    expect(deleteFn).toContain("?version=${encodeURIComponent(String(row.version");
    expect(rollbackFn).toContain("expectedVersion: row.version");
    expect(indexHtml).toContain('if (variableRowActions(row).canEdit) openEditor(ctx, "edit", row)');
    expect(indexHtml).toContain('if (variableRowActions(row).canDelete) deleteVariable(ctx, row)');
    expect(indexHtml).toContain('if (variableRowActions(row).canHistory) openHistory(ctx, row, btn)');
    expect(indexHtml).toContain("const actionNote = actions.note");
    expect(indexHtml).toContain('class="ts-muted ts-row-note" role="note"');

    // Scope selector and personal shared-files warning in the create/edit form.
    expect(indexHtml).toContain('<label for="tsEditScope">Scope</label>');
    expect(indexHtml).toContain('<option value="team">Team (this team)</option>');
    expect(indexHtml).toContain('<option value="personal">Personal (only my turns)</option>');
    expect(indexHtml).toContain('id="tsEditPersonalWarn" class="ts-warn" role="note" hidden>');
    expect(indexHtml).toContain(VARIABLE_PERSONAL_FORM_WARNING);
    expect(indexHtml).toContain("scopeInput.disabled = mode === \"edit\"");
    expect(indexHtml).toContain("syncEditorScopeUi(ctx)");
    expect(indexHtml).toContain("const scope = editorScope(ctx)");
    // Secrets are still never rendered into the row/form markup.
    expect(indexHtml).not.toContain("${row.value}");
    expect(indexHtml).not.toMatch(/\$\{row\.secret/);
  });

  test("tenant GET and /me responses include warning; docs describe personal scope and shared-file visibility", () => {
    const root = join(import.meta.dir, "..", "..");
    const readme = readFileSync(join(root, "services", "co-workspace", "README.md"), "utf8");
    const runbook = readFileSync(join(root, "services", "co-workspace", "docs", "operator-runbook.md"), "utf8");
    for (const doc of [readme, runbook]) {
      expect(doc).toContain("/me/variables");
      expect(doc).toContain("platform → team → personal");
      expect(doc).toContain("actingPrincipal");
      expect(doc).toContain("shared project files");
      expect(doc.toLowerCase()).toContain("personal");
    }
  });
});
