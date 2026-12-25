// @version 1.0.0
/**
 * Overseas financial-sourcing API (design §9.1, §10.2, §11): auth/role gates,
 * resolve/candidates/choose/fetch/failures/financials/registry/PATCH, error
 * envelope codes, Idempotency-Key replay/conflict, cursor pagination, PATCH
 * audit COMPANY_JURISDICTION_UPDATED, and provenance fields.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-overseas-financial-api.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { buildCanonicalPeriod } = await import("../../app/web-next/lib/financial-statement-periods.ts");
const { ensureMdPeriod, lookupAccountIdByIfrsCode, lookupSourceByCode, recordFetchAttempt } = await import(
  "../../db/repositories/overseas-financial.repository.ts"
);
const { EMPTY_DIMENSIONS_HASH } = await import("../../app/web-next/lib/overseas-financial-extract.ts");
const { setOverseasFetchRunnerForTests } = await import("../../app/web-next/lib/overseas-financial-api.ts");
const { insertProject, addMember } = await import("./_gate-integrity-support.ts");

const NOW = "2026-12-15T00:00:00.000Z";
let analystCookie = "";
let viewerCookie = "";
let adminCookie = "";
let seq = 0;

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function seedCompany(id: string, extra: { countryIso?: string; ticker?: string; exchange?: string } = {}) {
  db.run(
    "INSERT OR IGNORE INTO md_company (id, name_ko, name_en, country_iso, ticker, exchange, created_at) VALUES (?,?,?,?,?,?,?)",
    [id, "Example Corp", "Example Corp", extra.countryIso ?? "US", extra.ticker ?? null, extra.exchange ?? null, NOW],
  );
}

function insertFact(opts: {
  companyId: string;
  accountIfrs?: string;
  value: number;
  fiscalYear?: number;
  sourceCode?: string;
  grade?: "A" | "B" | "C";
  verificationState?: "verified" | "unverified" | "html_extracted" | "unparseable";
  currency?: string;
  unitCode?: string;
  factOrigin?: "stated" | "derived";
  derivationJson?: string | null;
  filingDate?: string;
  filingKind?: string;
}) {
  const accountId = lookupAccountIdByIfrsCode(db, opts.accountIfrs ?? "ifrs-full_Revenue");
  if (!accountId) throw new Error("missing account");
  const source = lookupSourceByCode(db, opts.sourceCode ?? "sec_edgar")!;
  const year = opts.fiscalYear ?? 2024;
  const period = buildCanonicalPeriod({
    periodKind: "duration",
    periodStart: `${year}-01-01`,
    periodEnd: `${year}-12-31`,
    fiscalYear: year,
    fiscalPeriod: "FY",
  });
  const periodId = ensureMdPeriod(db, period, NOW);
  const id = `api_fact_${++seq}`;
  db.run(
    `INSERT INTO fact_financial_statement
      (id, company_id, period_id, period_start, period_end, period_kind, fiscal_year, fiscal_period,
       fiscal_year_end, duration_days, account_id, concept_tag, dimensions_json, dimensions_hash,
       dimension_scope, is_consolidated, value, unit_code, unit_kind, currency, decimals,
       accounting_standard, fact_origin, derivation_json, source_id, reliability_grade,
       verification_state, filing_kind, filing_id, filing_url, filing_date, is_amendment,
       filing_sequence, is_active, revision_no, fetched_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'duration', ?, 'FY', '12-31', 365, ?, 'us-gaap:Revenues', '[]', ?,
       'consolidated', 1, ?, ?, 'monetary', ?, NULL, 'US_GAAP', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, 1, ?, ?)`,
    [
      id,
      opts.companyId,
      periodId,
      period.startDate,
      period.endDate,
      year,
      accountId,
      EMPTY_DIMENSIONS_HASH,
      opts.value,
      opts.unitCode ?? "usd",
      opts.currency ?? "USD",
      opts.factOrigin ?? "stated",
      opts.derivationJson ?? null,
      source.id,
      opts.grade ?? "A",
      opts.verificationState ?? "verified",
      opts.filingKind ?? "10-K",
      `fil_api_${seq}`,
      `https://www.sec.gov/Archives/edgar/data/320193/fil_api_${seq}.htm`,
      opts.filingDate ?? "2025-02-01",
      NOW,
      NOW,
    ],
  );
  return id;
}

beforeAll(async () => {
  for (const [userId, role, password] of [
    ["api-analyst", "analyst", testPassword("api-analyst-123")],
    ["api-viewer", "viewer", testPassword("api-viewer-123")],
    ["api-admin", "admin", testPassword("api-admin-123")],
  ] as const) {
    await createUser(db, { userId, role, password, createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("api-analyst", testPassword("api-analyst-123"));
  viewerCookie = await loginCookie("api-viewer", testPassword("api-viewer-123"));
  adminCookie = await loginCookie("api-admin", testPassword("api-admin-123"));
});

afterAll(() => {
  setOverseasFetchRunnerForTests(null);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const req = (
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
) =>
  nextRequest(path, {
    method: opts.method ?? "GET",
    headers: {
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.headers ?? {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });

const auditActions = (targetPrefix: string) =>
  db
    .query("SELECT action, actor_user_id, target FROM audit_log WHERE target LIKE ? ORDER BY rowid")
    .all(`${targetPrefix}%`) as Array<{
    action: string;
    actor_user_id: string;
    target: string;
  }>;

describe("auth / roles", () => {
  test("unauthenticated requests are 401; viewer read is 200, viewer write is 403", async () => {
    seedCompany("api_c_auth");
    expect((await req("/api/companies/api_c_auth/financial-sources")).status).toBe(401);
    expect((await req("/api/companies/api_c_auth/financial-sources", { cookie: viewerCookie })).status).toBe(200);
    expect(
      (
        await req("/api/companies/api_c_auth/financial-sources/resolve", {
          method: "POST",
          cookie: viewerCookie,
          body: { hints: { country_iso: "US" } },
        })
      ).status,
    ).toBe(403);
    expect((await req("/api/financial-source-registry", { cookie: viewerCookie })).status).toBe(200);
    expect((await req("/api/financial-source-registry")).status).toBe(401);
  });
});

describe("resolve / candidates / choose + idempotency + audit", () => {
  test("ambiguous resolve stores candidates + audit; candidates GET lists them; choose validates list", async () => {
    seedCompany("api_c_resolve");
    const body = {
      source_code: "sec_edgar",
      hints: { country_iso: "US", ticker: "EXPL", exchange: "NASDAQ" },
      candidates: [
        {
          name: "Example Inc.",
          identifierKind: "cik",
          identifierValue: "0000000011",
          ticker: "EXPL",
          exchange: "NASDAQ",
        },
        {
          name: "Example Corp.",
          identifierKind: "cik",
          identifierValue: "0000000022",
          ticker: "EXPL",
          exchange: "NASDAQ",
        },
      ],
    };
    const res = await req("/api/companies/api_c_resolve/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body,
    });
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      data: { link: { resolution_state: string; failure_code: string; candidates: unknown[] }; attempts: unknown[] };
    };
    expect(j.data.link.resolution_state).toBe("ambiguous");
    expect(j.data.link.failure_code).toBe("IDENTIFIER_AMBIGUOUS");
    expect(j.data.link.candidates.length).toBe(2);
    expect(j.data.attempts.length).toBeGreaterThan(0);
    expect(auditActions("api_c_resolve").map((a) => a.action)).toContain("FINANCIAL_SOURCE_RESOLUTION_ATTEMPT");

    const cand = await req("/api/companies/api_c_resolve/financial-sources/candidates?source_code=sec_edgar", {
      cookie: viewerCookie,
    });
    expect(cand.status).toBe(200);
    const cj = (await cand.json()) as {
      data: { candidates: Array<{ identifier_value: string }>; expires_at: string | null };
    };
    expect(cj.data.candidates.map((c) => c.identifier_value).sort()).toEqual(["0000000011", "0000000022"]);
    expect(cj.data.expires_at).toBeTruthy();
    expect(
      (await req("/api/companies/api_c_resolve/financial-sources/candidates", { cookie: viewerCookie })).status,
    ).toBe(400);

    const badChoose = await req("/api/companies/api_c_resolve/financial-sources/choose", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar", identifier_kind: "cik", identifier_value: "9999999999" },
    });
    expect(badChoose.status).toBe(422);
    expect(((await badChoose.json()) as { error: { code: string } }).error.code).toBe("CANDIDATE_NOT_LISTED");

    const choose = await req("/api/companies/api_c_resolve/financial-sources/choose", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar", identifier_kind: "cik", identifier_value: "0000000022" },
    });
    expect(choose.status).toBe(200);
    const chooseJ = (await choose.json()) as {
      data: { link: { resolution_state: string; resolution_path: string; resolved_by: string; resolved_at: string } };
    };
    expect(chooseJ.data.link).toMatchObject({
      resolution_state: "resolved",
      resolution_path: "human",
      resolved_by: "api-analyst",
    });
    expect(chooseJ.data.link.resolved_at).toBeTruthy();
    expect(auditActions("api_c_resolve").map((a) => a.action)).toContain("FINANCIAL_SOURCE_IDENTIFIER_CHOSEN");
    const link = db
      .query(
        "SELECT l.resolution_state, l.resolution_path, l.identifier_value FROM company_financial_source_link l WHERE l.company_id = ?",
      )
      .get("api_c_resolve") as { resolution_state: string; resolution_path: string; identifier_value: string };
    expect(link).toEqual({
      resolution_state: "resolved",
      resolution_path: "human",
      identifier_value: "0000000022",
    });
  });

  test("deterministic CIK resolution, candidates/choose, Idempotency-Key replay + conflict", async () => {
    seedCompany("api_c_idem");
    const body = { source_code: "sec_edgar", hints: { country_iso: "US", cik: "320193" } };
    const key = "resolve-key-aaaaaaaaaa";
    const first = await req("/api/companies/api_c_idem/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body,
      headers: { "Idempotency-Key": key },
    });
    expect(first.status).toBe(200);
    const firstJ = (await first.json()) as { data: { link: { resolution_state: string; identifier_value: string } } };
    expect(firstJ.data.link.resolution_state).toBe("resolved");
    expect(firstJ.data.link.identifier_value).toBe("0000320193");
    const attemptsAfterFirst = (
      db
        .query("SELECT COUNT(*) AS n FROM company_financial_source_resolution_attempt WHERE company_id = ?")
        .get("api_c_idem") as {
        n: number;
      }
    ).n;
    const second = await req("/api/companies/api_c_idem/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body,
      headers: { "Idempotency-Key": key },
    });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(firstJ);
    const attemptsAfterSecond = (
      db
        .query("SELECT COUNT(*) AS n FROM company_financial_source_resolution_attempt WHERE company_id = ?")
        .get("api_c_idem") as {
        n: number;
      }
    ).n;
    expect(attemptsAfterSecond).toBe(attemptsAfterFirst);

    const conflict = await req("/api/companies/api_c_idem/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body: { ...body, hints: { country_iso: "GB" } },
      headers: { "Idempotency-Key": key },
    });
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { error: { code: string } }).error.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  test("disabled source resolve -> SOURCE_NOT_ENABLED; no hints -> JURISDICTION_MISSING link", async () => {
    seedCompany("api_c_disabled", { countryIso: "GB" });
    const disabled = await req("/api/companies/api_c_disabled/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "companies_house", hints: { country_iso: "GB" } },
    });
    expect(disabled.status).toBe(422);
    expect(((await disabled.json()) as { error: { code: string } }).error.code).toBe("SOURCE_NOT_ENABLED");

    seedCompany("api_c_nohints");
    db.run("UPDATE md_company SET country_iso = NULL WHERE id = 'api_c_nohints'");
    const missing = await req("/api/companies/api_c_nohints/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body: {},
    });
    expect(missing.status).toBe(200);
    const mj = (await missing.json()) as { data: { link: { resolution_state: string; failure_code: string } } };
    expect(mj.data.link.resolution_state).toBe("unresolved");
    expect(mj.data.link.failure_code).toBe("JURISDICTION_MISSING");
  });
});

describe("fetch / failures + audit + 429 + pagination", () => {
  test("fetch unresolved -> 422; fetch success via test runner -> completed + audit; replay idempotent", async () => {
    seedCompany("api_c_fetch");
    // not resolved yet
    const unresolved = await req("/api/companies/api_c_fetch/financial-sources/fetch", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar" },
    });
    expect(unresolved.status).toBe(422);
    expect(((await unresolved.json()) as { error: { code: string } }).error.code).toBe("IDENTIFIER_NOT_FOUND");

    await req("/api/companies/api_c_fetch/financial-sources/resolve", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar", hints: { country_iso: "US", cik: "320194" } },
    });
    let calls = 0;
    setOverseasFetchRunnerForTests(async (input) => {
      calls += 1;
      const attemptId = recordFetchAttempt(db, {
        companyId: input.companyId,
        sourceId: lookupSourceByCode(db, input.sourceCode)!.id,
        resourceType: "companyfacts",
        resourceKey: input.cik,
        outcomeCode: "OK",
        factCount: 7,
        derivedCount: 2,
        requestCost: 2,
        actor: input.actor,
      });
      return {
        status: "completed",
        attemptId,
        outcomeCode: "OK",
        outcomeDetail: null,
        factCount: 7,
        derivedCount: 2,
        skippedCount: 0,
        unmappedCount: 0,
        reasonCounts: {},
        requestCost: 2,
        latestFilingDate: "2025-02-01",
        extraction: null,
      };
    });
    const key = "fetch-key-aaaaaaaaaa";
    const res = await req("/api/companies/api_c_fetch/financial-sources/fetch", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar" },
      headers: { "Idempotency-Key": key },
    });
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      data: { attempt_id: string; status: string; outcome_code: string; fact_count: number; derived_count: number };
    };
    expect(j.data).toMatchObject({ status: "completed", outcome_code: "OK", fact_count: 7, derived_count: 2 });
    expect(j.data.attempt_id).toBeTruthy();
    const actions = auditActions("api_c_fetch").map((a) => a.action);
    expect(actions).toContain("FINANCIAL_SOURCE_FETCH_STARTED");
    expect(actions).toContain("FINANCIAL_SOURCE_FETCH_COMPLETED");

    const again = await req("/api/companies/api_c_fetch/financial-sources/fetch", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar" },
      headers: { "Idempotency-Key": key },
    });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(j);
    expect(calls).toBe(1);

    // Budget exhausted -> 429 + Retry-After.
    setOverseasFetchRunnerForTests(async (input) => ({
      status: "failed",
      attemptId: recordFetchAttempt(db, {
        companyId: input.companyId,
        sourceId: lookupSourceByCode(db, input.sourceCode)!.id,
        resourceType: "companyconcept",
        resourceKey: input.cik,
        outcomeCode: "REQUEST_BUDGET_EXHAUSTED",
        actor: input.actor,
      }),
      outcomeCode: "REQUEST_BUDGET_EXHAUSTED",
      outcomeDetail: "budget",
      factCount: 0,
      derivedCount: 0,
      skippedCount: 0,
      unmappedCount: 0,
      reasonCounts: { REQUEST_BUDGET_EXHAUSTED: 1 },
      requestCost: 20,
      latestFilingDate: null,
      extraction: null,
    }));
    const budget = await req("/api/companies/api_c_fetch/financial-sources/fetch", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "sec_edgar" },
      headers: { "Idempotency-Key": "fetch-budget-key-12345" },
    });
    expect(budget.status).toBe(429);
    expect(budget.headers.get("retry-after")).toBe("60");

    const disabled = await req("/api/companies/api_c_fetch/financial-sources/fetch", {
      method: "POST",
      cookie: analystCookie,
      body: { source_code: "companies_house" },
    });
    expect(disabled.status).toBe(422);
    expect(((await disabled.json()) as { error: { code: string } }).error.code).toBe("SOURCE_NOT_ENABLED");
  });

  test("failures list filters and paginates with next_cursor", async () => {
    seedCompany("api_c_fail");
    const source = lookupSourceByCode(db, "sec_edgar")!;
    for (let i = 0; i < 5; i++) {
      recordFetchAttempt(db, {
        companyId: "api_c_fail",
        sourceId: source.id,
        resourceType: "companyfacts",
        resourceKey: "cik1",
        outcomeCode: i % 2 === 0 ? "FETCH_FAILED" : "FETCH_RATE_LIMITED",
        outcomeDetail: `attempt ${i}`,
        actor: "test",
        attemptedAt: `2026-12-15T00:0${i}:00.000Z`,
        createdAt: `2026-12-15T00:0${i}:00.000Z`,
      });
    }
    const p1 = await req("/api/companies/api_c_fail/financial-sources/failures?limit=2", { cookie: viewerCookie });
    expect(p1.status).toBe(200);
    const j1 = (await p1.json()) as {
      data: { items: Array<{ outcome_code: string; attempt_id: string }>; next_cursor: string | null };
      meta: { next_cursor: string | null };
    };
    expect(j1.data.items.length).toBe(2);
    expect(j1.data.next_cursor).toBeTruthy();
    expect(j1.meta.next_cursor).toBe(j1.data.next_cursor);
    const p2 = await req(
      `/api/companies/api_c_fail/financial-sources/failures?limit=2&cursor=${encodeURIComponent(j1.data.next_cursor!)}`,
      { cookie: viewerCookie },
    );
    const j2 = (await p2.json()) as { data: { items: Array<{ attempt_id: string }> } };
    expect(j2.data.items.length).toBe(2);
    expect(j2.data.items[0].attempt_id).not.toBe(j1.data.items[0].attempt_id);

    const filtered = await req("/api/companies/api_c_fail/financial-sources/failures?code=FETCH_FAILED&limit=50", {
      cookie: viewerCookie,
    });
    const fj = (await filtered.json()) as { data: { items: Array<{ outcome_code: string }> } };
    expect(fj.data.items.every((x) => x.outcome_code === "FETCH_FAILED")).toBe(true);
    expect(fj.data.items.length).toBe(3);
    expect(
      (await req("/api/companies/api_c_fail/financial-sources/failures?limit=500", { cookie: viewerCookie })).status,
    ).toBe(400);
    expect(
      (await req("/api/companies/api_c_fail/financial-sources/failures?code=NOPE", { cookie: viewerCookie })).status,
    ).toBe(400);
  });
});

describe("financials provenance endpoint", () => {
  test("returns ProvenanceFact fields + missing reasons + currency consistency, filters and pagination", async () => {
    seedCompany("api_c_fin");
    insertFact({
      companyId: "api_c_fin",
      accountIfrs: "ifrs-full_Revenue",
      value: 200_000_000,
      filingDate: "2025-02-01",
    });
    insertFact({
      companyId: "api_c_fin",
      accountIfrs: "ifrs-full_ProfitLossFromOperatingActivities",
      value: 40_000_000,
      factOrigin: "derived",
      derivationJson: JSON.stringify({
        formula: "annual - ytd_9m",
        op: "subtract",
        inputs: [],
        unit_code: "usd",
        currency: "USD",
      }),
    });
    // Excluded C + unverified rows must not appear as facts.
    insertFact({
      companyId: "api_c_fin",
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 10,
      sourceCode: "aggregator",
      grade: "C",
      verificationState: "unverified",
    });
    insertFact({
      companyId: "api_c_fin",
      accountIfrs: "ifrs-full_Assets",
      value: 99,
      verificationState: "unverified",
    });
    const res = await req("/api/companies/api_c_fin/financials", { cookie: viewerCookie });
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      data: {
        facts: Array<{
          accountCode: string;
          conceptTag: string;
          value: number;
          unitCode: string;
          unitScale: number;
          currency: string;
          accountingStandard: string;
          factOrigin: string;
          source: { code: string; displayName: string | null; tier: string; attribution: string };
          filing: { id: string; kind: string; url: string; date: string };
          reliabilityGrade: string;
          verificationState: string;
          stale: boolean;
        }>;
        missing: Array<{ account_code: string; reason_code: string | null }>;
        meta: { currency_consistency: { consistent: boolean; currencies: string[]; reason_code: string | null } };
      };
      meta: { currency_consistency: { consistent: boolean } };
    };
    expect(j.data.facts.map((f) => f.accountCode).sort()).toEqual([
      "ifrs-full_ProfitLossFromOperatingActivities",
      "ifrs-full_Revenue",
    ]);
    expect(j.data.facts.some((f) => f.accountCode === "ifrs-full_Assets")).toBe(false);
    const rev = j.data.facts.find((f) => f.accountCode === "ifrs-full_Revenue")!;
    expect(rev).toMatchObject({
      currency: "USD",
      unitCode: "usd",
      unitScale: 1,
      accountingStandard: "US_GAAP",
      factOrigin: "stated",
      reliabilityGrade: "A",
      verificationState: "verified",
    });
    expect(rev.source.code).toBe("sec_edgar");
    expect(rev.source.tier).toBe("A");
    expect(rev.source.attribution).toContain("SEC EDGAR");
    expect(rev.filing.date).toBe("2025-02-01");
    expect(rev.filing.url).toContain("sec.gov");
    expect(rev.filing.kind).toBe("10-K");
    expect(j.data.missing.some((m) => m.account_code === "ifrs-full_Equity")).toBe(true);
    expect(j.data.missing.every((m) => m.reason_code !== undefined)).toBe(true);
    expect(j.data.meta.currency_consistency).toEqual({ consistent: true, currencies: ["USD"], reason_code: null });
    expect(j.meta.currency_consistency.consistent).toBe(true);

    // include_derived=false excludes derived fact; account_code filter narrows.
    const statedOnly = await req("/api/companies/api_c_fin/financials?include_derived=false", { cookie: viewerCookie });
    const sj = (await statedOnly.json()) as { data: { facts: Array<{ factOrigin: string }> } };
    expect(sj.data.facts.every((f) => f.factOrigin === "stated")).toBe(true);
    const revenueOnly = await req("/api/companies/api_c_fin/financials?account_code=ifrs-full_Revenue", {
      cookie: viewerCookie,
    });
    const rj = (await revenueOnly.json()) as {
      data: { facts: Array<{ accountCode: string }>; missing: Array<{ account_code: string }> };
    };
    expect(rj.data.facts.map((f) => f.accountCode)).toEqual(["ifrs-full_Revenue"]);
    expect(rj.data.missing).toEqual([]);
    const limit1 = await req("/api/companies/api_c_fin/financials?limit=1", { cookie: viewerCookie });
    const lj = (await limit1.json()) as { data: { facts: unknown[]; meta: { next_cursor: string | null } } };
    expect(lj.data.facts.length).toBe(1);
    expect(lj.data.meta.next_cursor).toBeTruthy();

    // Currency mismatch across facts surfaces CURRENCY_MISMATCH.
    seedCompany("api_c_fin2");
    insertFact({
      companyId: "api_c_fin2",
      accountIfrs: "ifrs-full_Revenue",
      value: 100,
      currency: "USD",
      unitCode: "usd",
    });
    insertFact({
      companyId: "api_c_fin2",
      accountIfrs: "ifrs-full_ProfitLoss",
      value: 20,
      currency: "EUR",
      unitCode: "eur",
    });
    const mixed = await req("/api/companies/api_c_fin2/financials", { cookie: viewerCookie });
    const mj = (await mixed.json()) as {
      data: { meta: { currency_consistency: { consistent: boolean; reason_code: string } } };
    };
    expect(mj.data.meta.currency_consistency).toMatchObject({ consistent: false, reason_code: "CURRENCY_MISMATCH" });
  });

  test("project financial-analysis route includes overseas facts block + missing reason when none", async () => {
    seedCompany("api_c_proj_comp");
    insertFact({ companyId: "api_c_proj_comp", accountIfrs: "ifrs-full_Revenue", value: 5000 });
    const projectId = insertProject(db, null, "greenfield");
    addMember(db, projectId, "api-analyst", "lead");
    db.run("UPDATE md_project SET company_id = 'api_c_proj_comp' WHERE id = ?", [projectId]);
    const res = await req(`/api/projects/${projectId}/financial-analysis`, { cookie: analystCookie });
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      data: {
        overseas_financials: {
          available: boolean;
          facts: Array<{ accountCode: string; source: { code: string } }>;
          missing: Array<{ account_code: string }>;
          meta: { currency_consistency: { consistent: boolean } };
        };
      };
    };
    expect(j.data.overseas_financials.available).toBe(true);
    expect(j.data.overseas_financials.facts[0].accountCode).toBe("ifrs-full_Revenue");
    expect(j.data.overseas_financials.facts[0].source.code).toBe("sec_edgar");
    expect(j.data.overseas_financials.missing.length).toBeGreaterThan(0);
    expect(j.data.overseas_financials.meta.currency_consistency.consistent).toBe(true);
  });
});

describe("registry + PATCH company jurisdiction", () => {
  test("registry lists public fields, hides approval evidence ref", async () => {
    const res = await req("/api/financial-source-registry", { cookie: viewerCookie });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { data: { records: Array<Record<string, unknown>> } };
    const sec = j.data.records.find((r) => r.sourceCode === "sec_edgar")!;
    expect(sec).toMatchObject({ tier: "A", tierState: "enabled", approved: true });
    expect(sec.attributionText).toContain("SEC EDGAR");
    expect("approvalEvidenceRef" in sec).toBe(false);
    expect("approval_evidence_ref" in sec).toBe(false);
  });

  test("PATCH validates ISO codes, allows analyst/admin, audits COMPANY_JURISDICTION_UPDATED", async () => {
    seedCompany("api_c_patch");
    const viewer = await req("/api/companies/api_c_patch", {
      method: "PATCH",
      cookie: viewerCookie,
      body: { country_iso: "US" },
    });
    expect(viewer.status).toBe(403);

    for (const bad of ["us", "ZZ", "EU", "KOR"]) {
      const res = await req("/api/companies/api_c_patch", {
        method: "PATCH",
        cookie: analystCookie,
        body: { country_iso: bad },
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("INVALID_ISO_CODE");
    }
    const badListing = await req("/api/companies/api_c_patch", {
      method: "PATCH",
      cookie: analystCookie,
      body: { listing_jurisdictions: ["US", "ZZ"] },
    });
    expect(badListing.status).toBe(400);
    expect(((await badListing.json()) as { error: { code: string } }).error.code).toBe("INVALID_ISO_CODE");
    expect(db.query("SELECT country_iso FROM md_company WHERE id = 'api_c_patch'").get()).toEqual({
      country_iso: "US",
    });

    const okRes = await req("/api/companies/api_c_patch", {
      method: "PATCH",
      cookie: analystCookie,
      body: { country_iso: "IE", ticker: "exmp", exchange: "nyse", listing_jurisdictions: ["US", "IE"] },
    });
    expect(okRes.status).toBe(200);
    const oj = (await okRes.json()) as {
      data: {
        country_iso: string;
        ticker: string;
        exchange: string;
        listing_jurisdictions: string[];
        previous: { country_iso: string };
      };
    };
    expect(oj.data).toMatchObject({
      country_iso: "IE",
      ticker: "EXMP",
      exchange: "NYSE",
      listing_jurisdictions: ["US", "IE"],
      previous: { country_iso: "US" },
    });
    const row = db
      .query(
        "SELECT country_iso, ticker, exchange, listing_jurisdictions_json FROM md_company WHERE id = 'api_c_patch'",
      )
      .get() as { country_iso: string; ticker: string; exchange: string; listing_jurisdictions_json: string };
    expect(row).toEqual({
      country_iso: "IE",
      ticker: "EXMP",
      exchange: "NYSE",
      listing_jurisdictions_json: '["US","IE"]',
    });
    const audits = auditActions("api_c_patch");
    expect(audits.some((a) => a.action === "COMPANY_JURISDICTION_UPDATED")).toBe(true);
    const audit = audits.find((a) => a.action === "COMPANY_JURISDICTION_UPDATED")!;
    expect(audit.actor_user_id).toBe("api-analyst");
    expect(audit.target).toContain("US");
    expect(audit.target).toContain("IE");

    // Admin is explicitly allowed on this endpoint per §5.2.
    const adminRes = await req("/api/companies/api_c_patch", {
      method: "PATCH",
      cookie: adminCookie,
      body: { country_iso: "US" },
    });
    expect(adminRes.status).toBe(200);
  });
});
