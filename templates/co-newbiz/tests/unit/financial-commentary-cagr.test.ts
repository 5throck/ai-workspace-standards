// @version 1.0.0
/**
 * `buildFinancialCommentary` — the revenue CAGR card and the growth metric row
 * (design 2026-12-13-cagr-leg-segmentation §4.1, §7.4 T16–T18). These two
 * surfaces had no test before this change, so the single-trend case is pinned
 * to the exact strings it produced before the rule existed.
 */

import { expect, test } from "bun:test";
import type { FinancialAnalysis, FinancialRatioRow } from "../../app/web-next/lib/company-financials.ts";
import { buildFinancialCommentary, historicalGrowthStats } from "../../app/web-next/lib/financial-commentary.ts";

/** The five-year 매출 series DART carries for 태웅 (design §1.2, 억원). */
const TAEWOONG = [3223.3, 3938.7, 4437.6, 3863.2, 3496.5];
/** Monotone +20%/yr — the shape the rule never splits. */
const MONOTONE = [1000, 1200, 1440, 1728, 2073.6];

const YEARS = ["2021", "2022", "2023", "2024", "2025"];

function analysisOf(values: number[]): FinancialAnalysis {
  const points = values.map((value, index) => ({ year: YEARS[index], value }));
  const ratios: FinancialRatioRow[] = values.slice(1).map((value, index) => ({
    year: YEARS[index + 1],
    revenueGrowth: value / values[index] - 1,
  }));
  return {
    available: true,
    years: [...YEARS],
    series: [{ key: "revenue", label: "매출액", points }],
    ratios,
    missingAccounts: [],
    notes: [],
  };
}

const revenueCard = (values: number[]) => {
  const commentary = buildFinancialCommentary(analysisOf(values));
  const card = commentary.summary.find((c) => c.key === "revenue_cagr");
  if (!card) throw new Error("revenue_cagr card missing");
  return { card, commentary };
};

test("T16 — a monotone series keeps the pre-change card verbatim", () => {
  const { card } = revenueCard(MONOTONE);
  expect(card.label).toBe("매출액 5년 CAGR");
  expect(card.value).toBeCloseTo(0.2, 10);
  expect(card.trend).toBe("up");
  expect(card.trendText).toBe("▲ 최근 연도 20.00%");
  expect(card.say).toBe("대상 회사의 매출이 연평균 20.00% 수준으로 두 자릿수 성장 추세입니다.");
});

test("T16 (b) — the monotone metric row is unchanged", () => {
  const { commentary } = revenueCard(MONOTONE);
  const growth = commentary.metrics.find((m) => m.key === "growth");
  expect(growth?.say).toBe(
    "5년간 매출이 1000억원 → 2074억원으로 연평균 20.00% 추세입니다. 시장 성장률과의 격차는 사업성 분석의 성장률 근거로 사용됩니다.",
  );
});

test("T17 — 태웅 names the break year and prints both legs around it, with no headline", () => {
  const { card } = revenueCard(TAEWOONG);
  expect(card.value).toBeNull();
  expect(card.label).toBe("매출액 구간별 CAGR (2구간)");
  expect(card.trend).toBe("down");
  expect(card.trendText).toBe("▼ 최근 구간 2023→2025 -11.23%");
  // The change point leads, and each leg is anchored on it.
  expect(card.say).toBe(
    "대상 회사 매출 — 2023년 변이점: 2021→2023 연평균 +17.33% (상승), 2023→2025 연평균 -11.23% (하강). 추세가 뚜렷하게 꺾여 단일 CAGR을 표시하지 않습니다 — 구간별 값을 보세요.",
  );
  // The number this change removes: the +2.1% reversal-spanning average.
  expect(card.say).not.toContain("연평균 2.1%");
});

test("T17 (b) — the metric row presents the break and both legs instead of one CAGR", () => {
  const { commentary } = revenueCard(TAEWOONG);
  const growth = commentary.metrics.find((m) => m.key === "growth");
  expect(growth?.say).toContain("2023년 변이점: 2021→2023 연평균 +17.33% (상승), 2023→2025 연평균 -11.23% (하강)");
  expect(growth?.say).not.toContain("연평균 2.1%");
});

test("T18 — a falling slope with a rising endpoint CAGR says so", () => {
  const { card } = revenueCard([100, 130, 120, 110, 105]);
  expect(card.value).toBeCloseTo(0.0123, 4);
  expect(card.trend).toBe("up");
  expect(card.say).toContain("기울기는 하강 추세이나 종점 기준 연평균 CAGR은 +1.23%입니다");
  expect(card.say).toContain("반등이 전체 값을 끌어올렸습니다");
});

test("N4 — a reversed trend anchors the growth model on its last leg, not on missing data", () => {
  const stats = historicalGrowthStats(analysisOf(TAEWOONG));
  // The anchor is kept (no silent drop to "데이터 부족") and says which leg it is.
  expect(stats.cagr).toBeCloseTo(-0.1123, 4);
  expect(stats.cagrBasis).toBe("last_leg");
  expect(stats.cagrBreakPeriod).toBe("2023");
  expect(stats.cagrLegs.map((leg) => [leg.fromPeriod, leg.toPeriod])).toEqual([
    ["2021", "2023"],
    ["2023", "2025"],
  ]);
  const mono = historicalGrowthStats(analysisOf(MONOTONE));
  expect(mono.cagrBasis).toBe("single");
  expect(mono.cagr).toBeCloseTo(0.2, 10);
  expect(mono.cagrLegs).toEqual([]);
});

test("a two-year series keeps the pre-change null wording", () => {
  const analysis: FinancialAnalysis = {
    available: true,
    years: ["2024", "2025"],
    series: [
      {
        key: "revenue",
        label: "매출액",
        points: [
          { year: "2024", value: 100 },
          { year: "2025", value: 110 },
        ],
      },
    ],
    ratios: [],
    missingAccounts: [],
    notes: [],
  };
  const card = buildFinancialCommentary(analysis).summary.find((c) => c.key === "revenue_cagr");
  expect(card?.value).toBeCloseTo(0.1, 10);
  expect(card?.say).toContain("연평균 10.00%");
});
