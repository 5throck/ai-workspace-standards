// @version 1.0.0
/**
 * Neutral overseas statement fact input + verified read seam (design §6.1, §7,
 * OV-F-07/08). Consumers read ONLY through `listEligibleStatementFacts` /
 * `vw_financial_statement_eligible` — never the table directly.
 *
 * The seam returns only active (is_active=1), grade-consistent A/B, verified,
 * dimensionless, consolidated facts. Grade is re-checked against md_source on
 * the joined row (derived grade must equal the fact's grade snapshot).
 */
import type { Database } from "bun:sqlite";
import type { AccountingStandard } from "./financial-xbrl-mapping.ts";
import type { FiscalPeriodCode, PeriodKind } from "./financial-statement-periods.ts";
import { isStaleFiling } from "./financial-source-reason-codes.ts";

// Literal unions mirror overseas-financial-extract.ts so this module stays
// importable from db/lib without importing app/web-next/lib (s10 MEDIUM-5).
type UnitKind = "monetary" | "shares" | "per_share" | "ratio";
type VerificationState = "verified" | "unverified" | "html_extracted" | "unparseable";
type FilingKind =
  | "10-K"
  | "10-K/A"
  | "10-Q"
  | "10-Q/A"
  | "20-F"
  | "20-F/A"
  | "40-F"
  | "40-F/A"
  | "6-K"
  | "annual_report"
  | "interim_report"
  | "other";

export interface StatementFactInput {
  factId: string;
  companyId: string;
  sourceCode: string;
  sourceDisplayName: string | null;
  sourceTier: "A" | "B" | "C" | null;
  sourceAttribution: string | null;
  filingId: string;
  filingKind: FilingKind | string;
  filingUrl: string;
  filingDate: string;
  acceptedAt: string | null;
  periodStart: string;
  periodEnd: string;
  periodKind: PeriodKind;
  fiscalYear: number;
  fiscalPeriod: FiscalPeriodCode | null;
  fiscalYearEnd: string | null;
  durationDays: number | null;
  /** md_account.ifrs_code — canonical account code (no Korean name assumption). */
  accountCode: string;
  conceptTag: string;
  dimensionsHash: string;
  dimensionScope: string;
  value: number;
  unitCode: string;
  unitScale: number;
  unitKind: UnitKind;
  currency: string;
  accountingStandard: AccountingStandard;
  factOrigin: "stated" | "derived";
  derivationJson: string | null;
  derivation: unknown | null;
  derivationNote: string | null;
  decimals: number | null;
  verificationState: VerificationState;
  reliabilityGrade: "A" | "B" | "C";
  isActive: boolean;
  isAmendment: boolean;
  supersededBy: string | null;
  stale: boolean;
}

export interface EligibleFactFilter {
  companyId: string;
  accountCode?: string;
  periodEnd?: string;
  currency?: string;
  includeDerived?: boolean;
  monetaryOnly?: boolean;
}

interface EligibleRow {
  id: string;
  company_id: string;
  period_start: string;
  period_end: string;
  period_kind: PeriodKind;
  fiscal_year: number;
  fiscal_period: FiscalPeriodCode | null;
  fiscal_year_end: string | null;
  duration_days: number | null;
  account_ifrs_code: string;
  concept_tag: string;
  dimensions_json: string;
  dimensions_hash: string;
  dimension_scope: string;
  is_consolidated: number;
  value: number;
  unit_code: string;
  unit_kind: UnitKind;
  currency: string;
  decimals: number | null;
  accounting_standard: AccountingStandard;
  fact_origin: "stated" | "derived";
  derivation_json: string | null;
  derivation_note: string | null;
  reliability_grade: "A" | "B" | "C";
  verification_state: VerificationState;
  filing_kind: FilingKind | string;
  filing_id: string;
  filing_url: string;
  filing_date: string;
  accepted_at: string | null;
  is_amendment: number;
  superseded_by: string | null;
  is_active: number;
  source_code: string;
  source_grade: "A" | "B" | "C";
  source_display_name: string | null;
  source_attribution: string | null;
  source_tier: "A" | "B" | "C" | null;
  unit_scale: number;
}

/** Pure eligibility predicate mirroring the view + seam checks. */
export function isStatementFactEligible(row: {
  sourceGrade: string;
  factGrade: string;
  verificationState: string;
  isActive: boolean | number;
  dimensionsJson: string;
  isConsolidated: boolean | number;
}): boolean {
  return (
    (row.sourceGrade === "A" || row.sourceGrade === "B") &&
    row.factGrade === row.sourceGrade &&
    row.verificationState === "verified" &&
    Boolean(row.isActive) &&
    row.dimensionsJson === "[]" &&
    Boolean(row.isConsolidated)
  );
}

export function listEligibleStatementFacts(db: Database, filter: EligibleFactFilter): StatementFactInput[] {
  const where: string[] = ["ffs.company_id = ?"];
  const params: Array<string | number> = [filter.companyId];
  if (filter.accountCode) {
    where.push("ma.ifrs_code = ?");
    params.push(filter.accountCode);
  }
  if (filter.periodEnd) {
    where.push("ffs.period_end = ?");
    params.push(filter.periodEnd);
  }
  if (filter.currency) {
    where.push("ffs.currency = ?");
    params.push(filter.currency);
  }
  if (filter.includeDerived === false) where.push("ffs.fact_origin = 'stated'");
  if (filter.monetaryOnly) where.push("ffs.unit_kind = 'monetary'");

  const sql = `
    SELECT ffs.*,
           ma.ifrs_code AS account_ifrs_code,
           s.code AS source_code,
           s.reliability_grade AS source_grade,
           sr.display_name AS source_display_name,
           sr.attribution_text AS source_attribution,
           sr.tier AS source_tier,
           mu.scale AS unit_scale
      FROM vw_financial_statement_eligible ffs
      JOIN md_source s ON s.id = ffs.source_id
      JOIN md_account ma ON ma.id = ffs.account_id
      JOIN md_unit mu ON mu.code = ffs.unit_code
      LEFT JOIN md_source_registry sr ON sr.source_id = ffs.source_id
     WHERE ${where.join(" AND ")}
     ORDER BY ffs.period_end DESC, ma.ifrs_code ASC, ffs.concept_tag ASC, ffs.fact_origin ASC`;
  const rows = db.query(sql).all(...params) as EligibleRow[];
  return rows
    .filter((r) =>
      isStatementFactEligible({
        sourceGrade: r.source_grade,
        factGrade: r.reliability_grade,
        verificationState: r.verification_state,
        isActive: r.is_active,
        dimensionsJson: r.dimensions_json,
        isConsolidated: r.is_consolidated,
      }),
    )
    .map((r) => {
      let derivation: unknown | null = null;
      if (r.derivation_json) {
        try {
          derivation = JSON.parse(r.derivation_json);
        } catch {
          derivation = null;
        }
      }
      return {
        factId: r.id,
        companyId: r.company_id,
        sourceCode: r.source_code,
        sourceDisplayName: r.source_display_name,
        sourceTier: r.source_tier,
        sourceAttribution: r.source_attribution,
        filingId: r.filing_id,
        filingKind: r.filing_kind,
        filingUrl: r.filing_url,
        filingDate: r.filing_date,
        acceptedAt: r.accepted_at,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        periodKind: r.period_kind,
        fiscalYear: r.fiscal_year,
        fiscalPeriod: r.fiscal_period,
        fiscalYearEnd: r.fiscal_year_end,
        durationDays: r.duration_days,
        accountCode: r.account_ifrs_code,
        conceptTag: r.concept_tag,
        dimensionsHash: r.dimensions_hash,
        dimensionScope: r.dimension_scope,
        value: r.value,
        unitCode: r.unit_code,
        unitScale: Number(r.unit_scale),
        unitKind: r.unit_kind,
        currency: r.currency,
        accountingStandard: r.accounting_standard,
        factOrigin: r.fact_origin,
        derivationJson: r.derivation_json,
        derivation,
        derivationNote: r.derivation_note,
        decimals: r.decimals,
        verificationState: r.verification_state,
        reliabilityGrade: r.source_grade,
        isActive: Boolean(r.is_active),
        isAmendment: Boolean(r.is_amendment),
        supersededBy: r.superseded_by,
        stale: isStaleFiling({ latestFilingDate: r.filing_date, latestPeriodEnd: r.period_end }),
      } satisfies StatementFactInput;
    });
}

/** Ratio/valuation eligibility guard for a single neutral input (§6.1, §7). */
export function isRatioEligible(input: StatementFactInput): boolean {
  return (
    (input.reliabilityGrade === "A" || input.reliabilityGrade === "B") &&
    input.verificationState === "verified" &&
    input.isActive &&
    input.dimensionScope === "consolidated" &&
    input.dimensionsHash === "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945" && // sha256("[]")
    input.unitKind === "monetary"
  );
}
