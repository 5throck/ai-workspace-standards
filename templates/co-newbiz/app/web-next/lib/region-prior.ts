// Region-share prior — ONE named source, ranked down to by admissibility, or an
// explicit "there is none" (design 2026-12-14-region-share-benchmark-prior-design).
//
// Why this module exists: the step-3 region weights used to come from nothing but
// the model's own industry knowledge, while step 2 was already cross-checking
// named sources for the ANCHOR — and throwing their geography away. The sources
// that built the anchor can say "North America 31%, China 24%"; that is evidence
// already in the run, and the matrix was re-guessing it from zero.
//
// The evidence is recovered WITHOUT blending it (user decision 2026-12-14):
//   - candidates are the step-2 evidence pool itself (no second dataset, no
//     industry-profile field, no extra search query or extra LLM call — D1/D2/D3);
//   - hard exclusions (§3.2 H1–H6) decide ELIGIBILITY and remove a source from
//     consideration entirely — they are never a ranking penalty, because a distant
//     source that is merely outranked becomes rank 1 as soon as the good ones are
//     filtered away;
//   - admissibility uses ranking keys R1–R5, lexicographic (§3.4), and the descent
//     STOPS at the first qualifying source (§3.5) — the moment you want to
//     summarise the whole candidate list is the moment a weighted average starts
//     (D7 forbids every average, weighted or not);
//   - no qualifying source stores `state: "none"` with the pool size, the failed
//     keys and every skipped candidate (§3.7) — never a uniform fallback;
//   - same-tier disagreement above the conflict threshold stores BOTH splits,
//     keeps the R2–R5 winner, and leaves a human adjudication item (§3.6) — the
//     run continues, because "two reports disagree about geography" is a normal
//     state and stopping there would delete the allocation altogether.
//
// Everything here is pure: no LLM, no I/O, no clock, no randomness. The pipeline
// owns the calls and the storage; this module owns the arithmetic and the rules.

import { formatPct, pctPoints } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

function rp(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.regionPrior.${suffix}`, params);
}
import { legacyKoText, prose, type ProseRef } from "./localization/prose.ts";
import { renderFragment } from "./prompts.ts";
import { externalGroundingOfCandidate, type CandidateGroundingInput } from "./s1-grounding.ts";

// ── Thresholds — ONE place, each with the design section that fixes it ────────
// design §12 Q1 (user-approved 2026-12-14): the four honesty thresholds are
// 10 / 15 / 15 / 2. Q2 fixes the definition distance at 50% as an eligibility
// key. Changing any of these is a methodology decision, not a tuning knob: a
// lower value demands more justification and shows more disagreement, a higher
// one lets deviations pass unexplained.
/** Per-region deviation requiring its own written reason (design §3.4 D11). */
export const REGION_PRIOR_PER_REGION_PP = 10;
/** Total variation (½Σ|Δ|) requiring an overall structural reason (design §3.4 D11). */
export const REGION_PRIOR_TOTAL_VARIATION_PP = 15;
/** Same-tier conflict threshold between two admissible splits (design §3.6 D8). */
export const REGION_PRIOR_CONFLICT_PP = 15;
/** Maximum period distance between the split year and the anchor year (design §3.2 H3). */
export const REGION_PRIOR_PERIOD_YEARS = 2;
/** Maximum |estimate − anchorTotal| / anchorTotal for eligibility (design §3.2 H6). */
export const REGION_PRIOR_DEFINITION_GAP_PCT = 0.5;
/** A split's own sum tolerance: 6 × 0.5%p, the worst rounding of an integer-percent
 *  publication (design §3.3-1, H2). */
export const REGION_PRIOR_SUM_TOLERANCE_PP = 3.0;
/** A region total that deviates from the source's percentage distribution by
 *  more than this is a self-inconsistency (design §3.3-2; relative term). */
export const REGION_PRIOR_OWN_TOTAL_REL_TOLERANCE = 0.005;
/** The 0.001B grid floor of the relative term — a small market's rounding quantum
 *  (design §3.3-2: `max(0.005 × estimate, 0.01 × 6)`). */
export const REGION_PRIOR_OWN_TOTAL_ABS_FLOOR_B = 0.06;
/** "The model adopted the prior" — |Δ| at or below this is a quotation, not an
 *  estimate (design §3.4 D11 prior-adoption test). */
export const REGION_PRIOR_ADOPTION_PP = 0.01;
/** A genuine equal split and the manufactured one share this weight tolerance;
 *  the difference is the EVIDENCE, not the numbers (design §10 D15 + the
 *  read-time detector in market-sizing.ts). */
export const REGION_PRIOR_EQUAL_WEIGHT_TOLERANCE_PP = 0.01;
/** The baseline year the matrix's cells are built on (`baseline2026`). The anchor
 *  prompt asks for the 2026 global market size, so the anchor year is 2026 until
 *  the matrix gains a configurable baseline axis (design §3.4 R2 / H3). */
export const REGION_PRIOR_ANCHOR_YEAR = 2026;

/** Substantive-reason floor (design §5.4) — a deterministic anti-fabrication rule,
 *  not a quality review: length, placeholder stoplist, and magnitude/direction. */
export const REGION_PRIOR_MIN_REASON_CHARS = 12;
export const REGION_PRIOR_REASON_STOPLIST: ReadonlyArray<string> = regionPriorData.reasonStoplist;
const DIRECTION_MARKERS = regionPriorData.directionMarkers;

// ── Axes ─────────────────────────────────────────────────────────────────────
import regionPriorData from "./region-prior.data.json";
import { LEGACY_REGION_CODES, REGION_LABELS_EN, REGION_LABELS_KO } from "./region-taxonomy.ts";

/** The six region codes (legacy default axis, in display order). Derived from
 *  region-taxonomy — labels come from the registry, never a local table (F-8). */
export const PRIOR_REGION_CODES = LEGACY_REGION_CODES as readonly [
  "china",
  "apac_ex_china",
  "north_america",
  "europe",
  "mea",
  "latam_row",
];
export type PriorRegionCode = (typeof PRIOR_REGION_CODES)[number];

/** Korean labels for machine-built prompt/summary sentences, read from the
 *  region taxonomy registry (replaces the retired local literal table). */
export const PRIOR_REGION_LABELS_KO: Record<string, string> = REGION_LABELS_KO;

/** Publication tier (design §3.4 R4) — 1차 공시·협회 통계 are checkable against
 *  the issuer's own table, press summaries are second-hand, and an LLM prior has
 *  no issuer at all. */
export const PUBLICATION_TIERS: Record<string, number> = {
  company_filing: 0,
  trade_association: 1,
  commissioned_research: 2,
  trade_press: 3,
  generic_web: 4,
  llm_prior: 5,
};

/** Consensus membership (design §3.4 R1) — the source closest to the anchor is
 *  the one whose number IS the anchor's total; a split from an outlier-excluded
 *  source is not our market's split. */
export type ConsensusTier = 0 | 1 | 2;
export const CONSENSUS_TIER = {
  consensus: 0,
  dedupLoser: 1,
  outlierExcluded: 2,
} as const;

// ── Reading one source's split ───────────────────────────────────────────────

export type RegionSplitRejectionCode =
  "missing_regions" | "invalid_value" | "sum_out_of_tolerance" | "unmapped_regions" | "own_total_mismatch";

export interface RegionSplitReading {
  ok: true;
  /** The source's own published numbers, never normalized or rescaled (§4.1). */
  share: Record<string, number>;
  /** `passed` = sum and own-total both verified; `sum_only` = the source published
   *  percentages only, so the own-total test was IMPOSSIBLE — recorded as such
   *  rather than as a pass (design §3.3-2, "통과한 것처럼 적지 않는다"). */
  check: "passed" | "sum_only";
  sumPct: number;
  ownTotalGapPct: number | null;
  /** Axis codes the split was read against (default: legacy six). */
  codes: readonly string[];
}

export interface RegionSplitRejection {
  ok: false;
  code: RegionSplitRejectionCode;
  detail: string;
}

export type RegionSplitResult = RegionSplitReading | RegionSplitRejection;

const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round4 = (v: number): number => Math.round(v * 10000) / 10000;
const round3v = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Read one source's `region_split` against design §3.3 (V1):
 *  1. all six region codes present and finite/non-negative — a partial universe
 *     or a regional aggregate cannot be compared to a global anchor (H2);
 *  2. sum within ±3.0%p of 100 (§3.3-1);
 *  3. own-total cross-check when the source ALSO published regional $B figures —
 *     percentages-only sources get `sum_only`, never a fabricated pass (§3.3-2);
 *  4. the original-label interpretation must be recorded (`regionSplitMap`) —
 *     an unattributed mapping is exactly the R1 risk (an LLM inventing a
 *     mapping the publication never made), so its absence is a rejection.
 */
export function readRegionSplit(
  input: {
    raw: Record<string, number> | null | undefined;
    map?: string | null;
    estimate: number;
    /** Per-region $B figures, when the source published them alongside `%`. */
    regionSplitB?: Record<string, number> | null;
    /** Axis codes to read the split against (default: legacy six, D-5). */
    codes?: readonly string[];
  },
  locale = "ko",
): RegionSplitResult {
  const raw = input.raw;
  const codes = input.codes && input.codes.length > 0 ? input.codes : PRIOR_REGION_CODES;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: "missing_regions", detail: rp(locale, "split.noSplit") };
  }
  const share: Record<string, number> = {};
  const missing: string[] = [];
  for (const code of codes) {
    const v = (raw as Record<string, unknown>)[code];
    if (v === undefined || v === null) {
      missing.push(code);
      continue;
    }
    if (!isFiniteNum(v) || v < 0) {
      return { ok: false, code: "invalid_value", detail: `${code}=${String(v)}` };
    }
    share[code] = v;
  }
  if (missing.length > 0) {
    return { ok: false, code: "missing_regions", detail: rp(locale, "split.missing", { missing: missing.join(", ") }) };
  }
  const sumPct = round3v(codes.reduce((a, c) => a + share[c], 0));
  if (Math.abs(sumPct - 100) > REGION_PRIOR_SUM_TOLERANCE_PP) {
    return {
      ok: false,
      code: "sum_out_of_tolerance",
      detail: rp(locale, "split.sum", { sum: formatPct(sumPct, { unit: "percent" }) }),
    };
  }
  const map = typeof input.map === "string" ? input.map.trim() : "";
  if (!map) {
    return { ok: false, code: "unmapped_regions", detail: rp(locale, "split.unmapped") };
  }
  const splitB = input.regionSplitB;
  if (!splitB || typeof splitB !== "object") {
    return { ok: true, share, check: "sum_only", sumPct, ownTotalGapPct: null, codes };
  }
  let sumB = 0;
  for (const code of codes) {
    const v = (splitB as Record<string, unknown>)[code];
    if (!isFiniteNum(v) || v < 0) {
      return {
        ok: false,
        code: "invalid_value",
        detail: rp(locale, "split.regionTotal", { region: code, value: String(v) }),
      };
    }
    sumB += v;
  }
  const tolerance = Math.max(REGION_PRIOR_OWN_TOTAL_REL_TOLERANCE * input.estimate, REGION_PRIOR_OWN_TOTAL_ABS_FLOOR_B);
  if (Math.abs(sumB - input.estimate) > tolerance) {
    return {
      ok: false,
      code: "own_total_mismatch",
      detail: rp(locale, "split.ownTotal", { sum: round3v(sumB), estimate: round3v(input.estimate) }),
    };
  }
  const ownTotalGapPct = input.estimate > 0 ? round4((Math.abs(sumB - input.estimate) / input.estimate) * 100) : 0;
  return { ok: true, share, check: "passed", sumPct, ownTotalGapPct, codes };
}

// ── Eligibility (H1–H6) and ranking keys (R1–R5) ─────────────────────────────

/** One member of the step-2 evidence pool, as the pipeline knows it. */
export interface RegionPriorCandidate {
  label: string;
  url?: string | null;
  estimate: number;
  /** design §3.2 H1 — `revenue` is the only admissible basis (the anchor is USD
   *  revenue); a volume/unit-based split is a different quantity. */
  regionSplitBasis?: string | null;
  /** design §4.1 — publication type, for R4. */
  sourceType?: string | null;
  /** D-13 external-grounding metadata (H-P0 eligibility for a region split). */
  origin?: "recorded_reference" | "pool";
  capturedFrom?: "user" | "web_research" | "llm_prior";
  evidenceClass?: "verified" | "recollection";
  /** design §3.2 H3 / §3.4 R2 — the split's own reference year. */
  year?: number | null;
  /** design §4.1 — the published percentages (raw, stored as published). */
  regionSplit?: Record<string, number> | null;
  /** design §3.3-3 — the recorded interpretation of the source's own labels. */
  regionSplitMap?: string | null;
  /** Optional per-region $B figures for the own-total cross-check (§3.3-2). */
  regionSplitB?: Record<string, number> | null;
  /** design §3.4 R1 — this source's membership in the anchor's consensus set. */
  consensusTier?: ConsensusTier;
  /** design §3.4 R5 — web-grounded (true) before LLM prior (false). */
  web?: boolean;
  /** Position in the step-2 evidence pool, for the R5 identity tie-break. */
  poolIndex?: number;
  /** design §3.2 H4 — `false` means the candidate is not a step-2 pool member. */
  inPool?: boolean;
  /** R0 — 0 for a recorded user reference, 1 otherwise (default). */
  recordedReference?: 0 | 1;
  /** Per-value market geography judgement (D-21). */
  marketGeographyEvidence?: string | null;
  marketGeographyDeclared?: string | null;
}

export interface RegionPriorRankKeys {
  recordedReference?: 0 | 1;
  consensusTier: number;
  /** `null` when the split carries no usable year — never guessed. */
  periodDistance: number | null;
  definitionGapPct: number;
  publicationTier: number;
  /** web(0)/LLM(1) tier × 1000 + pool position, then label — a deterministic
   *  total order so two runs over the same pool never pick differently (D5/D6). */
  identityOrder: number;
}

export type RegionPriorSkipReason =
  | "no_split"
  | "outranked"
  | `h_excluded:${"unit_mismatch" | "partial_universe" | "period_far" | "period_unknown" | "outside_pool" | "self_inconsistent" | "definition_far" | "llm_prior_ineligible" | "ungrounded_source"}`;

export interface RegionPriorSkipped {
  label: string;
  url?: string;
  reason: RegionPriorSkipReason;
  /** Why, in the reviewer's terms (the failing key's own values). */
  detail?: string;
  year?: number | null;
  basis?: string | null;
  definitionGapPct?: number;
  rankKeys?: RegionPriorRankKeys;
}

export interface RegionPriorSelected {
  label: string;
  url?: string;
  estimate: number;
  year: number | null;
  /** The source's own published percentages — NOT a blend (D7). */
  share: Record<string, number>;
  rankKeys: RegionPriorRankKeys;
  /** D-13 — stored metadata re-checked deterministically by
   *  hasGroundedEqualShare; missing proof (older payloads) is false. */
  sourceGrounding?: {
    origin?: "recorded_reference" | "pool";
    capturedFrom?: "user" | "web_research" | "llm_prior";
    sourceType?: string | null;
    evidenceClass?: "verified" | "recollection";
    web?: boolean;
    url?: string | null;
  };
  checks: {
    sumOk: boolean;
    /** `null` = the own-total test was impossible (`sum_only`). */
    ownTotalOk: boolean | null;
    ownTotalGapPct: number | null;
    coverage: "global";
    splitCheck: "passed" | "sum_only";
  };
}

export interface RegionPriorConflictWith {
  label: string;
  url?: string;
  share: Record<string, number>;
  rankKeys: RegionPriorRankKeys;
  /** The largest per-region gap between the two splits, %p. */
  maxGapPp: number;
}

export interface RegionPriorDeviation {
  totalVariationPp: number;
  maxPp: number;
  regionsOverThreshold: string[];
  /** One structural sentence, when the run actually supplied one (§3.4 D11). */
  overallReason: string | null;
  /** TV above the threshold with no substantive overall reason — the reader and
   *  the summary must say so (never snapped, never hidden). */
  totalVariationUnexplained: boolean;
}

export interface RegionPrior {
  state: "selected" | "conflict" | "none" | "not_applicable";
  /** Present on `none` / `not_applicable` (§3.7, §7.4). */
  reason?: "no_qualifying_source" | "not_applicable";
  selected?: RegionPriorSelected;
  /** Both splits, by name, on `conflict` (§3.6) — never averaged. */
  conflictWith?: RegionPriorConflictWith[];
  /** Every candidate that was not chosen, with the key values and the reason. */
  skipped: RegionPriorSkipped[];
  pool: { evidenceSources: number; withSplit: number; admissible: number };
  thresholds: {
    perRegionPp: number;
    totalVariationPp: number;
    conflictPp: number;
    periodYears: number;
    definitionGapPct: number;
  };
  /** On `none` — what the descent looked for (§3.7). */
  searchedKeys?: string[];
  deviation?: RegionPriorDeviation;
  asOf: string;
}

const publicationTierOf = (c: RegionPriorCandidate): number => {
  const t = typeof c.sourceType === "string" ? c.sourceType.trim().toLowerCase() : "";
  if (t && t in PUBLICATION_TIERS) return PUBLICATION_TIERS[t];
  // No declared type: the origin is the only thing we know — an LLM prior has no
  // issuer, a web excerpt is a generic web page until the extractor says otherwise.
  return c.web === true ? PUBLICATION_TIERS.generic_web : PUBLICATION_TIERS.llm_prior;
};

const definitionGapOf = (c: RegionPriorCandidate, anchorTotal: number): number =>
  anchorTotal > 0 ? round4(Math.abs(c.estimate - anchorTotal) / anchorTotal) : 1;

const periodDistanceOf = (year: number | null | undefined, anchorYear: number): number | null =>
  isFiniteNum(year) ? Math.abs(year - anchorYear) : null;

interface CandidateEvaluation {
  candidate: RegionPriorCandidate;
  admissible: boolean;
  reason?: RegionPriorSkipReason;
  detail?: string;
  split?: RegionSplitReading;
  rankKeys?: RegionPriorRankKeys;
  definitionGapPct: number;
}

/** Compare two evaluations by the D-4/R-7 pinned order:
 *  R0 recorded reference → R2 period distance → R3 definition distance →
 *  R4 publication tier → R1 consensus tier → R5 identity → label. */
function compareCandidates(a: CandidateEvaluation, b: CandidateEvaluation): number {
  const ka = a.rankKeys as RegionPriorRankKeys;
  const kb = b.rankKeys as RegionPriorRankKeys;
  const r0a = ka.recordedReference ?? 1;
  const r0b = kb.recordedReference ?? 1;
  if (r0a !== r0b) return r0a - r0b;
  const pa = ka.periodDistance ?? Number.MAX_SAFE_INTEGER;
  const pb = kb.periodDistance ?? Number.MAX_SAFE_INTEGER;
  if (pa !== pb) return pa - pb;
  if (ka.definitionGapPct !== kb.definitionGapPct) return ka.definitionGapPct - kb.definitionGapPct;
  if (ka.publicationTier !== kb.publicationTier) return ka.publicationTier - kb.publicationTier;
  if (ka.consensusTier !== kb.consensusTier) return ka.consensusTier - kb.consensusTier;
  if (ka.identityOrder !== kb.identityOrder) return ka.identityOrder - kb.identityOrder;
  return a.candidate.label < b.candidate.label ? -1 : a.candidate.label > b.candidate.label ? 1 : 0;
}

/**
 * Apply the hard exclusions H1–H6 (design §3.2) to one pool member. Eligibility,
 * never a penalty: a rejected source is out of consideration entirely (D4).
 */
function evaluateCandidate(
  candidate: RegionPriorCandidate,
  ctx: { anchorTotal: number; anchorYear: number; index: number; codes?: readonly string[]; locale?: string },
): CandidateEvaluation {
  const base = {
    candidate,
    definitionGapPct: definitionGapOf(candidate, ctx.anchorTotal),
  };
  if (candidate.regionSplit === undefined || candidate.regionSplit === null) {
    return { ...base, admissible: false, reason: "no_split" };
  }
  // H4 — a split from outside the step-2 pool is not a candidate at all: its total
  // cannot be checked against the anchor and its year/definition may differ.
  if (candidate.inPool === false) {
    return { ...base, admissible: false, reason: "h_excluded:outside_pool" };
  }
  // H-P0 (D-13) — LLM prior / recollection / ungrounded candidates cannot turn
  // a region split into numbers; exclusions apply to every candidate.
  const grounding = externalGroundingOfCandidate(candidate as CandidateGroundingInput);
  if (!grounding.grounded) {
    return {
      ...base,
      admissible: false,
      reason: `h_excluded:${grounding.reason ?? "ungrounded_source"}` as RegionPriorSkipReason,
      detail:
        grounding.reason === "llm_prior_ineligible"
          ? rp(ctx.locale, "candidate.llmPrior")
          : rp(ctx.locale, "candidate.noVerifiedExternal"),
    };
  }
  // H1 — the anchor is USD revenue, so only a revenue-basis split is the same
  // quantity. A missing basis is not revenue (passing it silently is the defect).
  const basis = typeof candidate.regionSplitBasis === "string" ? candidate.regionSplitBasis.trim().toLowerCase() : "";
  if (basis !== "revenue") {
    return {
      ...base,
      admissible: false,
      reason: "h_excluded:unit_mismatch",
      detail: rp(ctx.locale, "candidate.basis", { basis: basis || rp(ctx.locale, "candidate.basisUnknown") }),
    };
  }
  // H3 — a split more than N years from the anchor describes a different market.
  const periodDistance = periodDistanceOf(candidate.year, ctx.anchorYear);
  if (periodDistance === null) {
    // No year: the period key cannot be verified, so it cannot pass. Recorded with
    // its own code (an undated split is not "far", it is unplaceable).
    return { ...base, admissible: false, reason: "h_excluded:period_unknown" };
  }
  if (periodDistance > REGION_PRIOR_PERIOD_YEARS) {
    return {
      ...base,
      admissible: false,
      reason: "h_excluded:period_far",
      detail: rp(ctx.locale, "candidate.period", { year: String(candidate.year ?? ""), anchor: ctx.anchorYear }),
    };
  }
  // H6 — a source whose own total is >50% off the anchor is talking about another
  // market (§3.2 H6). Recorded per candidate so a reviewer can recompute R3.
  if (base.definitionGapPct > REGION_PRIOR_DEFINITION_GAP_PCT) {
    return {
      ...base,
      admissible: false,
      reason: "h_excluded:definition_far",
      detail: rp(ctx.locale, "candidate.definitionGap", { gap: formatPct(base.definitionGapPct) }),
    };
  }
  // H2 (coverage + sum) and H5 (self-consistency) live in readRegionSplit: a
  // missing region or an unrecorded mapping is a partial universe; a sum or
  // own-total failure is the source contradicting itself.
  const split = readRegionSplit(
    {
      raw: candidate.regionSplit,
      map: candidate.regionSplitMap,
      estimate: candidate.estimate,
      regionSplitB: candidate.regionSplitB,
      codes: ctx.codes,
    },
    ctx.locale,
  );
  if (!split.ok) {
    const reason: RegionPriorSkipReason =
      split.code === "missing_regions" || split.code === "unmapped_regions"
        ? "h_excluded:partial_universe"
        : "h_excluded:self_inconsistent";
    return { ...base, admissible: false, reason, detail: split.detail };
  }
  const rankKeys: RegionPriorRankKeys = {
    ...(candidate.recordedReference !== undefined ? { recordedReference: candidate.recordedReference } : {}),
    consensusTier: candidate.consensusTier ?? CONSENSUS_TIER.consensus,
    periodDistance,
    definitionGapPct: base.definitionGapPct,
    publicationTier: publicationTierOf(candidate),
    identityOrder: (candidate.web === true ? 0 : 1) * 1000 + (candidate.poolIndex ?? ctx.index),
  };
  return { ...base, admissible: true, split, rankKeys };
}

const skippedOf = (e: CandidateEvaluation): RegionPriorSkipped => ({
  label: e.candidate.label,
  ...(e.candidate.url ? { url: e.candidate.url } : {}),
  reason: e.reason ?? "outranked",
  ...(e.detail ? { detail: e.detail } : {}),
  ...(e.candidate.year !== undefined ? { year: e.candidate.year } : {}),
  ...(e.candidate.regionSplitBasis ? { basis: e.candidate.regionSplitBasis } : {}),
  ...(e.reason === "h_excluded:definition_far" ? { definitionGapPct: e.definitionGapPct } : {}),
  ...(e.rankKeys ? { rankKeys: e.rankKeys } : {}),
});

const thresholdsOf = () => ({
  perRegionPp: REGION_PRIOR_PER_REGION_PP,
  totalVariationPp: REGION_PRIOR_TOTAL_VARIATION_PP,
  conflictPp: REGION_PRIOR_CONFLICT_PP,
  periodYears: REGION_PRIOR_PERIOD_YEARS,
  definitionGapPct: REGION_PRIOR_DEFINITION_GAP_PCT,
});

/**
 * The descent (design §3.5): filter the pool by eligibility, sort by R1–R5, take
 * the FIRST qualifying source and stop. Everything else is recorded in `skipped[]`
 * so a reviewer can recompute "why this source" from the stored payload (§7).
 */
export function selectRegionPrior(input: {
  pool: ReadonlyArray<RegionPriorCandidate>;
  anchorTotal: number;
  anchorYear?: number;
  asOf?: string;
  /** Axis codes the split must cover (default: legacy six) — D-5/D-15. */
  codes?: readonly string[];
  locale?: string;
}): RegionPrior {
  const anchorYear = input.anchorYear ?? REGION_PRIOR_ANCHOR_YEAR;
  const asOf = input.asOf ?? new Date().toISOString().slice(0, 10);
  const codes = input.codes && input.codes.length > 0 ? input.codes : PRIOR_REGION_CODES;
  const evaluated = input.pool.map((c, index) =>
    evaluateCandidate(c, { anchorTotal: input.anchorTotal, anchorYear, index, codes, locale: input.locale }),
  );
  const withSplit = input.pool.filter((c) => c.regionSplit !== undefined && c.regionSplit !== null).length;
  const admissible = evaluated.filter((e) => e.admissible).sort(compareCandidates);
  const base = {
    skipped: [] as RegionPriorSkipped[],
    pool: { evidenceSources: input.pool.length, withSplit, admissible: admissible.length },
    thresholds: thresholdsOf(),
    asOf,
  };
  if (admissible.length === 0) {
    return {
      state: "none",
      reason: "no_qualifying_source",
      ...base,
      skipped: evaluated.map(skippedOf),
      searchedKeys: ["region_split", "year", "source_type"],
    };
  }
  const winner = admissible[0];
  const split = winner.split as RegionSplitReading;
  const selected: RegionPriorSelected = {
    label: winner.candidate.label,
    ...(winner.candidate.url ? { url: winner.candidate.url } : {}),
    estimate: winner.candidate.estimate,
    year: isFiniteNum(winner.candidate.year) ? winner.candidate.year : null,
    share: split.share,
    rankKeys: winner.rankKeys as RegionPriorRankKeys,
    sourceGrounding: {
      ...(winner.candidate.origin !== undefined ? { origin: winner.candidate.origin } : {}),
      ...(winner.candidate.capturedFrom !== undefined ? { capturedFrom: winner.candidate.capturedFrom } : {}),
      ...(winner.candidate.sourceType !== undefined ? { sourceType: winner.candidate.sourceType } : {}),
      ...(winner.candidate.evidenceClass !== undefined ? { evidenceClass: winner.candidate.evidenceClass } : {}),
      ...(winner.candidate.web !== undefined ? { web: winner.candidate.web } : {}),
      ...(winner.candidate.url !== undefined ? { url: winner.candidate.url } : {}),
    },
    checks: {
      sumOk: true,
      ownTotalOk: split.check === "passed" ? true : null,
      ownTotalGapPct: split.ownTotalGapPct,
      coverage: "global",
      splitCheck: split.check,
    },
  };
  // Same-R1-tier conflict (design §3.6): a different equally-eligible source that
  // disagrees by more than the conflict threshold on ANY region. Both are stored;
  // the R2–R5 winner is kept; nothing is averaged.
  const conflictWith: RegionPriorConflictWith[] = [];
  for (const other of admissible.slice(1)) {
    if ((other.rankKeys as RegionPriorRankKeys).consensusTier !== selected.rankKeys.consensusTier) continue;
    const otherShare = (other.split as RegionSplitReading).share;
    let maxGapPp = 0;
    for (const code of codes) {
      maxGapPp = Math.max(maxGapPp, Math.abs((split.share[code] ?? 0) - (otherShare[code] ?? 0)));
    }
    if (maxGapPp > REGION_PRIOR_CONFLICT_PP) {
      conflictWith.push({
        label: other.candidate.label,
        ...(other.candidate.url ? { url: other.candidate.url } : {}),
        share: otherShare,
        rankKeys: other.rankKeys as RegionPriorRankKeys,
        maxGapPp: round3v(maxGapPp),
      });
    }
  }
  const skipped = evaluated
    .map((e) => (e === winner ? null : skippedOf(e)))
    .filter((x): x is RegionPriorSkipped => x !== null);
  return {
    state: conflictWith.length > 0 ? "conflict" : "selected",
    ...base,
    selected,
    ...(conflictWith.length > 0 ? { conflictWith } : {}),
    skipped,
  };
}

// ── Deviation — the pipeline computes it, the model never reports it (D10) ────

export interface RegionWeightBasisCell {
  code: string;
  /** The stored weight (%) after normalization, as the matrix will carry it. */
  weight: number;
  /** The model's one-sentence adjustment for this region. */
  adjustment: string;
}

export type WeightBasis = "prior" | "model" | "model_unexplained" | "ungrounded";

export interface RegionPriorApplication {
  regions: Array<{
    code: string;
    priorWeight?: number;
    weightDeviationPp?: number;
    weightBasis: WeightBasis;
  }>;
  deviation: RegionPriorDeviation;
  /** Regions over the per-region threshold whose reason fails the §5.4 floor. */
  missingJustification: string[];
}

/**
 * Does this sentence clear the §5.4 substance floor? Deterministic, deliberately
 * mechanical: length, the placeholder stoplist, and — for a threshold-exceeding
 * deviation — a magnitude (%p number) or a direction word. Passing it does not
 * make the sentence true (that is the audit's and the person's call).
 */
export function isSubstantiveJustification(text: string, deviationPp?: number): boolean {
  const t = typeof text === "string" ? text.trim() : "";
  if (t.length < REGION_PRIOR_MIN_REASON_CHARS) return false;
  const normalized = t.toLowerCase().replace(/\s+/g, " ").trim();
  if (REGION_PRIOR_REASON_STOPLIST.includes(normalized)) return false;
  if (deviationPp === undefined || Math.abs(deviationPp) <= REGION_PRIOR_PER_REGION_PP) return true;
  const hasMagnitude = /\d/.test(t) && /(%p|pp|퍼센트|%|포인트)/i.test(t);
  const hasDirection = DIRECTION_MARKERS.some((m) => normalized.includes(m));
  return hasMagnitude || hasDirection;
}

/**
 * Compute Δ_r and TV from the stored weights and the selected split, then classify
 * each region mechanically (design §4.1 `weightBasis`):
 *   |Δ| ≤ 0.01            → `prior`            (a quotation, not an estimate)
 *   |Δ| ≤ 10              → `model`
 *   |Δ| > 10 + reason ok  → `model`
 *   |Δ| > 10 + no reason  → `model_unexplained` (value kept — never snapped)
 *   no prior at all       → `ungrounded`
 * The model is never asked which kind it produced: it has an incentive to report a
 * quotation as an estimate.
 */
export function applyRegionPrior(input: {
  regions: ReadonlyArray<RegionWeightBasisCell>;
  prior: RegionPrior;
}): RegionPriorApplication {
  const share = input.prior.selected?.share;
  if (!share) {
    const regions = input.regions.map((r) => ({ code: r.code, weightBasis: "ungrounded" as WeightBasis }));
    return {
      regions,
      deviation: {
        totalVariationPp: 0,
        maxPp: 0,
        regionsOverThreshold: [],
        overallReason: null,
        totalVariationUnexplained: false,
      },
      missingJustification: [],
    };
  }
  const regions: RegionPriorApplication["regions"] = [];
  const missingJustification: string[] = [];
  let totalVariation = 0;
  let maxPp = 0;
  const overThreshold: string[] = [];
  let largest: { code: string; abs: number } | null = null;
  for (const r of input.regions) {
    const priorWeight = share[r.code];
    if (!isFiniteNum(priorWeight)) {
      // The prior does not cover this region — the deviation is undefined, and the
      // weight is therefore not attributable to the prior.
      regions.push({ code: r.code, weightBasis: "model" });
      continue;
    }
    const deviationPp = round3v(r.weight - priorWeight);
    const abs = Math.abs(deviationPp);
    totalVariation += abs / 2;
    maxPp = Math.max(maxPp, abs);
    if (!largest || abs > largest.abs) largest = { code: r.code, abs };
    const over = abs > REGION_PRIOR_PER_REGION_PP;
    if (over) overThreshold.push(r.code);
    const substantive = isSubstantiveJustification(r.adjustment, deviationPp);
    if (over && !substantive) missingJustification.push(r.code);
    const weightBasis: WeightBasis =
      abs <= REGION_PRIOR_ADOPTION_PP ? "prior" : over && !substantive ? "model_unexplained" : "model";
    regions.push({ code: r.code, priorWeight, weightDeviationPp: deviationPp, weightBasis });
  }
  const totalVariationPp = round3v(totalVariation);
  const maxRegion = largest as { code: string; abs: number } | null;
  const overTv = totalVariationPp > REGION_PRIOR_TOTAL_VARIATION_PP;
  // The overall structural reason is the reason attached to the region that moved
  // most — the only place the step-3 contract lets the model speak (§5.1 keeps the
  // JSON contract unchanged). Absent that, the breach is recorded, not interpreted.
  const largestCell = maxRegion ? input.regions.find((r) => r.code === maxRegion.code) : undefined;
  const overallReason =
    overTv && largestCell && isSubstantiveJustification(largestCell.adjustment, maxRegion?.abs)
      ? largestCell.adjustment.trim()
      : null;
  return {
    regions,
    deviation: {
      totalVariationPp,
      maxPp: round3v(maxPp),
      regionsOverThreshold: overThreshold,
      overallReason,
      totalVariationUnexplained: overTv && overallReason === null,
    },
    missingJustification,
  };
}

// ── Prompt text (design §5.1–§5.2) ───────────────────────────────────────────

const fmtShare = (share: Record<string, number>, codes: readonly string[] = PRIOR_REGION_CODES): string =>
  codes.map((code) => `${REGION_LABELS_EN[code] ?? code} ${formatPct(share[code], { unit: "percent" })}`).join(" · ");

/** Data/flags for the region-prior prompt fragment (English instruction lives
 * in prompt registry `_shared.s1_region_prior_block`). */
export function buildRegionPriorPromptParams(
  prior: RegionPrior,
  codes?: readonly string[],
): Record<string, string | number | boolean> {
  const axis = codes && codes.length > 0 ? codes : PRIOR_REGION_CODES;
  const base = {
    regionPriorNotApplicable: prior.state === "not_applicable",
    regionPriorNone: prior.state === "none" || !prior.selected,
    regionPriorSelected: prior.state !== "not_applicable" && prior.state !== "none" && !!prior.selected,
    regionPriorConflict: prior.state === "conflict" && !!prior.conflictWith?.length,
    priorSourceLabel: "",
    priorSourceYear: REGION_PRIOR_ANCHOR_YEAR,
    priorAnchorSizeB: "",
    priorShareLine: "",
    priorAxisTotal: 0,
    priorPerRegionThresholdPp: pctPoints(REGION_PRIOR_PER_REGION_PP, { unit: "percent" }),
    conflictSourceLabel: "",
    conflictSourceYear: REGION_PRIOR_ANCHOR_YEAR,
    conflictShareLine: "",
  };
  if (prior.state === "not_applicable" || prior.state === "none" || !prior.selected) return base;
  const s = prior.selected;
  base.priorSourceLabel = s.label;
  base.priorSourceYear = s.year ?? REGION_PRIOR_ANCHOR_YEAR;
  base.priorAnchorSizeB = s.estimate.toFixed(2);
  base.priorShareLine = fmtShare(s.share, axis);
  base.priorAxisTotal = round3v(axis.reduce((a, c) => a + (s.share[c] ?? 0), 0));
  if (prior.state === "conflict" && prior.conflictWith?.length) {
    const c = prior.conflictWith[0];
    base.conflictSourceLabel = c.label;
    base.conflictSourceYear = s.year ?? REGION_PRIOR_ANCHOR_YEAR;
    base.conflictShareLine = fmtShare(c.share);
  }
  return base;
}

/**
 * The step-3 constraint block. The prior is a CONSTRAINT, so it is placed before
 * the excerpts (which are background). On `none` the block is replaced by an
 * explicit sentence — never silently omitted, because a model that assumes a
 * prior exists will invent a plausible one and the reader will read it as
 * cross-checked (§5.2).
 */
export function buildRegionPriorPromptBlock(prior: RegionPrior, codes?: readonly string[]): string {
  return renderFragment("_shared.s1_region_prior_block", {
    params: buildRegionPriorPromptParams(prior, codes),
  });
}

export interface RegionPriorReaskParams {
  hasReask: boolean;
  params: Record<string, string | number | boolean>;
}

/** Data/flags for the re-ask fragment `_shared.s1_region_prior_reask`. */
export function buildReasonReaskParams(
  regions: ReadonlyArray<string>,
  totalVariationPp?: number,
): RegionPriorReaskParams {
  const hasMissingRegionReason = regions.length > 0;
  const hasTotalVariationReask = totalVariationPp !== undefined && totalVariationPp > REGION_PRIOR_TOTAL_VARIATION_PP;
  const labels = regions.map((c) => REGION_LABELS_EN[c] ?? c).join(", ");
  return {
    hasReask: hasMissingRegionReason || hasTotalVariationReask,
    params: {
      hasMissingRegionReason,
      reaskPerRegionThresholdPp: pctPoints(REGION_PRIOR_PER_REGION_PP, { unit: "percent" }),
      missingRegionLabels: labels,
      hasTotalVariationReask,
      reaskTotalVariationPp: hasTotalVariationReask ? pctPoints(totalVariationPp as number, { unit: "percent" }) : "",
      reaskTotalVariationThresholdPp: pctPoints(REGION_PRIOR_TOTAL_VARIATION_PP, { unit: "percent" }),
    },
  };
}

/** The re-ask fragment (design §5.4): the region list whose reason was missing,
 *  and/or the total-variation breach (D11). Empty only when neither applies. */
export function buildReasonReaskNote(regions: ReadonlyArray<string>, totalVariationPp?: number): string {
  const { hasReask, params } = buildReasonReaskParams(regions, totalVariationPp);
  if (!hasReask) return "";
  return renderFragment("_shared.s1_region_prior_reask", { params });
}

/** Code+params refs for the step-3 prior summary sentence (§6.4). The prior's
 * state is a mechanical fact of the run, so it is appended as code refs rather
 * than left to the model's rewrite. */
export function regionPriorSummaryRefs(prior: RegionPrior, deviation?: RegionPriorDeviation): ProseRef[] {
  if (prior.state === "not_applicable") return [prose("payload.s1.step3.prior.not_applicable")];
  if (prior.state === "none") {
    return [
      prose("payload.s1.step3.prior.none", {
        withSplit: prior.pool.withSplit,
        evidenceSources: prior.pool.evidenceSources,
      }),
    ];
  }
  const s = prior.selected as RegionPriorSelected;
  const year = s.year ?? REGION_PRIOR_ANCHOR_YEAR;
  if (prior.state === "conflict") {
    const c = prior.conflictWith?.[0];
    return [
      prose("payload.s1.step3.prior.conflict", {
        label: s.label,
        otherLabel: c?.label ?? rp("ko", "otherSource"),
        gap: pctPoints(c?.maxGapPp ?? REGION_PRIOR_CONFLICT_PP, { unit: "percent" }),
      }),
    ];
  }
  const d = deviation ?? {
    totalVariationPp: 0,
    maxPp: 0,
    regionsOverThreshold: [],
    overallReason: null,
    totalVariationUnexplained: false,
  };
  return [
    prose("payload.s1.step3.prior.selected", {
      label: s.label,
      year,
      maxDeviation: pctPoints(d.maxPp, { unit: "percent" }),
      totalVariation: pctPoints(d.totalVariationPp, { unit: "percent" }),
      adjustedCount: d.regionsOverThreshold.length,
    }),
  ];
}

/** Legacy string form of the step-3 prior summary sentence (old callers/tests):
 * renders the code refs in the ko master catalog. */
export function regionPriorSummaryLine(prior: RegionPrior, deviation?: RegionPriorDeviation): string {
  return regionPriorSummaryRefs(prior, deviation)
    .map((ref) => legacyKoText(ref.code, ref.params))
    .join("");
}

/** Code+params ref for the machine limitation sentence appended to step 7
 * (§6.4). Null when the prior is a clean selection (nothing to warn about). */
export function regionPriorLimitationRef(prior: RegionPrior): ProseRef | null {
  if (prior.state === "not_applicable") return null;
  if (prior.state === "none") return prose("payload.s1.limitations.region_prior_none");
  if (prior.state === "conflict") {
    const gap = prior.conflictWith?.[0]?.maxGapPp ?? REGION_PRIOR_CONFLICT_PP;
    return prose("payload.s1.limitations.region_prior_conflict", {
      gap: pctPoints(gap, { unit: "percent" }),
    });
  }
  return null;
}

/** Legacy string form (old callers/tests). */
export function regionPriorLimitation(prior: RegionPrior): string | null {
  const ref = regionPriorLimitationRef(prior);
  return ref ? legacyKoText(ref.code, ref.params) : null;
}

// ── The region note ('주요 조정') — the sentence must LEAD with the basis ─────
// design 2026-12-12-s1-consistency §5.6, Amendment 2026-12-14b. The previous
// composition opened with `균등 분배 17% 대비 ±N%p`, which reads as "a uniform
// allocation that was then adjusted" — false for every row whose weight is a
// quotation from the anchor's own evidence (`prior`) or an estimate benchmarked
// against it. The number was right; the sentence misrepresented the basis. The
// uniform comparison survives ONLY where it is the truth: a legacy
// uniform-fallback artifact (the read-time detector's signature).
export type RegionNoteBasis = WeightBasis | "legacy_uniform";

export interface RegionNoteInput {
  /** The stored (normalized, 3-dp) weight — never a pre-normalization value. */
  weight: number;
  basis: RegionNoteBasis;
  priorWeight?: number;
  weightDeviationPp?: number;
  /** The adopted prior — its label (and year, when stored) is named in the note. */
  prior?: Pick<RegionPrior, "state" | "selected" | "conflictWith">;
  /** How the model produced the weight. Omitted for a quotation (`prior`) and for
   *  a fallback artifact — in both cases the model did not choose the number. */
  weightOrigin?: string;
  /** The display-only uniform reference; used by the legacy branch alone. */
  evenSharePct: number;
  anchorTotal: number;
  /** The model's own one-sentence reason — appended, never rewritten (§5.6). */
  modelSentence: string;
}

const signedPp = (v: number): string => pctPoints(v, { unit: "percent", signed: true });

/** `label (year)` when the year was stored, the bare label otherwise — never a
 *  guessed year (the source record's null means unknown, not "this year"). */
const priorSourceName = (prior: RegionNoteInput["prior"]): string | null => {
  const s = prior?.selected;
  if (!s?.label) return null;
  return isFiniteNum(s.year) ? `${s.label} (${s.year})` : s.label;
};

/**
 * One sentence per row of the region table's '주요 조정' column. Mechanical first
 * ("기계 산출: 가중치 …"), then WHERE the weight came from — and only the basis
 * that actually produced it:
 *   prior             → quoted from the named source's split
 *   model             → moved from the named split, reason supplied
 *   model_unexplained → moved from the named split, NO reason supplied
 *   ungrounded        → no source near the anchor carried a split at all
 *   legacy_uniform    → the even split was a FALLBACK, not an adjustment
 * A conflict run must not read as a single agreed source (§6.2 chip).
 */
export function composeRegionNote(input: RegionNoteInput, locale = "ko"): string {
  const src = priorSourceName(input.prior);
  const p = input.priorWeight;
  const d = input.weightDeviationPp;
  const hasPrior = isFiniteNum(p) && isFiniteNum(d);
  const adopted = rp(locale, "note.adoptedSource");
  const anchorSource = rp(locale, "note.anchorSource");
  let basisClause: string;
  switch (input.basis) {
    case "prior":
      basisClause = hasPrior
        ? rp(locale, "note.priorCited", {
            source: src ?? adopted,
            weight: formatPct(p, { unit: "percent" }),
            deviation: signedPp(d),
          })
        : rp(locale, "note.priorCitedNoDeviation");
      break;
    case "model":
      basisClause = hasPrior
        ? rp(locale, "note.modelAdjusted", {
            source: src ?? adopted,
            weight: formatPct(p, { unit: "percent" }),
            deviation: signedPp(d),
          })
        : rp(locale, "note.modelNoSourceSplit", { source: src ?? anchorSource });
      break;
    case "model_unexplained":
      basisClause = hasPrior
        ? rp(locale, "note.modelUnexplained", {
            source: src ?? adopted,
            weight: formatPct(p, { unit: "percent" }),
            deviation: signedPp(d),
          })
        : rp(locale, "note.modelUnexplainedNoSplit");
      break;
    case "ungrounded":
      basisClause = rp(locale, "note.ungrounded");
      break;
    case "legacy_uniform":
      basisClause = rp(locale, "note.legacyUniform", {
        share: formatPct(input.evenSharePct, { unit: "percent" }),
      });
      break;
  }
  // A quotation and a fallback artifact have no model-estimate origin to state.
  const originClause =
    input.weightOrigin && input.basis !== "prior" && input.basis !== "legacy_uniform" ? ` · ${input.weightOrigin}` : "";
  // §6.2 chip — '복수 근거 불일치' means the adopted split is ONE of two that
  // disagree, so the note says so instead of implying a settled single source.
  const conflictClause =
    input.prior?.state === "conflict"
      ? rp(locale, "note.conflict", {
          others: input.prior.conflictWith?.map((c) => c.label).join("/") || rp(locale, "otherSource"),
          source: src ?? rp(locale, "note.aboveSource"),
        })
      : "";
  return (
    rp(locale, "note.machinePrefix", {
      weight: formatPct(input.weight, { unit: "percent" }),
      basis: basisClause,
    }) +
    originClause +
    conflictClause +
    rp(locale, "note.anchorAndBaseline", { anchor: input.anchorTotal.toFixed(2) }) +
    rp(locale, "note.modelAndUnverified", { modelSentence: input.modelSentence })
  );
}

export type RegionOriginKind = "none" | "explicit_zero" | "source_direct" | "web_excerpt" | "no_excerpt";
export type RegionModelSentenceKind = "llm" | "sources_direct" | "allocation_fallback";

export interface RegionNoteRefInput extends RegionNoteInput {
  originKind?: RegionOriginKind;
  originLabel?: string;
  modelSentenceKind?: RegionModelSentenceKind;
}

/** Code+params reference for the region note (ADR-0230 §8). New writes store
 * this instead of a localized string; legacy callers keep composeRegionNote(). */
export function composeRegionNoteRef(input: RegionNoteRefInput): ProseRef {
  const src = priorSourceName(input.prior);
  const p = input.priorWeight;
  const d = input.weightDeviationPp;
  const hasPrior = isFiniteNum(p) && isFiniteNum(d);
  const originKind: RegionOriginKind =
    input.basis === "prior" || input.basis === "legacy_uniform" ? "none" : (input.originKind ?? "none");
  const conflict = input.prior?.state === "conflict";
  const conflictLabels = input.prior?.conflictWith?.map((c) => c.label).join("/") || "";
  const sentenceKind = input.modelSentenceKind ?? "llm";
  return prose("payload.s1.region_note.composed", {
    weight: formatPct(input.weight, { unit: "percent" }),
    basis: input.basis === "legacy_uniform" ? "legacy_uniform" : input.basis,
    priorSource: src ?? "",
    hasSource: String(Boolean(src)),
    priorWeight: hasPrior ? formatPct(p, { unit: "percent" }) : "",
    hasDeviation: String(hasPrior),
    deviation: hasPrior || input.basis === "model" || input.basis === "model_unexplained" ? signedPp(d ?? 0) : "",
    evenShare: formatPct(input.evenSharePct, { unit: "percent" }),
    origin: originKind,
    originLabel: input.originLabel ?? "",
    conflict: conflict ? "conflict" : "none",
    conflictLabels,
    anchorTotal: input.anchorTotal.toFixed(2),
    modelSentenceKind: sentenceKind,
    modelSentence: sentenceKind === "llm" ? input.modelSentence : "",
  });
}

/**
 * Is this matrix's uniform structure explained by a NAMED source (design §10 D15)?
 * A genuinely equal split is legitimate and must not be flagged as the
 * manufactured fallback; the manufactured one has no source to point at. The
 * distinction is evidence, not arithmetic: a selected named split whose six
 * values are themselves equal, adopted region by region.
 */
export function hasGroundedEqualShare(prior: RegionPrior | undefined | null, codes?: readonly string[]): boolean {
  const share = prior?.selected?.share;
  if (!share || (prior?.state !== "selected" && prior?.state !== "conflict")) return false;
  // D-13 — the named equal split must be externally grounded; a missing proof
  // field (older payloads, including v15) is conservatively false.
  const proof = prior?.selected?.sourceGrounding;
  if (!proof || !externalGroundingOfCandidate(proof).grounded) return false;
  const axis = codes && codes.length > 0 ? codes : PRIOR_REGION_CODES;
  const values = axis.map((c) => share[c]).filter((v) => isFiniteNum(v));
  if (values.length !== axis.length) return false;
  const max = Math.max(...values);
  const min = Math.min(...values);
  // 부동소수 보정 — 16.67 − 16.66 은 0.010000000000001563 이다(감지기와 같은 이유).
  return max - min <= REGION_PRIOR_EQUAL_WEIGHT_TOLERANCE_PP + 1e-9;
}
