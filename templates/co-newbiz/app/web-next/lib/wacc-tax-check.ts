// @version 1.0.0
/** Pure WACC derivation and business-case tax consistency audit (read-only). */

export interface WaccTaxFinding {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface WaccTaxAuditInput {
  confirmation: {
    confirmed: boolean;
    status: string;
    missing: string[];
    subject: string | null;
    wacc: string;
    hurdle_irr: string;
    wacc_value: number | null;
    hurdle_value: number | null;
    scope: { kind: string; subject_company_id: string | null };
  };
  components: Array<{ key: string; value: number; kind: string }>;
  derivationMissing: string[];
  computedWacc: number | null;
  businessCase: {
    profitTaxMode: 0 | 1 | 2;
    customProfitTaxRates: { nationalPct: number; localPct: number } | null;
    workingCapitalOutflowKrwM: number[];
  };
  modelTaxBands: ReadonlyArray<{ threshold: number; national: number; local: number }> | null;
  statutorySchedule: {
    id: string;
    effective_from: string;
    brackets: Array<{
      lower_krw: number;
      upper_krw: number | null;
      national_rate_pct: number;
      local_rate_pct: number;
      combined_rate_pct: number;
    }>;
  } | null;
  statutoryError: string | null;
}

export interface WaccTaxAuditReport {
  ok: boolean;
  findings: WaccTaxFinding[];
  summary: {
    wacc_confirmed: boolean;
    wacc_value: number | null;
    hurdle_value: number | null;
    computed_wacc: number | null;
    wacc_diff: number | null;
    component_count: number;
    tax_mode: number;
    statutory_schedule_id: string | null;
    statutory_effective_from: string | null;
    business_schedule_matches_statutory: boolean | null;
    wacc_tax_rate_matches_statutory: boolean | null;
  };
}

const near = (a: number, b: number, tol = 1e-4): boolean => Math.abs(a - b) <= tol;

export function auditWaccTaxConsistency(input: WaccTaxAuditInput): WaccTaxAuditReport {
  const findings: WaccTaxFinding[] = [];
  const add = (code: string, severity: WaccTaxFinding["severity"], message: string) =>
    findings.push({ code, severity, message });
  const c = input.confirmation;
  if (!c.confirmed) {
    add(
      "wacc_unconfirmed",
      "warning",
      `WACC/hurdle confirmation is provisional; missing: ${c.missing.join(", ") || "—"}.`,
    );
  }
  if (c.wacc_value != null && c.hurdle_value != null && c.wacc_value >= c.hurdle_value) {
    add("wacc_not_below_hurdle", "warning", "Confirmed WACC is at or above the hurdle IRR.");
  }
  const computed = input.computedWacc;
  const diff = computed != null && c.wacc_value != null ? c.wacc_value - computed : null;
  if (input.components.length === 0) {
    add(
      "components_missing",
      "info",
      "No CAPM wacc.* component rows recorded (direct-entry mode or derivation absent).",
    );
  } else if (diff != null && computed != null && c.wacc_value != null && Math.abs(diff) > 5e-4) {
    add(
      "wacc_component_mismatch",
      "error",
      `Confirmed WACC ${(c.wacc_value * 100).toFixed(2)}% differs from re-derived components ${(computed * 100).toFixed(2)}% by ${(diff * 100).toFixed(2)}pp.`,
    );
  }
  if (input.derivationMissing.length > 0) {
    add(
      "derivation_components_missing",
      "warning",
      `Derivation components missing: ${input.derivationMissing.join(", ")}.`,
    );
  }

  const schedule = input.statutorySchedule;
  const taxRateComponent = input.components.find((x) => x.key === "wacc.tax_rate");
  let waccTaxMatches: boolean | null = null;
  if (taxRateComponent) {
    if (!schedule) {
      add("tax_registry_unavailable", "warning", input.statutoryError ?? "Statutory tax schedule is unavailable.");
    } else {
      const combined = schedule.brackets.map((b) => b.combined_rate_pct / 100);
      waccTaxMatches = combined.some((rate) => near(rate, taxRateComponent.value));
      if (!waccTaxMatches) {
        add(
          "wacc_tax_rate_not_in_statutory_schedule",
          "warning",
          `wacc.tax_rate ${(taxRateComponent.value * 100).toFixed(2)}% does not match any statutory combined bracket (${schedule.brackets.map((b) => `${b.combined_rate_pct}%`).join(", ")}).`,
        );
      }
    }
  }

  let businessMatches: boolean | null = null;
  if (input.businessCase.profitTaxMode === 1) {
    if (!schedule || !input.modelTaxBands) {
      add(
        "business_tax_schedule_unverifiable",
        "warning",
        "Business-case Korean tax schedule cannot be compared with the statutory registry.",
      );
    } else {
      const model = input.modelTaxBands;
      const brackets = schedule.brackets;
      businessMatches =
        model.length === brackets.length &&
        model.every((band, i) => {
          const b = brackets[i];
          return (
            Math.round(band.threshold * 1_000_000) === b.lower_krw &&
            near(band.national * 100, b.national_rate_pct, 0.01) &&
            near(band.local * 100, b.local_rate_pct, 0.01)
          );
        });
      if (!businessMatches) {
        add(
          "business_tax_schedule_mismatch",
          "error",
          `S8 Korean tax bands differ from statutory schedule ${schedule.id} (effective ${schedule.effective_from}).`,
        );
      }
    }
  } else if (input.businessCase.profitTaxMode === 2) {
    const rates = input.businessCase.customProfitTaxRates;
    if (!rates || rates.nationalPct < 0 || rates.nationalPct > 100 || rates.localPct < 0 || rates.localPct > 100) {
      add("custom_tax_rates_invalid", "error", "Custom profit-tax rates must both be between 0 and 100 percent.");
    }
  } else {
    add("business_tax_disabled", "info", "S8 profit tax is off (pre-tax modeling).");
  }
  if (input.businessCase.workingCapitalOutflowKrwM.some((v) => v !== 0)) {
    add(
      "working_capital_present",
      "info",
      `Working-capital outflow schedule has ${input.businessCase.workingCapitalOutflowKrwM.length} entries.`,
    );
  }

  const errors = findings.filter((f) => f.severity === "error");
  return {
    ok: errors.length === 0,
    findings,
    summary: {
      wacc_confirmed: c.confirmed,
      wacc_value: c.wacc_value,
      hurdle_value: c.hurdle_value,
      computed_wacc: computed,
      wacc_diff: diff,
      component_count: input.components.length,
      tax_mode: input.businessCase.profitTaxMode,
      statutory_schedule_id: schedule?.id ?? null,
      statutory_effective_from: schedule?.effective_from ?? null,
      business_schedule_matches_statutory: businessMatches,
      wacc_tax_rate_matches_statutory: waccTaxMatches,
    },
  };
}
