#!/usr/bin/env bun
// @version 1.0.0
/**
 * One-time cleanup of the legacy "0 means not stated" CAGR sentinel on
 * market_external_reference (design 2026-12-15-s1-external-cagr-null-precision-design
 * D-4, ADR-0228).
 *
 *   bun scripts/co-newbiz/backfill-external-cagr-null.ts [--dry-run] [--apply] [--json]
 *       [--db-path <path>] [--backup-dir <dir>]   (--apply REQUIRES both)
 *   bun scripts/co-newbiz/backfill-external-cagr-null.ts --rollback <manifest.json> [--apply] [--db-path <path>]
 *
 * - Default is dry-run (no writes; may use the default DB path). Only --apply writes, and
 *   --apply (also with --rollback) REQUIRES explicit --db-path and --backup-dir (no defaults, so a
 *   wrong working directory or container can never silently pick another database or lose the
 *   backup); both are resolved to absolute paths and printed. In Docker pass --backup-dir /backups.
 * - Candidates: external_cagr_pct = 0 AND captured_from <> 'user' (pipeline-saved
 *   web_research / llm_prior rows whose missing CAGR was stored as 0). Rows with
 *   captured_from = 'user' are NEVER read as candidates or modified. Superseded rows
 *   are included (history is cleaned too; no row is deleted).
 * - The stored value becomes NULL ("not stated"). An implied CAGR (from base/target
 *   sizes) is computed at read time and is NEVER written here as a stated value; the
 *   report only counts how many rows will have one.
 * - Preconditions: migration 0224 applied (external_cagr_pct nullable).
 * - --apply first takes a backup (scripts/co-newbiz/backup.ts, ADR-0014), writes a
 *   rollback manifest with every prior value next to it, then updates in ONE transaction
 *   and appends ONE audit_log row (market_external_reference.cagr_backfill_null).
 * - Idempotent: a re-run finds no 0-valued non-user rows, so it writes no backup,
 *   manifest or audit and reports changed: 0.
 * - Reversible: --rollback <manifest> restores each prior value only where the row is
 *   still NULL and not a user row (dry-run by default, --apply to write, one audit row).
 *   The pre-apply backup restore (scripts/co-newbiz/restore.ts) remains the full path.
 */
import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { getDb } from "../../db/client.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import { effectiveReferenceCagr } from "../../app/web-next/lib/market-calibration.ts";
import { runBackup } from "./backup.ts";

export const SCRIPT_VERSION = "1.0.0";
export const BACKFILL_ACTOR = "script:backfill-external-cagr-null";
export const AUDIT_ACTION_BACKFILL = "market_external_reference.cagr_backfill_null";
export const AUDIT_ACTION_ROLLBACK = "market_external_reference.cagr_backfill_rollback";

export interface BackfillOptions {
  apply: boolean;
  json?: boolean;
  dbPath?: string;
  backupDir?: string;
  rollbackManifest?: string;
  now?: string;
}

export interface BackfillRowReport {
  id: string;
  industry_id: string;
  captured_from: string;
  active: boolean;
  prior_external_cagr_pct: number;
  /** Whether a read-time implied CAGR exists after the backfill (informational only). */
  implied_available: boolean;
}

export interface BackfillManifest {
  script: string;
  script_version: string;
  applied_at: string;
  db_path: string | null;
  backup_file: string | null;
  rows: Array<{ id: string; prior_external_cagr_pct: number }>;
}

export interface BackfillReport {
  script: string;
  script_version: string;
  mode: "dry-run" | "apply" | "rollback-dry-run" | "rollback-apply";
  db_path: string | null;
  changed: number;
  would_change: number;
  counts: {
    rows_total: number;
    user_rows_total: number;
    user_rows_untouched: number;
    candidates: number;
    candidates_active: number;
    candidates_superseded: number;
    implied_available: number;
    no_cagr_basis: number;
  };
  rows: BackfillRowReport[];
  backup_file: string | null;
  manifest_file: string | null;
  audits_written: number;
}

export class BackfillPreconditionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackfillPreconditionError";
  }
}

function checkPreconditions(db: Database): void {
  const cols = db.query("PRAGMA table_info(market_external_reference)").all() as Array<{
    name: string;
    notnull: number;
  }>;
  const col = cols.find((c) => c.name === "external_cagr_pct");
  if (!col) throw new BackfillPreconditionError("market_external_reference.external_cagr_pct is missing");
  if (col.notnull !== 0) {
    throw new BackfillPreconditionError(
      "migration 0224 is not applied: market_external_reference.external_cagr_pct is still NOT NULL",
    );
  }
}

interface CandidateRow {
  id: string;
  industry_id: string;
  captured_from: string;
  superseded_at: string | null;
  external_cagr_pct: number;
  external_size_b: number | null;
  base_year: number | null;
  base_size_b: number | null;
  target_year: number;
}

function selectCandidates(db: Database): CandidateRow[] {
  return db
    .query(
      `SELECT id, industry_id, captured_from, superseded_at, external_cagr_pct, external_size_b, base_year, base_size_b, target_year
       FROM market_external_reference
       WHERE external_cagr_pct = 0 AND captured_from <> 'user'
       ORDER BY created_at, id`,
    )
    .all() as CandidateRow[];
}

function baseCounts(db: Database): Pick<BackfillReport["counts"], "rows_total" | "user_rows_total"> {
  const total = (db.query("SELECT COUNT(*) AS n FROM market_external_reference").get() as { n: number }).n;
  const user = (
    db.query("SELECT COUNT(*) AS n FROM market_external_reference WHERE captured_from = 'user'").get() as { n: number }
  ).n;
  return { rows_total: total, user_rows_total: user };
}

function userSnapshot(db: Database): string {
  const rows = db
    .query("SELECT id, external_cagr_pct FROM market_external_reference WHERE captured_from = 'user' ORDER BY id")
    .all() as Array<{ id: string; external_cagr_pct: number | null }>;
  return JSON.stringify(rows);
}

export function runBackfillExternalCagrNull(db: Database, opts: BackfillOptions): BackfillReport {
  const now = opts.now ?? new Date().toISOString();
  checkPreconditions(db);

  const candidates = selectCandidates(db);
  const rows: BackfillRowReport[] = candidates.map((c) => ({
    id: c.id,
    industry_id: c.industry_id,
    captured_from: c.captured_from,
    active: c.superseded_at === null,
    prior_external_cagr_pct: c.external_cagr_pct,
    // Evaluate as if the stored value were already NULL: only the sizes can supply an implied CAGR.
    implied_available: effectiveReferenceCagr({ ...c, external_cagr_pct: null }).basis === "implied",
  }));
  const impliedAvailable = rows.filter((r) => r.implied_available).length;

  let backupFile: string | null = null;
  let manifestFile: string | null = null;
  let changed = 0;
  let auditsWritten = 0;
  const userBefore = userSnapshot(db);

  if (opts.apply && candidates.length > 0) {
    const backup = runBackup(opts.dbPath, opts.backupDir);
    backupFile = backup.backupFile;
    const manifest: BackfillManifest = {
      script: "backfill-external-cagr-null.ts",
      script_version: SCRIPT_VERSION,
      applied_at: now,
      db_path: opts.dbPath ?? null,
      backup_file: backupFile,
      rows: candidates.map((c) => ({ id: c.id, prior_external_cagr_pct: c.external_cagr_pct })),
    };
    manifestFile = `${backupFile}.external-cagr-backfill.manifest.json`;
    mkdirSync(dirname(manifestFile), { recursive: true });
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));

    db.transaction(() => {
      for (const c of candidates) {
        // The guard repeats the candidate predicate so a concurrent edit is never overwritten.
        const res = db.run(
          "UPDATE market_external_reference SET external_cagr_pct = NULL WHERE id = ? AND external_cagr_pct = 0 AND captured_from <> 'user'",
          [c.id],
        );
        changed += res.changes;
      }
      if (changed > 0) {
        appendAudit(db, {
          actor: BACKFILL_ACTOR,
          action: AUDIT_ACTION_BACKFILL,
          target: `rows=${changed};manifest=${manifestFile}`,
          now,
        });
        auditsWritten = 1;
      }
    })();
  }

  const userAfter = userSnapshot(db);
  if (userBefore !== userAfter) {
    throw new Error("backfill modified a captured_from='user' row — aborting (this must never happen)");
  }

  const base = baseCounts(db);
  return {
    script: "backfill-external-cagr-null.ts",
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "apply" : "dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: candidates.length,
    counts: {
      ...base,
      user_rows_untouched: base.user_rows_total,
      candidates: candidates.length,
      candidates_active: rows.filter((r) => r.active).length,
      candidates_superseded: rows.filter((r) => !r.active).length,
      implied_available: impliedAvailable,
      no_cagr_basis: candidates.length - impliedAvailable,
    },
    rows,
    backup_file: backupFile,
    manifest_file: manifestFile,
    audits_written: auditsWritten,
  };
}

export function runRollbackExternalCagrBackfill(
  db: Database,
  manifestPath: string,
  opts: Pick<BackfillOptions, "apply" | "dbPath" | "now">,
): BackfillReport {
  const now = opts.now ?? new Date().toISOString();
  checkPreconditions(db);
  if (!existsSync(manifestPath)) throw new Error(`rollback manifest not found: ${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as BackfillManifest;
  if (manifest.script !== "backfill-external-cagr-null.ts" || !Array.isArray(manifest.rows)) {
    throw new Error("not a backfill-external-cagr-null manifest");
  }
  // Restorable = the row still exists, is still NULL and is not a user row.
  const restorable = manifest.rows.filter((r) => {
    const row = db
      .query("SELECT external_cagr_pct, captured_from FROM market_external_reference WHERE id = ?")
      .get(r.id) as { external_cagr_pct: number | null; captured_from: string } | undefined;
    return !!row && row.external_cagr_pct === null && row.captured_from !== "user";
  });
  let changed = 0;
  let auditsWritten = 0;
  if (opts.apply && restorable.length > 0) {
    db.transaction(() => {
      for (const r of restorable) {
        const res = db.run(
          "UPDATE market_external_reference SET external_cagr_pct = ? WHERE id = ? AND external_cagr_pct IS NULL AND captured_from <> 'user'",
          [r.prior_external_cagr_pct, r.id],
        );
        changed += res.changes;
      }
      if (changed > 0) {
        appendAudit(db, {
          actor: BACKFILL_ACTOR,
          action: AUDIT_ACTION_ROLLBACK,
          target: `rows=${changed};manifest=${manifestPath}`,
          now,
        });
        auditsWritten = 1;
      }
    })();
  }
  const base = baseCounts(db);
  return {
    script: "backfill-external-cagr-null.ts",
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "rollback-apply" : "rollback-dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: restorable.length,
    counts: {
      ...base,
      user_rows_untouched: base.user_rows_total,
      candidates: manifest.rows.length,
      candidates_active: 0,
      candidates_superseded: 0,
      implied_available: 0,
      no_cagr_basis: 0,
    },
    rows: [],
    backup_file: manifest.backup_file,
    manifest_file: manifestPath,
    audits_written: auditsWritten,
  };
}

function parseArgs(argv: string[]): BackfillOptions & { help?: boolean } {
  const opts: BackfillOptions & { help?: boolean } = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") opts.apply = true;
    else if (a === "--dry-run") opts.apply = false;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--db-path") {
      opts.dbPath = argv[++i];
      if (!opts.dbPath) throw new Error("--db-path requires a path");
    } else if (a === "--backup-dir") {
      opts.backupDir = argv[++i];
      if (!opts.backupDir) throw new Error("--backup-dir requires a path");
    } else if (a === "--rollback") {
      opts.rollbackManifest = argv[++i];
      if (!opts.rollbackManifest) throw new Error("--rollback requires a manifest path");
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function printUsage(): void {
  console.log(
    "Usage: bun scripts/co-newbiz/backfill-external-cagr-null.ts [--dry-run] [--apply] [--json] [--db-path <path>] [--backup-dir <dir>]\n" +
      "       bun scripts/co-newbiz/backfill-external-cagr-null.ts --rollback <manifest.json> [--apply] [--db-path <path>]",
  );
}

export function printHumanReport(report: BackfillReport): void {
  const c = report.counts;
  console.log(
    `[backfill-external-cagr-null] mode=${report.mode} changed=${report.changed} would_change=${report.would_change}`,
  );
  console.log(
    `  rows=${c.rows_total} user_rows=${c.user_rows_total} (untouched) candidates=${c.candidates} ` +
      `(active=${c.candidates_active} superseded=${c.candidates_superseded}) ` +
      `implied_available=${c.implied_available} no_cagr_basis=${c.no_cagr_basis}`,
  );
  for (const r of report.rows) {
    console.log(
      `  - ${r.id} (${r.industry_id}) ${r.captured_from} ${r.active ? "active" : "superseded"} ` +
        `0 -> NULL implied=${r.implied_available ? "yes" : "no"}`,
    );
  }
  if (report.backup_file) console.log(`  backup: ${report.backup_file}`);
  if (report.manifest_file) console.log(`  manifest: ${report.manifest_file}`);
  if (report.mode === "dry-run" || report.mode === "rollback-dry-run") {
    console.log(
      report.mode === "rollback-dry-run"
        ? "  dry-run — no rows were written. Re-run with --apply, --db-path and --backup-dir to restore the recorded values; no new backup is taken for a rollback, so use the pre-apply backup for a full restore."
        : "  dry-run — no rows were written. Re-run with --apply, --db-path and --backup-dir to apply (a backup is taken first).",
    );
  }
}

if (import.meta.main) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printUsage();
      process.exit(0);
    }
    if (opts.apply) {
      // Writes need an explicit target: no default DB path and no default backup dir.
      const missing = [!opts.dbPath && "--db-path", !opts.backupDir && "--backup-dir"].filter(Boolean);
      if (missing.length > 0) {
        console.error(
          `[backfill-external-cagr-null] --apply requires explicit ${missing.join(" and ")} (no defaults for writes; in Docker use --backup-dir /backups).`,
        );
        process.exit(2);
      }
      opts.dbPath = resolve(opts.dbPath as string);
      opts.backupDir = resolve(opts.backupDir as string);
      console.log(`[backfill-external-cagr-null] db-path=${opts.dbPath}`);
      console.log(`[backfill-external-cagr-null] backup-dir=${opts.backupDir}`);
    } else if (opts.dbPath) {
      opts.dbPath = resolve(opts.dbPath);
    }
    const db = getDb(opts.dbPath);
    const report = opts.rollbackManifest
      ? runRollbackExternalCagrBackfill(db, opts.rollbackManifest, opts)
      : runBackfillExternalCagrNull(db, opts);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
  } catch (err) {
    console.error(`[backfill-external-cagr-null] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
