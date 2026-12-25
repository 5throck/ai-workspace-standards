// @version 1.0.0
/**
 * CAGR leg segmentation — pure arithmetic and break-point acceptance
 * (design 2026-12-13-cagr-leg-segmentation §7.2). The shared fixture
 * `tests/fixtures/cagr-legs-cases.json` carries the real series and the
 * constructed cases; the python mirror is held to the same file by
 * `cagr-legs-parity.test.ts`.
 */

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type CagrBreakCandidate,
  type CagrLeg,
  type CagrLegsStatus,
  type CagrPeriodPoint,
  DEFAULT_MIN_LEG_POINTS,
  cagrLegs,
} from "../../app/web-next/lib/cagr-legs.ts";
import { projectedTotal, rollupCagr, rollupCagrLegs } from "../../app/web-next/lib/market-sizing-derivation.ts";

interface FixtureCase {
  id: string;
  note: string;
  points: Array<[string, number | null]>;
  options?: { minLegPoints?: number; minSseReduction?: number; minAmplitudeRatio?: number; maxBreaks?: number };
  expect: {
    status: CagrLegsStatus;
    breakPeriod: string | null;
    headline: number | null;
    trendDirection: CagrLeg["direction"] | null;
    legs: Array<{
      from: string;
      to: string;
      direction: CagrLeg["direction"];
      points: number;
      periods: number;
      cagr: number | null;
      reason: CagrLeg["reason"];
      gapPeriods: string[];
    }>;
    candidateCount: number;
    candidates: Array<{
      atPeriod: string;
      sseReduction: number;
      rejectedBy: CagrBreakCandidate["rejectedBy"];
      accepted: boolean;
    }>;
    rejectedBy: CagrBreakCandidate["rejectedBy"];
    duplicatePeriods: string[];
  };
}

const FIXTURE = resolve(import.meta.dirname, "..", "fixtures", "cagr-legs-cases.json");
const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as { cases: FixtureCase[] };

const toPoints = (points: Array<[string, number | null]>): CagrPeriodPoint[] =>
  points.map(([period, value]) => ({ period, value }));
const round4 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10000) / 10000);

const byId = (id: string): FixtureCase => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found;
};

// The fixture's `expect` block is the regression line: it was written from the
// design's recorded numbers (§3.7, §7.2) and every case is re-checked here.
for (const testCase of fixture.cases) {
  test(`fixture — ${testCase.id}: ${testCase.note}`, () => {
    const result = cagrLegs(toPoints(testCase.points), testCase.options);
    expect(result.status).toBe(testCase.expect.status);
    expect(result.breakPeriod).toBe(testCase.expect.breakPeriod);
    expect(round4(result.headline)).toBe(testCase.expect.headline);
    expect(result.overallTrend?.direction ?? null).toBe(testCase.expect.trendDirection);
    expect(
      result.legs.map((leg) => ({
        from: leg.fromPeriod,
        to: leg.toPeriod,
        direction: leg.direction,
        points: leg.points,
        periods: leg.periods,
        cagr: round4(leg.cagr),
        reason: leg.reason,
        gapPeriods: leg.gapPeriods,
      })),
    ).toEqual(testCase.expect.legs);
    expect(result.candidates.length).toBe(testCase.expect.candidateCount);
    expect(
      result.candidates.map((c) => ({
        atPeriod: c.atPeriod,
        sseReduction: round4(c.sseReduction) as number,
        rejectedBy: c.rejectedBy,
        accepted: c.accepted,
      })),
    ).toEqual(testCase.expect.candidates);
    const selected = result.candidates.find((c) => c.accepted);
    expect(selected ? selected.rejectedBy : (result.candidates[0]?.rejectedBy ?? null)).toBe(
      testCase.expect.rejectedBy,
    );
    expect(result.duplicatePeriods).toEqual(testCase.expect.duplicatePeriods);
  });
}

test("T1 — 나온: the break is accepted at 2023 and no single headline is produced", () => {
  const result = cagrLegs(toPoints(byId("turning-point").points));
  expect(result.status).toBe("one_break");
  expect(result.headline).toBeNull();
  expect(result.legs.map((leg) => [leg.fromPeriod, leg.toPeriod])).toEqual([
    ["2021", "2023"],
    ["2023", "2025"],
  ]);
  expect(result.breakPeriod).toBe("2023");
  expect(result.legs[0].cagr).toBeCloseTo(0.175, 4);
  expect(result.legs[1].cagr).toBeCloseTo(-0.1164, 4);
  // The rejected single trend averaged +1.9% across the reversal — the number this rule removes.
  const singleTrend = (2350 / 2180) ** (1 / 4) - 1;
  expect(singleTrend).toBeCloseTo(0.0189, 4);
  expect(result.legs.some((leg) => Math.abs((leg.cagr ?? 0) - singleTrend) < 0.005)).toBe(false);
  const selected = result.candidates[0];
  expect(selected.accepted).toBe(true);
  expect(selected.atPeriod).toBe("2023");
  expect(selected.sseReduction).toBeCloseTo(0.9902, 3);
  expect(selected.amplitudeRatio).toBeCloseTo(0.795, 3);
});

test("T3 — 해담KPS: a monotone series with an 81.2% SSE reduction is still refused, by the sign gate", () => {
  const result = cagrLegs(toPoints(byId("steady-rise").points));
  expect(result.status).toBe("single_trend");
  const candidate = result.candidates[0];
  expect(candidate.accepted).toBe(false);
  expect(candidate.rejectedBy).toBe("sign");
  // The SSE gate alone would have accepted it — that is exactly what the sign gate prevents.
  expect(candidate.sseReduction).toBeGreaterThan(0.6);
  expect(candidate.oppositeSigns).toBe(false);
});

test("T2 — 디에프지: the acceleration is refused as a reversal", () => {
  const result = cagrLegs(toPoints(byId("accelerating").points));
  expect(result.status).toBe("single_trend");
  expect(result.headline).toBeCloseTo(0.3454, 4);
  expect(result.candidates[0].rejectedBy).toBe("sign");
  expect(result.candidates[0].sseReduction).toBeCloseTo(0.5223, 3);
});

test("the change point is the shared endpoint of both legs — never a gap year", () => {
  const result = cagrLegs(toPoints(byId("turning-point").points));
  expect(result.breakPeriod).toBe("2023");
  // leg 1 ends AT the break and leg 2 starts AT the break: the year is counted twice.
  expect(result.legs[0].toPeriod).toBe(result.breakPeriod as string);
  expect(result.legs[1].fromPeriod).toBe(result.breakPeriod as string);
  expect(result.legs[0].toValue).toBe(result.legs[1].fromValue);
  expect(result.legs[0].points + result.legs[1].points).toBe(byId("turning-point").points.length + 1);
});

test("invariant — the legs compose back to the whole-period change for every split case", () => {
  const splitCases = fixture.cases.filter((c) => c.expect.status === "one_break");
  expect(splitCases.length).toBeGreaterThanOrEqual(4);
  for (const testCase of splitCases) {
    const result = cagrLegs(toPoints(testCase.points), testCase.options);
    const values = testCase.points.map(([, value]) => value as number);
    const whole = values[values.length - 1] / values[0];
    const composed = result.legs.reduce((acc, leg) => acc * (1 + (leg.cagr as number)) ** leg.periods, 1);
    expect(composed).toBeCloseTo(whole, 12);
    expect(result.legs[0].fromValue).toBe(values[0]);
    expect(result.legs[result.legs.length - 1].toValue).toBe(values[values.length - 1]);
  }
});

test("invariant — a one-leg series satisfies (1 + g)^n = value_end / value_start", () => {
  for (const id of ["accelerating", "steady-rise", "early-dip", "flat"]) {
    const testCase = byId(id);
    const result = cagrLegs(toPoints(testCase.points));
    expect(result.status).toBe("single_trend");
    const leg = result.legs[0];
    expect(leg.periods).toBe(testCase.points.length - 1);
    const values = testCase.points.map(([, value]) => value as number);
    expect((1 + (leg.cagr as number)) ** leg.periods).toBeCloseTo(values[values.length - 1] / values[0], 12);
    expect(leg.cagr).toBe(result.headline);
  }
});

test("invariant — excluding the break from one leg would leave a gap year and break the composition", () => {
  const values = byId("turning-point").points.map(([, value]) => value as number);
  const whole = values[4] / values[0];
  // The off-by-one this pins: leg 1 stops one year BEFORE the break and leg 2 starts
  // one year after it. Each leg still looks plausible; together they skip 2023.
  const gapped = (values[1] / values[0]) * (values[4] / values[3]);
  expect(Math.abs(gapped - whole)).toBeGreaterThan(1e-3);
  const anchored = cagrLegs(toPoints(byId("turning-point").points));
  const composed = anchored.legs.reduce((acc, leg) => acc * (1 + (leg.cagr as number)) ** leg.periods, 1);
  expect(Math.abs(composed - whole)).toBeLessThan(1e-12);
});

test("Q1 — a candidate that was never gated is 'not_tested', not a fabricated verdict", () => {
  const result = cagrLegs(toPoints(byId("peak-2022").points));
  const untested = result.candidates.filter((c) => !c.accepted);
  expect(untested.length).toBeGreaterThan(0);
  for (const candidate of untested) {
    // Its measured values are kept — only the verdict says the gates were never run.
    expect(candidate.sseReduction).toBeGreaterThan(0);
    expect(candidate.rejectedBy).toBe("not_tested");
  }
  // The one candidate that WAS tested carries a real gate verdict.
  const tested = result.candidates.find((c) => c.accepted);
  expect(tested?.rejectedBy).toBeNull();
});

test("T7 — only the largest-improvement candidate is tested (no fallback hunt)", () => {
  const result = cagrLegs(toPoints(byId("peak-2022").points));
  expect(result.status).toBe("one_break");
  expect(result.candidates.length).toBe(2);
  expect(result.candidates[0].sseReduction).toBeCloseTo(0.8333, 3);
  expect(result.candidates[1].sseReduction).toBeCloseTo(0.9821, 3);
  // The accepted split is c=3 (2022) — the c=2 split would have produced +18.3% / -2.9%.
  expect(result.candidates[1].accepted).toBe(true);
  expect(result.legs[0].cagr).toBeCloseTo(0.1498, 4);
  expect(result.legs[1].cagr).toBeCloseTo(-0.0823, 4);
});

test("T8 — the eight-point series sits just above the 60% default", () => {
  const result = cagrLegs(toPoints(byId("eight-point").points));
  expect(result.status).toBe("one_break");
  const selected = result.candidates.find((c) => c.accepted);
  expect(selected?.atPeriod).toBe("2022");
  expect(selected?.sseReduction).toBeCloseTo(0.6087, 3);
  expect(selected?.amplitudeRatio).toBeCloseTo(0.4286, 3);
});

test("T10 — a flat series is one leg with cagr 0", () => {
  const result = cagrLegs(toPoints(byId("flat").points));
  expect(result.status).toBe("single_trend");
  expect(result.overallTrend).toEqual({ method: "theil-sen", slopePerPeriod: 0, direction: "flat" });
  expect(result.legs.length).toBe(1);
  expect(result.legs[0].cagr).toBe(0);
});

test("T12 — a non-positive endpoint kills that leg's CAGR but the leg is still reported", () => {
  const start = cagrLegs(toPoints(byId("non-positive-start").points));
  expect(start.legs[0].cagr).toBeNull();
  expect(start.legs[0].reason).toBe("non_positive_endpoint");
  expect(start.headline).toBeNull();
  const end = cagrLegs(toPoints(byId("non-positive-end").points));
  expect(end.legs[0].cagr).toBeNull();
  expect(end.legs[0].reason).toBe("non_positive_endpoint");
  // Zero period distance (2024 and 2024-Q1 share a period value) is its own reason.
  expect(cagrLegs(toPoints(byId("zero-periods").points)).legs[0].reason).toBe("non_positive_periods");
});

test("T14 — minLegPoints 2 lets 마루기술's leading one-year dip become a leg", () => {
  const result = cagrLegs(toPoints(byId("early-dip").points), { minLegPoints: 2 });
  expect(result.status).toBe("one_break");
  expect(result.legs[0].points).toBe(2);
  expect(result.legs[0].cagr).toBeCloseTo(-0.061, 4);
  expect(result.legs[1].cagr).toBeCloseTo(0.2217, 4);
  // The shipped default (3) is what keeps that dip out of the report.
  expect(DEFAULT_MIN_LEG_POINTS).toBe(3);
  expect(cagrLegs(toPoints(byId("early-dip").points)).status).toBe("single_trend");
});

test("the amplitude gate rejects a case the SSE gate accepts", () => {
  const result = cagrLegs(toPoints(byId("amplitude-gate-only").points));
  const candidate = result.candidates[0];
  expect(candidate.rejectedBy).toBe("amplitude");
  expect(candidate.sseReduction).toBeCloseTo(1, 6);
  expect(candidate.amplitudeRatio).toBeCloseTo(0.1, 6);
  expect(result.status).toBe("single_trend");
});

test("the SSE gate rejects a case the amplitude gate accepts", () => {
  const result = cagrLegs(toPoints(byId("sse-gate-only").points));
  const candidate = result.candidates[0];
  expect(candidate.rejectedBy).toBe("sse");
  expect(candidate.oppositeSigns).toBe(true);
  expect(candidate.amplitudeRatio).toBeGreaterThan(0.3);
  expect(candidate.sseReduction).toBeLessThan(0.6);
});

test("options are validated: maxBreaks > 1 is refused, not silently treated as 1", () => {
  const points = toPoints(byId("turning-point").points);
  expect(() => cagrLegs(points, { maxBreaks: 2 })).toThrow(/maxBreaks/);
  expect(() => cagrLegs(points, { minLegPoints: 1 })).toThrow(/minLegPoints/);
  expect(cagrLegs(points, { maxBreaks: 0 }).status).toBe("single_trend");
});

// ── composite path (design §5.3.2) ──

const REGION = ["R"];
const SEGMENTS = ["A", "B"];

test("composite path: a monotone projection keeps rollupCagr byte-identical", () => {
  const baseline2026 = { R: { A: 120, B: 80 } };
  const cagrBase = { R: { A: 0.05, B: 0.12 } };
  const legacy = (projectedTotal(baseline2026, cagrBase, REGION, SEGMENTS, 4) / 200) ** (1 / 4) - 1;
  expect(rollupCagr(200, baseline2026, cagrBase, REGION, SEGMENTS, 4)).toBe(legacy);
  expect(rollupCagrLegs(200, baseline2026, cagrBase, REGION, SEGMENTS, 4).status).toBe("single_trend");
});

test("composite path: a negative cell rate reverses the path and makes the composite leg-aware", () => {
  // Cells are clamped to [0, 0.25] on the derivation path today, so this table is a
  // legacy/hand-entered one — exactly the input §5.3.2 says the rule must survive.
  const baseline2026 = { R: { A: 100, B: 100 } };
  const cagrBase = { R: { A: 0.3, B: -0.9 } };
  const legs = rollupCagrLegs(200, baseline2026, cagrBase, REGION, SEGMENTS, 4);
  expect(legs.status).toBe("one_break");
  expect(legs.headline).toBeNull();
  expect(legs.legs.map((leg) => [leg.fromPeriod, leg.toPeriod])).toEqual([
    ["2026", "2028"],
    ["2028", "2030"],
  ]);
  expect(legs.legs[0].cagr).toBeCloseTo(-0.078, 3);
  expect(legs.legs[1].cagr).toBeCloseTo(0.2962, 4);
  // The single number in the required `bottomUpCagr` slot is the last leg, never the
  // reversal-spanning average (which would be the +8.3% endpoint figure).
  const spanning = (projectedTotal(baseline2026, cagrBase, REGION, SEGMENTS, 4) / 200) ** (1 / 4) - 1;
  expect(rollupCagr(200, baseline2026, cagrBase, REGION, SEGMENTS, 4)).toBeCloseTo(0.2962, 4);
  expect(rollupCagr(200, baseline2026, cagrBase, REGION, SEGMENTS, 4)).not.toBeCloseTo(spanning, 4);
});
