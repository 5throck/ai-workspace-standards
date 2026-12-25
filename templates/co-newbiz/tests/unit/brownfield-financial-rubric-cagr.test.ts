// @version 1.0.0
/**
 * `draftFinancialVerdict` — the `revenue_5y` draft under the CAGR leg rule
 * (design 2026-12-13-cagr-leg-segmentation §4.2, §7.4 T19–T20). The rubric
 * thresholds are inputs and stay untouched: a split series is judged on its
 * LAST leg, and the verdict is capped at `partial` because a broken trend does
 * not prove growth continues.
 */

import { expect, test } from "bun:test";
import { draftFinancialVerdict } from "../../app/web-next/lib/brownfield-financial-rubric.ts";
import type { FinancialAnalysis } from "../../app/web-next/lib/company-financials.ts";

const YEARS = ["2021", "2022", "2023", "2024", "2025"];
/** 나온 가상 매출 (constructed series, 억원). */
const REVERSING = [2180, 2660, 3010, 2640, 2350];
/** Monotone +10%/yr. */
const MONOTONE = [1000, 1100, 1210, 1331, 1464.1];
/** Falls for two years, then grows 17%/yr — the last leg clears cagrPass. */
const DOWN_THEN_UP = [100, 90, 80, 95, 110];

function analysisOf(values: number[]): FinancialAnalysis {
  const points = values.map((value, index) => ({ year: YEARS[index], value }));
  const ratios = values.slice(1).map((value, index) => ({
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

test("T19 — a monotone series keeps the pre-change verdict verbatim", () => {
  const draft = draftFinancialVerdict("revenue_5y", analysisOf(MONOTONE), null);
  expect(draft.status).toBe("pass");
  expect(draft.metrics).toEqual([
    { label: "최근 매출(2025)", value: "1,464억원" },
    { label: "5개년 CAGR", value: "+10.00%" },
    { label: "최근 YoY", value: "+10.00%" },
  ]);
  expect(draft.note).toBe("DART 자동초안(수정 가능) — 5개년 CAGR +10.00%(충족 ≥+5.00%), 최근 YoY +10.00% → 충족 제안");
});

test("T20 — 나온 is judged on its last leg: the 2023 break fails the 5-year growth item", () => {
  const draft = draftFinancialVerdict("revenue_5y", analysisOf(REVERSING), null);
  // Last leg 2023→2025 is -11.6%, below cagrPartial (0) — the whole-span +1.9% is gone.
  expect(draft.status).toBe("fail");
  expect(draft.metrics).toEqual([
    { label: "최근 매출(2025)", value: "2,350억원" },
    { label: "2021→2023 CAGR", value: "+17.50%" },
    { label: "2023→2025 CAGR", value: "-11.64%" },
    { label: "최근 YoY", value: "-10.98%" },
  ]);
  expect(draft.note).toContain(
    "5개년 추세 — 2023년 변이점: 2021→2023 연평균 +17.50% (상승), 2023→2025 연평균 -11.64% (하강)",
  );
  expect(draft.note).toContain("전환점 채택(SSE 감소 99.02%)");
  // Q2 — the cap clause is only printed where the cap bit; on `fail` it says so.
  expect(draft.note).toContain("최근 구간 기준 판정(충족 ≥+5.00%), 상한 미적용");
  expect(draft.note).not.toContain("5개년 CAGR +1.9%");
});

test("T20 (b) — a passing last leg is capped at partial, never pass", () => {
  const draft = draftFinancialVerdict("revenue_5y", analysisOf(DOWN_THEN_UP), null);
  expect(draft.status).toBe("partial");
  expect(draft.note).toContain("상한 partial");
  expect(draft.metrics).toContainEqual({
    label: "2023→2025 CAGR",
    value: expect.stringMatching(/^\+1[0-9]\.\d{2}%$/),
  } as never);
});

test("T20 (c) — the non-positive-start fallback still reports the trend", () => {
  const analysis = analysisOf([-5, 10, 20, 30, 40]);
  const draft = draftFinancialVerdict("revenue_5y", analysis, null);
  expect(draft.status).not.toBeNull();
  expect(draft.note).toContain("기점 매출 ≤ 0으로 CAGR 산출 불가");
});
