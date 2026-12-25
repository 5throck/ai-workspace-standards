// @version 1.0.0
import { parseArgs } from "node:util";
import { openReadOnlyDb, resetDb } from "../../db/client.ts";
import { resolveWaccConfirmation } from "../../db/lib/wacc-confirmation.ts";
import { loadProjectComponents } from "../../db/lib/wacc.ts";
import { assembleDerivation } from "../../db/lib/wacc-components.ts";
import { loadKrTaxRegistry } from "../../db/lib/tax-rate-reference.ts";
import {
  KR_PROFIT_TAX_2026,
  resolveBusinessCaseParams,
  resolveBusinessCaseParamsDefaults,
} from "../../app/web-next/lib/business-case-generator.ts";
import { auditWaccTaxConsistency } from "../../app/web-next/lib/wacc-tax-check.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    "db-path": { type: "string" },
  },
});
if (!values.project) {
  throw new Error("Usage: bun scripts/co-newbiz/wacc-tax-check.ts --project ID [--db-path PATH]");
}
const db = openReadOnlyDb(values["db-path"]);
try {
  const projectId = values.project;
  const confirmation = resolveWaccConfirmation(db, projectId);
  const { components } = loadProjectComponents(db, projectId);
  const derivation = assembleDerivation(components);
  const params = resolveBusinessCaseParams(db, projectId) ?? resolveBusinessCaseParamsDefaults();
  const registry = loadKrTaxRegistry();
  let statutorySchedule: {
    id: string;
    effective_from: string;
    brackets: Array<{
      lower_krw: number;
      upper_krw: number | null;
      national_rate_pct: number;
      local_rate_pct: number;
      combined_rate_pct: number;
    }>;
  } | null = null;
  let statutoryError: string | null = null;
  if (registry.ok) {
    const schedule =
      registry.registry.schedules.find((s) => s.id === registry.registry.default_schedule_id) ??
      registry.registry.schedules[0];
    if (schedule) {
      statutorySchedule = {
        id: schedule.id,
        effective_from: registry.registry.effective_from,
        brackets: schedule.brackets,
      };
    } else {
      statutoryError = "KR tax registry has no schedule.";
    }
  } else {
    statutoryError = `${registry.reason_code}: ${registry.reason}`;
  }
  const report = auditWaccTaxConsistency({
    confirmation: {
      confirmed: confirmation.confirmed,
      status: confirmation.status,
      missing: confirmation.missing,
      subject: confirmation.subject,
      wacc: confirmation.wacc,
      hurdle_irr: confirmation.hurdle_irr,
      wacc_value: confirmation.wacc_value,
      hurdle_value: confirmation.hurdle_value,
      scope: confirmation.scope,
    },
    components: components.map((c) => ({ key: c.key, value: c.value, kind: c.kind })),
    derivationMissing: derivation.missing,
    computedWacc: derivation.computed.wacc,
    businessCase: {
      profitTaxMode: params.profitTaxMode ?? 0,
      customProfitTaxRates: params.customProfitTaxRates
        ? { nationalPct: params.customProfitTaxRates.nationalPct, localPct: params.customProfitTaxRates.localPct }
        : null,
      workingCapitalOutflowKrwM: params.workingCapitalOutflowKrwM ?? [],
    },
    modelTaxBands: KR_PROFIT_TAX_2026.bands,
    statutorySchedule,
    statutoryError,
  });
  console.log(JSON.stringify({ project_id: projectId, ...report }, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  resetDb();
}
