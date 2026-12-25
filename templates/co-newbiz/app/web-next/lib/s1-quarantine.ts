// @version 1.0.0
/**
 * S1 data_source_required quarantine/reset operations (design
 * 2026-12-15-s1-data-source-required-gate-design D-5/D-7/D-8, DEC-20261215-06).
 *
 * Shared by the pipeline (runtime failure) and the one-time cleanup script
 * (scripts/co-newbiz/reset-ungrounded-s1.ts). Versions are NEVER deleted —
 * ungrounded rows are quarantined via the additive invalidated_* columns and
 * grounded rows keep working. All classification delegates to the pure
 * classifyStoredVersionGrounding predicate in s1-grounding.ts.
 */
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../db/lib/access-control.ts";
import {
  classifyStoredVersionGrounding,
  DATA_SOURCE_REQUIRED_CODE,
  dataSourceRequiredErrorMessage,
} from "./s1-grounding.ts";

export const DATA_SOURCE_REQUIRED_RESET_ACTION = "market_sizing_analysis.data_source_required_reset";

export type DataSourceResetBranch = "data_source_required" | "keep_latest_grounded" | "quarantined_history_only";

export interface ClassifiedVersionRow {
  id: string;
  version_no: number;
  payload: string;
  grounded: boolean;
  reason?: string;
}

export interface AnalysisQuarantineInventory {
  analysisId: string;
  industryId: string;
  status: string;
  currentStep: number;
  completedAt: string | null;
  errorMessage: string | null;
  rerunInProgress: number;
  marketGeography: string | null;
  activeVersions: ClassifiedVersionRow[];
  ungrounded: ClassifiedVersionRow[];
  grounded: ClassifiedVersionRow[];
  latestActiveWasUngrounded: boolean;
  latestGroundedVersionNo: number | null;
  invalidatedCount: number;
}

interface AnalysisRow {
  id: string;
  industry_id: string;
  status: string;
  current_step: number;
  completed_at: string | null;
  error_message: string | null;
  rerun_in_progress: number;
  market_geography: string | null;
}

interface VersionRow {
  id: string;
  version_no: number;
  payload: string;
}

export function inspectAnalysisQuarantine(db: Database, analysisId: string): AnalysisQuarantineInventory | null {
  const a = db
    .query(
      `SELECT id, industry_id, status, current_step, completed_at, error_message, rerun_in_progress, market_geography
       FROM market_sizing_analysis WHERE id = ?`,
    )
    .get(analysisId) as AnalysisRow | null;
  if (!a) return null;
  const rows = db
    .query(
      `SELECT id, version_no, payload FROM market_sizing_version
       WHERE analysis_id = ? AND invalidated_at IS NULL
       ORDER BY version_no DESC, created_at DESC, id DESC`,
    )
    .all(analysisId) as VersionRow[];
  const classified: ClassifiedVersionRow[] = rows.map((r) => {
    const c = classifyStoredVersionGrounding(r.payload);
    return { id: r.id, version_no: r.version_no, payload: r.payload, grounded: c.grounded, reason: c.reason };
  });
  const ungrounded = classified.filter((r) => !r.grounded);
  const grounded = classified.filter((r) => r.grounded);
  const invalidatedCount = (
    db
      .query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ? AND invalidated_at IS NOT NULL")
      .get(analysisId) as { n: number }
  ).n;
  const latestGroundedVersionNo = grounded.length > 0 ? Math.max(...grounded.map((r) => r.version_no)) : null;
  return {
    analysisId: a.id,
    industryId: a.industry_id,
    status: a.status,
    currentStep: a.current_step,
    completedAt: a.completed_at,
    errorMessage: a.error_message,
    rerunInProgress: a.rerun_in_progress,
    marketGeography: a.market_geography,
    activeVersions: classified,
    ungrounded,
    grounded,
    latestActiveWasUngrounded: classified.length > 0 && classified[0].grounded === false,
    latestGroundedVersionNo,
    invalidatedCount,
  };
}

function errorMessageFor(inv: AnalysisQuarantineInventory): string {
  return dataSourceRequiredErrorMessage(inv.marketGeography === "domestic" ? "domestic" : "global");
}

function quarantineRows(
  db: Database,
  rows: ReadonlyArray<ClassifiedVersionRow>,
  invalidatedBy: string,
  now: string,
): number {
  let changed = 0;
  for (const r of rows) {
    const res = db.run(
      `UPDATE market_sizing_version
       SET invalidated_at = ?, invalidated_reason = ?, invalidated_by = ?
       WHERE id = ? AND invalidated_at IS NULL`,
      [now, r.reason ?? "ungrounded_source", invalidatedBy, r.id],
    );
    changed += Number(res.changes);
  }
  return changed;
}

export interface RuntimeResetResult {
  analysisId: string;
  branch: DataSourceResetBranch;
  errorMessage: string;
  quarantined: number;
  groundedRemaining: number;
  latestGroundedVersionNo: number | null;
  statusChanged: boolean;
  auditWritten: boolean;
}

/**
 * D-5 runtime reset on a data_source_required failure. Quarantines ungrounded
 * versions (no deletion); keeps completed status on the latest grounded version
 * with the needs-data notice when any grounded version remains, otherwise resets
 * to status='data_source_required' current_step=0 completed_at=NULL
 * rerun_in_progress=0. A protected rerun failure keeps status/completed_at and
 * only updates error_message / clears rerun_in_progress (D-5.4).
 */
export function applyRuntimeDataSourceRequiredReset(
  db: Database,
  input: {
    analysisId: string;
    invalidatedBy: string;
    now: string;
    startedProtectedRerun: boolean;
  },
): RuntimeResetResult | null {
  return db.transaction(() => {
    const inv = inspectAnalysisQuarantine(db, input.analysisId);
    if (!inv) return null;
    const message = errorMessageFor(inv);
    const branch: DataSourceResetBranch = inv.grounded.length > 0 ? "keep_latest_grounded" : "data_source_required";

    let newStatus = inv.status;
    let newStep = inv.currentStep;
    let newCompletedAt = inv.completedAt;
    let newRerunInProgress = inv.rerunInProgress;
    if (input.startedProtectedRerun) {
      // Keep status/completed_at (D-5.4); error_message, progress and rerun lock only.
      newRerunInProgress = 0;
      newStep = 0;
      db.run(
        "UPDATE market_sizing_analysis SET rerun_in_progress = 0, current_step = 0, error_message = ? WHERE id = ?",
        [message, inv.analysisId],
      );
    } else if (inv.grounded.length > 0) {
      newStatus = "completed";
      newStep = 0;
      newRerunInProgress = 0;
      db.run(
        `UPDATE market_sizing_analysis
         SET status = 'completed', current_step = 0, rerun_in_progress = 0, error_message = ?
         WHERE id = ?`,
        [message, inv.analysisId],
      );
    } else {
      newStatus = DATA_SOURCE_REQUIRED_CODE;
      newStep = 0;
      newCompletedAt = null;
      newRerunInProgress = 0;
      db.run(
        `UPDATE market_sizing_analysis
         SET status = ?, current_step = 0, completed_at = NULL, rerun_in_progress = 0, error_message = ?
         WHERE id = ?`,
        [DATA_SOURCE_REQUIRED_CODE, message, inv.analysisId],
      );
    }
    const quarantined = quarantineRows(db, inv.ungrounded, input.invalidatedBy, input.now);
    const statusChanged = newStatus !== inv.status;
    const changed =
      quarantined > 0 ||
      statusChanged ||
      inv.errorMessage !== message ||
      inv.currentStep !== newStep ||
      inv.completedAt !== newCompletedAt ||
      inv.rerunInProgress !== newRerunInProgress;
    let auditWritten = false;
    if (changed) {
      appendAudit(db, {
        actor: input.invalidatedBy,
        action: DATA_SOURCE_REQUIRED_RESET_ACTION,
        target: `${inv.analysisId}#${branch}`,
        now: input.now,
      });
      auditWritten = true;
    }
    return {
      analysisId: inv.analysisId,
      branch,
      errorMessage: message,
      quarantined,
      groundedRemaining: inv.grounded.length,
      latestGroundedVersionNo: inv.latestGroundedVersionNo,
      statusChanged,
      auditWritten,
    };
  })();
}

/** D-8 cleanup branch selection for an analysis that has ungrounded active versions. */
export function classifyCleanupBranch(inv: AnalysisQuarantineInventory): DataSourceResetBranch {
  if (inv.grounded.length === 0) return "data_source_required";
  if (inv.latestActiveWasUngrounded) return "keep_latest_grounded";
  return "quarantined_history_only";
}

export interface CleanupAnalysisResult {
  analysisId: string;
  industryId: string;
  branch: DataSourceResetBranch | null;
  changed: boolean;
  quarantinedVersions: Array<{ id: string; version_no: number; reason: string }>;
  groundedRemaining: number;
  latestGroundedVersionNo: number | null;
  previousStatus: string;
  newStatus: string;
}

/**
 * D-8 cleanup branch for one analysis. With apply=false nothing is written
 * (dry-run). Idempotent: an analysis with no active ungrounded versions yields
 * changed=false, branch=null and writes no audit.
 */
export function applyCleanupQuarantineAnalysis(
  db: Database,
  input: { analysisId: string; invalidatedBy: string; now: string; apply: boolean },
): CleanupAnalysisResult | null {
  const run = () => {
    const inv = inspectAnalysisQuarantine(db, input.analysisId);
    if (!inv) return null;
    if (inv.ungrounded.length === 0) {
      return {
        analysisId: inv.analysisId,
        industryId: inv.industryId,
        branch: null,
        changed: false,
        quarantinedVersions: [],
        groundedRemaining: inv.grounded.length,
        latestGroundedVersionNo: inv.latestGroundedVersionNo,
        previousStatus: inv.status,
        newStatus: inv.status,
      } satisfies CleanupAnalysisResult;
    }
    const branch = classifyCleanupBranch(inv);
    const quarantinedVersions = inv.ungrounded.map((r) => ({
      id: r.id,
      version_no: r.version_no,
      reason: r.reason ?? "ungrounded_source",
    }));
    if (!input.apply) {
      return {
        analysisId: inv.analysisId,
        industryId: inv.industryId,
        branch,
        changed: false,
        quarantinedVersions,
        groundedRemaining: inv.grounded.length,
        latestGroundedVersionNo: inv.latestGroundedVersionNo,
        previousStatus: inv.status,
        newStatus:
          branch === "data_source_required"
            ? DATA_SOURCE_REQUIRED_CODE
            : branch === "keep_latest_grounded"
              ? "completed"
              : inv.status,
      } satisfies CleanupAnalysisResult;
    }
    const message = errorMessageFor(inv);
    quarantineRows(db, inv.ungrounded, input.invalidatedBy, input.now);
    let newStatus = inv.status;
    if (branch === "data_source_required") {
      newStatus = DATA_SOURCE_REQUIRED_CODE;
      db.run(
        `UPDATE market_sizing_analysis
         SET status = ?, current_step = 0, completed_at = NULL, rerun_in_progress = 0, error_message = ?
         WHERE id = ?`,
        [DATA_SOURCE_REQUIRED_CODE, message, inv.analysisId],
      );
    } else if (branch === "keep_latest_grounded") {
      newStatus = "completed";
      db.run(
        `UPDATE market_sizing_analysis
         SET status = 'completed', current_step = 0, rerun_in_progress = 0, error_message = ?
         WHERE id = ?`,
        [message, inv.analysisId],
      );
    }
    appendAudit(db, {
      actor: input.invalidatedBy,
      action: DATA_SOURCE_REQUIRED_RESET_ACTION,
      target: `${inv.analysisId}#${branch}`,
      now: input.now,
    });
    return {
      analysisId: inv.analysisId,
      industryId: inv.industryId,
      branch,
      changed: true,
      quarantinedVersions,
      groundedRemaining: inv.grounded.length,
      latestGroundedVersionNo: inv.latestGroundedVersionNo,
      previousStatus: inv.status,
      newStatus,
    } satisfies CleanupAnalysisResult;
  };
  // Caller owns the transaction (the cleanup script wraps the whole apply in one).
  return run();
}
