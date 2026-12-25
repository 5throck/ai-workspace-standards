// Segment taxonomy — one pure, versioned registry for segment codes and labels
// (design 2026-12-14-s1-single-source-pinning §5.2.1, R-8, D-9/D-26).
//
// The adopted segment source's taxonomy is the segment axis of an S1 run; the
// labels/aliases are resolved per version so an older stored payload keeps its
// historical labels. Existing SEGMENTS / GENERIC_SEGMENTS in market-sizing.ts
// stay only as legacy defaults and are not a label source.
//
// Pure module: no DB, no I/O, no clock, no randomness. LLM cannot mint segment
// codes at runtime; an unregistered label is recorded as `unmapped_segments`.

import segmentTaxonomyData from "./segment-taxonomy.data.json";

export const SEGMENT_TAXONOMY_VERSION = "1.0.0";

export interface SegmentTaxonomyEntry {
  code: string;
  labels: { ko: string; en: string };
  aliases: string[];
  since: string;
}

const V1_ENTRIES = segmentTaxonomyData as unknown as readonly SegmentTaxonomyEntry[];

/** Versioned snapshots. A new taxonomy version appends an entry here; a stored
 *  payload's `taxonomyVersion` resolves against its own snapshot. */
export const SEGMENT_TAXONOMY_VERSIONS: Readonly<Record<string, readonly SegmentTaxonomyEntry[]>> = {
  "1.0.0": V1_ENTRIES,
};

/** Current/latest taxonomy entries. */
export const SEGMENT_TAXONOMY: readonly SegmentTaxonomyEntry[] = V1_ENTRIES;

/** Alias for consumers that import the registry as an explicit entries list. */
export const SEGMENT_TAXONOMY_ENTRIES = SEGMENT_TAXONOMY;

export const CURRENT_SEGMENT_CODES: readonly string[] = V1_ENTRIES.map((e) => e.code);

export interface ParsedSegmentTaxonomyVersion {
  version: string;
  entries: readonly SegmentTaxonomyEntry[];
}

/** Parse a stored taxonomy version. Accepts the canonical "x.y.z" form and the
 *  optional "v" prefix. Unknown strings are refused (never coerced to current). */
export function parseSegmentTaxonomyVersion(raw: string | null | undefined): ParsedSegmentTaxonomyVersion | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/^v/i, "");
  const entries = SEGMENT_TAXONOMY_VERSIONS[normalized];
  if (!entries) return null;
  return { version: normalized, entries };
}

export type SegmentLabelRefusal = "unmapped_segments" | "ambiguous" | "unknown_version";

export type SegmentLabelResolution =
  | { code: string; labels: { ko: string; en: string }; ruleId: string; version: string }
  | { reason: SegmentLabelRefusal };

export function normalizeSegmentLabelText(raw: string): string {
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

interface SegmentRule {
  entry: SegmentTaxonomyEntry;
  ruleId: string;
  priority: number;
}

function buildIndex(entries: readonly SegmentTaxonomyEntry[]): Map<string, SegmentRule[]> {
  const index = new Map<string, SegmentRule[]>();
  const add = (token: string, entry: SegmentTaxonomyEntry, ruleId: string, priority: number) => {
    if (!token) return;
    const list = index.get(token) ?? [];
    list.push({ entry, ruleId, priority });
    index.set(token, list);
  };
  for (const entry of entries) {
    const codeToken = normalizeSegmentLabelText(entry.code);
    add(codeToken, entry, `code:${slug(codeToken)}`, 0);
    const en = normalizeSegmentLabelText(entry.labels.en);
    add(en, entry, `label_en:${slug(en)}`, 1);
    const ko = normalizeSegmentLabelText(entry.labels.ko);
    add(ko, entry, `label_ko:${slug(ko)}`, 2);
    for (const alias of entry.aliases) {
      const n = normalizeSegmentLabelText(alias);
      add(n, entry, `alias:${slug(n)}`, 3);
    }
  }
  return index;
}

const INDEXES = new Map<string, Map<string, SegmentRule[]>>();
function indexForVersion(version: string): Map<string, SegmentRule[]> | null {
  const parsed = parseSegmentTaxonomyVersion(version);
  if (!parsed) return null;
  let index = INDEXES.get(parsed.version);
  if (!index) {
    index = buildIndex(parsed.entries);
    INDEXES.set(parsed.version, index);
  }
  return index;
}

/** Resolve one raw segment label against a specific taxonomy version. A null
 *  or empty version means the current taxonomy (legacy payloads without a
 *  version); an unknown non-empty version is refused, never guessed. */
export function resolveSegmentLabels(version: string | null | undefined, rawLabel: string): SegmentLabelResolution {
  const effectiveVersion = version == null || String(version).trim() === "" ? SEGMENT_TAXONOMY_VERSION : version;
  const parsed = parseSegmentTaxonomyVersion(effectiveVersion);
  if (!parsed) return { reason: "unknown_version" };
  const index = indexForVersion(effectiveVersion);
  if (!index) return { reason: "unknown_version" };
  if (typeof rawLabel !== "string") return { reason: "unmapped_segments" };
  const token = normalizeSegmentLabelText(rawLabel);
  if (!token) return { reason: "unmapped_segments" };
  const hits = index.get(token);
  if (!hits || hits.length === 0) return { reason: "unmapped_segments" };
  const codes = new Set(hits.map((h) => h.entry.code));
  if (codes.size > 1) return { reason: "ambiguous" };
  const best = [...hits].sort((a, b) => a.priority - b.priority || a.ruleId.localeCompare(b.ruleId))[0];
  return { code: best.entry.code, labels: best.entry.labels, ruleId: best.ruleId, version: parsed.version };
}

/** The national_uniform synthetic segment code (D-26). */
export const NATIONAL_TOTAL_SEGMENT_CODE = "national_total";
