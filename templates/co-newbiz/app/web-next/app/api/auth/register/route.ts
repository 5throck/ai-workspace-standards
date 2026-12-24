// Port of app/server/auth.ts POST /api/auth/register
//
// OWNER DECISION 2026-11-02 — self-registration CLOSED (access tightening,
// "Option A"; ADR-0146-adjacent). A default viewer account gets full business
// READ (requireBusinessActor read mode), so the previously open register
// endpoint let anyone reaching the login page create an account and see the
// entire deal pipeline (MNPI-adjacent). Registration is now refused by
// default; accounts are admin-provisioned only. Unaffected paths (verified):
// the CLI first-admin flow (`newbiz.ts user:create`/`user:approve`) and
// POST /api/admin/users (admin-session-gated) — neither goes through this
// route. Reversible: an operator may deliberately re-open registration by
// setting CO_NEWBIZ_ALLOW_REGISTER=1 (documented in .env.sample); the
// original rate-limited create path below is kept intact behind the flag.
//
// T-20261208-006 hardening: trusted identity (class 1), JSON body size/read
// timeout/concurrency ceilings (class 3), and type validation at the boundary
// so a non-string userId/password is a 400 not a 500 (class 4). Internal error
// text is never echoed (class 6).
import { createUser } from "../../../../../../db/lib/accounts.ts";
import { getDb } from "../../../../../../db/client.ts";
import { allowRegisterAttempt, trustedClientAddress, type AttemptMap } from "../../../../lib/register-rate-limit.ts";
import { badRequest, fail, ok } from "../../../../lib/envelope.ts";
import { readJsonBodyWithinLimits, tryAcquireSlot } from "../../../../lib/public-route-guards.ts";

const MAX_USER_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;
const MAX_DISPLAY_NAME_LENGTH = 200;

// Closed by default (owner decision 2026-11-02, Option A). Read per request so
// an operator can flip the flag without a code change; only the exact "1"
// enables.
function registrationEnabled(): boolean {
  return process.env.CO_NEWBIZ_ALLOW_REGISTER === "1";
}

// Unauthenticated self-registration is an abuse magnet (pending-queue spam,
// user-enumeration noise) — throttled per trusted client identity (L1).
const registerAttemptsByAddress: AttemptMap = new Map();

/** Only known, caller-safe validation messages are surfaced; everything else is generic. */
function safeRegisterMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/already exists|Password must be at least/.test(message)) return message;
  return "Registration failed.";
}

export async function POST(request: Request) {
  // The closed gate comes FIRST: while registration is disabled the endpoint
  // refuses everything at the door — no body parsing (no request-shape
  // oracle), no throttle-quota consumption, one uniform 403.
  if (!registrationEnabled()) {
    return fail(403, "registration_disabled", "Registration is disabled. Accounts are issued by the administrator.");
  }
  const identity = trustedClientAddress(request);
  const release = tryAcquireSlot("auth-register", identity);
  if (!release) {
    return fail(429, "too_many_concurrent", "Too many concurrent registration requests — try again shortly.");
  }
  try {
    const body = await readJsonBodyWithinLimits(request);
    if (!body.ok) {
      if (body.code === "invalid_json") return badRequest("invalid_request", "userId and password are required.");
      return fail(body.status, body.code, body.message);
    }
    const parsed = body.value;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return badRequest("invalid_request", "userId and password are required.");
    }
    const {
      userId: rawUserId,
      password: rawPassword,
      displayName: rawDisplayName,
    } = parsed as {
      userId?: unknown;
      password?: unknown;
      displayName?: unknown;
    };
    if (typeof rawUserId !== "string" || typeof rawPassword !== "string") {
      return badRequest("invalid_request", "userId and password are required.");
    }
    const userId = rawUserId.trim();
    if (!userId || userId.length > MAX_USER_ID_LENGTH || rawPassword.length > MAX_PASSWORD_LENGTH) {
      return badRequest("invalid_request", "userId and password are required.");
    }
    if (rawDisplayName !== undefined && typeof rawDisplayName !== "string") {
      return badRequest("invalid_request", "displayName must be a string.");
    }
    const displayName = typeof rawDisplayName === "string" ? rawDisplayName.trim() : "";
    if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      return badRequest("invalid_request", "displayName is too long.");
    }
    if (!allowRegisterAttempt(registerAttemptsByAddress, identity, Date.now())) {
      return fail(429, "too_many_attempts", "Too many registration attempts from this address — try again later.");
    }
    try {
      await createUser(getDb(), {
        userId,
        role: "viewer",
        password: rawPassword,
        displayName: displayName || undefined,
        createdBy: "self-signup",
        now: new Date().toISOString(),
      });
    } catch (err) {
      return badRequest("register_failed", safeRegisterMessage(err));
    }
    return ok({ userId, status: "pending" }, 201, {
      note: "Account awaits administrator approval before login.",
    });
  } finally {
    release();
  }
}
