// financial-commentary.ts — deterministic commentary layer for the company
// financials screen (Phase 1 of ADR-0116; the "해설 레이어" from the approved
// 2026-09-11 company-financials mockup). Financial performance analysis is
// dense, so every headline number ships with a plain-language sentence and
// threshold-based callouts. Pure rules over the derived analysis — no LLM,
// no randomness; missing inputs yield explicit nulls, never guesses.
import { cagrLegs, type CagrLeg, type CagrLegSeries } from "./cagr-legs.ts";
import type { FinancialAnalysis, FinancialRatioRow } from "./company-financials.ts";
import { formatPct, pctPoints } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export interface SummaryCard {
  key: "revenue_cagr" | "operating_margin" | "debt_ratio" | "roe";
  label: string;
  /** null when the analysis cannot compute it — the UI shows N/A. */
  value: number | null;
  format: "percent" | "ratio";
  trend: "up" | "down" | "flat" | null;
  trendText: string | null;
  say: string;
}

export interface Callout {
  tone: "warn" | "good" | "info";
  text: string;
}

export interface MetricCommentary {
  key: string;
  name: string;
  sub: string;
  say: string;
}

export interface FinancialCommentary {
  summary: SummaryCard[];
  callouts: Callout[];
  metrics: MetricCommentary[];
}

const pct = (v: number): string => formatPct(v);
const signedPct = (v: number): string => pctPoints(v, { signed: true });
/** 구간 CAGR 표기 — 부호를 드러낸다(구간 문장은 방향과 부호를 함께 말한다). */
const signPct = (v: number): string => formatPct(v, { signed: true });

const fc = (locale: string, suffix: string, params: Record<string, string | number> = {}): string =>
  catalogText(locale, `components.financialCommentary.${suffix}`, params);

/** 매출 계열을 추세 우선 구간 분할에 넘긴다 (design 2026-12-13-cagr-leg-segmentation). */
function cagrLegsOf(series: Map<string, number>): CagrLegSeries {
  return cagrLegs([...series.entries()].map(([period, value]) => ({ period, value })));
}

/** 한 구간을 "2021→2023 연평균 +17.3% (상승)"으로 인쇄한다 — 연도는 항상 함께. */
function legPhrase(leg: CagrLeg, locale: string): string {
  return fc(locale, "leg.phrase", {
    from: leg.fromPeriod,
    to: leg.toPeriod,
    cagr: leg.cagr === null ? fc(locale, "leg.unavailable") : signPct(leg.cagr),
    direction: fc(locale, `direction.${leg.direction}`),
  });
}

/** 모든 구간을 "2021→2023 연평균 +17.3% 상승한 뒤 2023→2025 … 하락"으로 잇는다. */
function legsClause(legs: CagrLeg[], locale: string): string {
  return legs.map((leg) => legPhrase(leg, locale)).join(fc(locale, "split.legsSeparator"));
}

/** 전환점이 채택된 계열의 문장 — 변이점을 먼저 말하고 그 기준으로 구간을 인쇄한다. */
function splitCagrSentence(subject: string, breakPeriod: string, legs: CagrLeg[], locale: string): string {
  return fc(locale, "split.sentence", {
    subject,
    breakPeriod,
    legs: legsClause(legs, locale),
  });
}

/** 기울기 방향과 종점 CAGR의 부호가 다를 때 그 불일치를 숨기지 않는다(설계 §3.2). */
function trendNumberMismatchSentence(
  subject: string,
  direction: "up" | "down",
  headline: number,
  locale: string,
): string {
  return fc(locale, `mismatch.${direction}`, {
    subject,
    direction: fc(locale, `direction.${direction}`),
    headline: signPct(headline),
  });
}

function stdevOfGrowth(series: Map<string, number>): number | null {
  const years = [...series.keys()].sort();
  const growths: number[] = [];
  for (let i = 1; i < years.length; i++) {
    const prev = series.get(years[i - 1]);
    const cur = series.get(years[i]);
    if (!prev || !cur || prev <= 0) continue;
    growths.push(cur / prev - 1);
  }
  if (growths.length < 2) return null;
  const mean = growths.reduce((a, b) => a + b, 0) / growths.length;
  return Math.sqrt(growths.reduce((a, b) => a + (b - mean) ** 2, 0) / growths.length);
}

function seriesMap(analysis: FinancialAnalysis, key: string): Map<string, number> {
  const s = analysis.series.find((x) => x.key === key);
  return new Map(
    (s?.points ?? [])
      .filter((p): p is { year: string; value: number } => p.value !== null)
      .map((p) => [p.year, p.value]),
  );
}

function ratioTrend(
  rows: FinancialRatioRow[],
  pick: (r: FinancialRatioRow) => number | null,
): { current: number | null; delta: number | null; streak: "up" | "down" | "flat" | null } {
  const vals = rows.map(pick).filter((v): v is number => v !== null && v !== undefined);
  const current = vals.length > 0 ? vals[vals.length - 1] : null;
  const delta = vals.length >= 2 ? vals[vals.length - 1] - vals[vals.length - 2] : null;
  let streak: "up" | "down" | "flat" | null = null;
  for (let i = vals.length - 1; i >= 1; i--) {
    const step = vals[i] - vals[i - 1];
    const dir = step > 0.0005 ? "up" : step < -0.0005 ? "down" : "flat";
    if (streak === null) streak = dir;
    else if (streak !== dir) break;
  }
  return { current, delta, streak };
}

/** Build the commentary layer. `subjectRole` only affects wording (인수 대상 vs
 *  분석 기준 회사); rules are identical for both. */
export function buildFinancialCommentary(
  analysis: FinancialAnalysis,
  subjectRole: "target" | "baseline" = "target",
  locale = "ko",
): FinancialCommentary {
  const out: FinancialCommentary = { summary: [], callouts: [], metrics: [] };
  const rev = seriesMap(analysis, "revenue");
  const years = analysis.years;
  const lastYear = years[years.length - 1] ?? null;
  const revLegs = cagrLegsOf(rev);
  const revCagr = revLegs.headline;
  const revSplit = revLegs.status === "one_break";
  const revSubject = fc(locale, `subject.${subjectRole}`);
  const lastLeg = revLegs.legs[revLegs.legs.length - 1];
  const trendDirection = revLegs.overallTrend?.direction ?? null;
  const mismatch =
    !revSplit &&
    revCagr !== null &&
    revCagr !== 0 &&
    (trendDirection === "up" || trendDirection === "down") &&
    (trendDirection === "up") !== revCagr > 0;

  const { current: opMargin, delta: opMarginDelta } = ratioTrend(analysis.ratios, (r) => r.operatingMargin ?? null);
  const {
    current: debtRatio,
    delta: debtDelta,
    streak: debtStreak,
  } = ratioTrend(analysis.ratios, (r) => r.debtRatio ?? null);
  const { current: roe, delta: roeDelta } = ratioTrend(analysis.ratios, (r) => r.roe ?? null);
  const revGrowthLatest =
    analysis.ratios.length >= 1 ? (analysis.ratios[analysis.ratios.length - 1].revenueGrowth ?? null) : null;

  out.summary.push({
    key: "revenue_cagr",
    label: revSplit
      ? fc(locale, "summary.revenue.labelSplit", { count: revLegs.legs.length })
      : revCagr !== null
        ? fc(locale, "summary.revenue.labelYears", { years: rev.size })
        : fc(locale, "summary.revenue.label"),
    value: revSplit ? null : revCagr,
    format: "percent",
    trend: revSplit ? lastLeg.direction : revCagr === null ? null : revCagr > 0 ? "up" : revCagr < 0 ? "down" : "flat",
    trendText: revSplit
      ? fc(locale, "summary.revenue.trendSplit", {
          arrow: fc(locale, `arrow.${lastLeg.direction === "down" ? "down" : "up"}`),
          from: lastLeg.fromPeriod,
          to: lastLeg.toPeriod,
          cagr: lastLeg.cagr === null ? fc(locale, "leg.unavailable") : signPct(lastLeg.cagr),
        })
      : revGrowthLatest !== null && revCagr !== null
        ? fc(locale, "summary.revenue.trendLatest", {
            arrow: fc(locale, revGrowthLatest >= 0 ? "arrow.up" : "arrow.down"),
            pct: pct(revGrowthLatest),
          })
        : null,
    say: revSplit
      ? splitCagrSentence(revSubject, revLegs.breakPeriod ?? lastLeg.fromPeriod, revLegs.legs, locale)
      : revCagr === null
        ? fc(locale, "summary.revenue.noCagr")
        : `${fc(
            locale,
            revCagr >= 0.1
              ? "summary.revenue.growthStrong"
              : revCagr >= 0
                ? "summary.revenue.growthModerate"
                : "summary.revenue.growthNegative",
            { subject: revSubject, pct: pct(revCagr) },
          )}${mismatch && trendDirection !== null ? ` ${trendNumberMismatchSentence(revSubject, trendDirection, revCagr, locale)}` : ""}`,
  });
  out.summary.push({
    key: "operating_margin",
    label: fc(locale, "summary.operatingMargin.label", { year: lastYear ?? fc(locale, "recent") }),
    value: opMargin,
    format: "percent",
    trend: opMarginDelta === null ? null : opMarginDelta > 0 ? "up" : opMarginDelta < 0 ? "down" : "flat",
    trendText:
      opMarginDelta !== null
        ? fc(locale, "summary.operatingMargin.trend", {
            arrow: fc(locale, opMarginDelta >= 0 ? "arrow.up" : "arrow.down"),
            delta: signedPct(opMarginDelta),
          })
        : null,
    say:
      opMargin === null
        ? fc(locale, "summary.operatingMargin.missing")
        : fc(
            locale,
            opMargin >= 0.1
              ? "summary.operatingMargin.high"
              : opMargin >= 0.05
                ? "summary.operatingMargin.mid"
                : "summary.operatingMargin.low",
          ),
  });
  out.summary.push({
    key: "debt_ratio",
    label: fc(locale, "summary.debtRatio.label", { year: lastYear ?? fc(locale, "recent") }),
    value: debtRatio,
    format: "ratio",
    trend: debtDelta === null ? null : debtDelta > 0 ? "up" : debtDelta < 0 ? "down" : "flat",
    trendText:
      debtDelta !== null
        ? fc(locale, "summary.debtRatio.trend", {
            arrow: fc(locale, debtDelta >= 0 ? "arrow.up" : "arrow.down"),
            delta: pctPoints(debtDelta),
          })
        : null,
    say:
      debtRatio === null
        ? fc(locale, "summary.debtRatio.missing")
        : fc(
            locale,
            debtRatio >= 1.5
              ? "summary.debtRatio.high"
              : debtRatio >= 1.0
                ? "summary.debtRatio.mid"
                : "summary.debtRatio.low",
          ),
  });
  out.summary.push({
    key: "roe",
    label: fc(locale, "summary.roe.label", { year: lastYear ?? fc(locale, "recent") }),
    value: roe,
    format: "percent",
    trend: roeDelta === null ? null : roeDelta > 0 ? "up" : roeDelta < 0 ? "down" : "flat",
    trendText:
      roeDelta !== null
        ? fc(locale, "summary.roe.trend", {
            arrow: fc(locale, roeDelta >= 0 ? "arrow.up" : "arrow.down"),
            delta: signedPct(roeDelta),
          })
        : null,
    say:
      roe === null
        ? fc(locale, "summary.roe.missing")
        : fc(locale, roe >= 0.1 ? "summary.roe.high" : "summary.roe.mid"),
  });

  // Callouts — threshold rules, most severe first.
  if (debtRatio !== null && debtStreak === "up" && debtRatio >= 1.0) {
    out.callouts.push({
      tone: "warn",
      text: fc(locale, "callouts.debt", {
        streak: fc(locale, debtStreak === "up" ? "callouts.debtStreak.consecutive" : "callouts.debtStreak.up"),
        pct: pct(debtRatio),
      }),
    });
  }
  if (opMargin !== null && opMarginDelta !== null && opMarginDelta > 0.005 && opMargin < 0.1) {
    out.callouts.push({
      tone: "info",
      text: fc(locale, "callouts.margin", { delta: signedPct(opMarginDelta) }),
    });
  }
  if (revCagr !== null && revCagr >= 0.1) {
    out.callouts.push({
      tone: "good",
      text: fc(locale, "callouts.growth"),
    });
  }

  // Per-metric commentary rows.
  const revFirst = [...rev.entries()].sort(([a], [b]) => a.localeCompare(b));
  out.metrics.push({
    key: "growth",
    name: fc(locale, "metrics.growth.name"),
    sub: fc(locale, "metrics.growth.sub"),
    say:
      rev.size >= 2 && revFirst.length >= 2
        ? revSplit
          ? fc(locale, "metrics.growth.sayBreak", {
              size: rev.size,
              first: revFirst[0][1].toFixed(0),
              last: revFirst[revFirst.length - 1][1].toFixed(0),
              breakPeriod: revLegs.breakPeriod ?? "",
              legs: legsClause(revLegs.legs, locale),
            })
          : fc(locale, "metrics.growth.sayTrend", {
              size: rev.size,
              first: revFirst[0][1].toFixed(0),
              last: revFirst[revFirst.length - 1][1].toFixed(0),
              cagrText:
                revCagr !== null
                  ? fc(locale, "metrics.growth.cagrText", { pct: pct(revCagr) })
                  : fc(locale, "metrics.growth.changeText"),
            })
        : fc(locale, "metrics.growth.short"),
  });
  const marginDeltaText = (delta: number | null) =>
    delta !== null ? fc(locale, "delta.priorYear", { delta: signedPct(delta) }) : "";
  out.metrics.push({
    key: "profitability",
    name: fc(locale, "metrics.profitability.name"),
    sub: fc(locale, "metrics.profitability.sub"),
    say:
      opMargin !== null
        ? fc(locale, "metrics.profitability.say", { pct: pct(opMargin), delta: marginDeltaText(opMarginDelta) })
        : fc(locale, "metrics.profitability.missing"),
  });
  out.metrics.push({
    key: "solvency",
    name: fc(locale, "metrics.solvency.name"),
    sub: fc(locale, "metrics.solvency.sub"),
    say:
      debtRatio !== null
        ? fc(locale, "metrics.solvency.say", { pct: pct(debtRatio) })
        : fc(locale, "metrics.solvency.missing"),
  });
  out.metrics.push({
    key: "excess_return",
    name: fc(locale, "metrics.excessReturn.name"),
    sub: fc(locale, "metrics.excessReturn.sub"),
    say:
      roe !== null
        ? fc(locale, "metrics.excessReturn.say", { pct: pct(roe), delta: marginDeltaText(roeDelta) })
        : fc(locale, "metrics.excessReturn.missing"),
  });
  return out;
}

/** Volatility inputs reused by Phase 2's growth model — historical revenue
 *  CAGR and YoY standard deviation, or explicit nulls. Exported here so the
 *  company fact layer owns the derivation once. */
export function historicalGrowthStats(analysis: FinancialAnalysis): {
  cagr: number | null;
  revenueVol: number | null;
  /** Which rate `cagr` is: `single` = the whole span, `last_leg` = the recent leg of a
   *  broken trend (design 2026-12-13-cagr-leg-segmentation §3.4.2 — the growth anchor is
   *  never silently dropped: a reversed series anchors on its last leg and says so). */
  cagrBasis: "single" | "last_leg";
  cagrBreakPeriod: string | null;
  cagrLegs: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
} {
  const rev = seriesMap(analysis, "revenue");
  const legs = cagrLegsOf(rev);
  const split = legs.status === "one_break";
  const lastLeg = split ? legs.legs[legs.legs.length - 1] : null;
  return {
    cagr: split ? (lastLeg?.cagr ?? null) : legs.headline,
    revenueVol: stdevOfGrowth(rev),
    cagrBasis: split ? "last_leg" : "single",
    cagrBreakPeriod: split ? legs.breakPeriod : null,
    cagrLegs: split
      ? legs.legs.map((leg) => ({
          fromPeriod: leg.fromPeriod,
          toPeriod: leg.toPeriod,
          cagrPct: leg.cagr === null ? null : leg.cagr * 100,
        }))
      : [],
  };
}
