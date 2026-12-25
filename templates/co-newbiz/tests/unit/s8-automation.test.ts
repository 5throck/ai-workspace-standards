// @version 1.0.0
import { test, expect, describe } from "bun:test";
import {
  analyzeS8Sensitivity,
  buildS8DownsideReport,
  compareS8GrowthScenarios,
  reconcileS8ScenarioResults,
  solveS8P05BreakEven,
} from "../../app/web-next/lib/s8-automation.ts";
import {
  deterministicCaseYearTable,
  resolveBusinessCaseParamsDefaults,
  runSeededSimulation,
  type CaseInputs,
} from "../../app/web-next/lib/business-case-generator.ts";

function baseInputs(overrides: Partial<CaseInputs> = {}): CaseInputs {
  const params = {
    ...resolveBusinessCaseParamsDefaults(),
    investmentBasis: "s5_pnl" as const,
    captureRate: 0.05,
    rampUp: [0.4, 0.7, 0.75, 0.8, 0.85],
    iterations: 300,
    profitTaxMode: 1 as const,
  };
  return {
    projectId: "01TESTAUTOMATION00000000",
    marketSizeKrwM: 100_000,
    anchorGrowth: 0.1,
    wacc: {
      value: 0.08,
      source: "default",
      assumption_id: null,
      run_id: null,
      as_of: null,
      rationale: null,
      anchor_ref: null,
    },
    growthModel: {
      market: { growth: 0.128, disp: 0.25, growthSource: "test", dispSource: "test" },
      historical: null,
      companyRevenue: null,
    },
    entryMarketFx: { rate: 1300, source: "person", currency: "USD", scale: 1 },
    entryMarketFxVolatility: 0.1,
    bcParams: params,
    s5Plan: {
      modelId: "model-1",
      horizonYears: 5,
      capexByYear: [200, 100, 0, 0, 0],
      laborByYear: [1200, 1500, 1700, 1800, 1800],
      opexByYear: [300, 400, 500, 500, 500],
      laborOpexByYear: [1500, 1900, 2200, 2300, 2300],
      govRndByYear: [0, 0, 0, 0, 0],
      opexCovered: [true, true, true, true, true],
      skippedLines: 0,
      lineHash: "abc",
    },
    ...overrides,
  } as CaseInputs;
}

describe("S8 automation helpers", () => {
  test("compareS8GrowthScenarios is deterministic and increases NPV with growth", () => {
    const inputs = baseInputs();
    const rows = compareS8GrowthScenarios(inputs, [0.094, 0.128, 0.179]);
    expect(rows.map((r) => r.label)).toEqual(["conservative", "standard", "positive"]);
    expect(rows[0].npv_krw_m).toBeLessThan(rows[1].npv_krw_m);
    expect(rows[1].npv_krw_m).toBeLessThan(rows[2].npv_krw_m);
    expect(compareS8GrowthScenarios(inputs, [0.094, 0.128, 0.179])).toEqual(rows);
  });

  test("sensitivity decomposition uses common random numbers and isolates growth dispersion", () => {
    const inputs = baseInputs();
    const first = analyzeS8Sensitivity(inputs, { growths: [0.128], iterations: 300 });
    const second = analyzeS8Sensitivity(inputs, { growths: [0.128], iterations: 300 });
    expect(first).toEqual(second);
    const row = first[0];
    expect(row.base.seed).toBe(row.fixed_growth.seed);
    expect(row.fixed_growth.p05).toBeGreaterThanOrEqual(row.base.p05);
    expect(row.p05_improvement_fixed_growth_krw_m).toBeCloseTo(row.fixed_growth.p05 - row.base.p05, 8);
    expect(row.fx_active).toBe(true);
    expect(Number.isFinite(row.fixed_fx.p05)).toBe(true);
  });

  test("break-even solver reports per-lever thresholds and unsupported levers", () => {
    const inputs = baseInputs({
      bcParams: {
        ...resolveBusinessCaseParamsDefaults(),
        investmentBasis: "s5_pnl",
        captureRate: 0.05,
        rampUp: [0.4, 0.7, 0.75, 0.8, 0.85],
        iterations: 200,
        profitTaxMode: 1,
      },
    });
    const report = solveS8P05BreakEven(inputs, { targetGrowth: 0.128, iterations: 200 });
    expect(report.iterations).toBe(200);
    expect(report.target_growth).toBe(0.128);
    expect(report.thresholds.map((t) => t.dimension)).toEqual([
      "growth_mean",
      "growth_dispersion",
      "capture_rate",
      "opex_reduction",
      "y5_utilization",
    ]);
    const growth = report.thresholds.find((t) => t.dimension === "growth_mean");
    expect(growth).toBeDefined();
    if (!growth) return;
    expect(["threshold_found", "already_met", "not_reached_within_bound"]).toContain(growth.status);
    if (growth.status === "threshold_found") {
      expect(growth.threshold ?? 0).toBeGreaterThanOrEqual(0.128);
      expect(growth.evaluated_p05_at_threshold_krw_m ?? -Infinity).toBeGreaterThanOrEqual(-1e-6);
    }
    const noPlan = solveS8P05BreakEven(baseInputs({ s5Plan: null }), { targetGrowth: 0.128, iterations: 100 });
    expect(noPlan.thresholds.find((t) => t.dimension === "opex_reduction")?.status).toBe("not_applicable");
    const anchored = solveS8P05BreakEven(baseInputs({ revenueAnchor: { krwM: 5000, source: "test" } }), {
      targetGrowth: 0.128,
      iterations: 100,
    });
    expect(anchored.thresholds.find((t) => t.dimension === "capture_rate")?.status).toBe("not_applicable");
  });

  test("buildS8DownsideReport combines sensitivity and break-even", () => {
    const report = buildS8DownsideReport(baseInputs(), { targetGrowth: 0.128, iterations: 100 });
    expect(report.sensitivity).toHaveLength(1);
    expect(report.break_even.target_growth).toBe(0.128);
  });

  test("reconciliation matches identical persisted rows and reports mismatches", () => {
    const inputs = baseInputs({
      bcParams: {
        ...resolveBusinessCaseParamsDefaults(),
        investmentBasis: "s5_pnl",
        captureRate: 0.05,
        iterations: 100,
      },
    });
    const sim = runSeededSimulation(inputs, "base");
    const table = deterministicCaseYearTable(inputs, "base");
    const persisted = [
      {
        scenario: "base" as const,
        model_id: "m1",
        p05: sim.p05,
        p50: sim.p50,
        p95: sim.p95,
        irr: table.irrValue,
        bep_year: table.bepYear,
        note: `deterministic_npv_krw_m=${table.npv}`,
      },
    ];
    const rows = reconcileS8ScenarioResults(inputs, persisted);
    expect(rows.find((r) => r.scenario === "base")?.matches).toBe(true);
    expect(rows.find((r) => r.scenario === "downside")?.matches).toBe(false);
    const changed = reconcileS8ScenarioResults(inputs, [{ ...persisted[0], p05: sim.p05 + 100 }]);
    const base = changed.find((r) => r.scenario === "base");
    expect(base?.matches).toBe(false);
    expect(base?.deltas.p05).toBeCloseTo(-100, 6);
  });

  test("seeded simulation reproduces the same percentiles for the same inputs", () => {
    const inputs = baseInputs();
    expect(runSeededSimulation(inputs, "base")).toEqual(runSeededSimulation(inputs, "base"));
  });
});
