#!/usr/bin/env bun
// @version 1.2.0
/**
 * Backfill Korean source rows into localized_content for existing immutable
 * versions (ADR-0230 / design 2026-12-16-llm-output-locale §7.7, §12 row 10).
 *
 *   bun scripts/co-newbiz/backfill-localized-source.ts [--dry-run] [--apply] [--json]
 *       [--db-path <path>] [--backup-dir <dir>]   (--apply REQUIRES both)
 *   bun scripts/co-newbiz/backfill-localized-source.ts --rollback <manifest.json> [--apply] [--db-path <path>]
 *
 * - Default is dry-run (no writes; may use the default DB path). Only --apply writes, and
 *   --apply (also with --rollback) REQUIRES explicit --db-path and --backup-dir (no defaults, so a
 *   wrong working directory or container can never silently pick another database or lose the
 *   backup); both are resolved to absolute paths and printed. In Docker pass --backup-dir /backups.
 * v1.1.0 (2026-12-16, ADR-0230 PR 12): manifest entity types with
 * `storage: "inline"` (committee_minutes — stored inside process_run.meta_json,
 * written by the committee write path) are excluded from the default backfill
 * and refused with a clear message when passed explicitly, so the preconditions
 * no longer demand a non-existent backing table.
 * v1.2.0 (2026-12-19, ADR-0236 / design 2026-12-19-multilingual-coverage §7.2):
 * manifest entity types with `storage: "table_row"` (row-backed S1–S12 tables
 * added by the manifest expansion) are likewise excluded from the default
 * version-payload backfill and refused explicitly when requested; the default
 * set remains the five immutable version tables.
 *
 * - For every table-backed manifest entity type (currently market_sizing_version), scans existing rows and
 *   extracts manifest fields via localizedFields() plus legacy pre-PR-7 prose via
 *   legacyProseFields() (deduplicated by JSON Pointer path; narrative wins). Inserts one source
 *   row per missing field: is_source=1, locale='ko' (the factual source locale before ADR-0230 —
 *   every old prompt pinned Korean), provenance='generated', status='fresh',
 *   source_hash=content_hash=sha256Hex(content), prompt_key from promptKeyForField() where
 *   unambiguous (null otherwise), llm_call_id NULL, created_by='backfill:llm-output-locale'.
 *   Payloads are never rewritten.
 * - Skips any field whose current (non-superseded) 'ko' row already exists (idempotent and
 *   compatible with rows written by the post-PR-7 write path). An entity that already carries a
 *   current source row in another locale (a post-PR-7 non-ko source) is left untouched so it
 *   never gains a second source locale.
 * - Preconditions: migration 0225_localized_content.sql applied; md_locale carries a 'ko' row
 *   (run scripts/co-newbiz/sync-locales.ts first if missing — failing gracefully, never writing
 *   md_locale here).
 * - --apply first takes a backup (scripts/co-newbiz/backup.ts, ADR-0014), writes a rollback
 *   manifest listing every inserted row id next to it, then inserts all rows in ONE transaction
 *   and appends ONE audit_log row (localized_content.source_backfill).
 * - Idempotent: a re-run finds no missing rows, so it writes no backup, manifest or audit and
 *   reports changed: 0.
 * - Reversible: --rollback <manifest> deletes each recorded row only when it still exists,
 *   matches the manifest's identity/hash and was created by this backfill (dry-run by default,
 *   --apply to write, one audit row). The pre-apply backup restore (scripts/co-newbiz/restore.ts)
 *   remains the full restore path.
 * - Live-database runs happen only through the dba procedure (agents never touch Docker 7749).
 */
import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { getDb } from "../../db/client.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import { ulid } from "../../db/lib/ulid.ts";
import {
  LOCALIZATION_MANIFEST,
  legacyProseFields,
  localizedFields,
  promptKeyForField,
} from "../../app/web-next/lib/localization/manifest.ts";
import { sha256Hex } from "../../app/web-next/lib/localization/source-writes.ts";
import { runBackup } from "./backup.ts";

export const SCRIPT_VERSION = "1.2.0";
export const BACKFILL_LOCALE = "ko";
export const BACKFILL_CREATED_BY = "backfill:llm-output-locale";
export const BACKFILL_ACTOR = "script:backfill-localized-source";
export const AUDIT_ACTION_BACKFILL = "localized_content.source_backfill";
export const AUDIT_ACTION_ROLLBACK = "localized_content.source_backfill_rollback";

export interface BackfillOptions {
  apply: boolean;
  json?: boolean;
  dbPath?: string;
  backupDir?: string;
  rollbackManifest?: string;
  now?: string;
  /** Restrict the scan to one manifest entity type (tests/ops). */
  entityType?: string;
}

export interface BackfillLocalizedSourceRowReport {
  entity_type: string;
  entity_id: string;
  field_path: string;
  legacy_prose: boolean;
  content_hash: string;
  content_chars: number;
}

export interface BackfillManifest {
  script: "backfill-localized-source.ts";
  script_version: string;
  applied_at: string;
  db_path: string | null;
  backup_file: string | null;
  locale: string;
  created_by: string;
  rows: Array<{
    id: string;
    entity_type: string;
    entity_id: string;
    field_path: string;
    locale: string;
    content_hash: string;
  }>;
}

export interface BackfillReport {
  script: "backfill-localized-source.ts";
  script_version: string;
  mode: "dry-run" | "apply" | "rollback-dry-run" | "rollback-apply";
  db_path: string | null;
  changed: number;
  would_change: number;
  counts: {
    entity_types: number;
    versions_total: number;
    versions_with_candidates: number;
    fields_total: number;
    fields_legacy_prose_total: number;
    fields_existing_skipped: number;
    fields_skipped_other_source_locale: number;
    candidates: number;
  };
  rows: BackfillLocalizedSourceRowReport[];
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

function tableExists(db: Database, table: string): boolean {
  const row = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  return Boolean(row);
}

function checkPreconditions(db: Database, entityTypes: readonly string[]): void {
  for (const table of ["localized_content", "md_locale"]) {
    if (!tableExists(db, table)) {
      throw new BackfillPreconditionError(
        `migration 0225_localized_content.sql is not applied: table '${table}' is missing`,
      );
    }
  }
  const localeRow = db.query("SELECT code FROM md_locale WHERE code = ?").get(BACKFILL_LOCALE);
  if (!localeRow) {
    throw new BackfillPreconditionError(
      `md_locale row for source locale '${BACKFILL_LOCALE}' is missing — run scripts/co-newbiz/sync-locales.ts first`,
    );
  }
  for (const entityType of entityTypes) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(entityType) || !tableExists(db, entityType)) {
      throw new BackfillPreconditionError(`manifest entity table '${entityType}' is missing`);
    }
  }
}

interface ExtractedBackfillField {
  path: string;
  text: string;
  legacyProse: boolean;
}

/** Manifest fields of one payload: narrativeFields first, then legacyProseFields
 * for paths not already present. Deduplicated by concrete RFC 6901 JSON Pointer. */
export function extractBackfillFields(entityType: string, payload: unknown): ExtractedBackfillField[] {
  const byPath = new Map<string, ExtractedBackfillField>();
  for (const field of localizedFields(entityType, payload)) {
    if (!byPath.has(field.path)) byPath.set(field.path, { path: field.path, text: field.text, legacyProse: false });
  }
  for (const field of legacyProseFields(entityType, payload)) {
    if (!byPath.has(field.path)) byPath.set(field.path, { path: field.path, text: field.text, legacyProse: true });
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function backfillEntityTypes(entityType?: string): string[] {
  // Only version-table entities are backfillable here; inline artifacts
  // (committee_minutes in process_run.meta_json) carry their own write path.
  const all = Object.keys(LOCALIZATION_MANIFEST)
    .filter((t) => (LOCALIZATION_MANIFEST[t].storage ?? "version_table") === "version_table")
    .sort();
  if (entityType === undefined) return all;
  if (!all.includes(entityType)) {
    const storage = LOCALIZATION_MANIFEST[entityType]?.storage;
    if (storage === "inline") {
      throw new BackfillPreconditionError(
        `manifest entity type '${entityType}' is stored inline (process_run.meta_json) and is not backfilled by this script`,
      );
    }
    if (storage === "table_row") {
      throw new BackfillPreconditionError(
        `manifest entity type '${entityType}' is a row-backed table entity and is not backfilled by the version-payload script`,
      );
    }
    throw new BackfillPreconditionError(`unknown manifest entity type '${entityType}'`);
  }
  return [entityType];
}

interface Candidate {
  entity_type: string;
  entity_id: string;
  field_path: string;
  text: string;
  legacy_prose: boolean;
  content_hash: string;
  prompt_key: string | null;
}

interface CurrentRowIndexEntry {
  koPaths: Set<string>;
  hasOtherLocaleSource: boolean;
}

function scanCandidates(
  db: Database,
  entityTypes: readonly string[],
): { candidates: Candidate[]; rows: BackfillLocalizedSourceRowReport[]; counts: BackfillReport["counts"] } {
  const candidates: Candidate[] = [];
  const rows: BackfillLocalizedSourceRowReport[] = [];
  const counts: BackfillReport["counts"] = {
    entity_types: entityTypes.length,
    versions_total: 0,
    versions_with_candidates: 0,
    fields_total: 0,
    fields_legacy_prose_total: 0,
    fields_existing_skipped: 0,
    fields_skipped_other_source_locale: 0,
    candidates: 0,
  };

  for (const entityType of entityTypes) {
    const currentRows = db
      .query(
        "SELECT entity_id, field_path, locale, is_source FROM localized_content WHERE entity_type = ? AND superseded_at IS NULL",
      )
      .all(entityType) as Array<{ entity_id: string; field_path: string; locale: string; is_source: number }>;
    const currentByEntity = new Map<string, CurrentRowIndexEntry>();
    for (const row of currentRows) {
      let entry = currentByEntity.get(row.entity_id);
      if (!entry) {
        entry = { koPaths: new Set<string>(), hasOtherLocaleSource: false };
        currentByEntity.set(row.entity_id, entry);
      }
      if (row.locale === BACKFILL_LOCALE) entry.koPaths.add(row.field_path);
      if (row.is_source === 1 && row.locale !== BACKFILL_LOCALE) entry.hasOtherLocaleSource = true;
    }

    const payloadColumn = entityType === "opportunity_sketch_version" ? "sketch_json" : "payload";
    const versionRows = db
      .query(`SELECT id, "${payloadColumn}" AS payload FROM "${entityType}" ORDER BY id`)
      .all() as Array<{
      id: string;
      payload: string;
    }>;

    for (const version of versionRows) {
      counts.versions_total += 1;
      let payload: unknown;
      try {
        payload = JSON.parse(version.payload);
      } catch (err) {
        throw new BackfillPreconditionError(
          `invalid JSON payload on ${entityType}/${version.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const fields = extractBackfillFields(entityType, payload);
      counts.fields_total += fields.length;
      counts.fields_legacy_prose_total += fields.filter((field) => field.legacyProse).length;

      const current = currentByEntity.get(version.id);
      if (current?.hasOtherLocaleSource) {
        counts.fields_skipped_other_source_locale += fields.length;
        continue;
      }
      let addedForVersion = 0;
      for (const field of fields) {
        if (current?.koPaths.has(field.path)) {
          counts.fields_existing_skipped += 1;
          continue;
        }
        const hash = sha256Hex(field.text);
        const candidate: Candidate = {
          entity_type: entityType,
          entity_id: version.id,
          field_path: field.path,
          text: field.text,
          legacy_prose: field.legacyProse,
          content_hash: hash,
          prompt_key: promptKeyForField(entityType, field.path),
        };
        candidates.push(candidate);
        rows.push({
          entity_type: entityType,
          entity_id: version.id,
          field_path: field.path,
          legacy_prose: field.legacyProse,
          content_hash: hash,
          content_chars: field.text.length,
        });
        addedForVersion += 1;
      }
      if (addedForVersion > 0) counts.versions_with_candidates += 1;
    }
  }
  counts.candidates = candidates.length;
  return { candidates, rows, counts };
}

export function runBackfillLocalizedSource(db: Database, opts: BackfillOptions): BackfillReport {
  const now = opts.now ?? new Date().toISOString();
  const entityTypes = backfillEntityTypes(opts.entityType);
  checkPreconditions(db, entityTypes);

  const { candidates, rows, counts } = scanCandidates(db, entityTypes);

  let backupFile: string | null = null;
  let manifestFile: string | null = null;
  let changed = 0;
  let auditsWritten = 0;

  if (opts.apply && candidates.length > 0) {
    if (!opts.dbPath || !opts.backupDir) {
      throw new Error("backfill-localized-source: --apply requires explicit dbPath and backupDir");
    }
    const backup = runBackup(opts.dbPath, opts.backupDir);
    backupFile = backup.backupFile;

    const insertedRows = candidates.map((candidate) => ({
      id: ulid(),
      entity_type: candidate.entity_type,
      entity_id: candidate.entity_id,
      field_path: candidate.field_path,
      locale: BACKFILL_LOCALE,
      content_hash: candidate.content_hash,
    }));
    const pendingInserts = candidates.map((candidate, i) => ({
      candidate,
      row: insertedRows[i] as (typeof insertedRows)[number],
    }));
    const manifest: BackfillManifest = {
      script: "backfill-localized-source.ts",
      script_version: SCRIPT_VERSION,
      applied_at: now,
      db_path: opts.dbPath ?? null,
      backup_file: backupFile,
      locale: BACKFILL_LOCALE,
      created_by: BACKFILL_CREATED_BY,
      rows: insertedRows,
    };
    manifestFile = `${backupFile}.localized-source-backfill.manifest.json`;
    mkdirSync(dirname(manifestFile), { recursive: true });
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));

    const entityIds = new Set<string>();
    db.transaction(() => {
      for (const { candidate, row } of pendingInserts) {
        const res = db.run(
          `INSERT INTO localized_content
            (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
             source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at,
             superseded_at, superseded_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
          [
            row.id,
            candidate.entity_type,
            candidate.entity_id,
            candidate.field_path,
            BACKFILL_LOCALE,
            candidate.text,
            1,
            "generated",
            "fresh",
            candidate.content_hash,
            candidate.content_hash,
            candidate.prompt_key,
            null,
            BACKFILL_CREATED_BY,
            now,
          ],
        );
        changed += res.changes;
        entityIds.add(candidate.entity_id);
      }
      if (changed > 0) {
        appendAudit(db, {
          actor: BACKFILL_ACTOR,
          action: AUDIT_ACTION_BACKFILL,
          target: `rows=${changed};entities=${entityIds.size};locale=${BACKFILL_LOCALE};manifest=${manifestFile}`,
          now,
        });
        auditsWritten = 1;
      }
    })();
  }

  return {
    script: "backfill-localized-source.ts",
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "apply" : "dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: candidates.length,
    counts,
    rows,
    backup_file: backupFile,
    manifest_file: manifestFile,
    audits_written: auditsWritten,
  };
}

export function runRollbackLocalizedSourceBackfill(
  db: Database,
  manifestPath: string,
  opts: Pick<BackfillOptions, "apply" | "dbPath" | "now" | "entityType">,
): BackfillReport {
  const now = opts.now ?? new Date().toISOString();
  const entityTypes = backfillEntityTypes(opts.entityType);
  checkPreconditions(db, entityTypes);
  if (!existsSync(manifestPath)) throw new Error(`rollback manifest not found: ${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as BackfillManifest;
  if (manifest.script !== "backfill-localized-source.ts" || !Array.isArray(manifest.rows)) {
    throw new Error("not a backfill-localized-source manifest");
  }

  const restorable = manifest.rows.filter((r) => {
    const row = db
      .query(
        `SELECT entity_type, entity_id, field_path, locale, content_hash, created_by
         FROM localized_content WHERE id = ?`,
      )
      .get(r.id) as
      | {
          entity_type: string;
          entity_id: string;
          field_path: string;
          locale: string;
          content_hash: string;
          created_by: string;
        }
      | undefined;
    return (
      !!row &&
      row.entity_type === r.entity_type &&
      row.entity_id === r.entity_id &&
      row.field_path === r.field_path &&
      row.locale === r.locale &&
      row.content_hash === r.content_hash &&
      row.created_by === BACKFILL_CREATED_BY
    );
  });

  let changed = 0;
  let auditsWritten = 0;
  if (opts.apply && restorable.length > 0) {
    db.transaction(() => {
      for (const r of restorable) {
        const res = db.run(
          "DELETE FROM localized_content WHERE id = ? AND entity_type = ? AND entity_id = ? AND field_path = ? AND locale = ? AND content_hash = ? AND created_by = ?",
          [r.id, r.entity_type, r.entity_id, r.field_path, r.locale, r.content_hash, BACKFILL_CREATED_BY],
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

  return {
    script: "backfill-localized-source.ts",
    script_version: SCRIPT_VERSION,
    mode: opts.apply ? "rollback-apply" : "rollback-dry-run",
    db_path: opts.dbPath ?? null,
    changed,
    would_change: restorable.length,
    counts: {
      entity_types: entityTypes.length,
      versions_total: 0,
      versions_with_candidates: 0,
      fields_total: 0,
      fields_legacy_prose_total: 0,
      fields_existing_skipped: 0,
      fields_skipped_other_source_locale: 0,
      candidates: manifest.rows.length,
    },
    rows: [],
    backup_file: manifest.backup_file,
    manifest_file: manifestPath,
    audits_written: auditsWritten,
  };
}

export function parseArgs(argv: string[]): BackfillOptions & { help?: boolean } {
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
    } else if (a === "--entity") {
      opts.entityType = argv[++i];
      if (!opts.entityType) throw new Error("--entity requires a manifest entity type");
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function printUsage(): void {
  console.log(
    "Usage: bun scripts/co-newbiz/backfill-localized-source.ts [--dry-run] [--apply] [--json] [--db-path <path>] [--backup-dir <dir>]\n" +
      "       bun scripts/co-newbiz/backfill-localized-source.ts --rollback <manifest.json> [--apply] [--db-path <path>]\n" +
      "Dry-run is the default; --apply requires explicit --db-path and --backup-dir. Live runs use the dba procedure.",
  );
}

export function printHumanReport(report: BackfillReport): void {
  const c = report.counts;
  console.log(
    `[backfill-localized-source] mode=${report.mode} changed=${report.changed} would_change=${report.would_change}`,
  );
  console.log(
    `  versions=${c.versions_total} (with_candidates=${c.versions_with_candidates}) fields=${c.fields_total} ` +
      `(legacy_prose=${c.fields_legacy_prose_total}) existing_skipped=${c.fields_existing_skipped} ` +
      `other_source_locale_skipped=${c.fields_skipped_other_source_locale} candidates=${c.candidates}`,
  );
  for (const r of report.rows.slice(0, 50)) {
    console.log(`  - ${r.entity_type}/${r.entity_id} ${r.field_path}${r.legacy_prose ? " (legacy_prose)" : ""}`);
  }
  if (report.rows.length > 50) console.log(`  ... ${report.rows.length - 50} more candidate row(s)`);
  if (report.backup_file) console.log(`  backup: ${report.backup_file}`);
  if (report.manifest_file) console.log(`  manifest: ${report.manifest_file}`);
  if (report.mode === "dry-run" || report.mode === "rollback-dry-run") {
    console.log(
      report.mode === "rollback-dry-run"
        ? "  dry-run — no rows were deleted. Re-run with --apply, --db-path and --backup-dir to delete the recorded rows; no new backup is taken for a rollback, so use the pre-apply backup for a full restore."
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
      const missing = [!opts.dbPath && "--db-path", !opts.backupDir && "--backup-dir"].filter(Boolean);
      if (missing.length > 0) {
        console.error(
          `[backfill-localized-source] --apply requires explicit ${missing.join(" and ")} (no defaults for writes; in Docker use --backup-dir /backups).`,
        );
        process.exit(2);
      }
      opts.dbPath = resolve(opts.dbPath as string);
      opts.backupDir = resolve(opts.backupDir as string);
      console.log(`[backfill-localized-source] db-path=${opts.dbPath}`);
      console.log(`[backfill-localized-source] backup-dir=${opts.backupDir}`);
    } else if (opts.dbPath) {
      opts.dbPath = resolve(opts.dbPath);
    }
    const db = getDb(opts.dbPath) as Database;
    const report = opts.rollbackManifest
      ? runRollbackLocalizedSourceBackfill(db, opts.rollbackManifest, opts)
      : runBackfillLocalizedSource(db, opts);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
  } catch (err) {
    console.error(`[backfill-localized-source] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
