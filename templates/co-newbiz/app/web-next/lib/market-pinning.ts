import type { ProseValue } from "./localization/prose.ts";
// S1 single-source pinning — pure selection, anchor, coherence gate and
// composition arithmetic (design 2026-12-14-s1-single-source-pinning,
// revised 2026-12-15; DEC-20261214-09; ADR-0217).
//
// This module is pure: no DB, no I/O, no clock, no randomness, no LLM. The
// pipeline, the seed route and the correction route all call the same
// functions so a stored matrix and a corrected one answer to one rule.
//
// The core rule: ONE nearest eligible source P pins every number. P's own size
// and CAGR make the 2026 anchor, the region axis, the segment split, the
// segment CAGR, the top-down consensus and the external forecast. An average,
// a median, a source ladder or a mechanical outlier exclusion never creates an
// anchor.

import { REGION_TAXONOMY_VERSION } from "./region-taxonomy.ts";
import { externalGroundingOfCandidate } from "./s1-grounding.ts";

export const HOME_MARKET_ISO = "KR";
export type MarketGeography = "domestic" | "global";

// ── Thresholds (D-1, D-2, D-10, D-11, fixed by owner 2026-12-14) ─────────────
/** Coherence gate tolerance: |g_comp(Y) − c_P| ≤ 1.5 pp/yr. */
export const COHERENCE_TOLERANCE_PP = 1.5;
export const COHERENCE_TOLERANCE_FRACTION = COHERENCE_TOLERANCE_PP / 100;
/** Soft definition distance limit (H-P4): 0.50 = 50 %. */
export const DEFINITION_DISTANCE_MAX = 0.5;
/** Forward projection window from 2026: +5 years (2027..2031). */
export const PERIOD_FORWARD_YEARS = 5;
/** Backward projection window from 2026: -4 years (2022..2025). */
export const PERIOD_BACKWARD_YEARS = 4;
/** Base year of the matrix (baseline2026). */
export const PINNING_BASE_YEAR = 2026;

/** Fail-closed code for an active recorded reference missing its base fields. */
export const LEGACY_REFERENCE_FAILURE_CODE = "reference_legacy_incomplete";

/** null = within horizon; "forward" | "backward" = outside on that side. */
export function periodHorizonBreach(year: number): "forward" | "backward" | null {
  const delta = year - PINNING_BASE_YEAR;
  if (delta > PERIOD_FORWARD_YEARS) return "forward";
  if (delta < -PERIOD_BACKWARD_YEARS) return "backward";
  return null;
}

/** Out-of-range detail naming the direction and limit (+5y max / -4y max). */
export function periodTooFarDetail(year: number): string {
  const breach = periodHorizonBreach(year);
  if (breach === "forward") return `${year} vs ${PINNING_BASE_YEAR} (+${PERIOD_FORWARD_YEARS}y max)`;
  if (breach === "backward") return `${year} vs ${PINNING_BASE_YEAR} (-${PERIOD_BACKWARD_YEARS}y max)`;
  return `${year} vs ${PINNING_BASE_YEAR}`;
}

export type LegacyReferenceField = "base_year" | "base_size_b" | "market_geography";

export interface LegacyReferenceLike {
  base_year?: number | null;
  base_size_b?: number | null;
  market_geography?: string | null;
}

/** Missing fields, in stable order. Empty array = complete (not legacy incomplete). */
export function legacyIncompleteReferenceFields(row: LegacyReferenceLike): LegacyReferenceField[] {
  const missing: LegacyReferenceField[] = [];
  if (typeof row.base_year !== "number" || !Number.isFinite(row.base_year)) missing.push("base_year");
  if (typeof row.base_size_b !== "number" || !Number.isFinite(row.base_size_b) || !(row.base_size_b > 0))
    missing.push("base_size_b");
  if (row.market_geography !== "domestic" && row.market_geography !== "global") missing.push("market_geography");
  return missing;
}

export function isLegacyIncompleteReference(row: LegacyReferenceLike): boolean {
  return legacyIncompleteReferenceFields(row).length > 0;
}
/** Country share-sum tolerance: min(n × 0.5pp, 3.0pp). */
export const COUNTRY_SHARE_TOLERANCE_PER_COUNTRY_PP = 0.5;
export const COUNTRY_SHARE_TOLERANCE_MAX_PP = 3.0;
/** Country size-sum tolerance: max(0.005 × S_total, $0.06B). */
export const COUNTRY_SIZE_TOLERANCE_REL = 0.005;
export const COUNTRY_SIZE_TOLERANCE_ABS_B = 0.06;
/** Derived-row recomputation tolerance. */
export const COUNTRY_DERIVED_TOLERANCE = 1e-6;
/** Region-rollup reconciliation tolerance used by the S2 coverage contract. */
export const TAU_COUNTRY_TOTAL = 0.005;

export const PUBLICATION_TIERS: Record<string, number> = {
  company_filing: 0,
  // D-4/D-5 additive source_type mapping — new keys only; every pre-existing
  // source_type keeps its exact publication tier.
  government_official: 0,
  research_institute: 1,
  academic: 1,
  broker_research: 2,
  trade_association: 1,
  commissioned_research: 2,
  trade_press: 3,
  generic_web: 4,
  llm_prior: 5,
};

export type PublicationTier = 0 | 1 | 2 | 3 | 4 | 5;

/** Deterministic source_type mapping for trusted-domain registry categories (D-5 additive). */
export const SOURCE_TYPE_FOR_CATEGORY: Record<string, string> = {
  government_official: "government_official",
  financial_disclosure: "company_filing",
  research_institute: "research_institute",
  broker_research: "broker_research",
  industry_association: "trade_association",
  market_research: "commissioned_research",
  trade_press: "trade_press",
  generic_web: "generic_web",
};

export function sourceTypeForCategory(category: string | null | undefined): string | undefined {
  const key = typeof category === "string" ? category.trim() : "";
  return key && key in SOURCE_TYPE_FOR_CATEGORY ? SOURCE_TYPE_FOR_CATEGORY[key] : undefined;
}

/** Publication tier for a source_type string (null when unknown — caller applies the default). */
export function publicationTierForSourceType(sourceType: string | null | undefined): number | null {
  const t = typeof sourceType === "string" ? sourceType.trim().toLowerCase() : "";
  return t && t in PUBLICATION_TIERS ? PUBLICATION_TIERS[t] : null;
}
export type ConsensusTier = 0 | 1 | 2;

// ── Market geography judgement (D-21, F-3) ───────────────────────────────────
export type GeographyState = "stated_domestic" | "stated_global" | "ambiguous";

export interface GeographyJudgement {
  state: GeographyState;
  ruleId: string;
}

const DOMESTIC_TOKENS = [
  "south korea",
  "republic of korea",
  "korea",
  "대한민국",
  "한국",
  "국내",
  "국내 시장",
  "domestic",
];
const GLOBAL_TOKENS = ["global", "worldwide", "world market", "world", "세계", "글로벌", "전 세계"];

/**
 * Deterministic token rule over stored evidence text (D-21). Exact match only:
 * both token families or neither is `ambiguous`; never inferred by majority or
 * by an LLM.
 */
export function judgeGeographyFromEvidence(evidence: string | null | undefined): GeographyJudgement {
  const raw = typeof evidence === "string" ? evidence.normalize("NFKC").toLowerCase() : "";
  if (!raw.trim()) return { state: "ambiguous", ruleId: "token:none" };
  const hasDomestic = DOMESTIC_TOKENS.some((t) => raw.includes(t.toLowerCase()));
  const hasGlobal = GLOBAL_TOKENS.some((t) => raw.includes(t.toLowerCase()));
  if (hasDomestic && !hasGlobal) return { state: "stated_domestic", ruleId: "token:domestic" };
  if (hasGlobal && !hasDomestic) return { state: "stated_global", ruleId: "token:global" };
  return { state: "ambiguous", ruleId: hasDomestic ? "token:both" : "token:none" };
}

export interface CandidateGeographyInput {
  evidence?: string | null;
  declared?: string | null;
  /** A total × share value we derived ourselves is never a size candidate (D-21). */
  derivedFromTotalShare?: boolean;
}

export function judgeCandidateGeography(input: CandidateGeographyInput): GeographyJudgement & {
  derivedFromTotalShare: boolean;
} {
  const derived = input.derivedFromTotalShare === true;
  const declared = typeof input.declared === "string" ? input.declared.trim().toLowerCase() : "";
  if (declared === "domestic")
    return { state: "stated_domestic", ruleId: "declared:domestic", derivedFromTotalShare: derived };
  if (declared === "global")
    return { state: "stated_global", ruleId: "declared:global", derivedFromTotalShare: derived };
  if (input.evidence != null) {
    return { ...judgeGeographyFromEvidence(input.evidence), derivedFromTotalShare: derived };
  }
  return { state: "ambiguous", ruleId: "token:none", derivedFromTotalShare: derived };
}

export function geographyMatches(
  analysisGeography: MarketGeography,
  state: GeographyState,
): { ok: boolean; reason?: "geography_ambiguous" | "scope_mismatch" | "not_stated_domestic" } {
  if (state === "ambiguous") return { ok: false, reason: "geography_ambiguous" };
  if (analysisGeography === "domestic") {
    return state === "stated_domestic" ? { ok: true } : { ok: false, reason: "scope_mismatch" };
  }
  return state === "stated_global" ? { ok: true } : { ok: false, reason: "scope_mismatch" };
}

// ── Anchor reverse projection (equation (1)) ─────────────────────────────────
export interface Anchor2026 {
  anchorTotal: number;
  method: "same_year" | "projected";
  factor: number;
  backCast?: boolean;
}

export interface AnchorInput {
  sizeB: number;
  year: number;
  cagr?: number | null;
}

/**
 * A = S_P × (1 + c_P)^(2026 − y_P) using P's OWN c_P (equation (1)).
 * same year → factor 1; y_P > 2026 → back-cast (negative exponent, R-3(d)).
 * Returns null when the anchor cannot be made (non-positive size, missing year,
 * or y_P ≠ 2026 without c_P).
 */
export function resolveAnchor2026(input: AnchorInput): Anchor2026 | null;
export function resolveAnchor2026(sizeB: number, year: number, cagr?: number | null): Anchor2026 | null;
export function resolveAnchor2026(
  inputOrSize: AnchorInput | number,
  yearArg?: number,
  cagrArg?: number | null,
): Anchor2026 | null {
  const input: AnchorInput =
    typeof inputOrSize === "number" ? { sizeB: inputOrSize, year: yearArg as number, cagr: cagrArg } : inputOrSize;
  const { sizeB, year } = input;
  const cagr = input.cagr;
  if (typeof sizeB !== "number" || !Number.isFinite(sizeB) || sizeB <= 0) return null;
  if (typeof year !== "number" || !Number.isFinite(year)) return null;
  if (year === PINNING_BASE_YEAR) {
    return { anchorTotal: sizeB, method: "same_year", factor: 1 };
  }
  if (periodHorizonBreach(year) !== null) return null;
  if (typeof cagr !== "number" || !Number.isFinite(cagr)) return null;
  const base = 1 + cagr;
  if (base <= 0) return null;
  const exponent = PINNING_BASE_YEAR - year;
  const factor = base ** exponent;
  if (!Number.isFinite(factor) || factor <= 0) return null;
  const out: Anchor2026 = { anchorTotal: sizeB * factor, method: "projected", factor };
  if (year > PINNING_BASE_YEAR) out.backCast = true;
  return out;
}

export function size2026Of(candidate: { sizeB: number; year: number; cagr?: number | null }): number | null {
  const a = resolveAnchor2026(candidate);
  return a ? a.anchorTotal : null;
}

// ── Candidate pool and ranking (R0→R2→R3→R4→R1→R5→label) ─────────────────────
export interface PrimarySourceCandidate {
  label: string;
  url?: string | null;
  /** "recorded_reference" for an active market_external_reference row; "pool" otherwise. */
  origin: "recorded_reference" | "pool";
  /** captured_from of a recorded reference; pool candidates are web_research/llm_prior. */
  capturedFrom?: "user" | "web_research" | "llm_prior";
  referenceId?: string;
  /** Finite positive size in USD billions, when the source published one. */
  sizeB?: number | null;
  year?: number | null;
  cagr?: number | null;
  sourceType?: string | null;
  web?: boolean;
  poolIndex?: number;
  /** Hard fields (D-2/H-P9). Defaults: revenue / size / USD / nominal. */
  basis?: string | null;
  sizeMetric?: string | null;
  currency?: string | null;
  nominal?: boolean | null;
  /** Per-value geography evidence (D-21/F-3). */
  marketGeographyEvidence?: string | null;
  marketGeographyDeclared?: string | null;
  derivedFromTotalShare?: boolean;
  geographyState?: GeographyState;
  geographyRuleId?: string;
  /** Records that this candidate carries a region split (used by fallback selection). */
  regionSplit?: Record<string, number> | null;
  regionSplitBasis?: string | null;
  regionSplitMap?: string | null;
  regionSplitCheck?: string | null;
  /** Records a published segment split (+ CAGRs) for the fallback segment source. */
  segmentSplit?: {
    shares: Record<string, number>;
    cagrs?: Record<string, number>;
    labels?: Record<string, string>;
    taxonomyVersion?: string;
    sumPct?: number;
  } | null;
  /** Future published sizes S_P(T) (e.g. an external reference's target year size). */
  futureSizes?: Array<{ year: number; sizeB: number }>;
  /** Country-level figures published by this source (§6.2). */
  countryFigures?: Array<Record<string, unknown>>;
  /** Recorded reference coherence pre-check result. */
  incoherent?: { gapPpPerYear: number; tolerancePp: number } | null;
  /** Set for a candidate already known retired (person-retired source). */
  retired?: boolean;
  /** True when this candidate lost a duplicate collapse (dedup loser). */
  dedupLoser?: boolean;
  /** Anchor evidence class carried from step 2 (DEC-20261214-08) — recollections
   *  never enter the peer-median definition reference (they are not evidence). */
  evidenceClass?: "verified" | "recollection";
  /** Explicit inability to place the candidate inside the step-2 pool. */
  inPool?: boolean;
}

export interface PrimaryRankKeys {
  recordedReference: 0 | 1;
  consensusTier: ConsensusTier;
  periodDistance: number;
  definitionFit: number | "unassessable_small_pool";
  publicationTier: number;
  identityOrder: number;
}

export type PrimarySkipReason =
  | "llm_prior_ineligible"
  | "ungrounded_source"
  | "no_size"
  | "no_year"
  | "reverse_projection_impossible"
  | "definition_far"
  | "outside_pool"
  | "retired"
  | "outranked"
  | "period_too_far"
  | "scope_mismatch"
  | "not_stated_domestic"
  | "geography_ambiguous"
  | "hard_field_mismatch"
  | "dedup_loser"
  | "auto_captured_reference"
  | string;

export interface PrimarySourceSkipped {
  label: string;
  url?: string;
  referenceId?: string;
  reason: PrimarySkipReason;
  detail?: string;
  rankKeys?: PrimaryRankKeys;
}

export interface RankedPrimaryCandidate {
  candidate: PrimarySourceCandidate;
  size2026: number;
  rankKeys: PrimaryRankKeys;
  publicationTier: number;
  consensusTier: ConsensusTier;
  definitionGap: number | null;
  recordedReference: 0 | 1;
}

export interface PrimarySourceSelected {
  label: string;
  url?: string | null;
  origin: "recorded_reference" | "pool";
  raw: { sizeB: number; year: number; cagr?: number; sourceType?: string };
  toAnchor2026: Anchor2026;
  rankKeys: PrimaryRankKeys;
  definitionFitMethod: string;
  /** Internal metadata not stored inside primarySource (pipeline uses it for gates). */
  capturedFrom?: "user" | "web_research" | "llm_prior";
  referenceId?: string;
  futureSizes: Array<{ year: number; sizeB: number }>;
  candidate: PrimarySourceCandidate;
}

export interface UserReferenceConflict {
  code: "reference_incomplete" | "reference_scope_mismatch" | "reference_incoherent" | "reference_scope_unspecified";
  referenceId?: string;
  label: string;
  detail: string;
}

export interface SourceSelectionResult {
  selected: PrimarySourceSelected | null;
  ranked: RankedPrimaryCandidate[];
  skipped: PrimarySourceSkipped[];
  poolSize: number;
  poolEmpty: boolean;
  /** Candidates that passed H-P0 external grounding (before other H-P filters). */
  externalCandidateCount: number;
  definitionMedian: number | null;
  peerPoolSize: number;
  definitionFitMethod: string;
  /** Active user (captured_from='user') recorded reference that makes the run block (D-7). */
  userReferenceConflict: UserReferenceConflict | null;
  asOf: string;
}

export interface CompareCandidateLike {
  label?: string;
  recordedReference?: number;
  periodDistance?: number | null;
  definitionGap?: number | null;
  definitionFit?: number | string | null;
  definitionGapPct?: number | null;
  publicationTier: number;
  consensusTier: number;
  identityOrder: number;
}

function definitionKey(c: CompareCandidateLike): number | null {
  if (typeof c.definitionGap === "number" && Number.isFinite(c.definitionGap)) return c.definitionGap;
  if (typeof c.definitionFit === "number" && Number.isFinite(c.definitionFit)) return c.definitionFit;
  if (typeof c.definitionGapPct === "number" && Number.isFinite(c.definitionGapPct)) return c.definitionGapPct;
  return null;
}

/**
 * Lexicographic comparison, pinned (D-4/R-7):
 *   R0 recorded reference → R2 period distance → R3 definition distance →
 *   R4 publication tier → R1 consensus tier → R5 identity → label.
 * R3 is skipped when either side has no definition distance (small peer pool
 * omits R3 rather than faking a 0).
 */
export function compareCandidates(a: CompareCandidateLike, b: CompareCandidateLike): number {
  const r0a = typeof a.recordedReference === "number" ? a.recordedReference : 1;
  const r0b = typeof b.recordedReference === "number" ? b.recordedReference : 1;
  if (r0a !== r0b) return r0a - r0b;
  const pa =
    typeof a.periodDistance === "number" && Number.isFinite(a.periodDistance)
      ? a.periodDistance
      : Number.MAX_SAFE_INTEGER;
  const pb =
    typeof b.periodDistance === "number" && Number.isFinite(b.periodDistance)
      ? b.periodDistance
      : Number.MAX_SAFE_INTEGER;
  if (pa !== pb) return pa - pb;
  const da = definitionKey(a);
  const db = definitionKey(b);
  if (da !== null && db !== null && da !== db) return da - db;
  if (a.publicationTier !== b.publicationTier) return a.publicationTier - b.publicationTier;
  if (a.consensusTier !== b.consensusTier) return a.consensusTier - b.consensusTier;
  if (a.identityOrder !== b.identityOrder) return a.identityOrder - b.identityOrder;
  const la = a.label ?? "";
  const lb = b.label ?? "";
  return la < lb ? -1 : la > lb ? 1 : 0;
}

const publicationTierOf = (c: PrimarySourceCandidate): number => {
  const t = typeof c.sourceType === "string" ? c.sourceType.trim().toLowerCase() : "";
  if (t && t in PUBLICATION_TIERS) return PUBLICATION_TIERS[t];
  if (c.capturedFrom === "llm_prior") return PUBLICATION_TIERS.llm_prior;
  return c.web === true || c.origin === "recorded_reference"
    ? PUBLICATION_TIERS.generic_web
    : PUBLICATION_TIERS.llm_prior;
};

const medianOf = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

export const DEFINITION_FIT_METHOD = "peer_median_dedup_2026_expressible";

export interface SelectPrimarySourceInput {
  candidates: ReadonlyArray<PrimarySourceCandidate>;
  marketGeography: MarketGeography;
  /** When true the selector proceeds despite an ineligible user reference (waiver exit). */
  ignoreUserReferenceConflict?: boolean;
  asOf?: string;
}

/**
 * D-P1/D-4/D-6/D-7 selection: eligibility filters remove candidates (recorded
 * with a reason), ranking keys order the remainder, and the first one is P.
 * Zero eligible candidates → selected null, never a fabricated $1.0B.
 */
export function selectPrimarySource(input: SelectPrimarySourceInput): SourceSelectionResult {
  const asOf = input.asOf ?? new Date().toISOString();
  const candidates = input.candidates.filter((c) => typeof c.label === "string");
  const poolEmpty = candidates.length === 0;

  // Resolve each candidate's per-value geography judgement once.
  const geoOf = (c: PrimarySourceCandidate) => {
    if (c.geographyState) return { state: c.geographyState, ruleId: c.geographyRuleId ?? "provided" };
    if (c.marketGeographyDeclared != null && String(c.marketGeographyDeclared).trim() !== "") {
      return judgeCandidateGeography({ declared: c.marketGeographyDeclared, evidence: c.marketGeographyEvidence });
    }
    return judgeCandidateGeography({ evidence: c.marketGeographyEvidence });
  };

  // Peer-median pool (D-3/R-7): same scope + same hard fields + dedup-collapsed
  // + 2026-expressible, BEFORE H-P4 (definition distance is not yet applied).
  const hardFieldsOk = (c: PrimarySourceCandidate): boolean => {
    const basis = (c.basis ?? "revenue").toString().trim().toLowerCase();
    const metric = (c.sizeMetric ?? "size").toString().trim().toLowerCase();
    const currency = (c.currency ?? "USD").toString().trim().toUpperCase();
    const nominal = c.nominal ?? true;
    return basis === "revenue" && metric === "size" && currency === "USD" && nominal === true;
  };
  const externalCandidateCount = candidates.filter((c) => externalGroundingOfCandidate(c).grounded).length;
  const peerSizes: number[] = [];
  for (const c of candidates) {
    if (c.dedupLoser === true) continue;
    // D-1 H-P0 — recollection and LLM-prior/ungrounded candidates never
    // influence the peer median or rank anywhere.
    if (!externalGroundingOfCandidate(c).grounded) continue;
    if (c.inPool === false) continue;
    if (c.retired === true) continue;
    const g = geoOf(c);
    if (!geographyMatches(input.marketGeography, g.state).ok) continue;
    if (!hardFieldsOk(c)) continue;
    if (!isFiniteNum(c.sizeB) || c.sizeB <= 0) continue;
    if (!isFiniteNum(c.year)) continue;
    const s2026 = size2026Of({ sizeB: c.sizeB, year: c.year, cagr: c.cagr ?? null });
    if (s2026 === null) continue;
    peerSizes.push(s2026);
  }
  const peerPoolSize = peerSizes.length;
  const definitionMedian = peerPoolSize >= 3 ? medianOf(peerSizes) : null;

  interface Eval {
    candidate: PrimarySourceCandidate;
    index: number;
    ok: boolean;
    reason?: PrimarySkipReason;
    detail?: string;
    ranked?: RankedPrimaryCandidate;
  }
  const evals: Eval[] = candidates.map((c, index) => {
    const base = { candidate: c, index } as Eval;
    const skip = (reason: PrimarySkipReason, detail?: string): Eval => ({ ...base, ok: false, reason, detail });
    if (c.retired === true) return skip("retired");
    if (c.inPool === false) return skip("outside_pool");
    if (c.dedupLoser === true) return skip("dedup_loser");
    // H-P0 — external grounding (D-1): only verified web/research or a valid
    // human-recorded reference may become an anchor; LLM prior/recollection is
    // never eligible.
    const grounding = externalGroundingOfCandidate(c);
    if (!grounding.grounded) {
      return skip(
        grounding.reason as PrimarySkipReason,
        grounding.reason === "llm_prior_ineligible"
          ? "LLM prior/recollection — not externally grounded"
          : "no verified external source URL/evidence",
      );
    }
    // H-P1 — finite positive size + confirmed year.
    if (!isFiniteNum(c.sizeB) || c.sizeB <= 0) return skip("no_size");
    if (!isFiniteNum(c.year)) return skip("no_year");
    // H-P10 — period horizon (D-1): y=2026 uncapped; forward ≤ +5, backward ≤ -4.
    const periodDistance = Math.abs(c.year - PINNING_BASE_YEAR);
    if (periodHorizonBreach(c.year) !== null) {
      return skip("period_too_far", periodTooFarDetail(c.year));
    }
    // H-P2 — 2026 expressible: y=2026 or own c_P present.
    const anchor = resolveAnchor2026({ sizeB: c.sizeB, year: c.year, cagr: c.cagr ?? null });
    if (anchor === null) return skip("reverse_projection_impossible");
    // H-P9 — hard fields (D-2). A geography mismatch is reported as its own code.
    const g = geoOf(c);
    const geoCheck = geographyMatches(input.marketGeography, g.state);
    if (!geoCheck.ok) {
      return skip(geoCheck.reason as PrimarySkipReason, `geography ${g.state} (${g.ruleId})`);
    }
    if (!hardFieldsOk(c)) {
      return skip(
        "hard_field_mismatch",
        `basis=${c.basis ?? "revenue"} metric=${c.sizeMetric ?? "size"} currency=${c.currency ?? "USD"} nominal=${String(c.nominal ?? true)}`,
      );
    }
    // D-21/H-P8 — a derived total × share is never a domestic size candidate.
    if (c.derivedFromTotalShare === true && input.marketGeography === "domestic") {
      return skip("not_stated_domestic");
    }
    // H-P4 — soft definition distance against the peer median (only n ≥ 3).
    // R1 consensus tier 2 (peer-median outlier: >3× / <1/3) keeps eligibility
    // per R-7 even though its distance exceeds the soft limit; it is sorted
    // last by R1 instead of being removed from the pool.
    const size2026 = anchor.anchorTotal;
    let definitionGap: number | null = null;
    let definitionFit: number | "unassessable_small_pool";
    let consensusTier: ConsensusTier = 0;
    if (
      definitionMedian !== null &&
      definitionMedian > 0 &&
      (size2026 > 3 * definitionMedian || size2026 < definitionMedian / 3)
    ) {
      consensusTier = 2;
    }
    if (definitionMedian !== null && definitionMedian > 0) {
      definitionGap = round6(Math.abs(size2026 - definitionMedian) / definitionMedian);
      definitionFit = definitionGap;
      if (definitionGap > DEFINITION_DISTANCE_MAX && consensusTier !== 2) {
        return skip("definition_far", `definition gap ${(definitionGap * 100).toFixed(2)}%`);
      }
    } else {
      definitionFit = "unassessable_small_pool";
    }
    const identityOrder = (c.web === true || c.origin === "recorded_reference" ? 0 : 1) * 1000 + (c.poolIndex ?? index);
    const recordedReference: 0 | 1 = c.origin === "recorded_reference" && c.capturedFrom === "user" ? 0 : 1;
    const rankKeys: PrimaryRankKeys = {
      recordedReference,
      consensusTier,
      periodDistance,
      definitionFit,
      publicationTier: publicationTierOf(c),
      identityOrder,
    };
    return {
      ...base,
      ok: true,
      ranked: {
        candidate: c,
        size2026,
        rankKeys,
        publicationTier: rankKeys.publicationTier,
        consensusTier,
        definitionGap,
        recordedReference,
      },
    };
  });

  // D-7 user recorded reference: an ineligible user reference blocks (unless waived).
  let userReferenceConflict: UserReferenceConflict | null = null;
  for (const e of evals) {
    if (e.candidate.origin !== "recorded_reference" || e.candidate.capturedFrom !== "user") continue;
    if (e.ok) {
      if (e.candidate.incoherent) {
        userReferenceConflict = {
          code: "reference_incoherent",
          referenceId: e.candidate.referenceId,
          label: e.candidate.label,
          detail: `implied vs stated CAGR gap ${e.candidate.incoherent.gapPpPerYear}pp > ${e.candidate.incoherent.tolerancePp}pp`,
        };
      }
      continue;
    }
    const c = e.candidate;
    let code: UserReferenceConflict["code"] = "reference_incomplete";
    if (c.incoherent) code = "reference_incoherent";
    else if (
      e.reason === "geography_ambiguous" &&
      c.marketGeographyEvidence == null &&
      c.marketGeographyDeclared == null
    ) {
      code = "reference_scope_unspecified";
    } else if (
      e.reason === "scope_mismatch" ||
      e.reason === "geography_ambiguous" ||
      e.reason === "not_stated_domestic"
    ) {
      code = "reference_scope_mismatch";
    }
    userReferenceConflict = {
      code,
      referenceId: c.referenceId,
      label: c.label,
      detail: e.detail ?? e.reason ?? "ineligible recorded reference",
    };
  }

  const eligible = evals.filter((e) => e.ok && e.ranked).map((e) => e.ranked as RankedPrimaryCandidate);
  eligible.sort((a, b) => compareCandidates(a.rankKeys, b.rankKeys));
  // compareCandidates carries no label; tie-break with label for determinism.
  eligible.sort((a, b) => {
    const c = compareCandidates(a.rankKeys, b.rankKeys);
    if (c !== 0) return c;
    return a.candidate.label < b.candidate.label ? -1 : a.candidate.label > b.candidate.label ? 1 : 0;
  });

  // Skip rows: every non-winner with its reason (winner excluded).
  const winner = eligible[0] ?? null;
  const blockedByUserRef = userReferenceConflict !== null && input.ignoreUserReferenceConflict !== true;
  const selected: PrimarySourceSelected | null = blockedByUserRef || !winner ? null : toSelected(winner);

  const winnerCandidate = winner?.candidate;
  const skipped: PrimarySourceSkipped[] = [];
  for (const e of evals) {
    if (e.ok && e.ranked && e.candidate === winnerCandidate) continue;
    const c = e.candidate;
    const baseSkip = {
      label: c.label,
      ...(c.url ? { url: c.url } : {}),
      ...(c.referenceId ? { referenceId: c.referenceId } : {}),
    };
    if (!e.ok) {
      // Auto-captured references are pool candidates; a rejection keeps its H-P code
      // and names the auto-capture origin in the detail (R-5).
      const autoRef = c.origin === "recorded_reference" && c.capturedFrom !== "user";
      skipped.push({
        ...baseSkip,
        reason: e.reason ?? "outside_pool",
        ...(e.detail ? { detail: e.detail } : {}),
        ...(autoRef ? { detail: `${e.detail ? `${e.detail}; ` : ""}auto_captured_reference` } : {}),
      });
      continue;
    }
    const r = e.ranked as RankedPrimaryCandidate;
    skipped.push({
      ...baseSkip,
      reason: "outranked",
      detail: "eligible but ranked below the selected primary",
      rankKeys: r.rankKeys,
    });
  }

  return {
    selected,
    ranked: eligible,
    skipped,
    poolSize: candidates.length,
    poolEmpty,
    externalCandidateCount,
    definitionMedian,
    peerPoolSize,
    definitionFitMethod: DEFINITION_FIT_METHOD,
    userReferenceConflict,
    asOf,
  };
}

function toSelected(winner: RankedPrimaryCandidate): PrimarySourceSelected {
  const c = winner.candidate;
  const raw: PrimarySourceSelected["raw"] = {
    sizeB: c.sizeB as number,
    year: c.year as number,
    ...(isFiniteNum(c.cagr) ? { cagr: c.cagr } : {}),
    ...(c.sourceType ? { sourceType: c.sourceType } : {}),
  };
  const anchor = resolveAnchor2026({ sizeB: raw.sizeB, year: raw.year, cagr: raw.cagr ?? null }) as Anchor2026;
  return {
    label: c.label,
    url: c.url ?? null,
    origin: c.origin,
    raw,
    toAnchor2026: anchor,
    rankKeys: winner.rankKeys,
    definitionFitMethod: DEFINITION_FIT_METHOD,
    capturedFrom: c.capturedFrom,
    referenceId: c.referenceId,
    futureSizes: c.futureSizes ? [...c.futureSizes] : [],
    candidate: c,
  };
}

// ── Coherence gate in CAGR space (D-1/R-1/R-2/R-3) ───────────────────────────
export type CoherenceStatus = "pass" | "fail" | "not_applicable";

export interface CoherenceLevelBand {
  upperPct: number;
  lowerPct: number;
  clampedFloor?: boolean;
}

export interface PrimarySourceCoherencePayload {
  status: CoherenceStatus;
  checkYear?: number;
  alternateYears?: Array<{ year: number; gComp: number; gImplied?: number }>;
  primarySizeAtY?: number;
  projectedAtY?: number;
  gComp?: number;
  gImplied?: number;
  primaryCagr?: number;
  gapPpPerYear?: number;
  impliedGapPpPerYear?: number;
  tolerancePp?: number;
  levelBand?: CoherenceLevelBand;
  basis?: "composition" | "cagr_only";
  compositionOrigin?: "primary" | "segment_source";
  reason?: string;
}

export interface PrimarySourceCoherenceResult extends PrimarySourceCoherencePayload {
  violations: Array<{ code: "SOURCE_COHERENCE"; detail: string }>;
  blocked: boolean;
  degraded: boolean;
  coherence: PrimarySourceCoherencePayload;
}

export interface CompositionInput {
  anchorTotal: number;
  /** Segment shares normalised by caller (Σ = 1) OR raw shares (sumPct provided). */
  shares: Record<string, number>;
  /** Segment CAGR fractions keyed by segment. */
  cagrs: Record<string, number>;
}

export function normalizeShares(shares: Record<string, number>): Record<string, number> {
  let sum = 0;
  for (const v of Object.values(shares)) if (isFiniteNum(v) && v > 0) sum += v;
  if (!(sum > 0)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(shares)) {
    if (isFiniteNum(v) && v > 0) out[k] = v / sum;
  }
  return out;
}

/** T(Y) = Σ_s A·ŝ_s·(1+g_s)^(Y−2026). */
export function compositionTotalAt(input: CompositionInput, year: number): number {
  const shares = normalizeShares(input.shares);
  const n = year - PINNING_BASE_YEAR;
  let total = 0;
  for (const [seg, share] of Object.entries(shares)) {
    const g = input.cagrs[seg];
    if (!isFiniteNum(g)) continue;
    total += input.anchorTotal * share * (1 + g) ** n;
  }
  return total;
}

export function compositionCagr(input: CompositionInput, year: number): number | null {
  const n = year - PINNING_BASE_YEAR;
  if (!(n > 0) || !(input.anchorTotal > 0)) return null;
  const t = compositionTotalAt(input, year);
  if (!(t > 0)) return null;
  const g = (t / input.anchorTotal) ** (1 / n) - 1;
  return Number.isFinite(g) ? g : null;
}

/** Display level band — c_P-dependent and asymmetric (R-2). */
export function levelBandFor(primaryCagr: number, years: number): CoherenceLevelBand {
  const n = years;
  const onePlus = 1 + primaryCagr;
  if (!(onePlus > 0) || !Number.isFinite(n)) return { upperPct: 0, lowerPct: 0 };
  const upperPct = ((onePlus + COHERENCE_TOLERANCE_FRACTION) / onePlus) ** n - 1;
  const lowerBase = onePlus - COHERENCE_TOLERANCE_FRACTION;
  if (lowerBase <= 0) return { upperPct, lowerPct: -1, clampedFloor: true };
  return { upperPct, lowerPct: (lowerBase / onePlus) ** n - 1 };
}

import { catalogText } from "./localization/prose.ts";

export interface CoherenceGateInput {
  anchorTotal: number;
  /** Primary's stated CAGR (fraction) — null when the source only gave a size. */
  primaryCagr?: number | null;
  primaryYear?: number;
  /** Primary size at primaryYear (used for two-point implied CAGR at y_P = 2026). */
  primarySizeB?: number;
  /** Published future sizes S_P(T) with T > 2026. */
  futureSizes?: ReadonlyArray<{ year: number; sizeB: number }>;
  /** Active recorded reference target year (gate decision table c). */
  preferredTargetYear?: number | null;
  /** Composition backing the segment growth (normalised or raw shares + free CAGRs). */
  composition?: CompositionInput | null;
  /** F = P → composition comes from P itself; F ≠ P → segment source fallback. */
  compositionOrigin: "primary" | "segment_source";
  /** Whether a composition exists at all (false when no segment source/no split). */
  noCompositionReason?: string;
}

/**
 * R-3 gate decision table:
 *  (a) y_P=2026 + future S_P(T) + no c_P → two-point implied CAGR is c_P
 *  (b) c_P only, no future S_P(T) → not_applicable basis "cagr_only"
 *  (c) multiple future years → reference targetYear if present, else largest T
 *  (d) handled by resolveAnchor2026 (back-cast)
 *  (e) F≠P failure → degraded (not blocked)
 *  (f) F=P failure → hard block
 */
export function checkPrimarySourceCoherence(input: CoherenceGateInput): PrimarySourceCoherenceResult {
  const origin = input.compositionOrigin;
  const tolerancePp = COHERENCE_TOLERANCE_PP;
  const finish = (payload: PrimarySourceCoherencePayload): PrimarySourceCoherenceResult => {
    const failed = payload.status === "fail";
    const violations = failed
      ? [
          {
            code: "SOURCE_COHERENCE" as const,
            detail:
              catalogText("ko", "components.marketPinning.detail.compositeCagr", {
                gcomp: ((payload.gComp ?? 0) * 100).toFixed(2),
                primary: ((payload.primaryCagr ?? 0) * 100).toFixed(2),
                gap: (payload.gapPpPerYear ?? 0).toFixed(2),
                tolerance: tolerancePp,
              }) + (origin === "segment_source" ? " (segment source divergence — degraded)" : ""),
          },
        ]
      : [];
    return {
      ...payload,
      violations,
      blocked: failed && origin === "primary",
      degraded: failed && origin === "segment_source",
      coherence: payload,
    };
  };

  const futureSizes = (input.futureSizes ?? []).filter(
    (f) => isFiniteNum(f.year) && f.year > PINNING_BASE_YEAR && isFiniteNum(f.sizeB) && f.sizeB > 0,
  );
  const primaryCagrRaw = isFiniteNum(input.primaryCagr) ? input.primaryCagr : null;

  // Choose the single gate year T (R-3(c)).
  let chosen: { year: number; sizeB: number } | null = null;
  if (futureSizes.length > 0) {
    const preferred =
      isFiniteNum(input.preferredTargetYear) && input.preferredTargetYear > PINNING_BASE_YEAR
        ? futureSizes.find((f) => Math.round(f.year) === Math.round(input.preferredTargetYear as number))
        : undefined;
    chosen = preferred ?? [...futureSizes].sort((a, b) => b.year - a.year)[0];
  }

  if (!chosen) {
    if (primaryCagrRaw !== null) {
      return finish({
        status: "not_applicable",
        basis: "cagr_only",
        primaryCagr: primaryCagrRaw,
        tolerancePp,
        compositionOrigin: origin,
        reason: "cagr_only",
      });
    }
    return finish({
      status: "not_applicable",
      compositionOrigin: origin,
      tolerancePp,
      reason: input.noCompositionReason ?? "no_forward_statement",
    });
  }

  const T = Math.round(chosen.year);
  const n = T - PINNING_BASE_YEAR;
  const sAtT = chosen.sizeB;
  const A = input.anchorTotal;
  if (!(A > 0) || !(n > 0) || !(sAtT > 0)) {
    return finish({
      status: "not_applicable",
      checkYear: T,
      compositionOrigin: origin,
      tolerancePp,
      reason: "invalid_gate_inputs",
    });
  }
  const gImplied = (sAtT / A) ** (1 / n) - 1;
  // (a) no stated c_P with y_P = 2026 + future S_P(T): use the two-point implied CAGR.
  const cP = primaryCagrRaw !== null ? primaryCagrRaw : gImplied;
  const basisUsed: "composition" | "cagr_only" = "composition";

  if (!input.composition) {
    return finish({
      status: "not_applicable",
      checkYear: T,
      primarySizeAtY: sAtT,
      gImplied,
      primaryCagr: cP,
      tolerancePp,
      basis: basisUsed,
      compositionOrigin: origin,
      reason: input.noCompositionReason ?? "no_segment_source",
    });
  }

  const T_Y = compositionTotalAt(input.composition, T);
  const gComp = compositionCagr(input.composition, T);
  if (gComp === null) {
    return finish({
      status: "not_applicable",
      checkYear: T,
      primarySizeAtY: sAtT,
      gImplied,
      primaryCagr: cP,
      tolerancePp,
      basis: basisUsed,
      compositionOrigin: origin,
      reason: "no_composition",
    });
  }
  const gapPp = Math.abs(gComp - cP) * 100;
  const impliedGapPp = Math.abs(gComp - gImplied) * 100;
  const pass = gapPp <= tolerancePp + 1e-9;
  const alternateYears = futureSizes
    .filter((f) => Math.round(f.year) !== T)
    .sort((a, b) => a.year - b.year)
    .map((f) => {
      const y = Math.round(f.year);
      const gC = compositionCagr(input.composition as CompositionInput, y);
      const gI = (f.sizeB / A) ** (1 / (y - PINNING_BASE_YEAR)) - 1;
      return {
        year: y,
        ...(gC !== null ? { gComp: gC } : {}),
        ...(Number.isFinite(gI) ? { gImplied: gI } : {}),
      };
    })
    .filter((x): x is { year: number; gComp: number; gImplied?: number } => typeof x.gComp === "number");

  return finish({
    status: pass ? "pass" : "fail",
    checkYear: T,
    ...(alternateYears.length ? { alternateYears } : {}),
    primarySizeAtY: sAtT,
    projectedAtY: T_Y,
    gComp,
    gImplied,
    primaryCagr: cP,
    gapPpPerYear: Math.round(gapPp * 1000) / 1000,
    impliedGapPpPerYear: Math.round(impliedGapPp * 1000) / 1000,
    tolerancePp,
    levelBand: levelBandFor(cP, n),
    basis: basisUsed,
    compositionOrigin: origin,
  });
}

// ── Recorded reference coherence check (PUT 422 / pipeline D-7) ──────────────
export interface ReferenceCoherenceInput {
  baseYear?: number | null;
  baseSizeB?: number | null;
  externalSizeB?: number | null;
  targetYear?: number | null;
  externalCagrPct?: number | null;
}

export interface ReferenceCoherenceResult {
  applicable: boolean;
  coherent: boolean;
  gapPpPerYear?: number;
  tolerancePp: number;
  impliedCagrPct?: number;
}

export function checkReferenceCoherence(input: ReferenceCoherenceInput): ReferenceCoherenceResult {
  const tolerancePp = COHERENCE_TOLERANCE_PP;
  const { baseYear, baseSizeB, externalSizeB, targetYear, externalCagrPct } = input;
  if (
    !isFiniteNum(baseYear) ||
    !isFiniteNum(baseSizeB) ||
    !(baseSizeB > 0) ||
    !isFiniteNum(externalSizeB) ||
    !(externalSizeB > 0) ||
    !isFiniteNum(targetYear) ||
    !(targetYear > baseYear) ||
    !isFiniteNum(externalCagrPct)
  ) {
    return { applicable: false, coherent: true, tolerancePp };
  }
  const impliedCagrPct = ((externalSizeB / baseSizeB) ** (1 / (targetYear - baseYear)) - 1) * 100;
  if (!Number.isFinite(impliedCagrPct)) return { applicable: false, coherent: true, tolerancePp };
  const gap = Math.abs(impliedCagrPct - externalCagrPct);
  return {
    applicable: true,
    coherent: gap <= tolerancePp + 1e-9,
    gapPpPerYear: Math.round(gap * 1000) / 1000,
    tolerancePp,
    impliedCagrPct: Math.round(impliedCagrPct * 1000) / 1000,
  };
}

// ── Matrix-level pinning gate (seed / corrections / recompute) ───────────────
export interface PinningGateResult {
  violations: Array<{
    code: "SOURCE_COHERENCE" | "COUNTRY_RECONCILIATION" | "SCOPE_COHERENCE" | "PIN_ANCHOR_MISMATCH";
    detail: string;
  }>;
  warnings: Array<{ code: string; detail: string; section?: string; row?: string }>;
  coherence?: PrimarySourceCoherencePayload;
  blocked: boolean;
  degraded: boolean;
  degradation?: { code: string; detail: string };
}

interface MatrixLikeForPinning {
  marketGeography?: MarketGeography | null;
  anchor: { total: number };
  regions: Array<{ code: string; weight: number; mix?: Record<string, number> }>;
  baseline2026: Record<string, Record<string, number>>;
  cagrBase: Record<string, Record<string, number>>;
  segments?: Array<{ code: string }>;
  primarySource?: {
    label: string;
    url?: string | null;
    raw?: { sizeB: number; year: number; cagr?: number };
    toAnchor2026?: { anchorTotal: number };
  };
  sourcePinning?: {
    state?: string;
    waiver?: { actor: string; reason: string; at: string; decId: string; scope: string; expiresAt?: string } | null;
    waived?: boolean;
    coherence?: PrimarySourceCoherencePayload;
    countryCapture?: { status?: string; reconciliation?: string } | null;
    degradation?: { code: string; detail: ProseValue };
  } | null;
  consistency?: { warnings?: Array<{ code: string; detail: ProseValue; section?: string; row?: string }> };
}

/**
 * Re-run the source-coherence gate against a stored/corrected matrix's OWN
 * values. Used by seed and corrections (design §10.3, §8.4): the gate cannot be
 * bypassed by seeding or correcting a pinned matrix.
 */
export function checkMatrixPinningGates(
  matrix: MatrixLikeForPinning,
  opts: { mode?: "keep" | "unpin"; unpinReason?: string } = {},
): PinningGateResult {
  const violations: PinningGateResult["violations"] = [];
  const warnings: Array<{ code: string; detail: string; section?: string; row?: string }> = [];
  const pin = matrix.sourcePinning;
  const primary = matrix.primarySource;
  if (!pin || !primary) {
    return { violations, warnings, blocked: false, degraded: false };
  }
  // Unpinned matrices are not coherence-validated (unpin mode sets not_applicable).
  if (pin.state === "unpinned") {
    return {
      violations,
      warnings,
      coherence: {
        ...(pin.coherence ?? { status: "not_applicable" }),
        status: "not_applicable",
        reason: pin.coherence?.reason ?? opts.unpinReason ?? "unpinned",
      },
      blocked: false,
      degraded: false,
    };
  }
  if (opts.mode === "unpin") {
    return {
      violations,
      warnings,
      coherence: {
        ...(pin.coherence ?? { status: "not_applicable" }),
        status: "not_applicable",
        reason: opts.unpinReason ?? pin.coherence?.reason ?? "unpinned",
      },
      blocked: false,
      degraded: false,
    };
  }

  // Keep-pinning invariant (D-8): anchor.total == primarySource.toAnchor2026.anchorTotal.
  const pinnedAnchor = primary.toAnchor2026?.anchorTotal;
  if (isFiniteNum(pinnedAnchor) && Math.abs(matrix.anchor.total - pinnedAnchor) > 1e-6) {
    violations.push({
      code: "PIN_ANCHOR_MISMATCH",
      detail: `anchor.total ${matrix.anchor.total} ≠ primarySource.toAnchor2026.anchorTotal ${pinnedAnchor}`,
    });
  }

  const baseCoherence = pin.coherence;
  let coherence: PrimarySourceCoherencePayload = baseCoherence
    ? { ...baseCoherence }
    : { status: "not_applicable", reason: "no_coherence_recorded" };
  const origin: "primary" | "segment_source" = baseCoherence?.compositionOrigin ?? "primary";

  if (baseCoherence && baseCoherence.status !== "not_applicable" && isFiniteNum(baseCoherence.checkYear)) {
    const T = baseCoherence.checkYear;
    const n = T - PINNING_BASE_YEAR;
    const A = matrix.anchor.total;
    const segments = matrix.segments ? matrix.segments.map((s) => s.code) : Object.keys(matrix.regions[0]?.mix ?? {});
    const regionCodes = matrix.regions.map((r) => r.code);
    let projected = 0;
    for (const r of regionCodes) {
      for (const s of segments) {
        const cell = matrix.baseline2026?.[r]?.[s];
        const g = matrix.cagrBase?.[r]?.[s];
        if (isFiniteNum(cell) && isFiniteNum(g)) projected += cell * (1 + g) ** n;
      }
    }
    if (A > 0 && n > 0 && projected > 0) {
      const gComp = (projected / A) ** (1 / n) - 1;
      const cP = isFiniteNum(baseCoherence.primaryCagr)
        ? (baseCoherence.primaryCagr as number)
        : isFiniteNum(primary.raw?.cagr)
          ? (primary.raw?.cagr as number)
          : null;
      if (cP !== null) {
        const gapPp = Math.abs(gComp - cP) * 100;
        const gImplied =
          isFiniteNum(baseCoherence.primarySizeAtY) && (baseCoherence.primarySizeAtY as number) > 0
            ? ((baseCoherence.primarySizeAtY as number) / A) ** (1 / n) - 1
            : baseCoherence.gImplied;
        const pass = gapPp <= COHERENCE_TOLERANCE_PP + 1e-9;
        coherence = {
          ...coherence,
          status: pass ? "pass" : "fail",
          checkYear: T,
          projectedAtY: projected,
          gComp,
          ...(isFiniteNum(gImplied) ? { gImplied } : {}),
          primaryCagr: cP,
          gapPpPerYear: Math.round(gapPp * 1000) / 1000,
          ...(isFiniteNum(gImplied)
            ? { impliedGapPpPerYear: Math.round(Math.abs(gComp - (gImplied as number)) * 1000) / 1000 }
            : {}),
          tolerancePp: COHERENCE_TOLERANCE_PP,
          levelBand: levelBandFor(cP, n),
          compositionOrigin: origin,
        };
        if (!pass) {
          warnings.push({
            code: "SOURCE_COHERENCE",
            detail: catalogText("ko", "components.marketPinning.detail.compositeCagrShort", {
              gcomp: (gComp * 100).toFixed(2),
              primary: (cP * 100).toFixed(2),
              gap: gapPp.toFixed(2),
            }),
          });
        }
      }
    }
  }

  // F=P fail blocks unless a recorded waiver exists; F≠P fail degrades (non-blocking).
  if (coherence.status === "fail") {
    const hasWaiver = Boolean(pin.waiver);
    if (origin === "primary" && !hasWaiver) {
      violations.push({
        code: "SOURCE_COHERENCE",
        detail: `composition CAGR ${((coherence.gComp ?? 0) * 100).toFixed(2)}% vs c_P ${((coherence.primaryCagr ?? 0) * 100).toFixed(2)}%`,
      });
    }
  }

  // Country reconciliation summary carried in the payload (new seed contract).
  const cc = pin.countryCapture;
  if (cc && cc.reconciliation === "fail") {
    const hasWaiver = Boolean(pin.waiver);
    if (!hasWaiver) {
      violations.push({
        code: "COUNTRY_RECONCILIATION",
        detail: "countryCapture.reconciliation is fail",
      });
    }
  }

  return {
    violations,
    warnings,
    coherence,
    blocked: violations.some(
      (v) => v.code === "SOURCE_COHERENCE" || v.code === "COUNTRY_RECONCILIATION" || v.code === "PIN_ANCHOR_MISMATCH",
    ),
    degraded: coherence.status === "fail" && origin === "segment_source",
    degradation:
      coherence.status === "fail" && origin === "segment_source"
        ? {
            code: "segment_source_divergence",
            detail: catalogText("ko", "components.marketPinning.detail.segmentDivergence"),
          }
        : undefined,
  };
}

// ── Country reconciliation gate (D-11 / §6.5) ────────────────────────────────
export interface CountryObservationLike {
  isoCode: string;
  metric: "size" | "share" | "cagr";
  value: number;
  unitCode?: string | null;
  basis?: string | null;
  year?: number | null;
  valueStatus?: "stated" | "derived";
  derivation?: string | null;
  /** Recomputed value from the derivation formula (derived rows must match ≤1e-6). */
  recomputedValue?: number | null;
  /** Optional source-published region membership for the region cross-check. */
  regionCode?: string | null;
}

export interface CountryReconciliationInput {
  rows: ReadonlyArray<CountryObservationLike>;
  /** Same-source same-year total size S_total in USD billions. */
  sourceTotal?: number | null;
  /** Source-published region totals (regionCode → $B), when the source gave them. */
  regionTotals?: Record<string, number> | null;
  /** Explicitly declare that the share rows are a complete country split. */
  declaredShareSplit?: boolean;
}

export interface CountryReconciliationViolation {
  code: "COUNTRY_RECONCILIATION";
  detail: string;
  batch?: string;
  sum?: number;
  total?: number;
  tolerance?: number;
  isoCode?: string;
}

export interface CountryReconciliationResult extends Array<CountryReconciliationViolation> {
  status: "pass" | "fail" | "not_applicable";
  violations: CountryReconciliationViolation[];
  warnings: Array<{ code: string; detail: string }>;
  tolerances: { sharePp: number | null; sizeB: number | null; derived: number };
  shareRowCount: number;
  sizeRowCount: number;
  regionCheck: "pass" | "fail" | "not_applicable";
}

function makeCountryReconciliationResult(base: {
  status: CountryReconciliationResult["status"];
  violations: CountryReconciliationViolation[];
  warnings: Array<{ code: string; detail: string }>;
  tolerances: { sharePp: number | null; sizeB: number | null; derived: number };
  shareRowCount: number;
  sizeRowCount: number;
  regionCheck: "pass" | "fail" | "not_applicable";
}): CountryReconciliationResult {
  const arr = [...base.violations] as CountryReconciliationResult;
  return Object.assign(arr, base, { violations: arr });
}

export function checkCountryReconciliation(input: CountryReconciliationInput): CountryReconciliationResult {
  const rows = input.rows ?? [];
  const violations: CountryReconciliationViolation[] = [];
  const warnings: Array<{ code: string; detail: string }> = [];
  const derivedTol = COUNTRY_DERIVED_TOLERANCE;
  if (rows.length === 0) {
    return makeCountryReconciliationResult({
      status: "not_applicable",
      violations,
      warnings,
      tolerances: { sharePp: null, sizeB: null, derived: derivedTol },
      shareRowCount: 0,
      sizeRowCount: 0,
      regionCheck: "not_applicable",
    });
  }
  for (const r of rows) {
    if (!isFiniteNum(r.value)) {
      violations.push({
        code: "COUNTRY_RECONCILIATION",
        detail: `${r.isoCode}/${r.metric}: value is not finite`,
        isoCode: r.isoCode,
      });
      continue;
    }
    if (r.valueStatus === "derived") {
      if (!r.derivation || !String(r.derivation).trim()) {
        violations.push({
          code: "COUNTRY_RECONCILIATION",
          detail: `${r.isoCode}/${r.metric}: derived row missing derivation`,
          isoCode: r.isoCode,
        });
      }
      if (isFiniteNum(r.recomputedValue)) {
        const diff = Math.abs(r.recomputedValue - r.value);
        if (diff > derivedTol) {
          violations.push({
            code: "COUNTRY_RECONCILIATION",
            detail: `${r.isoCode}/${r.metric}: derived recomputation differs by ${diff} > ${derivedTol}`,
            isoCode: r.isoCode,
          });
        }
      }
    }
  }

  // Share split: |Σ share − 100| ≤ min(n×0.5pp, 3.0pp)
  const shareRows = rows.filter((r) => r.metric === "share");
  let shareTol: number | null = null;
  const expectShareCheck = shareRows.length > 0 && (input.declaredShareSplit === true || shareRows.length >= 2);
  if (expectShareCheck) {
    const distinct = new Set(shareRows.map((r) => r.isoCode));
    const n = distinct.size;
    shareTol = Math.min(n * COUNTRY_SHARE_TOLERANCE_PER_COUNTRY_PP, COUNTRY_SHARE_TOLERANCE_MAX_PP);
    const sum = shareRows.reduce((a, r) => a + (isFiniteNum(r.value) ? r.value : 0), 0);
    const rounded = Math.round(sum * 1e6) / 1e6;
    if (Math.abs(rounded - 100) > shareTol + 1e-9) {
      violations.push({
        code: "COUNTRY_RECONCILIATION",
        detail: catalogText("ko", "components.marketPinning.detail.countryShare", {
          sum: rounded,
          tolerance: shareTol,
          n,
        }),
        sum: rounded,
        total: 100,
        tolerance: shareTol,
      });
    }
  }

  // Size split: |Σ size − S_total| ≤ max(0.005 × S_total, $0.06B)
  const sizeRows = rows.filter((r) => r.metric === "size");
  let sizeTol: number | null = null;
  if (sizeRows.length > 0 && isFiniteNum(input.sourceTotal) && (input.sourceTotal as number) > 0) {
    const sTotal = input.sourceTotal as number;
    sizeTol = Math.max(COUNTRY_SIZE_TOLERANCE_REL * sTotal, COUNTRY_SIZE_TOLERANCE_ABS_B);
    const sum = sizeRows.reduce((a, r) => a + (isFiniteNum(r.value) ? r.value : 0), 0);
    const rounded = Math.round(sum * 1e6) / 1e6;
    if (Math.abs(rounded - sTotal) > sizeTol + 1e-9) {
      violations.push({
        code: "COUNTRY_RECONCILIATION",
        detail: catalogText("ko", "components.marketPinning.detail.countrySize", {
          sum: rounded,
          total: sTotal,
          tolerance: Math.round(sizeTol * 1e6) / 1e6,
        }),
        sum: rounded,
        total: sTotal,
        tolerance: sizeTol,
      });
    }
  }

  // Optional region cross-check (only when the source published membership).
  let regionCheck: CountryReconciliationResult["regionCheck"] = "not_applicable";
  if (input.regionTotals && Object.keys(input.regionTotals).length > 0) {
    const withRegion = sizeRows.filter((r) => typeof r.regionCode === "string" && r.regionCode);
    if (withRegion.length > 0) {
      regionCheck = "pass";
      for (const [region, regionTotal] of Object.entries(input.regionTotals)) {
        if (!(regionTotal > 0)) continue;
        const sum = withRegion.filter((r) => r.regionCode === region).reduce((a, r) => a + r.value, 0);
        if (Math.abs(sum - regionTotal) / regionTotal > TAU_COUNTRY_TOTAL + 1e-9) {
          regionCheck = "fail";
          violations.push({
            code: "COUNTRY_RECONCILIATION",
            detail: catalogText("ko", "components.marketPinning.detail.regionSize", {
              region,
              sum: Math.round(sum * 1e6) / 1e6,
              total: regionTotal,
              tau: TAU_COUNTRY_TOTAL,
            }),
            sum: Math.round(sum * 1e6) / 1e6,
            total: regionTotal,
            tolerance: TAU_COUNTRY_TOTAL,
          });
        }
      }
    }
  }

  return makeCountryReconciliationResult({
    status: violations.length > 0 ? "fail" : "pass",
    violations,
    warnings,
    tolerances: { sharePp: shareTol, sizeB: sizeTol, derived: derivedTol },
    shareRowCount: shareRows.length,
    sizeRowCount: sizeRows.length,
    regionCheck,
  });
}

// ── Legacy region axis default (for payloads / regionAxis) ───────────────────
export const LEGACY_TAXONOMY = "legacy_6";
export const DOMESTIC_TAXONOMY = "domestic_kr";
export const REGION_AXIS_TAXONOMY_VERSION = REGION_TAXONOMY_VERSION;

export function isMarketGeographyValue(v: unknown): v is MarketGeography {
  return v === "domestic" || v === "global";
}
