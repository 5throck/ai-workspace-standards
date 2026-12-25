// Locale coverage check (ADR-0230 / design 2026-12-16-llm-output-locale §11.4).
//
// Read-only: verifies that for one entity every active locale in the locale
// registry has exactly one current (non-superseded) localized_content row for
// every manifest narrative field. Shared by the coverage test and the
// report-only ops script `scripts/co-newbiz/locale-coverage.ts`.
import type { Database } from "bun:sqlite";
import { defaultLocaleConfig, type LocaleConfig } from "../../i18n/config.ts";
import { localizedFields, manifestFor } from "./manifest.ts";
import { loadCurrentLocalizedRows } from "./read.ts";

export type LocaleCoverageIssueCode = "missing_row" | "duplicate_rows" | "no_expected_fields" | "unknown_entity_type";

export interface LocaleCoverageIssue {
  locale: string;
  fieldPath: string;
  code: LocaleCoverageIssueCode;
  count: number;
}

export interface LocaleCoverageEntityResult {
  entityType: string;
  entityId: string;
  ok: boolean;
  activeLocales: string[];
  fieldPaths: string[];
  issues: LocaleCoverageIssue[];
}

export interface CheckLocaleCoverageOptions {
  entityType: string;
  entityId: string;
  /** Payload used to derive manifest field paths; when omitted, the current
   * source-row field paths are the expected set. */
  payload?: unknown;
  config?: LocaleConfig;
}

/** Verify every active locale has exactly one current row per manifest field
 * for one entity. Returns a structured result; never writes. */
export function checkLocaleCoverage(db: Database, opts: CheckLocaleCoverageOptions): LocaleCoverageEntityResult {
  const config = opts.config ?? defaultLocaleConfig;
  const { entityType, entityId } = opts;
  const activeLocales = config.localeEntries.filter((entry) => entry.status === "active").map((entry) => entry.code);
  const manifest = manifestFor(entityType);
  if (!manifest) {
    return {
      entityType,
      entityId,
      ok: false,
      activeLocales,
      fieldPaths: [],
      issues: [{ locale: "*", fieldPath: "*", code: "unknown_entity_type", count: 0 }],
    };
  }
  const rows = loadCurrentLocalizedRows(db, entityType, entityId);
  const expectedPaths = new Set<string>();
  if (opts.payload !== undefined) {
    for (const field of localizedFields(entityType, opts.payload)) expectedPaths.add(field.path);
  } else {
    for (const row of rows) {
      if (row.is_source === 1) expectedPaths.add(row.field_path);
    }
  }
  const fieldPaths = [...expectedPaths].sort();
  const issues: LocaleCoverageIssue[] = [];
  if (fieldPaths.length === 0) {
    issues.push({ locale: "*", fieldPath: "*", code: "no_expected_fields", count: 0 });
  }
  for (const locale of activeLocales) {
    for (const fieldPath of fieldPaths) {
      const count = rows.filter((row) => row.locale === locale && row.field_path === fieldPath).length;
      if (count === 0) {
        issues.push({ locale, fieldPath, code: "missing_row", count: 0 });
      } else if (count > 1) {
        issues.push({ locale, fieldPath, code: "duplicate_rows", count });
      }
    }
  }
  return { entityType, entityId, ok: issues.length === 0, activeLocales, fieldPaths, issues };
}

/** Report coverage for every distinct entity id present for an entity type. */
export function checkEntityTypeCoverage(
  db: Database,
  entityType: string,
  config: LocaleConfig = defaultLocaleConfig,
): LocaleCoverageEntityResult[] {
  const ids = db
    .query("SELECT DISTINCT entity_id FROM localized_content WHERE entity_type = ? ORDER BY entity_id")
    .all(entityType) as Array<{ entity_id: string }>;
  return ids.map(({ entity_id }) => checkLocaleCoverage(db, { entityType, entityId: entity_id, config }));
}
