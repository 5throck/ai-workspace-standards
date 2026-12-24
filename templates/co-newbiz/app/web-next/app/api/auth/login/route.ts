// Port of app/server/auth.ts POST /api/auth/login — issues the session
// cookie on success.
//
// T-20261208-006 hardening:
//   class 1 — the throttle key comes from lib/client-identity.ts (trusted
//     CF-Connecting-IP behind the declared Cloudflare edge, never XFF);
//   class 2 — every failure is a uniform 401 `invalid_credentials`: no 423, no
//     "Locked until" message, no unlocked-at field. A correct password always
//     authenticates, so an unauthenticated attacker cannot deny a known account
//     service by burning its failure counter;
//   class 3 — request body is size-capped, read-timed-out and concurrency
//     capped per identity;
//   class 4 — a non-string / overlong userId or password is a 400, never a 500.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate as authenticateAccount } from "../../../../../../db/lib/accounts.ts";
import { badRequest, fail, ok } from "../../../../lib/envelope.ts";
import { CSRF_COOKIE, SESSION_COOKIE, requestIsSecure, sessionCookieOpts } from "../../../../lib/auth.ts";
import { resolveClientIdentity } from "../../../../lib/client-identity.ts";
import { loginThrottled, recordLoginFailure } from "../../../../lib/login-throttle.ts";
import { readJsonBodyWithinLimits, tryAcquireSlot } from "../../../../lib/public-route-guards.ts";

const MAX_USER_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function POST(request: Request) {
  const identity = resolveClientIdentity(request);
  if (loginThrottled(identity.key)) {
    return fail(429, "too_many_attempts", "Too many failed logins from this address — try again later.");
  }
  const release = tryAcquireSlot("auth-login", identity.key);
  if (!release) {
    return fail(429, "too_many_concurrent", "Too many concurrent login requests — try again shortly.");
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
    const { userId: rawUserId, password: rawPassword } = parsed as { userId?: unknown; password?: unknown };
    if (typeof rawUserId !== "string" || typeof rawPassword !== "string") {
      return badRequest("invalid_request", "userId and password are required.");
    }
    const userId = rawUserId.trim();
    if (!userId || userId.length > MAX_USER_ID_LENGTH || rawPassword.length > MAX_PASSWORD_LENGTH) {
      return badRequest("invalid_request", "userId and password are required.");
    }

    const origin = {
      ip: identity.ip,
      userAgent: request.headers.get("user-agent"),
      route: "POST /api/auth/login",
    };
    const result = await authenticateAccount(getDb(), {
      userId,
      password: rawPassword,
      now: new Date().toISOString(),
      origin,
    });
    if (!result.ok) {
      // Uniform for every credential failure (wrong password, unknown id,
      // lock window): same status, code and message. Pending/disabled keep
      // their existing distinct code — they are administrative states, not
      // credential or lockout state — and authenticate() now returns them only
      // AFTER the password has been verified (FIND-0040), so this is no longer
      // an anonymous account-status enumeration oracle.
      if (result.reason === "pending_approval" || result.reason === "disabled") {
        recordLoginFailure(identity.key);
        return fail(403, result.reason, "Login refused.");
      }
      recordLoginFailure(identity.key);
      return fail(401, "invalid_credentials", "Invalid credentials.");
    }

    const secure = requestIsSecure(request);
    const row = getDb().query("SELECT role FROM app_user WHERE user_id = ?").get(userId) as { role: string };
    const response = ok({
      userId,
      role: row.role,
      mustChangePassword: result.mustChangePassword,
      expiresAt: result.session.expiresAt,
    });
    response.cookies.set(SESSION_COOKIE, result.session.token, sessionCookieOpts(secure));
    response.cookies.set(CSRF_COOKIE, randomHex(32), {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      secure,
      maxAge: 12 * 3600,
    });
    return response;
  } finally {
    release();
  }
}
