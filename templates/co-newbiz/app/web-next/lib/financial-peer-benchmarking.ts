// @version 1.0.0
/**
 * Peer benchmarking over the verified overseas statement seam (design
 * 2026-12-15-overseas-financial-sourcing §6.1, OV-F-07).
 *
 * Only verified A/B dimensionless consolidated monetary facts are read. Peer
 * comparison requires the same account definition (canonical accountCode) and
 * one currency; cross-currency comparison converts ONLY via the recorded-rate
 * FX helper and surfaces the rate + rate date. Missing rates refuse with
 * FX_RATE_MISSING (not comparable) — no number is fabricated.
 */
import type { Database } from "bun:sqlite";
import { isRatioEligible, listEligibleStatementFacts, type StatementFactInput } from "./financial-statement-facts.ts";
import { convertStatementAmount } from "./financial-fx.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";

export interface PeerMetricRow {
  companyId: string;
  fiscalYear: number;
  periodStart: string;
  periodEnd: string;
  accountCode: string;
  rawValue: number;
  currency: string;
  targetCurrency: string;
  convertedValue: number | null;
  sourceCode: string;
  filingId: string;
  filingDate: string;
  filingUrl: string;
  accountingStandard: string;
  factOrigin: "stated" | "derived";
  fx: { rate: number; rateDate: string; sourceSeriesId: string } | null;
}

export interface PeerMetricExclusion {
  companyId: string;
  reasonCode: FinancialSourceReasonCode | null;
  reason: string;
}

export interface PeerBenchmarkComparison {
  comparable: boolean;
  reasonCode: FinancialSourceReasonCode | "ACCOUNTING_STANDARD_MISMATCH" | null;
  reason: string | null;
  accountCode: string;
  targetCurrency: string;
  rows: PeerMetricRow[];
  exclusions: PeerMetricExclusion[];
}

export interface PeerBenchmarkOptions {
  companyIds: string[];
  accountCode: string;
  targetCurrency?: string;
  fiscalYear?: number | null;
  asOfDate?: string | null;
  opportunityId?: string;
  runId?: string;
}

function isAnnual(f: StatementFactInput): boolean {
  if (f.periodKind === "instant") {
    return f.fiscalPeriod === null || f.fiscalPeriod === "FY" || f.fiscalPeriod === "Q4";
  }
  if (f.fiscalPeriod === "FY") return true;
  return f.durationDays !== null && f.durationDays >= 350 && f.durationDays <= 380;
}

export function comparePeerStatementMetric(db: Database, opts: PeerBenchmarkOptions): PeerBenchmarkComparison {
  const targetCurrency = (opts.targetCurrency ?? "KRW").trim().toUpperCase();
  const rows: PeerMetricRow[] = [];
  const exclusions: PeerMetricExclusion[] = [];
  for (const companyId of opts.companyIds) {
    const facts = listEligibleStatementFacts(db, {
      companyId,
      accountCode: opts.accountCode,
      monetaryOnly: true,
    }).filter(isRatioEligible);
    if (facts.length === 0) {
      exclusions.push({ companyId, reasonCode: null, reason: "no verified statement facts for account" });
      continue;
    }
    const currencies = [...new Set(facts.map((f) => f.currency))];
    if (currencies.length > 1) {
      exclusions.push({
        companyId,
        reasonCode: "CURRENCY_MISMATCH",
        reason: `facts span multiple currencies (${currencies.join(", ")})`,
      });
      continue;
    }
    const annual = facts.filter(isAnnual);
    const pool = annual.length > 0 ? annual : facts;
    const scoped = opts.fiscalYear != null ? pool.filter((f) => f.fiscalYear === opts.fiscalYear) : pool;
    if (scoped.length === 0) {
      exclusions.push({
        companyId,
        reasonCode: "PARTIAL_COVERAGE",
        reason: `no statement fact for fiscal year ${opts.fiscalYear}`,
      });
      continue;
    }
    const latest = scoped.reduce((a, b) => (a.periodEnd >= b.periodEnd ? a : b));
    const rawValue = latest.value * (latest.unitScale || 1);
    const currency = latest.currency;
    let convertedValue: number | null = rawValue;
    let fx: PeerMetricRow["fx"] = null;
    if (currency !== targetCurrency) {
      const asOf = opts.asOfDate ?? new Date().toISOString().slice(0, 10);
      const conv = convertStatementAmount({
        amount: rawValue,
        fromCurrency: currency,
        toCurrency: targetCurrency,
        asOfDate: asOf,
        db,
        opportunityId: opts.opportunityId,
        runId: opts.runId,
      });
      if (!conv.ok) {
        rows.push({
          companyId,
          fiscalYear: latest.fiscalYear,
          periodStart: latest.periodStart,
          periodEnd: latest.periodEnd,
          accountCode: latest.accountCode,
          rawValue,
          currency,
          targetCurrency,
          convertedValue: null,
          sourceCode: latest.sourceCode,
          filingId: latest.filingId,
          filingDate: latest.filingDate,
          filingUrl: latest.filingUrl,
          accountingStandard: latest.accountingStandard,
          factOrigin: latest.factOrigin,
          fx: null,
        });
        exclusions.push({ companyId, reasonCode: "FX_RATE_MISSING", reason: conv.detail });
        continue;
      }
      convertedValue = conv.amount;
      fx = { rate: conv.rate, rateDate: conv.rateDate, sourceSeriesId: conv.sourceSeriesId };
    }
    rows.push({
      companyId,
      fiscalYear: latest.fiscalYear,
      periodStart: latest.periodStart,
      periodEnd: latest.periodEnd,
      accountCode: latest.accountCode,
      rawValue,
      currency,
      targetCurrency,
      convertedValue,
      sourceCode: latest.sourceCode,
      filingId: latest.filingId,
      filingDate: latest.filingDate,
      filingUrl: latest.filingUrl,
      accountingStandard: latest.accountingStandard,
      factOrigin: latest.factOrigin,
      fx,
    });
  }

  const standards = [...new Set(rows.map((r) => r.accountingStandard))];
  if (standards.length > 1) {
    return {
      comparable: false,
      reasonCode: "ACCOUNTING_STANDARD_MISMATCH",
      reason: `peers use different accounting standards (${standards.join(", ")})`,
      accountCode: opts.accountCode,
      targetCurrency,
      rows,
      exclusions,
    };
  }
  const currencyExclusions = exclusions.filter((e) => e.reasonCode === "FX_RATE_MISSING");
  if (currencyExclusions.length > 0) {
    return {
      comparable: false,
      reasonCode: "FX_RATE_MISSING",
      reason: "a recorded FX rate and as-of date are required for currency conversion",
      accountCode: opts.accountCode,
      targetCurrency,
      rows,
      exclusions,
    };
  }
  const validRows = rows.filter((r) => r.convertedValue !== null);
  if (validRows.length < 2) {
    return {
      comparable: false,
      reasonCode: "PARTIAL_COVERAGE",
      reason: "fewer than two comparable peer facts",
      accountCode: opts.accountCode,
      targetCurrency,
      rows,
      exclusions,
    };
  }
  return {
    comparable: true,
    reasonCode: null,
    reason: null,
    accountCode: opts.accountCode,
    targetCurrency,
    rows,
    exclusions,
  };
}
