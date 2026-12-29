/** Access control: principal resolution, authentication, and quotas. */

import { timingSafeEqual } from "node:crypto";
import type { GatewayState } from "./state";
import { GatewayConfig, keyEntryExpired, readKeyEntries, runtimeProviderKeyGap } from "./config";
import { constantTimeEquals, credentialValid, presentedCredential, principalFor } from "./auth";
import { sessionTokenFromCookie, UserRecord } from "./users";
import type { TenantRecord } from "./tenant";
import type { CallerKind } from "./variable-store";
import { HttpError } from "./http";
import { tenantLoopDisabled } from "./tenant-loop";
import { effectivePolicyFor, type EffectivePolicy } from "./policy";

/** Wave B3/SEC-13: bootstrap the admin account at startup (idempotent). A promotion of an
 * EXISTING user is loud (2026-10-03 review M5): logged AND audited — the sessions of the
 * promoted user were already invalidated by the store, so the grant lands on a fresh
 * sign-in instead of silently upgrading an in-flight session. */
export function bootstrapAdminFromEnv(state: GatewayState): void {
  const email = process.env.CO_WORKSPACE_ADMIN_EMAIL;
  if (!email) return;
  const { user: admin, promoted } = state.users.bootstrapAdmin(email);
  if (!admin) return;
  if (promoted) {
    console.warn(`[co-workspace] ADMIN PROMOTION: existing user ${admin.principal} (${email}) was promoted to admin; their existing sessions were invalidated`);
    state.audit.record("system", "user.admin.promoted", admin.principal, email);
  } else {
    console.log(`[co-workspace] admin bootstrapped: ${admin.principal} (${email})`);
  }
}

/** SEC-01: resolve the caller's trusted principal — session first, then key label. */
export function callerPrincipal(state: GatewayState, req: Request): string | null {
  const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
  if (sessionUser) return sessionUser.principal;
  const cred = presentedCredential(req);
  if (cred && credentialValid(state.cfg, cred)) {
    const principal = principalFor(state.cfg, cred);
    // 2026-11-09 review M2: a key whose label is a suspended or deleted account's principal
    // carries no identity — the caller is treated as anonymous, not as that account.
    if (state.users.isPrincipalBlocked(principal)) return null;
    return principal;
  }
  return null;
}

/** 2026-11-09 review namespace rule: login IDs and key labels share the principal namespace,
 * so a signup may not claim a reserved word, the `u-<12 hex>` account-ID shape, or a label
 * configured for an API key (a key labelled `alice` would otherwise act as user alice). */
const RESERVED_PRINCIPALS = new Set(["anonymous", "default", "system"]);
const ACCOUNT_ID_SHAPE = /^u-[0-9a-f]{12}$/;

export function isReservedLoginId(cfg: GatewayConfig, value: string): boolean {
  const v = value.toLowerCase();
  if (RESERVED_PRINCIPALS.has(v) || ACCOUNT_ID_SHAPE.test(v)) return true;
  return readKeyEntries(cfg.apiKeysFile).some((e) => [e.label, e.spokeId].some((label) => label?.toLowerCase() === v));
}

export function isAdminCaller(state: GatewayState, req: Request): boolean {
  const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
  return sessionUser?.role === "admin";
}

/** T-20261003-027 (sub-feature 4): a session admin whose one-time password set is COMPLETE.
 * Passwordless (bootstrap/SSO) admins answer false, so admin-wide surfaces refuse them until
 * they set a password — regular SSO-only users (role "user") are unaffected. */
export function isPasswordSetAdmin(state: GatewayState, req: Request): boolean {
  const user = state.users.resolveSession(sessionTokenFromCookie(req));
  return user?.role === "admin" && Boolean(user.passwordHash);
}

/** T-20261003-027 (sub-feature 4): admin-route gate that also enforces the first-time
 * password set. An admin provisioned without a password (CO_WORKSPACE_ADMIN_EMAIL bootstrap,
 * or SSO-linked) must complete the one-time set (PATCH /auth/me with just the new password —
 * no current-password check for a null hash, session-hardening D5) before ANY admin action;
 * previously only the D4 destructive ops refused them. Returns the session admin.
 *
 * 2026-12-19 co-workspace UI design ("Admin-only access"): the gate is now UNIFORM —
 *   - signed-out → 401 (as for other gateway APIs);
 *   - role/password/entitlement failures → the SAME 403 body with no data and no
 *     existence signal (identical whether or not the target exists);
 *   - the session's recorded entitlement version must equal the principal's current one —
 *     a role grant/revoke, a group-membership change or a logout bumps the version and
 *     every session issued before the bump fails closed until a fresh sign-in. */
export const ADMIN_FORBIDDEN_MESSAGE = "forbidden";

const DENIAL_WINDOW_MS = 60_000;
const denialWindows = new Map<string, { windowStart: number; count: number }>();

/** Value-free route class for the denial audit (no paths, no ids in the payload). */
function denialRouteClass(pathname: string): string {
  if (pathname === "/admin/atlas" || pathname.startsWith("/admin/atlas/")) return "atlas";
  for (const cls of ["users", "groups", "policies", "tenants", "tenant-loop", "shared"]) {
    if (pathname.startsWith(`/admin/${cls}`)) return cls;
  }
  return "other";
}

/** Fix round 1 (review item 7): ONE `admin.access.denied` row per (principal, route
 * class) per minute. The first denial of a window is audited immediately; suppressed
 * repeats are counted in memory and reported with the next window's row. Payloads stay
 * value-free (no targets, no paths, no query values). */
function recordDenialAudit(state: GatewayState, principal: string, pathname: string, reason: string): void {
  const cls = denialRouteClass(pathname);
  const key = `${principal}|${cls}`;
  const now = Date.now();
  const window = denialWindows.get(key);
  if (!window || now - window.windowStart >= DENIAL_WINDOW_MS) {
    const carried = window && window.count > 1 ? `, ${window.count - 1} suppressed in the prior window` : "";
    denialWindows.set(key, { windowStart: now, count: 1 });
    state.audit.record(principal, "admin.access.denied", undefined, `${reason} (${cls}${carried})`);
    if (denialWindows.size > 512) {
      for (const [k, w] of denialWindows) {
        if (now - w.windowStart >= DENIAL_WINDOW_MS) denialWindows.delete(k);
      }
    }
  } else {
    window.count += 1;
  }
}

export function requireAdminEntitlement(state: GatewayState, req: Request): UserRecord {
  const user = state.users.resolveSession(sessionTokenFromCookie(req));
  if (!user) throw new HttpError(401, "sign-in required");
  const roleReady = user.role === "admin" && Boolean(user.passwordHash);
  const versionCurrent =
    user.sessionEntitlementVersion !== null &&
    user.sessionEntitlementVersion !== undefined &&
    user.sessionEntitlementVersion === state.users.entitlementVersionOf(user.principal);
  if (!roleReady || !versionCurrent) {
    // Throttled, value-free audit — the RESPONSE stays uniform (no existence signal).
    recordDenialAudit(state, user.principal, new URL(req.url).pathname, roleReady ? "stale entitlement version" : "non-admin");
    throw new HttpError(403, ADMIN_FORBIDDEN_MESSAGE);
  }
  return user;
}

/**
 * Resolve the caller kind for a turn on `rec` (design 2026-12-19 §1). Ownership and live
 * group membership are checked BEFORE the administrator check, so an administrator who owns
 * the team or belongs to its owning group resolves to `session` — unlike the access gate,
 * which short-circuits on the admin bypass. Bearer/attach keys resolve from the verified
 * credential: a matching key-file entry with a non-empty spoke id is `attach`, any other
 * valid key is `bearer`; anything unmapped is `none` (injects nothing).
 */
export function resolveCallerKind(state: GatewayState, req: Request, rec: TenantRecord): CallerKind {
  const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
  if (sessionUser) {
    if (rec.ownerPrincipal && rec.ownerPrincipal === sessionUser.principal) return "session";
    if (rec.teamKind === "shared" || rec.ownerPrincipal?.startsWith("group:")) {
      const ownerGroup =
        rec.ownerGroup ??
        (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
      if (
        ownerGroup &&
        state.users.groupsOf(sessionUser.principal).some((g) => g.groupId === ownerGroup)
      ) {
        return "session";
      }
    }
    if (sessionUser.role === "admin") return "admin";
    return "none";
  }
  const cred = presentedCredential(req);
  if (cred && credentialValid(state.cfg, cred)) {
    let entries: ReturnType<typeof readKeyEntries> = [];
    try {
      entries = readKeyEntries(state.cfg.apiKeysFile);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.spokeId) continue;
      if (keyEntryExpired(entry)) continue;
      if (constantTimeEquals(entry.key, cred)) return "attach";
    }
    return "bearer";
  }
  return "none";
}

/** Back-compat entry point for the existing admin routes: same uniform semantics. */
export function requireAdminReady(state: GatewayState, req: Request): UserRecord {
  return requireAdminEntitlement(state, req);
}

/** Is this session user a fully ready admin with a CURRENT entitlement version? Page
 * navigation uses this boolean form (redirect instead of a JSON error). */
export function isCurrentAdmin(state: GatewayState, user: UserRecord | null): boolean {
  if (!user) return false;
  if (user.role !== "admin" || !user.passwordHash) return false;
  return (
    user.sessionEntitlementVersion !== null &&
    user.sessionEntitlementVersion !== undefined &&
    user.sessionEntitlementVersion === state.users.entitlementVersionOf(user.principal)
  );
}

/**
 * Stream-revocation contract (design §"Concurrent creation and stream ownership":
 * "Recheck authorization on stream delivery using entitlement invalidation and write-time
 * checks, close an affected SSE stream on revocation").
 *
 * Fix round 1 (review item 1 — the guard used to FAIL OPEN): the authorization context is
 * captured at REQUEST ENTRY (before any await), re-validated when the guard is built after
 * ensureReady/provisioning, and the live closure is re-checked by the ≤5s heartbeat and
 * before the turn spawns. A session-supplied caller whose session died or whose
 * entitlement version moved during the await window FAILS CLOSED (401, no turn) — never
 * "unguarded".
 */
export interface StreamAuthContext {
  /** The presented session cookie, if any (null = key/open-mode caller). */
  token: string | null;
  /** The principal at capture time (null when no session or the session was already dead). */
  principal: string | null;
  /** The entitlement version at capture time. */
  version: number | null;
}

/** Capture at REQUEST ENTRY — call this BEFORE any await in the route handler, so a slow
 * ensureReady/provisioning window cannot blur which authorization the request started
 * under. */
export function captureStreamAuth(state: GatewayState, req: Request): StreamAuthContext {
  const token = sessionTokenFromCookie(req);
  if (!token) return { token: null, principal: null, version: null };
  const user = state.users.resolveSession(token);
  if (!user) return { token, principal: null, version: null }; // dead at entry — build fails closed
  return { token, principal: user.principal, version: state.users.entitlementVersionOf(user.principal) };
}

/** Build the live guard AFTER the awaits (ensureReady / provisioning). Returns null when
 * a session-supplied caller's session has died or its entitlement version moved during
 * the await window — the caller MUST fail closed (401, no turn started). Returns a no-op
 * allow guard for key/open-mode callers (nothing to revoke). */
export function buildStreamGuard(state: GatewayState, auth: StreamAuthContext, tenantId: string): (() => boolean) | null {
  if (!auth.token) return () => true; // key-authenticated / open-mode turn — no session to revoke
  const user = state.users.resolveSession(auth.token);
  if (!user || user.principal !== auth.principal) return null; // destroyed before the stream opened
  if (state.users.entitlementVersionOf(user.principal) !== auth.version) return null; // bumped during the await
  return () => streamGuardLive(state, auth, tenantId);
}

/** The live re-check the heartbeat runs every ≤5s (and the spawn path runs once). */
function streamGuardLive(state: GatewayState, auth: StreamAuthContext, tenantId: string): boolean {
  const user = auth.token ? state.users.resolveSession(auth.token) : null;
  if (!user) return false; // revoked, expired, or signed out
  if (state.users.entitlementVersionOf(user.principal) !== auth.version) return false;
  const rec = state.registry.get(tenantId);
  if (!rec || rec.archivedAt) return false;
  // Same rules as requireTenantAccess, evaluated live (open mode, ownership, shared
  // membership, password-set-admin bypass — the version check above already pins the role).
  const openMode = state.cfg.apiKeys.length === 0 && !state.cfg.loginRequired;
  if (openMode && (rec.ownerPrincipal ?? "anonymous") === "anonymous") return true;
  if (user.principal === rec.ownerPrincipal) return true;
  if (rec.teamKind === "shared") {
    const ownerGroup = rec.ownerGroup
      ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
    if (ownerGroup && state.users.groupsOf(user.principal).some((g) => g.groupId === ownerGroup)) return true;
  }
  if (user.role === "admin" && Boolean(user.passwordHash)) return true;
  return false;
}

/** Back-compat combined helper for callers that capture and build in one step (unit
 * tests, no awaits in between): a session already dead AT BUILD TIME yields a guard that
 * always answers false — fail closed, never the old fail-open `() => true`. */
export function streamAuthGuard(state: GatewayState, token: string, tenantId: string): () => boolean {
  const auth = captureStreamAuth(state, new Request("http://stream-guard.local/", { headers: token ? { cookie: `gw_session=${token}` } : {} }));
  const guard = buildStreamGuard(state, auth, tenantId);
  if (guard === null) return () => false;
  return guard;
}

/** SEC-01: tenant access requires owner match, admin role, live group membership (shared
 * teams), or the Phase 0 open mode (no keys, no login requirement, anonymous-owned tenant). */
/** Principal-based live tenant access — the requireTenantAccess rules minus request/
 * session resolution (conversation-resume slice 2): the serialized turn path re-checks
 * that the submitter STILL has team access at history-write time. */
export function principalHasTenantAccess(state: GatewayState, principal: string, rec: TenantRecord): boolean {
  // Archived tenants are inaccessible to EVERYONE through member surfaces (the same
  // quarantine rule requireTenantAccess enforces before its admin bypass).
  if (rec.archivedAt) return false;
  const openMode = state.cfg.apiKeys.length === 0 && !state.cfg.loginRequired;
  if (openMode && (rec.ownerPrincipal ?? "anonymous") === "anonymous") return true;
  if (principal === rec.ownerPrincipal) return true;
  if (rec.teamKind === "shared") {
    const ownerGroup = rec.ownerGroup
      ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
    if (ownerGroup && state.users.groupsOf(principal).some((g) => g.groupId === ownerGroup)) return true;
  }
  const user = state.users.findByPrincipal(principal);
  if (user && user.role === "admin" && Boolean(user.passwordHash)) return true;
  return false;
}

export function requireTenantAccess(state: GatewayState, req: Request, rec: TenantRecord): void {
  // Round-3 quarantine (group-delete side effect, QA S2): an archived tenant is inaccessible
  // to EVERYONE through the member surfaces — no detail view, no files, no turns. Checked
  // BEFORE the admin bypass so a quarantined team stays sealed; the console's archive,
  // restore and bulk delete act through their own routes, which bypass this gate. The typed
  // code matches the quota refusal (assertQuota) that already stopped turns on archived rows.
  if (rec.archivedAt) {
    state.audit.record(callerPrincipal(state, req) ?? "anonymous", "tenant.access.denied", rec.tenantId, "archived");
    throw new HttpError(409, "tenant is archived", "tenant_archived");
  }
  // T-20261003-027 (sub-feature 4): the admin-wide bypass requires the one-time password
  // set to be complete — a passwordless (bootstrap/SSO) admin keeps only their own access
  // until they set one. Key-authenticated callers resolve no session, unchanged.
  if (isPasswordSetAdmin(state, req)) return;
  const openMode = state.cfg.apiKeys.length === 0 && !state.cfg.loginRequired;
  if (openMode && (rec.ownerPrincipal ?? "anonymous") === "anonymous") return;
  const caller = callerPrincipal(state, req);
  if (caller && rec.ownerPrincipal && rec.ownerPrincipal === caller) return;
  // Round-3 shared teams (D-S5): the caller's group memberships are queried LIVE at request
  // time — group removal ends access on the very next request (no cached grant). The owner
  // check above is skipped for shared teams: the owner is the synthetic `group:<id>`
  // principal, never a caller. In-flight turns complete (no change to the chatLock queue).
  if (caller && rec.teamKind === "shared") {
    const ownerGroup = rec.ownerGroup
      ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
    if (ownerGroup && state.users.groupsOf(caller).some((g) => g.groupId === ownerGroup)) return;
  }
  // 2026-10-03 review M1: the client message used to name the owner principal — a probing
  // caller learned who owns a tenant id. Keep the detail in the audit trail only.
  state.audit.record(caller ?? "anonymous", "tenant.access.denied", rec.tenantId, `owner=${rec.ownerPrincipal ?? "anonymous"}`);
  throw new HttpError(403, "forbidden: you do not have access to this tenant");
}

/** 2026-10-02 gate-anonymous-tenant-provisioning design (D1/D2/D6): provisioning is a
 * privileged operation — it spawns the scaffold engine inside the workspace — so a
 * credential (session or API key) or an explicit opt-in is required to create a tenant.
 * Reachability of existing tenants (requireTenantAccess, open mode) is a separate,
 * weaker property and stays unchanged. */
export function assertProvisioningAllowed(state: GatewayState, req: Request, variant: string): void {
  const principal = callerPrincipal(state, req);
  if (principal !== null) {
    // Admin console: a group's allowedVariants narrows what its members may provision.
    const allowed = callerPolicyFor(state, req).allowedVariants;
    if (allowed && !allowed.includes(variant)) {
      state.audit.record(principal, "tenant.provision.denied", variant, "variant-policy");
      throw new HttpError(403, "variant_not_allowed");
    }
    return;
  }
  // A valid key whose label is a suspended or deleted account carries no identity (review M2),
  // and must not fall through to anonymous provisioning below.
  const cred = presentedCredential(req);
  if (cred && credentialValid(state.cfg, cred) && state.users.isPrincipalBlocked(principalFor(state.cfg, cred))) {
    state.audit.record("anonymous", "tenant.provision.denied", variant, "blocked-principal");
    throw new HttpError(403, "account_disabled");
  }
  if (state.cfg.allowAnonProvisioning) return;
  state.audit.record("anonymous", "tenant.provision.denied", variant, "unauthenticated");
  throw new HttpError(401, "authentication required to create a session — sign in or present an API key");
}

/** Admin console (§7): a suspended account has no session, but a login with the CORRECT
 * password must still be refused explicitly. Call only after the credential is verified, so a
 * wrong password keeps the uniform 401 and does not reveal suspension. */
export function assertAccountEnabled(state: GatewayState, user: UserRecord): void {
  if (!user.disabledAt) return;
  state.audit.record(user.principal, "login.denied.disabled");
  throw new HttpError(403, "account_disabled");
}

/** Group policy follows the trusted principal on every channel (2026-11-09 review M3): a session
 * user, or an API key whose label is a user principal, is bound by that user's general groups.
 * Group policies only tighten, so this fails closed. Anonymous callers get the cfg values. */
export function callerPolicyFor(state: GatewayState, req: Request): EffectivePolicy {
  return effectivePolicyFor(state, callerPrincipal(state, req) ?? "anonymous");
}

/** SEC-05, single shared implementation: at most the effective `maxTenants` tenants per
 * principal (cfg tenantMaxPerPrincipal, tightened by group policy; 0 = unlimited). Called at
 * creation time only, after the existing-key short-circuit, so reaching one's current team is
 * never capped. Covers POST /sessions and the lazy surfaces alike. `policy` is the creating
 * caller's policy (see callerPolicyFor). */
export function assertTenantCap(state: GatewayState, owner: string, policy: EffectivePolicy = effectivePolicyFor(state, owner)): void {
  const max = policy.maxTenants;
  if (max <= 0) return;
  const owned = state.registry.list().filter((r) => (r.ownerPrincipal ?? "anonymous") === owner).length;
  if (owned >= max) {
    throw new HttpError(429, `tenant cap reached (${owned}/${max} per principal)`);
  }
}

/** SEC-05 remnant: aggregate token usage across ALL tenants owned by a principal. */
export function principalTokenUsage(state: GatewayState, principal: string): { input: number; output: number } {
  let input = 0;
  let output = 0;
  for (const t of state.registry.list()) {
    if ((t.ownerPrincipal ?? "anonymous") !== principal) continue;
    input += t.inputTokens;
    output += t.outputTokens;
  }
  return { input, output };
}

/** Per-principal lifetime token budget across tenants (0 = off). */
export function assertPrincipalQuota(state: GatewayState, principal: string): void {
  const max = effectivePolicyFor(state, principal).maxPrincipalTokens;
  if (max <= 0) return;
  const usage = principalTokenUsage(state, principal);
  const used = usage.input + usage.output;
  if (used >= max) {
    throw new HttpError(429, `principal token budget exhausted (${used}/${max} tokens across all tenants)`);
  }
}

/** Usage inside the configured quota window: `daily` reads today's UTC-day bucket, `lifetime`
 * reads the cumulative counters (design docs/designs/2026-09-27-co-workspace-phase2-hardening-design.md). */
export function windowUsage(
  cfg: GatewayConfig,
  rec: TenantRecord,
  dayKey = new Date().toISOString().slice(0, 10),
): { turns: number; tokens: number } {
  if (cfg.quotaWindow === "daily") {
    const bucket = rec.daily?.[dayKey];
    return {
      turns: bucket?.turns ?? 0,
      tokens: (bucket?.inputTokens ?? 0) + (bucket?.outputTokens ?? 0),
    };
  }
  return { turns: rec.sessions, tokens: rec.inputTokens + rec.outputTokens };
}

/** Phase 2 quotas (D2): enforced BEFORE any stream opens, so a rejected turn costs nothing.
 * `limits` carries the owner's effective per-tenant caps (group policy tightens the cfg
 * defaults); callers without one get the cfg values exactly. An archived tenant refuses turns. */
export function assertQuota(
  cfg: GatewayConfig,
  rec: TenantRecord,
  dayKey = new Date().toISOString().slice(0, 10),
  limits: { maxTurns: number; maxTokens: number } = { maxTurns: cfg.tenantMaxTurns, maxTokens: cfg.tenantMaxTokens },
): void {
  if (rec.archivedAt) throw new HttpError(409, "tenant is archived", "tenant_archived");
  const usage = windowUsage(cfg, rec, dayKey);
  if (limits.maxTurns > 0 && usage.turns >= limits.maxTurns) {
    throw new HttpError(429, `tenant turn quota exhausted (${usage.turns}/${limits.maxTurns} turns, window: ${cfg.quotaWindow})`);
  }
  if (limits.maxTokens > 0 && usage.tokens >= limits.maxTokens) {
    throw new HttpError(429, `tenant token quota exhausted (${usage.tokens}/${limits.maxTokens} tokens, window: ${cfg.quotaWindow})`);
  }
}

/** 2026-10-03 review H1 (T-20261003-017): process isolation runs every tenant's agent as a
 * same-uid sibling INSIDE the gateway container — such a child can read `/proc/1/environ`
 * (the gateway's own env: `CO_WORKSPACE_LLM_API_KEY`, `GOOGLE_CLIENT_SECRET`,
 * `CO_WORKSPACE_API_KEYS`) and the whole shared data dir (every tenant's storage, users.db,
 * turns.db, the live mail outbox). The env allowlist filters what WE construct for the
 * child; it is not a boundary against /proc. Credential-protected deployments get this
 * warning at boot so the operator sees the real boundary. (Changing the default isolation
 * is a breaking deploy decision — consciously deferred, see the ticket.) */
export function isolationPostureWarning(cfg: {
  isolation: string;
  loginRequired: boolean;
  apiKeys: string[];
}): string | null {
  if (cfg.isolation !== "process") return null;
  if (!cfg.loginRequired && cfg.apiKeys.length === 0) return null; // open mode already warns
  return [
    "[co-workspace] PROCESS ISOLATION: tenant agents run as same-uid siblings inside the gateway container —",
    "[co-workspace]   a compromised or prompt-injected agent can read /proc/1/environ (gateway secrets) and",
    "[co-workspace]   every tenant's data under the shared data dir. Use CO_WORKSPACE_ISOLATION=docker for",
    "[co-workspace]   real per-tenant separation (single trusted operator is the documented use for process mode).",
  ].join("\n");
}

/** 2026-10-03 CLI provider-key design (D3): warn when a configured provider key cannot
 * serve the active runtime (antigravity is login-only; named-provider protocol mismatch) —
 * otherwise the operator discovers it from failed turns. Silent when matched or keyless. */
export function runtimeProviderKeyWarning(cfg: {
  runtime: string;
  llmApiKey?: string;
  llmBaseUrl?: string;
  llmProvider?: string;
}): string | null {
  const gap = runtimeProviderKeyGap(cfg.runtime, cfg);
  if (!gap) return null;
  return `[co-workspace] PROVIDER KEY NOT APPLICABLE: ${gap}`;
}

/** 2026-10-03 session-hardening design (D4): destructive admin operations require the
 * caller to RE-PRESENT their password (`x-admin-password` header) — a stolen session must
 * not be able to delete users or mint temp credentials even inside its (now short) window.
 * The proof is the password itself, verified against the SESSION caller's argon2 hash.
 * Passwordless (SSO/bootstrap) admins have no proof to give: they must set a password
 * first (first-time set needs no current password — see PATCH /auth/me). */
export async function requireAdminReauth(state: GatewayState, req: Request): Promise<void> {
  // Fix round 1 (review item 4): the identity half of the reauth gate is the SAME uniform
  // admin gate — no divergent "admin only" body can leak from here.
  const user = requireAdminEntitlement(state, req);
  const presented = req.headers.get("x-admin-password") ?? "";
  if (!user.passwordHash) {
    throw new HttpError(403, "password re-confirmation required — set a password first (Account > set password)");
  }
  // 2026-11-09 review L6: re-confirmation attempts share the login limiter's per-account
  // budget, so a stolen session cannot brute-force the operator password. A success clears it.
  const bucket = `reauth:${user.principal}`;
  if (!state.loginLimiter.allow(bucket)) {
    state.audit.record(user.principal, "admin.reauth.failed", "admin-op", "rate-limited");
    throw new HttpError(429, "too many password re-confirmation attempts — try later");
  }
  if (!(await Bun.password.verify(presented, user.passwordHash))) {
    state.audit.record(user.principal, "admin.reauth.failed", "admin-op");
    throw new HttpError(403, "password re-confirmation required (wrong password or missing x-admin-password header)");
  }
  state.loginLimiter.reset(bucket);
}

/** M2: constant-time comparison of the OAuth `state` param against the cookie value. */
export function oauthStateMatches(returned: string | null | undefined, expected: string | null | undefined): boolean {
  if (!returned || !expected) return false;
  const a = Buffer.from(returned);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** M8: startup warning text when the gateway is reachable without any credential. The
 * second line states the provisioning posture so the operator can see the effective
 * gate at boot (2026-10-02 gate design, D2). */
export function openModeWarning(cfg: {
  apiKeys: string[];
  loginRequired: boolean;
  allowAnonProvisioning?: boolean;
}): string | null {
  if (cfg.apiKeys.length === 0 && !cfg.loginRequired) {
    const posture = cfg.allowAnonProvisioning
      ? "[co-workspace] OPEN MODE: anonymous provisioning is ENABLED (CO_WORKSPACE_ALLOW_ANON_PROVISIONING=true)"
      : "[co-workspace] OPEN MODE: anonymous provisioning is GATED (set CO_WORKSPACE_ALLOW_ANON_PROVISIONING=true to allow)";
    return [
      "[co-workspace] OPEN MODE: no API keys and login not required — anonymous tenants are reachable by anyone who can reach this port",
      posture,
    ].join("\n");
  }
  return null;
}

/** ── Tenant-loop ACL (design
 * docs/designs/2026-11-09-gw-admin-console-round2-plan.md, amendment part B, as superseded by
 * the 2026-12-19 UI "Admin-only access" decision): /admin/tenant-loop/* is ADMIN-ONLY — a
 * signed-in admin who has set a password. The covering-group operator fallback
 * (`loop_operators`) is REMOVED from the authorization path; the table and enrollment API
 * still carry `operators` for storage/tests, but it grants nothing. Every non-admin gets the
 * uniform 403 from `requireAdminReady` (audited at the admin gate). The governing set for
 * the upgrade route is still the active enrollment groups covering the tenant; an uncovered
 * tenant is refused (409) before this gate. Every allow is audited as
 * `tenant.loop.<op>.allowed` (with the sorted covering-group set as attribution); the only
 * deny recorded here is the empty covering-group set. The pre-v4 per-tenant designated-user
 * read path is DELETED (no fallback). ── */

export type TenantLoopOp = "upgrade";

/** The kill switch itself lives in tenant-loop.ts; this wrapper records the audit row so
 * the route layer stays one-liner. Returns true (and audited) when disabled. */
export function tenantLoopSwitchBlocked(state: GatewayState, req: Request, path: string): boolean {
  if (!tenantLoopDisabled()) return false;
  state.audit.record(callerPrincipal(state, req) ?? "anonymous", "tenant.loop.denied", path, "kill switch CO_WORKSPACE_TENANT_LOOP_DISABLED");
  return true;
}

/** Admin-only gate for one tenant-loop operation (2026-12-19 decision). `coveringGroups` is
 * the sorted set of active enrollment groups covering the tenant (resolveEnrollment's
 * coveringGroups — the route resolves it BEFORE calling this; an empty set is denied
 * outright, so an uncovered tenant can never be acted on by naming a group). Returns the
 * acting admin principal; every non-admin fails in `requireAdminReady` with the uniform 403
 * (the admin gate audits and names nothing). */
export function assertTenantLoopAllowed(state: GatewayState, req: Request, op: TenantLoopOp, coveringGroups: string[]): string {
  const principal = callerPrincipal(state, req);
  const caller = principal ?? "anonymous";
  // Audit attribution: the sorted covering-group set, comma-joined (amendment B).
  const attribution = coveringGroups.join(",");
  // A nested FUNCTION DECLARATION (not a const arrow) so TS propagates `never` at the
  // call site and the default-deny tail typechecks without an unreachable return.
  function deny(reason: string): never {
    state.audit.record(caller, `tenant.loop.${op}.denied`, attribution || "none", reason);
    throw new HttpError(403, `tenant-loop ${op} forbidden: ${reason}`);
  }
  if (coveringGroups.length === 0) {
    deny("no active enrollment covers this tenant");
  }
  const admin = requireAdminReady(state, req);
  state.audit.record(admin.principal, `tenant.loop.${op}.allowed`, attribution, "via=admin");
  return admin.principal;
}
