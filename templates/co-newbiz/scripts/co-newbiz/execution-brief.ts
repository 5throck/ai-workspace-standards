// @version 1.0.0
import { parseArgs } from "node:util";
import { openReadOnlyDb, resetDb } from "../../db/client.ts";
import { resolveWaccConfirmation } from "../../db/lib/wacc-confirmation.ts";
import { resolveProjectHurdleIrr, resolveProjectWacc } from "../../db/lib/wacc.ts";
import {
  caseInputsForProject,
  deterministicCaseYearTable,
  resolveBusinessCaseParams,
  resolveBusinessCaseParamsDefaults,
  resolveS5InvestmentPlan,
} from "../../app/web-next/lib/business-case-generator.ts";
import { s5PinStatusForProject } from "../../app/web-next/lib/s5-plan-pin-s8.ts";
import { staffingSummaryVector } from "../../app/web-next/lib/staffing-plan.ts";
import { renderExecutionBriefMarkdown, type ExecutionBriefScenario } from "../../app/web-next/lib/execution-brief.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    "db-path": { type: "string" },
    json: { type: "boolean", default: false },
  },
});

if (!values.project) {
  throw new Error("Usage: bun scripts/co-newbiz/execution-brief.ts --project ID [--json] [--db-path PATH]");
}

const db = openReadOnlyDb(values["db-path"]);
try {
  const projectId = values.project;
  const project = db
    .query("SELECT id, project_no, project_name, track, source_opportunity_id FROM md_project WHERE id = ?")
    .get(projectId) as {
    id: string;
    project_no: string | null;
    project_name: string | null;
    track: string | null;
    source_opportunity_id: string | null;
  } | null;
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const opportunity = project.source_opportunity_id
    ? (db.query("SELECT id, name FROM opportunity WHERE id = ?").get(project.source_opportunity_id) as {
        id: string;
        name: string;
      } | null)
    : null;
  const gates = db
    .query(
      `SELECT entity_type, gate, decision, decided_by, decided_at, rationale
       FROM gate_decision
       WHERE (entity_type = 'project' AND entity_id = ?)
          OR (entity_type = 'opportunity' AND entity_id = ?)
       ORDER BY decided_at, id`,
    )
    .all(projectId, project.source_opportunity_id ?? "__none__") as Array<{
    entity_type: string;
    gate: string;
    decision: string;
    decided_by: string;
    decided_at: string;
    rationale: string;
  }>;
  const confirmation = resolveWaccConfirmation(db, projectId);
  const wacc = resolveProjectWacc(db, projectId);
  const hurdle = resolveProjectHurdleIrr(db, projectId);
  const plan = resolveS5InvestmentPlan(db, projectId);
  const planTotals = plan
    ? {
        capex_total_krw_m: plan.capexByYear.reduce((a, b) => a + b, 0),
        labor_opex_total_krw_m: plan.laborOpexByYear.reduce((a, b) => a + b, 0),
        gov_rnd_total_krw_m: plan.govRndByYear.reduce((a, b) => a + b, 0),
        staffing_total_krw_m: plan.staffing
          ? (() => {
              const v = staffingSummaryVector(plan.staffing, plan.horizonYears);
              return v.annualByYear.reduce((a, b) => a + b, 0) + v.recruitingByYear.reduce((a, b) => a + b, 0);
            })()
          : null,
      }
    : null;
  const inputs = caseInputsForProject(projectId);
  const params = inputs.bcParams ?? resolveBusinessCaseParams(db, projectId);
  const defaultParams = resolveBusinessCaseParamsDefaults();
  let pin: { state: string; stale: boolean; reasons: string[] } | null = null;
  try {
    const status = s5PinStatusForProject(db, projectId);
    pin = { state: status.state, stale: status.stale, reasons: status.reasons };
  } catch {
    pin = null;
  }
  const persistedRows = db
    .query(
      `SELECT m.id AS model_id, m.created_at AS model_created_at, v.scenario, v.percentile, v.npv_krw_m
       FROM business_case_model m JOIN valuation_simulation v ON v.model_id = m.id
       WHERE m.project_id = ? AND m.kind = 'valuation' AND m.target_id IS NULL AND m.archived_at IS NULL
         AND COALESCE(m.variant, 'market_forward') = 'market_forward'
       ORDER BY m.created_at DESC, m.id DESC, v.percentile ASC`,
    )
    .all(projectId) as Array<{
    model_id: string;
    model_created_at: string;
    scenario: string;
    percentile: string;
    npv_krw_m: number;
  }>;
  const latest = new Map<string, typeof persistedRows>();
  for (const row of persistedRows) {
    const list = latest.get(row.scenario);
    if (!list) latest.set(row.scenario, [row]);
    else if (list[0].model_id === row.model_id) list.push(row);
  }
  const scenarios: ExecutionBriefScenario[] = (["base", "downside", "upside"] as const).map((scenario) => {
    const table = deterministicCaseYearTable(inputs, scenario);
    const rows = latest.get(scenario) ?? [];
    const val = (p: string) => rows.find((r) => r.percentile === p)?.npv_krw_m ?? null;
    return {
      scenario,
      deterministic_npv_krw_m: table.npv,
      irr: table.irrValue,
      payback_years: table.bepYear,
      persisted_p05_krw_m: val("p05"),
      persisted_p50_krw_m: val("p50"),
      persisted_p95_krw_m: val("p95"),
    };
  });
  const snapshot = {
    project: { id: project.id, project_no: project.project_no, name: project.project_name, track: project.track },
    opportunity,
    generated_at: new Date().toISOString(),
    gates,
    wacc: {
      value: confirmation.wacc_value ?? wacc.value,
      source: confirmation.confirmed ? "user" : wacc.source,
      hurdle_value: confirmation.hurdle_value ?? hurdle?.value ?? null,
      confirmed: confirmation.confirmed,
      missing: confirmation.missing,
    },
    s5: planTotals
      ? { available: true, ...planTotals }
      : {
          available: false,
          capex_total_krw_m: null,
          labor_opex_total_krw_m: null,
          gov_rnd_total_krw_m: null,
          staffing_total_krw_m: null,
        },
    params: {
      investment_basis: params.investmentBasis,
      profit_tax_mode: params.profitTaxMode ?? 0,
      working_capital_outflow_krw_m: params.workingCapitalOutflowKrwM ?? [],
      ramp_up: params.rampUp ?? defaultParams.rampUp,
    },
    pin,
    scenarios,
  };
  if (values.json) console.log(JSON.stringify(snapshot, null, 2));
  else console.log(renderExecutionBriefMarkdown(snapshot));
} finally {
  resetDb();
}
