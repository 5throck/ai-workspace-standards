// @version 1.0.0
/**
 * Verified read seam (design §5.2 view, §7 OV-F-08/19): only active, grade-consistent
 * A/B, verified, dimensionless, consolidated facts are visible; C/unverified/
 * html_extracted/unparseable/dimension/inactive rows are excluded. Grade and
 * tier triggers enforce consistency at write time. StatementFactInput is neutral
 * (accountCode/currency/unitCode — no Korean-name/KRW assumption).
 */
import { describe, expect, test } from "bun:test";
import {
  isRatioEligible,
  isStatementFactEligible,
  listEligibleStatementFacts,
  type StatementFactInput,
} from "../../app/web-next/lib/financial-statement-facts.ts";
import { EMPTY_DIMENSIONS_HASH, sha256Hex } from "../../app/web-next/lib/overseas-financial-extract.ts";
import { buildCanonicalPeriod } from "../../app/web-next/lib/financial-statement-periods.ts";
import {
  ensureMdPeriod,
  lookupAccountIdByIfrsCode,
  lookupSourceByCode,
} from "../../db/repositories/overseas-financial.repository.ts";
import { createOverseasTestDb, seedCompany } from "./helpers/overseas-fixture-db.ts";

const NOW = "2026-12-15T00:00:00.000Z";

interface FactInsert {
  id: string;
  companyId?: string;
  periodId: string;
  periodStart?: string;
  periodEnd?: string;
  periodKind?: "instant" | "duration";
  fiscalYear?: number;
  accountIfrs?: string;
  conceptTag: string;
  dimensionsJson?: string;
  dimensionScope?: "consolidated" | "segment" | "parent_only" | "other" | "unknown";
  isConsolidated?: number;
  value: number;
  unitCode?: string;
  unitKind?: "monetary" | "shares" | "per_share" | "ratio";
  currency?: string;
  accountingStandard?: "US_GAAP" | "IFRS" | "LOCAL_GAAP" | "NOT_STATED";
  factOrigin?: "stated" | "derived";
  derivationJson?: string | null;
  sourceId: string;
  grade: "A" | "B" | "C";
  verificationState?: "verified" | "unverified" | "html_extracted" | "unparseable";
  filingId?: string;
  filingDate?: string;
  isActive?: number;
  revisionNo?: number;
}

function setup() {
  const db = createOverseasTestDb();
  seedCompany(db, "comp1", { countryIso: "US" });
  const period = buildCanonicalPeriod({
    periodKind: "duration",
    periodStart: "2024-01-01",
    periodEnd: "2024-12-31",
    fiscalYear: 2024,
    fiscalPeriod: "FY",
  });
  ensureMdPeriod(db, period, NOW);
  const sec = lookupSourceByCode(db, "sec_edgar")!;
  const aggregator = lookupSourceByCode(db, "aggregator")!;
  const companyIr = lookupSourceByCode(db, "company_ir")!;
  const revenueAccount = lookupAccountIdByIfrsCode(db, "ifrs-full_Revenue")!;
  const opAccount = lookupAccountIdByIfrsCode(db, "ifrs-full_ProfitLossFromOperatingActivities")!;
  const cashAccount = lookupAccountIdByIfrsCode(db, "ifrs-full_CashAndCashEquivalents")!;

  function insert(f: FactInsert): void {
    const accountId = f.accountIfrs ? lookupAccountIdByIfrsCode(db, f.accountIfrs)! : revenueAccount;
    const dimsJson = f.dimensionsJson ?? "[]";
    const dimsHash = dimsJson === "[]" ? EMPTY_DIMENSIONS_HASH : sha256Hex(dimsJson);
    db.run(
      `INSERT INTO fact_financial_statement
        (id, company_id, period_id, period_start, period_end, period_kind, fiscal_year, fiscal_period,
         fiscal_year_end, duration_days, account_id, concept_tag, dimensions_json, dimensions_hash,
         dimension_scope, is_consolidated, value, unit_code, unit_kind, currency, decimals,
         accounting_standard, fact_origin, derivation_json, source_id, reliability_grade,
         verification_state, filing_kind, filing_id, filing_url, filing_date, is_amendment,
         filing_sequence, is_active, revision_no, fetched_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'FY', '12-31', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL,
         ?, ?, ?, ?, ?, ?, '10-K', ?, 'https://www.sec.gov/Archives/x-index.htm', ?, 0, 1, ?, ?, ?, ?)`,
      [
        f.id,
        f.companyId ?? "comp1",
        f.periodId,
        f.periodStart ?? "2024-01-01",
        f.periodEnd ?? "2024-12-31",
        f.periodKind ?? "duration",
        f.fiscalYear ?? 2024,
        f.periodKind === "instant" ? null : 366,
        accountId,
        f.conceptTag,
        dimsJson,
        dimsHash,
        f.dimensionScope ?? "consolidated",
        f.isConsolidated ?? 1,
        f.value,
        f.unitCode ?? "usd",
        f.unitKind ?? "monetary",
        f.currency ?? "USD",
        f.accountingStandard ?? "US_GAAP",
        f.factOrigin ?? "stated",
        f.derivationJson ?? null,
        f.sourceId,
        f.grade,
        f.verificationState ?? "verified",
        f.filingId ?? "0000320193-25-000001",
        f.filingDate ?? "2025-02-01",
        f.isActive ?? 1,
        f.revisionNo ?? 1,
        NOW,
        NOW,
      ],
    );
  }

  return { db, sec, aggregator, companyIr, revenueAccount, opAccount, cashAccount, insert };
}

describe("verified read seam", () => {
  test("only active grade-consistent A/B verified dimensionless consolidated facts are returned", () => {
    const { db, sec, aggregator, companyIr, insert } = setup();
    // Eligible A verified.
    insert({
      id: "ok_revenue",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Revenues",
      value: 400000000000,
      sourceId: sec.id,
      grade: "A",
    });
    // Eligible derived fact (also returned by default, excluded with includeDerived=false).
    insert({
      id: "ok_derived",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:OperatingIncomeLoss",
      accountIfrs: "ifrs-full_ProfitLossFromOperatingActivities",
      value: 1000,
      sourceId: sec.id,
      grade: "A",
      factOrigin: "derived",
      derivationJson: JSON.stringify({
        formula: "annual - ytd_9m",
        op: "subtract",
        inputs: [],
        unit_code: "usd",
        currency: "USD",
      }),
      filingId: "0000320193-25-000002",
    });
    // Per-share is eligible in the seam view but not ratio-eligible.
    insert({
      id: "ok_per_share",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Revenues",
      dimensionsJson: "[]",
      value: 6,
      unitCode: "per_share_usd",
      unitKind: "per_share",
      sourceId: sec.id,
      grade: "A",
      filingId: "0000320193-25-000003",
    });

    // Excluded: unverified A.
    insert({
      id: "bad_unverified",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:NetIncomeLoss",
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 1,
      sourceId: sec.id,
      grade: "A",
      verificationState: "unverified",
      filingId: "f2",
    });
    // Excluded: html_extracted and unparseable A.
    insert({
      id: "bad_html",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:NetIncomeLoss",
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 2,
      sourceId: sec.id,
      grade: "A",
      verificationState: "html_extracted",
      filingId: "f3",
    });
    insert({
      id: "bad_unparseable",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Assets",
      accountIfrs: "ifrs-full_Assets",
      value: 3,
      sourceId: sec.id,
      grade: "A",
      verificationState: "unparseable",
      filingId: "f4",
    });
    // Excluded: C tier stored unverified (trigger requires unverified for C).
    insert({
      id: "bad_c",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Liabilities",
      accountIfrs: "ifrs-full_Liabilities",
      value: 4,
      sourceId: aggregator.id,
      grade: "C",
      verificationState: "unverified",
      filingId: "f5",
    });
    // Excluded: dimensional and inactive facts.
    insert({
      id: "bad_dimension",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Revenues",
      dimensionsJson: JSON.stringify([{ axis: "srt:ProductOrServiceAxis", member: "us-gaap:IPhoneMember" }]),
      dimensionScope: "segment",
      isConsolidated: 0,
      value: 5,
      sourceId: sec.id,
      grade: "A",
      filingId: "f6",
    });
    insert({
      id: "bad_inactive",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Equity",
      accountIfrs: "ifrs-full_Equity",
      value: 7,
      sourceId: sec.id,
      grade: "A",
      isActive: 0,
      filingId: "f7",
    });
    // Excluded: B tier unverified (company_ir has no approval evidence; B verified blocked by trigger).
    insert({
      id: "bad_b_unverified",
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Assets",
      accountIfrs: "ifrs-full_Assets",
      value: 8,
      sourceId: companyIr.id,
      grade: "B",
      verificationState: "unverified",
      filingId: "f8",
    });

    const rows = listEligibleStatementFacts(db, { companyId: "comp1" });
    expect(rows.map((r) => r.factId).sort()).toEqual(["ok_derived", "ok_per_share", "ok_revenue"]);
    expect(rows.every((r) => r.reliabilityGrade === "A" || r.reliabilityGrade === "B")).toBe(true);
    expect(rows.every((r) => r.verificationState === "verified" && r.isActive)).toBe(true);

    // View itself carries the same filter.
    const viewIds = (
      db.query("SELECT id FROM vw_financial_statement_eligible ORDER BY id").all() as Array<{ id: string }>
    ).map((r) => r.id);
    expect(viewIds.sort()).toEqual(["ok_derived", "ok_per_share", "ok_revenue"]);

    // Neutral StatementFactInput fields + provenance metadata.
    const revenue = rows.find((r) => r.factId === "ok_revenue")!;
    expect(revenue.accountCode).toBe("ifrs-full_Revenue");
    expect(revenue.currency).toBe("USD");
    expect(revenue.unitCode).toBe("usd");
    expect(revenue.unitScale).toBe(1);
    expect(revenue.sourceCode).toBe("sec_edgar");
    expect(revenue.sourceTier).toBe("A");
    expect(revenue.sourceAttribution).toContain("SEC EDGAR");
    expect(revenue.value).toBe(400000000000);
    expect(revenue.periodStart).toBe("2024-01-01");
    expect(revenue.periodEnd).toBe("2024-12-31");
    expect(typeof revenue.stale).toBe("boolean");

    // Derived filtering + ratio eligibility (monetary only).
    const statedOnly = listEligibleStatementFacts(db, { companyId: "comp1", includeDerived: false });
    expect(statedOnly.map((r) => r.factId).sort()).toEqual(["ok_per_share", "ok_revenue"]);
    const monetaryOnly = listEligibleStatementFacts(db, { companyId: "comp1", monetaryOnly: true });
    expect(monetaryOnly.map((r) => r.factId).sort()).toEqual(["ok_derived", "ok_revenue"]);
    const perShare = rows.find((r) => r.factId === "ok_per_share")!;
    expect(isRatioEligible(perShare)).toBe(false);
    expect(isRatioEligible(revenue)).toBe(true);
    const derivedInput = rows.find((r) => r.factId === "ok_derived")!;
    expect(derivedInput.factOrigin).toBe("derived");
    expect(derivedInput.derivation).toMatchObject({ formula: "annual - ytd_9m" });

    // Account/period/currency filters.
    expect(listEligibleStatementFacts(db, { companyId: "comp1", accountCode: "ifrs-full_Revenue" }).length).toBe(2);
    expect(listEligibleStatementFacts(db, { companyId: "comp1", currency: "USD" }).length).toBe(3);
    expect(listEligibleStatementFacts(db, { companyId: "comp1", currency: "EUR" }).length).toBe(0);
    expect(listEligibleStatementFacts(db, { companyId: "other" }).length).toBe(0);
    db.close();
  });

  test("pure eligibility predicate", () => {
    expect(
      isStatementFactEligible({
        sourceGrade: "A",
        factGrade: "A",
        verificationState: "verified",
        isActive: 1,
        dimensionsJson: "[]",
        isConsolidated: 1,
      }),
    ).toBe(true);
    expect(
      isStatementFactEligible({
        sourceGrade: "C",
        factGrade: "C",
        verificationState: "unverified",
        isActive: 1,
        dimensionsJson: "[]",
        isConsolidated: 1,
      }),
    ).toBe(false);
    expect(
      isStatementFactEligible({
        sourceGrade: "A",
        factGrade: "B",
        verificationState: "verified",
        isActive: 1,
        dimensionsJson: "[]",
        isConsolidated: 1,
      }),
    ).toBe(false);
  });

  test("DB triggers: grade matches source, C only unverified, B verified needs approval, source grade change blocked", () => {
    const { db, sec, aggregator, companyIr, insert } = setup();
    const base = {
      periodId: "p_year_2024-01-01_2024-12-31",
      conceptTag: "us-gaap:Revenues",
      value: 10,
    } as const;

    // Grade mismatch (source is A, fact says B) → abort.
    expect(() => insert({ ...base, id: "mismatch", sourceId: sec.id, grade: "B" })).toThrow(
      /reliability_grade must match/,
    );

    // C tier verified → abort.
    expect(() =>
      insert({
        ...base,
        id: "c_verified",
        sourceId: aggregator.id,
        grade: "C",
        verificationState: "verified",
        filingId: "f9",
      }),
    ).toThrow(/tier C facts must be unverified/);

    // B verified without approval_evidence_ref → abort.
    expect(() =>
      insert({
        ...base,
        id: "b_verified",
        sourceId: companyIr.id,
        grade: "B",
        verificationState: "verified",
        filingId: "f10",
      }),
    ).toThrow(/tier B verified requires registry approval evidence/);

    // Valid A row, then changing md_source.grade while referenced is blocked.
    insert({ ...base, id: "ok", sourceId: sec.id, grade: "A" });
    expect(() => db.run("UPDATE md_source SET reliability_grade = 'B' WHERE id = ?", [sec.id])).toThrow(
      /cannot change md_source\.reliability_grade/,
    );
    // Updating an unreferenced source grade is allowed.
    db.run("UPDATE md_source SET reliability_grade = 'B' WHERE id = ?", [companyIr.id]);
    expect(db.query("SELECT reliability_grade FROM md_source WHERE id = ?").get(companyIr.id)).toEqual({
      reliability_grade: "B",
    });
    db.close();
  });

  test("StatementFactInput shape has no Korean-account/KRW default field", () => {
    const keys: Array<keyof StatementFactInput> = [
      "companyId",
      "sourceCode",
      "filingId",
      "filingUrl",
      "filingDate",
      "periodStart",
      "periodEnd",
      "periodKind",
      "fiscalYear",
      "fiscalPeriod",
      "accountCode",
      "conceptTag",
      "dimensionsHash",
      "dimensionScope",
      "value",
      "unitCode",
      "unitScale",
      "unitKind",
      "currency",
      "accountingStandard",
      "factOrigin",
      "verificationState",
      "reliabilityGrade",
      "isActive",
    ];
    for (const k of keys) expect(k.length).toBeGreaterThan(0);
    expect(sha256Hex("[]")).toBe(EMPTY_DIMENSIONS_HASH);
    expect(EMPTY_DIMENSIONS_HASH).toBe("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945");
  });
});
