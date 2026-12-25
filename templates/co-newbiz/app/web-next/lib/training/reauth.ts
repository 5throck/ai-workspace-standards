// Admin password re-authentication with a simple in-memory rate limit
// (5 failed attempts per 15 minutes per admin user). No persistent storage.
import type { Database } from "bun:sqlite";
import { verifyPassword } from "../../../../scripts/lib/auth.ts";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

const failuresByUser = new Map<string, number[]>();

function prune(userId: string, nowMs: number): number[] {
  const list = (failuresByUser.get(userId) ?? []).filter((t) => nowMs - t < WINDOW_MS);
  if (list.length === 0) failuresByUser.delete(userId);
  else failuresByUser.set(userId, list);
  return list;
}

export function reauthRateLimit(
  userId: string,
  nowMs: number = Date.now(),
): { allowed: boolean; failures: number; retryAfterSeconds: number } {
  const list = prune(userId, nowMs);
  if (list.length < MAX_FAILURES) return { allowed: true, failures: list.length, retryAfterSeconds: 0 };
  const oldest = list[0] ?? nowMs;
  return {
    allowed: false,
    failures: list.length,
    retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (nowMs - oldest)) / 1000)),
  };
}

export function recordReauthFailure(userId: string, nowMs: number = Date.now()): void {
  const list = prune(userId, nowMs);
  list.push(nowMs);
  failuresByUser.set(userId, list);
}

/** Test helper only. */
export function resetReauthStateForTests(): void {
  failuresByUser.clear();
}

export async function verifyAdminPassword(
  db: Database,
  opts: { userId: string; password: string; nowMs?: number },
): Promise<boolean> {
  void opts.nowMs;
  if (!opts.password) return false;
  const row = db
    .query("SELECT password_salt, password_hash, password_iterations FROM app_user WHERE user_id = ?")
    .get(opts.userId) as { password_salt: string; password_hash: string; password_iterations: number } | null;
  if (!row) return false;
  try {
    return await verifyPassword(opts.password, {
      salt: row.password_salt,
      hash: row.password_hash,
      iterations: row.password_iterations,
    });
  } catch {
    return false;
  }
}
