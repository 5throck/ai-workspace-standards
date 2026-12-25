// @version 1.1.0
import { parseArgs } from "node:util";
import { openReadOnlyDb, resetDb } from "../../db/client.ts";
import { previewS5Repin } from "../../db/repositories/s5-plan-pin.ts";
import {
  caseInputsForProject,
  resolveBusinessCaseParamsDefaults,
} from "../../app/web-next/lib/business-case-generator.ts";
import {
  S8_SCENARIO_LABELS,
  analyzeS8Sensitivity,
  compareS8GrowthScenarios,
  reconcileS8ScenarioResults,
  solveS8P05BreakEven,
  type PersistedS8Scenario,
} from "../../app/web-next/lib/s8-automation.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    growth: { type: "string" },
    "db-path": { type: "string" },
    sensitivity: { type: "boolean", default: false },
    breakeven: { type: "boolean", default: false },
    reconcile: { type: "boolean", default: false },
    "target-growth": { type: "string" },
    iterations: { type: "string" },
  },
  allowPositionals: false,
});

const projectId = values.project;
const growth = values.growth?.split(",").map((item) => item.trim()) ?? [];
if (
  !projectId ||
  growth.length !== 3 ||
  growth.some((item) => !item || !Number.isFinite(Number(item)) || Number(item) < 0)
) {
  throw new Error(
    "Usage: bun scripts/co-newbiz/s8-compare.ts --project ID --growth 0.094,0.128,0.179 [--sensitivity] [--breakeven] [--reconcile] [--target-growth R] [--iterations N] [--db-path PATH]",
  );
}
const iterations = values.iterations === undefined ? undefined : Number(values.iterations);
if (iterations !== undefined && (!Number.isFinite(iterations) || iterations <= 0 || !Number.isInteger(iterations))) {
  throw new Error("--iterations must be a positive integer");
}
const targetGrowth = values["target-growth"] === undefined ? Number(growth[1]) : Number(values["target-growth"]);
if (!Number.isFinite(targetGrowth) || targetGrowth < 0) {
  throw new Error("--target-growth must be a non-negative ratio");
}

const db = openReadOnlyDb(values["db-path"]);
try {
  const project = db.query("SELECT track FROM md_project WHERE id = ?").get(projectId) as { track: string } | null;
  if (project?.track !== "greenfield") throw new Error("The comparison requires an existing Green Field project.");

  const inputs = caseInputsForProject(projectId);
  const params = inputs.bcParams ?? resolveBusinessCaseParamsDefaults();
  let pinStale: boolean | null = null;
  let pinWarning: string | null = null;
  let pinChanges: { plan: boolean; run: boolean } | null = null;
  if (inputs.s5Plan?.pinId) {
    try {
      const preview = previewS5Repin(db, projectId);
      pinStale = preview.changed;
      pinChanges = preview.changes;
    } catch (error) {
      pinWarning = error instanceof Error ? error.message : String(error);
    }
  }
  const growths = growth.map(Number);
  const report: Record<string, unknown> = {
    project_id: projectId,
    investment_basis: params.investmentBasis,
    s5_model_id: inputs.s5Plan?.modelId ?? null,
    s5_pin_id: inputs.s5Plan?.pinId ?? null,
    s5_pin_stale: pinStale,
    s5_pin_warning: pinWarning,
    s5_pin_changes: pinChanges,
    s5_cash_costs_krw_m: inputs.s5Plan
      ? {
          pre_launch: inputs.s5Plan.preLaunchKrwM ?? 0,
          capex_by_year: inputs.s5Plan.capexByYear,
          labor_opex_by_year: inputs.s5Plan.laborOpexByYear,
        }
      : null,
    wacc: { value: inputs.wacc.value, source: inputs.wacc.source },
    profit_tax_mode: params.profitTaxMode ?? 0,
    custom_profit_tax_rates: params.customProfitTaxRates ?? null,
    working_capital_outflow_krw_m: params.workingCapitalOutflowKrwM ?? [],
    scenarios: compareS8GrowthScenarios(inputs, growths),
  };

  if (values.sensitivity) {
    report.sensitivity = analyzeS8Sensitivity(inputs, {
      growths,
      labels: S8_SCENARIO_LABELS,
      iterations,
    }).map((row) => ({
      label: row.label,
      growth: row.growth,
      base: {
        p05: row.base.p05,
        p50: row.base.p50,
        p95: row.base.p95,
        seed: row.base.seed,
        iterations: row.base.iterations,
      },
      fixed_growth: {
        p05: row.fixed_growth.p05,
        p50: row.fixed_growth.p50,
        p95: row.fixed_growth.p95,
      },
      fixed_fx: { p05: row.fixed_fx.p05, p50: row.fixed_fx.p50, p95: row.fixed_fx.p95 },
      p05_improvement_fixed_growth_krw_m: row.p05_improvement_fixed_growth_krw_m,
      p05_improvement_fixed_fx_krw_m: row.p05_improvement_fixed_fx_krw_m,
      fx_active: row.fx_active,
    }));
  }

  if (values.breakeven) {
    report.break_even = solveS8P05BreakEven(inputs, {
      targetGrowth,
      iterations,
    });
  }

  if (values.reconcile) {
    const rawRows = db
      .query(
        `SELECT m.id AS model_id, m.created_at AS model_created_at, v.scenario, v.percentile, v.npv_krw_m,
                v.irr, v.bep_year, v.note, v.created_at AS sim_created_at
         FROM business_case_model m
         JOIN valuation_simulation v ON v.model_id = m.id
         WHERE m.project_id = ? AND m.kind = 'valuation' AND m.target_id IS NULL AND m.archived_at IS NULL
           AND COALESCE(m.variant, 'market_forward') = 'market_forward'
         ORDER BY m.created_at DESC, m.id DESC, v.percentile ASC`,
      )
      .all(projectId) as Array<{
      model_id: string;
      model_created_at: string;
      scenario: "base" | "downside" | "upside";
      percentile: string;
      npv_krw_m: number;
      irr: number | null;
      bep_year: number | null;
      note: string | null;
      sim_created_at: string;
    }>;
    const latestByScenario = new Map<string, { model_id: string; created_at: string; rows: typeof rawRows }>();
    for (const row of rawRows) {
      const existing = latestByScenario.get(row.scenario);
      if (!existing)
        latestByScenario.set(row.scenario, { model_id: row.model_id, created_at: row.model_created_at, rows: [row] });
      else if (existing.model_id === row.model_id) existing.rows.push(row);
    }
    const persisted: PersistedS8Scenario[] = [...latestByScenario.values()].map((entry) => {
      const p50 = entry.rows.find((r) => r.percentile === "p50");
      return {
        scenario: entry.rows[0].scenario,
        model_id: entry.model_id,
        p05: entry.rows.find((r) => r.percentile === "p05")?.npv_krw_m ?? null,
        p50: p50?.npv_krw_m ?? null,
        p95: entry.rows.find((r) => r.percentile === "p95")?.npv_krw_m ?? null,
        irr: p50?.irr ?? null,
        bep_year: p50?.bep_year ?? null,
        note: p50?.note ?? null,
      };
    });
    const reconciliation = reconcileS8ScenarioResults(inputs, persisted);
    report.reconciliation = {
      persisted_rows: persisted.length,
      all_match: reconciliation.every((row) => row.matches),
      rows: reconciliation,
    };
  }

  console.log(JSON.stringify(report, null, 2));
} finally {
  resetDb();
}
