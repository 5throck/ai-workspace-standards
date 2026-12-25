// Source-row writes for localized narrative (ADR-0230 / design 2026-12-16-
// llm-output-locale §7.3, §7.6, §12 row 7).
//
// When an immutable S1 version is created, its narrative manifest fields are
// written to `localized_content` as source rows in the SAME transaction as the
// version insert (the version row's payload remains byte-identical and is
// never rewritten). Deterministic text is stored as ProseRef codes in the
// payload and is NOT written to localized_content.
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { ulid } from "../../../../db/lib/ulid.ts";
import { defaultLocale, getLocaleEntry, isLocale, type Locale } from "../../i18n/config.ts";
import { localizedFields, promptKeyForField } from "./manifest.ts";

export interface WriteLocalizedSourceRowsArgs {
  entityType: string;
  entityId: string;
  payload: unknown;
  /** Source locale = the analysis output_locale (captured at request time). */
  locale?: string | null;
  /** Calling user, or the system actor of the job (agents hold no accounts). */
  createdBy: string;
  createdAt: string;
  /** Optional override for tests/backfill diagnostics. */
  llmCallIdByPath?: Record<string, string | null>;
}

export interface LocalizedContentSourceRow {
  id: string;
  entity_type: string;
  entity_id: string;
  field_path: string;
  locale: string;
  content: string;
  is_source: number;
  provenance: "generated";
  status: "fresh";
  source_hash: string;
  content_hash: string;
  prompt_key: string | null;
  llm_call_id: string | null;
  created_by: string;
  created_at: string;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function normalizedLocale(locale: string | null | undefined): Locale {
  if (isLocale(locale)) return locale;
  return defaultLocale;
}

/** Pure row builder (testable without SQLite). */
export function buildLocalizedSourceRows(args: WriteLocalizedSourceRowsArgs): LocalizedContentSourceRow[] {
  const locale = normalizedLocale(args.locale);
  const fields = localizedFields(args.entityType, args.payload);
  return fields.map((field) => {
    const hash = sha256Hex(field.text);
    return {
      id: ulid(),
      entity_type: args.entityType,
      entity_id: args.entityId,
      field_path: field.path,
      locale,
      content: field.text,
      is_source: 1,
      provenance: "generated" as const,
      status: "fresh" as const,
      source_hash: hash,
      content_hash: hash,
      prompt_key: promptKeyForField(args.entityType, field.path),
      llm_call_id: args.llmCallIdByPath?.[field.path] ?? null,
      created_by: args.createdBy,
      created_at: args.createdAt,
    };
  });
}

/** Insert source rows. MUST be called inside the transaction that creates the
 * version row so both commit or roll back together. A locale missing from
 * `md_locale` (unmigrated test fixture) is filled from the registry entry here;
 * migrated databases already receive it from db/migrate.ts → sync-locales. */
export function insertLocalizedSourceRows(
  db: Database,
  args: WriteLocalizedSourceRowsArgs,
): LocalizedContentSourceRow[] {
  const rows = buildLocalizedSourceRows(args);
  if (rows.length === 0) return rows;
  for (const row of rows) {
    const exists = db.query("SELECT code FROM md_locale WHERE code = ?").get(row.locale) as { code: string } | null;
    if (!exists) {
      const entry = getLocaleEntry(row.locale);
      db.run("INSERT OR IGNORE INTO md_locale (code, status, synced_at) VALUES (?, ?, ?)", [
        row.locale,
        entry?.status ?? "active",
        row.created_at,
      ]);
    }
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at,
         superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
      [
        row.id,
        row.entity_type,
        row.entity_id,
        row.field_path,
        row.locale,
        row.content,
        row.is_source,
        row.provenance,
        row.status,
        row.source_hash,
        row.content_hash,
        row.prompt_key,
        row.llm_call_id,
        row.created_by,
        row.created_at,
      ],
    );
  }
  return rows;
}

/** Convenience helper for callers that are not already inside a transaction:
 * writes the source rows atomically with the supplied callback (which must
 * create the version row). */
export function withLocalizedSourceRows<T>(
  db: Database,
  args: WriteLocalizedSourceRowsArgs,
  writeParent: () => T,
): { result: T; localizedRows: LocalizedContentSourceRow[] } {
  let localizedRows: LocalizedContentSourceRow[] = [];
  const result = db.transaction(() => {
    const parent = writeParent();
    localizedRows = insertLocalizedSourceRows(db, args);
    return parent;
  })();
  return { result, localizedRows };
}

/** Write source rows for a MUTABLE artifact (committee minutes draft).
 * Old current rows in the source locale are superseded append-only; every
 * non-source row whose source_hash differs is marked stale in the same
 * transaction. Human-edited rows are marked stale, never overwritten. Must be
 * called inside the caller transaction. */
export function replaceLocalizedSourceRows(
  db: Database,
  args: WriteLocalizedSourceRowsArgs,
): LocalizedContentSourceRow[] {
  const rows = buildLocalizedSourceRows(args);
  if (rows.length === 0) return rows;
  const now = args.createdAt;
  for (const row of rows) {
    const exists = db.query("SELECT code FROM md_locale WHERE code = ?").get(row.locale);
    if (!exists) {
      const entry = getLocaleEntry(row.locale);
      db.run("INSERT OR IGNORE INTO md_locale (code, status, synced_at) VALUES (?, ?, ?)", [
        row.locale,
        entry?.status ?? "active",
        now,
      ]);
    }
    const current = db
      .query(
        "SELECT id, locale, is_source, source_hash FROM localized_content WHERE entity_type = ? AND entity_id = ? AND field_path = ? AND superseded_at IS NULL",
      )
      .all(args.entityType, args.entityId, row.field_path) as Array<{
      id: string;
      locale: string;
      is_source: number;
      source_hash: string;
    }>;
    for (const old of current) {
      if (old.locale === row.locale) {
        // Append-only history: the old source row is superseded, never deleted.
        db.run("UPDATE localized_content SET superseded_at = ?, superseded_by = NULL WHERE id = ?", [now, old.id]);
      } else if (old.is_source !== 1 && old.source_hash !== row.content_hash) {
        // A machine or human translation of an older source becomes stale; it
        // is never overwritten (human_edited precedence, design §7.6).
        db.run("UPDATE localized_content SET status = 'stale' WHERE id = ?", [old.id]);
      }
    }
    // Append the new source row in the caller's transaction.
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at,
         superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
      [
        row.id,
        row.entity_type,
        row.entity_id,
        row.field_path,
        row.locale,
        row.content,
        row.is_source,
        row.provenance,
        row.status,
        row.source_hash,
        row.content_hash,
        row.prompt_key,
        row.llm_call_id,
        row.created_by,
        row.created_at,
      ],
    );
  }
  return rows;
}
