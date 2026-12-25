// Training account planning and lifecycle helpers (vertical slice).
// Uses precomputed PBKDF2 hashes so account writes stay synchronous inside the
// scenario transaction; mirrors db/lib/accounts.ts createUser/approveUser/
// resetPassword semantics and audit actions.
import type { Database } from "bun:sqlite";
import type { HashResult } from "../../../../scripts/lib/auth.ts";
import { appendAudit, grantProjectMembership } from "../../../../db/lib/access-control.ts";
import { hasHumanRole, issueHumanRoleGrant } from "../../../../db/lib/human-roles.ts";
import { ulid } from "../../../../db/lib/ulid.ts";
import { legacyFixtureSet, plannedAccounts } from "./catalog.ts";
import type { TrainingScenarioCatalogEntry } from "./catalog.ts";
import type { PlannedAccount, TrainingAccountKind, TrainingUserRole } from "./types.ts";

export interface AccountOwnershipRow {
  run_id: string;
  scenario_id: string;
  persona_key: string;
  account_kind: string;
  learner_no: number | null;
}

export function findTrainingOwnership(db: Database, userId: string): AccountOwnershipRow[] {
  return db
    .query(
      `SELECT run_id, scenario_id, persona_key, account_kind, learner_no
         FROM training_scenario_account
        WHERE user_id = ?
        ORDER BY created_at DESC, run_id DESC`,
    )
    .all(userId) as AccountOwnershipRow[];
}

export interface PlannedAccountCheck extends PlannedAccount {
  exists: boolean;
  existing_training_owned: boolean;
  action: "create" | "reset_password" | "fixture_reuse" | "collision";
}

/** Decide collision/action for every planned account without mutating anything. */
export function assessPlannedAccounts(
  db: Database,
  def: TrainingScenarioCatalogEntry,
  learners = 1,
): PlannedAccountCheck[] {
  const legacy = legacyFixtureSet();
  const planned = plannedAccounts(def, learners);
  const out: PlannedAccountCheck[] = [];
  for (const account of planned) {
    const user = db.query("SELECT user_id, status FROM app_user WHERE user_id = ?").get(account.user_id) as {
      user_id: string;
      status: string;
    } | null;
    const ownership = user ? findTrainingOwnership(db, account.user_id) : [];
    const allowedExisting =
      user != null &&
      ownership.some((o) => {
        if (account.legacy_fixture) return o.account_kind === "system_fixture";
        return (
          o.scenario_id === def.id &&
          o.persona_key === account.persona_key &&
          o.account_kind === account.account_kind &&
          (o.learner_no ?? null) === (account.learner_no ?? null)
        );
      });
    let action: PlannedAccountCheck["action"];
    if (!user) action = "create";
    else if (!allowedExisting) action = "collision";
    else if (account.account_kind === "system_fixture") action = "fixture_reuse";
    else action = "reset_password";
    void legacy;
    out.push({ ...account, exists: user != null, existing_training_owned: allowedExisting, action });
  }
  return out;
}

export interface PrecomputedCredential {
  password: string;
  hashed: HashResult;
}

/** Insert the training_scenario_account ownership row for a run (idempotent per run/user). */
export function recordRunAccount(
  db: Database,
  opts: {
    runId: string;
    userId: string;
    personaKey: string;
    accountKind: TrainingAccountKind;
    role: TrainingUserRole;
    track: "brownfield" | "greenfield";
    scenarioId: string;
    learnerNo: number | null;
    moduleId: string;
    now: string;
  },
): void {
  db.run(
    `INSERT INTO training_scenario_account
       (run_id, user_id, persona_key, account_kind, role, track, scenario_id, learner_no, module_id, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      opts.runId,
      opts.userId,
      opts.personaKey,
      opts.accountKind,
      opts.role,
      opts.track,
      opts.scenarioId,
      opts.learnerNo,
      opts.moduleId,
      opts.now,
      opts.now,
    ],
  );
}

/**
 * Create or reset a learner/admin account synchronously from a precomputed hash.
 * Mirrors createUser+approveUser (first apply) or enable+resetPassword (re-apply).
 */
export function upsertActiveTrainingAccount(
  db: Database,
  opts: {
    account: PlannedAccount;
    hashed: HashResult;
    preferredLocale: string;
    actor: string;
    now: string;
  },
): { created: boolean; reset: boolean } {
  const { account, hashed, preferredLocale, actor, now } = opts;
  const existing = db.query("SELECT status, role FROM app_user WHERE user_id = ?").get(account.user_id) as {
    status: string;
    role: string;
  } | null;
  if (!existing) {
    db.run(
      `INSERT INTO app_user (id, user_id, display_name, role, status, password_salt, password_hash,
                             password_iterations, must_change_password, wall_group, created_at, preferred_locale)
       VALUES (?,?,?,?, 'pending', ?,?,?,1, NULL, ?, ?)`,
      [
        ulid(),
        account.user_id,
        account.display_name,
        account.role,
        hashed.salt,
        hashed.hash,
        hashed.iterations,
        now,
        preferredLocale,
      ],
    );
    appendAudit(db, { actor, action: "account_create", target: account.user_id, now });
    db.run(
      `UPDATE app_user SET status = 'active', approved_by = ?, approved_at = ?, preferred_locale = ?,
                            display_name = ?, role = ?
        WHERE user_id = ?`,
      [actor, now, preferredLocale, account.display_name, account.role, account.user_id],
    );
    appendAudit(db, { actor, action: "account_approve", target: account.user_id, now });
    return { created: true, reset: false };
  }
  if (existing.status === "disabled") {
    appendAudit(db, { actor, action: "account_enable", target: account.user_id, now });
  }
  db.run(
    `UPDATE app_user
        SET password_salt = ?, password_hash = ?, password_iterations = ?, must_change_password = 1,
            status = 'active', failed_attempts = 0, locked_until = NULL, role = ?, display_name = ?,
            preferred_locale = ?, approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, ?)
      WHERE user_id = ?`,
    [
      hashed.salt,
      hashed.hash,
      hashed.iterations,
      account.role,
      account.display_name,
      preferredLocale,
      actor,
      now,
      account.user_id,
    ],
  );
  db.run("UPDATE session SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, account.user_id]);
  appendAudit(db, { actor, action: "password_reset", target: account.user_id, now });
  return { created: false, reset: true };
}

/** Ensure a disabled, no-login system fixture account exists (legacy seed fixture pattern). */
export function ensureFixtureAccount(
  db: Database,
  opts: { account: PlannedAccount; actor: string; now: string },
): { created: boolean } {
  const account = opts.account;
  const existing = db.query("SELECT status FROM app_user WHERE user_id = ?").get(account.user_id) as {
    status: string;
  } | null;
  if (!existing) {
    db.run(
      `INSERT INTO app_user (id, user_id, display_name, role, status, password_salt, password_hash,
                             password_iterations, must_change_password, wall_group, created_at)
       VALUES (?,?,?,?, 'disabled', 'disabled', 'disabled', 1, 1, NULL, ?)`,
      [ulid(), account.user_id, account.display_name, account.role, opts.now],
    );
    appendAudit(db, { actor: opts.actor, action: "account_create", target: account.user_id, now: opts.now });
    return { created: true };
  }
  // Training-owned fixture: keep it disabled/no-login without resurrecting it.
  if (existing.status !== "disabled") {
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = ?", [account.user_id]);
  }
  return { created: false };
}

/**
 * Grant project membership + human-role grant for planned accounts that carry
 * them. Memberships use the existing grantProjectMembership helper (ON CONFLICT
 * reactivation preserved); human-role grants use issueHumanRoleGrant and the
 * engine appends the grant.issue audit (the helper emits none).
 */
export function ensurePlannedAccess(
  db: Database,
  opts: {
    def: TrainingScenarioCatalogEntry;
    runId: string;
    runSeq: number;
    planned: PlannedAccountCheck[];
    actor: string;
    now: string;
    /** Practice runs: learner_no → that learner's independent deal-copy project id. */
    projectIdByLearner?: ReadonlyMap<number, string>;
    /** Run-scoped project ids of every deal copy (showcase: the one shared copy). */
    copyProjectIds: readonly string[];
    /** Run-scoped project id of the shared (showcase) deal copy. */
    sharedProjectId: string;
    /** Trusted normalized client IP (resolveClientIdentity) when the caller has a Request. */
    ip?: string | null;
  },
): { membershipsGranted: number; grantsIssued: number } {
  let membershipsGranted = 0;
  let grantsIssued = 0;
  for (const account of opts.planned) {
    if (!account.project_role && !account.human_role) continue;
    if (account.account_kind === "admin") continue;
    if (account.project_role) {
      // Learner personas are scoped to their own deal copy. Disabled seed
      // fixture accounts have no login and may be shared across every copy of
      // a practice run (showcase has one shared copy).
      const targetProjectIds =
        account.account_kind === "system_fixture"
          ? opts.projectIdByLearner && opts.projectIdByLearner.size > 0
            ? [...new Set(opts.projectIdByLearner.values())]
            : [...new Set(opts.copyProjectIds)]
          : (() => {
              const projectId =
                account.learner_no !== null ? opts.projectIdByLearner?.get(account.learner_no) : opts.sharedProjectId;
              if (!projectId) {
                throw new Error(
                  `training access: no deal copy project for learner ${account.learner_no ?? "shared"} (${account.user_id})`,
                );
              }
              return [projectId];
            })();
      for (const projectId of targetProjectIds) {
        const active = db
          .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
          .get(projectId, account.user_id);
        if (!active) {
          grantProjectMembership(db, {
            projectId,
            userId: account.user_id,
            projectRole: account.project_role,
            grantedBy: opts.actor,
            needToKnowBasis: `training scenario ${opts.def.id}/${opts.runSeq}`,
            now: opts.now,
            ip: opts.ip ?? null,
          });
          membershipsGranted += 1;
        }
      }
    }
    if (account.human_role && !hasHumanRole(db, account.user_id, [account.human_role])) {
      const grantId = issueHumanRoleGrant(db, {
        userId: account.user_id,
        roleKey: account.human_role,
        grantedBy: opts.actor,
        now: opts.now,
      });
      appendAudit(db, {
        actor: opts.actor,
        action: "grant.issue",
        target: `${account.user_id}:${account.human_role}:${grantId}`,
        now: opts.now,
      });
      grantsIssued += 1;
    }
  }
  return { membershipsGranted, grantsIssued };
}
