// @version 1.0.1
/** Pure execution-brief markdown composer. Inputs come from a read-only DB snapshot; no writes. */

export interface ExecutionBriefGate {
  entity_type: string;
  gate: string;
  decision: string;
  decided_by: string;
  decided_at: string;
  rationale: string;
}

export interface ExecutionBriefScenario {
  scenario: string;
  deterministic_npv_krw_m: number;
  irr: number | null;
  payback_years: number | null;
  persisted_p05_krw_m: number | null;
  persisted_p50_krw_m: number | null;
  persisted_p95_krw_m: number | null;
}

export interface ExecutionBriefSnapshot {
  project: { id: string; project_no: string | null; name: string | null; track: string | null };
  opportunity: { id: string; name: string } | null;
  generated_at: string;
  gates: ExecutionBriefGate[];
  wacc: {
    value: number;
    source: string;
    hurdle_value: number | null;
    confirmed: boolean;
    missing: string[];
  };
  s5: {
    available: boolean;
    capex_total_krw_m: number | null;
    labor_opex_total_krw_m: number | null;
    gov_rnd_total_krw_m: number | null;
    staffing_total_krw_m: number | null;
  } | null;
  params: {
    investment_basis: string;
    profit_tax_mode: number;
    working_capital_outflow_krw_m: number[];
    ramp_up: number[];
  };
  pin: { state: string; stale: boolean; reasons: string[] } | null;
  scenarios: ExecutionBriefScenario[];
}

const n = (v: number | null | undefined): string => (v == null ? "—" : v.toFixed(2));

/** One markdown table cell: escape backslash and pipe, keep the row on one line. */
function tableCell(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n|\r/g, " ");
}

export function renderExecutionBriefMarkdown(s: ExecutionBriefSnapshot): string {
  const lines: string[] = [];
  lines.push("<!-- automation draft: human review required; this output records no decision -->");
  lines.push("# S8 execution brief draft");
  lines.push("");
  lines.push("| Field | Value |");
  lines.push("|---|---|");
  lines.push(`| Project | ${s.project.name ?? s.project.id} (\`${s.project.id}\`) |`);
  lines.push(`| Project no. | ${s.project.project_no ?? "—"} |`);
  lines.push(`| Track | ${s.project.track ?? "—"} |`);
  if (s.opportunity) lines.push(`| Opportunity | ${s.opportunity.name} (\`${s.opportunity.id}\`) |`);
  lines.push(`| Generated at | ${s.generated_at} |`);
  lines.push("");
  lines.push("## Gate decisions (recorded by humans)");
  lines.push("");
  if (s.gates.length === 0) {
    lines.push("- None recorded.");
  } else {
    lines.push("| Entity | Gate | Decision | Decided by | Decided at | Rationale |");
    lines.push("|---|---|---|---|---|---|");
    for (const g of s.gates) {
      lines.push(
        `| ${g.entity_type} | ${g.gate} | ${g.decision} | ${g.decided_by} | ${g.decided_at} | ${tableCell(g.rationale.slice(0, 240))} |`,
      );
    }
  }
  lines.push("");
  lines.push("## Discount rate and confirmation");
  lines.push(`- WACC: ${(s.wacc.value * 100).toFixed(2)}% (${s.wacc.source})`);
  lines.push(`- Hurdle IRR: ${s.wacc.hurdle_value == null ? "—" : `${(s.wacc.hurdle_value * 100).toFixed(2)}%`}`);
  lines.push(
    `- Confirmation: ${s.wacc.confirmed ? "confirmed (kind=user)" : `provisional — missing: ${s.wacc.missing.join(", ") || "—"}`}`,
  );
  lines.push("");
  lines.push("## S5 plan and S8 parameters");
  if (s.s5?.available) {
    lines.push(
      `- S5 plan totals (KRW M): capex ${n(s.s5.capex_total_krw_m)}, labor+opex ${n(s.s5.labor_opex_total_krw_m)}, gov R&D ${n(s.s5.gov_rnd_total_krw_m)}, staffing ${n(s.s5.staffing_total_krw_m)}`,
    );
  } else {
    lines.push("- S5 plan: not linked");
  }
  lines.push(
    `- Investment basis: ${s.params.investment_basis}; tax mode: ${s.params.profit_tax_mode}; utilization: ${s.params.ramp_up.map((v) => `${(v * 100).toFixed(0)}%`).join(" / ")}`,
  );
  lines.push(`- Working-capital outflow schedule (KRW M): ${s.params.working_capital_outflow_krw_m.join(", ") || "—"}`);
  lines.push(
    `- S5 pin: ${s.pin ? `${s.pin.state}${s.pin.stale ? ` (${s.pin.reasons.join(", ")})` : ""}` : "not applicable"}`,
  );
  lines.push("");
  lines.push("## S8 scenarios");
  lines.push("| Scenario | Deterministic NPV (KRW M) | IRR | Payback (yr) | Persisted p05 / p50 / p95 |");
  lines.push("|---|---:|---:|---:|---|");
  for (const row of s.scenarios) {
    lines.push(
      `| ${row.scenario} | ${n(row.deterministic_npv_krw_m)} | ${row.irr == null ? "—" : `${(row.irr * 100).toFixed(2)}%`} | ${n(row.payback_years)} | ${n(row.persisted_p05_krw_m)} / ${n(row.persisted_p50_krw_m)} / ${n(row.persisted_p95_krw_m)} |`,
    );
  }
  lines.push("");
  lines.push("> Draft only. Scenario adoption, WACC/hurdle confirmation and gate verdicts remain human decisions.");
  lines.push("");
  return lines.join("\n");
}
