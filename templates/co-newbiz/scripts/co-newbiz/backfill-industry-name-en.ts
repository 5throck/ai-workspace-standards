#!/usr/bin/env bun
// @version 1.0.0
/**
 * One-time backfill of English industry names (design 2026-12-15-industry-name-en-auto, ADR-0229).
 *
 *   bun scripts/co-newbiz/backfill-industry-name-en.ts [--dry-run] [--suggest] [--apply] [--json]
 *       [--db-path <path>] [--backup-dir <dir>]   (--apply REQUIRES both)
 *   bun scripts/co-newbiz/backfill-industry-name-en.ts --rollback <manifest.json> [--apply] [--db-path <path>]
 *
 * - Candidates: md_industry rows whose name_en contains Hangul (legacy creation copied name_ko into
 *   name_en, and the S1 query builder skips a Hangul English name). A name_en without Hangul is
 *   treated as human-set and is NEVER read as a candidate or modified.
 * - Default is dry-run: it only LISTS the candidates (no LLM call, no writes; may use the default DB
 *   path). Add --suggest to also ask the LLM for the English name each row would receive; still no writes.
 * - --apply asks the LLM for every candidate, then writes only validated suggestions. --apply (also with
 *   --rollback) REQUIRES explicit --db-path and --backup-dir (no defaults, so a wrong working directory
 *   can never pick another database or lose the backup); both are resolved to absolute paths and printed.
 * - --apply first takes a backup (scripts/co-newbiz/backup.ts, ADR-0014), writes a rollback manifest with
 *   every prior value, then updates in ONE transaction, appends one provenance audit row per LLM-set
 *   value (md_industry.name_en_llm_fill, so a later Korean rename keeps following it) and ONE summary
 *   audit row (md_industry.name_en_backfill).
 * - Rows whose suggestion is unavailable are left untouched and reported. Idempotent: a re-run only sees
 *   the rows that still contain Hangul.
 * - Reversible: --rollback <manifest> restores each prior value only where the row still holds the value
 *   this script wrote (dry-run by default, --apply to write, one audit row). The pre-apply backup restore
 *   (scripts/co-newbiz/restore.ts) remains the full path.
 */
import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { getDb } from "../../db/client.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import { hasHangul } from "../../app/web-next/lib/industry-name-en.ts";
import {
  NAME_EN_LLM_FILL_ACTION,
  nameEnAuditTarget,
  suggestIndustryNameEn,
  type IndustryNameEnSuggestion,
  type IndustryNameEnTranslator,
} from "../../app/web-next/lib/industry-name-en-suggest.ts";
import { runBackup } from "./backup.ts";

export const SCRIPT_VERSION = "1.0.0";
export const BACKFILL_ACTOR = "script:backfill-industry-name-en";
export const AUDIT_ACTION_BACKFILL = "md_industry.name_en_backfill";
export const AUDIT_ACTION_ROLLBACK = "md_industry.name_en_backfill_rollback";
const SCRIPT_NAME = "backfill-industry-name-en.ts";

export interface BackfillOptions {
  apply: boolean;
  /** Dry-run only: also ask the LLM which English name each candidate would receive. */
  suggest?: boolean;
  json?: boolean;
  dbPath?: string;
  backupDir?: string;
  rollbackManifest?: string;
  now?: string;
  /** Test seam: replaces the LLM-backed translator. */
  translator?: IndustryNameEnTranslator;
}

export interface BackfillRowReport {
  id: string;
  name_ko: string;
  prior_name_en: string;
  /** Present when a suggestion was requested (--suggest or --apply). */
  suggested_name_en: string | null;
  source: IndustryNameEnSuggestion["source"] | "not_requested";
}

export interface BackfillManifest {
  script: string;
  script_version: string;
  applied_at: string;
  db_path: string | null;
  backup_file: string | null;
  rows: Array<{ id: string; prior_name_en: string; new_name_en: string }>;
}

export interface BackfillReport {
  script: string;
  script_version: string;
  mode: "dry-run" | "apply" | "rollback-dry-run" | "rollback-apply";
  db_path: string | null;
  changed: number;
  would_change: number | null;
  counts: {
    industries_total: number;
    human_set_untouched: number;
    candidates: number;
    suggested: number;
    unavailable: number;
  };
  rows: BackfillRowReport[];
  backup_file: string | null;
  manifest_file: string | null;
  audits_written: number;
}

function selectCandidates(db: Database): Array<{ id: string; name_ko: string; name_en: string }> {
  const all = db.query("SELECT id, name_ko, name_en FROM md_industry ORDER BY created_at, id").all() as Array<{
    id: string;
    name_ko: string;
    name_en: string | null;
  }>;
  return all
    .filter((r) => hasHangul(r.name_en))
    .map((r) => ({ id: r.id, name_ko: r.name_ko, name_en: r.name_en ?? "" }));
}

function totals(
  db: Database,
  candidates: number,
): Pick<BackfillReport["counts"], "industries_total" | "human_set_untouched"> {
  const total = (db.query("SELECT COUNT(*) AS n FROM md_industry").get() as { n: number }).n;
  return { industries_total: total, human_set_untouched: total - candidates };
}

export async function runBackfillIndustryNameEn(db: Database, opts: BackfillOptions): Promise<BackfillReport> {
  const now = opts.now ?? new Date().toISOString();
  const candidates = selectCandidates(db);
  const wantSuggestions = opts.apply || opts.suggest === true;

  const rows: BackfillRowReport[] = [];
  for (const c of candidates) {
    if (!wantSuggestions) {
      rows.push({
        id: c.id,
        name_ko: c.name_ko,
        prior_name_en: c.name_en,
        suggested_name_en: null,
        source: "not_requested",
      });
      continue;
    }
    const s = await suggestIndustryNameEn(c.name_ko, opts.translator);
    rows.push({
      id: c.id,
      name_ko: c.name_ko,
      prior_name_en: c.name_en,
      suggested_name_en: s.nameEn,
      source: s.source,
    });
  }
  const writable = rows.filter((r) => r.suggested_name_en !== null);

  let backupFile: string | null = null;
  let manifestFile: string | null = null;
  let changed = 0;
  let auditsWritten = 0;

  if (opts.apply && writable.length > 0) {
    const backup = runBackup(opts.dbPath, opts.backupDir);
    backupFile = backup.backupFile;
    const manifest: BackfillManifest = {
      script: SCRIPT_NAME,
      script_version: SCRIPT_VERSION,
      applied_at: now,
      db_path: opts.dbPath ?? null,
      backup_file: backupFile,
      rows: writable.map((r) => ({
        id: r.id,
        prior_name_en: r.prior_name_en,
        new_name_en: r.suggested_name_en as string,
      })),
    };
    manifestFile = `${backupFile}.industry-name-en-backfill.manifest.json`;
    mkdirSync(dirname(manifestFile), { recursive: true });
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));

    db.transaction(() => {
      for (const r of writable) {
        // The guard repeats the candidate predicate's value so a concurrent human edit is never overwritten.
        const res = db.run("UPDATE md_industry SET name_en = ? WHERE id = ? AND name_en = ?", [
          r.suggested_name_en,
          r.id,
          r.prior_name_en,
        ]);
        if (res.changes > 0) {
          changed += res.changes;
          if (r.source === "llm") {
            appendAudit(db, {
              actor: BACKFILL_ACTOR,
              action: NAME_EN_LLM_FILL_ACTION,
              target: nameEnAuditTarget(r.id, r.suggested_name_en as string),
              now,
            });
            auditsWritten += 1;
          }
        }
      }
      if (changed > 0) {
        appendAudit(db, {
          actor: BACKFILL_ACTOR,
          action: AUDIT_ACTION_BACKFILL,
          target: `rows=${changed};manifest=${manifestFile}`,
          now,
        });
        auditsWritten += 1;
      }
    })();
  }

  return {
    script: SCRIPT_NAME,
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "apply" : "dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: wantSuggestions ? writable.length : null,
    counts: {
      ...totals(db, candidates.length),
      candidates: candidates.length,
      suggested: writable.length,
      unavailable: wantSuggestions ? rows.length - writable.length : 0,
    },
    rows,
    backup_file: backupFile,
    manifest_file: manifestFile,
    audits_written: auditsWritten,
  };
}

export function runRollbackIndustryNameEn(
  db: Database,
  manifestPath: string,
  opts: Pick<BackfillOptions, "apply" | "dbPath" | "now">,
): BackfillReport {
  const now = opts.now ?? new Date().toISOString();
  if (!existsSync(manifestPath)) throw new Error(`rollback manifest not found: ${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as BackfillManifest;
  if (manifest.script !== SCRIPT_NAME || !Array.isArray(manifest.rows)) {
    throw new Error("not a backfill-industry-name-en manifest");
  }
  // Restorable = the row still holds exactly the value this script wrote.
  const restorable = manifest.rows.filter((r) => {
    const row = db.query("SELECT name_en FROM md_industry WHERE id = ?").get(r.id) as { name_en: string } | null;
    return !!row && row.name_en === r.new_name_en;
  });
  let changed = 0;
  let auditsWritten = 0;
  if (opts.apply && restorable.length > 0) {
    db.transaction(() => {
      for (const r of restorable) {
        const res = db.run("UPDATE md_industry SET name_en = ? WHERE id = ? AND name_en = ?", [
          r.prior_name_en,
          r.id,
          r.new_name_en,
        ]);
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
  const total = (db.query("SELECT COUNT(*) AS n FROM md_industry").get() as { n: number }).n;
  return {
    script: SCRIPT_NAME,
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "rollback-apply" : "rollback-dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: restorable.length,
    counts: {
      industries_total: total,
      human_set_untouched: 0,
      candidates: manifest.rows.length,
      suggested: 0,
      unavailable: 0,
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
    else if (a === "--suggest") opts.suggest = true;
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
    "Usage: bun scripts/co-newbiz/backfill-industry-name-en.ts [--dry-run] [--suggest] [--apply] [--json] [--db-path <path>] [--backup-dir <dir>]\n" +
      "       bun scripts/co-newbiz/backfill-industry-name-en.ts --rollback <manifest.json> [--apply] [--db-path <path>]",
  );
}

export function printHumanReport(report: BackfillReport): void {
  const c = report.counts;
  console.log(
    `[backfill-industry-name-en] mode=${report.mode} changed=${report.changed} would_change=${report.would_change ?? "n/a (use --suggest)"}`,
  );
  console.log(
    `  industries=${c.industries_total} human_set_untouched=${c.human_set_untouched} candidates=${c.candidates} suggested=${c.suggested} unavailable=${c.unavailable}`,
  );
  for (const r of report.rows) {
    console.log(
      `  - ${r.id} "${r.name_ko}" name_en="${r.prior_name_en}" -> ${r.suggested_name_en === null ? `(${r.source})` : `"${r.suggested_name_en}" [${r.source}]`}`,
    );
  }
  if (report.backup_file) console.log(`  backup: ${report.backup_file}`);
  if (report.manifest_file) console.log(`  manifest: ${report.manifest_file}`);
  if (report.mode === "dry-run" || report.mode === "rollback-dry-run") {
    console.log(
      report.mode === "rollback-dry-run"
        ? "  dry-run — no rows were written. Re-run with --apply and --db-path to restore the recorded values; use the pre-apply backup for a full restore."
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
          `[backfill-industry-name-en] --apply requires explicit ${missing.join(" and ")} (no defaults for writes; in Docker use --backup-dir /backups).`,
        );
        process.exit(2);
      }
      opts.dbPath = resolve(opts.dbPath as string);
      opts.backupDir = resolve(opts.backupDir as string);
      console.log(`[backfill-industry-name-en] db-path=${opts.dbPath}`);
      console.log(`[backfill-industry-name-en] backup-dir=${opts.backupDir}`);
    } else if (opts.dbPath) {
      opts.dbPath = resolve(opts.dbPath);
    }
    const db = getDb(opts.dbPath);
    const report = opts.rollbackManifest
      ? runRollbackIndustryNameEn(db, opts.rollbackManifest, opts)
      : await runBackfillIndustryNameEn(db, opts);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
  } catch (err) {
    console.error(`[backfill-industry-name-en] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
