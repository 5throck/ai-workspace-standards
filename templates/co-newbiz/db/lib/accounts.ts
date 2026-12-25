// @version 1.2.0
/**
 * Account/session engine ??Wave 5.5, docs/security/security-model.md 짠4,
 * ADR-0009 (PBKDF2 reuse), design v1.0 짠4-9.
 *
 * Passwords: PBKDF2-HMAC-SHA256 / 210,000 iterations / 16B salt / 32B key,
 * imported from scripts/lib/auth.ts (FR-SEC-09 requires REUSE, not a copy).
 * Only salt+hash+iterations ever touch the DB; plaintext exists as a function
 * argument and nowhere else ??not in logs, not in audit payloads.
 *
 * Sessions: server-side rows; the bearer token is random 32 bytes and only
 * its SHA-256 is stored, so a DB dump cannot be replayed as a login.
 *
 * Lockout: 5 consecutive failures record a 30-minute cooldown window
 * (security-model §4); the window is audited and read by observability, but a
 * CORRECT password still authenticates during it and every failure response is
 * uniform `invalid_credentials` (T-20261208-006 class 2) — an unauthenticated
 * party cannot lock a known account out of service and cannot learn the lock
 * state or unlock time. `locked_until` remains for the audit trail.
 *
 * Authentication trail: EVERY failed attempt is audited as `login_failed`
 * (including unknown-id attempts — `actor_user_id` is FK-free TEXT, so the
 * attempted id is recorded even when no account matches it), in addition to
 * the lockout marker (`account_locked`) and the successful login (`login`),
 * so repudiation resistance does not depend on which way the attempt went
 * (logout is audited by app/server/auth.ts).
 *
 * Agents have no accounts (FR-SEC-08): every userId here refers to a human.
 */

import { createHash, randomBytes } from "node:crypto";
import type { Database } from "bun:sqlite";
import { hashPassword, PBKDF2_ITERATIONS, verifyPassword } from "../../scripts/lib/auth.ts";
import { ulid } from "./ulid.ts";
import { ANONYMOUS_ACTOR, appendAudit, sanitizeAuditText } from "./access-control.ts";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 30;
export const SESSION_HOURS = 12;
export const MIN_PASSWORD_LENGTH = 8;

export type UserRole = "admin" | "analyst" | "viewer";

interface StoredHash {
  password_salt: string;
  password_hash: string;
  password_iterations: number;
}

function storedHashOf(row: StoredHash) {
  return { salt: row.password_salt, hash: row.password_hash, iterations: row.password_iterations };
}

/**
 * verifyPassword with a corrupted-row guard: a malformed stored hash (bad
 * hex, truncated digest, garbage iteration count) makes timingSafeEqual
 * THROW on unequal lengths ??an exception here would turn a login attempt
 * against one damaged row into a 500. A hash that cannot be verified is,
 * by definition, not the right password: fail the comparison cleanly.
 */
async function verifyPasswordSafe(password: string, row: StoredHash): Promise<boolean> {
  try {
    return await verifyPassword(password, storedHashOf(row));
  } catch {
    return false;
  }
}

/**
 * Fixed, non-secret stored-hash fixture for the unknown-user login path
 * (FIND-0040). Its iteration count is the imported PBKDF2_ITERATIONS
 * (ADR-0009) — the same constant the real hash uses — so an attempt against an
 * unknown id performs the same one PBKDF2 verification an existing row does
 * and timing does not leak account existence even if iterations change later.
 */
const DUMMY_STORED_HASH: StoredHash = {
  password_salt: "00000000000000000000000000000000",
  password_hash: "0000000000000000000000000000000000000000000000000000000000000000",
  password_iterations: PBKDF2_ITERATIONS,
};

function lockoutDeadline(now: string): string {
  return new Date(new Date(now).getTime() + LOCKOUT_MINUTES * 60_000).toISOString();
}

function sessionExpiry(now: string): string {
  return new Date(new Date(now).getTime() + SESSION_HOURS * 3_600_000).toISOString();
}

export interface CreateUserOptions {
  userId: string;
  role: UserRole;
  password: string;
  displayName?: string;
  createdBy: string;
  now: string;
  wallGroup?: string | null;
}

/**
 * Create an account in `pending` status. Self-signup and admin creation both
 * land here; nothing authenticates until an admin approves (design 짠4-9).
 * The initial password is a known/communicated value, so the account is
 * flagged must_change_password=1 — the first login forces the change flow.
 */
export async function createUser(db: Database, rawOpts: CreateUserOptions): Promise<void> {
  // Never store an id with surrounding whitespace (login trims the same way).
  const opts = { ...rawOpts, userId: rawOpts.userId.trim() };
  if (!opts.userId) throw new Error("User id must not be empty.");
  if (opts.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const existing = db.query("SELECT user_id FROM app_user WHERE user_id = ?").get(opts.userId);
  if (existing) {
    throw new Error(`User '${opts.userId}' already exists.`);
  }
  const hashed = await hashPassword(opts.password);
  db.transaction(() => {
    db.run(
      `INSERT INTO app_user (id, user_id, display_name, role, status, password_salt, password_hash,
                             password_iterations, must_change_password, wall_group, created_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
      [
        ulid(),
        opts.userId,
        opts.displayName ?? null,
        opts.role,
        "pending",
        hashed.salt,
        hashed.hash,
        hashed.iterations,
        opts.wallGroup ?? null,
        opts.now,
      ],
    );
    appendAudit(db, { actor: opts.createdBy, action: "account_create", target: opts.userId, now: opts.now });
  })();
}

export interface UserSummary {
  user_id: string;
  display_name: string | null;
  role: UserRole;
  status: string;
  created_at: string;
  approved_at: string | null;
}

/**
 * List accounts for the admin console / CLI. Deliberately selects identity
 * columns only ??no hash material ever leaves the engine (FR-SEC-09: not
 * even an admin surface renders password data).
 */
export function listUsers(db: Database): UserSummary[] {
  return db
    .query("SELECT user_id, display_name, role, status, created_at, approved_at FROM app_user ORDER BY created_at")
    .all() as UserSummary[];
}

export interface ApproveUserOptions {
  userId: string;
  approvedBy: string;
  now: string;
}

/** pending -> active. The approver is recorded on the row and in the audit log. */
export function approveUser(db: Database, opts: ApproveUserOptions): void {
  db.transaction(() => {
    const res = db.run(
      "UPDATE app_user SET status = 'active', approved_by = ?, approved_at = ? WHERE user_id = ? AND status = 'pending'",
      [opts.approvedBy, opts.now, opts.userId],
    );
    if (res.changes === 0) {
      throw new Error(`'${opts.userId}' is not a pending account.`);
    }
    appendAudit(db, { actor: opts.approvedBy, action: "account_approve", target: opts.userId, now: opts.now });
  })();
}

export type AuthenticateResult =
  | { ok: true; mustChangePassword: boolean; session: { token: string; expiresAt: string } }
  | { ok: false; reason: "invalid_credentials" | "pending_approval" | "disabled" };

export interface AuthenticateOrigin {
  ip?: string | null;
  userAgent?: string | null;
  route?: string | null;
}

export interface AuthenticateOptions {
  userId: string;
  password: string;
  now: string;
  origin?: AuthenticateOrigin;
}

/**
 * Verify credentials and issue a session. Failure accounting:
 *   - unknown user / wrong password -> identical `invalid_credentials`
 *     (existence is not leaked), and EVERY failure is audited `login_failed`
 *     with the attempted id as both actor and target (design
 *     2026-11-11-admin-security-and-board-fixes §5 / SR2-min) — the
 *     audit-trail row must exist even when no account row does, so password
 *     sprays against non-existent ids leave a trace;
 *   - FIND-0040: the password is verified BEFORE any administrative status is
 *     disclosed. Every path runs exactly one PBKDF2 verification — unknown
 *     users against a fixed dummy hash, existing rows whatever their status.
 *     A wrong password returns uniform `invalid_credentials` for active,
 *     pending AND disabled accounts and never changes status; `disabled` /
 *     `pending_approval` are returned only when the password is correct;
 *   - 5th consecutive failure locks for 30 minutes (audited `account_locked`
 *     IN ADDITION TO the `login_failed` row, never instead of) — active
 *     accounts only; the bookkeeping itself never changes the uniform answer;
 *   - a successful login clears the counter (audited `login`).
 */
export async function authenticate(db: Database, rawOpts: AuthenticateOptions): Promise<AuthenticateResult> {
  // Surrounding whitespace on the user id is a typing/paste artifact; the
  // password is never trimmed (spaces may be intentional). Ids stay
  // case-sensitive.
  const opts = { ...rawOpts, userId: rawOpts.userId.trim() };
  // Pre-authentication attribution: the caller-chosen id is untrusted data, so
  // it is only ever recorded (sanitized) as target/attempted_user_id; the
  // actor is the fixed anonymous sentinel until a credential is verified.
  const attemptedId = sanitizeAuditText(opts.userId, 128) ?? "";
  const origin = {
    ip: rawOpts.origin?.ip ?? null,
    userAgent: rawOpts.origin?.userAgent ?? null,
    route: rawOpts.origin?.route ?? null,
  };
  const auditLoginFailure = (action: "login_failed" | "account_locked", detail: string): void => {
    appendAudit(db, {
      actor: ANONYMOUS_ACTOR,
      action,
      target: attemptedId,
      now: opts.now,
      ...origin,
      attemptedUserId: attemptedId,
      detail,
    });
  };
  const row = db.query("SELECT * FROM app_user WHERE user_id = ?").get(opts.userId) as
    | (StoredHash & {
        user_id: string;
        status: string;
        must_change_password: number;
        failed_attempts: number;
        locked_until: string | null;
      })
    | null;

  if (!row) {
    // Same PBKDF2 cost as a real row so timing does not reveal existence.
    await verifyPasswordSafe(opts.password, DUMMY_STORED_HASH);
    auditLoginFailure("login_failed", "unknown_user");
    return { ok: false, reason: "invalid_credentials" };
  }

  // Verify first, disclose status only after a correct password (FIND-0040).
  const valid = await verifyPasswordSafe(opts.password, row);
  if (!valid) {
    if (row.status === "active") {
      // T-20261208-006 class 2 — non-abusive lockout. The failure counter and
      // locked_until are still maintained for audit/observability, but a locked
      // account is NOT refused a correct password: an unauthenticated attacker
      // who knows only a user id cannot deny the legitimate owner service by
      // burning the counter. Every failure path returns the same
      // `invalid_credentials` shape, so lock state and any unlock time are never
      // disclosed to the caller.
      const attempts = row.failed_attempts + 1;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        const until = lockoutDeadline(opts.now);
        db.run("UPDATE app_user SET failed_attempts = ?, locked_until = ? WHERE user_id = ?", [
          attempts,
          until,
          opts.userId,
        ]);
        auditLoginFailure("account_locked", "lockout_threshold");
        auditLoginFailure("login_failed", "wrong_password");
        return { ok: false, reason: "invalid_credentials" };
      }
      db.run("UPDATE app_user SET failed_attempts = ? WHERE user_id = ?", [attempts, opts.userId]);
    }
    // Pending/disabled rows with a wrong password get the same uniform answer
    // and are left untouched (no status disclosure, no status change).
    auditLoginFailure(
      "login_failed",
      row.status === "disabled" ? "account_disabled" : row.status === "pending" ? "account_pending" : "wrong_password",
    );
    return { ok: false, reason: "invalid_credentials" };
  }

  // Password is correct: administrative status may now be disclosed.
  if (row.status === "disabled") {
    auditLoginFailure("login_failed", "account_disabled");
    return { ok: false, reason: "disabled" };
  }
  if (row.status === "pending") {
    auditLoginFailure("login_failed", "account_pending");
    return { ok: false, reason: "pending_approval" };
  }

  // Success clears the failure slate (also unlocks an expired lockout).
  db.run("UPDATE app_user SET failed_attempts = 0, locked_until = NULL, status = 'active' WHERE user_id = ?", [
    opts.userId,
  ]);
  const session = issueSession(db, { userId: opts.userId, now: opts.now });
  appendAudit(db, {
    actor: row.user_id,
    action: "login",
    target: session.sessionId,
    now: opts.now,
    ...origin,
  });
  return { ok: true, mustChangePassword: row.must_change_password === 1, session };
}

export interface SessionIssued {
  token: string;
  expiresAt: string;
  sessionId: string;
}

export function issueSession(db: Database, opts: { userId: string; now: string }): SessionIssued {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = sessionExpiry(opts.now);
  const sessionId = ulid();
  db.run("INSERT INTO session (id, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)", [
    sessionId,
    opts.userId,
    tokenHash,
    opts.now,
    expiresAt,
  ]);
  return { token, expiresAt, sessionId };
}

export interface ValidSession {
  userId: string;
  role: UserRole;
  mustChangePassword: boolean;
  sessionId: string;
}

/** Resolve a bearer token to a live session + account role, or null. */
export function validateSession(db: Database, token: string, now: string): ValidSession | null {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const row = db
    .query(
      `SELECT s.id AS session_id, s.user_id, u.role, u.must_change_password, u.status
       FROM session s JOIN app_user u ON u.user_id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
    )
    .get(tokenHash, now) as {
    session_id: string;
    user_id: string;
    role: UserRole;
    must_change_password: number;
    status: string;
  } | null;
  if (row?.status !== "active") return null;
  return {
    userId: row.user_id,
    role: row.role,
    mustChangePassword: row.must_change_password === 1,
    sessionId: row.session_id,
  };
}

export function revokeSessions(db: Database, opts: { userId: string; exceptSessionId?: string; now: string }): number {
  const res = db.run("UPDATE session SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?", [
    opts.now,
    opts.userId,
    opts.exceptSessionId ?? "",
  ]);
  return res.changes;
}

async function isPasswordReused(db: Database, userId: string, candidate: string): Promise<boolean> {
  const current = db
    .query("SELECT password_salt, password_hash, password_iterations FROM app_user WHERE user_id = ?")
    .get(userId) as StoredHash | null;
  if (current && (await verifyPasswordSafe(candidate, current))) return true;
  const history = db
    .query("SELECT password_salt, password_hash, password_iterations FROM password_history WHERE user_id = ?")
    .all(userId) as StoredHash[];
  for (const h of history) {
    if (await verifyPasswordSafe(candidate, h)) return true;
  }
  return false;
}

function persistNewPassword(
  db: Database,
  userId: string,
  hashed: { salt: string; hash: string; iterations: number },
): void {
  db.run("UPDATE app_user SET password_salt = ?, password_hash = ?, password_iterations = ? WHERE user_id = ?", [
    hashed.salt,
    hashed.hash,
    hashed.iterations,
    userId,
  ]);
}

function archiveCurrentPassword(db: Database, userId: string, current: StoredHash, now: string): void {
  db.run(
    "INSERT INTO password_history (id, user_id, password_salt, password_hash, password_iterations, changed_at) VALUES (?,?,?,?,?,?)",
    [ulid(), userId, current.password_salt, current.password_hash, current.password_iterations, now],
  );
}

export interface ChangePasswordOptions {
  userId: string;
  currentPassword: string;
  newPassword: string;
  now: string;
}

/**
 * User-initiated change (also the completion step of the forced
 * must-change-password flow). The current password must verify; the new one
 * is checked against the current hash and every password_history row; all
 * other sessions are revoked and a fresh one issued (security-model 짠4).
 */
export async function changePassword(db: Database, opts: ChangePasswordOptions): Promise<SessionIssued> {
  const row = db
    .query("SELECT password_salt, password_hash, password_iterations FROM app_user WHERE user_id = ?")
    .get(opts.userId) as StoredHash | null;
  if (!row) throw new Error(`User '${opts.userId}' does not exist.`);
  if (!(await verifyPasswordSafe(opts.currentPassword, row))) {
    throw new Error("Current password does not match.");
  }
  if (opts.newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (await isPasswordReused(db, opts.userId, opts.newPassword)) {
    throw new Error("New password matches a previously used password (password_history reuse block).");
  }

  const hashed = await hashPassword(opts.newPassword);
  const issued = db.transaction(() => {
    archiveCurrentPassword(db, opts.userId, row, opts.now);
    persistNewPassword(db, opts.userId, hashed);
    db.run("UPDATE app_user SET must_change_password = 0, failed_attempts = 0, locked_until = NULL WHERE user_id = ?", [
      opts.userId,
    ]);
    revokeSessions(db, { userId: opts.userId, now: opts.now });
    const session = issueSession(db, { userId: opts.userId, now: opts.now });
    appendAudit(db, { actor: opts.userId, action: "password_change", target: opts.userId, now: opts.now });
    return session;
  })();
  return issued;
}

export interface ResetPasswordOptions {
  userId: string;
  tempPassword: string;
  resetBy: string;
  now: string;
}

/**
 * Admin-initiated reset (security-model 짠4): sets a temporary password,
 * forces the change flow (must_change_password=1), clears the failure
 * counter/lockout, and revokes every existing session. A disabled account
 * cannot be resurrected this way ??re-enabling is a separate, audited
 * decision, not a side effect of a reset.
 */
export async function resetPassword(db: Database, opts: ResetPasswordOptions): Promise<void> {
  const row = db.query("SELECT status FROM app_user WHERE user_id = ?").get(opts.userId) as { status: string } | null;
  if (!row) throw new Error(`User '${opts.userId}' does not exist.`);
  if (row.status === "disabled")
    throw new Error("A disabled account cannot be reset ??re-enable it first (separate audited decision).");
  if (opts.tempPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const hashed = await hashPassword(opts.tempPassword);
  db.transaction(() => {
    persistNewPassword(db, opts.userId, hashed);
    db.run(
      "UPDATE app_user SET must_change_password = 1, failed_attempts = 0, locked_until = NULL, status = 'active' WHERE user_id = ?",
      [opts.userId],
    );
    revokeSessions(db, { userId: opts.userId, now: opts.now });
    appendAudit(db, { actor: opts.resetBy, action: "password_reset", target: opts.userId, now: opts.now });
  })();
}

// ---------------------------------------------------------------------------
// Account deletion and orphaned-access report
// ---------------------------------------------------------------------------

export interface DeleteUserResult {
  deleted: boolean;
  membershipsRevoked: number;
  insiderEntriesRemoved: number;
}

/**
 * Delete an account and, in the SAME transaction, revoke everything that
 * grants access (security-model need-to-know): project_member rows
 * (revoked_at, history kept), insider_list entries (removed_at + reason),
 * sessions, API/OAuth tokens (revoked_at), OAuth codes, human-role grants and
 * share links the user issued. Disable deliberately does NOT do this - it is
 * reversible and access is already blocked by status.
 *
 * Throws (and rolls everything back) when enforced FKs from history tables
 * (agent_position, decision_proposal, approved_by chains) still reference the
 * user; the caller should tell the admin to disable instead.
 */
export function deleteUser(db: Database, opts: { userId: string; deletedBy: string; now: string }): DeleteUserResult {
  const { userId, deletedBy, now } = opts;
  return db.transaction((): DeleteUserResult => {
    const exists = db.query("SELECT 1 AS x FROM app_user WHERE user_id = ?").get(userId);
    if (!exists) return { deleted: false, membershipsRevoked: 0, insiderEntriesRemoved: 0 };

    const members = db
      .query("SELECT project_id FROM project_member WHERE user_id = ? AND revoked_at IS NULL")
      .all(userId) as { project_id: string }[];
    db.run("UPDATE project_member SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, userId]);
    const insiders = db.run(
      "UPDATE insider_list SET removed_at = ?, reason = COALESCE(reason || ' | ', '') || 'removed: account deleted' WHERE user_id = ? AND removed_at IS NULL",
      [now, userId],
    ).changes;
    for (const m of members) {
      appendAudit(db, { actor: deletedBy, action: "membership_revoke", target: `${m.project_id}:${userId}`, now });
    }

    db.run("UPDATE session SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, userId]);
    db.run("UPDATE api_token SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, userId]);
    db.run("DELETE FROM oauth_code WHERE user_id = ?", [userId]);
    db.run("UPDATE oauth_client SET registered_by_user_id = NULL WHERE registered_by_user_id = ?", [userId]);
    db.run("UPDATE app_user_human_role SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL", [
      now,
      deletedBy,
      userId,
    ]);
    db.run("UPDATE share_link SET revoked_at = ? WHERE created_by = ? AND revoked_at IS NULL", [now, userId]);

    // Credentials and sessions of a deleted account have no audit value; the
    // FK on password_history/session/api_token forces removal before the user.
    db.run("DELETE FROM password_history WHERE user_id = ?", [userId]);
    db.run("DELETE FROM session WHERE user_id = ?", [userId]);
    db.run("DELETE FROM api_token WHERE user_id = ?", [userId]);
    db.run("DELETE FROM app_user WHERE user_id = ?", [userId]);

    appendAudit(db, {
      actor: deletedBy,
      action: "account_delete",
      target: `${userId} (memberships_revoked=${members.length}, insider_removed=${insiders})`,
      now,
    });
    return { deleted: true, membershipsRevoked: members.length, insiderEntriesRemoved: insiders };
  })();
}

export interface OrphanedMembership {
  project_id: string;
  user_id: string;
  project_role: string;
  reason: "user_missing" | "user_disabled";
  has_active_insider_entry: boolean;
}

/** Read-only: active memberships whose user no longer exists or is disabled. */
export function listOrphanedMemberships(db: Database): OrphanedMembership[] {
  const rows = db
    .query(
      `SELECT pm.project_id, pm.user_id, pm.project_role,
              CASE WHEN u.user_id IS NULL THEN 'user_missing' ELSE 'user_disabled' END AS reason,
              EXISTS (SELECT 1 FROM insider_list il WHERE il.project_id = pm.project_id AND il.user_id = pm.user_id AND il.removed_at IS NULL) AS ins
         FROM project_member pm
         LEFT JOIN app_user u ON u.user_id = pm.user_id
        WHERE pm.revoked_at IS NULL AND (u.user_id IS NULL OR u.status = 'disabled')
        ORDER BY pm.user_id, pm.project_id`,
    )
    .all() as (Omit<OrphanedMembership, "has_active_insider_entry"> & { ins: number })[];
  return rows.map(({ ins, ...r }) => ({ ...r, has_active_insider_entry: ins === 1 }));
}
