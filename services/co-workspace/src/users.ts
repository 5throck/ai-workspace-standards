/**
 * Wave B1 (P12): local user accounts — users + sessions tables, signup, login, profile.
 * Security invariants (second meeting): `Bun.password` argon2id hashing; session tokens stored
 * hashed with HttpOnly cookies; principal unification — `user.principal` is the trusted label
 * (default: email local-part) and key-file labels must match it or fall to "default".
 * Google SSO links by verified email (Wave B2) into the same users table.
 */

import { Database } from "bun:sqlite";
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { runMigrations } from "./migrations";
import {
  DEFAULT_LOOP_SCOPES,
  DEFAULT_LOOP_WINDOWS,
  validateDesignatedUsers,
  validateEnrollmentVariant,
  validateLoopScopes,
  validateLoopWindows,
  type LoopEnrollmentInput,
  type LoopGroupConfig,
  type LoopScopes,
  type LoopWindows,
} from "./tenant-loop";
import { sanitizeGroupPolicyShape, validateGroupPolicy, type GroupPolicy } from "./policy";
import { HttpError } from "./http";

/**
 * Password hashing with a test-mode cost floor (root fix for the windows runner
 * flake class, 2026-10-04: Bun's default argon2id params are CPU-bound enough to
 * blow 5s test budgets on loaded runners). `bun test` sets NODE_ENV=test, so the
 * suite hashes at a low memory cost (milliseconds); every non-test path — server,
 * CLI, docker — keeps Bun's secure defaults. verify() reads params from the hash,
 * so cross-mode verification is unaffected.
 */
function hashPasswordSync(password: string): string {
  if (process.env.NODE_ENV === "test") {
    // Narrow alias: the installed @types/bun declares only the 1-arg overload,
    // but the runtime accepts the argon2 params object (documented Bun API).
    type HashWithCost = (password: string, options: { algorithm: "argon2id"; memoryCost: number; timeCost: number }) => string;
    return (Bun.password.hashSync as HashWithCost)(password, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 });
  }
  return Bun.password.hashSync(password);
}

/** Async twin of hashPasswordSync for bulk paths (CSV import): the hash runs off the event
 * loop, so a 200-row import cannot stall other requests (2026-11-09 review M5). Same test-mode
 * cost floor as above. */
async function hashPasswordAsync(password: string): Promise<string> {
  if (process.env.NODE_ENV === "test") {
    type HashWithCost = (password: string, options: { algorithm: "argon2id"; memoryCost: number; timeCost: number }) => Promise<string>;
    return (Bun.password.hash as HashWithCost)(password, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 });
  }
  return Bun.password.hash(password);
}

/** A one-time temp credential: 12 chars from a 58-char alphabet (~70 bits). */
function newTempPassword(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const body = Array.from(randomBytes(12), (b) => alphabet[b % alphabet.length]).join("");
  return `co-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8)}`;
}

/** Stored policy JSON is re-validated on read (2026-11-09 review L3): a non-positive or
 * non-numeric limit is dropped (no opinion), and allowedVariants must be a string array.
 * Delegates to the shared policy canonicalizer (single implementation — migration v4 and
 * the assignment join read the same way). */
function sanitizeStoredPolicy(raw: unknown): GroupPolicy | null {
  const out = sanitizeGroupPolicyShape(raw);
  return Object.keys(out).length > 0 ? out : null;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  principal: string;
  passwordHash: string | null; // null for SSO-only accounts
  mustChangePassword?: boolean; // R1: set when the password is an admin-issued temp credential
  tempPasswordExpires?: string | null;
  googleSub: string | null;
  role: "user" | "admin";
  createdAt: string;
  deletedAt: string | null;
  /** Admin console (v3): non-NULL means the account is suspended — no session resolves. */
  disabledAt: string | null;
  /** Entitlement version the SESSION was issued under (design 2026-12-19 "Admin-only
   * access"). Attached by resolveSession from the session row — NOT a users-table column;
   * null on a users-table-only lookup (findById) or a pre-v6 session. */
  sessionEntitlementVersion?: number | null;
}

export type GroupKind = "general" | "loop";

/** Admin console group view (both kinds). `policy` is the validated GroupPolicy or null. */
export interface GroupRecord {
  groupId: string;
  name: string;
  kind: GroupKind;
  description: string | null;
  policy: GroupPolicy | null;
  memberCount: number;
  createdAt: string | null;
}

export interface UserQuery {
  q?: string;
  group?: string;
  status?: "active" | "pending" | "suspended" | "deleted";
  role?: "user" | "admin";
  page?: number;
  size?: number;
}

/** ── Admin console round 2 (v4 unit model): named policies, group-only assignments, and
 * (group, variant) loop enrollments. Design docs/designs/2026-11-09-gw-admin-console-round2-plan.md,
 * "2026-11-09 unit-model amendment" — policies attach to GROUPS ONLY and per-tenant loop
 * exceptions do not exist. ── */

export interface PolicyRecord {
  policyId: string;
  name: string;
  description: string | null;
  limits: GroupPolicy;
  createdAt: string | null;
  updatedAt: string | null;
  assignmentCount: number;
}

export interface PolicyAssignmentRecord {
  policyId: string;
  targetKind: "group";
  targetId: string;
}

/** A loop enrollment row. Extends the resolver's input shape (tenant-loop.ts
 * LoopEnrollmentInput) with the enrollment timestamp. */
export interface LoopEnrollmentRecord extends LoopEnrollmentInput {
  enrolledAt: string | null;
}

export interface LoopOperatorRecord {
  groupId: string;
  principal: string;
}

/** Thrown on a group-id collision (a loop write onto a general group, a duplicate create) or a
 * membership edit aimed at a loop group. Routes map it to 409. */
export class GroupConflictError extends Error {}

export interface SessionInfo {
  tokenHash: string;
  userId: string;
  expiresAt: string;
}

/** Session lifetime defaults (2026-10-03 session-hardening design D1): 24h absolute cap,
 * 4h idle expiry — activity slides the idle window, never the absolute cap. The store takes
 * the operator-configurable values from the gateway config. */
const DEFAULT_SESSION_TTL_MS = 24 * 3600 * 1000;
const DEFAULT_SESSION_IDLE_MS = 4 * 3600 * 1000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function principalFromEmail(email: string): string {
  return email.split("@")[0].toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

export class UserStore {
  private readonly db: Database;
  private readonly sessionTtlMs: number;
  private readonly sessionIdleMs: number;

  constructor(dataDir: string, sessionTtlMs = DEFAULT_SESSION_TTL_MS, sessionIdleMs = DEFAULT_SESSION_IDLE_MS) {
    this.sessionTtlMs = sessionTtlMs;
    this.sessionIdleMs = sessionIdleMs;
    const dir = join(dataDir, "tenants");
    mkdirSync(dir, { recursive: true });
    this.db = new Database(join(dir, "users.db"));
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      name TEXT NOT NULL,
      principal TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      google_sub TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      deleted_at TEXT
    );`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS pending_verifications (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );`);
    // Schema evolution moved into the versioned runner (design §4.1): the PII-safe column
    // additions and the legacy email-NOT-NULL rebuild are migration step v2, and the
    // tenant-loop groups tables are step v1. Same end state as the former inline block.
    try {
      runMigrations(this.db);
    } catch (err) {
      // A downgrade refusal (or any failed step) must not keep the handle: an object whose
      // constructor threw is unreachable, so nothing can ever close it — on Windows the
      // locked users.db then blocks deletion/repair until process exit (CI 2026-11-09).
      this.db.close();
      throw err;
    }
  }

  private rowToUser(r: Record<string, unknown>): UserRecord {
    return {
      id: r.id as string,
      email: r.email as string,
      name: r.name as string,
      principal: r.principal as string,
      passwordHash: (r.password_hash as string | null) ?? null,
      googleSub: (r.google_sub as string | null) ?? null,
      role: (r.role as "user" | "admin") ?? "user",
      mustChangePassword: Boolean(r.must_change_password),
      tempPasswordExpires: (r.temp_password_expires as string | null) ?? null,
      createdAt: r.created_at as string,
      deletedAt: (r.deleted_at as string | null) ?? null,
      disabledAt: (r.disabled_at as string | null) ?? null,
    };
  }

  /** Bootstrap the admin from CO_WORKSPACE_ADMIN_EMAIL (idempotent). When the email matches
   * an EXISTING non-admin user, that user is promoted — loud for the operator (2026-10-03
   * review M5): the return carries `promoted` so the caller logs and audits it, and the
   * promoted user's live sessions are invalidated so the grant takes effect on a fresh
   * sign-in rather than silently upgrading an in-flight session. */
  bootstrapAdmin(email: string): { user: UserRecord | null; promoted: boolean } {
    const existing = this.findByEmail(email);
    if (existing) {
      if (existing.role !== "admin") {
        this.db.query("UPDATE users SET role='admin' WHERE id=?").run(existing.id);
        this.db.query("DELETE FROM sessions WHERE user_id=?").run(existing.id);
        return { user: { ...existing, role: "admin" }, promoted: true };
      }
      return { user: existing, promoted: false };
    }
    return { user: this.createUser({
      email,
      name: email.split("@")[0],
      password: null,
      role: "admin",
    }), promoted: false };
  }

  createUser(init: {
    email: string;
    name: string;
    password: string | null;
    role?: "user" | "admin";
    googleSub?: string;
  }): UserRecord | null {
    const email = init.email.trim().toLowerCase();
    if (this.findByEmail(email)) return null; // already exists
    let principal = principalFromEmail(email);
    if (this.findByPrincipal(principal)) principal = `${principal}-${randomBytes(2).toString("hex")}`;
    const id = `u-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const passwordHash = init.password ? hashPasswordSync(init.password) : null;
    this.db
      .query(
        `INSERT INTO users (id, email, name, principal, login_id, password_hash, google_sub, role, created_at, deleted_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(id, email, init.name, principal, principal, passwordHash, init.googleSub ?? null, init.role ?? "user", new Date().toISOString(), new Date().toISOString());
    return this.findByEmail(email);
  }

  findByEmail(email: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE email = ? AND deleted_at IS NULL")
      .get(email.trim().toLowerCase()) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  findById(id: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL")
      .get(id) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  findByPrincipal(principal: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE principal = ? AND deleted_at IS NULL")
      .get(principal) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  /** True when a suspended or deleted account holds this principal (2026-11-09 review M2). The
   * row is checked including soft-deleted accounts, since findByPrincipal excludes them. */
  isPrincipalBlocked(principal: string): boolean {
    const r = this.db.query("SELECT disabled_at, deleted_at FROM users WHERE principal = ?").get(principal) as
      | { disabled_at: string | null; deleted_at: string | null }
      | null;
    return Boolean(r && (r.disabled_at || r.deleted_at));
  }

  findByGoogleSub(googleSub: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE google_sub = ? AND deleted_at IS NULL")
      .get(googleSub) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  /** Verify credentials for local login; null = invalid. */
  async verifyLogin(email: string, password: string): Promise<UserRecord | null> {
    const user = this.findByEmail(email);
    if (!user?.passwordHash) return null;
    const ok = await Bun.password.verify(password, user.passwordHash);
    return ok ? user : null;
  }

  /** ── Wave B1b: PII-safe accounts (login by ID; raw email discarded after verification) ── */

  findByLoginId(loginId: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE login_id = ? AND deleted_at IS NULL")
      .get(loginId.toLowerCase()) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  /** Create a PENDING account: login_id + email hash only — the raw email lives solely in the
   * transient pending_verifications row (needed to deliver the mail) and is dropped on
   * verification. Returns { ok:false, reason } instead of throwing. */
  async createPendingAccount(init: {
    loginId: string;
    email: string;
    password: string;
    name?: string;
  }): Promise<{ ok: true; verificationToken: string } | { ok: false; reason: "login_taken" | "email_taken" | "invalid_login" }> {
    const loginId = init.loginId.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,31}$/.test(loginId)) return { ok: false, reason: "invalid_login" };
    if (this.findByLoginId(loginId)) return { ok: false, reason: "login_taken" };
    const email = init.email.trim().toLowerCase();
    const emailHash = createHash("sha256").update(email).digest("hex");
    if (this.findByEmailHash(emailHash)) return { ok: false, reason: "email_taken" };
    const id = `u-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const principal = loginId; // principal unification: login ID is the trusted principal
    const passwordHash = hashPasswordSync(init.password);
    this.db
      .query(
        `INSERT INTO users (id, email, name, principal, password_hash, google_sub, role, created_at, deleted_at, login_id, email_hash, verified_at)
         VALUES (?, NULL, ?, ?, ?, NULL, 'user', ?, NULL, ?, ?, NULL)`,
      )
      .run(id, init.name ?? loginId, principal, passwordHash, new Date().toISOString(), loginId, emailHash);
    const token = randomBytes(24).toString("hex");
    this.db
      .query("INSERT INTO pending_verifications (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .run(hashToken(token), id, email, new Date(Date.now() + 24 * 3600 * 1000).toISOString());
    return { ok: true, verificationToken: token };
  }

  findByEmailHash(emailHash: string): UserRecord | null {
    const r = this.db
      .query("SELECT * FROM users WHERE email_hash = ? AND deleted_at IS NULL")
      .get(emailHash) as Record<string, unknown> | null;
    return r ? this.rowToUser(r) : null;
  }

  /** Consume a verification token (24h expiry): activates the account and DROPS the pending
   * row containing the raw email — post-activation the account is pseudonymous (login_id +
   * email hash). Returns the login_id on success. */
  verifyEmail(token: string): string | null {
    const row = this.db
      .query("SELECT * FROM pending_verifications WHERE token_hash = ?")
      .get(hashToken(token)) as Record<string, unknown> | null;
    if (!row) return null;
    this.db.query("DELETE FROM pending_verifications WHERE token_hash = ?").run(hashToken(token));
    if (new Date(row.expires_at as string).getTime() < Date.now()) return null;
    const userId = row.user_id as string;
    const user = this.findById(userId);
    if (!user) return null;
    this.db.query("UPDATE users SET verified_at=? WHERE id=?").run(new Date().toISOString(), userId);
    return user.principal;
  }

  /** Login by ID + password; requires a verified account. */
  async verifyLoginById(loginId: string, password: string): Promise<UserRecord | null> {
    const user = this.findByLoginId(loginId);
    if (!user?.passwordHash) return null;
    if (!this.isVerified(user.id)) return null;
    const ok = await Bun.password.verify(password, user.passwordHash);
    return ok ? user : null;
  }

  isVerified(userId: string): boolean {
    const r = this.db.query("SELECT verified_at FROM users WHERE id = ?").get(userId) as
      | { verified_at: string | null }
      | null;
    return Boolean(r?.verified_at);
  }

  /** Resend support: re-issue a verification token for a still-pending account. */
  reissueVerification(loginId: string): { token: string; email: string } | null {
    const user = this.findByLoginId(loginId);
    if (!user || this.isVerified(user.id)) return null;
    const pending = this.db
      .query("SELECT email FROM pending_verifications WHERE user_id = ?")
      .get(user.id) as { email: string } | null;
    if (!pending) return null;
    const token = randomBytes(24).toString("hex");
    this.db
      .query("INSERT INTO pending_verifications (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .run(hashToken(token), user.id, pending.email, new Date(Date.now() + 24 * 3600 * 1000).toISOString());
    return { token, email: pending.email };
  }

  /** R3: self-service password change. The caller must have verified the current
   * credential. The session that performed the change survives (SEC-06: every OTHER
   * session of the user is invalidated). */
  /** Settings-profile design (read-only account email state): booleans only — the raw
   * address and its hash never leave the store (PII-safe accounts keep only the hash). */
  emailState(userId: string): { configured: boolean; changePending: boolean } {
    const row = this.db.query("SELECT email_hash FROM users WHERE id = ?").get(userId) as
      | { email_hash: string | null }
      | null;
    const pending = this.db
      .query("SELECT 1 AS x FROM pending_verifications WHERE user_id = ? AND expires_at > ?")
      .get(userId, new Date().toISOString());
    return { configured: Boolean(row?.email_hash && row.email_hash.length > 0), changePending: Boolean(pending) };
  }

  changePassword(userId: string, newPassword: string, keepToken?: string | null): UserRecord | null {
    const user = this.findById(userId);
    if (!user) return null;
    this.db.query("UPDATE users SET password_hash=? WHERE id=?").run(hashPasswordSync(newPassword), userId);
    if (keepToken) {
      this.db.query("DELETE FROM sessions WHERE user_id=? AND token_hash != ?").run(userId, hashToken(keepToken));
    } else {
      this.db.query("DELETE FROM sessions WHERE user_id=?").run(userId);
    }
    return this.findById(userId);
  }

  /** R3 (admin): change a user's display name. */
  renameUser(userId: string, name: string): UserRecord | null {
    const user = this.findById(userId);
    if (!user) return null;
    this.db.query("UPDATE users SET name=? WHERE id=?").run(name, userId);
    return this.findById(userId);
  }

  /** R3: self-service email change, verification-required. Stages the new address as a
   * pending verification (raw email lives ≤24h there; only the hash lands on the account,
   * preserving the PII-safe invariant). */
  createEmailChange(
    userId: string,
    email: string,
  ): { ok: true; token: string } | { ok: false; reason: "email_taken" | "invalid_email" | "unchanged" } {
    const normalized = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) return { ok: false, reason: "invalid_email" };
    const emailHash = createHash("sha256").update(normalized).digest("hex");
    const current = this.db.query("SELECT email_hash FROM users WHERE id = ?").get(userId) as
      | { email_hash: string | null }
      | null;
    if (!current) return { ok: false, reason: "invalid_email" };
    if (current.email_hash === emailHash) return { ok: false, reason: "unchanged" };
    if (this.findByEmailHash(emailHash)) return { ok: false, reason: "email_taken" };
    this.db.query("DELETE FROM pending_verifications WHERE user_id=?").run(userId); // supersede prior staging
    const token = randomBytes(24).toString("hex");
    this.db
      .query("INSERT INTO pending_verifications (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .run(hashToken(token), userId, normalized, new Date(Date.now() + 24 * 3600 * 1000).toISOString());
    return { ok: true, token };
  }

  /** Consume a staged email change: swap the account's email hash — the raw email is
   * dropped with the pending row. `expectUserId` (2026-10-03 review M4): when provided,
   * a pending row belonging to a DIFFERENT user aborts as `invalid` — a leaked/phished
   * token must not let one account hijack another's email. */
  verifyEmailChange(token: string, expectUserId?: string): { ok: true; principal: string } | { ok: false; reason: "invalid" | "email_taken" } {
    const row = this.db
      .query("SELECT * FROM pending_verifications WHERE token_hash = ?")
      .get(hashToken(token)) as Record<string, unknown> | null;
    if (!row) return { ok: false, reason: "invalid" };
    this.db.query("DELETE FROM pending_verifications WHERE token_hash = ?").run(hashToken(token));
    if (new Date(row.expires_at as string).getTime() < Date.now()) return { ok: false, reason: "invalid" };
    if (expectUserId !== undefined && row.user_id !== expectUserId) return { ok: false, reason: "invalid" };
    const email = (row.email as string).trim().toLowerCase();
    const emailHash = createHash("sha256").update(email).digest("hex");
    const holder = this.findByEmailHash(emailHash);
    if (holder && holder.id !== row.user_id) return { ok: false, reason: "email_taken" };
    this.db.query("UPDATE users SET email_hash=? WHERE id=?").run(emailHash, row.user_id as string);
    const user = this.findById(row.user_id as string);
    if (!user) return { ok: false, reason: "invalid" };
    return { ok: true, principal: user.principal };
  }

  /** Create a login session; returns the raw token (cookie value). Stored hashed.
   * Absolute expiry = now + TTL (session-hardening design D2); the idle window is tracked
   * by last_seen_at and slides with activity up to the absolute cap. The session records
   * the principal's CURRENT entitlement version (design 2026-12-19 "Admin-only access") —
   * admin surfaces compare it on every request and fail closed after any bump. */
  createSession(userId: string): string {
    const token = randomBytes(32).toString("hex");
    const now = new Date();
    const owner = this.findById(userId);
    const entitlementVersion = owner ? this.entitlementVersionOf(owner.principal) : 1;
    this.db
      .query("INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at, created_at, entitlement_version) VALUES (?, ?, ?, ?, ?, ?)")
      .run(hashToken(token), userId, new Date(now.getTime() + this.sessionTtlMs).toISOString(), now.toISOString(), now.toISOString(), entitlementVersion);
    return token;
  }

  resolveSession(token: string | undefined): UserRecord | null {
    if (!token) return null;
    const row = this.db
      .query("SELECT * FROM sessions WHERE token_hash = ?")
      .get(hashToken(token)) as Record<string, unknown> | null;
    if (!row) return null;
    const now = Date.now();
    const expired =
      new Date(row.expires_at as string).getTime() < now ||
      new Date((row.last_seen_at as string | null) ?? (row.expires_at as string)).getTime() + this.sessionIdleMs < now;
    if (expired) {
      this.db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
      return null;
    }
    const user = this.findById(row.user_id as string);
    // Admin console (§7): a suspended account resolves no session; the presented row is dropped.
    if (user?.disabledAt) {
      this.db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
      return null;
    }
    // Slide the idle window with activity — throttled to one write per idleWindow/12 so the
    // per-request resolve path does not hit the DB every time.
    const lastSeen = new Date((row.last_seen_at as string | null) ?? 0).getTime();
    if (now - lastSeen > this.sessionIdleMs / 12) {
      this.db.query("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(new Date(now).toISOString(), hashToken(token));
    }
    // The session's recorded entitlement version rides the resolved user (design
    // 2026-12-19 "Admin-only access"); pre-v6 sessions carry NULL and fail the admin
    // check once — fail-closed.
    return { ...user!, sessionEntitlementVersion: (row.entitlement_version as number | null) ?? null };
  }

  /** 2026-10-03 session-hardening design (D6): the caller's own sessions, newest
   * activity first; `current` flags the presented token. */
  listSessions(token: string | undefined): Array<{ current: boolean; createdAt: string; lastActive: string; expiresAt: string }> {
    if (!token) return [];
    const currentHash = hashToken(token);
    const rows = this.db
      .query("SELECT * FROM sessions WHERE user_id = (SELECT user_id FROM sessions WHERE token_hash = ?) ORDER BY COALESCE(last_seen_at, expires_at) DESC")
      .all(currentHash) as Record<string, unknown>[];
    return rows.map((r) => ({
      current: r.token_hash === currentHash,
      createdAt: r.created_at as string,
      lastActive: (r.last_seen_at as string | null) ?? (r.expires_at as string),
      expiresAt: r.expires_at as string,
    }));
  }

  /** Revoke every session of the presented token's user EXCEPT the presented one. */
  revokeOtherSessions(token: string | undefined): number {
    if (!token) return 0;
    const row = this.db.query("SELECT user_id FROM sessions WHERE token_hash = ?").get(hashToken(token)) as { user_id: string } | null;
    if (!row) return 0;
    return Number(this.db.query("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(row.user_id, hashToken(token)).changes);
  }

  /** Revoke ALL sessions of the presented token's user — including the current one. */
  revokeAllSessions(token: string | undefined): number {
    if (!token) return 0;
    const row = this.db.query("SELECT user_id FROM sessions WHERE token_hash = ?").get(hashToken(token)) as { user_id: string } | null;
    if (!row) return 0;
    return Number(this.db.query("DELETE FROM sessions WHERE user_id = ?").run(row.user_id).changes);
  }

  destroySession(token: string | undefined): void {
    if (!token) return;
    // Logout bumps the principal's entitlement version (design 2026-12-19 "Admin-only
    // access"): cursors, streams and pinned-projection handles issued before the logout
    // fail closed on their next use.
    const row = this.db.query("SELECT principal FROM users WHERE id = (SELECT user_id FROM sessions WHERE token_hash = ?)").get(hashToken(token)) as { principal: string } | null;
    this.db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
    if (row) this.bumpEntitlementVersion(row.principal);
  }

  // ── Per-principal entitlement versions (design 2026-12-19 "Admin-only access") ──

  /** The principal's current entitlement version; 1 when never bumped. */
  entitlementVersionOf(principal: string): number {
    const row = this.db
      .query("SELECT version FROM entitlement_versions WHERE principal = ?")
      .get(principal) as { version: number } | null;
    return row ? Number(row.version) : 1;
  }

  /** Bump on every admin-role grant or revocation, every entitlement (group membership)
   * change and logout. Sessions, streams and cursors issued under the old version fail
   * closed afterwards; the client recovers with a fresh sign-in. */
  bumpEntitlementVersion(principal: string): number {
    const next = this.entitlementVersionOf(principal) + 1;
    this.db
      .query("INSERT INTO entitlement_versions (principal, version) VALUES (?, ?) ON CONFLICT(principal) DO UPDATE SET version = excluded.version")
      .run(principal, next);
    return next;
  }

  /** Graceful shutdown (2026-10-03 review H3): checkpoint WAL before process exit. */
  close(): void {
    this.db.close();
  }

  /** Usability wave R1: an admin reset issues a one-time TEMP PASSWORD — shown once to the
   * admin (stored only as its argon2id hash), 15-minute expiry, and every existing session
   * of the target is purged (SEC-06). First login with it forces a rotation. */
  createTempPassword(userId: string): string {
    const temp = newTempPassword();
    this.storeTempPassword(userId, hashPasswordSync(temp));
    return temp;
  }

  /** Async variant for bulk issuance (CSV import): same credential and effects, hashed off the
   * event loop (2026-11-09 review M5). */
  async createTempPasswordAsync(userId: string): Promise<string> {
    const temp = newTempPassword();
    this.storeTempPassword(userId, await hashPasswordAsync(temp));
    return temp;
  }

  private storeTempPassword(userId: string, passwordHash: string): void {
    this.db
      .query("UPDATE users SET password_hash=?, must_change_password=1, temp_password_expires=? WHERE id=?")
      .run(passwordHash, new Date(Date.now() + 15 * 60 * 1000).toISOString(), userId);
    this.db.query("DELETE FROM sessions WHERE user_id=?").run(userId);
  }

  /** True when the account still carries an admin-issued temp credential past its expiry. */
  tempPasswordExpired(user: UserRecord): boolean {
    return Boolean(user.mustChangePassword) && new Date(user.tempPasswordExpires ?? 0).getTime() < Date.now();
  }

  /** Complete the forced first-login rotation: clear the temp flag and rotate sessions
   * (SEC-06: every OTHER session is invalidated). The session that performed the rotation
   * SURVIVES and continues into the app — R3 parity (2026-10-02 rotation-keeps-session
   * design): the old purge-everything variant dropped the just-authenticated user onto
   * the signed-out sidebar card and forced a confusing re-login. */
  completeTempPasswordChange(userId: string, newPassword: string, keepToken?: string | null): UserRecord | null {
    if (!this.findById(userId)) return null;
    this.db
      .query("UPDATE users SET password_hash=?, must_change_password=0, temp_password_expires=NULL WHERE id=?")
      .run(hashPasswordSync(newPassword), userId);
    if (keepToken) {
      this.db.query("DELETE FROM sessions WHERE user_id=? AND token_hash != ?").run(userId, hashToken(keepToken));
    } else {
      this.db.query("DELETE FROM sessions WHERE user_id=?").run(userId);
    }
    return this.findById(userId);
  }

  /** Wave B2: record the Google subject on an account linked by verified email. */
  linkGoogleSub(userId: string, googleSub: string): void {
    this.db.query("UPDATE users SET google_sub=? WHERE id=?").run(googleSub, userId);
  }

  /** Wave B3: user listing for admins (includes soft-deleted). */
  listUsers(): UserRecord[] {
    const rows = this.db.query("SELECT * FROM users ORDER BY created_at ASC").all() as Record<string, unknown>[];
    return rows.map((r) => this.rowToUser(r));
  }

  /** Wave B3: soft delete a user (archive). Tenants are handled by the caller. */
  softDeleteUser(userId: string): boolean {
    const user = this.findById(userId);
    if (!user) return false;
    this.db
      .query("UPDATE users SET deleted_at=? WHERE id=?")
      .run(new Date().toISOString(), userId);
    this.db.query("DELETE FROM sessions WHERE user_id=?").run(userId);
    return true;
  }

  /** ── Tenant-loop groups (design 2026-11-08-gw-tenant-loop-and-hardening-design §4.1,
   * tables created by migration v1). `loop_config` JSON is the canonical payload
   * (designatedUsers/scopes/windows); the `user_groups` join mirrors the membership for
   * queryability — both are written from this single input, so they cannot diverge. ── */

  private rowToGroup(r: { group_id: string; name: string; loop_config: string }): LoopGroupConfig {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(r.loop_config) as Record<string, unknown>;
    } catch {
      /* unreadable config → empty defaults; consumers validate */
    }
    return {
      groupId: r.group_id,
      name: r.name,
      designatedUsers: Array.isArray(parsed.designatedUsers) ? (parsed.designatedUsers as string[]) : [],
      scopes: (parsed.scopes ?? undefined) as LoopGroupConfig["scopes"],
      windows: (parsed.windows ?? undefined) as LoopGroupConfig["windows"],
    };
  }

  upsertGroup(group: LoopGroupConfig): void {
    const payload = JSON.stringify({
      designatedUsers: group.designatedUsers,
      ...(group.scopes ? { scopes: group.scopes } : {}),
      ...(group.windows ? { windows: group.windows } : {}),
    });
    this.db.transaction(() => {
      const existing = this.db.query("SELECT kind FROM groups WHERE group_id=?").get(group.groupId) as { kind: string } | null;
      if (existing && existing.kind !== "loop") throw new GroupConflictError(`group ${group.groupId} is a general group`);
      this.db
        .query(
          `INSERT INTO groups (group_id, name, loop_config, kind, created_at) VALUES (?, ?, ?, 'loop', ?)
           ON CONFLICT(group_id) DO UPDATE SET name=excluded.name, loop_config=excluded.loop_config`,
        )
        .run(group.groupId, group.name || group.groupId, payload, new Date().toISOString());
      // Re-sync the join mirror from the same input.
      this.db.query("DELETE FROM user_groups WHERE group_id=?").run(group.groupId);
      for (const principal of group.designatedUsers) {
        this.db.query("INSERT OR IGNORE INTO user_groups (group_id, principal) VALUES (?, ?)").run(group.groupId, principal);
      }
    })();
  }

  getGroup(groupId: string): LoopGroupConfig | undefined {
    const r = this.db.query("SELECT group_id, name, loop_config FROM groups WHERE group_id=? AND kind='loop'").get(groupId) as
      | { group_id: string; name: string; loop_config: string }
      | null;
    return r ? this.rowToGroup(r) : undefined;
  }

  listGroups(): LoopGroupConfig[] {
    const rows = this.db.query("SELECT group_id, name, loop_config FROM groups WHERE kind='loop' ORDER BY group_id ASC").all() as Array<{
      group_id: string;
      name: string;
      loop_config: string;
    }>;
    return rows.map((r) => this.rowToGroup(r));
  }

  deleteGroup(groupId: string): boolean {
    return this.db.transaction(() => {
      // Cascade (round-2 amendment C): same group-id-reuse inheritance-escalation rationale
      // as deleteGeneralGroup — the v4 rows must not outlive the group id.
      this.deleteGroupDependencyRows(groupId);
      // Every member loses an entitlement (their membership) — bump each one (design
      // 2026-12-19 "Admin-only access"), captured BEFORE the rows are deleted.
      const members = this.db.query("SELECT principal FROM user_groups WHERE group_id = ?").all(groupId) as Array<{ principal: string }>;
      const info = this.db.query("DELETE FROM groups WHERE group_id=?").run(groupId);
      this.db.query("DELETE FROM user_groups WHERE group_id=?").run(groupId);
      for (const m of members) this.bumpEntitlementVersion(m.principal);
      return Number(info.changes) > 0;
    })();
  }

  /** ── Admin console (design docs/designs/2026-11-09-gw-admin-console-design.md §4): general
   * groups share the groups/user_groups tables with the tenant loop; `kind` tells them apart.
   * Loop groups are written only through upsertGroup and their membership only through the
   * loop config, so the general API below refuses them. ── */

  private rowToGroupRecord(r: Record<string, unknown>): GroupRecord {
    let policy: GroupPolicy | null = null;
    if (typeof r.policy === "string" && r.policy) {
      try {
        policy = sanitizeStoredPolicy(JSON.parse(r.policy));
      } catch {
        policy = null; /* unreadable policy is treated as no opinion */
      }
    }
    return {
      groupId: r.group_id as string,
      name: r.name as string,
      kind: r.kind === "general" ? "general" : "loop",
      description: (r.description as string | null) ?? null,
      policy,
      memberCount: Number(r.member_count ?? 0),
      createdAt: (r.created_at as string | null) ?? null,
    };
  }

  private static readonly GROUP_SELECT = `SELECT g.group_id, g.name, g.kind, g.description, g.policy, g.created_at,
    (SELECT COUNT(*) FROM user_groups ug WHERE ug.group_id = g.group_id) AS member_count
    FROM groups g`;

  getGroupRecord(groupId: string): GroupRecord | undefined {
    const r = this.db.query(`${UserStore.GROUP_SELECT} WHERE g.group_id = ?`).get(groupId) as Record<string, unknown> | null;
    return r ? this.rowToGroupRecord(r) : undefined;
  }

  listGroupRecords(opts: { kind?: GroupKind } = {}): GroupRecord[] {
    const rows = opts.kind
      ? (this.db.query(`${UserStore.GROUP_SELECT} WHERE g.kind = ? ORDER BY g.group_id ASC`).all(opts.kind) as Record<string, unknown>[])
      : (this.db.query(`${UserStore.GROUP_SELECT} ORDER BY g.group_id ASC`).all() as Record<string, unknown>[]);
    return rows.map((r) => this.rowToGroupRecord(r));
  }

  /** Create a general group. Throws GroupConflictError when the id is already taken (any kind).
   * v4 unit model: there is NO inline-policy parameter — limits live in named policies
   * assigned through policy_assignments (the deprecated groups.policy column is never
   * written after migration v4). */
  createGroup(init: { groupId: string; name: string; description?: string }): GroupRecord {
    this.db.transaction(() => {
      if (this.db.query("SELECT 1 FROM groups WHERE group_id = ?").get(init.groupId)) {
        throw new GroupConflictError(`group ${init.groupId} already exists`);
      }
      this.db
        .query(
          `INSERT INTO groups (group_id, name, loop_config, kind, policy, description, created_at)
           VALUES (?, ?, '{"designatedUsers":[]}', 'general', NULL, ?, ?)`,
        )
        .run(init.groupId, init.name, init.description ?? null, new Date().toISOString());
    })();
    return this.getGroupRecord(init.groupId)!;
  }

  updateGroup(groupId: string, patch: { name?: string; description?: string | null }): GroupRecord | undefined {
    const sets: string[] = [];
    const values: (string | null)[] = [];
    if (patch.name !== undefined) {
      sets.push("name = ?");
      values.push(patch.name);
    }
    if (patch.description !== undefined) {
      sets.push("description = ?");
      values.push(patch.description);
    }
    if (sets.length > 0) this.db.query(`UPDATE groups SET ${sets.join(", ")} WHERE group_id = ?`).run(...values, groupId);
    return this.getGroupRecord(groupId);
  }

  /** Delete a general group and its memberships. Refuses loop groups (returns false).
   * CASCADE (round-2 amendment C): the group's policy_assignments, loop_enrollments and
   * loop_operators rows are deleted in the same transaction — group ids are reusable, so a
   * surviving row would make a LATER group with the same id inherit the old group's policy
   * limits and loop coverage (inheritance escalation). */
  deleteGeneralGroup(groupId: string): boolean {
    return this.db.transaction(() => {
      const row = this.db.query("SELECT kind FROM groups WHERE group_id = ?").get(groupId) as { kind: string } | null;
      if (!row || row.kind !== "general") return false;
      // Members lose their entitlement — bump each (design 2026-12-19 "Admin-only access").
      const members = this.db.query("SELECT principal FROM user_groups WHERE group_id = ?").all(groupId) as Array<{ principal: string }>;
      this.deleteGroupDependencyRows(groupId);
      this.db.query("DELETE FROM user_groups WHERE group_id = ?").run(groupId);
      this.db.query("DELETE FROM groups WHERE group_id = ?").run(groupId);
      for (const m of members) this.bumpEntitlementVersion(m.principal);
      return true;
    })();
  }

  /** Shared cascade body: every v4 row keyed on a group id. Called inside the caller's
   * transaction (deleteGeneralGroup / deleteGroup). */
  private deleteGroupDependencyRows(groupId: string): void {
    this.db.query("DELETE FROM policy_assignments WHERE target_kind = 'group' AND target_id = ?").run(groupId);
    this.db.query("DELETE FROM loop_enrollments WHERE group_id = ?").run(groupId);
    this.db.query("DELETE FROM loop_operators WHERE group_id = ?").run(groupId);
  }

  /** Membership edits are for general groups only; anything else is a GroupConflictError. */
  private assertGeneralGroup(groupId: string): void {
    const row = this.db.query("SELECT kind FROM groups WHERE group_id = ?").get(groupId) as { kind: string } | null;
    if (!row || row.kind !== "general") throw new GroupConflictError(`group ${groupId} is not a general group`);
  }

  /** Add live users to a general group. Malformed or unknown principals are reported, not inserted. */
  addMembers(groupId: string, principals: string[]): { added: number; unknown: string[] } {
    const unknown: string[] = [];
    let added = 0;
    this.db.transaction(() => {
      this.assertGeneralGroup(groupId);
      for (const principal of new Set(principals)) {
        if (!PRINCIPAL_RE.test(principal) || !this.findByPrincipal(principal)) {
          unknown.push(principal);
          continue;
        }
        const inserted = Number(this.db.query("INSERT OR IGNORE INTO user_groups (group_id, principal) VALUES (?, ?)").run(groupId, principal).changes);
        // Group membership is an entitlement (design 2026-12-19 "Admin-only access"): a
        // change bumps the member's version, so their recorded-state handles fail closed.
        if (inserted > 0) this.bumpEntitlementVersion(principal);
        added += inserted;
      }
    })();
    return { added, unknown };
  }

  removeMembers(groupId: string, principals: string[]): { removed: number } {
    let removed = 0;
    this.db.transaction(() => {
      this.assertGeneralGroup(groupId);
      for (const principal of new Set(principals)) {
        const deleted = Number(this.db.query("DELETE FROM user_groups WHERE group_id = ? AND principal = ?").run(groupId, principal).changes);
        if (deleted > 0) this.bumpEntitlementVersion(principal);
        removed += deleted;
      }
    })();
    return { removed };
  }

  listMembers(groupId: string): string[] {
    const rows = this.db.query("SELECT principal FROM user_groups WHERE group_id = ? ORDER BY principal ASC").all(groupId) as Array<{ principal: string }>;
    return rows.map((r) => r.principal);
  }

  /** Every group (any kind) a principal belongs to; the policy resolver reads this. */
  groupsOf(principal: string): GroupRecord[] {
    const rows = this.db
      .query(
        `SELECT g.group_id, g.name, g.kind, g.description, g.policy, g.created_at,
          (SELECT COUNT(*) FROM user_groups x WHERE x.group_id = g.group_id) AS member_count
         FROM user_groups ug JOIN groups g ON g.group_id = ug.group_id
         WHERE ug.principal = ? ORDER BY g.group_id ASC`,
      )
      .all(principal) as Record<string, unknown>[];
    return rows.map((r) => this.rowToGroupRecord(r));
  }

  /** Called by user delete (both dispositions): drops every membership row for the principal
   * AND the principal's loop_operator rows. CASCADE rationale (round-2 amendment C): a
   * later account reusing the principal must not inherit the deleted account's operator
   * grants on loop groups (inheritance escalation). */
  removePrincipalFromAllGroups(principal: string): void {
    this.db.query("DELETE FROM user_groups WHERE principal = ?").run(principal);
    this.db.query("DELETE FROM loop_operators WHERE principal = ?").run(principal);
  }

  /** ── Admin console round 2 (v4 unit model): named policies with GROUP-ONLY assignments,
   * (group, variant) loop enrollments, and loop operators. Tables created by migration v4
   * (design docs/designs/2026-11-09-gw-admin-console-round2-plan.md, "2026-11-09 unit-model
   * amendment"). There is deliberately no per-user assignment or enrollment method: the
   * amendment removed those targets entirely. ── */

  private rowToPolicy(r: Record<string, unknown>): PolicyRecord {
    let limits: GroupPolicy = {};
    try {
      limits = sanitizeGroupPolicyShape(JSON.parse(r.limits as string));
    } catch {
      /* unreadable limits → no opinions */
    }
    return {
      policyId: r.policy_id as string,
      name: r.name as string,
      description: (r.description as string | null) ?? null,
      limits,
      createdAt: (r.created_at as string | null) ?? null,
      updatedAt: (r.updated_at as string | null) ?? null,
      assignmentCount: Number(r.assignment_count ?? 0),
    };
  }

  private static readonly POLICY_SELECT = `SELECT p.policy_id, p.name, p.description, p.limits, p.created_at, p.updated_at,
    (SELECT COUNT(*) FROM policy_assignments pa WHERE pa.policy_id = p.policy_id) AS assignment_count
    FROM policies p`;

  getPolicy(policyId: string): PolicyRecord | undefined {
    const r = this.db.query(`${UserStore.POLICY_SELECT} WHERE p.policy_id = ?`).get(policyId) as Record<string, unknown> | null;
    return r ? this.rowToPolicy(r) : undefined;
  }

  listPolicies(): PolicyRecord[] {
    const rows = this.db.query(`${UserStore.POLICY_SELECT} ORDER BY p.name COLLATE NOCASE ASC`).all() as Record<string, unknown>[];
    return rows.map((r) => this.rowToPolicy(r));
  }

  /** Create a named policy. Throws GroupConflictError when the name is taken (policies.name is
   * UNIQUE — routes map it to 409 conflict). No inline-assignment parameter exists: the v4
   * amendment routes every assignment through assignPolicy under reauth. */
  createPolicy(init: { name: string; description?: string | null; limits: GroupPolicy }): PolicyRecord {
    if (this.db.query("SELECT 1 FROM policies WHERE name = ?").get(init.name)) {
      throw new GroupConflictError(`policy name "${init.name}" already exists`);
    }
    const policyId = `p-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db
      .query("INSERT INTO policies (policy_id, name, description, limits, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(policyId, init.name, init.description ?? null, JSON.stringify(init.limits), now, now);
    return this.getPolicy(policyId)!;
  }

  updatePolicy(policyId: string, patch: { name?: string; description?: string | null; limits?: GroupPolicy }): PolicyRecord | undefined {
    const sets: string[] = [];
    const values: (string | null)[] = [];
    if (patch.name !== undefined) {
      if (this.db.query("SELECT 1 FROM policies WHERE name = ? AND policy_id != ?").get(patch.name, policyId)) {
        throw new GroupConflictError(`policy name "${patch.name}" already exists`);
      }
      sets.push("name = ?");
      values.push(patch.name);
    }
    if (patch.description !== undefined) {
      sets.push("description = ?");
      values.push(patch.description);
    }
    if (patch.limits !== undefined) {
      sets.push("limits = ?", "updated_at = ?");
      values.push(JSON.stringify(patch.limits), new Date().toISOString());
    }
    if (sets.length > 0) this.db.query(`UPDATE policies SET ${sets.join(", ")} WHERE policy_id = ?`).run(...values, policyId);
    return this.getPolicy(policyId);
  }

  /** Delete a policy and its assignments (one transaction — a half-deleted policy must never
   * linger as a dangling assignment). */
  deletePolicy(policyId: string): boolean {
    return this.db.transaction(() => {
      this.db.query("DELETE FROM policy_assignments WHERE policy_id = ?").run(policyId);
      return Number(this.db.query("DELETE FROM policies WHERE policy_id = ?").run(policyId).changes) > 0;
    })();
  }

  listAssignments(policyId: string): PolicyAssignmentRecord[] {
    const rows = this.db
      .query("SELECT policy_id, target_kind, target_id FROM policy_assignments WHERE policy_id = ? ORDER BY target_id ASC")
      .all(policyId) as Array<{ policy_id: string; target_kind: string; target_id: string }>;
    return rows.map((r) => ({ policyId: r.policy_id, targetKind: "group" as const, targetId: r.target_id }));
  }

  /** Assign a policy to a GROUP (the only target kind — v4 amendment). Both ends must exist;
   * the group must be a general group. Throws HttpError(404) for either missing end and
   * GroupConflictError for a loop-group target or a duplicate assignment. */
  assignPolicy(policyId: string, groupId: string): void {
    this.db.transaction(() => {
      if (!this.db.query("SELECT 1 FROM policies WHERE policy_id = ?").get(policyId)) {
        throw new HttpError(404, "policy_not_found");
      }
      const group = this.db.query("SELECT kind FROM groups WHERE group_id = ?").get(groupId) as { kind: string } | null;
      if (!group) throw new HttpError(404, "unknown_group");
      if (group.kind !== "general") throw new GroupConflictError(`group ${groupId} is not a general group`);
      if (this.db.query("SELECT 1 FROM policy_assignments WHERE policy_id = ? AND target_kind = 'group' AND target_id = ?").get(policyId, groupId)) {
        throw new GroupConflictError(`policy ${policyId} is already assigned to group ${groupId}`);
      }
      this.db.query("INSERT INTO policy_assignments (policy_id, target_kind, target_id) VALUES (?, 'group', ?)").run(policyId, groupId);
    })();
  }

  unassignPolicy(policyId: string, groupId: string): boolean {
    return (
      Number(
        this.db.query("DELETE FROM policy_assignments WHERE policy_id = ? AND target_kind = 'group' AND target_id = ?").run(policyId, groupId)
          .changes,
      ) > 0
    );
  }

  /** The named policies assigned to the principal's groups (the effectivePolicyFor input):
   * one row per (policy, via-group). The deprecated groups.policy blob column is never read
   * here — migration v4 migrated every blob into this table (see policy.ts). */
  policyAssignmentsFor(principal: string): Array<{ policyId: string; policyName: string; via: string; policy: GroupPolicy }> {
    const rows = this.db
      .query(
        `SELECT p.policy_id, p.name, pa.target_id, p.limits
         FROM user_groups ug
         JOIN policy_assignments pa ON pa.target_kind = 'group' AND pa.target_id = ug.group_id
         JOIN policies p ON p.policy_id = pa.policy_id
         WHERE ug.principal = ?
         ORDER BY p.policy_id ASC, pa.target_id ASC`,
      )
      .all(principal) as Array<{ policy_id: string; name: string; target_id: string; limits: string }>;
    return rows.map((r) => ({
      policyId: r.policy_id,
      policyName: r.name,
      via: r.target_id,
      policy: sanitizeGroupPolicyShape(JSON.parse(r.limits)),
    }));
  }

  /** Round-3 shared teams (D-S6): the named policies assigned to ONE group directly — the
   * policy source for a group-owned team's effective policy (the synthetic `group:<id>`
   * owner resolves here; no user_groups membership join). */
  policyAssignmentsForGroup(groupId: string): Array<{ policyId: string; policyName: string; via: string; policy: GroupPolicy }> {
    const rows = this.db
      .query(
        `SELECT p.policy_id, p.name, pa.target_id, p.limits
         FROM policy_assignments pa
         JOIN policies p ON p.policy_id = pa.policy_id
         WHERE pa.target_kind = 'group' AND pa.target_id = ?
         ORDER BY p.policy_id ASC, pa.target_id ASC`,
      )
      .all(groupId) as Array<{ policy_id: string; name: string; target_id: string; limits: string }>;
    return rows.map((r) => ({
      policyId: r.policy_id,
      policyName: r.name,
      via: r.target_id,
      policy: sanitizeGroupPolicyShape(JSON.parse(r.limits)),
    }));
  }

  private rowToEnrollment(r: Record<string, unknown>): LoopEnrollmentRecord {
    // Read-side canonicalization reuses the write-time validators (single implementation);
    // a hand-edited row degrades to the pre-v4 defaults instead of poisoning the resolver.
    let scopes: Partial<LoopScopes> = {};
    let windows: LoopWindows = { ...DEFAULT_LOOP_WINDOWS };
    try {
      scopes = validateLoopScopes(r.scopes ? JSON.parse(r.scopes as string) : {});
    } catch {
      /* unreadable scopes → defaults below */
    }
    try {
      windows = validateLoopWindows(r.windows ? JSON.parse(r.windows as string) : DEFAULT_LOOP_WINDOWS);
    } catch {
      /* unreadable windows → defaults below */
    }
    return {
      groupId: r.group_id as string,
      variant: r.variant as string,
      status: r.status === "suspended" ? "suspended" : "active",
      scopes: { ...DEFAULT_LOOP_SCOPES, ...scopes },
      windows,
      gitRemote: (r.git_remote as string | null) ?? null,
      enrolledAt: (r.enrolled_at as string | null) ?? null,
    };
  }

  /** Upsert one (group, variant) enrollment. Validation mirrors the HTTP contract at store
   * level so nothing bypasses it: variant shape ('*' or co-*), status, complete four-key
   * scopes and a full windows object — all via the shared tenant-loop validators (single
   * implementation, no duplicate rules). The group must exist and be a general group. */
  setEnrollment(
    groupId: string,
    variant: string,
    opts: { status: "active" | "suspended"; scopes: LoopScopes; windows: LoopWindows; gitRemote?: string | null },
  ): LoopEnrollmentRecord {
    const validatedVariant = validateEnrollmentVariant(variant);
    if (opts.status !== "active" && opts.status !== "suspended") throw new HttpError(400, "status must be 'active' or 'suspended'");
    const scopes = validateLoopScopes(opts.scopes);
    for (const key of ["upgrade", "upstreamFile", "backportReview", "nightlyFleet"] as const) {
      if (typeof scopes[key] !== "boolean") throw new HttpError(400, `scopes.${key} must be a boolean (all four keys are required)`);
    }
    const windows = validateLoopWindows(opts.windows);
    const gitRemote = typeof opts.gitRemote === "string" && opts.gitRemote.trim() ? opts.gitRemote.trim() : null;
    this.db.transaction(() => {
      const group = this.db.query("SELECT kind FROM groups WHERE group_id = ?").get(groupId) as { kind: string } | null;
      if (!group) throw new HttpError(404, "unknown_group");
      if (group.kind !== "general") throw new GroupConflictError(`group ${groupId} is not a general group`);
      this.db
        .query(
          `INSERT INTO loop_enrollments (group_id, variant, status, scopes, windows, git_remote, enrolled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(group_id, variant) DO UPDATE SET status = excluded.status, scopes = excluded.scopes,
             windows = excluded.windows, git_remote = excluded.git_remote`,
        )
        .run(groupId, validatedVariant, opts.status, JSON.stringify(scopes), JSON.stringify(windows), gitRemote, new Date().toISOString());
    })();
    return this.getEnrollment(groupId, validatedVariant)!;
  }

  getEnrollment(groupId: string, variant: string): LoopEnrollmentRecord | undefined {
    const r = this.db.query("SELECT * FROM loop_enrollments WHERE group_id = ? AND variant = ?").get(groupId, variant) as
      | Record<string, unknown>
      | null;
    return r ? this.rowToEnrollment(r) : undefined;
  }

  deleteEnrollment(groupId: string, variant: string): boolean {
    return Number(this.db.query("DELETE FROM loop_enrollments WHERE group_id = ? AND variant = ?").run(groupId, variant).changes) > 0;
  }

  listEnrollments(groupId?: string): LoopEnrollmentRecord[] {
    const rows = groupId
      ? (this.db.query("SELECT * FROM loop_enrollments WHERE group_id = ? ORDER BY group_id ASC, variant ASC").all(groupId) as Record<string, unknown>[])
      : (this.db.query("SELECT * FROM loop_enrollments ORDER BY group_id ASC, variant ASC").all() as Record<string, unknown>[]);
    return rows.map((r) => this.rowToEnrollment(r));
  }

  /** Full replace of a group's operator set (one transaction). Principals are canonicalized
   * with the shared designatedUsers validator (trim/dedupe/bound). */
  setLoopOperators(groupId: string, principals: string[]): void {
    const cleaned = validateDesignatedUsers(principals);
    this.db.transaction(() => {
      this.db.query("DELETE FROM loop_operators WHERE group_id = ?").run(groupId);
      for (const principal of cleaned) {
        this.db.query("INSERT OR IGNORE INTO loop_operators (group_id, principal) VALUES (?, ?)").run(groupId, principal);
      }
    })();
  }

  listLoopOperators(groupId?: string): LoopOperatorRecord[] {
    const rows = groupId
      ? (this.db.query("SELECT group_id, principal FROM loop_operators WHERE group_id = ? ORDER BY group_id ASC, principal ASC").all(groupId) as Array<{
          group_id: string;
          principal: string;
        }>)
      : (this.db.query("SELECT group_id, principal FROM loop_operators ORDER BY group_id ASC, principal ASC").all() as Array<{
          group_id: string;
          principal: string;
        }>);
    return rows.map((r) => ({ groupId: r.group_id, principal: r.principal }));
  }

  /** Raw membership rows (group_id, principal) — the tenant-loop resolver's group-membership
   * input, read once per export/preview instead of per tenant. */
  groupMembershipList(): Array<{ groupId: string; principal: string }> {
    const rows = this.db.query("SELECT group_id, principal FROM user_groups ORDER BY group_id ASC, principal ASC").all() as Array<{
      group_id: string;
      principal: string;
    }>;
    return rows.map((r) => ({ groupId: r.group_id, principal: r.principal }));
  }

  /** ── Admin console: user queries and bulk state changes ── */

  /** True when the login ID or principal is held by ANY account, including soft-deleted ones
   * (their rows keep the unique login_id/principal values). */
  loginIdTaken(loginId: string): boolean {
    return Boolean(this.db.query("SELECT 1 FROM users WHERE login_id = ? OR principal = ?").get(loginId, loginId));
  }

  /** Admin-provisioned account (CSV import): verified, no password yet — the caller issues the
   * temp credential with createTempPassword. The raw email is never stored (PII-safe). */
  createImportedAccount(init: { loginId: string; name: string; role: "user" | "admin" }): UserRecord {
    const id = `u-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO users (id, email, name, principal, password_hash, google_sub, role, created_at, deleted_at, login_id, email_hash, verified_at)
         VALUES (?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, ?, NULL, ?)`,
      )
      .run(id, init.name, init.loginId, init.role, now, init.loginId, now);
    return this.findById(id)!;
  }

  queryUsers(q: UserQuery): { users: UserRecord[]; total: number } {
    const where: string[] = [];
    const params: (string | number)[] = [];
    const term = q.q?.trim().toLowerCase();
    if (term) {
      const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(LOWER(principal) LIKE ? ESCAPE '\\' OR LOWER(name) LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    if (q.group) {
      where.push("principal IN (SELECT principal FROM user_groups WHERE group_id = ?)");
      params.push(q.group);
    }
    if (q.role) {
      where.push("role = ?");
      params.push(q.role);
    }
    // Precedence: deleted > suspended > pending > active (design §7).
    switch (q.status) {
      case "deleted":
        where.push("deleted_at IS NOT NULL");
        break;
      case "suspended":
        where.push("deleted_at IS NULL AND disabled_at IS NOT NULL");
        break;
      case "pending":
        where.push("deleted_at IS NULL AND disabled_at IS NULL AND verified_at IS NULL");
        break;
      case "active":
        where.push("deleted_at IS NULL AND disabled_at IS NULL AND verified_at IS NOT NULL");
        break;
    }
    const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const size = Math.min(Math.max(1, Math.floor(q.size ?? 50)), 200);
    const page = Math.max(1, Math.floor(q.page ?? 1));
    const total = Number((this.db.query(`SELECT COUNT(*) AS n FROM users ${clause}`).get(...params) as { n: number }).n);
    const rows = this.db
      .query(`SELECT * FROM users ${clause} ORDER BY created_at ASC, id ASC LIMIT ? OFFSET ?`)
      .all(...params, size, (page - 1) * size) as Record<string, unknown>[];
    return { users: rows.map((r) => this.rowToUser(r)), total };
  }

  /** Suspend (disabled=true) or activate live users. Suspending revokes their sessions in the
   * same transaction. Returns the number of live users processed. */
  setDisabled(userIds: string[], disabled: boolean): number {
    let n = 0;
    this.db.transaction(() => {
      const now = new Date().toISOString();
      for (const id of new Set(userIds)) {
        if (!this.findById(id)) continue;
        if (disabled) {
          this.db.query("UPDATE users SET disabled_at = COALESCE(disabled_at, ?) WHERE id = ?").run(now, id);
          this.db.query("DELETE FROM sessions WHERE user_id = ?").run(id);
        } else {
          this.db.query("UPDATE users SET disabled_at = NULL WHERE id = ?").run(id);
        }
        n += 1;
      }
    })();
    return n;
  }

  setRole(userIds: string[], role: "user" | "admin"): number {
    let n = 0;
    this.db.transaction(() => {
      for (const id of new Set(userIds)) {
        // A role grant or revocation is an entitlement change: bump BEFORE/AFTER the write
        // so every session of the target principal fails the admin check from now on
        // (design 2026-12-19 "Admin-only access") — the fresh state is reached by a new
        // sign-in.
        const target = this.findById(id);
        n += Number(this.db.query("UPDATE users SET role = ? WHERE id = ? AND deleted_at IS NULL").run(role, id).changes);
        if (target) this.bumpEntitlementVersion(target.principal);
      }
    })();
    return n;
  }

  countActiveAdmins(): number {
    const r = this.db
      .query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND deleted_at IS NULL AND disabled_at IS NULL")
      .get() as { n: number };
    return Number(r.n);
  }
}

/** Principal shape (login-ID rule) checked before any membership insert. */
const PRINCIPAL_RE = /^[a-z0-9-]{3,32}$/;

/** Extract the session token from the cookie header. */
export function sessionTokenFromCookie(req: Request): string | undefined {
  const cookie = req.headers.get("cookie");
  if (!cookie) return undefined;
  const match = cookie.match(/(?:^|;\s*)gw_session=([^;]+)/);
  return match?.[1];
}

/** Session cookie: Max-Age mirrors the ABSOLUTE TTL (session-hardening design D3) — an
 * idle-expired session leaves a dead browser cookie that the server simply rejects. */
export function sessionCookieHeader(token: string, secure = false, ttlSeconds = 24 * 3600): string {
  const flags = `HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.round(ttlSeconds)}${secure ? "; Secure" : ""}`;
  return `gw_session=${token}; ${flags}`;
}

export function clearCookieHeader(): string {
  return "gw_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0";
}
