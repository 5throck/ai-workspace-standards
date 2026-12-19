import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SERVICE_ROOT } from "../config";
import { readDelegationTickets, tenantSupportView } from "../atlas";
import { adminResponseHeaders, HttpError, jsonResponse, withAdminHeaders } from "../http";
import { requireAdminEntitlement, isCurrentAdmin, ADMIN_FORBIDDEN_MESSAGE } from "../access";
import { RateLimiter } from "../hardening";
import type { GatewayState } from "../state";
import type { TenantRecord } from "../tenant";
import type { UserRecord } from "../users";
import type { Ctx } from "./ctx";

/**
 * Atlas — the ADMINISTRATOR's team index and hub-and-spoke support topology (spec
 * docs/designs/2026-12-19-co-workspace-architecture-and-ui-design.md, §"Admin-only access",
 * §"Admin user awareness", stage 3-4 read models). Lives in the ADMIN entry point only.
 *
 * Access contract (enforced here, server-authoritative, BEFORE the Atlas flag is read):
 *   - signed-out API request          → 401 (as for other gateway APIs; page GETs are
 *                                        already redirected to /login by the global gate
 *                                        under loginRequired);
 *   - signed-in non-admin API request → 403 with a UNIFORM body (`{"error":"forbidden"}`)
 *                                        and no data — identical whether or not the target
 *                                        exists, revealing no team, ticket, user or project;
 *   - non-admin page navigation       → redirect to the workspace, no message;
 *   - admin + flag off                → "disabled" page on navigation, 404 from APIs;
 *   - admin + flag on                 → full data set (the role is global; every admin sees
 *                                        identical data), field-level minimization and read
 *                                        auditing apply.
 *
 * Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
 *
 * Minimization (design §"Admin user awareness"): users are identified by DISPLAY NAME and
 * ROLE only — Atlas never serializes email or free-text fields. Cursor pagination is bound
 * to the requesting principal AND the entitlement version; a cursor issued before a bump is
 * rejected. Audited reads (per the design's list): per-user lens views, team member lists,
 * user/member searches and exports — each records the administrator, the subject or query
 * scope, and the time.
 */

// ── Cursor store (design §"Browser architecture": cursors bound to principal + version) ──
// In-memory, per-process: a gateway restart invalidates every cursor — fail-closed.
interface CursorRecord {
  principal: string;
  version: number;
  kind: "teams" | "users";
  /** The normalized search query the cursor was issued under — a cursor is only valid
   * for the same filtered view (fix round 1 review item 5). */
  q: string;
  /** The stable sort the cursor was issued under. */
  sort: string;
  lastKey: string;
}
const cursorStore = new Map<string, CursorRecord>();
const CURSOR_TTL_MS = 15 * 60 * 1000;
type CursorEntry = CursorRecord & { expiresAt: number };
function issueCursor(record: Omit<CursorEntry, "expiresAt">): string {
  // Opportunistic sweep — cursors are small; the map cannot grow unbounded mid-process.
  const now = Date.now();
  for (const [id, c] of cursorStore) if ((c as CursorEntry).expiresAt <= now) cursorStore.delete(id);
  const id = crypto.randomUUID();
  cursorStore.set(id, { ...record, expiresAt: now + CURSOR_TTL_MS } as CursorEntry);
  return id;
}
function consumeCursor(
  id: string,
  principal: string,
  version: number,
  kind: CursorRecord["kind"],
  q: string,
  sort: string,
): CursorRecord {
  const rec = cursorStore.get(id) as CursorEntry | undefined;
  if (!rec || rec.expiresAt <= Date.now()) {
    cursorStore.delete(id);
    throw new HttpError(400, "invalid or expired cursor");
  }
  // Bound to the principal AND the entitlement version (design §"Browser architecture")
  // AND the query/sort the filtered view was issued under (fix round 1 review item 5):
  // any change rejects it — the response for the new state is the uniform 403. The
  // binding is validated BEFORE the single-use delete, so a mismatched continuation
  // does not destroy the cursor for its legitimate query.
  if (rec.principal !== principal || rec.version !== version || rec.kind !== kind || rec.q !== q || rec.sort !== sort) {
    throw new HttpError(403, ADMIN_FORBIDDEN_MESSAGE);
  }
  cursorStore.delete(id); // single-use, only after the binding validated
  return rec;
}

// ── Per-admin user-search rate limit (design §"Admin user awareness") ──
const SEARCH_LIMIT = 30;
const SEARCH_WINDOW_MS = 15 * 60 * 1000;
const searchLimiters = new Map<string, RateLimiter>();
function searchLimiterFor(principal: string): RateLimiter {
  let limiter = searchLimiters.get(principal);
  if (!limiter) {
    limiter = new RateLimiter(SEARCH_LIMIT, SEARCH_WINDOW_MS);
    searchLimiters.set(principal, limiter);
  }
  return limiter;
}

// ── Display-name minimization ────────────────────────────────────────────────

/** The ONLY user fields Atlas serializes: display name, role, and the opaque id needed
 * for stable cursors and lens links. Never email, never the login principal, never
 * free-text fields (design §"Admin user awareness"). */
function atlasUser(u: UserRecord): { id: string; name: string; role: "user" | "admin"; disabled: boolean } {
  return { id: u.id, name: u.name, role: u.role, disabled: Boolean(u.disabledAt) };
}

function ownerView(state: GatewayState, rec: TenantRecord): { name: string; role: string } | { groupName: string } | null {
  if (rec.teamKind === "shared") {
    const groupId = rec.ownerGroup
      ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
    if (!groupId) return null;
    const group = state.users.getGroupRecord(groupId);
    return { groupName: group?.name ?? groupId };
  }
  const owner = rec.ownerPrincipal ? state.users.findByPrincipal(rec.ownerPrincipal) : null;
  if (!owner) return null;
  return { name: owner.name, role: owner.role };
}

// ── Static shell (served ONLY here, admin-gated — never in the user bundle) ──

const ATLAS_ASSET_RE = /^\/admin\/atlas\/([A-Za-z0-9][A-Za-z0-9._-]*)\.(js|css)$/;

function atlasShellPage(cfg: GatewayState["cfg"]): Response {
  if (!cfg.atlasEnabled) {
    // Design §"Stages and acceptance": with the flag off, administrators get a "disabled"
    // page on navigation (APIs 404 below).
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Atlas — disabled</title></head>` +
        `<body style="font-family:system-ui;background:#0d1117;color:#e6edf3;display:flex;min-height:100vh;align-items:center;justify-content:center;">` +
        `<main style="max-width:34rem;"><h1>Atlas is disabled</h1>` +
        `<p>Atlas is behind an operator-controlled flag on this deployment. The team switcher and the existing admin views keep working.</p>` +
        `<p><a href="/admin" style="color:#58a6ff;">← Back to the operator console</a></p></main></body></html>`,
      { status: 200, headers: adminResponseHeaders({ "content-type": "text/html; charset=utf-8" }) },
    );
  }
  const shellPath = resolve(SERVICE_ROOT, "web", "app", "app.html");
  if (!existsSync(shellPath)) throw new HttpError(404, "atlas shell not found");
  return new Response(readFileSync(shellPath, "utf8"), {
    headers: adminResponseHeaders({ "content-type": "text/html; charset=utf-8" }),
  });
}

function atlasAsset(name: string, ext: string): Response {
  // app-helpers.js is the shared PURE home (design: "Keep app-helpers.js as the initial
  // home for pure shared functions") — re-served here under the admin gate so the Atlas
  // bundle's imports never leave the admin entry point.
  const sharedPure: Record<string, string> = { "app-helpers": "web/app-helpers.js", i18n: "web/i18n.js" };
  const filePath = ext === "js" && sharedPure[name]
    ? resolve(SERVICE_ROOT, sharedPure[name]!)
    : resolve(SERVICE_ROOT, "web", "app", `${name}.${ext}`);
  if (!existsSync(filePath)) throw new HttpError(404, "atlas asset not found");
  const contentType = ext === "css" ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
  return new Response(readFileSync(filePath, "utf8"), {
    headers: adminResponseHeaders({ "content-type": contentType }),
  });
}

// ── Dispatcher ───────────────────────────────────────────────────────────────

export async function handleAtlas(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  if (path !== "/admin/atlas" && !path.startsWith("/admin/atlas/")) return null;

  // ── Page navigation (design table row 3): non-admins redirect to the workspace, no
  // target-specific message, and the redirect carries no-store + Vary: Cookie like every
  // other admin/Atlas response. The admin check runs BEFORE the flag evaluation.
  if (path === "/admin/atlas") {
    if (req.method !== "GET" && req.method !== "HEAD") return null;
    const user = ctx.sessionUser;
    if (!user) {
      // Open mode (loginRequired deployments 302 to /login in the global gate first).
      return new Response(null, { status: 302, headers: adminResponseHeaders({ location: "/" }) });
    }
    if (!isCurrentAdmin(state, user)) {
      return new Response(null, { status: 302, headers: adminResponseHeaders({ location: "/" }) });
    }
    return atlasShellPage(state.cfg);
  }

  const asset = path.match(ATLAS_ASSET_RE);
  if (asset && req.method === "GET") {
    requireAdminEntitlement(state, req); // 401 / uniform 403, before the flag
    if (!state.cfg.atlasEnabled) throw new HttpError(404, "atlas is disabled");
    return atlasAsset(asset[1]!, asset[2]!);
  }

  // ── API: the uniform gate FIRST (401 signed-out; uniform 403 non-admin; version
  // mismatch 403), still before the flag. Flag off → the dispatcher's generic 404,
  // identical for existing and nonexistent routes.
  const admin = requireAdminEntitlement(state, req);
  if (!state.cfg.atlasEnabled) throw new HttpError(404, `no route: ${req.method} ${path}`);

  const version = state.users.entitlementVersionOf(admin.principal);
  const asOf = new Date().toISOString();

  if (req.method === "GET" && path === "/admin/atlas/teams") {
    return withAdminHeaders(atlasTeams(state, req, admin.principal, version, asOf));
  }

  const supportMatch = path.match(/^\/admin\/atlas\/tenants\/([^/]+)\/support$/);
  if (req.method === "GET" && supportMatch) {
    const rec = state.registry.get(decodeURIComponent(supportMatch[1]!));
    // Administrators receive a normal 404 for a nonexistent target (design §"Identity,
    // visibility and evidence contract"); a nonexistent one never reaches the view.
    if (!rec) throw new HttpError(404, `tenant ${supportMatch[1]} not found`);
    const nowMs = Date.now();
    const view = tenantSupportView({ workspaceDir: state.cfg.workspaceDir, variant: rec.variant, nowMs });
    return withAdminHeaders(jsonResponse({
      tenantId: rec.tenantId,
      variant: rec.variant,
      teamKind: rec.teamKind ?? "personal",
      teamStatus: rec.status,
      generatedAt: new Date(nowMs).toISOString(),
      ...view,
    }));
  }

  const membersMatch = path.match(/^\/admin\/atlas\/tenants\/([^/]+)\/members$/);
  if (req.method === "GET" && membersMatch) {
    return withAdminHeaders(atlasMembers(state, decodeURIComponent(membersMatch[1]!), admin.principal, asOf));
  }

  if (req.method === "GET" && path === "/admin/atlas/users") {
    return withAdminHeaders(atlasUsers(state, req, admin.principal, version, asOf));
  }

  const lensMatch = path.match(/^\/admin\/atlas\/users\/([^/]+)\/lens$/);
  if (req.method === "GET" && lensMatch) {
    return withAdminHeaders(atlasUserLens(state, decodeURIComponent(lensMatch[1]!), admin.principal, asOf));
  }

  if (req.method === "GET" && path === "/admin/atlas/delegation") {
    return withAdminHeaders(atlasDelegation(state, admin.principal, asOf));
  }

  return null; // not an Atlas API route — falls through to the standard 404
}

// ── Read models ──────────────────────────────────────────────────────────────

/** Stable sorts bound into cursors (fix round 1 review item 5). */
const TEAMS_SORT = "createdAt,tenantId";
const USERS_SORT = "name,id";

const PAGE_DEFAULT = 50;
const PAGE_MAX = 200;

/** The team index: every tenant (the admin role is global — two administrators receive
 * identical data), stable sort (createdAt, then tenantId), cursor pagination bound to the
 * principal + entitlement version. */
function atlasTeams(state: GatewayState, req: Request, principal: string, version: number, asOf: string): Response {
  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? PAGE_DEFAULT) || PAGE_DEFAULT, 1), PAGE_MAX);
  const all = state.registry
    .list()
    .sort((a, b) => (a.createdAt === b.createdAt ? a.tenantId.localeCompare(b.tenantId) : a.createdAt.localeCompare(b.createdAt)));
  let start = 0;
  const cursorId = url.searchParams.get("cursor");
  if (cursorId) {
    const rec = consumeCursor(cursorId, principal, version, "teams", "", TEAMS_SORT);
    start = all.findIndex((t) => t.tenantId === rec.lastKey) + 1;
    if (start <= 0) throw new HttpError(400, "invalid or expired cursor");
  }
  const page = all.slice(start, start + limit);
  const hasMore = start + limit < all.length;
  const nextCursor = hasMore ? issueCursor({ principal, version, kind: "teams", q: "", sort: TEAMS_SORT, lastKey: page[page.length - 1]!.tenantId }) : null;
  return jsonResponse({
    asOf,
    entitlementVersion: version,
    teams: page.map((t) => ({
      tenantId: t.tenantId,
      variant: t.variant,
      name: t.name ?? null,
      status: t.status,
      teamKind: t.teamKind ?? "personal",
      sessions: t.sessions,
      createdAt: t.createdAt,
      owner: ownerView(state, t),
    })),
    nextCursor,
  });
}

/** Team member list (AUDITED READ — design §"Admin user awareness"): members with role and
 * grant source (ownership, group membership, shared-team policy). "As of" time included;
 * the view refreshes after a policy edit because every read is live. */
function atlasMembers(state: GatewayState, tenantId: string, adminPrincipal: string, asOf: string): Response {
  const rec = state.registry.get(tenantId);
  if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
  state.audit.record(adminPrincipal, "atlas.members.read", tenantId, `team ${rec.name ?? rec.tenantId}`);
  const members: Array<{ name: string; role: string; source: string; groupName: string | null }> = [];
  if (rec.teamKind === "shared") {
    const groupId = rec.ownerGroup
      ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
    const group = groupId ? state.users.getGroupRecord(groupId) : undefined;
    for (const principal of groupId ? state.users.listMembers(groupId) : []) {
      const user = state.users.findByPrincipal(principal);
      if (!user) continue;
      members.push({ name: user.name, role: user.role, source: "group membership (shared-team policy)", groupName: group?.name ?? groupId ?? null });
    }
  } else if (rec.ownerPrincipal) {
    const owner = state.users.findByPrincipal(rec.ownerPrincipal);
    if (owner) members.push({ name: owner.name, role: owner.role, source: "ownership", groupName: null });
  }
  return jsonResponse({ asOf, tenantId, teamKind: rec.teamKind ?? "personal", members });
}

/** Paginated user list + search (AUDITED READ). Display name and role ONLY — no email
 * (design: "Atlas never shows email, which appears only on the existing admin user
 * screens"). Search requires at least two characters and is rate-limited per
 * administrator. */
function atlasUsers(state: GatewayState, req: Request, principal: string, version: number, asOf: string): Response {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  if (q.length > 0) {
    if (q.length < 2) throw new HttpError(400, "search requires at least 2 characters");
    if (!searchLimiterFor(principal).allow(`search:${principal}`)) {
      throw new HttpError(429, "search rate limit exceeded — try again later");
    }
    state.audit.record(principal, "atlas.users.search", undefined, `terms="${q.slice(0, 100)}"`);
  } else {
    state.audit.record(principal, "atlas.users.list", undefined, "list page");
  }
  // Stable sort ending in a unique key (name, then id): the cursor contract. Fix round 1
  // (review item 5): the cursor pages the FILTERED list — the position is computed over
  // the same filtered sequence that is sliced, and the cursor is bound to the normalized
  // query + sort so a mismatched continuation is rejected, not silently re-paged.
  const needle = q.toLowerCase();
  const filtered = state.users
    .listUsers()
    .filter((u) => !needle || u.name.toLowerCase().includes(needle))
    .sort((a, b) => (a.name === b.name ? a.id.localeCompare(b.id) : a.name.localeCompare(b.name)));
  const sortKey = USERS_SORT;
  let start = 0;
  const cursorId = url.searchParams.get("cursor");
  if (cursorId) {
    const rec = consumeCursor(cursorId, principal, version, "users", needle, sortKey);
    start = filtered.findIndex((u) => u.id === rec.lastKey) + 1;
    if (start <= 0) throw new HttpError(400, "invalid or expired cursor");
  }
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? PAGE_DEFAULT) || PAGE_DEFAULT, 1), PAGE_MAX);
  const page = filtered.slice(start, start + limit);
  const hasMore = start + limit < filtered.length;
  const nextCursor = hasMore
    ? issueCursor({ principal, version, kind: "users", q: needle, sort: sortKey, lastKey: page[page.length - 1]!.id })
    : null;
  return jsonResponse({
    asOf,
    entitlementVersion: version,
    users: page.map(atlasUser),
    nextCursor,
  });
}

/** Per-user lens (AUDITED READ): what one user can access and WHY — each team with its
 * grant source, plus the admin capability. Read-only by construction; grants and
 * revocations go through the existing Users/Groups/Policies screens. */
function atlasUserLens(state: GatewayState, userId: string, adminPrincipal: string, asOf: string): Response {
  const subject = state.users.findById(userId);
  if (!subject) throw new HttpError(404, "user not found");
  state.audit.record(adminPrincipal, "atlas.lens.read", subject.principal, `subject "${subject.name}"`);
  const groups = state.users.groupsOf(subject.principal);
  const groupIds = new Set(groups.map((g) => g.groupId));
  const teams = state.registry
    .list()
    .filter((t) => !t.archivedAt)
    .filter((t) => {
      if (t.ownerPrincipal === subject.principal) return true;
      if (t.teamKind !== "shared") return false;
      const groupId = t.ownerGroup
        ?? (t.ownerPrincipal?.startsWith("group:") ? t.ownerPrincipal.slice("group:".length) : undefined);
      return groupId !== undefined && groupIds.has(groupId);
    })
    .map((t) => {
      const personal = t.ownerPrincipal === subject.principal && t.teamKind !== "shared";
      const groupId = t.teamKind === "shared"
        ? (t.ownerGroup ?? (t.ownerPrincipal?.startsWith("group:") ? t.ownerPrincipal.slice("group:".length) : undefined))
        : undefined;
      const group = groupId ? groups.find((g) => g.groupId === groupId) : undefined;
      return {
        tenantId: t.tenantId,
        variant: t.variant,
        name: t.name ?? null,
        teamKind: t.teamKind ?? "personal",
        source: personal ? "ownership" : `group membership (${group?.name ?? groupId ?? "unknown group"})`,
      };
    })
    .sort((a, b) => a.tenantId.localeCompare(b.tenantId));
  return jsonResponse({
    asOf,
    subject: { name: subject.name, role: subject.role, disabled: Boolean(subject.disabledAt) },
    teams,
    groups: groups.map((g) => ({ groupId: g.groupId, name: g.name })),
    adminCapability: subject.role === "admin",
  });
}

/** Delegation projection (AUDITED READ — design §"Delegation and attach boundary"): an
 * allowlisted, read-only view of the workspace delegation store. Titles, bodies, results,
 * errors, fingerprints, history actors, private pointers and arbitrary metadata are never
 * read or serialized (atlas.ts parser); no action is executable from the UI (`actions: []`).
 * Admin-gated by the central gate + this route's gate; the read is audited. */
function atlasDelegation(state: GatewayState, adminPrincipal: string, asOf: string): Response {
  const view = readDelegationTickets(state.cfg.workspaceDir);
  state.audit.record(adminPrincipal, "atlas.delegation.read", undefined, `rows=${view.rows.length} status=${view.status}`);
  return jsonResponse({
    asOf,
    source: "workspace-tickets",
    status: view.status,
    rows: view.rows,
    skipped: view.skipped,
    total: view.total,
  });
}
