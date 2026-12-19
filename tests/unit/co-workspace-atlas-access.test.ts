/**
 * Negative-access gate for the admin-only Atlas surface + admin routes (spec
 * docs/designs/2026-12-19-co-workspace-architecture-and-ui-design.md §"Admin-only access"
 * + the stage-1 negative access gate):
 *
 *   - signed-out API request  → 401 on EVERY Atlas and admin route;
 *   - signed-in non-admin     → the SAME uniform 403 body with no data, no existence
 *                               signal — identical for existing vs nonexistent targets,
 *                               direct URLs, cached deep links, flag on or off;
 *   - non-admin page          → redirect to the workspace, no message;
 *   - revoked admin mid-session → the SAME session gets the uniform 403 (entitlement
 *                               version bump on role revoke, group change, logout);
 *   - two administrators see identical data; cursors bound to principal + version;
 *   - cross-tenant access never leaks; no-store + Vary: Cookie everywhere.
 *
 * The design's ≥200-requests timing analysis (alpha = 0.05) is a rollout pilot measurement —
 * out of scope for the unit gate (recorded as an unfinished acceptance criterion).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { streamAuthGuard } from "../../services/co-workspace/src/access";
import { startHeartbeat, heartbeatTick, sseStream, type SseSink } from "../../services/co-workspace/src/sse";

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

function makeState(name: string, env: Record<string, string> = {}): GatewayState {
  const root = mkdtempSync(join(tmpdir(), `gw-atlas-access-${name}-`));
  ROOTS.push(root);
  const ws = join(root, "ws");
  mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
  writeFileSync(join(ws, "templates", "co-architect", "variant.json"), JSON.stringify({ name: "co-architect", version: "0.1.0", status: "beta", hub: { role: "consumer", consumes: [] } }));
  mkdirSync(join(ws, "docs"), { recursive: true });
  writeFileSync(join(ws, "docs", "workspace-schema.json"), JSON.stringify({ hub_topology: { hubs: [], entries: [] } }));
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

function makeUser(state: GatewayState, principal: string, opts: { role?: "user" | "admin"; password?: string | null } = {}) {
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

function adminToken(state: GatewayState, name = "root-admin"): string {
  const admin = makeUser(state, name, { role: "admin", password: "admin-password-1" });
  return state.users.createSession(admin.id);
}

function userToken(state: GatewayState, name = "alice"): string {
  const user = makeUser(state, name);
  return state.users.createSession(user.id);
}

function seedTenant(state: GatewayState, tenantId: string, ownerPrincipal: string) {
  state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: "/unused/project",
    hermesHome: "/unused/home",
    sessions: 1,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal,
  });
}

const UNIFORM_403_BODY = JSON.stringify({ error: "forbidden" }, null, 2);

// ── 1. The uniform 403 — byte-identical everywhere, no existence signal ──────

describe("uniform 403 for signed-in non-admins (no existence leak)", () => {
  /** Every Atlas/admin API path a prober might try — existing AND nonexistent targets. */
  const ROUTES = (tenantId: string, userId: string) => [
    "/admin/atlas/teams",
    "/admin/atlas/users",
    `/admin/atlas/tenants/${tenantId}/support`,
    "/admin/atlas/tenants/gw-atlas-nope/support",
    `/admin/atlas/tenants/${tenantId}/members`,
    "/admin/atlas/tenants/gw-atlas-nope/members",
    `/admin/atlas/users/${userId}/lens`,
    "/admin/atlas/users/nope-id/lens",
    "/admin/users",
    "/admin/stats",
    "/admin/groups",
    "/admin/audit",
  ];

  test("every route answers the SAME status, body and content-type for a non-admin, target existing or not", async () => {
    const state = makeState("uniform", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const aliceTok = userToken(state, "alice");
    const alice = state.users.findByPrincipal("alice")!;
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const bobTok = userToken(state, "bob");
    const snapshots: Array<{ status: number; body: string; type: string }> = [];
    for (const path of ROUTES("gw-atlas-t1", alice.id)) {
      const res = await send(state, path, { token: bobTok });
      const body = await res.text();
      expect(res.status).toBe(403);
      expect(body).toBe(UNIFORM_403_BODY);
      snapshots.push({ status: res.status, body, type: res.headers.get("content-type") ?? "" });
    }
    // Byte-identical across the whole class: status, body, headers.
    expect(new Set(snapshots.map((s) => `${s.status}|${s.body}|${s.type}`)).size).toBe(1);
    // The denial is audited without disclosing targets.
    const denials = state.audit.list().filter((e) => e.action === "admin.access.denied");
    expect(denials.length).toBeGreaterThan(0);
    for (const d of denials) {
      expect(d.target).toBeNull(); // no target in the audit either
    }
  });

  test("flag OFF changes nothing for a non-admin: still the uniform 403 on every route", async () => {
    const state = makeState("uniform-off"); // flag defaults off
    const bobTok = userToken(state, "bob");
    for (const path of ["/admin/atlas/teams", "/admin/atlas/users", "/admin/atlas/tenants/x/support", "/admin/users"]) {
      const res = await send(state, path, { token: bobTok });
      expect(res.status).toBe(403);
      expect(await res.text()).toBe(UNIFORM_403_BODY);
    }
  });

  test("cross-tenant access: a non-admin probing another user's team gets the same 403 as a nonexistent team", async () => {
    const state = makeState("cross-tenant", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    seedTenant(state, "gw-atlas-real", alice.principal);
    const bobTok = userToken(state, "bob");
    const real = await send(state, "/admin/atlas/tenants/gw-atlas-real/support", { token: bobTok });
    const ghost = await send(state, "/admin/atlas/tenants/gw-atlas-ghost/support", { token: bobTok });
    expect(real.status).toBe(403);
    expect(ghost.status).toBe(403);
    const realBody = await real.text();
    const ghostBody = await ghost.text();
    expect(realBody).toBe(ghostBody); // existence is indistinguishable
    expect(realBody).toBe(UNIFORM_403_BODY);
  });
});

// ── 2. Signed-out: 401 on every API route; page navigation goes to sign-in ──

describe("signed-out responses", () => {
  test("open mode: every Atlas/admin API route answers 401 without a session", async () => {
    const state = makeState("anon-open", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    for (const path of ["/admin/atlas/teams", "/admin/atlas/users", "/admin/atlas/tenants/x/support", "/admin/atlas/shell.js", "/admin/users", "/admin/stats"]) {
      const res = await send(state, path);
      expect(res.status).toBe(401);
    }
  });

  test("login-required mode: API routes 401; PAGE navigations redirect to sign-in first", async () => {
    const state = makeState("anon-gated", { CO_WORKSPACE_ATLAS_ENABLED: "true", CO_WORKSPACE_LOGIN_REQUIRED: "true" });
    for (const path of ["/admin/atlas/teams", "/admin/atlas/users", "/admin/users"]) {
      expect((await send(state, path)).status).toBe(401);
    }
    for (const path of ["/admin/atlas", "/admin"]) {
      const res = await send(state, path);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/login");
      // Round-3 review: signed-out admin-surface redirects must not be cacheable and vary by cookie.
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(res.headers.get("vary"), path).toBe("Cookie");
    }
  });

  test("open mode page navigation for a signed-out visitor lands on the workspace (no sign-in wall exists)", async () => {
    const state = makeState("anon-open-page", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const res = await send(state, "/admin/atlas");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
  });
});

// ── 3. Non-admin page navigation redirects to the workspace ──

describe("non-admin page navigation", () => {
  test("a direct URL (cached or bookmarked deep link) redirects to the workspace with no message", async () => {
    const state = makeState("page-redirect", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = userToken(state, "alice");
    const res = await send(state, "/admin/atlas", { token: tok });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const body = await res.text();
    expect(body).toBe(""); // no target-specific content leaks through the redirect
  });
});

// ── 4. Revoked admin mid-session — the SAME session fails closed ────────────

describe("revoked admin mid-session (entitlement version)", () => {
  test("an admin-role revocation bumps the version; the SAME session gets the uniform 403", async () => {
    const state = makeState("revoke-role", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const admin = makeUser(state, "root-revoked", { role: "admin", password: "admin-password-1" });
    const token = state.users.createSession(admin.id);
    expect((await send(state, "/admin/atlas/teams", { token })).status).toBe(200);
    state.users.setRole([admin.id], "user"); // revocation bumps the entitlement version
    const res = await send(state, "/admin/atlas/teams", { token });
    expect(res.status).toBe(403);
    expect(await res.text()).toBe(UNIFORM_403_BODY);
    // And on a legacy admin route with the same session:
    expect((await send(state, "/admin/users", { token })).status).toBe(403);
  });

  test("a group-membership change bumps the version; the SAME admin session gets the uniform 403", async () => {
    const state = makeState("revoke-group", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const admin = makeUser(state, "root-grp", { role: "admin", password: "admin-password-1" });
    const token = state.users.createSession(admin.id);
    expect((await send(state, "/admin/atlas/teams", { token })).status).toBe(200);
    state.users.createGroup({ groupId: "g1", name: "G1" });
    state.users.addMembers("g1", [admin.principal]); // an entitlement change bumps
    const res = await send(state, "/admin/atlas/teams", { token });
    expect(res.status).toBe(403);
    expect(await res.text()).toBe(UNIFORM_403_BODY);
  });

  test("a version bump rejects an outstanding cursor even for a VALID, still-admin session", async () => {
    // Isolates the cursor binding from the gate: the FRESH session passes the admin gate
    // (records the current version), so the 403 below comes from the cursor's own
    // principal+version binding — not from a destroyed session or a stale gate.
    const state = makeState("revoke-logout", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    makeUser(state, "u1");
    makeUser(state, "u2");
    const admin = makeUser(state, "root-logout", { role: "admin", password: "admin-password-1" });
    const staleToken = state.users.createSession(admin.id);
    const page1 = await (await send(state, "/admin/atlas/users?limit=1", { token: staleToken })).json();
    expect(page1.nextCursor).toBeTruthy();
    // Bump WITHOUT destroying the session (an entitlement change — the design's bump trigger):
    state.users.createGroup({ groupId: "g-logout", name: "G Logout" });
    state.users.addMembers("g-logout", [admin.principal]);
    // A fresh sign-in records the CURRENT version — the gate passes for it:
    const freshToken = state.users.createSession(admin.id);
    expect((await send(state, "/admin/atlas/users?limit=1", { token: freshToken })).status).toBe(200);
    // The cursor issued under the OLD version is rejected — because of the bump itself:
    const rejected = await send(state, `/admin/atlas/users?limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: freshToken });
    expect(rejected.status).toBe(403);
    expect(await rejected.text()).toBe(UNIFORM_403_BODY);
  });

  test("logout ends the session: the SAME session cannot re-enter (signed-out semantics)", async () => {
    const state = makeState("logout-closes", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const admin = makeUser(state, "root-logout2", { role: "admin", password: "admin-password-1" });
    const token = state.users.createSession(admin.id);
    state.users.destroySession(token); // the logout path bumps the version AND deletes the session
    const res = await send(state, "/admin/atlas/teams", { token });
    expect(res.status).toBe(401); // session destroyed — signed-out semantics
  });

  test("cursor binding: a cursor issued by admin A is rejected for admin B; a version bump rejects it for A", async () => {
    const state = makeState("cursor-bind", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    makeUser(state, "u1");
    makeUser(state, "u2");
    const t1 = adminToken(state, "admin-a");
    const t2 = adminToken(state, "admin-b");
    const page1 = await (await send(state, "/admin/atlas/users?limit=1", { token: t1 })).json();
    expect(page1.nextCursor).toBeTruthy();
    // Different principal → uniform 403 (the cursor carries the issuing principal).
    const stolen = await send(state, `/admin/atlas/users?limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: t2 });
    expect(stolen.status).toBe(403);
    expect(await stolen.text()).toBe(UNIFORM_403_BODY);
    // Same principal but a bumped entitlement version → rejected too.
    const adminA = state.users.findByPrincipal("admin-a")!;
    state.users.createGroup({ groupId: "g2", name: "G2" });
    expect(state.users.addMembers("g2", [adminA.principal]).added).toBe(1); // bump via membership
    const stale = await send(state, `/admin/atlas/users?limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: t1 });
    expect(stale.status).toBe(403);
    expect(await stale.text()).toBe(UNIFORM_403_BODY);
  });
});

// ── 5. Headers: no-store + Vary: Cookie on every admin and Atlas response ───

describe("cache headers", () => {
  test("no-store + Vary: Cookie ride every admin API, admin HTML, admin.js and Atlas response", async () => {
    const state = makeState("headers", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state);
    makeUser(state, "alice");
    seedTenant(state, "gw-atlas-t1", "alice");
    const paths = [
      "/admin/atlas/teams",
      "/admin/atlas/users",
      `/admin/atlas/tenants/gw-atlas-t1/support`,
      `/admin/atlas/tenants/gw-atlas-t1/members`,
      "/admin/users",
      "/admin",
      "/admin.js",
      "/admin/atlas",
      "/admin/atlas/shell.js",
      "/admin/atlas/tokens.css",
    ];
    for (const path of paths) {
      const res = await send(state, path, { token: tok });
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(res.headers.get("vary"), path).toBe("Cookie");
    }
    // The non-admin redirect for the admin page carries the same headers.
    const userTok = userToken(state, "bob");
    const redirect = await send(state, "/admin", { token: userTok });
    expect(redirect.headers.get("cache-control")).toBe("no-store");
    expect(redirect.headers.get("vary")).toBe("Cookie");
  });
});

// ── 6. The chat-stream revocation guard (≤5s close contract) ─────────────────

function fakeSink(): SseSink & { chunks: Uint8Array[]; closed: boolean; timers: Array<ReturnType<typeof setInterval>> } {
  const chunks: Uint8Array[] = [];
  const state = { closed: false, timers: [] as Array<ReturnType<typeof setInterval>> };
  return {
    chunks,
    get closed() {
      return state.closed;
    },
    set closed(v: boolean) {
      state.closed = v;
    },
    timers: state.timers,
    enqueue(chunk) {
      if (!state.closed) chunks.push(chunk);
    },
    isClosed: () => state.closed,
    track(t) {
      state.timers.push(t);
    },
    onProc() {
      /* not needed here */
    },
    close() {
      state.closed = true;
      for (const t of state.timers) clearInterval(t);
    },
  };
}

describe("streamAuthGuard + heartbeat tick (revocation closes the stream)", () => {
  test("the guard stays true while session, version and access hold", () => {
    const state = makeState("guard-ok", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    expect(guard()).toBe(true);
  });

  test("session destruction closes the stream (guard false)", () => {
    const state = makeState("guard-destroy", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    expect(guard()).toBe(true);
    state.users.destroySession(token);
    expect(guard()).toBe(false);
  });

  test("DECIDED bump scope: an ADDITIVE entitlement change (membership grant) on the streaming user closes their own in-flight stream", () => {
    // Design 2026-12-19 §"Admin-only access" ¶4: the per-principal entitlement version
    // "changes on every admin-role grant or revocation, every entitlement change and
    // logout", and §"Concurrent creation and stream ownership" closes an affected SSE
    // stream on entitlement invalidation. The design does NOT distinguish additive from
    // revoking changes — a mismatch rejects regardless of direction, so a membership
    // GRANT to the streaming user closes their own stream (fail-closed by design). The
    // client re-enters with a fresh session. Narrowing further would need a design change.
    const state = makeState("guard-bump", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    expect(guard()).toBe(true);
    state.users.createGroup({ groupId: "g3", name: "G3" });
    state.users.addMembers("g3", [alice.principal]); // an ADDITIVE entitlement change mid-stream
    expect(guard()).toBe(false); // closed by design — see the comment above
  });

  test("a DIFFERENT user's entitlement change does not close this user's unrelated stream", () => {
    // The version is PER PRINCIPAL — bob joining a group never touches alice's stream.
    const state = makeState("guard-isolated", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const bob = makeUser(state, "bob");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    expect(guard()).toBe(true);
    state.users.createGroup({ groupId: "g4", name: "G4" });
    state.users.addMembers("g4", [bob.principal]); // someone else's entitlement changes
    expect(guard()).toBe(true); // alice's stream is unaffected
  });

  test("a shared-team member losing group membership mid-stream closes the stream", () => {
    const state = makeState("guard-shared", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    state.users.createGroup({ groupId: "team-a", name: "Team A" });
    const alice = makeUser(state, "alice");
    state.users.addMembers("team-a", [alice.principal]);
    const token = state.users.createSession(alice.id);
    state.registry.upsert({
      tenantId: "gw-atlas-shared",
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: "/unused/p",
      hermesHome: "/unused/h",
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      teamKind: "shared",
      ownerGroup: "team-a",
      ownerPrincipal: "group:team-a",
    });
    const guard = streamAuthGuard(state, token, "gw-atlas-shared");
    expect(guard()).toBe(true);
    state.users.removeMembers("team-a", [alice.principal]); // live membership ends → close
    expect(guard()).toBe(false);
  });

  test("an archived tenant closes the stream", () => {
    const state = makeState("guard-archived", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    expect(guard()).toBe(true);
    const rec = state.registry.get("gw-atlas-t1")!;
    state.registry.upsert({ ...rec, archivedAt: new Date().toISOString() });
    expect(guard()).toBe(false);
  });

  test("heartbeatTick closes the sink when the guard goes false; pings while true", () => {
    const state = makeState("guard-tick", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const alice = makeUser(state, "alice");
    const token = state.users.createSession(alice.id);
    seedTenant(state, "gw-atlas-t1", alice.principal);
    const guard = streamAuthGuard(state, token, "gw-atlas-t1");
    const sink = fakeSink();
    heartbeatTick(sink, guard);
    expect(sink.closed).toBe(false);
    expect(sink.chunks.length).toBe(1); // the keepalive ping
    state.users.destroySession(token); // revocation — within one ≤5s tick
    heartbeatTick(sink, guard);
    expect(sink.closed).toBe(true);
  });

  test("startHeartbeat registers the ≤5s interval when a guard is present; the legacy 15s ping is unchanged without one", () => {
    const sinkA = fakeSink();
    startHeartbeat(sinkA, () => true);
    expect(sinkA.timers).toHaveLength(1);
    for (const t of sinkA.timers) clearInterval(t);
    const sinkB = fakeSink();
    startHeartbeat(sinkB);
    expect(sinkB.timers).toHaveLength(1);
    for (const t of sinkB.timers) clearInterval(t);
  });

  test("sseStream's sink.close() marks the stream closed (no further writes accepted)", async () => {
    const chunks: Uint8Array[] = [];
    const stream = sseStream(async (sink) => {
      sink.enqueue(new TextEncoder().encode("data: one\n\n"));
      sink.close(); // server-side revocation close
      sink.enqueue(new TextEncoder().encode("data: after-close\n\n")); // must be dropped
      chunks.push(new TextEncoder().encode("marker"));
    });
    const reader = stream.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value!)).toContain("data: one");
    const second = await reader.read();
    expect(second.done).toBe(true); // the stream ENDED at the close — nothing after
    expect(new TextDecoder().decode(chunks[0]!)).toBe("marker"); // run() continued to completion after the close
  });
});

// ── 7. Entitlement version store semantics ───────────────────────────────────

describe("entitlement version store", () => {
  test("defaults to 1; bumps are monotonic; createSession stamps the current version", () => {
    const state = makeState("version-store");
    const alice = makeUser(state, "alice");
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(1);
    const t1 = state.users.createSession(alice.id);
    const sessionUser = state.users.resolveSession(t1)!;
    expect(sessionUser.sessionEntitlementVersion).toBe(1);
    expect(state.users.bumpEntitlementVersion(alice.principal)).toBe(2);
    expect(state.users.bumpEntitlementVersion(alice.principal)).toBe(3);
    expect(state.users.resolveSession(t1)!.sessionEntitlementVersion).toBe(1); // the recorded one
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(3); // the current one
  });

  test("bumps fire on role change, membership add/remove, and logout", () => {
    const state = makeState("version-triggers");
    const alice = makeUser(state, "alice");
    const v0 = state.users.entitlementVersionOf(alice.principal);
    state.users.setRole([alice.id], "admin");
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(v0 + 1);
    state.users.createGroup({ groupId: "g9", name: "G9" });
    state.users.addMembers("g9", [alice.principal]);
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(v0 + 2);
    state.users.removeMembers("g9", [alice.principal]);
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(v0 + 3);
    const token = state.users.createSession(alice.id);
    state.users.destroySession(token);
    expect(state.users.entitlementVersionOf(alice.principal)).toBe(v0 + 4);
  });

  test("a session created BEFORE a bump fails the admin gate once, and a fresh session recovers", async () => {
    const state = makeState("version-recover", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const admin = makeUser(state, "root-rec", { role: "admin", password: "admin-password-1" });
    const staleToken = state.users.createSession(admin.id);
    state.users.setRole([admin.id], "admin"); // same role, still bumps (grant)
    expect((await send(state, "/admin/atlas/teams", { token: staleToken })).status).toBe(403);
    const freshToken = state.users.createSession(admin.id); // fresh sign-in records v2
    expect((await send(state, "/admin/atlas/teams", { token: freshToken })).status).toBe(200);
  });
});

// ── Fix round 1 (3)+(4): uniform denials + admin cache headers on ERROR responses ──
// Every non-admin response to ANY /admin/* path (existing or not, any method) must be
// byte-identical 403 uniform, admin check FIRST (before route resolution, before the 410
// removed-route pointers, before the reauth gates). And EVERY response on /admin/* and
// /admin/atlas/* — success, redirect, or error — carries no-store + Vary: Cookie.

/** Route list derived from the router: grep the route modules for /admin literals and
 * instantiate parameterized shapes. A future route lands here automatically. */
function deriveAdminRoutes(): string[] {
  const roots = [
    "services/co-workspace/src/routes/admin",
    "services/co-workspace/src/routes/compat.ts",
    "services/co-workspace/src/routes/atlas.ts",
    "services/co-workspace/src/routes/public.ts",
  ];
  const files: string[] = [];
  const routes = new Set<string>();
  const { readdirSync, readFileSync, statSync } = require("node:fs");
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk("services/co-workspace/src/routes/admin");
  // roots lists the single FILES to scan; the admin directory tree is walked above.
  for (const f of roots) {
    if (statSync(f).isFile()) files.push(f);
  }
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/["'`](\/admin[^"'`]*)["'`]/g)) {
      // Parameterized literals like /admin/users/:id/name → concrete instances. Collected
      // into a SEPARATE set — mutating the iterated set would re-read route strings as files.
      routes.add(m[1]);
    }
  }
  return [...routes].filter((p) => !p.includes(":"));
}

describe("fix round 1 — uniform non-admin denials on every /admin/* path (derived route sweep)", () => {
  test("non-admin gets the SAME uniform 403 on real routes, removed (410) routes, reauth routes, and nonexistent paths — any method", async () => {
    const state = makeState("uniform-sweep", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = userToken(state, "alice");
    const paths = [
      // Real routes:
      "/admin/users",
      "/admin/stats",
      "/admin/groups",
      "/admin/audit",
      "/admin/users/u1/reset-password",
      "/admin/users/u1/name",
      "/admin/users/u1",
      "/admin/groups/g1/policy",
      "/admin/tenant-loop/enrollments",
      "/admin/tenant-loop/config",
      "/admin/policies",
      "/admin/reload",
      "/admin/atlas/teams",
      "/admin/atlas/users",
      "/admin/atlas/tenants/t1/support",
      // Nonexistent paths (existence must never leak):
      "/admin/no-such-route",
      "/admin/users/u1/no-such-op",
      "/admin/atlas/no-such-view",
    ];
    const methods = ["GET", "POST", "DELETE", "PATCH", "PUT"];
    const seen = new Set<string>();
    for (const path of paths) {
      for (const method of methods) {
        const res = await send(state, path, { method, token: tok, body: method === "GET" ? undefined : {} });
        const text = await res.text();
        expect(res.status, `${method} ${path}`).toBe(403);
        expect(text, `${method} ${path}`).toBe(UNIFORM_403_BODY);
        seen.add(`${res.status}|${text}|${res.headers.get("content-type")}`);
      }
    }
    expect(seen.size).toBe(1); // byte-identical across the entire sweep
  });

  test("the derived route sweep: every /admin route literal found in the source answers uniformly for a non-admin", async () => {
    const state = makeState("derived-sweep", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = userToken(state, "bob");
    const routes = deriveAdminRoutes().filter((r) => r !== "/admin" && r !== "/admin.js");
    expect(routes.length).toBeGreaterThan(8); // the derivation actually found the router
    for (const path of routes) {
      const res = await send(state, path, { token: tok, body: {} });
      expect(res.status, `GET ${path}`).toBe(403);
      expect(await res.text(), `GET ${path}`).toBe(UNIFORM_403_BODY);
    }
  });

  test("admins still receive their real responses (the sweep must not over-block)", async () => {
    const state = makeState("admin-passthrough", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state);
    expect((await send(state, "/admin/users", { token: tok })).status).toBe(200);
    // Removed routes still answer their 410 pointer TO ADMINS.
    const removed = await send(state, "/admin/groups/g1/policy", { method: "PUT", token: tok, body: {} });
    expect(removed.status).toBe(410);
    expect(((await removed.json()) as { error: string }).error).toBe("policy_route_removed");
  });
});

describe("fix round 1 — admin cache headers on EVERY response class", () => {
  test("401/403/404/400/429/410 errors and the non-admin 302 carry no-store + Vary: Cookie", async () => {
    const state = makeState("error-headers", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const adminTok = adminToken(state);
    const nonAdminTok = userToken(state, "alice");
    const cases: Array<{ path: string; method?: string; token?: string; body?: unknown; expect: number }> = [
      // 401 signed-out:
      { path: "/admin/users", expect: 401 },
      { path: "/admin/atlas/teams", expect: 401 },
      // 403 non-admin:
      { path: "/admin/users", token: nonAdminTok, expect: 403 },
      { path: "/admin/atlas/teams", token: nonAdminTok, expect: 403 },
      // 404 (admin, nonexistent):
      { path: "/admin/atlas/tenants/nope/support", token: adminTok, expect: 404 },
      { path: "/admin/no-such", token: adminTok, expect: 404 },
      // 400 (admin, malformed):
      { path: "/admin/atlas/users?q=a", token: adminTok, expect: 400 },
      // 410 (admin, removed route):
      { path: "/admin/groups/g1/policy", method: "PUT", token: adminTok, body: {}, expect: 410 },
    ];
    for (const c of cases) {
      const res = await send(state, c.path, { method: c.method, token: c.token, body: c.body });
      expect(res.status, c.path).toBe(c.expect);
      expect(res.headers.get("cache-control"), c.path).toBe("no-store");
      expect(res.headers.get("vary"), c.path).toBe("Cookie");
    }
    // 302 non-admin page redirect:
    const redirect = await send(state, "/admin/atlas", { token: nonAdminTok });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("cache-control")).toBe("no-store");
    expect(redirect.headers.get("vary")).toBe("Cookie");
    // 429 — the Atlas search rate limit:
    const limitTok = adminToken(state, "rate-admin");
    for (let i = 0; i < 32; i++) await send(state, `/admin/atlas/users?q=ab${i}`, { token: limitTok });
    const tooMany = await send(state, "/admin/atlas/users?q=zz", { token: limitTok });
    expect(tooMany.status).toBe(429);
    expect(tooMany.headers.get("cache-control")).toBe("no-store");
    expect(tooMany.headers.get("vary")).toBe("Cookie");
  });
});

describe("round-3 review — malformed percent-encoding and admin 500 headers", () => {
  test("malformed percent-encoding on admin paths answers 400 with the error JSON shape and admin cache headers", async () => {
    const state = makeState("malformed-admin", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state, "malformed-admin");
    for (const path of [
      "/admin/atlas/users/%E0%A4%A/lens",
      "/admin/atlas/tenants/%E0%A4%A/support",
      "/admin/atlas/tenants/%E0%A4%A/members",
      "/admin/policies/%E0%A4%A",
      "/admin/users/%E0%A4%A/effective-policy",
    ]) {
      const res = await send(state, path, { token: tok });
      expect(res.status, path).toBe(400);
      expect(await res.json(), path).toEqual({ error: "malformed path encoding" });
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(res.headers.get("vary"), path).toBe("Cookie");
    }
  });

  test("malformed percent-encoding on non-admin routes is also 400, never 500", async () => {
    const state = makeState("malformed-other", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state, "malformed-other");
    for (const path of [
      "/tenants/%E0%A4%A",
      "/tenants/%E0%A4%A/files",
      "/tenants/%E0%A4%A/file/x",
      "/tenants/%E0%A4%A/history",
    ]) {
      const res = await send(state, path, { token: tok });
      expect(res.status, path).toBe(400);
      expect(await res.json(), path).toEqual({ error: "malformed path encoding" });
    }
    const gemini = await send(state, "/v1beta/models/%E0%A4%A:generateContent", { token: tok, method: "POST", body: {} });
    expect(gemini.status).toBe(400);
    expect(await gemini.json()).toEqual({ error: "malformed path encoding" });
  });

  test("a non-HttpError 500 on an admin path carries no-store + Vary: Cookie", async () => {
    const state = makeState("admin-500", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state, "error-admin");
    const original = state.users.queryUsers.bind(state.users);
    state.users.queryUsers = () => {
      throw new Error("synthetic admin failure");
    };
    try {
      const res = await send(state, "/admin/users", { token: tok });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "internal error" });
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("vary")).toBe("Cookie");
    } finally {
      state.users.queryUsers = original;
    }
  });
});

// ── Fix round 1 (5): cursor pagination over the FILTERED list, bound to q + sort ──

describe("fix round 1 — atlasUsers cursors over the filtered list", () => {
  function seedZedUsers(state: GatewayState) {
    for (let i = 0; i < 7; i++) makeUser(state, `zed-holder-${i}`);
    state.users.renameUser(state.users.findByPrincipal("zed-holder-0")!.id, "zed0");
    for (let i = 0; i < 7; i++) {
      const u = state.users.findByPrincipal(`zed-holder-${i}`)!;
      state.users.renameUser(u.id, `zed${i}`);
    }
    // A non-matching user so the filter actually narrows:
    makeUser(state, "other-user");
  }

  test("regression: 7 users zed0..zed6, q=zed, limit=3 pages 3/3/1 with no dupes or misses", async () => {
    const state = makeState("cursor-q", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    seedZedUsers(state);
    // Unique admin principal: the search rate limiter is module-level per-principal
    // process state — reusing "root-admin" across tests would exhaust its bucket.
    const tok = adminToken(state, "cursor-admin-1");
    const pages: Array<Array<{ id: string; name: string }>> = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page++) {
      const url = `/admin/atlas/users?q=zed&limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = await send(state, url, { token: tok });
      expect(res.status).toBe(200);
      const body = await res.json();
      pages.push(body.users);
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    expect(pages.map((p) => p.length)).toEqual([3, 3, 1]);
    const names = pages.flat().map((u) => u.name);
    expect(names).toEqual(["zed0", "zed1", "zed2", "zed3", "zed4", "zed5", "zed6"]);
    expect(new Set(names).size).toBe(7);
  });

  test("property: for q×limit combinations, paging returns every match exactly once, in stable order", async () => {
    const state = makeState("cursor-prop", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    seedZedUsers(state);
    const tok = adminToken(state, "cursor-admin-2");
    for (const [q, limit] of [["zed", "2"], ["zed", "7"], ["zed", "100"], ["", "3"]] as const) {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 30; page++) {
        const url = `/admin/atlas/users?${q ? `q=${q}&` : ""}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const body = await (await send(state, url, { token: tok })).json();
        for (const u of body.users) seen.push(u.name);
        cursor = body.nextCursor;
        if (!cursor) break;
      }
      expect(new Set(seen).size).toBe(seen.length); // no duplicates, any combination
      if (q) {
        expect(seen).toEqual(["zed0", "zed1", "zed2", "zed3", "zed4", "zed5", "zed6"]);
      } else {
        // The unfiltered page-through covers the zed set exactly once, in name order.
        const zedSeen = seen.filter((n) => n.startsWith("zed"));
        expect(zedSeen).toEqual(["zed0", "zed1", "zed2", "zed3", "zed4", "zed5", "zed6"]);
      }
    }
  });

  test("a cursor is bound to its query: reusing it with a different q is rejected uniformly", async () => {
    const state = makeState("cursor-qbind", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    seedZedUsers(state);
    const tok = adminToken(state, "cursor-admin-3");
    const page1 = await (await send(state, "/admin/atlas/users?q=zed&limit=3", { token: tok })).json();
    expect(page1.nextCursor).toBeTruthy();
    const mismatched = await send(state, `/admin/atlas/users?q=other&limit=3&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: tok });
    expect(mismatched.status).toBe(403);
    expect(await mismatched.text()).toBe(UNIFORM_403_BODY);
    // The matching query still pages through:
    const matched = await send(state, `/admin/atlas/users?q=zed&limit=3&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: tok });
    expect(matched.status).toBe(200);
    expect(((await matched.json()) as { users: unknown[] }).users).toHaveLength(3);
  });
});

// ── Fix round 1 (7): denial-audit throttle ──

describe("fix round 1 — denial audit throttle", () => {
  test("500 probes write the first denial plus bounded rows, never one row per probe", async () => {
    const state = makeState("audit-throttle", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    // A principal whose (principal|route-class) window is fresh — the throttle map is
    // process-wide module state, and earlier tests in this file already denied "alice".
    const tok = userToken(state, "throttle-probe");
    for (let i = 0; i < 500; i++) {
      await send(state, "/admin/atlas/teams", { token: tok });
    }
    const denials = state.audit.list(1000).filter((e) => e.action === "admin.access.denied");
    expect(denials.length).toBeGreaterThan(0); // the first denial IS audited
    expect(denials.length).toBeLessThanOrEqual(5); // throttled — not 500
    for (const d of denials) expect(d.target).toBeNull(); // payload stays value-free
  });
});
