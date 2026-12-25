// @version 1.0.0
/**
 * Growth-assumption base-rate warning (ADR-0018, base rates per ADR-0187 D2).
 *
 * ADR-0018: "A forecast landing outside the top 10% of the historical/peer
 * distribution triggers an automatic base-rate warning rather than passing
 * silently." The machine-checkable half is this module: at assumption write,
 * a growth assumption compared against the sourced p90 for its reference
 * class yields an advisory `base_rate_warning`.
 *
 * Honesty rules that shaped the shape of this module:
 *   - The reference class is NEVER invented. There is no project -> reference-
 *     class binding in the schema, so the caller supplies the class (the same
 *     explicit key GET /api/base-rates takes); no class means no comparison,
 *     and the caller can tell that apart from "compared and inside the band".
 *   - A class with no sourced row is `not_available`, never a defaulted p50
 *     (ADR-0187 D2 / design principle 2).
 *   - The warning is ADVISORY. It does not block the write and it does not
 *     trigger the kill criterion: the greenfield-fs kill entry still needs the
 *     risk-officer sign-off half (ADR-0060), and ADR-0060 classes that rule as
 *     inert until the sign-off variable exists.
 *   - Units are the caller's responsibility: the base_rate row's `unit` must be
 *     the same unit as the assumption value (e.g. both a ratio).
 */
import type { Database } from "bun:sqlite";
import { lookupBaseRates } from "./base-rate.ts";

export const BASE_RATE_WARNING_CODE = "base_rate_warning";
/** Default metric name for a growth base-rate row. */
export const GROWTH_METRIC_DEFAULT = "growth";

export interface BaseRateWarning {
  code: typeof BASE_RATE_WARNING_CODE;
  severity: "advisory";
  assumption_key: string;
  reference_class_key: string;
  metric: string;
  value: number;
  p50: number;
  p90: number;
  source: string;
  verified_on: string;
  message: string;
}

export interface GrowthBaseRateAssessment {
  /** 'compared' = a sourced p90 existed; 'not_available' = no row / no p90. */
  status: "compared" | "not_available";
  reference_class_key: string;
  metric: string;
  p50: number | null;
  p90: number | null;
  warn: boolean;
  warning: BaseRateWarning | null;
}

/** True for the growth assumption keys this check applies to (e.g. bc.growth_override, growth_projection). */
export function isGrowthAssumptionKey(key: string): boolean {
  return /growth/i.test(key);
}

/**
 * Compare one growth value to the reference class's sourced p90. Rows are
 * ordered newest-verified-first by lookupBaseRates; the first row that carries
 * a p90 is the comparison basis (a row with p90 NULL carries no band and is
 * skipped, never treated as "inside").
 */
export function assessGrowthAgainstBaseRates(
  db: Database,
  input: { referenceClassKey: string; value: number; metric?: string | null; assumptionKey?: string },
): GrowthBaseRateAssessment {
  const metric = input.metric?.trim() || GROWTH_METRIC_DEFAULT;
  const referenceClassKey = input.referenceClassKey.trim();
  const found = lookupBaseRates(db, referenceClassKey, metric);
  if (found.status === "not_available") {
    return {
      status: "not_available",
      reference_class_key: referenceClassKey,
      metric,
      p50: null,
      p90: null,
      warn: false,
      warning: null,
    };
  }
  const row = found.rows.find((r) => typeof r.p90 === "number" && Number.isFinite(r.p90));
  if (!row || typeof row.p90 !== "number") {
    return {
      status: "not_available",
      reference_class_key: referenceClassKey,
      metric,
      p50: null,
      p90: null,
      warn: false,
      warning: null,
    };
  }
  if (!(input.value > row.p90)) {
    return {
      status: "compared",
      reference_class_key: referenceClassKey,
      metric,
      p50: row.p50,
      p90: row.p90,
      warn: false,
      warning: null,
    };
  }
  const warning: BaseRateWarning = {
    code: BASE_RATE_WARNING_CODE,
    severity: "advisory",
    assumption_key: input.assumptionKey ?? "",
    reference_class_key: referenceClassKey,
    metric,
    value: input.value,
    p50: row.p50,
    p90: row.p90,
    source: row.source,
    verified_on: row.verified_on,
    message:
      `Growth assumption ${input.value} is above the sourced p90 ${row.p90} for reference class ` +
      `'${referenceClassKey}' (${metric}; p50 ${row.p50}; source ${row.source}, verified ${row.verified_on}). ` +
      `Advisory warning only - the risk-officer sign-off gate still applies (ADR-0018).`,
  };
  return {
    status: "compared",
    reference_class_key: referenceClassKey,
    metric,
    p50: row.p50,
    p90: row.p90,
    warn: true,
    warning,
  };
}
