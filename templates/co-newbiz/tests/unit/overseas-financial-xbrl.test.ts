// @version 1.0.0
/**
 * Overseas XBRL extraction/store (design §4.1–§4.5, §5.2, OV-F-01/03/05/06/13):
 * O3 mapping table, dimensions, 52/53-week periods, amendments/restatements,
 * multi-currency/units, exact integer values (no truncation), concept mapping
 * staging_unmapped, unique key, derived Q4 derivation_json validation, and the
 * offline fetch→extract→store pipeline (incl. HTML_ONLY_NO_XBRL and FETCH_FAILED).
 */
import { describe, expect, test } from "bun:test";
import {
  EMPTY_DIMENSIONS_HASH,
  deriveQuarterFacts,
  extractCompanyFacts,
  normalizeDimensions,
  parseExactInteger,
  resolveXbrlUnit,
  validateDerivedFact,
  type ExtractedFact,
} from "../../app/web-next/lib/overseas-financial-extract.ts";
import {
  buildCanonicalPeriod,
  classifyPeriod,
  computeDurationDays,
  normalizeFiscalYearEnd,
} from "../../app/web-next/lib/financial-statement-periods.ts";
import {
  XBRL_ACCOUNT_MAPPINGS,
  conceptsForAccount,
  deriveAccountingStandard,
  mapXbrlConceptToAccount,
} from "../../app/web-next/lib/financial-xbrl-mapping.ts";
import {
  MemoryCacheStore,
  SecEdgarClient,
  companyFactsUrl,
  submissionsUrl,
  type SecFetcher,
} from "../../app/web-next/lib/sec-edgar-client.ts";
import { runOverseasFinancialFetchPipeline } from "../../app/web-next/lib/overseas-financial-pipeline.ts";
import {
  applyResolutionDecision,
  createDbCacheStore,
  getCompanySourceLink,
  listFetchAttempts,
  lookupSourceByCode,
  storeExtractionResult,
  upsertCompanyFinancialSourceLink,
} from "../../db/repositories/overseas-financial.repository.ts";
import { createOverseasTestDb, readSecFixtureJson, seedCompany } from "./helpers/overseas-fixture-db.ts";

const UA = "Example App 1.0 (data-ops@example.com)";
const APPLE_CIK = "0000320193";
const US_FACTS = () => readSecFixtureJson("companyfacts-us-gaap.json");
const IFRS_FACTS = () => readSecFixtureJson("companyfacts-ifrs.json");

function queryFact(db: ReturnType<typeof createOverseasTestDb>, where: string, ...args: Array<string | number>) {
  return db.query(`SELECT * FROM fact_financial_statement WHERE ${where}`).get(...args) as Record<
    string,
    unknown
  > | null;
}

function allFacts(db: ReturnType<typeof createOverseasTestDb>) {
  return db.query("SELECT * FROM fact_financial_statement ORDER BY id").all() as Array<Record<string, unknown>>;
}

describe("O3 mapping — XBRL concept → md_account", () => {
  test("core US GAAP and IFRS concepts map to the canonical md_account.ifrs_code", () => {
    const expected: Record<string, string> = {
      "us-gaap:Revenues": "ifrs-full_Revenue",
      "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax": "ifrs-full_Revenue",
      "ifrs-full:Revenue": "ifrs-full_Revenue",
      "us-gaap:OperatingIncomeLoss": "ifrs-full_ProfitLossFromOperatingActivities",
      "ifrs-full:ProfitLossFromOperatingActivities": "ifrs-full_ProfitLossFromOperatingActivities",
      "us-gaap:NetIncomeLoss": "ifrs-full_ProfitLoss",
      "ifrs-full:ProfitLoss": "ifrs-full_ProfitLoss",
      "us-gaap:Assets": "ifrs-full_Assets",
      "ifrs-full:Assets": "ifrs-full_Assets",
      "us-gaap:Liabilities": "ifrs-full_Liabilities",
      "ifrs-full:Liabilities": "ifrs-full_Liabilities",
      "us-gaap:StockholdersEquity": "ifrs-full_Equity",
      "ifrs-full:Equity": "ifrs-full_Equity",
      "us-gaap:CashAndCashEquivalentsAtCarryingValue": "ifrs-full_CashAndCashEquivalents",
      "ifrs-full:CashAndCashEquivalents": "ifrs-full_CashAndCashEquivalents",
      "us-gaap:InterestExpense": "ifrs-full_InterestExpense",
      "ifrs-full:InterestExpense": "ifrs-full_InterestExpense",
      "ifrs-full:FinanceCosts": "ifrs-full_FinanceCosts",
      "us-gaap:CommonStockSharesOutstanding": "ifrs-full_NumberOfSharesOutstanding",
      "ifrs-full:NumberOfSharesOutstanding": "ifrs-full_NumberOfSharesOutstanding",
    };
    for (const [concept, ifrsCode] of Object.entries(expected)) {
      const m = mapXbrlConceptToAccount(concept);
      expect(m?.accountIfrsCode).toBe(ifrsCode);
    }
    expect(mapXbrlConceptToAccount("us-gaap:Revenues")?.accountingStandard).toBe("US_GAAP");
    expect(mapXbrlConceptToAccount("ifrs-full:Revenue")?.accountingStandard).toBe("IFRS");
    expect(mapXbrlConceptToAccount("us-gaap:DeferredTaxAssetsNet")).toBeNull();
    expect(mapXbrlConceptToAccount("srt:ProductOrServiceAxis")).toBeNull();
    expect(mapXbrlConceptToAccount("custom:Foo")).toBeNull();
    expect(deriveAccountingStandard("us-gaap:Assets")).toBe("US_GAAP");
    expect(deriveAccountingStandard("dei:EntityCentralIndexKey")).toBeNull();
    expect(XBRL_ACCOUNT_MAPPINGS.find((m) => m.accountKey === "revenue")?.concepts[0]).toBe("us-gaap:Revenues");
    expect(conceptsForAccount("ifrs-full_Assets")).toContain("us-gaap:Assets");
  });
});

describe("periods and units", () => {
  test("52/53-week durations keep actual calendar dates; deterministic md_period id", () => {
    expect(computeDurationDays("2024-01-01", "2024-12-29")).toBe(364);
    expect(computeDurationDays("2023-01-02", "2024-01-07")).toBe(371);
    expect(classifyPeriod("duration", 364).periodType).toBe("year");
    expect(classifyPeriod("duration", 371).periodType).toBe("year");
    expect(classifyPeriod("duration", 92, "Q3").periodType).toBe("quarter");
    expect(classifyPeriod("instant", null).periodType).toBe("date");

    const p52 = buildCanonicalPeriod({
      periodKind: "duration",
      periodStart: "2024-01-01",
      periodEnd: "2024-12-29",
      fiscalYear: 2024,
      fiscalPeriod: "FY",
      fiscalYearEnd: "--12-29",
    });
    expect(p52.id).toBe("p_year_2024-01-01_2024-12-29");
    expect(p52.durationDays).toBe(364);
    expect(p52.fiscalYearEnd).toBe("12-29");
    const p53 = buildCanonicalPeriod({
      periodKind: "duration",
      periodStart: "2023-01-02",
      periodEnd: "2024-01-07",
      fiscalYear: 2023,
      fiscalPeriod: "FY",
    });
    expect(p53.id).toBe("p_year_2023-01-02_2024-01-07");
    expect(p53.durationDays).toBe(371);
    const instant = buildCanonicalPeriod({
      periodKind: "instant",
      periodStart: "2024-12-31",
      periodEnd: "2024-12-31",
      fiscalYear: 2024,
    });
    expect(instant.id).toBe("p_date_2024-12-31_2024-12-31");
    expect(instant.durationDays).toBeNull();
    expect(normalizeFiscalYearEnd("--12-31")).toBe("12-31");
  });

  test("unit mapping: monetary ISO currency, shares, per_share, pure; non-integer rejected", () => {
    expect(resolveXbrlUnit("USD", "USD")).toEqual({ unitCode: "usd", unitKind: "monetary", currency: "USD", scale: 1 });
    expect(resolveXbrlUnit("EUR", "EUR")).toEqual({ unitCode: "eur", unitKind: "monetary", currency: "EUR", scale: 1 });
    expect(resolveXbrlUnit("shares", "EUR")).toEqual({
      unitCode: "shares",
      unitKind: "shares",
      currency: "EUR",
      scale: 1,
    });
    expect(resolveXbrlUnit("USD/shares", "USD")).toEqual({
      unitCode: "per_share_usd",
      unitKind: "per_share",
      currency: "USD",
      scale: 1,
    });
    expect(resolveXbrlUnit("pure", "USD")).toEqual({ unitCode: "ratio", unitKind: "ratio", currency: "USD", scale: 1 });
    expect("unsupported" in resolveXbrlUnit("bogus_unit", "USD")).toBe(true);

    expect(parseExactInteger(391000000000)).toEqual({ ok: true, value: 391000000000 });
    expect(parseExactInteger("391.0")).toEqual({ ok: true, value: 391 });
    expect(parseExactInteger("  -42 ")).toEqual({ ok: true, value: -42 });
    expect(parseExactInteger("125.5")).toMatchObject({ ok: false, detail: "non_integral_value" });
    expect(parseExactInteger("1.0000001")).toMatchObject({ ok: false, detail: "non_integral_value" });
    expect(parseExactInteger("99999999999999999999")).toMatchObject({ ok: false, detail: "value_out_of_64bit_range" });
    expect(parseExactInteger("abc")).toMatchObject({ ok: false });
  });
});

describe("US GAAP extraction + store", () => {
  function setup() {
    const db = createOverseasTestDb();
    seedCompany(db, "comp1", { countryIso: "US" });
    const source = lookupSourceByCode(db, "sec_edgar")!;
    const extraction = extractCompanyFacts(US_FACTS(), {
      companyId: "comp1",
      cik: APPLE_CIK,
      sourceId: source.id,
      fetchedAt: "2026-12-15T01:00:00.000Z",
      now: "2026-12-15T01:00:00.000Z",
    });
    const stored = storeExtractionResult(db, {
      companyId: "comp1",
      sourceId: source.id,
      extraction,
      now: "2026-12-15T01:00:00.000Z",
    });
    return { db, source, extraction, stored };
  }

  test("extraction: dimensions, amendments, concept precedence, exact values, mapping gaps", () => {
    const { db, extraction, stored } = setup();
    const facts = allFacts(db);
    expect(stored.insertedStated).toBe(15);
    expect(stored.insertedDerived).toBe(1);
    expect(facts.length).toBe(16);

    // Lower-precedence mapped concept is dropped; only us-gaap:Revenues is stored for FY2024.
    expect(facts.some((f) => f.concept_tag === "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax")).toBe(
      false,
    );
    expect(facts.some((f) => f.concept_tag === "us-gaap:Revenues")).toBe(true);

    // Dimension fact stored with sorted JSON + hash + segment scope, excluded later by seam.
    const dim = facts.find((f) => f.dimension_scope === "segment")!;
    expect(dim).toBeTruthy();
    expect(JSON.parse(dim.dimensions_json as string)).toEqual([
      { axis: "srt:ProductOrServiceAxis", member: "us-gaap:IPhoneMember" },
    ]);
    expect(dim.dimensions_hash).not.toBe(EMPTY_DIMENSIONS_HASH);
    expect(dim.is_consolidated).toBe(0);
    const dimensionless = facts.find(
      (f) => f.concept_tag === "us-gaap:OperatingIncomeLoss" && f.is_consolidated === 1,
    )!;
    expect(dimensionless.dimensions_json).toBe("[]");
    expect(dimensionless.dimensions_hash).toBe(EMPTY_DIMENSIONS_HASH);
    expect(dimensionless.dimension_scope).toBe("consolidated");

    // 10-K/A amendment supersedes the original Revenues FY2024; original is retained.
    const original = queryFact(
      db,
      "concept_tag = ? AND period_start = ? AND period_end = ? AND filing_id = ?",
      "us-gaap:Revenues",
      "2024-01-01",
      "2024-12-31",
      "0000320193-25-000001",
    )!;
    const amended = queryFact(
      db,
      "concept_tag = ? AND period_start = ? AND period_end = ? AND filing_id = ?",
      "us-gaap:Revenues",
      "2024-01-01",
      "2024-12-31",
      "0000320193-25-000099",
    )!;
    expect(original.value).toBe(391000000000);
    expect(original.is_active).toBe(0);
    expect(original.superseded_by).toBe(amended.id);
    expect(original.revision_no).toBe(1);
    expect(amended.value).toBe(400000000000);
    expect(amended.is_active).toBe(1);
    expect(amended.is_amendment).toBe(1);
    expect(amended.filing_kind).toBe("10-K/A");
    expect(amended.amends_filing_id).toBe("0000320193-25-000001");
    expect(amended.revision_no).toBe(2);
    expect(amended.accepted_at).toBe("2025-03-15T16:30:00.000Z");
    expect(amended.filing_url).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019325000099/0000320193-25-000099-index.htm",
    );
    expect(amended.accounting_standard).toBe("US_GAAP");
    expect(amended.verification_state).toBe("verified");
    expect(amended.reliability_grade).toBe("A");

    // Exact values: 125.5 is rejected (never truncated) with UNPARSEABLE_FILING; no row stored.
    expect(extraction.reasonCounts.UNPARSEABLE_FILING).toBe(1);
    expect(
      facts.some((f) => f.concept_tag === "us-gaap:CashAndCashEquivalentsAtCarryingValue" && f.value === 125),
    ).toBe(false);
    expect(facts.some((f) => f.value === 125)).toBe(false);

    // Unmapped us-gaap concept goes to staging_unmapped (md_account) and is not a fact row.
    const unmapped = db
      .query("SELECT * FROM staging_unmapped WHERE attempted_master_table = 'md_account'")
      .all() as Array<Record<string, unknown>>;
    expect(unmapped.map((u) => u.raw_value)).toContain("us-gaap:DeferredTaxAssetsNet");
    expect(facts.some((f) => f.concept_tag === "us-gaap:DeferredTaxAssetsNet")).toBe(false);
    // Non-whitelisted namespace recorded UNSUPPORTED_TAXONOMY; srt metadata is silently ignored.
    expect(extraction.reasonCounts.UNSUPPORTED_TAXONOMY).toBe(2);
    expect(extraction.skipped.some((s) => s.conceptTag === "custom:NonWhitelistedFact")).toBe(true);
    expect(extraction.skipped.some((s) => s.conceptTag.startsWith("srt:"))).toBe(false);

    // Shares unit kind and reporting currency.
    const shares = facts.find((f) => f.concept_tag === "us-gaap:CommonStockSharesOutstanding")!;
    expect(shares.unit_code).toBe("shares");
    expect(shares.unit_kind).toBe("shares");
    expect(shares.currency).toBe("USD");
    expect(shares.value).toBe(15000000000);

    // Composite period keys and md_period rows.
    expect(queryFact(db, "id = ?", String(amended.id))?.period_id).toBe("p_year_2024-01-01_2024-12-31");
    const period = db.query("SELECT * FROM md_period WHERE id = 'p_year_2024-01-01_2024-12-31'").get() as Record<
      string,
      unknown
    >;
    expect(period.period_type).toBe("year");
    expect(period.fiscal_year).toBe(2024);
    // Unique md_period index blocks a duplicate canonical period.
    expect(() =>
      db.run(
        "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES ('dup','year','2024-01-01','2024-12-31',2024,'2026-01-01')",
      ),
    ).toThrow();

    // Unique fact key blocks direct duplicate insert; store is idempotent.
    expect(() =>
      db.run(
        `INSERT INTO fact_financial_statement (
          id, company_id, period_id, period_start, period_end, period_kind, fiscal_year, account_id,
          concept_tag, dimensions_hash, dimension_scope, is_consolidated, value, unit_code, unit_kind,
          currency, accounting_standard, fact_origin, source_id, reliability_grade, verification_state,
          filing_kind, filing_id, filing_url, filing_date, fetched_at, created_at
        ) VALUES ('dupffs','comp1','p_year_2024-01-01_2024-12-31','2024-01-01','2024-12-31','duration',2024,
          (SELECT account_id FROM fact_financial_statement WHERE id = ?), 'us-gaap:Revenues', ?, 'consolidated', 1,
          1, 'usd', 'monetary', 'USD', 'US_GAAP', 'stated', ?, 'A', 'verified', '10-K', '0000320193-25-000099',
          'https://www.sec.gov/x', '2025-03-15', '2026-12-15', '2026-12-15')`,
        [String(amended.id), String(amended.dimensions_hash), String(amended.source_id)],
      ),
    ).toThrow();
    const source = lookupSourceByCode(db, "sec_edgar")!;
    const rerun = storeExtractionResult(db, {
      companyId: "comp1",
      sourceId: source.id,
      extraction,
      now: "2026-12-15T02:00:00.000Z",
    });
    expect(rerun.insertedStated).toBe(0);
    expect(rerun.insertedDerived).toBe(0);
    expect(allFacts(db).length).toBe(16);
    expect(db.query("SELECT COUNT(*) c FROM md_period").get()).toEqual({ c: 7 });
    db.close();
  });

  test("derived Q4 = annual − 9M YTD with validated derivation_json; stated is never replaced", () => {
    const { db, extraction } = setup();
    const derived = allFacts(db).filter((f) => f.fact_origin === "derived");
    expect(derived.length).toBe(1);
    const q4 = derived[0];
    expect(q4.concept_tag).toBe("us-gaap:Revenues");
    expect(q4.period_start).toBe("2024-10-01");
    expect(q4.period_end).toBe("2024-12-31");
    expect(q4.duration_days).toBe(92);
    expect(q4.fiscal_period).toBe("Q4");
    expect(q4.value).toBe(110000000000);
    expect(q4.period_id).toBe("p_quarter_2024-10-01_2024-12-31");
    const parsed = JSON.parse(q4.derivation_json as string) as {
      formula: string;
      op: string;
      inputs: Array<{ fact_id: string; role: string }>;
      unit_code: string;
      currency: string;
    };
    expect(parsed.formula).toBe("annual - ytd_9m");
    expect(parsed.op).toBe("subtract");
    expect(parsed.unit_code).toBe("usd");
    expect(parsed.currency).toBe("USD");
    const annual = queryFact(db, "id = ?", parsed.inputs.find((i) => i.role === "annual")!.fact_id)!;
    const ytd = queryFact(db, "id = ?", parsed.inputs.find((i) => i.role === "ytd_9m")!.fact_id)!;
    expect(annual.value).toBe(400000000000);
    expect(ytd.value).toBe(290000000000);
    expect(annual.fact_origin).toBe("stated");
    expect(ytd.fact_origin).toBe("stated");

    // Validation: extraction facts validate; tampering with value or input id fails.
    const statedById = new Map<string, ExtractedFact>(extraction.statedFacts.map((f) => [f.id, f]));
    const derivedFact = extraction.derivedFacts[0];
    expect(validateDerivedFact(derivedFact, statedById)).toEqual({ valid: true, detail: null });
    expect(validateDerivedFact({ ...derivedFact, value: derivedFact.value + 1 }, statedById).valid).toBe(false);
    const badJson = JSON.stringify({ ...parsed, inputs: [{ fact_id: "missing", role: "annual" }, parsed.inputs[1]] });
    expect(validateDerivedFact({ ...derivedFact, derivationJson: badJson }, statedById)).toMatchObject({
      valid: false,
      detail: "derivation input fact id not found",
    });

    // If a stated Q4 exists, no derived Q4 is produced.
    const statedQ4 = {
      ...derivedFact,
      id: "stated_q4",
      factOrigin: "stated" as const,
      derivationJson: null,
      periodStart: "2024-10-01",
      periodEnd: "2024-12-31",
      durationDays: 92,
    };
    const statedList = extraction.statedFacts.map((f) => (f === extraction.statedFacts[0] ? f : f));
    expect(deriveQuarterFacts([...statedList, statedQ4 as ExtractedFact]).length).toBe(0);
    db.close();
  });

  test("dimensions normalization sorts axes/members and hashes canonical JSON", () => {
    const a = normalizeDimensions([
      { axis: "z:Axis", member: "m2" },
      { axis: "a:Axis", member: "m1" },
    ]);
    const b = normalizeDimensions([
      { axis: "a:Axis", member: "m1" },
      { axis: "z:Axis", member: "m2" },
    ]);
    expect(a.dimensionsJson).toBe(b.dimensionsJson);
    expect(a.dimensionsHash).toBe(b.dimensionsHash);
    expect(a.dimensionScope).toBe("segment");
    expect(normalizeDimensions([])).toMatchObject({
      dimensionsJson: "[]",
      dimensionsHash: EMPTY_DIMENSIONS_HASH,
      dimensionScope: "consolidated",
      isConsolidated: true,
    });
  });
});

describe("IFRS extraction (20-F, 52/53-week, multi-currency, 20-F/A)", () => {
  test("52/53-week periods, 20-F/A supersession, EUR/GBP and shares", () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp_ifrs", { countryIso: "IE" });
    const source = lookupSourceByCode(db, "sec_edgar")!;
    const extraction = extractCompanyFacts(IFRS_FACTS(), {
      companyId: "comp_ifrs",
      cik: "0001234567",
      sourceId: source.id,
      fetchedAt: "2026-12-15T01:00:00.000Z",
      now: "2026-12-15T01:00:00.000Z",
    });
    const stored = storeExtractionResult(db, {
      companyId: "comp_ifrs",
      sourceId: source.id,
      extraction,
      now: "2026-12-15T01:00:00.000Z",
    });
    expect(stored.insertedStated).toBe(11);
    expect(stored.insertedDerived).toBe(0);
    const facts = allFacts(db);

    const rev2024 = queryFact(
      db,
      "company_id = 'comp_ifrs' AND concept_tag = 'ifrs-full:Revenue' AND currency = 'EUR' AND period_end = '2024-12-29'",
    )!;
    expect(rev2024.period_id).toBe("p_year_2024-01-01_2024-12-29");
    expect(rev2024.duration_days).toBe(364);
    expect(rev2024.unit_code).toBe("eur");
    expect(rev2024.unit_kind).toBe("monetary");
    expect(rev2024.accounting_standard).toBe("IFRS");
    expect(rev2024.fiscal_year_end).toBe("12-29");
    expect(rev2024.value).toBe(5000000000);

    const rev2023 = queryFact(
      db,
      "company_id = 'comp_ifrs' AND concept_tag = 'ifrs-full:Revenue' AND period_end = '2024-01-07'",
    )!;
    expect(rev2023.period_id).toBe("p_year_2023-01-02_2024-01-07");
    expect(rev2023.duration_days).toBe(371);
    expect(rev2023.fiscal_year).toBe(2023);

    const gbp = queryFact(db, "company_id = 'comp_ifrs' AND concept_tag = 'ifrs-full:Revenue' AND currency = 'GBP'")!;
    expect(gbp.unit_code).toBe("gbp");
    expect(gbp.value).toBe(4300000000);
    expect(gbp.unit_kind).toBe("monetary");

    const plOriginal = queryFact(
      db,
      "company_id = 'comp_ifrs' AND concept_tag = 'ifrs-full:ProfitLoss' AND filing_id = '0001234567-25-000001'",
    )!;
    const plAmended = queryFact(
      db,
      "company_id = 'comp_ifrs' AND concept_tag = 'ifrs-full:ProfitLoss' AND filing_id = '0001234567-25-000009'",
    )!;
    expect(plOriginal.value).toBe(600000000);
    expect(plOriginal.is_active).toBe(0);
    expect(plOriginal.superseded_by).toBe(plAmended.id);
    expect(plAmended.value).toBe(610000000);
    expect(plAmended.is_active).toBe(1);
    expect(plAmended.filing_kind).toBe("20-F/A");
    expect(plAmended.amends_filing_id).toBe("0001234567-25-000001");

    const shares = facts.find((f) => f.concept_tag === "ifrs-full:NumberOfSharesOutstanding")!;
    expect(shares.unit_code).toBe("shares");
    expect(shares.unit_kind).toBe("shares");
    expect(shares.currency).toBe("EUR");
    expect(shares.value).toBe(1000000000);

    // md_unit.scale is the only multiplier; existing S1 units and new ISO units coexist.
    expect(db.query("SELECT scale FROM md_unit WHERE code = 'eur'").get()).toEqual({ scale: 1 });
    expect(db.query("SELECT scale FROM md_unit WHERE code = 'usd_m'").get()).toEqual({ scale: 1000000 });
    expect(
      db
        .query("SELECT COUNT(*) c FROM md_unit WHERE code IN ('usd','usd_m','usd_b','krw','krw_m','krw_b','pct')")
        .get(),
    ).toEqual({ c: 7 });
    db.close();
  });
});

describe("overseas fetch→extract→store pipeline (offline fixtures)", () => {
  test("pipeline stores facts, derived Q4, fetch attempt, cache rows and link state", async () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp1", { countryIso: "US", ticker: "EXPL", exchange: "NASDAQ" });
    const source = lookupSourceByCode(db, "sec_edgar")!;
    upsertCompanyFinancialSourceLink(db, {
      companyId: "comp1",
      sourceId: source.id,
      identifierKind: "cik",
      identifierValue: APPLE_CIK,
      resolutionState: "resolved",
      resolutionPath: "deterministic",
      resolvedBy: "system",
      resolvedAt: "2026-12-15T00:00:00.000Z",
    });
    const submissions = readSecFixtureJson("submissions.json");
    const page = readSecFixtureJson("submissions-page-001.json");
    const facts = US_FACTS();
    const requested: string[] = [];
    const fetcher: SecFetcher = async (url) => {
      requested.push(url);
      if (url === submissionsUrl("320193")) return new Response(JSON.stringify(submissions), { status: 200 });
      if (url.endsWith("/CIK0000320193-submissions-001.json"))
        return new Response(JSON.stringify(page), { status: 200 });
      if (url === companyFactsUrl("320193")) return new Response(JSON.stringify(facts), { status: 200 });
      return new Response("not found", { status: 404 });
    };
    const client = new SecEdgarClient({
      userAgent: UA,
      fetcher,
      cache: createDbCacheStore(db),
    });
    const result = await runOverseasFinancialFetchPipeline({
      db,
      client,
      companyId: "comp1",
      cik: "320193",
      actor: "analyst-1",
      now: "2026-12-15T01:00:00.000Z",
    });
    expect(result.status).toBe("completed");
    expect(result.outcomeCode).toBe("PARTIAL_COVERAGE");
    expect(result.factCount).toBe(15);
    expect(result.derivedCount).toBe(1);
    expect(result.unmappedCount).toBe(1);
    expect(result.requestCost).toBe(3);
    expect(requested.length).toBe(3);
    expect(allFacts(db).length).toBe(16);
    expect(db.query("SELECT COUNT(*) c FROM md_period").get()).toEqual({ c: 7 });

    const attempts = listFetchAttempts(db, "comp1", source.id);
    expect(attempts.length).toBe(1);
    expect(attempts[0].outcome_code).toBe("PARTIAL_COVERAGE");
    expect(attempts[0].fact_count).toBe(15);
    expect(attempts[0].derived_count).toBe(1);
    expect(attempts[0].resource_type).toBe("companyfacts");

    const link = getCompanySourceLink(db, "comp1", source.id)!;
    expect(link.last_fetch_at).toBe("2026-12-15T01:00:00.000Z");
    expect(link.last_filing_date).toBe("2025-03-15");
    expect(link.last_failure_code).toBe("PARTIAL_COVERAGE");

    const cacheRows = db.query("SELECT resource_key, resource_type FROM financial_source_cache").all() as Array<
      Record<string, unknown>
    >;
    expect(cacheRows.map((r) => r.resource_type).sort()).toEqual(["companyfacts", "index", "index"]);
    db.close();
  });

  test("HTML-only filing (no XBRL facts) records HTML_ONLY_NO_XBRL and stores no facts", async () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp_html", { countryIso: "US" });
    const source = lookupSourceByCode(db, "sec_edgar")!;
    const submissions = readSecFixtureJson("submissions.json");
    const fetcher: SecFetcher = async (url) => {
      if (url === submissionsUrl("320193")) return new Response(JSON.stringify(submissions), { status: 200 });
      if (url.endsWith("-submissions-001.json"))
        return new Response(JSON.stringify({ accessionNumber: [], form: [] }), { status: 200 });
      if (url === companyFactsUrl("320193")) {
        return new Response(JSON.stringify({ cik: 320193, entityName: "EXAMPLE CORP", facts: {} }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher, cache: new MemoryCacheStore() });
    const result = await runOverseasFinancialFetchPipeline({
      db,
      client,
      companyId: "comp_html",
      cik: "320193",
      actor: "analyst-1",
      now: "2026-12-15T01:00:00.000Z",
    });
    expect(result.status).toBe("failed");
    expect(result.outcomeCode).toBe("HTML_ONLY_NO_XBRL");
    expect(result.factCount).toBe(0);
    expect(allFacts(db).length).toBe(0);
    expect(listFetchAttempts(db, "comp_html", source.id)[0].outcome_code).toBe("HTML_ONLY_NO_XBRL");
    db.close();
  });

  test("fetch failure records FETCH_FAILED and never fabricates facts", async () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp_fail", { countryIso: "US" });
    const source = lookupSourceByCode(db, "sec_edgar")!;
    const fetcher: SecFetcher = async () => new Response("boom", { status: 500 });
    const client = new SecEdgarClient({
      userAgent: UA,
      fetcher,
      maxRetries: 0,
      clock: { now: () => 0, sleep: async () => {} },
    });
    const result = await runOverseasFinancialFetchPipeline({
      db,
      client,
      companyId: "comp_fail",
      cik: "320193",
      actor: "analyst-1",
      now: "2026-12-15T01:00:00.000Z",
    });
    expect(result.status).toBe("failed");
    expect(result.outcomeCode).toBe("FETCH_FAILED");
    expect(result.factCount).toBe(0);
    expect(allFacts(db).length).toBe(0);
    const attempt = listFetchAttempts(db, "comp_fail", source.id)[0];
    expect(attempt.outcome_code).toBe("FETCH_FAILED");
    expect(attempt.http_status).toBe(500);
    db.close();
  });
});
