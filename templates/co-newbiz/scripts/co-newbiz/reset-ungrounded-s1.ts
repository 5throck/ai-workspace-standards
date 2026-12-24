#!/usr/bin/env bun
// @version 1.0.0
/**
 * One-time cleanup for S1 externally ungrounded versions (design
 * 2026-12-15-s1-data-source-required-gate-design D-5/D-7/D-8, DEC-20261215-06).
 *
 *   bun scripts/co-newbiz/reset-ungrounded-s1.ts [--dry-run] [--apply] [--json] [--db-path <path>]
 *
 * - Default is dry-run (no writes). Only --apply writes.
 * - Preconditions: migration 0220 applied (quarantine columns + status CHECK);
 *   no active analysis (status in_progress/pending or rerun_in_progress=1).
 * - Single transaction: classify active versions with the shared D-7 predicate
 *   classifyStoredVersionGrounding, quarantine ungrounded rows via
 *   invalidated_at/reason/by (never delete), apply the per-analysis D-5 branch
 *   (data_source_required reset / keep latest grounded with needs-data notice /
 *   quarantine history only), and write one audit
 *   market_sizing_analysis.data_source_required_reset per changed analysis.
 * - Idempotent: a re-run with no newly quarantined rows writes no audit and
 *   reports changed: 0.
 * - Rollback: --apply is not automatically reversible; restore the pre-apply DB
 *   backup (scripts/co-newbiz/restore.ts, ADR-0014). Schema rollback is the
 *   0220 ROLLBACK-SQL block. Quarantine-only reversal is manual SQL (set
 *   invalidated_* back to NULL) plus manual analysis status/error_message
 *   restoration.
 */
import type { Database } from "bun:sqlite";
import { getDb } from "../../db/client.ts";
import {
  applyCleanupQuarantineAnalysis,
  classifyCleanupBranch,
  inspectAnalysisQuarantine,
  type CleanupAnalysisResult,
  type DataSourceResetBranch,
} from "../../app/web-next/lib/s1-quarantine.ts";
import { DATA_SOURCE_REQUIRED_CODE } from "../../app/web-next/lib/s1-grounding.ts";

export const SCRIPT_VERSION = "1.0.0";
export const INVALIDATED_BY = "script:reset-ungrounded-s1";

export interface ResetUngroundedOptions {
  apply: boolean;
  json?: boolean;
  now?: string;
  dbPath?: string;
}

export interface ResetUngroundedAnalysisReport {
  analysisId: string;
  industryId: string;
  branch: DataSourceResetBranch;
  changed: boolean;
  ungroundedVersionIds: string[];
  ungroundedVersionNos: number[];
  groundedRemaining: number;
  latestGroundedVersionNo: number | null;
  previousStatus: string;
  newStatus: string;
}

export interface ResetUngroundedReport {
  script: string;
  script_version: string;
  mode: "dry-run" | "apply";
  db_path: string | null;
  changed: number;
  would_change: number;
  counts: {
    analyses_scanned: number;
    versions_scanned: number;
    ungrounded_versions: number;
    analyses_with_ungrounded: number;
    latest_ungrounded_analyses: number;
    reset_data_source_required: number;
    keep_latest_grounded: number;
    quarantined_history_only: number;
  };
  state: {
    invalidated_versions_total: number;
    data_source_required_analyses: number;
    completed_needs_data_analyses: number;
    active_llm_prior_primaries: number;
  };
  analyses: ResetUngroundedAnalysisReport[];
  audits_written: number;
  active_blocked?: Array<{ id: string; status: string; rerun_in_progress: number }>;
}

export class ResetUngroundedPreconditionError extends Error {
  constructor(
    message: string,
    readonly code: "migration_missing" | "active_analysis",
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ResetUngroundedPreconditionError";
  }
}

function tableColumns(db: Database, table: string): string[] {
  return (db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
}

export function checkResetPreconditions(db: Database): void {
  const versionCols = tableColumns(db, "market_sizing_version");
  for (const col of ["invalidated_at", "invalidated_reason", "invalidated_by"]) {
    if (!versionCols.includes(col)) {
      throw new ResetUngroundedPreconditionError(
        `migration 0220 is not applied: market_sizing_version.${col} is missing`,
        "migration_missing",
      );
    }
  }
  const analysisSql = (
    db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'market_sizing_analysis'").get() as
      | { sql: string }
      | undefined
  )?.sql;
  if (!analysisSql || !analysisSql.includes(DATA_SOURCE_REQUIRED_CODE)) {
    throw new ResetUngroundedPreconditionError(
      "migration 0220 is not applied: market_sizing_analysis.status CHECK lacks data_source_required",
      "migration_missing",
    );
  }
  const active = db
    .query(
      `SELECT id, status, rerun_in_progress FROM market_sizing_analysis
       WHERE status IN ('in_progress', 'pending') OR rerun_in_progress = 1
       ORDER BY id`,
    )
    .all() as Array<{ id: string; status: string; rerun_in_progress: number }>;
  if (active.length > 0) {
    throw new ResetUngroundedPreconditionError(
      `active analysis run(s) exist (${active.length}) — wait until the queue/pipeline is idle before running the cleanup`,
      "active_analysis",
      active,
    );
  }
}

function stateCounts(db: Database): ResetUngroundedReport["state"] {
  const invalidated = (
    db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE invalidated_at IS NOT NULL").get() as { n: number }
  ).n;
  const dsr = (
    db.query("SELECT COUNT(*) AS n FROM market_sizing_analysis WHERE status = ?").get(DATA_SOURCE_REQUIRED_CODE) as {
      n: number;
    }
  ).n;
  const needsData = (
    db
      .query(
        "SELECT COUNT(*) AS n FROM market_sizing_analysis WHERE status = 'completed' AND error_message LIKE '%data_source_required%'",
      )
      .get() as { n: number }
  ).n;
  const llmPrior = (
    db
      .query(
        `SELECT COUNT(*) AS n FROM market_sizing_version
       WHERE invalidated_at IS NULL
         AND json_extract(payload, '$.matrix.primarySource.raw.sourceType') = 'llm_prior'`,
      )
      .get() as { n: number }
  ).n;
  return {
    invalidated_versions_total: invalidated,
    data_source_required_analyses: dsr,
    completed_needs_data_analyses: needsData,
    active_llm_prior_primaries: llmPrior,
  };
}

export function runResetUngroundedS1(db: Database, opts: ResetUngroundedOptions): ResetUngroundedReport {
  const now = opts.now ?? new Date().toISOString();
  checkResetPreconditions(db);

  const analyses = db.query("SELECT id FROM market_sizing_analysis ORDER BY created_at, id").all() as Array<{
    id: string;
  }>;
  const versionsScanned = (db.query("SELECT COUNT(*) AS n FROM market_sizing_version").get() as { n: number }).n;

  const pending = analyses.map((a) => {
    const inv = inspectAnalysisQuarantine(db, a.id);
    return { id: a.id, inv };
  });

  let ungroundedTotal = 0;
  let analysesWithUngrounded = 0;
  let latestUngrounded = 0;
  let resetCount = 0;
  let keepCount = 0;
  let historyCount = 0;

  for (const { inv } of pending) {
    if (!inv || inv.ungrounded.length === 0) continue;
    ungroundedTotal += inv.ungrounded.length;
    analysesWithUngrounded++;
    if (inv.latestActiveWasUngrounded) latestUngrounded++;
    const branch = classifyCleanupBranch(inv);
    if (branch === "data_source_required") resetCount++;
    else if (branch === "keep_latest_grounded") keepCount++;
    else historyCount++;
  }

  let results: Array<CleanupAnalysisResult | null> = [];
  let auditsWritten = 0;
  if (opts.apply) {
    results = db.transaction(() =>
      pending.map(({ id }) => {
        const res = applyCleanupQuarantineAnalysis(db, {
          analysisId: id,
          invalidatedBy: INVALIDATED_BY,
          now,
          apply: true,
        });
        return res;
      }),
    )();
    auditsWritten = results.filter((r) => r?.changed).length;
  } else {
    results = pending.map(({ id }) =>
      applyCleanupQuarantineAnalysis(db, { analysisId: id, invalidatedBy: INVALIDATED_BY, now, apply: false }),
    );
  }

  const affected: ResetUngroundedAnalysisReport[] = [];
  let changed = 0;
  let wouldChange = 0;
  for (const r of results) {
    if (!r || !r.branch) continue;
    if (opts.apply ? r.changed : true) wouldChange++;
    if (r.changed) changed++;
    affected.push({
      analysisId: r.analysisId,
      industryId: r.industryId,
      branch: r.branch,
      changed: r.changed,
      ungroundedVersionIds: r.quarantinedVersions.map((v) => v.id),
      ungroundedVersionNos: r.quarantinedVersions.map((v) => v.version_no),
      groundedRemaining: r.groundedRemaining,
      latestGroundedVersionNo: r.latestGroundedVersionNo,
      previousStatus: r.previousStatus,
      newStatus: r.newStatus,
    });
  }

  return {
    script: "reset-ungrounded-s1.ts",
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "apply" : "dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: wouldChange,
    counts: {
      analyses_scanned: analyses.length,
      versions_scanned: versionsScanned,
      ungrounded_versions: ungroundedTotal,
      analyses_with_ungrounded: analysesWithUngrounded,
      latest_ungrounded_analyses: latestUngrounded,
      reset_data_source_required: resetCount,
      keep_latest_grounded: keepCount,
      quarantined_history_only: historyCount,
    },
    state: stateCounts(db),
    analyses: affected,
    audits_written: auditsWritten,
  };
}

function parseArgs(argv: string[]): ResetUngroundedOptions & { help?: boolean } {
  const opts: ResetUngroundedOptions & { help?: boolean } = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") opts.apply = true;
    else if (a === "--dry-run") opts.apply = false;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--db-path") {
      opts.dbPath = argv[++i];
      if (!opts.dbPath) throw new Error("--db-path requires a path");
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function printUsage(): void {
  console.log("Usage: bun scripts/co-newbiz/reset-ungrounded-s1.ts [--dry-run] [--apply] [--json] [--db-path <path>]");
}

export function printHumanReport(report: ResetUngroundedReport): void {
  const c = report.counts;
  console.log(
    `[reset-ungrounded-s1] mode=${report.mode} changed=${report.changed} would_change=${report.would_change}`,
  );
  console.log(
    `  analyses=${c.analyses_scanned} versions=${c.versions_scanned} ungrounded_versions=${c.ungrounded_versions} ` +
      `analyses_with_ungrounded=${c.analyses_with_ungrounded} latest_ungrounded=${c.latest_ungrounded_analyses}`,
  );
  console.log(
    `  branches: data_source_required=${c.reset_data_source_required} keep_latest_grounded=${c.keep_latest_grounded} ` +
      `quarantined_history_only=${c.quarantined_history_only}`,
  );
  for (const a of report.analyses) {
    console.log(
      `  - ${a.analysisId} (${a.industryId}) ${a.branch} v[${a.ungroundedVersionNos.join(",")}] ` +
        `grounded_remaining=${a.groundedRemaining} latest_grounded=${a.latestGroundedVersionNo ?? "-"} ` +
        `${a.previousStatus}->${a.newStatus}${report.mode === "apply" ? "" : " (dry-run)"}`,
    );
  }
  console.log(
    `  state: invalidated_versions=${report.state.invalidated_versions_total} ` +
      `data_source_required=${report.state.data_source_required_analyses} ` +
      `completed_needs_data=${report.state.completed_needs_data_analyses} ` +
      `active_llm_prior_primaries=${report.state.active_llm_prior_primaries} audits=${report.audits_written}`,
  );
  if (report.mode !== "apply") {
    console.log("  dry-run — no rows were written. Re-run with --apply to apply (backup first).");
  }
}

if (import.meta.main) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printUsage();
      process.exit(0);
    }
    const db = getDb(opts.dbPath);
    const report = runResetUngroundedS1(db, opts);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
  } catch (err) {
    if (err instanceof ResetUngroundedPreconditionError) {
      console.error(`[reset-ungrounded-s1] precondition failed (${err.code}): ${err.message}`);
      if (err.details) console.error(JSON.stringify(err.details));
      process.exit(1);
    }
    console.error(`[reset-ungrounded-s1] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
