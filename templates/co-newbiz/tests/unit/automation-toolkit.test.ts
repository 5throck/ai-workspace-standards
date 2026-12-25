// @version 1.0.1
import { test, expect, describe } from "bun:test";
import { readFileSync } from "node:fs";
import { auditStaffingPlan, type StaffingPlanEntry } from "../../app/web-next/lib/staffing-plan.ts";
import { renderExecutionBriefMarkdown, type ExecutionBriefSnapshot } from "../../app/web-next/lib/execution-brief.ts";
import { summarizeGatePrecheck, type GatePrecheckSnapshotView } from "../../app/web-next/lib/gate-precheck.ts";
import { auditWaccTaxConsistency } from "../../app/web-next/lib/wacc-tax-check.ts";
import { buildStalenessReport } from "../../app/web-next/lib/staleness-report.ts";

function plan(): StaffingPlanEntry {
  return {
    source: "staffing_plan",
    startYear: 1,
    endYear: 2,
    attritionBackfillPct: 0,
    rows: [
      {
        id: "r1",
        roleFamily: "산업용 센서",
        grade: "리드",
        headcountByYear: [1, 1],
        avgAnnualBaseSalaryKrwM: 100,
        salaryIncreaseRatePct: 0,
        onCostRatePct: 20,
        hireStartQuarter: null,
        recruitingOneOffKrwM: 0,
        salarySource: "https://example.com/wage",
      },
      {
        id: "r2",
        roleFamily: "응용 SW",
        grade: "구현",
        headcountByYear: [2, 0],
        avgAnnualBaseSalaryKrwM: null,
        salaryIncreaseRatePct: 0,
        onCostRatePct: null,
        hireStartQuarter: null,
        recruitingOneOffKrwM: 0,
        salarySource: null,
      },
      {
        id: "r3",
        roleFamily: "영업",
        grade: "담당",
        headcountByYear: [1, 1],
        avgAnnualBaseSalaryKrwM: 80,
        salaryIncreaseRatePct: 0,
        onCostRatePct: null,
        hireStartQuarter: null,
        recruitingOneOffKrwM: 0,
        salarySource: "",
      },
    ],
  };
}

describe("automation toolkit pure checks", () => {
  test("staffing audit flags missing salary, on-cost, sources, dips and manual overlap", () => {
    const report = auditStaffingPlan(plan(), 2, [
      { category: "labor", subCategory: "direct_labor", line: "산업용 센서 인건비", source: "manual" },
    ]);
    const codes = new Set(report.findings.map((f) => f.code));
    expect(codes.has("missing_salary")).toBe(true);
    expect(codes.has("missing_on_cost")).toBe(true);
    expect(codes.has("missing_salary_source")).toBe(true);
    expect(codes.has("unpriced_headcount")).toBe(true);
    expect(codes.has("headcount_dip")).toBe(true);
    expect(codes.has("manual_labor_overlap")).toBe(true);
    expect(report.ok).toBe(false);
    expect(report.errorCount).toBeGreaterThan(0);
    expect(report.findings.find((f) => f.code === "missing_salary_source")?.severity).toBe("warning");
  });

  test("staffing audit passes a fully priced and sourced plan", () => {
    const good: StaffingPlanEntry = {
      ...plan(),
      rows: [plan().rows[0]],
    };
    const report = auditStaffingPlan(good, 2);
    expect(report.findings.filter((f) => f.severity === "error")).toHaveLength(0);
    expect(report.ok).toBe(true);
  });

  test("execution brief renderer marks output as draft and includes scenarios", () => {
    const snapshot: ExecutionBriefSnapshot = {
      project: { id: "p1", project_no: "P-001", name: "Demo", track: "greenfield" },
      opportunity: { id: "o1", name: "Opportunity" },
      generated_at: "2026-12-17T00:00:00.000Z",
      gates: [
        {
          entity_type: "project",
          gate: "fs",
          decision: "go",
          decided_by: "u1",
          decided_at: "2026-12-17",
          rationale: "ok",
        },
      ],
      wacc: { value: 0.0786, source: "user", hurdle_value: 0.1086, confirmed: true, missing: [] },
      s5: {
        available: true,
        capex_total_krw_m: 250,
        labor_opex_total_krw_m: 5000,
        gov_rnd_total_krw_m: 0,
        staffing_total_krw_m: 3000,
      },
      params: {
        investment_basis: "s5_pnl",
        profit_tax_mode: 1,
        working_capital_outflow_krw_m: [100],
        ramp_up: [0.4, 0.7, 0.75, 0.8, 0.85],
      },
      pin: { state: "in_effect", stale: false, reasons: [] },
      scenarios: [
        {
          scenario: "base",
          deterministic_npv_krw_m: 100,
          irr: 0.5,
          payback_years: 3.1,
          persisted_p05_krw_m: -10,
          persisted_p50_krw_m: 90,
          persisted_p95_krw_m: 200,
        },
      ],
    };
    const md = renderExecutionBriefMarkdown(snapshot);
    expect(md).toContain("automation draft");
    expect(md).toContain("Gate decisions");
    expect(md).toContain("| base | 100.00 | 50.00% |");
    expect(md).toContain("Scenario adoption, WACC/hurdle confirmation and gate verdicts remain human decisions.");
  });

  test("gate precheck summary distinguishes blockers, acknowledgements and clean readiness", () => {
    const base: GatePrecheckSnapshotView = {
      gate: "fs",
      entity: { type: "project", id: "p1" },
      track: "greenfield",
      kill: { current_stage: "S8", triggered: [], unassessed: [], not_reached: [] },
      rag: { overall: "amber", dimensions: [] },
      validators: { declared: 0, applicable: 0, completed: 0, missing: [] },
      nonwaivable_open: [],
      wacc: { status: "sourced", confirmed: true, missing: [] },
      ladder: { blocker: null, prior_awaiting_countersign: false },
      required_acks: [],
      hard_blocks: [],
    };
    expect(summarizeGatePrecheck(base).status).toBe("no_precheck_blockers");
    const ack = summarizeGatePrecheck({ ...base, required_acks: [{ key: "rag_amber", kind: "rag_amber" }] });
    expect(ack.status).toBe("human_acknowledgements_required");
    const blocked = summarizeGatePrecheck({
      ...base,
      hard_blocks: [{ code: "kill_criteria", keys: ["k1"], enforced: true }],
    });
    expect(blocked.status).toBe("blocked_by_enforced_hard_block");
    expect(blocked.blockers[0].code).toBe("kill_criteria");
  });

  test("WACC and tax audit matches/mismatches components and statutory brackets", () => {
    const schedule = {
      id: "general-domestic",
      effective_from: "2026-01-01",
      brackets: [
        { lower_krw: 0, upper_krw: 200_000_000, national_rate_pct: 10, local_rate_pct: 1, combined_rate_pct: 11 },
        { lower_krw: 200_000_000, upper_krw: null, national_rate_pct: 20, local_rate_pct: 2, combined_rate_pct: 22 },
      ],
    };
    const baseInput = {
      confirmation: {
        confirmed: true,
        status: "confirmed",
        missing: [] as string[],
        subject: "promoter",
        wacc: "user",
        hurdle_irr: "user",
        wacc_value: 0.08,
        hurdle_value: 0.1,
        scope: { kind: "project", subject_company_id: null as string | null },
      },
      components: [{ key: "wacc.tax_rate", value: 0.22, kind: "user" }],
      derivationMissing: [] as string[],
      computedWacc: 0.08,
      businessCase: {
        profitTaxMode: 1 as const,
        customProfitTaxRates: null,
        workingCapitalOutflowKrwM: [] as number[],
      },
      modelTaxBands: [
        { threshold: 0, national: 0.1, local: 0.01 },
        { threshold: 200, national: 0.2, local: 0.02 },
      ],
      statutorySchedule: schedule,
      statutoryError: null as string | null,
    };
    const good = auditWaccTaxConsistency(baseInput);
    expect(good.ok).toBe(true);
    expect(good.summary.business_schedule_matches_statutory).toBe(true);
    expect(good.summary.wacc_tax_rate_matches_statutory).toBe(true);
    const mismatch = auditWaccTaxConsistency({
      ...baseInput,
      computedWacc: 0.09,
      modelTaxBands: [{ threshold: 0, national: 0.1, local: 0.01 }],
      components: [{ key: "wacc.tax_rate", value: 0.25, kind: "user" }],
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.findings.some((f) => f.code === "wacc_component_mismatch")).toBe(true);
    expect(mismatch.findings.some((f) => f.code === "business_tax_schedule_mismatch")).toBe(true);
    expect(mismatch.findings.some((f) => f.code === "wacc_tax_rate_not_in_statutory_schedule")).toBe(true);
  });

  test("staleness report counts stale items", () => {
    const report = buildStalenessReport(
      [
        { area: "s2_entry_market", status: "ok", detail: "ok" },
        { area: "s5_pin", status: "stale", detail: "stale", reasons: ["source_changed"] },
        { area: "s8_scenarios", status: "missing", detail: "missing" },
      ],
      "2026-12-17T00:00:00.000Z",
    );
    expect(report.ok).toBe(false);
    expect(report.stale_count).toBe(1);
    expect(report.items).toHaveLength(3);
  });

  test("new S8 automation locale keys are present and non-empty in ko and en", () => {
    const ko = JSON.parse(readFileSync("app/web-next/locales/ko.json", "utf-8"));
    const en = JSON.parse(readFileSync("app/web-next/locales/en.json", "utf-8"));
    const pick = (obj: Record<string, unknown>, path: string): unknown =>
      path
        .split(".")
        .reduce<unknown>(
          (cur, key) => (cur && typeof cur === "object" ? (cur as Record<string, unknown>)[key] : undefined),
          obj,
        );
    const keys = [
      "stages.s8.paramsPanel.profitTaxMode",
      "stages.s8.paramsPanel.profitTaxEnabled",
      "stages.s8.paramsPanel.profitTaxCustom",
      "stages.s8.paramsPanel.workingCapitalOutflow",
      "stages.s8.stage.deterministicNpv",
      "stages.s8.bepAnalysis.nationalProfitTax",
      "stages.s8.bepAnalysis.localProfitTax",
    ];
    for (const key of keys) {
      expect(typeof pick(ko, key)).toBe("string");
      expect(String(pick(ko, key)).length).toBeGreaterThan(0);
      expect(typeof pick(en, key)).toBe("string");
      expect(String(pick(en, key)).length).toBeGreaterThan(0);
    }
  });
});
