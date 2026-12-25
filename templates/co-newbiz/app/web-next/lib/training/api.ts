import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../../db/lib/access-control.ts";
import { fail } from "../envelope.ts";
import { TrainingError } from "./errors.ts";
import { reauthRateLimit, recordReauthFailure, verifyAdminPassword } from "./reauth.ts";

/** Mutating training responses (credentials once, re-auth failures) must never be cached. */
export function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Pragma", "no-cache");
  return response;
}

export function trainingErrorResponse(err: unknown): Response {
  if (err instanceof TrainingError) {
    const status = (
      [200, 201, 202, 400, 401, 403, 404, 408, 409, 410, 413, 422, 423, 429, 500, 503].includes(err.status)
        ? err.status
        : 500
    ) as Parameters<typeof fail>[0];
    return noStore(fail(status, err.code, err.message, err.details));
  }
  if ((err as { code?: unknown })?.code === "training_profile_required") {
    return noStore(
      fail(
        403,
        "training_profile_required",
        err instanceof Error ? err.message : "Training scenario operations require the training deployment profile.",
      ),
    );
  }
  return noStore(fail(500, "training_error", "Training scenario operation failed."));
}

/**
 * Verify the admin's current password; returns a no-store error Response on
 * failure (including rate limiting) or null when re-authentication succeeds.
 */
export async function checkReauth(db: Database, actorUserId: string, password: unknown): Promise<Response | null> {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const rl = reauthRateLimit(actorUserId, nowMs);
  if (!rl.allowed) {
    return noStore(
      fail(429, "reauth_rate_limited", "Too many failed re-authentication attempts. Try again later.", {
        retry_after_seconds: rl.retryAfterSeconds,
      }),
    );
  }
  const ok = typeof password === "string" && (await verifyAdminPassword(db, { userId: actorUserId, password, nowMs }));
  if (!ok) {
    recordReauthFailure(actorUserId, nowMs);
    appendAudit(db, { actor: actorUserId, action: "training.reauth_failed", target: "reauth", now });
    return noStore(fail(403, "reauth_failed", "Password re-authentication failed."));
  }
  return null;
}

export function backupDirFromEnv(): string {
  return process.env.CO_NEWBIZ_BACKUP_DIR?.trim() || "db/backups";
}
