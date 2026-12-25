// Training demo scenario engine (vertical slice): plan-guarded apply, ledger-
// driven removal, reset and verification. Uses the existing proven seed
// functions on a dedicated training database; ownership is captured by
// temporary AFTER INSERT/UPDATE triggers into training_scenario_owned_row.
import type { Database } from "bun:sqlite";
import { getDb } from "../../../../db/client.ts";
import { appendAudit, revokeProjectMembership } from "../../../../db/lib/access-control.ts";
import { hasHumanRole, revokeHumanRoleGrant } from "../../../../db/lib/human-roles.ts";
import { ulid } from "../../../../db/lib/ulid.ts";
import { hashPassword } from "../../../../scripts/lib/auth.ts";
import { withSeedAuditContext } from "../../../../db/lib/seed-audit.ts";
import { runBackup } from "../../../../scripts/co-newbiz/backup.ts";
import {
  seedGreenfieldS1ToS12Demo,
  seedGreenfieldS1ToS12GateContract,
  seedS1ToS12Demo,
  seedS1ToS12GateContract,
} from "../../../../scripts/co-newbiz/seed-s1-s12-demo.ts";
import {
  seedCommitteeTurnDemo,
  seedGreenfieldCommitteeDemo,
  seedProjectIcCommitteeDemo,
} from "../../../../scripts/co-newbiz/seed-committee-turn-demo.ts";
import {
  seedTrainingExceptions,
  verifyTrainingExceptions,
} from "../../../../scripts/co-newbiz/seed-training-exceptions.ts";
import { evaluateProcess } from "../process-flow.ts";
import { generateTemporaryPassword } from "../temp-password.ts";
import {
  assessPlannedAccounts,
  ensureFixtureAccount,
  ensurePlannedAccess,
  recordRunAccount,
  upsertActiveTrainingAccount,
} from "./accounts.ts";
import type { PlannedAccountCheck, PrecomputedCredential } from "./accounts.ts";
import { computeTrainingPlan, scenarioDefinitionOrThrow } from "./plan.ts";
import { runIdPrefix, scenarioDealCopies } from "./catalog.ts";
import { seedTrainingLocalizedContent, verifyTrainingLocalizedContent } from "./localized-content.ts";
import type { TrainingDealCopy, TrainingScenarioCatalogEntry } from "./catalog.ts";
import { TrainingError } from "./errors.ts";
import {
  ACCESS_TABLES,
  dropAllOwnershipTriggers,
  dropOwnershipTriggers,
  findProtectedTables,
  getTableMeta,
  ident,
  installOwnershipTriggers,
  loadTableMeta,
  loadTables,
  topoDeleteOrder,
} from "./ledger.ts";
import { assertTrainingProfile } from "./profile.ts";
import { getActiveRun, getLatestRemovedRun, getLatestRun, getRunById, nextRunSeq } from "./runs.ts";
import type {
  TrainingApplyResult,
  TrainingCredential,
  TrainingPlan,
  TrainingRemoveSummary,
  TrainingResetResult,
  TrainingRunRow,
  TrainingVerificationSummary,
} from "./types.ts";

function resolvedDbPath(explicit?: string): string {
  return explicit ?? process.env.CO_NEWBIZ_DB_PATH ?? "db/data/co-newbiz.sqlite";
}

function assertPlanAllowed(plan: TrainingPlan): void {
  for (const b of plan.blockers) {
    if (b.code === "training_profile_required") throw new TrainingError(b.code, 403, b.message, b.details);
    if (b.code === "locale_not_registered") throw new TrainingError(b.code, 400, b.message, b.details);
    if (b.code === "scenario_already_active") throw new TrainingError(b.code, 409, b.message, b.details);
    if (b.code === "account_collision") throw new TrainingError(b.code, 409, b.message, b.details);
    throw new TrainingError(b.code, 409, b.message, b.details);
  }
}

async function precomputeCredentials(checks: PlannedAccountCheck[]): Promise<Map<string, PrecomputedCredential>> {
  const nonFixtures = checks.filter((c) => c.account_kind !== "system_fixture");
  const entries = await Promise.all(
    nonFixtures.map(async (account) => {
      const password = generateTemporaryPassword();
      const hashed = await hashPassword(password);
      return [account.user_id, { password, hashed }] as const;
    }),
  );
  return new Map(entries);
}

function ledgerCounts(db: Database, runId: string): { byTable: Record<string, number>; total: number } {
  const rows = db
    .query(
      `SELECT table_name, COUNT(*) AS n
         FROM training_scenario_owned_row
        WHERE run_id = ?
        GROUP BY table_name
        ORDER BY table_name`,
    )
    .all(runId) as Array<{ table_name: string; n: number }>;
  const byTable: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    byTable[r.table_name] = r.n;
    total += r.n;
  }
  return { byTable, total };
}

function gateLedger(actual: Record<string, string>, expected: Record<string, string>): [string, string] {
  const fmt = (o: Record<string, string>) =>
    Object.entries(o)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(",");
  return [fmt(actual), fmt(expected)];
}

function verifyScenario(
  db: Database,
  def: TrainingScenarioCatalogEntry,
  checks: PlannedAccountCheck[],
  runId: string,
  runSeq: number,
  locale: string,
  copies: TrainingDealCopy[],
): TrainingVerificationSummary {
  const issues: string[] = [];
  const isPractice = def.mode === "practice";
  const copyProjectIds = copies.map((c) => c.seed.projectId);
  let firstOppEv: ReturnType<typeof evaluateProcess> | null = null;
  let firstProjEv: ReturnType<typeof evaluateProcess> | null = null;

  for (const copy of copies) {
    const oppEv = evaluateProcess({ type: "opportunity", id: copy.seed.opportunityId });
    const projEv = evaluateProcess({ type: "project", id: copy.seed.projectId });
    if (!firstOppEv) firstOppEv = oppEv;
    if (!firstProjEv) firstProjEv = projEv;
    if (!isPractice) {
      // Opportunity carrier: S1–S4 (+S6–S7 brownfield) complete, track-opposite skipped.
      // The remaining stages belong to the project carrier.
      for (const stage of oppEv.stages.filter((s) => s.sequence <= 7)) {
        if (stage.status !== "complete" && stage.status !== "skipped") {
          issues.push(`opportunity stage ${stage.id} is ${stage.status} (expected complete/skipped)`);
        }
      }
      // Project carrier: full walk complete with no blockers/current stage.
      for (const stage of projEv.stages) {
        if (stage.status !== "complete" && stage.status !== "skipped") {
          issues.push(`project stage ${stage.id} is ${stage.status} (expected complete/skipped)`);
        }
      }
      if (projEv.currentStage !== null) issues.push(`project currentStage is ${projEv.currentStage} (expected null)`);
      if (projEv.blockers.length > 0) issues.push(`project blockers present: ${projEv.blockers.length}`);
    }

    const [actualOpp, expectedOpp] = gateLedger(
      oppEv.gateStatus as Record<string, string>,
      def.expectedGates.opportunity,
    );
    if (actualOpp !== expectedOpp) {
      issues.push(`opportunity gates (${copy.seed.opportunityId}) ${actualOpp} != expected ${expectedOpp}`);
    }
    const [actualProj, expectedProj] = gateLedger(
      projEv.gateStatus as Record<string, string>,
      def.expectedGates.project,
    );
    if (actualProj !== expectedProj) {
      issues.push(`project gates (${copy.seed.projectId}) ${actualProj} != expected ${expectedProj}`);
    }

    const carriers: Array<[string, string]> = [
      ["md_industry", copy.seed.industryId],
      ["md_company", copy.seed.companyId],
      ["market_sizing_analysis", copy.seed.analysisId],
      ["market_sizing_version", copy.seed.versionId],
      ["opportunity", copy.seed.opportunityId],
      ["md_project", copy.seed.projectId],
    ];
    if (copy.seed.killedOpportunityId) carriers.push(["opportunity", copy.seed.killedOpportunityId]);
    for (const [table, id] of carriers) {
      const row = db.query(`SELECT 1 FROM ${ident(table)} WHERE id = ?`).get(id);
      if (!row) issues.push(`missing carrier ${table}:${id}`);
    }
    if (copy.seed.killedOpportunityId) {
      const kill = db
        .query(
          `SELECT 1 FROM gate_decision
            WHERE entity_type = 'opportunity' AND entity_id = ? AND decision = 'kill' LIMIT 1`,
        )
        .get(copy.seed.killedOpportunityId);
      if (!kill) issues.push("missing seed KILL decision on secondary opportunity");
    }
  }

  const oppEv = firstOppEv;
  const projEv = firstProjEv;
  if (!oppEv || !projEv) {
    throw new TrainingError("verification_failed", 422, "Scenario verification failed.", {
      issues: ["no deal copy was verified"],
    });
  }

  const counts = ledgerCounts(db, runId);
  if (counts.total === 0) issues.push("ownership ledger is empty");
  const expectedGateCount =
    Object.keys(def.expectedGates.opportunity).length + Object.keys(def.expectedGates.project).length;
  const requiredTables = isPractice
    ? [
        "opportunity",
        "md_project",
        "project_member",
        "app_user_human_role",
        "localized_content",
        ...(expectedGateCount > 0 ? ["gate_decision"] : []),
      ]
    : [
        "gate_decision",
        "gate_decision_snapshot",
        "approval_chain",
        "project_member",
        "app_user_human_role",
        "route_decision",
        "business_case_model",
        "process_run",
        "localized_content",
        "kill_criteria_override",
        "gate_decision_stale",
        "condition_precedent",
        "waiver",
        "s1_evidence_review",
        "proxy_chain",
        "rag_assessment",
      ];
  for (const table of requiredTables) {
    if ((counts.byTable[table] ?? 0) === 0) issues.push(`ownership ledger lacks ${table} rows`);
  }

  const localized = verifyTrainingLocalizedContent(db, {
    track: def.track,
    checkpoint: def.checkpoint,
    copies,
  });
  issues.push(...localized.issues);
  if (localized.verifiedFields === 0) issues.push("no authored localized_content fields were verified");
  if (def.mode === "showcase" && localized.verifiedFields < 12) {
    issues.push(`authored localized_content fields ${localized.verifiedFields} (expected at least 12)`);
  }
  if (def.mode === "showcase") {
    const exceptions = verifyTrainingExceptions(db, {
      track: def.track,
      prefix: `${runIdPrefix(def.track, runSeq)}-ex`,
    });
    issues.push(...exceptions.issues);
  }

  let accountsActive = 0;
  for (const account of checks) {
    const user = db
      .query("SELECT role, status, preferred_locale, must_change_password FROM app_user WHERE user_id = ?")
      .get(account.user_id) as {
      role: string;
      status: string;
      preferred_locale: string | null;
      must_change_password: number;
    } | null;
    if (!user) {
      issues.push(`planned account ${account.user_id} missing`);
      continue;
    }
    if (user.role !== account.role) issues.push(`account ${account.user_id} role ${user.role} != ${account.role}`);
    if (account.account_kind === "system_fixture") {
      if (user.status !== "disabled") {
        issues.push(`fixture account ${account.user_id} is ${user.status} (expected disabled)`);
      }
    } else {
      if (user.status !== "active") issues.push(`account ${account.user_id} is ${user.status} (expected active)`);
      if (user.preferred_locale !== locale) issues.push(`account ${account.user_id} preferred_locale mismatch`);
      if (user.must_change_password !== 1) issues.push(`account ${account.user_id} must_change_password != 1`);
      accountsActive += 1;
    }
    if (account.project_role) {
      if (account.account_kind === "system_fixture") {
        for (const pid of copyProjectIds) {
          const membership = db
            .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
            .get(pid, account.user_id);
          if (!membership) issues.push(`fixture account ${account.user_id} lacks active project membership on ${pid}`);
        }
      } else {
        const copy = copies.find((c) => c.learnerNo === account.learner_no);
        if (!copy) {
          issues.push(
            `account ${account.user_id} has no matching deal copy for learner ${account.learner_no ?? "shared"}`,
          );
        } else {
          const membership = db
            .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
            .get(copy.seed.projectId, account.user_id);
          if (!membership) {
            issues.push(`account ${account.user_id} lacks active project membership on ${copy.seed.projectId}`);
          }
          if (isPractice) {
            for (const other of copies) {
              if (other.seed.projectId === copy.seed.projectId) continue;
              const cross = db
                .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
                .get(other.seed.projectId, account.user_id);
              if (cross) {
                issues.push(`account ${account.user_id} has cross-learner membership on ${other.seed.projectId}`);
              }
            }
          }
        }
      }
    }
    if (account.human_role && !hasHumanRole(db, account.user_id, [account.human_role])) {
      issues.push(`account ${account.user_id} lacks active ${account.human_role} grant`);
    }
  }

  const fkIssues = db.query("PRAGMA foreign_key_check").all();
  if (fkIssues.length > 0) issues.push(`PRAGMA foreign_key_check reported ${fkIssues.length} violation(s)`);

  if (issues.length > 0) {
    throw new TrainingError("verification_failed", 422, "Scenario verification failed.", { issues });
  }
  return {
    opportunity_completed_stages: oppEv.completedStages as string[],
    project_completed_stages: projEv.completedStages as string[],
    opportunity_gate_status: oppEv.gateStatus as Record<string, string>,
    project_gate_status: projEv.gateStatus as Record<string, string>,
    ledger_rows: counts.total,
    fk_violations: 0,
    accounts_active: accountsActive,
    deal_copies: copies.map((c) => ({
      learner_no: c.learnerNo,
      opportunity_id: c.seed.opportunityId,
      project_id: c.seed.projectId,
    })),
  };
}

interface ApplyInternalArgs {
  def: TrainingScenarioCatalogEntry;
  plan: TrainingPlan;
  checks: PlannedAccountCheck[];
  credentials: Map<string, PrecomputedCredential>;
  actor: string;
  now: string;
  locale: string;
  backupRef: string | null;
  replacesRunId: string | null;
  dbPath: string;
  auditAction: string;
  /** Trusted normalized client IP (resolveClientIdentity) when the caller has a Request. */
  ip?: string | null;
}

async function applyInTransaction(db: Database, args: ApplyInternalArgs): Promise<TrainingApplyResult> {
  const { def, plan, checks, credentials, actor, now, locale, backupRef, replacesRunId, dbPath } = args;
  const existingActive = getActiveRun(db, def.id);
  if (existingActive && existingActive.id !== replacesRunId) {
    throw new TrainingError("scenario_already_active", 409, `Scenario '${def.id}' already has an active run.`, {
      active_run_id: existingActive.id,
      run_seq: existingActive.run_seq,
    });
  }
  const runSeq = nextRunSeq(db);
  const runPrefix = runIdPrefix(def.track, runSeq);
  const copies = scenarioDealCopies(def, plan.learners, runSeq);
  const copyProjectIds = new Set(copies.map((c) => c.seed.projectId));
  const projectIdByLearner = new Map<number, string>();
  for (const copy of copies) {
    if (copy.learnerNo !== null) projectIdByLearner.set(copy.learnerNo, copy.seed.projectId);
  }

  const runId = ulid();
  db.run(
    `INSERT INTO training_scenario_run
       (id, run_seq, scenario_id, scenario_version, track, learners, mode, checkpoint, status,
        manifest_hash, plan_hash, requested_locale, applied_by, applied_at, backup_ref,
        counts_json, replaces_run_id, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?,?,?,?, '{}', ?,?,?)`,
    [
      runId,
      runSeq,
      def.id,
      def.version,
      def.track,
      plan.learners,
      def.mode,
      def.checkpoint,
      def.manifest_hash,
      plan.plan_hash,
      locale,
      actor,
      now,
      backupRef,
      replacesRunId,
      now,
      now,
    ],
  );

  let accountsCreated = 0;
  let accountsReset = 0;
  for (const account of checks) {
    if (account.action === "collision") {
      throw new TrainingError("account_collision", 409, `Planned account id collides: ${account.user_id}`, {
        user_ids: [account.user_id],
      });
    }
    if (account.account_kind === "system_fixture") {
      const res = ensureFixtureAccount(db, { account, actor, now });
      if (res.created) accountsCreated += 1;
    } else {
      const cred = credentials.get(account.user_id);
      if (!cred) throw new Error(`training apply: missing precomputed credential for ${account.user_id}`);
      const res = upsertActiveTrainingAccount(db, {
        account,
        hashed: cred.hashed,
        preferredLocale: locale,
        actor,
        now,
      });
      if (res.created) accountsCreated += 1;
      if (res.reset) accountsReset += 1;
    }
    recordRunAccount(db, {
      runId,
      userId: account.user_id,
      personaKey: account.persona_key,
      accountKind: account.account_kind,
      role: account.role,
      track: def.track,
      scenarioId: def.id,
      learnerNo: account.learner_no,
      moduleId: def.ledgerModuleId ?? def.id,
      now,
    });
  }

  let installed: string[] = [];
  try {
    installed = installOwnershipTriggers(db, {
      runId,
      moduleId: def.ledgerModuleId ?? def.id,
      now,
    });

    // Existing proven seeds (deterministic, offline). Async awaits are awaited
    // inside the open transaction on the single bun:sqlite connection. Practice
    // runs loop once per learner deal copy (independent prefix and entities);
    // showcase runs seed the one shared showcase copy.
    const checkpointValues = new Set(["S4", "S5", "S8", "S11"]);
    const seedCheckpoint =
      def.checkpoint && checkpointValues.has(def.checkpoint)
        ? (def.checkpoint as "S4" | "S5" | "S8" | "S11")
        : undefined;
    // ADR-0238 provenance: seeded gate/committee/waiver/checklist audit rows
    // are attributed to the applying admin with `training.seed.<original>` and
    // a `<run_id>:` target prefix; row actor columns remain fixture actors.
    const seedAudit = {
      actor,
      actionPrefix: "training.seed.",
      targetPrefix: `${runId}:`,
    };
    await withSeedAuditContext(seedAudit, async () => {
      for (const copy of copies) {
        const seedOpts = {
          humanDecisions: true,
          gateDecisions: false,
          subTrackDd: true,
          ...(copy.idPrefix ? { idPrefix: copy.idPrefix } : {}),
          ...(seedCheckpoint ? { checkpoint: seedCheckpoint } : {}),
        };
        if (def.track === "brownfield") {
          const seeded = seedS1ToS12Demo(dbPath, seedOpts);
          if (seeded.opportunityId !== copy.seed.opportunityId || seeded.projectId !== copy.seed.projectId) {
            throw new Error("brownfield seed returned unexpected entity ids");
          }
          if (def.mode === "showcase") {
            if (def.committeeDemo) {
              await seedCommitteeTurnDemo(dbPath, { opportunityId: copy.seed.opportunityId });
            }
            await seedProjectIcCommitteeDemo(dbPath, { projectId: copy.seed.projectId, track: "brownfield" });
          }
          seedS1ToS12GateContract(dbPath, {
            ...(copy.idPrefix ? { idPrefix: copy.idPrefix } : {}),
            ...(seedCheckpoint ? { checkpoint: seedCheckpoint } : {}),
          });
        } else {
          const seeded = await seedGreenfieldS1ToS12Demo(dbPath, seedOpts);
          if (seeded.opportunityId !== copy.seed.opportunityId || seeded.projectId !== copy.seed.projectId) {
            throw new Error("greenfield seed returned unexpected entity ids");
          }
          if (def.mode === "showcase") {
            await seedGreenfieldCommitteeDemo(dbPath, {
              opportunityId: copy.seed.opportunityId,
              projectId: copy.seed.projectId,
            });
          }
          seedGreenfieldS1ToS12GateContract(dbPath, {
            ...(copy.idPrefix ? { idPrefix: copy.idPrefix } : {}),
            ...(seedCheckpoint ? { checkpoint: seedCheckpoint } : {}),
          });
        }
        seedTrainingLocalizedContent(db, {
          track: def.track,
          checkpoint: def.checkpoint,
          prefix: copy.idPrefix as string,
          seed: copy.seed,
          now,
        });
      }
      if (def.mode === "showcase") {
        seedTrainingExceptions(db, {
          track: def.track,
          prefix: `${runPrefix}-ex`,
          locale,
          actor,
          now,
        });
      }
    });

    ensurePlannedAccess(db, {
      def,
      runId,
      runSeq,
      planned: checks,
      actor,
      now,
      projectIdByLearner,
      copyProjectIds: [...copyProjectIds],
      sharedProjectId: copies[0]?.seed.projectId ?? def.seed.projectId,
      ip: args.ip ?? null,
    });
    dropOwnershipTriggers(db, installed);
    installed = [];

    const verification = verifyScenario(db, def, checks, runId, runSeq, locale, copies);
    const counts = ledgerCounts(db, runId);
    const localizedRows = counts.byTable.localized_content ?? 0;
    const countsJson = JSON.stringify({
      rows_by_table: counts.byTable,
      rows_total: counts.total,
      accounts_created: accountsCreated,
      accounts_reset: accountsReset,
      localized_rows: localizedRows,
    });
    db.run("UPDATE training_scenario_run SET counts_json = ?, updated_at = ? WHERE id = ?", [countsJson, now, runId]);
    appendAudit(db, {
      actor,
      action: args.auditAction,
      target:
        `${runId}:${def.id}@${def.version}:run_seq=${runSeq}:learners=${plan.learners}:locale=${locale}` +
        `:rows=${counts.total}:accounts_created=${accountsCreated}:accounts_reset=${accountsReset}` +
        (backupRef ? `:backup=${backupRef}` : ""),
      now,
    });
    const run = getRunById(db, runId);
    if (!run) throw new Error("training apply: run row vanished");
    const credentialsOut: TrainingCredential[] = checks
      .filter((c) => c.account_kind !== "system_fixture")
      .map((c) => {
        const cred = credentials.get(c.user_id);
        if (!cred) throw new Error(`training apply: missing credential output for ${c.user_id}`);
        return {
          user_id: c.user_id,
          persona_key: c.persona_key,
          account_kind: c.account_kind,
          learner_no: c.learner_no,
          role: c.role,
          temporary_password: cred.password,
        };
      });
    return {
      run,
      run_id: runId,
      scenario_id: def.id,
      run_seq: runSeq,
      counts: {
        rows_by_table: counts.byTable,
        rows_total: counts.total,
        accounts_created: accountsCreated,
        accounts_reset: accountsReset,
        localized_rows: localizedRows,
      },
      accounts: checks.map((c) => ({
        user_id: c.user_id,
        persona_key: c.persona_key,
        account_kind: c.account_kind,
        role: c.role,
        learner_no: c.learner_no,
      })),
      credentials: credentialsOut,
      verification,
      backup_ref: backupRef,
    };
  } finally {
    if (installed.length > 0) {
      try {
        dropOwnershipTriggers(db, installed);
      } catch {
        // transaction rollback will remove them; defensive only
      }
    }
  }
}

export interface ApplyTrainingScenarioOptions {
  scenarioId: string;
  actor: string;
  learners?: number;
  locale?: string;
  planHash?: string | null;
  backupDir?: string | null;
  dbPath?: string;
  now?: string;
  /** Trusted normalized client IP (resolveClientIdentity) when the caller has a Request. */
  ip?: string | null;
}

export async function applyTrainingScenario(opts: ApplyTrainingScenarioOptions): Promise<TrainingApplyResult> {
  const def = scenarioDefinitionOrThrow(opts.scenarioId);
  assertTrainingProfile();
  const db = getDb(opts.dbPath) as Database;
  const now = opts.now ?? new Date().toISOString();
  const dbPath = resolvedDbPath(opts.dbPath);
  const locale = opts.locale?.trim() || "ko";

  const plan = computeTrainingPlan(db, { scenarioId: def.id, learners: opts.learners, locale });
  if (opts.planHash && opts.planHash !== plan.plan_hash) {
    throw new TrainingError(
      "plan_stale",
      409,
      "The plan is stale because the database or request changed. Re-plan and retry.",
      {
        plan_hash: plan.plan_hash,
      },
    );
  }
  assertPlanAllowed(plan);
  const checks = assessPlannedAccounts(db, def, plan.learners);
  const credentials = await precomputeCredentials(checks);

  let backupRef: string | null = null;
  if (opts.backupDir) {
    try {
      const backup = runBackup(dbPath, opts.backupDir);
      backupRef = backup.backupFile;
    } catch (err) {
      try {
        appendAudit(db, {
          actor: opts.actor,
          action: "training.scenario.apply_failed",
          target: `${def.id}:backup_failed`,
          now,
        });
      } catch {
        // best effort
      }
      throw new TrainingError("backup_failed", 500, "Pre-apply backup failed; no scenario changes were made.", {
        cause: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const prevRemoved = getLatestRemovedRun(db, def.id);
  db.run("BEGIN IMMEDIATE");
  db.run("PRAGMA defer_foreign_keys = ON");
  try {
    const result = await applyInTransaction(db, {
      def,
      plan,
      checks,
      credentials,
      actor: opts.actor,
      now,
      locale: plan.locale,
      backupRef,
      replacesRunId: prevRemoved?.id ?? null,
      dbPath,
      auditAction: "training.scenario.apply",
      ip: opts.ip ?? null,
    });
    db.run("COMMIT");
    return result;
  } catch (err) {
    try {
      db.run("ROLLBACK");
    } catch {
      // ignore rollback failure
    }
    try {
      dropAllOwnershipTriggers(db);
    } catch {
      // ignore
    }
    const te =
      err instanceof TrainingError
        ? err
        : new TrainingError("apply_failed", 500, "Scenario apply failed and was rolled back.", {
            cause: err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500),
          });
    try {
      appendAudit(db, {
        actor: opts.actor,
        action: "training.scenario.apply_failed",
        target: `${def.id}:${te.code}`,
        now,
      });
    } catch {
      // best effort
    }
    throw te;
  }
}

interface RemoveInternalResult extends TrainingRemoveSummary {
  replaced_run_id?: string;
}

function safeParsePk(pkJson: string): Record<string, unknown> {
  try {
    const v = JSON.parse(pkJson) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fallthrough
  }
  throw new TrainingError("remove_failed", 500, "Corrupt ledger pk_json encountered.");
}

function summaryFromRetainedJson(run: TrainingRunRow): TrainingRemoveSummary {
  let retained: { immutable_retained?: Record<string, number>; revoked_retained?: Record<string, number> } = {};
  try {
    retained = JSON.parse(run.retained_json || "{}");
  } catch {
    retained = {};
  }
  const imm = retained.immutable_retained ?? {};
  const rev = retained.revoked_retained ?? {};
  const immTotal = Object.values(imm).reduce((a, b) => a + b, 0);
  const revTotal = Object.values(rev).reduce((a, b) => a + b, 0);
  return {
    run_id: run.id,
    scenario_id: run.scenario_id,
    run_seq: run.run_seq,
    status: "removed",
    noop: true,
    deleted: {},
    deleted_total: 0,
    retained: {
      immutable_retained: imm,
      revoked_retained: rev,
      immutable_total: immTotal,
      revoked_total: revTotal,
    },
    accounts_disabled: [],
    grants_revoked: 0,
    memberships_revoked: 0,
    fk_violations: 0,
    backup_ref: run.backup_ref,
  };
}

function removeInTransaction(
  db: Database,
  args: { run: TrainingRunRow; actor: string; now: string },
): RemoveInternalResult {
  const { run, actor, now } = args;
  const activeRows = db
    .query(
      `SELECT table_name, pk_json, row_ref, module_id, disposition
         FROM training_scenario_owned_row
        WHERE run_id = ? AND disposition = 'active'`,
    )
    .all(run.id) as Array<{
    table_name: string;
    pk_json: string;
    row_ref: string;
    module_id: string;
    disposition: string;
  }>;
  const rows = activeRows.map((r) => ({
    table: r.table_name,
    pkJson: r.pk_json,
    rowRef: r.row_ref,
    module: r.module_id,
    pk: safeParsePk(r.pk_json),
  }));
  const keyOf = (table: string, ref: string) => `${table}\u0000${ref}`;

  const tables = loadTables(db);
  const meta = loadTableMeta(db, tables);
  const protectedTables = findProtectedTables(db, tables);

  const dispositions = new Map<string, "deleted" | "revoked_retained" | "immutable_retained">();
  let membershipsRevoked = 0;
  let grantsRevoked = 0;
  const accountsDisabled: string[] = [];

  // 1) Revoke access rows FIRST (never delete them): project_member,
  //    app_user_human_role, insider_list.
  for (const row of rows) {
    if (!ACCESS_TABLES.has(row.table)) continue;
    const key = keyOf(row.table, row.rowRef);
    dispositions.set(key, "revoked_retained");
    if (row.table === "project_member") {
      const projectId = String(row.pk.project_id ?? "");
      const userId = String(row.pk.user_id ?? "");
      const existing = db
        .query("SELECT revoked_at FROM project_member WHERE project_id = ? AND user_id = ?")
        .get(projectId, userId) as { revoked_at: string | null } | null;
      if (!existing) continue;
      if (existing.revoked_at === null) {
        revokeProjectMembershipSafe(db, { projectId, userId, actor, now });
        membershipsRevoked += 1;
      }
    } else if (row.table === "app_user_human_role") {
      const grantId = String(row.pk.id ?? "");
      const existing = db
        .query("SELECT id, user_id, role_key, revoked_at FROM app_user_human_role WHERE id = ?")
        .get(grantId) as { id: string; user_id: string; role_key: string; revoked_at: string | null } | null;
      if (!existing) continue;
      if (existing.revoked_at === null) {
        revokeHumanRoleGrant(db, { id: grantId, revokedBy: actor, now });
        appendAudit(db, {
          actor,
          action: "grant.revoke",
          target: `${existing.user_id}:${existing.role_key}:${grantId}`,
          now,
        });
        grantsRevoked += 1;
      }
    } else if (row.table === "insider_list") {
      const projectId = String(row.pk.project_id ?? "");
      const userId = String(row.pk.user_id ?? "");
      const existing = db
        .query("SELECT removed_at FROM insider_list WHERE project_id = ? AND user_id = ?")
        .get(projectId, userId) as { removed_at: string | null } | null;
      if (!existing) continue;
      if (existing.removed_at === null) {
        db.run(
          `UPDATE insider_list
              SET removed_at = ?, reason = COALESCE(reason || ' | ', '') || 'training scenario removed'
            WHERE project_id = ? AND user_id = ? AND removed_at IS NULL`,
          [now, projectId, userId],
        );
        appendAudit(db, { actor, action: "membership_revoke", target: `${projectId}:${userId}`, now });
      }
    }
  }

  // Account-wide revocation + disable (accounts are never hard-deleted).
  const runAccounts = db
    .query("SELECT user_id FROM training_scenario_account WHERE run_id = ? ORDER BY user_id")
    .all(run.id) as { user_id: string }[];
  for (const { user_id: userId } of runAccounts) {
    const otherActive = db
      .query(
        `SELECT 1
           FROM training_scenario_account a
           JOIN training_scenario_run r ON r.id = a.run_id
          WHERE a.user_id = ? AND a.run_id != ? AND r.status = 'active'
          LIMIT 1`,
      )
      .get(userId, run.id);
    if (otherActive) continue; // shared legacy fixture still owned by another active run

    const activeMemberships = db
      .query("SELECT project_id FROM project_member WHERE user_id = ? AND revoked_at IS NULL")
      .all(userId) as { project_id: string }[];
    for (const m of activeMemberships) {
      revokeProjectMembershipSafe(db, { projectId: m.project_id, userId, actor, now });
      membershipsRevoked += 1;
    }
    const activeGrants = db
      .query("SELECT id, role_key FROM app_user_human_role WHERE user_id = ? AND revoked_at IS NULL")
      .all(userId) as { id: string; role_key: string }[];
    for (const g of activeGrants) {
      revokeHumanRoleGrant(db, { id: g.id, revokedBy: actor, now });
      appendAudit(db, { actor, action: "grant.revoke", target: `${userId}:${g.role_key}:${g.id}`, now });
      grantsRevoked += 1;
      const ledgerRow = rows.find((r) => r.table === "app_user_human_role" && String(r.pk.id ?? "") === g.id);
      if (ledgerRow) dispositions.set(keyOf(ledgerRow.table, ledgerRow.rowRef), "revoked_retained");
    }

    db.run("UPDATE session SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, userId]);
    db.run("UPDATE api_token SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, userId]);
    db.run("DELETE FROM oauth_code WHERE user_id = ?", [userId]);
    db.run("UPDATE share_link SET revoked_at = ? WHERE created_by = ? AND revoked_at IS NULL", [now, userId]);

    const user = db.query("SELECT status FROM app_user WHERE user_id = ?").get(userId) as { status: string } | null;
    if (user && user.status !== "disabled") {
      db.run("UPDATE app_user SET status = 'disabled', failed_attempts = 0, locked_until = NULL WHERE user_id = ?", [
        userId,
      ]);
      appendAudit(db, { actor, action: "account_disable", target: userId, now });
      accountsDisabled.push(userId);
    }
  }

  // 2) Tombstone md_project (carrier row; restored on re-apply).
  for (const row of rows) {
    if (row.table !== "md_project") continue;
    const id = String(row.pk.id ?? "");
    db.run(
      `UPDATE md_project
          SET deleted_at = COALESCE(deleted_at, ?), deleted_by = ?, delete_reason = ?
        WHERE id = ?`,
      [now, actor, `training scenario ${run.scenario_id} removed (run ${run.id})`, id],
    );
  }

  // 3) Determine retained set: protected tables + access rows + FK-parent closure.
  const retained = new Set<string>();
  const retainedQueue: typeof rows = [];
  for (const row of rows) {
    const key = keyOf(row.table, row.rowRef);
    if (ACCESS_TABLES.has(row.table)) {
      retained.add(key);
      retainedQueue.push(row);
    } else if (protectedTables.has(row.table)) {
      retained.add(key);
      dispositions.set(key, "immutable_retained");
      retainedQueue.push(row);
    }
  }
  const candidateByTable = new Map<string, typeof rows>();
  for (const row of rows) {
    if (ACCESS_TABLES.has(row.table)) continue;
    const arr = candidateByTable.get(row.table) ?? [];
    arr.push(row);
    candidateByTable.set(row.table, arr);
  }
  const fullRowCache = new Map<string, Record<string, unknown> | null>();
  const loadFullRow = (row: (typeof rows)[number]): Record<string, unknown> | null => {
    const key = keyOf(row.table, row.rowRef);
    if (fullRowCache.has(key)) return fullRowCache.get(key) ?? null;
    const tableMeta = meta.get(row.table);
    if (!tableMeta) {
      fullRowCache.set(key, null);
      return null;
    }
    const where = tableMeta.pkCols.map((c) => `${ident(c)} = ?`).join(" AND ");
    const values = tableMeta.pkCols.map((c) => row.pk[c] as string | number | null);
    const full = db.query(`SELECT * FROM ${ident(row.table)} WHERE ${where} LIMIT 1`).get(...values) as
      | Record<string, unknown>
      | undefined;
    fullRowCache.set(key, full ?? null);
    return full ?? null;
  };
  while (retainedQueue.length > 0) {
    const row = retainedQueue.shift();
    if (!row) break;
    const tableMeta = meta.get(row.table);
    if (!tableMeta) continue;
    // FK child values live in non-PK columns too (pk_json carries only the PK).
    const fullRow = loadFullRow(row);
    if (!fullRow) continue;
    for (const fk of tableMeta.fks) {
      const childVal = fullRow[fk.from];
      if (childVal === null || childVal === undefined) continue;
      const candidates = candidateByTable.get(fk.table);
      if (!candidates || candidates.length === 0) continue;
      for (const parent of candidates) {
        const parentKey = keyOf(parent.table, parent.rowRef);
        if (retained.has(parentKey)) continue;
        const parentVal = parent.pk[fk.to];
        if (parentVal === undefined || parentVal === null) continue;
        if (String(parentVal) === String(childVal)) {
          retained.add(parentKey);
          dispositions.set(parentKey, "immutable_retained");
          retainedQueue.push(parent);
        }
      }
    }
  }

  // 4) Delete mutable owned rows child-first; assert each delete affects exactly 1 row.
  const deleteByTable = new Map<string, typeof rows>();
  for (const row of rows) {
    if (ACCESS_TABLES.has(row.table)) continue;
    const key = keyOf(row.table, row.rowRef);
    if (retained.has(key)) continue;
    const arr = deleteByTable.get(row.table) ?? [];
    arr.push(row);
    deleteByTable.set(row.table, arr);
  }
  const deletedCounts: Record<string, number> = {};
  let deletedTotal = 0;
  const deleteOrder = topoDeleteOrder([...deleteByTable.keys()], meta);
  for (const table of deleteOrder) {
    const tableMeta = meta.get(table) ?? getTableMeta(db, table);
    for (const row of deleteByTable.get(table) ?? []) {
      const cols = tableMeta.pkCols;
      for (const c of cols) {
        if (!(c in row.pk)) {
          throw new TrainingError("remove_failed", 500, `ledger pk_json for ${table} is missing pk column '${c}'`);
        }
      }
      const where = cols.map((c) => `${ident(c)} = ?`).join(" AND ");
      const values = cols.map((c) => row.pk[c] as string | number | null);
      const res = db.run(`DELETE FROM ${ident(table)} WHERE ${where}`, values);
      if (Number(res.changes) !== 1) {
        throw new TrainingError(
          "remove_failed",
          500,
          `Expected to delete exactly 1 row from ${table} (${row.rowRef}), affected ${res.changes}.`,
        );
      }
      deletedCounts[table] = (deletedCounts[table] ?? 0) + 1;
      deletedTotal += 1;
      dispositions.set(keyOf(row.table, row.rowRef), "deleted");
    }
  }

  // 5) Persist ledger dispositions for every active row and compute retained summaries.
  const immutableCounts: Record<string, number> = {};
  const revokedCounts: Record<string, number> = {};
  const updateDisposition = db.prepare(
    `UPDATE training_scenario_owned_row
        SET disposition = ?, updated_at = ?
      WHERE run_id = ? AND table_name = ? AND row_ref = ?`,
  );
  for (const row of rows) {
    const key = keyOf(row.table, row.rowRef);
    const disposition = dispositions.get(key) ?? (retained.has(key) ? "immutable_retained" : "deleted");
    updateDisposition.run(disposition, now, run.id, row.table, row.rowRef);
    if (disposition === "immutable_retained") {
      immutableCounts[row.table] = (immutableCounts[row.table] ?? 0) + 1;
    } else if (disposition === "revoked_retained") {
      revokedCounts[row.table] = (revokedCounts[row.table] ?? 0) + 1;
    }
  }
  const immutableTotal = Object.values(immutableCounts).reduce((a, b) => a + b, 0);
  const revokedTotal = Object.values(revokedCounts).reduce((a, b) => a + b, 0);

  const retainedJson = JSON.stringify({
    immutable_retained: immutableCounts,
    revoked_retained: revokedCounts,
  });
  db.run(
    `UPDATE training_scenario_run
        SET status = 'removed', removed_by = ?, removed_at = ?, retained_json = ?, updated_at = ?
      WHERE id = ?`,
    [actor, now, retainedJson, now, run.id],
  );

  const fkIssues = db.query("PRAGMA foreign_key_check").all();
  if (fkIssues.length > 0) {
    throw new TrainingError("remove_failed", 500, "Foreign key check failed during removal; rolled back.", {
      violations: fkIssues.slice(0, 5),
    });
  }

  appendAudit(db, {
    actor,
    action: "training.scenario.remove",
    target:
      `${run.id}:${run.scenario_id}:deleted=${deletedTotal}` +
      `:retained_immutable=${immutableTotal}:retained_revoked=${revokedTotal}`,
    now,
  });

  return {
    run_id: run.id,
    scenario_id: run.scenario_id,
    run_seq: run.run_seq,
    status: "removed",
    deleted: deletedCounts,
    deleted_total: deletedTotal,
    retained: {
      immutable_retained: immutableCounts,
      revoked_retained: revokedCounts,
      immutable_total: immutableTotal,
      revoked_total: revokedTotal,
    },
    accounts_disabled: accountsDisabled,
    grants_revoked: grantsRevoked,
    memberships_revoked: membershipsRevoked,
    fk_violations: 0,
    backup_ref: run.backup_ref,
  };
}

function revokeProjectMembershipSafe(
  db: Database,
  opts: { projectId: string; userId: string; actor: string; now: string },
): void {
  // revokeProjectMembership updates project_member.revoked_at + insider_list.removed_at and audits.
  revokeProjectMembership(db, {
    projectId: opts.projectId,
    userId: opts.userId,
    revokedBy: opts.actor,
    now: opts.now,
  });
}

export interface RemoveTrainingScenarioOptions {
  runId?: string;
  scenarioId?: string;
  actor: string;
  backupDir?: string | null;
  dbPath?: string;
  now?: string;
}

export function removeTrainingScenario(opts: RemoveTrainingScenarioOptions): TrainingRemoveSummary {
  assertTrainingProfile();
  const db = getDb(opts.dbPath) as Database;
  const now = opts.now ?? new Date().toISOString();
  const dbPath = resolvedDbPath(opts.dbPath);

  let run: TrainingRunRow | null = null;
  if (opts.runId) {
    run = getRunById(db, opts.runId);
    if (!run) throw new TrainingError("run_not_found", 404, `Training run '${opts.runId}' not found.`);
    if (run.status === "removed") return summaryFromRetainedJson(run);
  } else {
    if (!opts.scenarioId) throw new TrainingError("invalid_request", 400, "runId or scenarioId is required.");
    run = getActiveRun(db, opts.scenarioId);
    if (!run) {
      const latest = getLatestRun(db, opts.scenarioId);
      // Idempotent remove: an already-removed latest run is a no-op.
      if (latest && latest.status === "removed") return summaryFromRetainedJson(latest);
      throw new TrainingError("run_not_active", 409, `Scenario '${opts.scenarioId}' has no active run.`);
    }
  }

  let backupRef: string | null = null;
  if (opts.backupDir) {
    try {
      const backup = runBackup(dbPath, opts.backupDir);
      backupRef = backup.backupFile;
    } catch (err) {
      throw new TrainingError("backup_failed", 500, "Pre-remove backup failed; no scenario changes were made.", {
        cause: err instanceof Error ? err.message : String(err),
      });
    }
  }

  db.run("BEGIN IMMEDIATE");
  db.run("PRAGMA defer_foreign_keys = ON");
  try {
    const fresh = getRunById(db, run.id);
    if (fresh?.status !== "active") {
      throw new TrainingError("run_not_active", 409, "Run is no longer active.");
    }
    const summary = removeInTransaction(db, { run: fresh, actor: opts.actor, now });
    db.run("COMMIT");
    if (backupRef) {
      db.run(
        "UPDATE training_scenario_run SET backup_ref = COALESCE(backup_ref, ?) WHERE id = ? AND backup_ref IS NULL",
        [backupRef, fresh.id],
      );
    }
    return { ...summary, backup_ref: backupRef ?? summary.backup_ref };
  } catch (err) {
    try {
      db.run("ROLLBACK");
    } catch {
      // ignore
    }
    const te =
      err instanceof TrainingError
        ? err
        : new TrainingError("remove_failed", 500, "Scenario removal failed and was rolled back.");
    try {
      appendAudit(db, {
        actor: opts.actor,
        action: "training.scenario.remove_failed",
        target: `${run.id}:${run.scenario_id}:${te.code}`,
        now,
      });
    } catch {
      // best effort
    }
    if (te.code === "remove_failed" || te.code === "run_not_active") throw te;
    throw new TrainingError("remove_failed", 500, te.message, { cause: te.code });
  }
}

export interface ResetTrainingScenarioOptions {
  runId?: string;
  scenarioId?: string;
  actor: string;
  locale?: string;
  learners?: number;
  backupDir?: string | null;
  dbPath?: string;
  now?: string;
  /** Trusted normalized client IP (resolveClientIdentity) when the caller has a Request. */
  ip?: string | null;
}

export async function resetTrainingScenario(opts: ResetTrainingScenarioOptions): Promise<TrainingResetResult> {
  assertTrainingProfile();
  const db = getDb(opts.dbPath) as Database;
  const now = opts.now ?? new Date().toISOString();
  const dbPath = resolvedDbPath(opts.dbPath);

  let oldRun: TrainingRunRow | null = null;
  if (opts.runId) {
    oldRun = getRunById(db, opts.runId);
    if (!oldRun) throw new TrainingError("run_not_found", 404, `Training run '${opts.runId}' not found.`);
    if (oldRun.status !== "active") {
      throw new TrainingError("run_not_active", 409, "Only an active run can be reset.");
    }
  } else {
    if (!opts.scenarioId) throw new TrainingError("invalid_request", 400, "runId or scenarioId is required.");
    oldRun = getActiveRun(db, opts.scenarioId);
    if (!oldRun) throw new TrainingError("run_not_active", 409, `Scenario '${opts.scenarioId}' has no active run.`);
  }
  const def = scenarioDefinitionOrThrow(oldRun.scenario_id);
  const locale = opts.locale?.trim() || oldRun.requested_locale || "ko";
  const plan = computeTrainingPlan(db, {
    scenarioId: def.id,
    learners: opts.learners ?? oldRun.learners,
    locale,
    replaceActiveRunId: oldRun.id,
  });
  assertPlanAllowed(plan);
  const checks = assessPlannedAccounts(db, def, plan.learners);
  const credentials = await precomputeCredentials(checks);

  let backupRef: string | null = null;
  if (opts.backupDir) {
    try {
      const backup = runBackup(dbPath, opts.backupDir);
      backupRef = backup.backupFile;
    } catch (err) {
      throw new TrainingError("backup_failed", 500, "Pre-reset backup failed; no scenario changes were made.", {
        cause: err instanceof Error ? err.message : String(err),
      });
    }
  }

  db.run("BEGIN IMMEDIATE");
  db.run("PRAGMA defer_foreign_keys = ON");
  try {
    const fresh = getRunById(db, oldRun.id);
    if (fresh?.status !== "active") {
      throw new TrainingError("run_not_active", 409, "Run is no longer active.");
    }
    const removed = removeInTransaction(db, { run: fresh, actor: opts.actor, now });
    const applied = await applyInTransaction(db, {
      def,
      plan,
      checks,
      credentials,
      actor: opts.actor,
      now,
      locale: plan.locale,
      backupRef,
      replacesRunId: fresh.id,
      dbPath,
      auditAction: "training.scenario.reset",
      ip: opts.ip ?? null,
    });
    db.run("COMMIT");
    return {
      ...applied,
      replaces_run_id: fresh.id,
      removed: { ...removed, backup_ref: backupRef ?? removed.backup_ref },
    };
  } catch (err) {
    try {
      db.run("ROLLBACK");
    } catch {
      // ignore
    }
    try {
      dropAllOwnershipTriggers(db);
    } catch {
      // ignore
    }
    const te =
      err instanceof TrainingError
        ? err
        : new TrainingError("reset_failed", 500, "Scenario reset failed and was rolled back.");
    try {
      appendAudit(db, {
        actor: opts.actor,
        action: "training.scenario.reset_failed",
        target: `${oldRun.id}:${oldRun.scenario_id}:${te.code}`,
        now,
      });
    } catch {
      // best effort
    }
    if (te.code === "reset_failed") throw te;
    throw new TrainingError("reset_failed", te.status >= 400 ? te.status : 500, te.message, {
      cause: te.code,
      ...(te.details ? { details: te.details } : {}),
    });
  }
}
