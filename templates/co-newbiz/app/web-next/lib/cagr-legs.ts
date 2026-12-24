// cagr-legs.ts — trend-first CAGR leg segmentation (design
// 2026-12-13-cagr-leg-segmentation-design).
//
// The governing rule (user ruling, 2026-12-13): a CAGR must not average or be
// measured ACROSS a direction change. Estimate the overall trend first
// (Theil–Sen, level series — resistant to a single end-point outlier), then
// split at most ONE break point, and only when that point is a proven reversal
// (all four gates below). No break -> the series reports exactly the single
// CAGR it reports today, so existing callers keep their numbers. Break accepted
// -> no single headline at all (`headline: null`); each leg's CAGR is reported
// with its own endpoint years.
//
// Pure arithmetic only: no I/O, no LLM, no clock, no randomness. No rounding —
// callers round at their display layer (design D10). The python mirror
// `python/cagr_legs.py` must produce the same numbers from the same fixture.

export interface CagrPeriodPoint {
  /** Period label — "YYYY" | "YYYY-Qn" | "YYYY-MM". Anything else is `unsupported_grain`. */
  period: string;
  /** Pass null for a missing point. Callers may pre-filter instead. */
  value: number | null;
}

export interface CagrLegsOptions {
  /** Minimum points required in EACH leg. Default 3. */
  minLegPoints?: number;
  /** Relative SSE reduction floor against the single-trend fit. Default 0.60. */
  minSseReduction?: number;
  /** Second-leg level move / first-leg level move floor. Default 0.30. */
  minAmplitudeRatio?: number;
  /** Maximum accepted break points. Default 1 (k>1 is design §3.3.3, not enabled). */
  maxBreaks?: number;
}

/** 전체 추세 — 방향 단어와 크기의 출처. 숫자 헤드라인이 아니다. */
export interface CagrOverallTrend {
  method: "theil-sen";
  /**
   * Level units per INDEX STEP (design §3.2 fits x = 0..k−1), not per calendar
   * year: a gap-free annual series makes the two identical, a series with a
   * missing year makes one step wider than a year. The direction word is what
   * callers use; the magnitude is for reference only.
   */
  slopePerPeriod: number;
  direction: "up" | "down" | "flat";
}

export interface CagrLeg {
  fromPeriod: string;
  toPeriod: string;
  fromValue: number;
  toValue: number;
  /** This leg's own trend sign — the printed direction word. */
  direction: "up" | "down" | "flat";
  /** Points inside this leg (both endpoints included). */
  points: number;
  /** Period distance between the two endpoints, in years. */
  periods: number;
  /** (to/from)^(1/periods) − 1 at full precision; null when it cannot be made. */
  cagr: number | null;
  reason: "non_positive_endpoint" | "non_positive_periods" | null;
  /** Expected period labels between the endpoints that the input does not carry. */
  gapPeriods: string[];
}

export interface CagrBreakCandidate {
  atPeriod: string;
  sseReduction: number;
  amplitudeRatio: number;
  oppositeSigns: boolean;
  legPoints: [number, number];
  accepted: boolean;
  /**
   * Why the candidate was rejected. For the candidate with the largest SSE
   * reduction this is the first failed gate in the design's ①→②→③→④ order
   * (`sign` → `sse` → `amplitude`). The other candidates are `not_tested`: the
   * design checks only the largest-improvement candidate and never falls back to
   * the next one (no fallback hunt), so their gates were never evaluated — their
   * measured values are recorded all the same.
   */
  rejectedBy: "min_points" | "sign" | "sse" | "amplitude" | "not_tested" | null;
}

export type CagrLegsStatus =
  | "single_trend" // no break — this is the same single CAGR as before
  | "one_break" // one break accepted — no headline
  | "insufficient_points"
  | "unsupported_grain";

export interface CagrLegSeries {
  status: CagrLegsStatus;
  overallTrend: CagrOverallTrend | null;
  /**
   * The break point this series is anchored at — the shared endpoint of leg 1
   * (its `toPeriod`) and leg 2 (its `fromPeriod`). null when no break is
   * accepted. The change point is the anchor of the report, not a by-product:
   * legs are always presented around it, and the two legs compose back to the
   * whole-period change exactly because the break belongs to both.
   */
  breakPeriod: string | null;
  /** Only populated when `status === "single_trend"`. null once a break is accepted. */
  headline: number | null;
  /** Length 1 without a break (the full span); split at the break otherwise. */
  legs: CagrLeg[];
  /** Every candidate examined — the evidence for why the series was not split. */
  candidates: CagrBreakCandidate[];
  duplicatePeriods: string[];
}

// The value that decides whether a one-year dip becomes a "phase".
// At 3, a candidate needs 5 points before either leg is 3 points long, so
// 우리기술's 2021→2022 dip (2-point first leg) can never be promoted to a leg;
// at 2 that same series splits into −5.1% / +20.7% and the leading one-year
// wobble becomes a reported decline (design §2.1, §3.3.2, §10 Q1). The user
// confirmed 3 on 2026-12-13 — do not change it without that decision.
export const DEFAULT_MIN_LEG_POINTS = 3;
export const DEFAULT_MIN_SSE_REDUCTION = 0.6;
export const DEFAULT_MIN_AMPLITUDE_RATIO = 0.3;
export const DEFAULT_MAX_BREAKS = 1;

type Grain = "year" | "quarter" | "month";

interface ParsedPeriod {
  period: string;
  value: number;
  /** §3.6 period value: year, year + (q−1)/4, year + (month−1)/12. */
  at: number;
  grain: Grain;
}

/** §3.6 — only annual, quarterly and monthly labels are supported (design D12). */
function parsePeriod(label: string): { at: number; grain: Grain } | null {
  const yearOnly = /^(\d{4})$/.exec(label);
  if (yearOnly) return { at: Number(yearOnly[1]), grain: "year" };
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (quarter) return { at: Number(quarter[1]) + (Number(quarter[2]) - 1) / 4, grain: "quarter" };
  const month = /^(\d{4})-(\d{2})$/.exec(label);
  if (month) {
    const m = Number(month[2]);
    if (m >= 1 && m <= 12) return { at: Number(month[1]) + (m - 1) / 12, grain: "month" };
  }
  return null;
}

function formatPeriod(at: number, grain: Grain): string {
  const year = Math.floor(at + 1e-9);
  if (grain === "year") return String(year);
  if (grain === "quarter") return `${year}-Q${Math.round((at - year) * 4) + 1}`;
  return `${year}-${String(Math.round((at - year) * 12) + 1).padStart(2, "0")}`;
}

const GRAIN_STEP: Record<Grain, number> = { year: 1, quarter: 0.25, month: 1 / 12 };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Theil–Sen slope over the index axis (x = 0..k−1, per design §3.2). */
function theilSenSlope(values: ReadonlyArray<number>): number {
  const slopes: number[] = [];
  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) slopes.push((values[j] - values[i]) / (j - i));
  }
  return slopes.length === 0 ? 0 : median(slopes);
}

/** Residual sum of squares of the OLS line fitted to a level series. */
function olsSse(values: ReadonlyArray<number>): number {
  const n = values.length;
  if (n < 2) return 0;
  const xMean = (n - 1) / 2;
  const yMean = values.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (i - xMean) * (values[i] - yMean);
    sxx += (i - xMean) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = yMean - slope * xMean;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const residual = values[i] - (intercept + slope * i);
    sse += residual * residual;
  }
  return sse;
}

const directionOf = (slope: number): "up" | "down" | "flat" => (slope > 0 ? "up" : slope < 0 ? "down" : "flat");
const signOf = (slope: number): -1 | 0 | 1 => (slope > 0 ? 1 : slope < 0 ? -1 : 0);

function buildLeg(
  parsed: ReadonlyArray<ParsedPeriod>,
  fromIndex: number,
  toIndex: number,
  slope: number,
  presentLabels: ReadonlySet<string>,
): CagrLeg {
  const from = parsed[fromIndex];
  const to = parsed[toIndex];
  const periods = to.at - from.at;
  const computable = from.value > 0 && to.value > 0 && periods > 0;
  return {
    fromPeriod: from.period,
    toPeriod: to.period,
    fromValue: from.value,
    toValue: to.value,
    direction: directionOf(slope),
    points: toIndex - fromIndex + 1,
    periods,
    cagr: computable ? (to.value / from.value) ** (1 / periods) - 1 : null,
    reason: computable ? null : from.value <= 0 || to.value <= 0 ? "non_positive_endpoint" : "non_positive_periods",
    gapPeriods: gapLabels(parsed, fromIndex, toIndex, presentLabels),
  };
}

/** Expected labels between the endpoints that the input does not carry (no interpolation). */
function gapLabels(
  parsed: ReadonlyArray<ParsedPeriod>,
  fromIndex: number,
  toIndex: number,
  presentLabels: ReadonlySet<string>,
): string[] {
  const from = parsed[fromIndex];
  const to = parsed[toIndex];
  if (from.grain !== to.grain) return []; // mixed grains — no single step to enumerate
  const step = GRAIN_STEP[from.grain];
  const gaps: string[] = [];
  for (let at = from.at + step; at < to.at - 1e-9; at += step) {
    const label = formatPeriod(at, from.grain);
    if (!presentLabels.has(label)) gaps.push(label);
  }
  return gaps;
}

/**
 * Estimate a series' overall trend first, then split it into legs only at one
 * proven reversal: both legs carry at least `minLegPoints` points, the two legs'
 * own Theil–Sen slopes point in opposite directions, the two-line fit cuts the
 * single-line residual sum of squares by at least `minSseReduction`, and the
 * second leg's level move is at least `minAmplitudeRatio` of the first's.
 *
 * design 2026-12-13-cagr-leg-segmentation-design §6.1.
 */
export function cagrLegs(points: ReadonlyArray<CagrPeriodPoint>, options?: CagrLegsOptions): CagrLegSeries {
  const minLegPoints = options?.minLegPoints ?? DEFAULT_MIN_LEG_POINTS;
  const minSseReduction = options?.minSseReduction ?? DEFAULT_MIN_SSE_REDUCTION;
  const minAmplitudeRatio = options?.minAmplitudeRatio ?? DEFAULT_MIN_AMPLITUDE_RATIO;
  const maxBreaks = options?.maxBreaks ?? DEFAULT_MAX_BREAKS;

  if (!Number.isInteger(minLegPoints) || minLegPoints < 2) {
    throw new Error(`cagrLegs: minLegPoints must be an integer ≥ 2 (got ${minLegPoints})`);
  }
  // k>1 is designed (§3.3.3) but deliberately not enabled — refuse loudly rather than
  // silently behaving like k=1.
  if (maxBreaks !== 0 && maxBreaks !== 1) {
    throw new Error(`cagrLegs: maxBreaks > 1 is not implemented (design §3.3.3); got ${maxBreaks}`);
  }

  const empty: CagrLegSeries = {
    status: "insufficient_points",
    overallTrend: null,
    breakPeriod: null,
    headline: null,
    legs: [],
    candidates: [],
    duplicatePeriods: [],
  };

  // §3.1 normalization — drop nulls, keep the LAST value per duplicate label.
  const valuesByLabel = new Map<string, number>();
  const duplicatePeriods: string[] = [];
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) continue;
    if (valuesByLabel.has(point.period) && !duplicatePeriods.includes(point.period)) {
      duplicatePeriods.push(point.period);
    }
    valuesByLabel.set(point.period, point.value);
  }

  const parsed: ParsedPeriod[] = [];
  for (const [label, value] of valuesByLabel) {
    const at = parsePeriod(label);
    if (!at) {
      return { ...empty, status: "unsupported_grain", duplicatePeriods };
    }
    parsed.push({ period: label, value, at: at.at, grain: at.grain });
  }
  parsed.sort((a, b) => (a.at === b.at ? (a.period < b.period ? -1 : 1) : a.at - b.at));

  if (parsed.length < 2) return { ...empty, duplicatePeriods };

  const presentLabels = new Set(parsed.map((p) => p.period));
  const values = parsed.map((p) => p.value);
  const k = parsed.length;
  const overallSlope = theilSenSlope(values);
  const overallTrend: CagrOverallTrend = {
    method: "theil-sen",
    slopePerPeriod: overallSlope,
    direction: directionOf(overallSlope),
  };

  // §3.3 — candidates need both legs ≥ minLegPoints points (leg A = 0..c, leg B = c..k−1).
  const candidates: CagrBreakCandidate[] = [];
  const sseSingle = olsSse(values);
  if (maxBreaks >= 1) {
    for (let c = minLegPoints - 1; c <= k - minLegPoints; c++) {
      const legA = values.slice(0, c + 1);
      const legB = values.slice(c);
      const ssePiecewise = olsSse(legA) + olsSse(legB);
      // A perfectly straight line has no residual to reduce — 0/0 is "no improvement".
      const sseReduction = sseSingle === 0 ? 0 : (sseSingle - ssePiecewise) / sseSingle;
      const firstMove = Math.abs(values[c] - values[0]);
      const secondMove = Math.abs(values[c] - values[k - 1]);
      const amplitudeRatio =
        firstMove === 0 ? (secondMove === 0 ? 0 : Number.POSITIVE_INFINITY) : secondMove / firstMove;
      const signA = signOf(theilSenSlope(legA));
      const signB = signOf(theilSenSlope(legB));
      candidates.push({
        atPeriod: parsed[c].period,
        sseReduction,
        amplitudeRatio,
        oppositeSigns: signA !== 0 && signB !== 0 && signA !== signB,
        legPoints: [c + 1, k - c],
        accepted: false,
        rejectedBy: "not_tested", // overwritten below for the selected candidate
      });
    }
  }

  const fullLeg = buildLeg(parsed, 0, k - 1, overallSlope, presentLabels);
  if (candidates.length === 0) {
    return {
      status: "single_trend",
      overallTrend,
      breakPeriod: null,
      headline: fullLeg.cagr,
      legs: [fullLeg],
      candidates,
      duplicatePeriods,
    };
  }

  // Only the largest-improvement candidate is tested; no fallback hunt (§3.3.1).
  let selected = candidates[0];
  for (const candidate of candidates) {
    if (candidate.sseReduction > selected.sseReduction) selected = candidate;
  }
  selected.accepted =
    selected.oppositeSigns && selected.sseReduction >= minSseReduction && selected.amplitudeRatio >= minAmplitudeRatio;
  selected.rejectedBy = selected.accepted
    ? null
    : !selected.oppositeSigns
      ? "sign"
      : selected.sseReduction < minSseReduction
        ? "sse"
        : "amplitude";

  if (!selected.accepted) {
    return {
      status: "single_trend",
      overallTrend,
      breakPeriod: null,
      headline: fullLeg.cagr,
      legs: [fullLeg],
      candidates,
      duplicatePeriods,
    };
  }

  const breakIndex = candidates.indexOf(selected) + minLegPoints - 1;
  const leftLeg = buildLeg(parsed, 0, breakIndex, theilSenSlope(values.slice(0, breakIndex + 1)), presentLabels);
  const rightLeg = buildLeg(parsed, breakIndex, k - 1, theilSenSlope(values.slice(breakIndex)), presentLabels);
  return {
    status: "one_break",
    // The break belongs to BOTH legs (leg 1 ends there, leg 2 starts there), so the
    // legs compose back to the whole-period change: (1+g₁)^n₁ × (1+g₂)^n₂ = v_end / v_start.
    breakPeriod: selected.atPeriod,
    overallTrend,
    headline: null,
    legs: [leftLeg, rightLeg],
    candidates,
    duplicatePeriods,
  };
}
