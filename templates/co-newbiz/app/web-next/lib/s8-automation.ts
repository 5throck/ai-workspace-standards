// @version 1.0.0
/**
 * Read-only S8 automation helpers: deterministic growth comparison, downside
 * sensitivity decomposition (growth dispersion vs FX), seeded NPV p05
 * break-even thresholds, and persisted-result reconciliation.
 *
 * Everything here is pure over (inputs, options) except the reconciliation
 * helper's input rows. The same seed and inputs reproduce identical results.
 * Outputs are decision support only — scenario adoption and gate decisions
 * remain human acts.
 */
import {
  deterministicCaseYearTable,
  effGrowthDisp,
  resolveBusinessCaseParamsDefaults,
  runSeededSimulation,
  type BusinessCaseParams,
  type CaseInputs,
  type Scenario,
  type SimulationResult,
} from "./business-case-generator.ts";

export const S8_SCENARIO_LABELS = ["conservative", "standard", "positive"] as const;

function resolvedParams(inputs: CaseInputs): BusinessCaseParams {
  return inputs.bcParams ?? resolveBusinessCaseParamsDefaults();
}

function withParams(inputs: CaseInputs, patch: Partial<BusinessCaseParams>): CaseInputs {
  return { ...inputs, bcParams: { ...resolvedParams(inputs), ...patch } };
}

export interface S8GrowthComparisonRow {
  label: string;
  growth: number;
  npv_krw_m: number;
  irr: number | null;
  discounted_payback_years: number | null;
  national_profit_tax_krw_m: number[];
  local_profit_tax_krw_m: number[];
}

/** Deterministic NPV/IRR/payback for explicit growth overrides (one entry per growth). */
export function compareS8GrowthScenarios(
  inputs: CaseInputs,
  growths: readonly number[],
  labels: readonly string[] = S8_SCENARIO_LABELS,
): S8GrowthComparisonRow[] {
  return growths.map((value, index) => {
    const growthOverride = Number(value);
    const result = deterministicCaseYearTable(
      withParams(inputs, { growthOverride, growthOverrideSource: "Comparison input" }),
      "base",
    );
    return {
      label: labels[index] ?? `scenario_${index + 1}`,
      growth: growthOverride,
      npv_krw_m: result.npv,
      irr: result.irrValue,
      discounted_payback_years: result.bepYear,
      national_profit_tax_krw_m: result.rows.map((row) => row.nationalProfitTax ?? 0),
      local_profit_tax_krw_m: result.rows.map((row) => row.localProfitTax ?? 0),
    };
  });
}

export interface S8SensitivityOptions {
  scenario?: Scenario;
  growths?: readonly number[];
  labels?: readonly string[];
  iterations?: number;
}

export interface S8SensitivityRow {
  label: string;
  growth: number;
  base: SimulationResult;
  fixed_growth: SimulationResult;
  fixed_fx: SimulationResult;
  /** p05 improvement when only growth dispersion is removed (same seed, same draws). */
  p05_improvement_fixed_growth_krw_m: number;
  /** p05 improvement when only FX volatility is removed (same seed, same draws). */
  p05_improvement_fixed_fx_krw_m: number;
  fx_active: boolean;
}

function sensitivityInputs(inputs: CaseInputs, growth: number, iterations?: number): CaseInputs {
  return withParams(inputs, {
    growthOverride: growth,
    growthOverrideSource: "Sensitivity input",
    ...(iterations !== undefined ? { iterations, iterationsSource: "Sensitivity input" } : {}),
  });
}

/**
 * Common-random-numbers downside decomposition: each growth row runs the same
 * seeded draws three ways — as-is, growth dispersion fixed at zero
 * (`sigmaOverride: 0`), and FX volatility fixed at zero. The p05 improvements
 * are therefore directly attributable to each risk source.
 */
export function analyzeS8Sensitivity(inputs: CaseInputs, options: S8SensitivityOptions = {}): S8SensitivityRow[] {
  const scenario = options.scenario ?? "base";
  const growths = options.growths ?? [effGrowthDisp(inputs, scenario).growth];
  const labels = options.labels ?? growths.map((_, i) => `scenario_${i + 1}`);
  const fxActive = Boolean(inputs.entryMarketFx);
  return growths.map((growth, index) => {
    const baseInput = sensitivityInputs(inputs, growth, options.iterations);
    const base = runSeededSimulation(baseInput, scenario);
    const fixedGrowth = runSeededSimulation(
      withParams(baseInput, { sigmaOverride: 0, sigmaOverrideSource: "Sensitivity input" }),
      scenario,
    );
    const fixedFx = runSeededSimulation(
      { ...baseInput, ...(fxActive ? { entryMarketFxVolatility: 0 } : {}) },
      scenario,
    );
    return {
      label: labels[index] ?? `scenario_${index + 1}`,
      growth,
      base,
      fixed_growth: fixedGrowth,
      fixed_fx: fixedFx,
      p05_improvement_fixed_growth_krw_m: fixedGrowth.p05 - base.p05,
      p05_improvement_fixed_fx_krw_m: fixedFx.p05 - base.p05,
      fx_active: fxActive,
    };
  });
}

export type S8BreakEvenDimension =
  | "growth_mean"
  | "growth_dispersion"
  | "capture_rate"
  | "opex_reduction"
  | "y5_utilization";

export type S8BreakEvenStatus = "threshold_found" | "not_reached_within_bound" | "already_met" | "not_applicable";

export interface S8BreakEvenThreshold {
  dimension: S8BreakEvenDimension;
  /** `at_least` for levers that raise p05 as the value rises; `at_most` for dispersion. */
  direction: "at_least" | "at_most";
  status: S8BreakEvenStatus;
  threshold: number | null;
  evaluated_p05_at_threshold_krw_m: number | null;
  bound_value: number;
  bound_p05_krw_m: number | null;
  note: string | null;
}

export interface S8BreakEvenReport {
  scenario: Scenario;
  target_growth: number;
  iterations: number;
  baseline_p05_krw_m: number;
  thresholds: S8BreakEvenThreshold[];
}

export interface S8BreakEvenOptions {
  scenario?: Scenario;
  targetGrowth?: number;
  iterations?: number;
  labels?: readonly string[];
}

interface BoundaryResult {
  status: S8BreakEvenStatus;
  threshold: number | null;
  evaluatedP05: number | null;
  boundValue: number;
  boundP05: number;
}

function solveBoundary(
  evaluate: (x: number) => number,
  low: number,
  high: number,
  direction: "increase" | "decrease",
): BoundaryResult {
  const lowP05 = evaluate(low);
  const highP05 = evaluate(high);
  if (direction === "increase") {
    if (lowP05 >= 0)
      return { status: "already_met", threshold: low, evaluatedP05: lowP05, boundValue: high, boundP05: highP05 };
    if (highP05 < 0)
      return {
        status: "not_reached_within_bound",
        threshold: null,
        evaluatedP05: null,
        boundValue: high,
        boundP05: highP05,
      };
    let lo = low;
    let hi = high;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (evaluate(mid) >= 0) hi = mid;
      else lo = mid;
    }
    return {
      status: "threshold_found",
      threshold: hi,
      evaluatedP05: evaluate(hi),
      boundValue: high,
      boundP05: highP05,
    };
  }
  if (highP05 >= 0)
    return { status: "already_met", threshold: high, evaluatedP05: highP05, boundValue: low, boundP05: lowP05 };
  if (lowP05 < 0)
    return {
      status: "not_reached_within_bound",
      threshold: null,
      evaluatedP05: null,
      boundValue: low,
      boundP05: lowP05,
    };
  let lo = low;
  let hi = high;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (evaluate(mid) >= 0) lo = mid;
    else hi = mid;
  }
  return { status: "threshold_found", threshold: lo, evaluatedP05: evaluate(lo), boundValue: low, boundP05: lowP05 };
}

/**
 * Solve, by bisection over the same seeded simulation, how far each lever must
 * move for the target scenario's NPV p05 to reach zero. Fields not applicable to
 * the case (no S5 plan, revenue-anchored case) report `not_applicable` rather
 * than inventing a threshold.
 */
export function solveS8P05BreakEven(inputs: CaseInputs, options: S8BreakEvenOptions = {}): S8BreakEvenReport {
  const scenario = options.scenario ?? "base";
  const params = resolvedParams(inputs);
  const targetGrowth = options.targetGrowth ?? effGrowthDisp(inputs, scenario).growth;
  const iterations = options.iterations;
  const baseInput = sensitivityInputs(inputs, targetGrowth, iterations);
  const baseResult = runSeededSimulation(baseInput, scenario);
  const currentDisp = effGrowthDisp(baseInput, scenario).disp;
  const p05Of = (next: CaseInputs): number => runSeededSimulation(next, scenario).p05;
  const rampIndex = Math.min(4, Math.max(0, (params.horizonYears ?? 5) - 1));
  const currentRamp = [...(params.rampUp ?? resolveBusinessCaseParamsDefaults().rampUp)];
  const defaults = resolveBusinessCaseParamsDefaults().rampUp;
  while (currentRamp.length <= rampIndex) currentRamp.push(defaults[currentRamp.length] ?? 0.85);
  const currentY5 = currentRamp[rampIndex] ?? 0.85;
  const plan = inputs.s5Plan ?? null;
  const defaultRow = (
    dimension: S8BreakEvenDimension,
    direction: "at_least" | "at_most",
    note: string,
  ): S8BreakEvenThreshold => ({
    dimension,
    direction,
    status: "not_applicable",
    threshold: null,
    evaluated_p05_at_threshold_krw_m: null,
    bound_value: 0,
    bound_p05_krw_m: null,
    note,
  });
  const toThreshold = (
    dimension: S8BreakEvenDimension,
    direction: "at_least" | "at_most",
    result: BoundaryResult,
    note: string | null = null,
  ): S8BreakEvenThreshold => ({
    dimension,
    direction,
    status: result.status,
    threshold: result.threshold,
    evaluated_p05_at_threshold_krw_m: result.evaluatedP05,
    bound_value: result.boundValue,
    bound_p05_krw_m: result.boundP05,
    note,
  });

  const thresholds: S8BreakEvenThreshold[] = [];

  const growthHigh = Math.max(1, targetGrowth * 4);
  thresholds.push(
    toThreshold(
      "growth_mean",
      "at_least",
      solveBoundary(
        (growth) => p05Of(sensitivityInputs(inputs, growth, iterations)),
        targetGrowth,
        growthHigh,
        "increase",
      ),
    ),
  );

  const dispersionHigh = Math.max(0.25, currentDisp);
  thresholds.push(
    toThreshold(
      "growth_dispersion",
      "at_most",
      solveBoundary(
        (disp) =>
          p05Of(
            withParams(baseInput, {
              sigmaOverride: disp,
              sigmaOverrideSource: "Sensitivity input",
            }),
          ),
        0,
        dispersionHigh,
        "decrease",
      ),
    ),
  );

  if (inputs.revenueAnchor) {
    thresholds.push(defaultRow("capture_rate", "at_least", "Revenue-anchored case; capture rate is not used."));
  } else {
    const captureHigh = Math.max(1, params.captureRate * 4);
    const captureResult = solveBoundary(
      (captureRate) => p05Of(withParams(baseInput, { captureRate, captureSource: "Sensitivity input" })),
      params.captureRate,
      captureHigh,
      "increase",
    );
    thresholds.push(toThreshold("capture_rate", "at_least", captureResult));
  }

  if (!plan) {
    thresholds.push(
      defaultRow("opex_reduction", "at_least", "No S5 investment plan linked; opex reduction is not available."),
    );
  } else {
    const reducePlan = (reduction: number) => ({
      ...plan,
      laborOpexByYear: plan.laborOpexByYear.map((v) => v * (1 - reduction)),
      govRndByYear: plan.govRndByYear.map((v) => v * (1 - reduction)),
    });
    const opexResult = solveBoundary(
      (reduction) => p05Of({ ...baseInput, s5Plan: reducePlan(reduction) }),
      0,
      1,
      "increase",
    );
    thresholds.push(toThreshold("opex_reduction", "at_least", opexResult));
  }

  const utilizationResult = solveBoundary(
    (value) => {
      const nextRamp = currentRamp.map((v, i) => (i === rampIndex ? value : v));
      return p05Of(withParams(baseInput, { rampUp: nextRamp, rampSource: "Sensitivity input" }));
    },
    currentY5,
    1,
    "increase",
  );
  thresholds.push(toThreshold("y5_utilization", "at_least", utilizationResult));

  return {
    scenario,
    target_growth: targetGrowth,
    iterations: baseResult.iterations,
    baseline_p05_krw_m: baseResult.p05,
    thresholds,
  };
}

export interface S8DownsideReport {
  sensitivity: S8SensitivityRow[];
  break_even: S8BreakEvenReport;
}

export function buildS8DownsideReport(inputs: CaseInputs, options: S8BreakEvenOptions = {}): S8DownsideReport {
  const scenario = options.scenario ?? "base";
  const targetGrowth = options.targetGrowth ?? effGrowthDisp(inputs, scenario).growth;
  const sensitivity = analyzeS8Sensitivity(inputs, {
    scenario,
    growths: [targetGrowth],
    labels: options.labels ?? ["standard"],
    iterations: options.iterations,
  });
  const breakEven = solveS8P05BreakEven(inputs, { ...options, scenario, targetGrowth });
  return { sensitivity, break_even: breakEven };
}

export interface PersistedS8Scenario {
  scenario: Scenario;
  model_id: string;
  p05?: number | null;
  p50?: number | null;
  p95?: number | null;
  irr?: number | null;
  bep_year?: number | null;
  note?: string | null;
}

export interface S8ReconcileRow {
  scenario: Scenario;
  model_id: string | null;
  persisted: {
    p05: number | null;
    p50: number | null;
    p95: number | null;
    irr: number | null;
    bep_year: number | null;
    deterministic_npv_krw_m: number | null;
  };
  recomputed: {
    p05: number;
    p50: number;
    p95: number;
    irr: number | null;
    bep_year: number | null;
    deterministic_npv_krw_m: number;
  };
  deltas: {
    p05: number | null;
    p50: number | null;
    p95: number | null;
    irr: number | null;
    bep_year: number | null;
  };
  matches: boolean;
}

function parseDeterministicNpv(note: string | null | undefined): number | null {
  if (!note) return null;
  const m = /(?:^|;\s*)deterministic_npv_krw_m=(-?[0-9.]+)/.exec(note);
  return m ? Number(m[1]) : null;
}

const near = (a: number | null, b: number | null, tolerance = 1e-4): boolean =>
  a == null && b == null ? true : a == null || b == null ? false : Math.abs(a - b) <= tolerance;

/**
 * Compare the latest persisted scenario rows (p05/p50/p95, deterministic IRR
 * and payback) with a fresh recomputation from the project's current inputs.
 * Any mismatch is reported; nothing is rewritten.
 */
export function reconcileS8ScenarioResults(
  inputs: CaseInputs,
  persisted: readonly PersistedS8Scenario[],
): S8ReconcileRow[] {
  const byScenario = new Map<Scenario, PersistedS8Scenario>();
  for (const row of persisted) if (!byScenario.has(row.scenario)) byScenario.set(row.scenario, row);
  return (["base", "downside", "upside"] as const).map((scenario) => {
    const row = byScenario.get(scenario) ?? null;
    const sim = runSeededSimulation(inputs, scenario);
    const table = deterministicCaseYearTable(inputs, scenario);
    const persistedOut = {
      p05: row?.p05 ?? null,
      p50: row?.p50 ?? null,
      p95: row?.p95 ?? null,
      irr: row?.irr ?? null,
      bep_year: row?.bep_year ?? null,
      deterministic_npv_krw_m: parseDeterministicNpv(row?.note),
    };
    const recomputed = {
      p05: sim.p05,
      p50: sim.p50,
      p95: sim.p95,
      irr: table.irrValue,
      bep_year: table.bepYear,
      deterministic_npv_krw_m: table.npv,
    };
    const deltas = {
      p05: persistedOut.p05 == null ? null : recomputed.p05 - persistedOut.p05,
      p50: persistedOut.p50 == null ? null : recomputed.p50 - persistedOut.p50,
      p95: persistedOut.p95 == null ? null : recomputed.p95 - persistedOut.p95,
      irr:
        persistedOut.irr == null && recomputed.irr == null
          ? null
          : persistedOut.irr == null || recomputed.irr == null
            ? null
            : recomputed.irr - persistedOut.irr,
      bep_year:
        persistedOut.bep_year == null && recomputed.bep_year == null
          ? null
          : persistedOut.bep_year == null || recomputed.bep_year == null
            ? null
            : recomputed.bep_year - persistedOut.bep_year,
    };
    const deterministicMatch =
      persistedOut.deterministic_npv_krw_m == null ||
      near(persistedOut.deterministic_npv_krw_m, recomputed.deterministic_npv_krw_m, 1e-3);
    const matches =
      !!row &&
      near(persistedOut.p05, recomputed.p05) &&
      near(persistedOut.p50, recomputed.p50) &&
      near(persistedOut.p95, recomputed.p95) &&
      near(persistedOut.irr, recomputed.irr) &&
      near(persistedOut.bep_year, recomputed.bep_year) &&
      deterministicMatch;
    return {
      scenario,
      model_id: row?.model_id ?? null,
      persisted: persistedOut,
      recomputed,
      deltas,
      matches,
    };
  });
}
