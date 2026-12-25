// Segment axis — where the segment dimension of the S1 matrix came from.
//
// Design of record: docs/designs/2026-12-14-segment-axis-source-first-design.md
// (DEC-20261214-07). One rule, in the user's words: when the anchor's evidence
// states a segmentation, THAT segmentation is the axis (준용). Only when no
// source states one is the axis produced by separate research — and then it is
// labelled as research and carries the sources the research used. The generic
// constant is the last resort and is labelled as having no basis at all.
//
// Why the label is part of the schema: "세그먼트는 출처에서 가져왔다"와 "우리가
// 리서치로 만들었다"는 같은 종류의 주장이 아니다. 라벨이 없으면 독자는 큐레이션
// 목록으로 만든 축을 그 산업의 공표 구분으로 읽는다 — 그것이 이 설계가 막는
// 일관성 결함이다. 필드 부재(규칙 이전 버전)는 `근거 미기록`이고, 이 모듈은
// 레거시 버전에 소급 라벨을 붙이는 함수를 제공하지 않는다(호환 = 가산만).

import { legacyKoText, prose, type ProseRef } from "./localization/prose.ts";

/** Where a version's segment axis came from. */
export type SegmentBasisKind = "source" | "research" | "generic";

/** One segment of the axis, in the source's (or the derivation's) order. */
export interface SegmentAxisEntry {
  code: string;
  label: string;
}

/** The segment taxonomy exactly as an excerpt stated it, parsed faithfully. */
export interface SourceTaxonomyEntry {
  /** The excerpt's own segment name, verbatim — never paraphrased. */
  name: string;
  /** The share the excerpt published for this segment (%), when it gave one. */
  share?: number;
}

/** A source whose excerpt states a segment taxonomy. */
export interface SegmentAxisSource {
  label: string;
  url?: string;
  year?: number;
  /** Index of the excerpt the taxonomy was read from (0-based). */
  excerptIndex: number;
  /** The source's own names in its own order — the audit trail of the axis. */
  quotedNames: string[];
  /** Published shares keyed by normalised code, when the excerpt gave them. */
  shares?: Record<string, number>;
  /** What the shares are shares OF (the excerpt's basis), when it said so. */
  shareBasis?: string;
}

/** One of the sources a research-based axis rests on. */
export interface SegmentAxisResearchSource {
  label: string;
  url?: string;
  kind: "curated_industry" | "web_research";
}

/** The basis record stored with the version (`SizingMatrix.segmentAxis`). */
export interface SegmentAxis {
  basis: SegmentBasisKind;
  /** Present on `source` — the named source, its link, and the excerpt index. */
  source?: SegmentAxisSource;
  /** Present on `research` — what the derivation rested on (may be empty). */
  researchSources?: SegmentAxisResearchSource[];
  /** Present on `research` — which derivation path produced the names. */
  derivation?: "curated" | "model";
}

// ── Reading a source's taxonomy ─────────────────────────────────────────────

/** A real axis needs at least two buckets; more than eight cannot be held in
 *  one matrix column set without collapsing readability. */
export const SEGMENT_TAXONOMY_MIN = 2;
export const SEGMENT_TAXONOMY_MAX = 8;
/** Longer than this is not a segment name — it is a sentence (malformed). */
export const SEGMENT_TAXONOMY_MAX_NAME = 80;

/**
 * Read a source's segment taxonomy from the extraction's raw value.
 *
 * Faithful, not forgiving: the ordering is preserved, the names are kept
 * verbatim, and shares are read only where the excerpt published one. Anything
 * malformed — not an array, too few/many entries, an entry with no name, a
 * share outside 0–100, a duplicated name — degrades the WHOLE taxonomy to
 * absent. A partially-repaired list would hand the model's guessing a place in
 * the axis and then label it "the source's own" (the defect this prevents):
 * absent means "this excerpt states no taxonomy", which is a fact.
 */
export function parseSegmentTaxonomy(raw: unknown): SourceTaxonomyEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length < SEGMENT_TAXONOMY_MIN || raw.length > SEGMENT_TAXONOMY_MAX) return undefined;
  const out: SourceTaxonomyEntry[] = [];
  for (const item of raw) {
    let name = "";
    let share: number | undefined;
    if (typeof item === "string") {
      name = item.trim();
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      name = typeof rec.name === "string" ? rec.name.trim() : "";
      const s = rec.share;
      if (s !== undefined && s !== null) {
        if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 100) return undefined;
        share = s;
      }
    } else {
      return undefined;
    }
    if (!name || name.length > SEGMENT_TAXONOMY_MAX_NAME) return undefined;
    out.push(share === undefined ? { name } : { name, share });
  }
  const distinct = new Set(out.map((e) => e.name.toLowerCase()));
  if (distinct.size !== out.length) return undefined;
  return out;
}

/**
 * `short_english_snake` code for a segment name, with the source's ordering and
 * label preserved. A name with no latin characters (a Korean-only excerpt) has
 * no honest english slug, so the code is positional (`seg_1`, `seg_2`) — the
 * label still carries the source's own name, and no invented translation ever
 * reaches the axis.
 */
export function segmentCodeOf(name: string, index: number): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24)
    .replace(/_+$/, "");
  return slug.length > 0 ? slug : `seg_${index + 1}`;
}

/** Normalise a parsed taxonomy into the matrix axis: codes deduplicated, order
 *  and labels untouched. Pure. */
export function taxonomyToSegments(entries: ReadonlyArray<SourceTaxonomyEntry>): SegmentAxisEntry[] {
  const used = new Set<string>();
  const out: SegmentAxisEntry[] = [];
  entries.forEach((entry, i) => {
    const base = segmentCodeOf(entry.name, i);
    let code = base;
    let n = 2;
    while (used.has(code)) {
      code = `${base.slice(0, 22)}_${n}`;
      n += 1;
    }
    used.add(code);
    out.push({ code, label: entry.name });
  });
  return out;
}

// ── Choosing WHICH source states the axis ───────────────────────────────────

/** A pool member that states a segment taxonomy. */
export interface SegmentTaxonomyCandidate {
  label: string;
  url?: string | null;
  year?: number | null;
  excerptIndex: number;
  taxonomy: SourceTaxonomyEntry[];
  shareBasis?: string | null;
  /** Evidence quality of the pool member that carries the taxonomy:
   *  0 = consensus source, 1 = duplicate-merge loser, 2 = outlier-excluded.
   *  Mirrors the region-prior candidate tiers: an excluded source's taxonomy
   *  stays a candidate (it is not deleted from the pool), it only ranks last. */
  evidenceTier: 0 | 1 | 2;
}

export interface SegmentTaxonomySelection {
  selected?: SegmentTaxonomyCandidate;
  /** Every candidate that was not chosen, with the key values that decided it. */
  skipped: Array<{ label: string; excerptIndex: number; evidenceTier: 0 | 1 | 2 }>;
  pool: { evidenceSources: number; withTaxonomy: number };
}

/**
 * Descend the pool and STOP at the first source that states a taxonomy: best
 * evidence tier first, then excerpt order, then label. Never blends two
 * sources' segmentations — a blended axis is nobody's published structure.
 */
export function selectSourceSegmentAxis(input: {
  candidates: ReadonlyArray<SegmentTaxonomyCandidate>;
  evidenceSources: number;
}): SegmentTaxonomySelection {
  const eligible = input.candidates.filter((c) => c.taxonomy.length >= SEGMENT_TAXONOMY_MIN);
  const ranked = [...eligible].sort(
    (a, b) =>
      a.evidenceTier - b.evidenceTier ||
      a.excerptIndex - b.excerptIndex ||
      (a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
  );
  const selection: SegmentTaxonomySelection = {
    skipped: [],
    pool: { evidenceSources: input.evidenceSources, withTaxonomy: eligible.length },
  };
  if (ranked.length === 0) return selection;
  selection.selected = ranked[0];
  selection.skipped = ranked.slice(1).map((c) => ({
    label: c.label,
    excerptIndex: c.excerptIndex,
    evidenceTier: c.evidenceTier,
  }));
  return selection;
}

/** The axis taken from the source: the normalised segments plus the basis
 *  record that says whose taxonomy (and which excerpt) this is. Undefined when
 *  the candidate's taxonomy cannot make an axis. */
export function sourceSegmentAxis(
  candidate: SegmentTaxonomyCandidate | undefined,
): { segments: SegmentAxisEntry[]; axis: SegmentAxis } | undefined {
  if (!candidate) return undefined;
  const segments = taxonomyToSegments(candidate.taxonomy);
  if (segments.length < SEGMENT_TAXONOMY_MIN) return undefined;
  const shares: Record<string, number> = {};
  candidate.taxonomy.forEach((entry, i) => {
    if (entry.share !== undefined) shares[segments[i].code] = entry.share;
  });
  return {
    segments,
    axis: {
      basis: "source",
      source: {
        label: candidate.label,
        ...(candidate.url ? { url: candidate.url } : {}),
        ...(candidate.year !== null && candidate.year !== undefined ? { year: candidate.year } : {}),
        excerptIndex: candidate.excerptIndex,
        quotedNames: candidate.taxonomy.map((e) => e.name),
        ...(Object.keys(shares).length > 0 ? { shares } : {}),
        ...(candidate.shareBasis ? { shareBasis: candidate.shareBasis } : {}),
      },
    },
  };
}

// ── Research fallback and the generic last resort ───────────────────────────

/** The step-1 derivation (curated industries first, then the model's own
 *  definition), with the sources it relied on. */
export interface SegmentResearch {
  segments: SegmentAxisEntry[];
  derivation: "curated" | "model";
  sources: SegmentAxisResearchSource[];
}

/**
 * Decide the axis in the governing order: **source → research → generic**.
 *
 * `sourceTaxonomy` wins outright when a pool source stated a taxonomy — the
 * axis IS that taxonomy. Otherwise the research derivation is used and is
 * labelled `research` with its sources; only when the derivation produced fewer
 * than two buckets does the generic constant apply, labelled `generic`.
 */
export function resolveSegmentAxis(input: {
  source?: { segments: SegmentAxisEntry[]; axis: SegmentAxis } | null;
  research?: SegmentResearch | null;
  genericSegments: ReadonlyArray<SegmentAxisEntry>;
}): { segments: SegmentAxisEntry[]; axis: SegmentAxis } {
  const src = input.source;
  if (src && src.axis.basis === "source" && src.axis.source && src.segments.length >= SEGMENT_TAXONOMY_MIN) {
    return src;
  }
  const research = input.research;
  if (research && research.segments.length >= SEGMENT_TAXONOMY_MIN) {
    return {
      segments: research.segments,
      axis: {
        basis: "research",
        derivation: research.derivation,
        researchSources: dedupeResearchSources(research.sources),
      },
    };
  }
  return {
    segments: input.genericSegments.map((s) => ({ code: s.code, label: s.label })),
    axis: { basis: "generic" },
  };
}

/** Deduplicate research sources — the same title can come back from two queries
 *  (and curated names can repeat across relations). The record lists a source
 *  once; the reason is a set, not a count of how often it matched. */
export function dedupeResearchSources(sources: ReadonlyArray<SegmentAxisResearchSource>): SegmentAxisResearchSource[] {
  const seen = new Set<string>();
  const out: SegmentAxisResearchSource[] = [];
  for (const s of sources) {
    const key = `${s.kind}:${s.url ?? ""}:${s.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** Code+params reference for the one summary line the version carries so the
 *  axis basis is not only in the reader's UI. Null for a legacy matrix (no
 *  basis recorded). */
export function segmentAxisSummaryRef(axis?: SegmentAxis | null): ProseRef | null {
  if (!axis) return null;
  if (axis.basis === "source" && axis.source) {
    const year = axis.source.year ? ` (${axis.source.year})` : "";
    return prose("payload.s1.segment_axis.source", {
      label: axis.source.label,
      year,
      excerptIndex: axis.source.excerptIndex,
    });
  }
  if (axis.basis === "research") {
    const names = (axis.researchSources ?? []).map((s) => s.label).join(", ");
    return names
      ? prose("payload.s1.segment_axis.research", {
          count: (axis.researchSources ?? []).length,
          names,
        })
      : prose("payload.s1.segment_axis.research_no_source");
  }
  return prose("payload.s1.segment_axis.generic");
}

/** Legacy string helper (old callers/tests): Korean master text of the code. */
export function segmentAxisSummaryLine(axis?: SegmentAxis | null): string {
  const ref = segmentAxisSummaryRef(axis);
  if (!ref) return "";
  return legacyKoText(ref.code, ref.params);
}
