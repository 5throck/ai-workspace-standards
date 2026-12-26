// Next.js Route Handler auth gate (ADR-0069/0070, ex-app/server/middleware.ts).
// This IS the "shared wrapper" ADR-0070 §Decision-2/3 mandates every
// app/api/** Route Handler call. Every Route Handler must call
// `authenticate(request)` before touching any data; there is no
// `proxy.ts`-matcher shortcut (Next.js edge middleware cannot reach
// the Prisma/bun:sqlite client — see ADR-0070 §Decision-3) and no Server
// Action anywhere touches the database (ADR-0070 §Decision-1).
//
// Deliberately reuses db/lib/accounts.ts's validateSession and
// db/lib/api-tokens.ts's validateApiToken UNCHANGED — same password
// hashing, same session/token lifecycle, same audit trail. The retired
// side-by-side Hono server shared these db/lib modules too, and web-next
// is now the only HTTP layer.

import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import { ANONYMOUS_ACTOR } from "../../../db/lib/access-control.ts";
import { validateSession, type UserRole } from "../../../db/lib/accounts.ts";
import { classifyApiTokenRejection, validateApiToken, type TokenScope } from "../../../db/lib/api-tokens.ts";
import { forbidden, unauthorized } from "./envelope.ts";
import { AGENT_KEYS } from "./agent-registry.generated.ts";
import { isHumanOnly } from "./human-only-routes.ts";
import { currentPrincipal } from "./mcp/principal-context.ts";
import { resolveClientIdentity } from "./client-identity.ts";
import {
  isAuthDenialThrottled,
  recordAuthDenial,
  type AuthDenialCode,
  type AuthRefusalDetail,
} from "./auth-refusal-audit.ts";

export const SESSION_COOKIE = "co_newbiz_session";
export const CSRF_COOKIE = "co_newbiz_csrf";

// Port of app/server/middleware.ts's requestIsSecure/sessionCookieOpts —
// used by the /api/auth/* routes (login/password-change) when setting the
// session cookie. Same X-Forwarded-Proto-aware logic: a TLS-terminating
// reverse proxy leaves the internal request http://, so the header is
// authoritative when present.
export function requestIsSecure(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0].trim() === "https";
  return request.url.startsWith("https://");
}

export function sessionCookieOpts(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure,
    maxAge: 12 * 3600, // SESSION_HOURS from db/lib/accounts.ts
  };
}

export interface AuthRequestContext {
  method: string;
  /** Pathname only, query string stripped (falls back to "/" on a malformed URL). */
  path: string;
  /** resolveClientIdentity(request).key — trusted bucket key. */
  identityKey: string;
  /** resolveClientIdentity(request).ip — trusted normalized IP or null. */
  ip: string | null;
  userAgent: string | null;
}

export interface AuthContext {
  userId: string;
  role: UserRole;
  via: "cookie" | "bearer";
  scopes: TokenScope[];
  mustChangePassword: boolean;
  sessionId?: string;
  tokenId?: string;
  requestContext?: AuthRequestContext;
}

/**
 * Shared trusted request-context builder (design §2.1): pathname only (query
 * stripped), trusted client identity bucket/IP from resolveClientIdentity, and
 * User-Agent. Used by the central gate and route-local refusal auditing.
 */
export function buildAuditRequestContext(request: Request): AuthRequestContext {
  let path = "/";
  try {
    path = new URL(request.url).pathname;
  } catch {
    path = "/";
  }
  const identity = resolveClientIdentity(request);
  return {
    method: request.method,
    path,
    identityKey: identity.key,
    ip: identity.ip,
    userAgent: request.headers.get("user-agent"),
  };
}

function auditAuthenticatedRefusal(auth: AuthContext, code: AuthDenialCode, detail: AuthRefusalDetail): void {
  // Synthetic AuthContext literals (tests / in-process helpers) carry no
  // request context: skip auditing with no DB access and no side effects.
  if (!auth.requestContext) return;
  recordAuthDenial(null, { code, actor: auth.userId, context: auth.requestContext, detail });
}

const MUST_CHANGE_ALLOWLIST = new Set(["/api/auth/me", "/api/auth/logout", "/api/auth/password-change"]);

function safeHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

type CookieLookup = { state: "absent" } | { state: "invalid" } | { state: "present"; value: string };

/**
 * Tri-state cookie reader (design §3.2): a present-but-malformed cookie
 * (percent-decode failure or empty value) is "invalid", distinct from
 * "absent". First-match semantics preserved.
 */
function readCookieState(request: Request, name: string): CookieLookup {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      let value: string;
      // FIND-0038: malformed percent-encoding is a malformed cookie, not a
      // 500.
      try {
        value = decodeURIComponent(rest.join("="));
      } catch {
        return { state: "invalid" };
      }
      return value.length === 0 ? { state: "invalid" } : { state: "present", value };
    }
  }
  return { state: "absent" };
}

/** Wrapper kept for CSRF: present value or undefined (unchanged behavior). */
function readCookie(request: Request, name: string): string | undefined {
  const state = readCookieState(request, name);
  return state.state === "present" ? state.value : undefined;
}

// ADR-0154: the 'propose' scope opens exactly one mutation — recording a
// decision proposal (POST /api/proposals). It never maps to REST 'write', so a
// propose-only token cannot reach any other mutating route.
function restScopesFor(request: Request, granted: readonly string[]): TokenScope[] {
  const scopes = (["read", "write"] as const).filter((s) => granted.includes(s));
  if (
    granted.includes("propose") &&
    request.method === "POST" &&
    new URL(request.url).pathname === "/api/proposals" &&
    !scopes.includes("write")
  ) {
    scopes.push("write");
  }
  return scopes;
}

export type AuthResult = { ok: true; auth: AuthContext } | { ok: false; response: Response };

/**
 * Fail-safe wrapper around classifyApiTokenRejection for the invalid-bearer
 * path: an unexpected classifier error must never turn a 401 refusal into a
 * 500, so it falls back to the generic `token_rejected` detail.
 */
export function classifyBearerRejectionSafe(db: Database, token: string): AuthRefusalDetail {
  try {
    return classifyApiTokenRejection(db, token);
  } catch {
    return "token_rejected";
  }
}

/**
 * The single entry point every app/api/** Route Handler calls first. Same
 * ordering as Hono's requireAuth: authenticate -> scope -> CSRF ->
 * must-change-password gate.
 */
export function authenticate(request: Request): AuthResult {
  const db = getDb();
  const header = request.headers.get("authorization") ?? "";
  const requestContext = buildAuditRequestContext(request);
  let auth: AuthContext | null = null;
  let bearerRejection: AuthRefusalDetail | null = null;
  let sessionInvalid = false;
  const refuse = (
    code: AuthDenialCode,
    actor: string,
    detail: AuthRefusalDetail,
    makeResponse: () => Response,
  ): AuthResult => {
    recordAuthDenial(db, { code, actor, context: requestContext, detail });
    return { ok: false, response: makeResponse() };
  };

  // ADR-0154: a route invoked in-process by /api/mcp runs as the OAuth-
  // delegated human. Only InProcessRestPort can enter this scope; no header
  // or cookie maps to it. Scopes narrow to the REST read/write vocabulary.
  const delegated = currentPrincipal();
  if (delegated) {
    auth = {
      userId: delegated.userId,
      role: delegated.role as UserRole,
      via: "bearer",
      scopes: restScopesFor(request, delegated.scopes),
      mustChangePassword: delegated.mustChangePassword,
      tokenId: delegated.tokenId,
      requestContext,
    };
  } else if (header.toLowerCase().startsWith("bearer ")) {
    const token = header.slice(7).trim();
    const valid = validateApiToken(db, token);
    if (valid) {
      auth = {
        userId: valid.userId,
        role: valid.role as UserRole,
        via: "bearer",
        scopes: valid.scopes,
        mustChangePassword: valid.mustChangePassword,
        tokenId: valid.tokenId,
        requestContext,
      };
    } else {
      // Invalid token path only: classify the rejection for the audit detail.
      // Skip the classifier when this anonymous unauthorized refusal is
      // already inside the dedupe window (detail is not persisted anyway).
      if (!isAuthDenialThrottled({ code: "unauthorized", actor: ANONYMOUS_ACTOR, context: requestContext })) {
        bearerRejection = classifyBearerRejectionSafe(db, token);
      }
    }
  } else {
    const sessionCookie = readCookieState(request, SESSION_COOKIE);
    if (sessionCookie.state === "invalid") {
      sessionInvalid = true;
    } else if (sessionCookie.state === "present") {
      const valid = validateSession(db, sessionCookie.value, new Date().toISOString());
      if (valid) {
        auth = {
          userId: valid.userId,
          role: valid.role,
          via: "cookie",
          scopes: ["read", "write"],
          mustChangePassword: valid.mustChangePassword,
          sessionId: valid.sessionId,
          requestContext,
        };
      } else {
        sessionInvalid = true;
      }
    }
  }

  if (!auth) {
    const detail = bearerRejection ?? (sessionInvalid ? "invalid_session" : "no_credentials");
    return refuse("unauthorized", ANONYMOUS_ACTOR, detail, () =>
      unauthorized("unauthorized", "Authentication required (session cookie or Bearer token)."),
    );
  }

  if (
    auth.via === "bearer" &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    !auth.scopes.includes("write")
  ) {
    return refuse("insufficient_scope", auth.userId, "bearer_read_scope_mutation", () =>
      forbidden("insufficient_scope", "This token is read-scoped; the requested mutation needs the 'write' scope."),
    );
  }

  // Human decisions, approvals and deletions need a web session: no bearer credential reaches them.
  if (
    auth.via === "bearer" &&
    (request.method === "DELETE" || isHumanOnly(request.method, requestContext.path, null))
  ) {
    return refuse("human_only", auth.userId, "bearer_or_agent_identity", () =>
      forbidden(
        "human_only",
        "This action is exercised from a human web session; bearer tokens and agent sessions cannot perform it.",
      ),
    );
  }

  if (auth.via === "cookie" && request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin) {
      const originHost = safeHost(origin);
      const host = request.headers.get("host");
      if (originHost && host && originHost !== host) {
        return refuse("csrf_rejected", auth.userId, "origin_mismatch", () =>
          forbidden("csrf_rejected", "Cross-origin request rejected."),
        );
      }
    }
    // Double-submit requires BOTH halves. Skipping the check when the CSRF
    // cookie is absent let cookie-authenticated mutations through without any
    // token (SameSite=lax was the only backstop) — now rejected.
    const cookieToken = readCookie(request, CSRF_COOKIE);
    if (!cookieToken) {
      return refuse("csrf_missing", auth.userId, "csrf_cookie_missing", () =>
        forbidden("csrf_missing", "CSRF cookie missing — reload the page and retry."),
      );
    }
    const headerToken = request.headers.get("x-csrf-token");
    if (!headerToken || headerToken !== cookieToken) {
      return refuse("csrf_token_mismatch", auth.userId, "csrf_header_mismatch_or_absent", () =>
        forbidden("csrf_token_mismatch", "CSRF token mismatch — refresh and retry."),
      );
    }
  }

  const path = requestContext.path;
  if (auth.mustChangePassword && !MUST_CHANGE_ALLOWLIST.has(path)) {
    return refuse("must_change_password", auth.userId, "password_change_required", () =>
      forbidden("must_change_password", "Password change is required before any other action."),
    );
  }

  return { ok: true, auth };
}

/**
 * How this request reached the route, for audit trails (ADR-0165 addendum):
 * 'mcp' = in-process call of an OAuth-delegated MCP client, 'ui' = cookie
 * session (the web app), 'api' = bearer token on REST (personal API token,
 * including the stdio MCP server's REST client).
 */
export function callPathOf(auth: AuthContext): "ui" | "api" | "mcp" {
  if (currentPrincipal()) return "mcp";
  return auth.via === "cookie" ? "ui" : "api";
}

/**
 * Human-only mutation guard (boundary #2, same predicate the human-only routes
 * inline): a cookie session of a non-agent account, never bearer, never the
 * in-process MCP principal. Returns the 403 human_only response, or null when
 * the caller is a human in the web app.
 */
export function humanOnlyDenied(auth: AuthContext, message: string): Response | null {
  if (auth.via !== "cookie" || currentPrincipal() || AGENT_KEYS.has(auth.userId)) {
    auditAuthenticatedRefusal(auth, "human_only", "bearer_or_agent_identity");
    return forbidden("human_only", message);
  }
  return null;
}

export function requireAdmin(auth: AuthContext): Response | null {
  if (auth.role !== "admin") {
    auditAuthenticatedRefusal(auth, "admin_required", "role_not_admin");
    return forbidden("admin_required", "Administrator role required.");
  }
  return null;
}

// ADR-0146: admin is a system operator kept apart from review/agenda content
// (ADR-0091), so business routes must reject it centrally instead of each
// route re-deriving the rule (a route that forgets it lets admin become a
// project lead and then 404 everywhere else).
export const ADMIN_BUSINESS_FORBIDDEN_MESSAGE =
  "Admin accounts are separated from review/agenda content (ADR-0091); perform this action with an analyst account.";
export const VIEWER_WRITE_FORBIDDEN_MESSAGE = "This action requires the analyst role or higher.";

export function requireBusinessActor(
  auth: AuthContext,
  mode: "read" | "write",
  opts?: { viewerMessage?: string },
): Response | null {
  if (auth.role === "admin") {
    auditAuthenticatedRefusal(auth, "role_forbidden", "admin_business_separation");
    return forbidden("role_forbidden", ADMIN_BUSINESS_FORBIDDEN_MESSAGE);
  }
  if (mode === "write" && auth.role === "viewer") {
    auditAuthenticatedRefusal(auth, "role_required", "viewer_write_denied");
    return forbidden("role_required", opts?.viewerMessage ?? VIEWER_WRITE_FORBIDDEN_MESSAGE);
  }
  return null;
}
