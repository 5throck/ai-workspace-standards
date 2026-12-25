// Deterministic guard against one-year growth rates being stored as a source's
// stated CAGR (design 2026-12-16-s1-cagr-period-guard).
//
// A quote such as "from $44.32 billion in 2025 to $53.45 billion in 2026 at a
// compound annual growth rate (CAGR) of 20.6%" states the 2025->2026 growth, not
// the report's forecast-period CAGR. Accepting it as the source's CAGR makes the
// top-down consensus claim a "stated" rate that the source never stated for the
// forecast period. The guard only drops what it can PROVE is a single-year
// period; an unknown period is left alone (never invented, never silently
// rejected on suspicion).

export type CagrPeriodVerdict =
  | { kind: "multi_year"; fromYear: number; toYear: number }
  | { kind: "single_year"; fromYear: number; toYear: number; source: "quote" | "item_years" }
  | { kind: "unknown" };

export interface CagrPeriodDrop {
  code: "cagr_single_year_period";
  droppedCagrPct: number;
  fromYear: number;
  toYear: number;
  source: "quote" | "item_years";
}

interface YearPair {
  from: number;
  to: number;
  start: number;
  end: number;
}

const YEAR = "(20\\d{2})";

function yearPairs(text: string): YearPair[] {
  const out: YearPair[] = [];
  const push = (m: RegExpExecArray, a: number, b: number): void => {
    if (b > a && b - a <= 40) out.push({ from: a, to: b, start: m.index, end: m.index + m[0].length });
  };
  // "2025 to $53.45 billion in 2026", "2026 to 2030", "2026 through 2030"
  const wordRange = new RegExp(
    `\\b${YEAR}\\b[\\s\\S]{0,40}?\\b(?:to|through|until|till)\\b[\\s\\S]{0,40}?\\b${YEAR}\\b`,
    "gi",
  );
  // "2026-2030", "2026 - 2030", "2026~2030"
  const dashRange = new RegExp(`\\b${YEAR}\\s*[-\\u2010-\\u2015~]\\s*${YEAR}\\b`, "g");
  // "2026-30"
  const shortRange = /\b(20\d{2})\s*[-‐-―]\s*(\d{2})\b(?!\d)/g;
  // "between 2026 and 2030"
  const between = new RegExp(`\\bbetween\\s+${YEAR}\\s+and\\s+${YEAR}\\b`, "gi");
  for (const [re, kind] of [
    [wordRange, "full"],
    [dashRange, "full"],
    [between, "full"],
    [shortRange, "short"],
  ] as const) {
    for (const m of text.matchAll(re)) {
      const a = Number(m[1]);
      const b = kind === "short" ? Math.floor(a / 100) * 100 + Number(m[2]) : Number(m[2]);
      push(m as RegExpExecArray, a, b);
    }
  }
  return out;
}

function pctTokens(cagrFrac: number): string[] {
  const pct = cagrFrac * 100;
  const set = new Set<string>();
  for (const n of [pct, Math.round(pct * 10) / 10, Math.round(pct * 100) / 100]) {
    if (!Number.isFinite(n)) continue;
    set.add(String(n));
    set.add(n.toFixed(1));
    set.add(n.toFixed(2));
  }
  return [...set];
}

/** Occurrence offsets (start, end) of the CAGR percent figure inside the text. */
function cagrOccurrences(text: string, cagrFrac: number): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (const token of pctTokens(cagrFrac)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![0-9.])${escaped}(?![0-9.])\\s*(?:%|percent|per cent)`, "gi");
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      if (!out.some((o) => o.start === start)) out.push({ start, end: start + m[0].length });
    }
  }
  return out;
}

function distance(pair: YearPair, occ: { start: number; end: number }): number {
  if (pair.end <= occ.start) return occ.start - pair.end;
  if (pair.start >= occ.end) return pair.start - occ.end;
  return 0;
}

/** Longest distance between a CAGR figure and the period it governs. */
const MAX_PERIOD_DISTANCE = 160;

/**
 * Judge the period a quoted CAGR covers.
 * - the closest year range around the CAGR figure decides: span 1 = single year,
 *   span >= 2 = multi-year;
 * - no located CAGR figure or no year range near it = unknown.
 */
export function assessCagrPeriodFromText(text: string, cagrFrac: number): CagrPeriodVerdict {
  if (typeof text !== "string" || !text.trim() || !Number.isFinite(cagrFrac)) return { kind: "unknown" };
  const normalized = text.normalize("NFKC");
  const occurrences = cagrOccurrences(normalized, cagrFrac);
  if (occurrences.length === 0) return { kind: "unknown" };
  const pairs = yearPairs(normalized);
  if (pairs.length === 0) return { kind: "unknown" };
  let single: YearPair | null = null;
  for (const occ of occurrences) {
    const near = pairs
      .map((p) => ({ p, d: distance(p, occ) }))
      .filter((x) => x.d <= MAX_PERIOD_DISTANCE)
      .sort((a, b) => a.d - b.d || b.p.to - b.p.from - (a.p.to - a.p.from));
    const best = near[0]?.p;
    if (!best) continue;
    if (best.to - best.from >= 2) return { kind: "multi_year", fromYear: best.from, toYear: best.to };
    single = single ?? best;
  }
  return single
    ? { kind: "single_year", fromYear: single.from, toYear: single.to, source: "quote" }
    : { kind: "unknown" };
}

/**
 * Decide whether an extracted CAGR must be dropped as a single-year growth rate.
 * Text evidence (quote or snippet) wins; the item's own base/target years are a
 * fallback only when the text names no period.
 */
export function guardCagrPeriod(input: {
  cagrFrac: number;
  text?: string;
  baseYear?: number;
  targetYear?: number;
}): CagrPeriodDrop | null {
  const verdict = assessCagrPeriodFromText(input.text ?? "", input.cagrFrac);
  const droppedCagrPct = Math.round(input.cagrFrac * 1e4) / 100;
  if (verdict.kind === "single_year") {
    return {
      code: "cagr_single_year_period",
      droppedCagrPct,
      fromYear: verdict.fromYear,
      toYear: verdict.toYear,
      source: "quote",
    };
  }
  if (verdict.kind === "multi_year") return null;
  const { baseYear, targetYear } = input;
  if (
    typeof baseYear === "number" &&
    typeof targetYear === "number" &&
    Number.isFinite(baseYear) &&
    Number.isFinite(targetYear) &&
    targetYear - baseYear === 1
  ) {
    return {
      code: "cagr_single_year_period",
      droppedCagrPct,
      fromYear: baseYear,
      toYear: targetYear,
      source: "item_years",
    };
  }
  return null;
}
