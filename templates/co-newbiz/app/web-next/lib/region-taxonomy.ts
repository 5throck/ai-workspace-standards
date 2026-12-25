// Region taxonomy — one pure, versioned registry for S1 region codes and labels
// (design 2026-12-14-s1-single-source-pinning §5.2, D-5, F-8).
//
// Why this module exists: region labels used to live in three drifting places
// (REGIONS in market-sizing-pipeline.ts, PRIOR_REGION_LABELS_KO in
// region-prior.ts, REGION_LABEL in components/TargetScopeEditor.tsx). Adding a
// fourth table would make the drift worse. This registry is the single source
// for the six legacy codes plus the domestic KR single-region axis; the three
// old label sources are repointed/retired by their owning workstreams.
//
// Boundaries this module keeps:
//   - Pure: no DB, no I/O, no clock, no randomness. The taxonomy is reviewed
//     and versioned in code; it is deliberately not a DB table because a table
//     would let deployment and taxonomy version diverge (D-5).
//   - No runtime invention: the LLM cannot mint region codes. A raw label that
//     is not an exact normalized match is refused; `EMEA` is NOT split into
//     `europe` + `mea` (owner decision 4).
//   - Deterministic: the same raw label always yields the same code/ruleId or
//     refusal.

import regionTaxonomyData from "./region-taxonomy.data.json";

export const REGION_TAXONOMY_VERSION = "1.0.0";

export type RegionCode = "china" | "apac_ex_china" | "north_america" | "europe" | "mea" | "latam_row" | "KR";

export type RegionKind = "legacy" | "adopted";
export type RegionStatus = "active" | "superseded";

export interface RegionTaxonomyEntry {
  code: RegionCode;
  labelKey: string;
  labels: { ko: string; en: string };
  aliases: string[];
  kind: RegionKind;
  status: RegionStatus;
  since: string;
  supersededBy?: RegionCode;
}

export const REGION_TAXONOMY = regionTaxonomyData as unknown as readonly RegionTaxonomyEntry[];

/** Alias for consumers that import the registry as an explicit entries list. */
export const REGION_TAXONOMY_ENTRIES = REGION_TAXONOMY;

export type RegionLabelRefusal = "no_alias" | "ambiguous";

export type RegionLabelResolution = { code: RegionCode; ruleId: string } | { reason: RegionLabelRefusal };

/** Deterministic label normalization: NFKC, lowercase, strip combining marks,
 *  punctuation to spaces, collapse whitespace. Diacritics fold so "Côte" matches
 *  "cote" without a hand-maintained accent table. */
export function normalizeRegionLabelText(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9\u3131-\u318e\uac00-\ud7a3]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const slug = (normalized: string): string => normalized.replace(/\s+/g, "_");

interface RegionRule {
  code: RegionCode;
  ruleId: string;
  priority: number;
}

function buildRuleIndex(entries: readonly RegionTaxonomyEntry[]): Map<string, RegionRule[]> {
  const index = new Map<string, RegionRule[]>();
  const add = (token: string, code: RegionCode, ruleId: string, priority: number) => {
    if (!token) return;
    const list = index.get(token) ?? [];
    list.push({ code, ruleId, priority });
    index.set(token, list);
  };
  for (const e of entries) {
    if (e.status === "superseded") continue;
    add(normalizeRegionLabelText(e.code), e.code, `code:${slug(normalizeRegionLabelText(e.code))}`, 0);
    add(normalizeRegionLabelText(e.labels.en), e.code, `label_en:${slug(normalizeRegionLabelText(e.labels.en))}`, 1);
    add(normalizeRegionLabelText(e.labels.ko), e.code, `label_ko:${slug(normalizeRegionLabelText(e.labels.ko))}`, 2);
    for (const alias of e.aliases) {
      const n = normalizeRegionLabelText(alias);
      add(n, e.code, `alias:${slug(n)}`, 3);
    }
  }
  return index;
}

const REGION_RULE_INDEX = buildRuleIndex(REGION_TAXONOMY);

/** Normalize one raw region label to a taxonomy code. Only a UNIQUE match is
 *  accepted; an unknown label or one matching two distinct regions is refused.
 *  `EMEA` intentionally has no alias — it must never be split into europe+mea. */
export function normalizeRegionLabel(raw: string): RegionLabelResolution {
  if (typeof raw !== "string") return { reason: "no_alias" };
  const token = normalizeRegionLabelText(raw);
  if (!token) return { reason: "no_alias" };
  const hits = REGION_RULE_INDEX.get(token);
  if (!hits || hits.length === 0) return { reason: "no_alias" };
  const codes = new Set(hits.map((h) => h.code));
  if (codes.size > 1) return { reason: "ambiguous" };
  const best = [...hits].sort((a, b) => a.priority - b.priority || a.ruleId.localeCompare(b.ruleId))[0];
  return { code: best.code, ruleId: best.ruleId };
}

/** Lookup a taxonomy entry by code (case-sensitive taxonomy key). */
export function getRegionTaxonomyEntry(code: string): RegionTaxonomyEntry | undefined {
  return REGION_TAXONOMY.find((e) => e.code === code);
}

/** Legacy six-region codes in display order (backward-compatible default axis). */
export const LEGACY_REGION_CODES: readonly RegionCode[] = [
  "china",
  "apac_ex_china",
  "north_america",
  "europe",
  "mea",
  "latam_row",
];

/** Korean labels derived from the registry (replaces PRIOR_REGION_LABELS_KO). */
export const REGION_LABELS_KO: Readonly<Record<string, string>> = Object.fromEntries(
  REGION_TAXONOMY.map((e) => [e.code, e.labels.ko]),
);

/** English labels derived from the registry. */
export const REGION_LABELS_EN: Readonly<Record<string, string>> = Object.fromEntries(
  REGION_TAXONOMY.map((e) => [e.code, e.labels.en]),
);
