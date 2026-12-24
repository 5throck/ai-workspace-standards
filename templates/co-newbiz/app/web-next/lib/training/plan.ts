import type { Database } from "bun:sqlite";
import { canonicalJson, sha256Hex } from "../gate-canonical.ts";
import { assessPlannedAccounts } from "./accounts.ts";
import { getScenarioDef, scenarioPublic } from "./catalog.ts";
import { expectedLocalizedRowCount } from "./localized-content.ts";
import type { TrainingScenarioCatalogEntry } from "./catalog.ts";
import { TrainingError } from "./errors.ts";
import { TRAINING_MAX_LEARNERS, TRAINING_MIN_LEARNERS } from "./limits.ts";
import { deploymentProfile } from "./profile.ts";
import { getActiveRun, getLatestRun, isLocaleRegistered, nextRunSeq } from "./runs.ts";
import type { TrainingPlan, TrainingPlanBlocker, TrainingPlanAccount } from "./types.ts";

export interface PlanOptions {
  scenarioId: string;
  learners?: number;
  locale?: string;
  /** Reset-only: the active run that is about to be replaced in the same transaction. */
  replaceActiveRunId?: string | null;
}

export function computeTrainingPlan(db: Database, opts: PlanOptions): TrainingPlan {
  const def = getScenarioDef(opts.scenarioId);
  if (!def) throw new TrainingError("scenario_not_found", 404, `Unknown training scenario '${opts.scenarioId}'.`);

  const requestedLearners = opts.learners ?? 1;
  if (
    !Number.isInteger(requestedLearners) ||
    requestedLearners < TRAINING_MIN_LEARNERS ||
    requestedLearners > TRAINING_MAX_LEARNERS
  ) {
    throw new TrainingError(
      "invalid_learners",
      400,
      `learners must be an integer between ${TRAINING_MIN_LEARNERS} and ${TRAINING_MAX_LEARNERS}.`,
    );
  }
  const learners = def.mode === "showcase" ? 1 : requestedLearners;
  const locale = typeof opts.locale === "string" && opts.locale.trim() ? opts.locale.trim() : "ko";
  const localeRegistered = isLocaleRegistered(db, locale);
  const profile = deploymentProfile();

  const activeRun = getActiveRun(db, def.id);
  const previousRun = getLatestRun(db, def.id);
  const checks = assessPlannedAccounts(db, def, learners);
  const planned: TrainingPlanAccount[] = checks.map((c) => ({
    user_id: c.user_id,
    persona_key: c.persona_key,
    account_kind: c.account_kind,
    role: c.role,
    learner_no: c.learner_no,
    display_name: c.display_name,
    ...(c.project_role ? { project_role: c.project_role } : {}),
    ...(c.human_role ? { human_role: c.human_role } : {}),
    ...(c.legacy_fixture ? { legacy_fixture: true } : {}),
    action: c.action,
    existing_training_owned: c.existing_training_owned,
  }));
  const collisions = planned.filter((p) => p.action === "collision").map((p) => p.user_id);

  const blockers: TrainingPlanBlocker[] = [];
  if (profile !== "training") {
    blockers.push({
      code: "training_profile_required",
      message:
        "Training scenario operations require CO_NEWBIZ_DEPLOYMENT_PROFILE=training (dedicated training profile).",
    });
  }
  if (!localeRegistered) {
    blockers.push({
      code: "locale_not_registered",
      message: `Locale '${locale}' is not registered in md_locale.`,
      details: { locale },
    });
  }
  if (activeRun && activeRun.id !== opts.replaceActiveRunId) {
    blockers.push({
      code: "scenario_already_active",
      message: `Scenario '${def.id}' already has an active run (run_seq ${activeRun.run_seq}). Remove or reset it first.`,
      details: { active_run_id: activeRun.id, run_seq: activeRun.run_seq },
    });
  }
  if (collisions.length > 0) {
    blockers.push({
      code: "account_collision",
      message: `Planned training account id(s) already exist as non-training accounts: ${collisions.join(", ")}.`,
      details: { user_ids: collisions },
    });
  }

  const warnings: string[] = [];
  if (activeRun && (activeRun.scenario_version !== def.version || activeRun.manifest_hash !== def.manifest_hash)) {
    warnings.push(
      `Active run ${activeRun.run_seq} was applied from an older catalog version (${activeRun.scenario_version}).`,
    );
  }

  let rowsByTable: Record<string, number> = {};
  let rowCountSource: TrainingPlan["row_count_source"] = "none";
  if (previousRun) {
    try {
      const counts = JSON.parse(previousRun.counts_json || "{}") as { rows_by_table?: Record<string, number> };
      if (counts.rows_by_table && typeof counts.rows_by_table === "object") {
        rowsByTable = counts.rows_by_table;
        rowCountSource = "previous_run";
      }
    } catch {
      // ignore malformed historical counts
    }
  }

  const localizedRows = expectedLocalizedRowCount(def, learners);

  const basePlan = {
    scenario: scenarioPublic(def),
    scenario_id: def.id,
    learners,
    locale,
    locale_registered: localeRegistered,
    profile,
    allowed: blockers.length === 0,
    blockers,
    warnings,
    next_run_seq: nextRunSeq(db),
    active_run: activeRun,
    previous_run: previousRun,
    accounts: {
      planned,
      count: planned.length,
      create_count: planned.filter((p) => p.action === "create").length,
      reset_count: planned.filter((p) => p.action === "reset_password").length,
      collision_count: collisions.length,
    },
    rows_by_table: rowsByTable,
    row_count_source: rowCountSource,
    localized_rows: localizedRows,
    backup_required: true,
  };

  const hashPayload = {
    scenario_id: basePlan.scenario_id,
    scenario_version: def.version,
    manifest_hash: def.manifest_hash,
    track: def.track,
    mode: def.mode,
    checkpoint: def.checkpoint,
    learners: basePlan.learners,
    locale: basePlan.locale,
    locale_registered: basePlan.locale_registered,
    profile: basePlan.profile,
    allowed: basePlan.allowed,
    blockers: basePlan.blockers,
    warnings: basePlan.warnings,
    next_run_seq: basePlan.next_run_seq,
    active_run_id: activeRun?.id ?? null,
    active_run_status: activeRun?.status ?? null,
    previous_run_id: previousRun?.id ?? null,
    accounts: planned.map((p) => ({
      user_id: p.user_id,
      persona_key: p.persona_key,
      account_kind: p.account_kind,
      role: p.role,
      learner_no: p.learner_no,
      action: p.action,
      existing_training_owned: p.existing_training_owned,
    })),
    rows_by_table: rowsByTable,
    row_count_source: rowCountSource,
    localized_rows: localizedRows,
    backup_required: true,
  };
  const planHash = sha256Hex(canonicalJson(hashPayload));
  return { ...basePlan, plan_hash: planHash } as TrainingPlan;
}

export function scenarioDefinitionOrThrow(scenarioId: string): TrainingScenarioCatalogEntry {
  const def = getScenarioDef(scenarioId);
  if (!def) throw new TrainingError("scenario_not_found", 404, `Unknown training scenario '${scenarioId}'.`);
  return def;
}
