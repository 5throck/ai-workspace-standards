// Central auth-gate refusal auditing (design
// 2026-12-21-auth-audit-findings-remediation-design §3.2, finding #6).
//
// Every 401/403 refusal of the central gate writes one bounded `auth_denied.*`
// audit row (deduped per trusted identity bucket + route prefix + code within
// a 60 s window so anonymous route scanning cannot flood the append-only
// audit table). No header, cookie, bearer token, CSRF value or password ever
// reaches this module — only fixed-enum codes/details and the request context
// built by lib/auth.ts.

import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import { ANONYMOUS_ACTOR, appendAudit, sanitizeAuditText } from "../../../db/lib/access-control.ts";
import { buildAuditRequestContext, type AuthContext, type AuthRequestContext } from "./auth.ts";

export type AuthDenialCode =
  | "unauthorized"
  | "insufficient_scope"
  | "csrf_rejected"
  | "csrf_missing"
  | "csrf_token_mismatch"
  | "must_change_password"
  | "human_only"
  | "admin_required"
  | "role_forbidden"
  | "role_required"
  | "session_required"
  | "agent_forbidden"
  | "insider_required"
  | "human_role_required"
  | "lead_required"
  | "access_denied";

/** Closed union of compile-time-constant audit details (never caller input/credentials). */
export type AuthRefusalDetail =
  | "no_credentials"
  | "invalid_session"
  | "token_revoked"
  | "token_expired"
  | "token_inactive_account"
  | "token_unknown"
  | "token_not_personal"
  | "token_rejected"
  | "bearer_read_scope_mutation"
  | "bearer_propose_scope_required"
  | "origin_mismatch"
  | "csrf_cookie_missing"
  | "csrf_header_mismatch_or_absent"
  | "password_change_required"
  | "bearer_or_agent_identity"
  | "human_session_required"
  | "role_not_admin"
  | "admin_business_separation"
  | "viewer_write_denied"
  | "analyst_role_required"
  | "project_lead_required"
  | "admin_role_required"
  | "cookie_session_required"
  | "agent_identity_forbidden"
  | "not_current_insider"
  | "human_role_grant_required"
  | "membership_or_insider_required";

export const AUTH_DENIAL_AUDIT_WINDOW_MS = 60_000;
export const AUTH_DENIAL_AUDIT_MAX_KEYS = 5_000;

export interface RecordAuthDenialInput {
  code: AuthDenialCode;
  actor: string;
  context: AuthRequestContext;
  detail?: AuthRefusalDetail | null;
  nowMs?: number;
}

/** key -> insertion/seen timestamp (ms). Bounded by AUTH_DENIAL_AUDIT_MAX_KEYS. */
const denialWindows = new Map<string, number>();

/** Test-only reset of the in-memory dedupe map. */
export function resetAuthRefusalAuditForTests(): void {
  denialWindows.clear();
}

/** "/" + the first two non-empty pathname segments (e.g. /api/projects). */
export function routePrefix(path: string): string {
  const segments = path.split("/").filter(Boolean).slice(0, 2);
  return segments.length > 0 ? `/${segments.join("/")}` : "/";
}

function dedupeKey(actor: string, context: AuthRequestContext, code: AuthDenialCode): string {
  const prefix = routePrefix(context.path);
  if (actor === ANONYMOUS_ACTOR) return `${context.identityKey}|${prefix}|${code}`;
  return `${context.identityKey}|${actor}|${prefix}|${code}`;
}

/** Sweep expired windows and, past the cap, evict the oldest insertion. */
function boundDedupeMap(now: number): void {
  if (denialWindows.size < AUTH_DENIAL_AUDIT_MAX_KEYS) return;
  for (const [key, seenAt] of denialWindows) {
    if (now - seenAt >= AUTH_DENIAL_AUDIT_WINDOW_MS) denialWindows.delete(key);
  }
  while (denialWindows.size >= AUTH_DENIAL_AUDIT_MAX_KEYS) {
    const oldest = denialWindows.keys().next().value;
    if (oldest === undefined) break;
    denialWindows.delete(oldest);
  }
}

/**
 * Record one gate-refusal audit row. Deduped per identity bucket + route prefix
 * + code inside AUTH_DENIAL_AUDIT_WINDOW_MS. Audit failures are logged as one
 * structured JSON line and never throw — a refusal response must be returned
 * unchanged even when the audit write fails.
 */
export function recordAuthDenial(db: Database | null | undefined, input: RecordAuthDenialInput): void {
  const { code, actor, context, detail } = input;
  const now = input.nowMs ?? Date.now();
  const key = dedupeKey(actor, context, code);
  const seenAt = denialWindows.get(key);
  if (seenAt !== undefined && now - seenAt < AUTH_DENIAL_AUDIT_WINDOW_MS) return;

  boundDedupeMap(now);
  // Mark seen BEFORE the insert attempt: a failing audit write must not cause
  // a retry storm on every subsequent refusal.
  denialWindows.delete(key);
  denialWindows.set(key, now);

  const action = `auth_denied.${code}`;
  const route = `${context.method} ${context.path}`;
  try {
    const target = db ?? getDb();
    if (!target) throw new Error("database unavailable");
    appendAudit(target, {
      actor,
      action,
      target: sanitizeAuditText(context.path, 256) ?? "/",
      now: new Date(now).toISOString(),
      ip: context.ip,
      userAgent: context.userAgent,
      route,
      detail: detail ?? undefined,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "auth_refusal_audit_failed",
        action,
        code,
        route,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

/** Convenience actor for the pre-authentication `unauthorized` refusal. */
export const ANONYMOUS_REFUSAL_ACTOR = ANONYMOUS_ACTOR;

/**
 * Read-only dedupe check (design §3.3): true only when the same key already
 * has an unexpired entry. Never mutates the map or sweeps.
 */
export function isAuthDenialThrottled(input: {
  code: AuthDenialCode;
  actor: string;
  context: AuthRequestContext;
  nowMs?: number;
}): boolean {
  const now = input.nowMs ?? Date.now();
  const key = dedupeKey(input.actor, input.context, input.code);
  const seenAt = denialWindows.get(key);
  return seenAt !== undefined && now - seenAt < AUTH_DENIAL_AUDIT_WINDOW_MS;
}

export interface RouteRefusalDenial {
  code: AuthDenialCode;
  detail: AuthRefusalDetail;
  /** Defaults to auth.userId; anonymous only for pre-auth request refusals. */
  actor?: string;
}

/**
 * Wrap one route-local authorization refusal return (design §2.1): build the
 * caller's original response expression unchanged, record one bounded
 * `auth_denied.<code>` row through the existing dedupe/recorder path, and
 * return the response. With no request context (synthetic AuthContext
 * literals) it skips auditing with no side effect. Audit failures never throw.
 */
export function withRouteRefusalAudit<T extends Response>(
  subject: AuthContext | Request | null | undefined,
  denial: RouteRefusalDenial,
  makeResponse: () => T,
): T {
  const response = makeResponse();
  try {
    if (!subject) return response;
    let context: AuthRequestContext | undefined;
    let actor: string;
    if (typeof (subject as AuthContext).userId === "string") {
      const auth = subject as AuthContext;
      context = auth.requestContext;
      actor = denial.actor ?? auth.userId;
    } else {
      context = buildAuditRequestContext(subject as Request);
      actor = denial.actor ?? ANONYMOUS_ACTOR;
    }
    if (!context) return response;
    recordAuthDenial(null, { code: denial.code, actor, context, detail: denial.detail });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "auth_refusal_audit_failed",
        action: `auth_denied.${denial.code}`,
        code: denial.code,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
  return response;
}

/**
 * Fixed external-envelope-code → internal denial mapping for dynamic
 * `forbidden(err.code, …)` branches (design §2.2). Excluded domain/policy
 * codes return null so the original response passes through untouched.
 */
export function routeRefusalDenialForEnvelopeCode(code: string): RouteRefusalDenial | null {
  switch (code) {
    case "role_required":
      return { code: "role_required", detail: "analyst_role_required" };
    case "role_forbidden":
      return { code: "role_forbidden", detail: "admin_business_separation" };
    case "admin_required":
      return { code: "admin_required", detail: "admin_role_required" };
    case "human_only":
      return { code: "human_only", detail: "human_session_required" };
    case "session_required":
      return { code: "session_required", detail: "cookie_session_required" };
    case "insufficient_scope":
      return { code: "insufficient_scope", detail: "bearer_propose_scope_required" };
    case "agent_forbidden":
      return { code: "agent_forbidden", detail: "agent_identity_forbidden" };
    case "insider_required":
      return { code: "insider_required", detail: "not_current_insider" };
    case "human_role_required":
      return { code: "human_role_required", detail: "human_role_grant_required" };
    case "lead_required":
      return { code: "lead_required", detail: "project_lead_required" };
    case "forbidden":
      return { code: "access_denied", detail: "membership_or_insider_required" };
    default:
      return null;
  }
}

/**
 * Convenience wrapper for dynamic `forbidden(err.code, …)` branches: maps the
 * external envelope code through the fixed mapper and wraps only when a
 * mapping exists; excluded domain/policy codes fall through untouched.
 */
export function withMappedRouteRefusalAudit<T extends Response>(
  subject: AuthContext | Request | null | undefined,
  envelopeCode: string,
  makeResponse: () => T,
): T {
  const denial = routeRefusalDenialForEnvelopeCode(envelopeCode);
  if (!denial) return makeResponse();
  return withRouteRefusalAudit(subject, denial, makeResponse);
}
