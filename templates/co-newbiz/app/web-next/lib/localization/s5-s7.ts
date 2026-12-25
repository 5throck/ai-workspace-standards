// S5–S7 read-path overlay helpers (design 2026-12-19-multilingual-coverage
// §8 rows S5–S7). Table-row entities (greenfield_assessment, entry_market,
// entry_market_step, brownfield_target) store narrative in columns/parsed JSON
// payloads; these helpers build the manifest-shaped payload, run
// overlayLocalized + localizeProseDeep on a copy, and never mutate the stored
// row. Screened checklist labels resolve from the ko/en catalogs via
// checklistDisplayText so S6/S7 never renders raw source text in another locale.
import type { Database } from "bun:sqlite";
import { defaultLocale, isLocale, type Locale } from "../../i18n/config.ts";
import { checklistDisplayText } from "../dd-checklist-ko.ts";
import type { ChecklistItemDef } from "../library.ts";
import { overlayLocalized, type LocalizationMetadata } from "./read.ts";
import { localizeProseDeep } from "./server-prose.ts";
import { replaceLocalizedSourceRows } from "./source-writes.ts";

/** Parse a JSON column tolerantly; only object/array values are returned. */
export function parseLocalizedJsonColumn(raw: unknown): unknown {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseRecord(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function localeHint(raw: unknown): Locale | undefined {
  return typeof raw === "string" && isLocale(raw) ? raw : undefined;
}

/** Build the manifest payload for a `greenfield_assessment` row: the legacy
 * `capability_gaps_json` column is parsed to `capability_gaps` so its note
 * paths are addressable; all other columns ride unchanged. */
export function buildGreenfieldAssessmentPayload(row: Record<string, unknown>): Record<string, unknown> {
  const gaps = parseLocalizedJsonColumn(row.capability_gaps_json);
  return {
    ...row,
    capability_gaps: Array.isArray(gaps) ? gaps : null,
  };
}

/** Overlay a `greenfield_assessment` row for the request locale. */
export function overlayGreenfieldAssessmentRow<T extends Record<string, unknown>>(
  row: T,
  locale: Locale,
  db: Database,
): T & { _localization?: LocalizationMetadata } {
  const payload = buildGreenfieldAssessmentPayload(row);
  const hint = localeHint(row.content_locale);
  return localizeProseDeep(
    overlayLocalized(payload, "greenfield_assessment", String(row.id), locale, { db, sourceLocaleHint: hint }),
    locale,
  ) as T & { _localization?: LocalizationMetadata };
}

/** Build the manifest payload for a `brownfield_target` row: the
 * `screening_evidence_json` column is parsed to `screening_evidence` so its
 * per-item rationale paths are addressable. The raw JSON columns remain on the
 * copy for older clients. */
export function buildBrownfieldTargetPayload(row: Record<string, unknown>): Record<string, unknown> {
  const evidence = parseRecord(row.screening_evidence_json);
  return {
    ...row,
    ...(evidence ? { screening_evidence: evidence } : {}),
  };
}

/** Overlay a `brownfield_target` row (universe_note, exclusion_reason,
 * screening evidence rationales) for the request locale. */
export function overlayBrownfieldTargetRow<T extends Record<string, unknown>>(
  row: T,
  locale: Locale,
  db: Database,
): T & { _localization?: LocalizationMetadata; screening_evidence?: Record<string, unknown> } {
  const payload = buildBrownfieldTargetPayload(row);
  const hint = localeHint(row.content_locale);
  return localizeProseDeep(
    overlayLocalized(payload, "brownfield_target", String(row.id), locale, { db, sourceLocaleHint: hint }),
    locale,
  ) as T & { _localization?: LocalizationMetadata; screening_evidence?: Record<string, unknown> };
}

/** Source locale for a row's writes: its stored locale hint or the registry default. */
export function rowSourceLocale(row: { content_locale?: unknown } | null | undefined): Locale {
  return localeHint(row?.content_locale) ?? defaultLocale;
}

/** Localize a checklist item label via the shared display catalog seam. */
export function localizedChecklistItemText(
  checklistId: string,
  itemId: string,
  source: string,
  locale: Locale | string | null | undefined,
): string {
  return checklistDisplayText(checklistId, itemId, source, locale ?? defaultLocale).text;
}

/** Map built-in checklist items to their catalog display text for a locale.
 * IDs, mandatory/waiver flags and the source text stay unchanged. */
export function localizedChecklistItems<T extends Pick<ChecklistItemDef, "id" | "text">>(
  checklistId: string,
  items: readonly T[],
  locale: Locale | string | null | undefined,
): T[] {
  return items.map((item) => ({
    ...item,
    text: localizedChecklistItemText(checklistId, item.id, item.text, locale),
  }));
}

/** Overlay the entry-market aggregate row's narrative fields (`market_brief`). */
export function overlayEntryMarketRow<T extends Record<string, unknown>>(
  payload: T,
  entityId: string,
  locale: Locale,
  db: Database,
  sourceLocaleHint?: string | null,
): T & { _localization?: LocalizationMetadata } {
  return localizeProseDeep(
    overlayLocalized(payload, "entry_market", entityId, locale, { db, sourceLocaleHint: localeHint(sourceLocaleHint) }),
    locale,
  ) as T & { _localization?: LocalizationMetadata };
}

/** Overlay one `entry_market_step` row's `note`. */
export function overlayEntryMarketStepRow<T extends Record<string, unknown>>(
  payload: T,
  entityId: string,
  locale: Locale,
  db: Database,
  sourceLocaleHint?: string | null,
): T & { _localization?: LocalizationMetadata } {
  return localizeProseDeep(
    overlayLocalized(payload, "entry_market_step", entityId, locale, {
      db,
      sourceLocaleHint: localeHint(sourceLocaleHint),
    }),
    locale,
  ) as T & { _localization?: LocalizationMetadata };
}

/** Write (append-only replace) the brownfield_target source rows for a mutable
 * row write. `payloadRow` may be either the raw row or a manifest payload;
 * raw `screening_evidence_json` columns are parsed before extraction. */
export function replaceBrownfieldTargetLocalizedSource(
  db: Database,
  row: Record<string, unknown>,
  locale: Locale,
  actor: string,
  at: string,
): void {
  replaceLocalizedSourceRows(db, {
    entityType: "brownfield_target",
    entityId: String(row.id),
    payload: buildBrownfieldTargetPayload(row),
    locale,
    createdBy: actor,
    createdAt: at,
  });
}
