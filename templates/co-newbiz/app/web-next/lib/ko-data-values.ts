/**
 * Korean data values stored in payloads, API messages, and DB columns (design
 * 2026-10-23-i18n-ui-adoption §4: business/analysis content stays Korean).
 * UI code must match these values against the constants below instead of
 * inlining Korean literals — display text resolves through the i18n catalogs
 * (components.* / common.* keys), never by comparing translated strings.
 * The data itself lives in ko-data-values.data.json (data file, not scanned by i18n-lint).
 */
import data from "./ko-data-values.data.json";

export const KO_DATA = data.KO_DATA;

/**
 * Suggested greenfield funding-source / funding-use row names (lib/labels.ts GF_FUNDING_*_PRESETS).
 * These free-text suggestions are STORED as financing-plan rows (design §4) — payload Korean;
 * they are datalist suggestions, not display-only labels.
 */
export const KO_GF_FUNDING_SOURCE_PRESETS = data.KO_GF_FUNDING_SOURCE_PRESETS;
export const KO_GF_FUNDING_USE_PRESETS = data.KO_GF_FUNDING_USE_PRESETS;

/** True when the relation points toward demand (downstream direction). */
export function isDownstreamRelation(relation: string): boolean {
  return relation === KO_DATA.relationDown || relation === KO_DATA.relationDown2;
}

/** S3 register level column names used as narrative field discriminators (capability-judgement payloads). */
export const KO_NARRATIVE_FIELDS = data.KO_NARRATIVE_FIELDS;
export type KoNarrativeField = (typeof KO_NARRATIVE_FIELDS)[keyof typeof KO_NARRATIVE_FIELDS];
