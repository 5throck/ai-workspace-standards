// @version 1.0.0
/**
 * Overseas financial-sourcing consumers (design §6.1, §7, §11):
 * FX helper refusal/recorded rates, neutral StatementFactInput matching
 * (USD/EUR/KRW, accountCode only), C/unverified exclusion, each consumer's
 * compute-vs-not-available behavior, DART regression unchanged, direct-table
 * guard.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  deriveFinancialAnalysis,
  deriveOverseasFinancialAnalysis,
  deriveStatementFinancialAnalysis,
} from "../../app/web-next/lib/company-financials.ts";
import { convertStatementAmount } from "../../app/web-next/lib/financial-fx.ts";
import type { StatementFactInput } from "../../app/web-next/lib/financial-statement-facts.ts";
import { EMPTY_DIMENSIONS_HASH, sha256Hex } from "../../app/web-next/lib/overseas-financial-extract.ts";
import { readOverseasCreditInterestFacts } from "../../db/lib/credit-interest-facts.ts";
import { computeWaccReference, readOverseasWaccReference } from "../../db/lib/wacc-reference.ts";
import { lookupOverseasTaxableIncome } from "../../db/lib/tax-rate-reference.ts";
import { resolveOverseasCompanyRevenue } from "../../app/web-next/lib/business-case-generator.ts";
import { readOverseasBrownfieldFinancialInput } from "../../app/web-next/lib/brownfield-eval-bulk.ts";
import {
  buildOverseasFinancialPromptBlock,
  validateNarrativeNumbers,
} from "../../app/web-next/lib/company-profile-pipeline.ts";
import { comparePeerStatementMetric } from "../../app/web-next/lib/financial-peer-benchmarking.ts";
import { buildProvenanceRows } from "../../app/web-next/lib/statement-provenance-view.ts";
import { toProvenanceFact } from "../../app/web-next/lib/overseas-financial-api.ts";
import {
  ensureMdPeriod,
  lookupAccountIdByIfrsCode,
  lookupSourceByCode,
} from "../../db/repositories/overseas-financial.repository.ts";
import { createOverseasTestDb, seedCompany } from "./helpers/overseas-fixture-db.ts";

const NOW = "2026-12-15T00:00:00.000Z";

function seedEntryMarketFx(db: ReturnType<typeof createOverseasTestDb>, currency: string, rate: number): void {
  db.run(
    "INSERT OR IGNORE INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind_test','99001','test','test',?)",
    [NOW],
  );
  db.run(
    "INSERT OR IGNORE INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('msa_test','ind_test','completed','u',?)",
    [NOW],
  );
  db.run(
    "INSERT OR IGNORE INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES ('sv_test','msa_test',1,'{}','u',?)",
    [NOW],
  );
  db.run(
    "INSERT OR IGNORE INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES ('opp1','Opp','test','selected','u',?)",
    [NOW],
  );
  db.run(
    "INSERT OR IGNORE INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES ('em1','opp1','sv_test','u',?)",
    [NOW],
  );
  db.run(
    "INSERT OR REPLACE INTO entry_market_fx (id, entry_market_id, currency, rate, volatility, set_by, set_at) VALUES ('fx1','em1',?,?,NULL,'u',?)",
    [currency, rate, NOW],
  );
}

function setup() {
  const db = createOverseasTestDb();
  seedCompany(db, "comp1", { countryIso: "US" });
  const sec = lookupSourceByCode(db, "sec_edgar")!;
  const aggregator = lookupSourceByCode(db, "aggregator")!;
  const companyIr = lookupSourceByCode(db, "company_ir")!;
  // Allow tier-B verified facts for testing the seam/B behavior.
  db.run("UPDATE md_source_registry SET approval_evidence_ref = 'TEST-B-APPROVAL' WHERE code = 'company_ir'");
  let seq = 0;
  function insert(opts: {
    id?: string;
    companyId?: string;
    accountIfrs?: string;
    conceptTag?: string;
    value: number;
    fiscalYear?: number;
    periodStart?: string;
    periodEnd?: string;
    periodKind?: "instant" | "duration";
    fiscalPeriod?: string | null;
    durationDays?: number | null;
    unitCode?: string;
    unitKind?: "monetary" | "shares" | "per_share" | "ratio";
    currency?: string;
    accountingStandard?: "US_GAAP" | "IFRS" | "LOCAL_GAAP" | "NOT_STATED";
    factOrigin?: "stated" | "derived";
    derivationJson?: string | null;
    sourceId?: string;
    grade?: "A" | "B" | "C";
    verificationState?: "verified" | "unverified" | "html_extracted" | "unparseable";
    filingDate?: string;
    filingUrl?: string;
  }): StatementFactInput {
    const companyId = opts.companyId ?? "comp1";
    const fiscalYear = opts.fiscalYear ?? 2024;
    const periodStart = opts.periodStart ?? `${fiscalYear}-01-01`;
    const periodEnd = opts.periodEnd ?? `${fiscalYear}-12-31`;
    const periodKind = opts.periodKind ?? "duration";
    const fiscalPeriod = opts.fiscalPeriod ?? "FY";
    const accountIfrs = opts.accountIfrs ?? "ifrs-full_Revenue";
    const accountId = lookupAccountIdByIfrsCode(db, accountIfrs);
    if (!accountId) throw new Error(`missing account ${accountIfrs}`);
    const period = {
      periodKind,
      periodStart,
      periodEnd,
      fiscalYear,
      fiscalPeriod,
      durationDays: periodKind === "instant" ? null : (opts.durationDays ?? 365),
    };
    const periodId = ensureMdPeriod(
      db,
      {
        id: `p_${periodKind === "instant" ? "date" : "year"}_${periodStart}_${periodEnd}`,
        periodType: periodKind === "instant" ? "date" : "year",
        startDate: periodStart,
        endDate: periodEnd,
        fiscalYear,
        fiscalYearEnd: "12-31",
        durationDays: period.durationDays,
      } as never,
      NOW,
    );
    const sourceId = opts.sourceId ?? sec.id;
    const grade = opts.grade ?? "A";
    const id = opts.id ?? `fact_${++seq}_${companyId}_${accountIfrs}`;
    db.run(
      `INSERT INTO fact_financial_statement
        (id, company_id, period_id, period_start, period_end, period_kind, fiscal_year, fiscal_period,
         fiscal_year_end, duration_days, account_id, concept_tag, dimensions_json, dimensions_hash,
         dimension_scope, is_consolidated, value, unit_code, unit_kind, currency, decimals,
         accounting_standard, fact_origin, derivation_json, source_id, reliability_grade,
         verification_state, filing_kind, filing_id, filing_url, filing_date, is_amendment,
         filing_sequence, is_active, revision_no, fetched_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '12-31', ?, ?, ?, '[]', ?, 'consolidated', 1, ?, ?, ?, ?, NULL,
         ?, ?, ?, ?, ?, ?, '10-K', ?, ?, ?, 0, 1, 1, 1, ?, ?)`,
      [
        id,
        companyId,
        periodId,
        periodStart,
        periodEnd,
        periodKind,
        fiscalYear,
        fiscalPeriod,
        period.durationDays,
        accountId,
        opts.conceptTag ?? "us-gaap:Revenues",
        EMPTY_DIMENSIONS_HASH,
        opts.value,
        opts.unitCode ?? "usd",
        opts.unitKind ?? "monetary",
        opts.currency ?? "USD",
        opts.accountingStandard ?? "US_GAAP",
        opts.factOrigin ?? "stated",
        opts.derivationJson ?? null,
        sourceId,
        grade,
        opts.verificationState ?? "verified",
        `fil_${seq}`,
        opts.filingUrl ?? `https://www.sec.gov/Archives/edgar/data/320193/fil_${seq}.htm`,
        opts.filingDate ?? "2025-02-01",
        NOW,
        NOW,
      ],
    );
    return {
      factId: id,
      companyId,
      sourceCode: grade === "C" ? "aggregator" : grade === "B" ? "company_ir" : "sec_edgar",
      sourceDisplayName: grade === "C" ? "Aggregator" : grade === "B" ? "Company IR" : "U.S. SEC EDGAR",
      sourceTier: grade,
      sourceAttribution: "Source: U.S. SEC EDGAR — official filing data",
      filingId: `fil_${seq}`,
      filingKind: "10-K",
      filingUrl: opts.filingUrl ?? `https://www.sec.gov/Archives/edgar/data/320193/fil_${seq}.htm`,
      filingDate: opts.filingDate ?? "2025-02-01",
      acceptedAt: null,
      periodStart,
      periodEnd,
      periodKind,
      fiscalYear,
      fiscalPeriod: fiscalPeriod as never,
      fiscalYearEnd: "12-31",
      durationDays: period.durationDays,
      accountCode: accountIfrs,
      conceptTag: opts.conceptTag ?? "us-gaap:Revenues",
      dimensionsHash: EMPTY_DIMENSIONS_HASH,
      dimensionScope: "consolidated",
      value: opts.value,
      unitCode: opts.unitCode ?? "usd",
      unitScale: 1,
      unitKind: opts.unitKind ?? "monetary",
      currency: opts.currency ?? "USD",
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
      factOrigin: opts.factOrigin ?? "stated",
      derivationJson: opts.derivationJson ?? null,
      derivation: null,
      derivationNote: null,
      decimals: null,
      verificationState: opts.verificationState ?? "verified",
      reliabilityGrade: grade,
      isActive: true,
      isAmendment: false,
      supersededBy: null,
      stale: false,
    } satisfies StatementFactInput;
  }
  return { db, sec, aggregator, companyIr, insert };
}

function seedStatementSet(
  insert: ReturnType<typeof setup>["insert"],
  opts: {
    companyId?: string;
    currency?: string;
    unitCode?: string;
    accountingStandard?: "US_GAAP" | "IFRS";
    years?: number[];
    multiplier?: number;
  } = {},
) {
  const years = opts.years ?? [2023, 2024];
  const currency = opts.currency ?? "USD";
  const unitCode = opts.unitCode ?? currency.toLowerCase();
  for (const y of years) {
    const base = (y - 2022) * (opts.multiplier ?? 100);
    insert({
      companyId: opts.companyId,
      accountIfrs: "ifrs-full_Revenue",
      conceptTag: opts.accountingStandard === "IFRS" ? "ifrs-full:Revenue" : "us-gaap:Revenues",
      value: base * 1_000_000,
      fiscalYear: y,
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      companyId: opts.companyId,
      accountIfrs: "ifrs-full_ProfitLossFromOperatingActivities",
      conceptTag:
        opts.accountingStandard === "IFRS"
          ? "ifrs-full:ProfitLossFromOperatingActivities"
          : "us-gaap:OperatingIncomeLoss",
      value: base * 200_000,
      fiscalYear: y,
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      companyId: opts.companyId,
      accountIfrs: "ifrs-full_ProfitLoss",
      conceptTag: opts.accountingStandard === "IFRS" ? "ifrs-full:ProfitLoss" : "us-gaap:NetIncomeLoss",
      value: base * 100_000,
      fiscalYear: y,
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      accountIfrs: "ifrs-full_Equity",
      companyId: opts.companyId,
      conceptTag: "us-gaap:StockholdersEquity",
      value: base * 500_000,
      fiscalYear: y,
      periodKind: "instant",
      periodStart: `${y}-12-31`,
      periodEnd: `${y}-12-31`,
      fiscalPeriod: "FY",
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      accountIfrs: "ifrs-full_Liabilities",
      companyId: opts.companyId,
      conceptTag: "us-gaap:Liabilities",
      value: base * 300_000,
      fiscalYear: y,
      periodKind: "instant",
      periodStart: `${y}-12-31`,
      periodEnd: `${y}-12-31`,
      fiscalPeriod: "FY",
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      accountIfrs: "ifrs-full_InterestExpense",
      companyId: opts.companyId,
      conceptTag: "us-gaap:InterestExpense",
      value: base * 50_000,
      fiscalYear: y,
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
    insert({
      companyId: opts.companyId,
      accountIfrs: "ifrs-full_ProfitLossBeforeTax",
      conceptTag: "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxes",
      value: base * 120_000,
      fiscalYear: y,
      currency,
      unitCode,
      accountingStandard: opts.accountingStandard ?? "US_GAAP",
    });
  }
}

describe("financial-fx — recorded-rate conversion only", () => {
  test("missing as-of date or missing recorded rate refuses with FX_RATE_MISSING", () => {
    const noAsOf = convertStatementAmount({ amount: 100, fromCurrency: "USD", toCurrency: "KRW", asOfDate: null });
    expect(noAsOf).toMatchObject({ ok: false, reasonCode: "FX_RATE_MISSING" });
    const noRate = convertStatementAmount({
      amount: 100,
      fromCurrency: "USD",
      toCurrency: "KRW",
      asOfDate: "2026-12-15",
    });
    expect(noRate).toMatchObject({ ok: false, reasonCode: "FX_RATE_MISSING" });
  });

  test("recorded entry_market_fx rate converts with rateDate + sourceSeriesId; missing target rate refuses", () => {
    const { db } = setup();
    seedEntryMarketFx(db, "USD", 1400);
    const ok = convertStatementAmount({
      amount: 2_000_000,
      fromCurrency: "USD",
      toCurrency: "KRW",
      asOfDate: "2026-12-15",
      db,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.amount).toBe(2_800_000_000);
      expect(ok.rate).toBe(1400);
      expect(ok.rateDate).toBe("2026-12-15");
      expect(ok.sourceSeriesId).toContain("entry_market_fx:fx1");
    }
    // EUR has no recorded rate → refuse, never fabricate.
    const eur = convertStatementAmount({
      amount: 100,
      fromCurrency: "USD",
      toCurrency: "EUR",
      asOfDate: "2026-12-15",
      db,
    });
    expect(eur).toMatchObject({ ok: false, reasonCode: "FX_RATE_MISSING" });
    db.close();
  });

  test("same-currency conversion still requires an as-of date", () => {
    expect(
      convertStatementAmount({ amount: 50, fromCurrency: "eur", toCurrency: "EUR", asOfDate: "2026-12-15" }),
    ).toMatchObject({
      ok: true,
      amount: 50,
      rate: 1,
    });
    expect(convertStatementAmount({ amount: 50, fromCurrency: "EUR", toCurrency: "EUR", asOfDate: "" })).toMatchObject({
      ok: false,
      reasonCode: "FX_RATE_MISSING",
    });
  });
});

describe("company-financials — neutral StatementFactInput analysis", () => {
  test("verified A facts compute ratios for USD, EUR and KRW with no Korean-name assumption", () => {
    for (const [currency, unitCode] of [
      ["USD", "usd"],
      ["EUR", "eur"],
      ["KRW", "krw"],
    ] as const) {
      const { db, insert } = setup();
      seedCompany(db, `comp_${currency}`, { countryIso: currency === "KRW" ? "KR" : "US" });
      seedStatementSet(insert, { companyId: `comp_${currency}`, currency, unitCode });
      const analysis = deriveOverseasFinancialAnalysis(db, `comp_${currency}`);
      expect(analysis.available).toBe(true);
      expect(analysis.currency).toBe(currency);
      expect(analysis.years).toEqual(["2023", "2024"]);
      expect(analysis.series.find((s) => s.key === "revenue")?.label).toBe("Revenue");
      expect(analysis.ratios[1].operatingMargin).toBeCloseTo(0.2, 4);
      expect(analysis.ratios[1].revenueGrowth).toBeCloseTo(1, 4);
      expect(analysis.ratios[1].debtRatio).toBeCloseTo(0.6, 4);
      db.close();
    }
  });

  test("C / unverified / html_extracted / unparseable facts are excluded", () => {
    const { db, insert, aggregator } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    // Add excluded-only company rows to ensure exclusions alone → unavailable.
    seedCompany(db, "comp_bad", { countryIso: "US" });
    insert({
      companyId: "comp_bad",
      accountIfrs: "ifrs-full_Revenue",
      value: 123,
      sourceId: aggregator.id,
      grade: "C",
      verificationState: "unverified",
    });
    insert({
      companyId: "comp_bad",
      accountIfrs: "ifrs-full_ProfitLossFromOperatingActivities",
      value: 10,
      grade: "A",
      verificationState: "html_extracted",
    });
    const bad = deriveOverseasFinancialAnalysis(db, "comp_bad");
    expect(bad.available).toBe(false);
    expect(bad.factCount).toBe(0);
    expect(bad.reason).toBe("no_verified_statement_facts");
    db.close();
  });

  test("currency mismatch across facts or expected currency refuses with CURRENCY_MISMATCH", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp_mix", { countryIso: "US" });
    insert({
      companyId: "comp_mix",
      accountIfrs: "ifrs-full_Revenue",
      value: 1000,
      currency: "USD",
      unitCode: "usd",
      fiscalYear: 2024,
    });
    insert({
      companyId: "comp_mix",
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 100,
      currency: "EUR",
      unitCode: "eur",
      fiscalYear: 2024,
    });
    const mixed = deriveOverseasFinancialAnalysis(db, "comp_mix");
    expect(mixed.available).toBe(false);
    expect(mixed.reasonCode).toBe("CURRENCY_MISMATCH");
    expect(mixed.notComparableReason).toBe("CURRENCY_MISMATCH");

    const { db: db2, insert: insert2 } = setup();
    seedCompany(db2, "comp_usd", { countryIso: "US" });
    seedStatementSet(insert2, { companyId: "comp_usd" });
    const mismatch = deriveOverseasFinancialAnalysis(db2, "comp_usd", { currency: "EUR" });
    expect(mismatch.available).toBe(false);
    expect(mismatch.reasonCode).toBe("CURRENCY_MISMATCH");
    db.close();
    db2.close();
  });

  test("mixed accounting standards are not comparable", () => {
    const { db, insert } = setup();
    const facts = [
      insert({ companyId: "comp1", accountIfrs: "ifrs-full_Revenue", value: 100, accountingStandard: "US_GAAP" }),
      insert({ companyId: "comp1", accountIfrs: "ifrs-full_ProfitLoss", value: 10, accountingStandard: "IFRS" }),
    ];
    const analysis = deriveStatementFinancialAnalysis(facts);
    expect(analysis.available).toBe(false);
    expect(analysis.notComparableReason).toBe("ACCOUNTING_STANDARD_MISMATCH");
    db.close();
  });

  test("DART deriveFinancialAnalysis path is unchanged", () => {
    const dart = {
      corpCode: "00126380",
      found: true,
      items: [
        { name: "매출액", value: 1_000_000_000_000, unit: "KRW", year: "2024" },
        { name: "영업이익", value: 200_000_000_000, unit: "KRW", year: "2024" },
        { name: "당기순이익", value: 100_000_000_000, unit: "KRW", year: "2024" },
        { name: "자본총계", value: 500_000_000_000, unit: "KRW", year: "2024" },
        { name: "부채총계", value: 300_000_000_000, unit: "KRW", year: "2024" },
      ],
      yearly: [],
    } as never;
    const analysis = deriveFinancialAnalysis(dart);
    expect(analysis.available).toBe(true);
    expect(analysis.series.find((s) => s.key === "revenue")?.label).toBe("매출액");
    expect(analysis.ratios[0].operatingMargin).toBeCloseTo(0.2, 4);
  });
});

describe("consumer: credit-interest-facts", () => {
  test("verified A facts provide interest coverage; missing facts / C are not available with a reason", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const r = readOverseasCreditInterestFacts(db, "comp1");
    expect(r.available).toBe(true);
    expect(r.currency).toBe("USD");
    expect(r.years[0].fiscalYear).toBe(2024);
    // base 2024 = 200 → revenue 200M, op 40M, interest 10M → coverage 4
    expect(r.years[0].interestCoverage).toBeCloseTo(4, 6);

    seedCompany(db, "comp_none", { countryIso: "US" });
    const none = readOverseasCreditInterestFacts(db, "comp_none");
    expect(none.available).toBe(false);
    expect(none.reason).toBeTruthy();

    // Currency conversion refusal: USD -> KRW with no recorded rate.
    const fxMissing = readOverseasCreditInterestFacts(db, "comp1", { targetCurrency: "KRW", asOfDate: "2026-12-15" });
    expect(fxMissing.available).toBe(false);
    expect(fxMissing.reasonCode).toBe("FX_RATE_MISSING");
    db.close();
  });

  test("currency mismatch expectation refuses with CURRENCY_MISMATCH", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    expect(readOverseasCreditInterestFacts(db, "comp1", { expectedCurrency: "EUR" })).toMatchObject({
      available: false,
      reasonCode: "CURRENCY_MISMATCH",
    });
    db.close();
  });
});

describe("consumer: wacc-reference", () => {
  test("tier-A verified liabilities/equity feed D/E; B-only and missing are not available", () => {
    const { db, insert, companyIr } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const r = readOverseasWaccReference(db, "comp1");
    expect(r.available).toBe(true);
    expect(r.observedDe).toBeCloseTo(300 / 500, 6);
    expect(r.currency).toBe("USD");

    // B-only verified facts: WACC reference uses tier-A only.
    seedCompany(db, "comp_b", { countryIso: "US" });
    insert({
      companyId: "comp_b",
      accountIfrs: "ifrs-full_Equity",
      value: 500,
      periodKind: "instant",
      periodStart: "2024-12-31",
      periodEnd: "2024-12-31",
      sourceId: companyIr.id,
      grade: "B",
    });
    insert({
      companyId: "comp_b",
      accountIfrs: "ifrs-full_Liabilities",
      value: 300,
      periodKind: "instant",
      periodStart: "2024-12-31",
      periodEnd: "2024-12-31",
      sourceId: companyIr.id,
      grade: "B",
    });
    const b = readOverseasWaccReference(db, "comp_b");
    expect(b.available).toBe(false);
    expect(b.reason).toContain("tier-A");

    seedCompany(db, "comp_none", { countryIso: "US" });
    expect(readOverseasWaccReference(db, "comp_none")).toMatchObject({ available: false });
    db.close();
  });

  test("computeWaccReference falls back to overseas verified D/E when DART has none", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const ref = computeWaccReference(db, "comp1", new Date("2026-12-15"));
    const de = ref.entries.find((e) => e.key === "observed_de")!;
    expect(de.value).toBeCloseTo(0.6, 6);
    expect(de.source_label).toContain("SEC EDGAR");
    expect(de.anchor_ref).toBe("src:sec_edgar");
    db.close();
  });
});

describe("consumer: tax-rate-reference", () => {
  test("pre-tax income and effective tax rate computed from same-currency/period facts; missing/FX refuse", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    // Seed a tax-expense account row (not part of the v1 XBRL mapping table).
    db.run(
      "INSERT OR IGNORE INTO md_account (id, ifrs_code, name_ko, name_en, created_at) VALUES ('acc_tax_exp','ifrs-full_IncomeTaxExpenseContinuingOperations','법인세비용','Income tax expense',?)",
      [NOW],
    );
    for (const y of [2023, 2024]) {
      const base = (y - 2022) * 100;
      insert({
        companyId: "comp1",
        accountIfrs: "ifrs-full_IncomeTaxExpenseContinuingOperations",
        conceptTag: "us-gaap:IncomeTaxExpenseBenefit",
        value: base * 24_000,
        fiscalYear: y,
      });
    }
    const r = lookupOverseasTaxableIncome(db, "comp1");
    expect(r.status).toBe("found");
    expect(r.fiscalYear).toBe(2024);
    expect(r.currency).toBe("USD");
    expect(r.account).toBe("pretax_income");
    // 2024: pre-tax 24M, tax 4.8M → 20%
    expect(r.effectiveTaxRate).toBeCloseTo(0.2, 6);

    expect(lookupOverseasTaxableIncome(db, "comp1", { expectedCurrency: "EUR" })).toMatchObject({
      status: "not_available",
      reasonCode: "CURRENCY_MISMATCH",
    });
    expect(lookupOverseasTaxableIncome(db, "comp1", { targetCurrency: "KRW", asOfDate: "2026-12-15" })).toMatchObject({
      status: "not_available",
      reasonCode: "FX_RATE_MISSING",
    });

    seedCompany(db, "comp_none", { countryIso: "US" });
    expect(lookupOverseasTaxableIncome(db, "comp_none").status).toBe("no_financials");
    db.close();
  });
});

describe("consumer: business-case-generator", () => {
  test("USD revenue needs a recorded FX rate (FX_RATE_MISSING otherwise); recorded rate converts to KRW millions", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const noRate = resolveOverseasCompanyRevenue(db, "comp1", { asOfDate: "2026-12-15" });
    expect(noRate.available).toBe(false);
    expect(noRate.reasonCode).toBe("FX_RATE_MISSING");
    expect(noRate.krwM).toBeNull();
    expect(noRate.analysis.available).toBe(true);

    seedEntryMarketFx(db, "USD", 1400);
    const withRate = resolveOverseasCompanyRevenue(db, "comp1", {
      opportunityId: "opp1",
      asOfDate: "2026-12-15",
    });
    expect(withRate.available).toBe(true);
    expect(withRate.fx?.rate).toBe(1400);
    // 2024 revenue = 200 * 1,000,000 USD = 200M USD → 280,000M KRW
    expect(withRate.krwM).toBeCloseTo(280_000, 3);
    db.close();
  });

  test("KRW facts need no FX conversion; no facts / excluded -> unavailable reason", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp_kr", { countryIso: "KR" });
    seedStatementSet(insert, { companyId: "comp_kr", currency: "KRW", unitCode: "krw" });
    const kr = resolveOverseasCompanyRevenue(db, "comp_kr");
    expect(kr.available).toBe(true);
    expect(kr.fx).toBeNull();
    // 2024 revenue = 200,000,000 KRW (base units) = 200 KRW millions
    expect(kr.krwM).toBeCloseTo(200, 3);

    seedCompany(db, "comp_none", { countryIso: "US" });
    expect(resolveOverseasCompanyRevenue(db, "comp_none").available).toBe(false);
    db.close();
  });
});

describe("consumer: brownfield-eval-bulk", () => {
  test("verified facts available; C/invalid-only unavailable with a reason", () => {
    const { db, insert, aggregator } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const r = readOverseasBrownfieldFinancialInput(db, "comp1");
    expect(r.available).toBe(true);
    expect(r.analysis.series.length).toBe(5);

    seedCompany(db, "comp_c", { countryIso: "US" });
    insert({
      companyId: "comp_c",
      accountIfrs: "ifrs-full_Revenue",
      value: 100,
      sourceId: aggregator.id,
      grade: "C",
      verificationState: "unverified",
    });
    const bad = readOverseasBrownfieldFinancialInput(db, "comp_c");
    expect(bad.available).toBe(false);
    expect(bad.reason).toBeTruthy();
    db.close();
  });
});

describe("consumer: company-profile-pipeline", () => {
  test("prompt block carries provenance; missing says financial disclosure unavailable; narrative numbers validated", () => {
    const { db, insert } = setup();
    seedCompany(db, "comp1", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "comp1" });
    const block = buildOverseasFinancialPromptBlock(db, "comp1");
    expect(block.available).toBe(true);
    expect(block.block).toContain("SEC EDGAR");
    expect(block.block).toContain("USD");
    expect(block.block).toContain("US_GAAP");
    expect(block.block).toContain("https://www.sec.gov/Archives/");

    const empty = buildOverseasFinancialPromptBlock(db, "missing_company");
    expect(empty.available).toBe(false);
    expect(empty.block).toContain("Financial disclosure unavailable");
    expect(empty.facts).toEqual([]);

    seedCompany(db, "comp2", { countryIso: "US" });
    const fact = insert({
      id: "narr_fact",
      companyId: "comp2",
      accountIfrs: "ifrs-full_Revenue",
      value: 123456,
      fiscalYear: 2024,
    });
    const v = validateNarrativeNumbers("Revenue was 123,456 and margin was 42%", [fact]);
    expect(v.verified).toContain("123,456");
    expect(v.unverified).toContain("42");
    expect(v.annotated).toContain("123,456");
    expect(v.annotated).toContain("42% (estimated)");
    db.close();
  });
});

describe("consumer: peer benchmarking", () => {
  test("same-currency peers compare; cross-currency requires recorded FX; standard mismatch not comparable", () => {
    const { db, insert } = setup();
    seedCompany(db, "peer_a", { countryIso: "US" });
    seedCompany(db, "peer_b", { countryIso: "US" });
    seedStatementSet(insert, { companyId: "peer_a", years: [2024], multiplier: 100 });
    seedStatementSet(insert, { companyId: "peer_b", years: [2024], multiplier: 200 });
    const same = comparePeerStatementMetric(db, {
      companyIds: ["peer_a", "peer_b"],
      accountCode: "ifrs-full_Revenue",
      targetCurrency: "USD",
    });
    expect(same.comparable).toBe(true);
    expect(same.rows.find((r) => r.companyId === "peer_a")?.convertedValue).toBe(200_000_000);

    // Cross-currency without recorded rate → not comparable with FX_RATE_MISSING.
    seedCompany(db, "peer_krw", { countryIso: "KR" });
    seedStatementSet(insert, {
      companyId: "peer_krw",
      years: [2024],
      multiplier: 300,
      currency: "KRW",
      unitCode: "krw",
    });
    const noRate = comparePeerStatementMetric(db, {
      companyIds: ["peer_a", "peer_krw"],
      accountCode: "ifrs-full_Revenue",
      targetCurrency: "KRW",
      asOfDate: "2026-12-15",
    });
    expect(noRate.comparable).toBe(false);
    expect(noRate.reasonCode).toBe("FX_RATE_MISSING");
    expect(noRate.rows.find((r) => r.companyId === "peer_a")?.convertedValue).toBeNull();

    // With a recorded USD/KRW rate the conversion succeeds and carries rate + date.
    seedEntryMarketFx(db, "USD", 1400);
    const converted = comparePeerStatementMetric(db, {
      companyIds: ["peer_a", "peer_krw"],
      accountCode: "ifrs-full_Revenue",
      targetCurrency: "KRW",
      asOfDate: "2026-12-15",
      opportunityId: "opp1",
    });
    expect(converted.comparable).toBe(true);
    const rowA = converted.rows.find((r) => r.companyId === "peer_a")!;
    expect(rowA.fx).toMatchObject({ rate: 1400, rateDate: "2026-12-15" });
    expect(rowA.convertedValue).toBeCloseTo(280_000_000_000, 0);

    // Accounting standard mismatch → not comparable.
    seedCompany(db, "peer_ifrs", { countryIso: "IE" });
    seedStatementSet(insert, {
      companyId: "peer_ifrs",
      years: [2024],
      multiplier: 100,
      accountingStandard: "IFRS",
      currency: "USD",
      unitCode: "usd",
    });
    const standards = comparePeerStatementMetric(db, {
      companyIds: ["peer_a", "peer_ifrs"],
      accountCode: "ifrs-full_Revenue",
      targetCurrency: "USD",
    });
    expect(standards.comparable).toBe(false);
    expect(standards.reasonCode).toBe("ACCOUNTING_STANDARD_MISMATCH");
    db.close();
  });
});

describe("provenance view model", () => {
  test("derived/stated, stale, unit and filing fields project cleanly", () => {
    const fact = setup().insert({
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 1000,
      unitCode: "usd_m",
      factOrigin: "derived",
      derivationJson: JSON.stringify({ formula: "annual - ytd_9m", op: "subtract" }),
      filingDate: "2025-02-01",
    });
    const [row] = buildProvenanceRows([
      {
        ...toProvenanceFact(fact),
        unitScale: 1_000_000,
        stale: true,
        supersededBy: "newer_fact",
        derivation: { formula: "annual - ytd_9m", op: "subtract" },
      },
    ]);
    expect(row.originLabel).toBe("DERIVED");
    expect(row.derivationTooltip).toContain("annual - ytd_9m");
    expect(row.unitDisplay).toBe("USD millions");
    expect(row.stale).toBe(true);
    expect(row.amendmentSuperseded).toBe(true);
    expect(row.filingUrl).toContain("sec.gov");
    expect(row.sourceTier).toBe("A");
  });
});

describe("read-seam guard", () => {
  test("consumer modules never query fact_financial_statement directly", () => {
    const root = join(import.meta.dirname, "../..");
    const files = [
      "app/web-next/lib/company-financials.ts",
      "db/lib/credit-interest-facts.ts",
      "db/lib/wacc-reference.ts",
      "db/lib/tax-rate-reference.ts",
      "app/web-next/lib/business-case-generator.ts",
      "app/web-next/lib/brownfield-eval-bulk.ts",
      "app/web-next/lib/company-profile-pipeline.ts",
      "app/web-next/lib/financial-peer-benchmarking.ts",
    ];
    for (const f of files) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src.includes("fact_financial_statement")).toBe(false);
    }
    // Seam hash constant stays sha256("[]").
    expect(sha256Hex("[]")).toBe(EMPTY_DIMENSIONS_HASH);
  });
});
