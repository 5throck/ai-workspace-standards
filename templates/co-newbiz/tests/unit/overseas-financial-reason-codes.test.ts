// @version 1.0.0
/**
 * Single 16-code reason enum (design §10.1, OV-F-13) + STALE thresholds (§10.3)
 * + SOURCE_DISABLED pipeline path. No LLM estimate fallback anywhere.
 */
import { describe, expect, test } from "bun:test";
import {
  FINANCIAL_SOURCE_REASON_CODE_COUNT,
  FINANCIAL_SOURCE_REASON_CODES,
  FINANCIAL_SOURCE_REASON_MESSAGES,
  isFinancialSourceReasonCode,
  isStaleFiling,
} from "../../app/web-next/lib/financial-source-reason-codes.ts";
import { SecEdgarClient } from "../../app/web-next/lib/sec-edgar-client.ts";
import { runOverseasFinancialFetchPipeline } from "../../app/web-next/lib/overseas-financial-pipeline.ts";
import { listFetchAttempts, lookupSourceByCode } from "../../db/repositories/overseas-financial.repository.ts";
import { createOverseasTestDb, seedCompany } from "./helpers/overseas-fixture-db.ts";

describe("financial-source-reason-codes", () => {
  test("exactly the 16 canonical codes, unique, each with a human message", () => {
    expect(FINANCIAL_SOURCE_REASON_CODE_COUNT).toBe(16);
    expect(FINANCIAL_SOURCE_REASON_CODES.length).toBe(16);
    expect(new Set(FINANCIAL_SOURCE_REASON_CODES).size).toBe(16);
    const expectedCodes: string[] = [
      "AMENDMENT_SUPERSEDED",
      "CURRENCY_MISMATCH",
      "FETCH_FAILED",
      "FETCH_RATE_LIMITED",
      "FX_RATE_MISSING",
      "HTML_ONLY_NO_XBRL",
      "IDENTIFIER_AMBIGUOUS",
      "IDENTIFIER_NOT_FOUND",
      "JURISDICTION_MISSING",
      "NO_OFFICIAL_SOURCE",
      "PARTIAL_COVERAGE",
      "REQUEST_BUDGET_EXHAUSTED",
      "SOURCE_DISABLED",
      "STALE_FILING",
      "UNPARSEABLE_FILING",
      "UNSUPPORTED_TAXONOMY",
    ];
    const actualCodes: string[] = [...FINANCIAL_SOURCE_REASON_CODES];
    expect(actualCodes.sort()).toEqual(expectedCodes.sort());
    for (const code of FINANCIAL_SOURCE_REASON_CODES) {
      expect(FINANCIAL_SOURCE_REASON_MESSAGES[code].length).toBeGreaterThan(0);
      expect(isFinancialSourceReasonCode(code)).toBe(true);
    }
    expect(isFinancialSourceReasonCode("LLM_ESTIMATE")).toBe(false);
  });

  test("STALE_FILING: 450 days OR older than two fiscal years (OR)", () => {
    const asOf = new Date("2026-12-15T00:00:00Z");
    expect(isStaleFiling({ latestFilingDate: "2024-01-01", latestPeriodEnd: null, asOf })).toBe(true);
    expect(isStaleFiling({ latestFilingDate: "2025-12-01", latestPeriodEnd: null, asOf })).toBe(false);
    expect(isStaleFiling({ latestFilingDate: null, latestPeriodEnd: "2024-06-30", asOf })).toBe(true);
    expect(isStaleFiling({ latestFilingDate: null, latestPeriodEnd: "2025-06-30", asOf })).toBe(false);
    // fresh filing but stale period_end still flags stale.
    expect(isStaleFiling({ latestFilingDate: "2026-11-01", latestPeriodEnd: "2023-12-31", asOf })).toBe(true);
    // no dates → not stale (nothing to judge).
    expect(isStaleFiling({ latestFilingDate: null, latestPeriodEnd: null, asOf })).toBe(false);
  });

  test("disabled/reserved source fetch records SOURCE_DISABLED without touching the network", async () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp_gb", { countryIso: "GB" });
    const source = lookupSourceByCode(db, "companies_house")!;
    let called = false;
    const client = new SecEdgarClient({
      userAgent: "Example App 1.0 (data-ops@example.com)",
      fetcher: async () => {
        called = true;
        return new Response("{}", { status: 200 });
      },
    });
    const result = await runOverseasFinancialFetchPipeline({
      db,
      client,
      companyId: "comp_gb",
      cik: "0000000001",
      sourceCode: "companies_house",
      actor: "analyst-1",
      now: "2026-12-15T01:00:00.000Z",
    });
    expect(result.status).toBe("failed");
    expect(result.outcomeCode).toBe("SOURCE_DISABLED");
    expect(result.factCount).toBe(0);
    expect(called).toBe(false);
    expect(listFetchAttempts(db, "comp_gb", source.id)[0].outcome_code).toBe("SOURCE_DISABLED");
    db.close();
  });
});
