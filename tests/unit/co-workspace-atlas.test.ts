/**
 * Atlas support-topology read model + scoped route (spec
 * docs/designs/2026-12-19-co-workspace-architecture-and-ui-design.md, Stage 4 verification
 * rows: "co-architect to co-design domain and accessibility-audit asset minimums
 * independently", "missing source, expired lease, same-name isolation, cross-spoke denied
 * deep links", and negative access).
 *
 * Hermetic fixtures: a mkdtemp workspace carrying a minimal hub_topology registry, the
 * co-architect consumer manifest, a delivered canonical asset, and hub lifecycle state
 * files — no real checkout, no scaffold, no network. Full request pipeline (handleRequest)
 * drives the route authorization matrix.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { tenantSupportView, loadHubTopologyDoc, loadVariantDeclaration, readHubLifecycle } from "../../services/co-workspace/src/atlas";
import type { UserRecord } from "../../services/co-workspace/src/users";

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];

afterAll(() => {
  for (const handle of CLOSEABLE) {
    try {
      handle.close();
    } catch {
      /* best effort */
    }
  }
  for (const dir of ROOTS) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

// ── Fixture workspace ────────────────────────────────────────────────────────

/** Registry topology fixture: co-design hub carries accessibility-audit v1.1.0 with a
 * named co-architect consumer minimum; co-work hub carries no rows for co-architect. */
const TOPOLOGY = {
  hub_topology: {
    domains: ["co-design", "co-work"],
    hubs: [
      { name: "co-design", domain: "co-design", hub_remote: "https://example.test/co-design.git" },
      { name: "co-work", domain: "co-work" },
    ],
    entries: [
      {
        asset: "accessibility-audit",
        domain: "co-design",
        hub_variant: "co-design",
        category: "hub-doctrine",
        origin: "Projects/co-design (hub project)",
        canonical_path: "templates/co-design/skills/accessibility-audit/SKILL.md",
        version: "1.1.0",
        consumers: [{ variant: "co-architect", minimum_version: "1.1.0" }],
      },
      {
        asset: "documentation",
        domain: "co-work",
        canonical_path: "templates/co-work/skills/documentation/SKILL.md",
        version: "1.2.0",
        consumers: [{ variant: "co-consult", minimum_version: "1.2.0" }],
      },
    ],
  },
};

/** co-architect manifest: consumer of co-design (domain minimum 1.0.0) and co-work (1.1.1). */
function variantManifest(hub: unknown) {
  return JSON.stringify({ name: "co-architect", version: "0.1.0", status: "beta", hub });
}

const NOW = Date.UTC(2026, 11, 19, 9, 0, 0); // 2026-12-19T09:00:00Z — pinned clock

function buildWorkspace(opts: { topology?: boolean; topologyJson?: string; canonicalAsset?: boolean; consumerAsset?: boolean } = {}): string {
  const ws = mkdtempSync(join(tmpdir(), `gw-atlas-ws-`));
  ROOTS.push(ws);
  mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
  writeFileSync(
    join(ws, "templates", "co-architect", "variant.json"),
    variantManifest({ role: "consumer", consumes: [{ domain: "co-design", minimum_version: "1.0.0" }, { domain: "co-work", minimum_version: "1.1.1" }] }),
  );
  mkdirSync(join(ws, "templates", "co-design"), { recursive: true });
  writeFileSync(
    join(ws, "templates", "co-design", "variant.json"),
    JSON.stringify({ name: "co-design", version: "1.1.0", status: "stable", hub: { role: "hub", domain: "co-design" } }),
  );
  if (opts.topology !== false) {
    mkdirSync(join(ws, "docs"), { recursive: true });
    writeFileSync(join(ws, "docs", "workspace-schema.json"), opts.topologyJson ?? JSON.stringify(TOPOLOGY));
  }
  if (opts.canonicalAsset !== false) {
    mkdirSync(join(ws, "templates", "co-design", "skills", "accessibility-audit"), { recursive: true });
    writeFileSync(join(ws, "templates", "co-design", "skills", "accessibility-audit", "SKILL.md"), "---\nname: accessibility-audit\n---\n");
  }
  if (opts.consumerAsset) {
    mkdirSync(join(ws, "templates", "co-architect", "skills", "accessibility-audit"), { recursive: true });
    writeFileSync(join(ws, "templates", "co-architect", "skills", "accessibility-audit", "SKILL.md"), "---\nname: accessibility-audit\n---\n");
  }
  return ws;
}

/** Hub lifecycle state file fixture (scripts/helpers/hub-state.ts format). */
function writeHubState(ws: string, hub: string, state: Record<string, unknown> | "corrupt"): void {
  const dir = join(ws, "Projects", hub, ".pipeline-state");
  mkdirSync(dir, { recursive: true });
  if (state === "corrupt") writeFileSync(join(dir, `hub-${hub}.state.json`), "{not json");
  else writeFileSync(join(dir, `hub-${hub}.state.json`), JSON.stringify(state));
}

const iso = (ms: number) => new Date(ms).toISOString();

// ── Read model ───────────────────────────────────────────────────────────────

describe("tenantSupportView — declared vs observed vs unavailable", () => {
  test("co-architect sees the accessibility-audit asset with independently sourced minimums", () => {
    const ws = buildWorkspace();
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-architect", nowMs: NOW });
    // Registry (asset-level) and manifest (domain-level) both connect this spoke.
    const row = view.assets.find((a) => a.asset === "accessibility-audit");
    expect(row).toBeDefined();
    expect(row!.domain).toBe("co-design");
    expect(row!.declared.registryMinimum).toBe("1.1.0"); // registry consumers[] minimum
    expect(row!.declared.manifestMinimum).toBe("1.0.0"); // variant manifest domain minimum
    expect(row!.declared.disagree).toBe(true); // surfaced as conflicting evidence, never merged
    expect(row!.observed.canonical).toBe("present"); // canonical copy delivered in the hub template
    expect(row!.observed.version).toBe("1.1.0");
    expect(row!.observed.consumerCopy).toBe("not-present"); // canonical-only consumer — legitimate
    expect(row!.status).toBe("observed"); // delivery beats the paper declaration
    expect(row!.evidence.registry?.path).toBe("docs/workspace-schema.json");
    // Hub rows carry the separately sourced lifecycle.
    const hub = view.hubs.find((h) => h.domain === "co-design");
    expect(hub!.registered).toBe(true);
    expect(hub!.lifecycle.source).toBe("absent"); // no state file in this fixture → NOT-ATTESTED
    expect(hub!.lifecycle.operationalState).toBeNull();
  });

  test("a manifest-declared domain with no registry assets still surfaces with missing evidence", () => {
    const ws = buildWorkspace({ topology: false });
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-architect", nowMs: NOW });
    expect(view.topology.status).toBe("unavailable");
    expect(view.topology.source).toBeNull();
    expect(view.assets).toEqual([]);
    // co-design AND co-work come from the manifest alone; no registry rows confirm them.
    expect(view.hubs.map((h) => h.domain).sort()).toEqual(["co-design", "co-work"]);
    expect(view.hubs.every((h) => !h.registered)).toBe(true);
    expect(view.spoke.manifestStatus).toBe("ok");
    expect(view.spoke.manifestConsumes).toEqual([
      { domain: "co-design", minimum_version: "1.0.0" },
      { domain: "co-work", minimum_version: "1.1.1" },
    ]);
  });

  test("same-name isolation: a variant the registry does not name sees no rows", () => {
    const ws = buildWorkspace();
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-consult", nowMs: NOW });
    // co-consult IS named by the co-work documentation asset in the fixture — swap to a
    // name no entry consumes and no manifest declares:
    const outsider = tenantSupportView({ workspaceDir: ws, variant: "co-unrelated", nowMs: NOW });
    expect(outsider.assets).toEqual([]);
    expect(outsider.hubs).toEqual([]);
    expect(view.assets.length).toBeGreaterThan(0); // sanity: the fixture does connect co-consult
  });

  test("a registry row whose canonical copy is missing reads unavailable, not observed", () => {
    const ws = buildWorkspace({ canonicalAsset: false });
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-architect", nowMs: NOW });
    const row = view.assets.find((a) => a.asset === "accessibility-audit")!;
    expect(row.observed.canonical).toBe("absent"); // validated source, no record at the path
    expect(row.status).toBe("unavailable"); // conflicting evidence — cannot conclude support
  });

  test("an unreadable topology registry fails closed to unavailable", () => {
    const ws = buildWorkspace({ topologyJson: "{not json" });
    const { topology, source, error } = loadHubTopologyDoc(ws, NOW);
    expect(source).toBeNull();
    expect(topology.entries).toBeUndefined();
    expect(error).toContain("unreadable");
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-architect", nowMs: NOW });
    expect(view.topology.status).toBe("unavailable");
    expect(view.assets).toEqual([]);
  });

  test("an unavailable manifest reads as missing evidence, not an empty declaration", () => {
    const ws = mkdtempSync(join(tmpdir(), `gw-atlas-ws2-`));
    ROOTS.push(ws);
    mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
    writeFileSync(join(ws, "templates", "co-architect", "variant.json"), "{broken");
    const decl = loadVariantDeclaration(ws, "co-architect");
    expect("unavailable" in decl).toBe(true);
    const view = tenantSupportView({ workspaceDir: ws, variant: "co-architect", nowMs: NOW });
    expect(view.spoke.manifestStatus).toBe("absent");
    expect(view.spoke.manifestConsumes).toBeNull();
    expect(view.spoke.manifestSource).toBeNull();
  });
});

describe("readHubLifecycle — TTL lease semantics", () => {
  test("a live lease preserves the declared operational state", () => {
    const ws = buildWorkspace();
    writeHubState(ws, "co-design", {
      hub: "co-design",
      bootstrap_state: "READY",
      operational_state: "AVAILABLE",
      degraded_capabilities: [],
      ttl_lease: { declared_at: iso(NOW - 3_600_000), expires_at: iso(NOW + 3_600_000) },
      state_history: [],
      head_hash: "deadbeef",
    });
    const lc = readHubLifecycle(ws, "co-design", NOW);
    expect(lc.source).toBe("present");
    expect(lc.leaseValid).toBe(true);
    expect(lc.operationalState).toBe("AVAILABLE");
    expect(lc.leaseExpiresAt).toBe(iso(NOW + 3_600_000));
  });

  test("an expired lease downgrades the declaration to UNAVAILABLE", () => {
    const ws = buildWorkspace();
    writeHubState(ws, "co-design", {
      hub: "co-design",
      bootstrap_state: "READY",
      operational_state: "AVAILABLE",
      degraded_capabilities: [],
      ttl_lease: { declared_at: iso(NOW - 9_000_000), expires_at: iso(NOW - 1_000_000) },
      state_history: [],
      head_hash: null,
    });
    const lc = readHubLifecycle(ws, "co-design", NOW);
    expect(lc.leaseValid).toBe(false);
    expect(lc.declaredOperationalState).toBe("AVAILABLE"); // what the hub declared
    expect(lc.operationalState).toBe("UNAVAILABLE"); // what a consumer must act on
  });

  test("a corrupt state file fails closed to unavailable, never to a trustable value", () => {
    const ws = buildWorkspace();
    writeHubState(ws, "co-design", "corrupt");
    const lc = readHubLifecycle(ws, "co-design", NOW);
    expect(lc.source).toBe("unavailable");
    expect(lc.operationalState).toBeNull();
  });

  test("an absent state file is NOT-ATTESTED — a fact, not an error", () => {
    const ws = buildWorkspace();
    const lc = readHubLifecycle(ws, "co-design", NOW);
    expect(lc.source).toBe("absent");
    expect(lc.operationalState).toBeNull();
    expect(lc.leaseValid).toBe(false);
  });
});

// ── Route authorization (the admin-only Atlas contract) ─────────────────────
// The full negative-access matrix lives in co-workspace-atlas-access.test.ts; here: the
// admin happy paths, the flag semantics, and the read-shape contracts (minimization,
// pagination, audit).

const TENANT = "gw-atlas-tenant-1";

function makeState(name: string, ws: string, env: Record<string, string> = {}): GatewayState {
  const root = mkdtempSync(join(tmpdir(), `gw-atlas-state-${name}-`));
  ROOTS.push(root);
  const state = createState(
    loadConfig({
      CO_WORKSPACE_DATA_DIR: join(root, "data"),
      CO_WORKSPACE_WORKSPACE_DIR: ws,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "false",
      ...env,
    }),
  );
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);
  return state;
}

function makeUser(state: GatewayState, principal: string, opts: { role?: "user" | "admin"; password?: string | null } = {}): UserRecord {
  const user = state.users.createUser({
    email: `${principal}@example.test`,
    name: principal,
    password: opts.password ?? null,
    role: opts.role ?? "user",
  });
  if (!user) throw new Error(`fixture: could not create ${principal}`);
  return user;
}

function send(state: GatewayState, path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-requested-with": "co-workspace" };
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }));
}

function seedTenant(state: GatewayState, ws: string, opts: { owner?: string; teamKind?: "personal" | "shared"; ownerGroup?: string; archived?: boolean; variant?: string } = {}) {
  state.registry.upsert({
    tenantId: TENANT,
    variant: opts.variant ?? "co-architect",
    status: opts.archived ? "archived" : "ready",
    createdAt: iso(NOW - 86_400_000),
    projectDir: join(ws, "unused-tenant-project"),
    hermesHome: join(ws, "unused-tenant-home"),
    sessions: 2,
    inputTokens: 0,
    outputTokens: 0,
    ...(opts.owner ? { ownerPrincipal: opts.owner } : {}),
    ...(opts.teamKind ? { teamKind: opts.teamKind } : {}),
    ...(opts.ownerGroup ? { ownerGroup: opts.ownerGroup } : {}),
    ...(opts.archived ? { archivedAt: iso(NOW - 1_000) } : {}),
  });
}

/** An admin with a password and a FRESH session (records the current entitlement version). */
function adminToken(state: GatewayState, name = "root-admin"): string {
  const admin = makeUser(state, name, { role: "admin", password: "admin-password-1" });
  return state.users.createSession(admin.id);
}

describe("GET /admin/atlas — the admin page and its flag", () => {
  test("an admin with the flag ON gets the shell with no-store + Vary: Cookie", async () => {
    const ws = buildWorkspace();
    const state = makeState("page-on", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const res = await send(state, "/admin/atlas", { token });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("vary")).toBe("Cookie");
    const html = await res.text();
    expect(html).toContain("/admin/atlas/shell.js");
  });

  test("an admin with the flag OFF gets the disabled page; APIs 404 (design §Stages)", async () => {
    const ws = buildWorkspace();
    const state = makeState("page-off", ws);
    const token = adminToken(state);
    const page = await send(state, "/admin/atlas", { token });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Atlas is disabled");
    for (const p of ["/admin/atlas/teams", "/admin/atlas/users", "/admin/atlas/shell.js"]) {
      const res = await send(state, p, { token });
      expect(res.status).toBe(404);
    }
  });

  test("the admin check runs BEFORE the flag: a non-admin is redirected even with the flag off", async () => {
    const ws = buildWorkspace();
    const off = makeState("pre-flag-off", ws);
    const aliceOff = makeUser(off, "alice-off");
    const nonAdminOff = off.users.createSession(aliceOff.id);
    const redirectOff = await send(off, "/admin/atlas", { token: nonAdminOff });
    expect(redirectOff.status).toBe(302);
    expect(redirectOff.headers.get("location")).toBe("/");
    const on = makeState("pre-flag-on", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const aliceOn = makeUser(on, "alice-on");
    const nonAdminOn = on.users.createSession(aliceOn.id);
    const redirectOn = await send(on, "/admin/atlas", { token: nonAdminOn });
    expect(redirectOn.status).toBe(302);
    expect(redirectOn.headers.get("location")).toBe("/");
  });

  test("a signed-out page navigation passes through sign-in first (login-required), lands on the workspace in open mode", async () => {
    const ws = buildWorkspace();
    const open = makeState("anon-open", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const anonOpen = await send(open, "/admin/atlas");
    expect(anonOpen.status).toBe(302);
    expect(anonOpen.headers.get("location")).toBe("/");
    const gated = makeState("anon-gated", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true", CO_WORKSPACE_LOGIN_REQUIRED: "true" });
    const anonGated = await send(gated, "/admin/atlas");
    expect(anonGated.status).toBe(302);
    expect(anonGated.headers.get("location")).toBe("/login");
  });

  test("assets are admin-gated and never served without a session", async () => {
    const ws = buildWorkspace();
    const state = makeState("assets", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const js = await send(state, "/admin/atlas/shell.js", { token });
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    expect(js.headers.get("cache-control")).toBe("no-store");
    // The shared pure helpers are re-served under the admin gate so Atlas imports never
    // leave the admin entry point.
    const helpers = await send(state, "/admin/atlas/app-helpers.js", { token });
    expect(helpers.status).toBe(200);
    expect(await helpers.text()).toContain("recencyGroupLabel");
    const css = await send(state, "/admin/atlas/tokens.css", { token });
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    // Signed-out asset request → 401 (open mode: no session, no flag bypass).
    expect((await send(state, "/admin/atlas/shell.js")).status).toBe(401);
  });
});

describe("GET /admin/atlas/teams — the admin team index", () => {
  test("an administrator sees ALL tenants with display-name-only owners and cursor pagination", async () => {
    const ws = buildWorkspace();
    const state = makeState("teams", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const alice = makeUser(state, "alice");
    seedTenant(state, ws, { owner: alice.principal });
    const bob = makeUser(state, "bob-p", { role: "user", password: "bob-password-1" });
    state.users.renameUser(bob.id, "Bobby Tables");
    state.registry.upsert({
      tenantId: "gw-atlas-tenant-2",
      variant: "co-architect",
      status: "ready",
      createdAt: iso(NOW - 3_600_000),
      projectDir: join(ws, "p2"),
      hermesHome: join(ws, "h2"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: bob.principal,
    });
    const res = await send(state, "/admin/atlas/teams", { token });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("vary")).toBe("Cookie");
    const body = await res.json();
    expect(body.teams).toHaveLength(2);
    expect(typeof body.entitlementVersion).toBe("number");
    expect(body.asOf).toBeTruthy();
    // Owner view: display name + role ONLY — never the login principal, never email.
    const bobTeam = body.teams.find((t) => t.tenantId === "gw-atlas-tenant-2")!;
    expect(bobTeam.owner).toEqual({ name: "Bobby Tables", role: "user" });
    const flat = JSON.stringify(body);
    expect(flat).not.toContain("bob-p"); // the login principal never serializes
    expect(flat).not.toContain("bob-p@example.test"); // email never serializes
    expect(flat).not.toContain("principal"); // no principal key anywhere
    // Cursor pagination: stable sort (createdAt asc, then tenantId), page-by-page.
    const page1 = await (await send(state, "/admin/atlas/teams?limit=1", { token })).json();
    expect(page1.teams).toHaveLength(1);
    expect(page1.teams[0].tenantId).toBe(TENANT); // the older team first
    const res2 = await send(state, `/admin/atlas/teams?limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`, { token });
    const body2 = await res2.json();
    expect(body2.teams).toHaveLength(1);
    expect(body2.teams[0].tenantId).toBe("gw-atlas-tenant-2");
    expect(body2.nextCursor).toBeNull(); // exhausted
  });
});

describe("GET /admin/atlas/tenants/:id/support + members + user lens — admin read models", () => {
  test("an administrator reads the support projection; a nonexistent tenant 404s", async () => {
    const ws = buildWorkspace();
    const state = makeState("support", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const alice = makeUser(state, "alice");
    seedTenant(state, ws, { owner: alice.principal });
    const res = await send(state, `/admin/atlas/tenants/${TENANT}/support`, { token });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("co-architect");
    expect(body.spoke.hubRole).toBe("consumer");
    expect(body.assets.find((a) => a.asset === "accessibility-audit").status).toBe("observed");
    const missing = await send(state, "/admin/atlas/tenants/gw-atlas-nope/support", { token });
    expect(missing.status).toBe(404); // administrators receive a normal 404
  });

  test("the member list shows grant sources and writes an audit record", async () => {
    const ws = buildWorkspace();
    const state = makeState("members", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    state.users.createGroup({ groupId: "team-a", name: "Team A" });
    const alice = makeUser(state, "alice");
    state.users.addMembers("team-a", [alice.principal]);
    seedTenant(state, ws, { teamKind: "shared", ownerGroup: "team-a", ownerPrincipal: "group:team-a" });
    const res = await send(state, `/admin/atlas/tenants/${TENANT}/members`, { token });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].name).toBe(alice.name);
    expect(body.members[0].source).toContain("group membership");
    expect(body.members[0].groupName).toBe("Team A");
    expect(JSON.stringify(body)).not.toContain("alice@"); // no email anywhere
    expect(state.audit.list().some((e) => e.action === "atlas.members.read" && e.target === TENANT)).toBe(true);
  });

  test("the per-user lens shows teams with grant sources and writes an audit record", async () => {
    const ws = buildWorkspace();
    const state = makeState("lens", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const alice = makeUser(state, "alice");
    state.users.createGroup({ groupId: "team-a", name: "Team A" });
    state.users.addMembers("team-a", [alice.principal]);
    seedTenant(state, ws, { owner: alice.principal });
    state.registry.upsert({
      tenantId: "gw-atlas-shared-1",
      variant: "co-architect",
      status: "ready",
      createdAt: iso(NOW - 7_200_000),
      projectDir: join(ws, "p3"),
      hermesHome: join(ws, "h3"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      teamKind: "shared",
      ownerGroup: "team-a",
      ownerPrincipal: "group:team-a",
    });
    const res = await send(state, `/admin/atlas/users/${alice.id}/lens`, { token });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.subject.role).toBe("user");
    expect(body.adminCapability).toBe(false);
    expect(body.teams).toHaveLength(2);
    const owned = body.teams.find((t) => t.tenantId === TENANT)!;
    expect(owned.source).toBe("ownership");
    const shared = body.teams.find((t) => t.tenantId === "gw-atlas-shared-1")!;
    expect(shared.source).toContain("group membership (Team A)");
    expect(state.audit.list().some((e) => e.action === "atlas.lens.read")).toBe(true);
  });
});

describe("GET /admin/atlas/users — pagination, search floor, rate limit, minimization", () => {
  test("the list is paginated, display-name-only, and audited", async () => {
    const ws = buildWorkspace();
    const state = makeState("users", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    makeUser(state, "alice");
    makeUser(state, "bobby");
    const res = await send(state, "/admin/atlas/users?limit=1", { token });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users).toHaveLength(1);
    for (const u of body.users) {
      expect(Object.keys(u).sort()).toEqual(["disabled", "id", "name", "role"]); // no email, no principal
    }
    const page2 = await send(state, `/admin/atlas/users?limit=1&cursor=${encodeURIComponent(body.nextCursor)}`, { token });
    expect((await page2.json()).users).toHaveLength(1);
    expect(state.audit.list().some((e) => e.action === "atlas.users.list")).toBe(true);
  });

  test("search requires at least two characters", async () => {
    const ws = buildWorkspace();
    const state = makeState("search-floor", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    const one = await send(state, "/admin/atlas/users?q=a", { token });
    expect(one.status).toBe(400);
    const ok = await send(state, "/admin/atlas/users?q=al", { token });
    expect(ok.status).toBe(200);
    expect(state.audit.list().some((e) => e.action === "atlas.users.search")).toBe(true);
  });

  test("search is rate-limited per administrator", async () => {
    const ws = buildWorkspace();
    const state = makeState("search-rate", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const token = adminToken(state);
    let last = 200;
    for (let i = 0; i < 32; i++) {
      last = (await send(state, `/admin/atlas/users?q=ab${i}`, { token })).status;
    }
    expect(last).toBe(429);
    // A different administrator has their own bucket.
    const other = adminToken(state, "second-admin");
    expect((await send(state, "/admin/atlas/users?q=ab", { token: other })).status).toBe(200);
  });

  test("two administrators receive identical data for the same snapshot", async () => {
    const ws = buildWorkspace();
    const state = makeState("two-admins", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    makeUser(state, "alice");
    seedTenant(state, ws, { owner: "alice" });
    const t1 = adminToken(state, "admin-one");
    const t2 = adminToken(state, "admin-two");
    const a = await (await send(state, "/admin/atlas/teams", { token: t1 })).json();
    const b = await (await send(state, "/admin/atlas/teams", { token: t2 })).json();
    // Same snapshot → identical lists, counts and detail (asOf/version excluded — they are
    // per-response metadata, not data).
    expect(a.teams).toEqual(b.teams);
    expect(a.teams.length).toBe(b.teams.length);
    const ua = await (await send(state, "/admin/atlas/users", { token: t1 })).json();
    const ub = await (await send(state, "/admin/atlas/users", { token: t2 })).json();
    expect(ua.users).toEqual(ub.users);
  });
});

// ── webBuild participation ───────────────────────────────────────────────────

describe("/health webBuild", () => {
  test("the shell assets participate in the stale-tab guard (real mtimes, no repo mutation)", async () => {
    const ws = buildWorkspace();
    const state = makeState("wb", ws, { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const build = ((await (await send(state, "/health")).json()) as { webBuild: number }).webBuild;
    expect(build).toBeGreaterThan(0);
    const again = ((await (await send(state, "/health")).json()) as { webBuild: number }).webBuild;
    expect(again).toBe(build);
  });
});
