// @version 1.0.0
/**
 * Single source of the 16 financial-source reason codes (design
 * 2026-12-15-overseas-financial-sourcing §10.1, OV-F-13). DB columns
 * (`last_failure_code`, `outcome_code`), API error details, UI copy and tests
 * all use these strings; never invent a parallel code elsewhere.
 */
export const FINANCIAL_SOURCE_REASON_CODES = [
  "JURISDICTION_MISSING",
  "NO_OFFICIAL_SOURCE",
  "IDENTIFIER_NOT_FOUND",
  "IDENTIFIER_AMBIGUOUS",
  "SOURCE_DISABLED",
  "HTML_ONLY_NO_XBRL",
  "UNSUPPORTED_TAXONOMY",
  "UNPARSEABLE_FILING",
  "PARTIAL_COVERAGE",
  "AMENDMENT_SUPERSEDED",
  "STALE_FILING",
  "CURRENCY_MISMATCH",
  "FETCH_RATE_LIMITED",
  "FETCH_FAILED",
  "REQUEST_BUDGET_EXHAUSTED",
  "FX_RATE_MISSING",
] as const;

export type FinancialSourceReasonCode = (typeof FINANCIAL_SOURCE_REASON_CODES)[number];

export const FINANCIAL_SOURCE_REASON_CODE_COUNT = FINANCIAL_SOURCE_REASON_CODES.length;

/** Human-readable (Korean) copy per code — UI and API `details.reason_code` label. */
import reasonMessages from "./financial-source-reason-codes.data.json";

export const FINANCIAL_SOURCE_REASON_MESSAGES = reasonMessages as Readonly<Record<FinancialSourceReasonCode, string>>;

export function isFinancialSourceReasonCode(value: unknown): value is FinancialSourceReasonCode {
  return typeof value === "string" && (FINANCIAL_SOURCE_REASON_CODES as readonly string[]).includes(value);
}

/** STALE_FILING thresholds (design §10.3): filing age > 450 days OR latest period_end older than 2 fiscal years. */
export const STALE_FILING_MAX_AGE_DAYS = 450;
export const STALE_FILING_MAX_FISCAL_YEARS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface StaleFilingInput {
  /** Latest active filing date (ISO date or datetime), null if none. */
  latestFilingDate: string | null;
  /** Latest active period_end (ISO date), null if none. */
  latestPeriodEnd: string | null;
  /** Evaluation date/time (defaults to now). */
  asOf?: Date;
}

export function isStaleFiling(input: StaleFilingInput): boolean {
  const asOf = input.asOf ?? new Date();
  if (input.latestFilingDate) {
    const filed = Date.parse(input.latestFilingDate);
    if (!Number.isNaN(filed)) {
      const ageDays = (asOf.getTime() - filed) / DAY_MS;
      if (ageDays > STALE_FILING_MAX_AGE_DAYS) return true;
    }
  }
  if (input.latestPeriodEnd) {
    const periodEnd = Date.parse(input.latestPeriodEnd);
    if (!Number.isNaN(periodEnd)) {
      // Two fiscal years before asOf (calendar approximation per design §10.3).
      const cutoff = new Date(asOf.getTime());
      cutoff.setUTCFullYear(cutoff.getUTCFullYear() - STALE_FILING_MAX_FISCAL_YEARS);
      if (periodEnd < cutoff.getTime()) return true;
    }
  }
  return false;
}
