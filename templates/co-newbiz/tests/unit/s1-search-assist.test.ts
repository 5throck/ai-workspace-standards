// @version 1.0.0
/**
 * WP5a — S1 user-assisted source acquisition library tests (design
 * 2026-12-15-s1-search-source-acquisition D-9/D-10/D-11, §5.3):
 *  - keyword/url validation (max 3, <=120 chars, control chars stripped, dedupe);
 *  - URL mode extraction + quote verification + prefill (no auto-save);
 *  - keywords mode search + provider diagnostics + bounded fetch/extraction;
 *  - quote_not_found / fx_rate_missing / scope_mismatch skip reasons;
 *  - rate limit, audit summary (no raw URL/keywords), warnings scrub;
 *  - memory LRU/TTL cache + web-research cache wiring behind env flag.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  checkSearchAssistRateLimit,
  resetSearchAssistRateLimitForTests,
  resetSearchAssistStateForTests,
  runSearchAssist,
  setSearchAssistClockForTests,
  setSearchAssistDepsForTests,
  validateSearchAssistBody,
  validateSearchAssistUrl,
  validateSearchKeywords,
} from "../../app/web-next/lib/s1-search-assist.ts";
import type { SourceFetchResult } from "../../app/web-next/lib/source-fetch.ts";
import { validateExternalReferenceInput } from "../../app/web-next/lib/market-calibration.ts";
import { MemoryLruTtlCache, searchCacheKey, searchResultCache } from "../../app/web-next/lib/s1-search-cache.ts";
import {
  resetWebResearchStateForTests,
  researchSourcesDetailed,
  setWebProvidersForTests,
  type ProviderOutcome,
  type SearchProvider,
  type WebSource,
} from "../../app/web-next/lib/web-research.ts";
import { setPlaywrightSearchOverrideForTests } from "../../app/web-next/lib/playwright-search.ts";

const NOW = "2026-12-15T00:00:00.000Z";
const QUOTE_DOMESTIC =
  "The domestic fuel cell market was valued at 12.5 billion USD in 2026 and is expected to grow 7% annually.";
const QUOTE_SECOND = "According to the industry report, the Korean hydrogen market reached 3.2 billion USD in 2026.";

function makeDb(): Database {
  const db = new Database(":memory:");
  db.run("CREATE TABLE md_industry (id TEXT PRIMARY KEY, name_ko TEXT, name_en TEXT, ksic_code TEXT)");
  db.run(
    "CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY, industry_id TEXT, market_geography TEXT, country_iso TEXT)",
  );
  db.run("CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT)");
  db.run(
    "INSERT INTO md_industry (id, name_ko, name_en, ksic_code) VALUES ('ind-1','수소 연료전지','fuel cell','311')",
  );
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, market_geography, country_iso) VALUES ('an-1','ind-1','domestic',NULL)",
  );
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, market_geography, country_iso) VALUES ('an-global','ind-1','global','us')",
  );
  return db;
}

function okFetch(url: string, text: string, over: Partial<SourceFetchResult> = {}): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "ok",
    httpStatus: 200,
    kind: "html",
    title: "Fuel cell market report",
    text,
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: text.length,
    untrusted: true,
    ...over,
  };
}

function failedFetch(url: string, reason: NonNullable<SourceFetchResult["reason"]>): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "failed",
    kind: "html",
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: 0,
    reason,
    untrusted: true,
  };
}

function auditRows(db: Database): Array<{ actor: string; action: string; target: string }> {
  return db
    .query("SELECT actor_user_id AS actor, action, target FROM audit_log ORDER BY created_at, id")
    .all() as Array<{ actor: string; action: string; target: string }>;
}

beforeEach(() => {
  resetSearchAssistStateForTests();
  resetWebResearchStateForTests();
  setWebProvidersForTests(null);
  setPlaywrightSearchOverrideForTests(null);
});

afterEach(() => {
  resetSearchAssistStateForTests();
  resetWebResearchStateForTests();
  setWebProvidersForTests(null);
  setPlaywrightSearchOverrideForTests(null);
  delete process.env.S1_SEARCH_CACHE_ENABLED;
});

describe("search assist validation", () => {
  test("keywords: strips control chars, collapses whitespace, dedupes, enforces max 3 and <=120 chars", () => {
    const ok = validateSearchKeywords(["  수소\u0000연료전지   시장  ", "수소 연료전지 시장", "두번째 keyword"]);
    expect(ok).toEqual({ ok: true, keywords: ["수소 연료전지 시장", "두번째 keyword"] });
    expect(validateSearchKeywords([])).toMatchObject({ ok: false });
    expect(validateSearchKeywords([])).toMatchObject({ code: "invalid_keywords" });
    expect(validateSearchKeywords([], { allowEmpty: true })).toEqual({ ok: true, keywords: [] });
    expect(validateSearchKeywords(["a", "b", "c", "d"])).toMatchObject({ ok: false });
    expect(validateSearchKeywords(["x".repeat(121)])).toMatchObject({ ok: false });
    expect(validateSearchKeywords(["ok", 123])).toMatchObject({ ok: false });
    expect(validateSearchKeywords("not-array")).toMatchObject({ ok: false });
    expect(validateSearchKeywords(["bad <<<delimiter>>>"])).toMatchObject({ ok: false });
  });

  test("url validation rejects non-http, credentials, disallowed ports and control chars", () => {
    expect(validateSearchAssistUrl("https://example.com/report.pdf")).toEqual({
      ok: true,
      url: "https://example.com/report.pdf",
    });
    for (const bad of [
      "",
      "ftp://example.com/a",
      "javascript:alert(1)",
      "https://user:pass@example.com/a",
      "https://example.com:8080/a",
      "https://example.com/a\nb",
    ]) {
      const res = validateSearchAssistUrl(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(400);
    }
    const long = validateSearchAssistUrl(`https://example.com/${"a".repeat(2100)}`);
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.status).toBe(422);
  });

  test("body validates mode shapes", () => {
    expect(validateSearchAssistBody({ mode: "url", url: "https://example.com/a" }).ok).toBe(true);
    expect(validateSearchAssistBody({ mode: "keywords", keywords: ["fuel cell"] }).ok).toBe(true);
    const missingMode = validateSearchAssistBody({});
    expect(missingMode).toMatchObject({ ok: false, status: 400, code: "invalid_request" });
    const badKeywords = validateSearchAssistBody({ mode: "keywords", keywords: ["a", "b", "c", "d"] });
    expect(badKeywords).toMatchObject({ ok: false, status: 422, code: "invalid_keywords" });
  });
});

describe("search assist URL mode (in-memory)", () => {
  test("extracts quote-verified prefill from user URL without saving anything", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) =>
        okFetch(url, `${QUOTE_DOMESTIC} Extra body text for verification. Published by Example Research.`),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote: QUOTE_DOMESTIC,
            size_b: 12.5,
            year: 2026,
            target_year: 2030,
            cagr: 0.07,
            market_geography: "domestic",
            market_geography_evidence: "domestic fuel cell market",
            publisher: "Example Research",
            published_at: "2026-11-01",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.candidates).toHaveLength(1);
    expect(res.data.candidates[0]).toMatchObject({
      url: "https://example.com/report",
      quote: QUOTE_DOMESTIC,
      quoteVerified: true,
    });
    expect(res.data.candidates[0].skipReason).toBeUndefined();
    expect(res.data.reference_prefill).toMatchObject({
      source_label: "Example Research",
      source_url: "https://example.com/report",
      market_geography: "domestic",
      base_year: 2026,
      base_size_b: 12.5,
      target_year: 2030,
      external_cagr_pct: 7,
      quote: QUOTE_DOMESTIC,
    });
    expect(res.data.reference_prefill.notes).toBeTruthy();
    expect(res.data.quotes).toEqual([{ url: "https://example.com/report", quote: QUOTE_DOMESTIC, verified: true }]);
    expect(res.data.warnings).toEqual([]);
    // audit exactly one summary row, no raw URL in target; no external-reference write exists in this db.
    const audits = auditRows(db);
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("market_sizing_analysis.search_assist");
    expect(audits[0].actor).toBe("analyst-1");
    expect(audits[0].target).not.toContain("https://example.com/report");
    expect(audits[0].target).toContain("an-1#search-assist:url:n1:");
  });

  test("SSRF-blocked URL returns 422 and records one attempted audit row", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) => failedFetch(url, "ssrf_blocked"),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://169.254.169.254/latest/meta-data" },
    });
    expect(res).toMatchObject({ status: 422, code: "ssrf_blocked" });
    expect(auditRows(db)).toHaveLength(1);
  });

  test("401/403 fetch failure returns inaccessible honestly (no bypass) and no prefill", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) => failedFetch(url, "inaccessible"),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/paywalled" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.candidates[0]).toMatchObject({
      url: "https://example.com/paywalled",
      quoteVerified: false,
      skipReason: "inaccessible",
    });
    expect(res.data.reference_prefill).toEqual({});
    expect(res.data.quotes).toEqual([]);
    expect(res.data.warnings).toContain("inaccessible");
  });

  test("unverified quote is rejected (quote_not_found) and does not populate prefill", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, "Completely different page text about shipping containers."),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote: "The domestic fuel cell market was valued at 99 billion USD.",
            size_b: 99,
            year: 2026,
            market_geography: "domestic",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.reference_prefill).toEqual({});
    expect(res.data.candidates[0].quoteVerified).toBe(false);
    expect(res.data.candidates[0].skipReason).toBe("quote_not_found");
    expect(res.data.quotes[0]).toMatchObject({ verified: false });
    expect(res.data.warnings).toContain("quote_not_found");
  });

  test("non-USD amount without fx rate is rejected with fx_rate_missing", async () => {
    const db = makeDb();
    const quote = "The domestic fuel cell market reached 500 billion won in 2026.";
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, quote),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote,
            value: 500,
            unit: "krw_b",
            currency: "KRW",
            year: 2026,
            market_geography: "domestic",
            market_geography_evidence: "domestic fuel cell market",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.reference_prefill).toEqual({});
    expect(res.data.candidates[0].skipReason).toBe("fx_rate_missing");
    expect(res.data.warnings).toContain("fx_rate_missing");
    expect(res.data.quotes[0].verified).toBe(true);
  });

  test("scope mismatch (global declaration on domestic analysis) is rejected", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, QUOTE_DOMESTIC),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote: QUOTE_DOMESTIC,
            size_b: 12.5,
            year: 2026,
            market_geography: "global",
            market_geography_evidence: "fuel cell market",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.reference_prefill).toEqual({});
    expect(res.data.candidates[0].skipReason).toBe("scope_mismatch");
    expect(res.data.warnings).toContain("scope_mismatch");
  });

  test("forward target_year beyond the +5 window is accepted (2025→2035) and prefill validates", async () => {
    const db = makeDb();
    const quote =
      "The global fuel cell market was valued at 21.4 billion USD in 2025 and is projected to reach 33.49 billion USD by 2035, growing at 4.6% annually.";
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, `${quote} Published by Example Research.`),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote,
            size_b: 21.4,
            year: 2025,
            target_year: 2035,
            cagr: 0.046,
            market_geography: "global",
            market_geography_evidence: "global fuel cell market",
            publisher: "Example Research",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-global",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.candidates[0].quoteVerified).toBe(true);
    expect(res.data.candidates[0].skipReason).toBeUndefined();
    expect(res.data.reference_prefill).toMatchObject({
      source_label: "Example Research",
      source_url: "https://example.com/report",
      market_geography: "global",
      base_year: 2025,
      base_size_b: 21.4,
      target_year: 2035,
      external_cagr_pct: 4.6,
    });
    expect(res.data.warnings).toEqual([]);
    const p = res.data.reference_prefill;
    expect(
      validateExternalReferenceInput({
        source_label: p.source_label,
        source_url: p.source_url,
        market_geography: p.market_geography,
        base_year: p.base_year,
        base_size_b: p.base_size_b,
        target_year: p.target_year,
        external_cagr_pct: p.external_cagr_pct,
        external_size_b: 33.49,
      }).ok,
    ).toBe(true);
  });

  test("base year outside the period window is still rejected (2020), while target_year bounds apply", async () => {
    const db = makeDb();
    const quote =
      "The global fuel cell market was valued at 8.1 billion USD in 2020 and is projected to reach 21.4 billion USD by 2030.";
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, quote),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote,
            size_b: 8.1,
            year: 2020,
            target_year: 2030,
            cagr: 0.1,
            market_geography: "global",
            market_geography_evidence: "global fuel cell market",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-global",
      userId: "analyst-1",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.reference_prefill).toEqual({});
    expect(res.data.candidates[0].skipReason).toBe("period_out_of_window");
    expect(res.data.warnings).toContain("period_out_of_window");

    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, quote),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report",
            quote,
            size_b: 21.4,
            year: 2026,
            target_year: 2051,
            cagr: 0.046,
            market_geography: "global",
            market_geography_evidence: "global fuel cell market",
          },
        ],
      }),
    });
    const bounded = await runSearchAssist(db, {
      analysisId: "an-global",
      userId: "analyst-2",
      body: { mode: "url", url: "https://example.com/report" },
    });
    expect(bounded.status).toBe(200);
    if (bounded.status !== 200) return;
    expect(bounded.data.reference_prefill).toEqual({});
    expect(bounded.data.candidates[0].skipReason).toBe("value_out_of_bounds");
    expect(bounded.data.warnings).toContain("value_out_of_bounds");
  });
});

describe("search assist keywords mode (in-memory)", () => {
  test("search + fetch + extract returns candidates/prefill and provider diagnostics", async () => {
    const db = makeDb();
    const sources: WebSource[] = [
      { title: "Report one", url: "https://example.com/one", snippet: QUOTE_DOMESTIC.slice(0, 120) },
      { title: "Report two", url: "https://example.org/two", snippet: QUOTE_SECOND.slice(0, 120) },
    ];
    const calls: string[] = [];
    setSearchAssistDepsForTests({
      research: async (queries, _limit, opts) => {
        calls.push(...queries);
        expect(opts.locale?.gl).toBe("kr");
        expect(opts.locale?.hl).toBe("ko");
        expect(opts.domainHints).toContain("kdi.re.kr");
        expect(opts.registryFallback?.domains.length).toBeGreaterThan(0);
        return {
          sources,
          quotaExceeded: true,
          providers: [
            { name: "tavily", status: "quota_exceeded", http: 432 },
            { name: "ddg", status: "ok", resultCount: 2 },
          ],
          queryDiags: queries.map((q) => ({
            query: q,
            origin: "extra_query",
            providers: [{ name: "ddg", status: "ok", resultCount: 2 }],
            status: "ok",
            resultCount: 2,
          })),
        };
      },
      fetch: async (url) =>
        okFetch(
          url,
          url.endsWith("/one") ? `${QUOTE_DOMESTIC} Additional details.` : `${QUOTE_SECOND} Additional details.`,
        ),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/one",
            quote: QUOTE_DOMESTIC,
            size_b: 12.5,
            year: 2026,
            cagr: 0.07,
            market_geography: "domestic",
            market_geography_evidence: "domestic fuel cell market",
            publisher: "Example Research",
          },
          {
            excerpt_index: 1,
            url: "https://example.org/two",
            quote: QUOTE_SECOND,
            size_b: 3.2,
            year: 2026,
            market_geography: "domestic",
            market_geography_evidence: "Korean hydrogen market",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "keywords", keywords: ["수소 연료전지", "fuel cell market"] },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(calls).toEqual(["수소 연료전지", "fuel cell market"]);
    expect(res.data.candidates).toHaveLength(2);
    expect(res.data.candidates.every((c) => c.quoteVerified)).toBe(true);
    expect(res.data.reference_prefill).toMatchObject({
      source_url: "https://example.com/one",
      market_geography: "domestic",
      base_size_b: 12.5,
      external_cagr_pct: 7,
    });
    expect(res.data.quotes).toHaveLength(2);
    expect(res.data.warnings).toContain("provider:tavily:quota_exceeded");
    expect(res.data.warnings).toContain("Tavily 쿼터 초과(432)");
    expect(auditRows(db)).toHaveLength(1);
    expect(auditRows(db)[0].target).not.toContain("수소");
    expect(auditRows(db)[0].target).toContain("keywords:n2:");
  });

  test("fetch failures and budget skips surface as warnings/candidate skipReason", async () => {
    const db = makeDb();
    const sources: WebSource[] = [
      { title: "Blocked", url: "https://example.com/robots", snippet: "s" },
      ...Array.from({ length: 7 }, (_, i) => ({
        title: `Extra ${i}`,
        url: `https://example.org/extra-${i}`,
        snippet: "snippet",
      })),
    ];
    setSearchAssistDepsForTests({
      research: async () => ({
        sources,
        quotaExceeded: false,
        providers: [{ name: "tavily", status: "ok", resultCount: sources.length }],
        queryDiags: [],
      }),
      fetch: async (url) => {
        if (url.includes("/robots")) return failedFetch(url, "robots_disallowed");
        return okFetch(url, QUOTE_DOMESTIC, { text: QUOTE_DOMESTIC });
      },
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.org/extra-0",
            quote: QUOTE_DOMESTIC,
            size_b: 12.5,
            year: 2026,
            market_geography: "domestic",
            market_geography_evidence: "domestic fuel cell market",
          },
        ],
      }),
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "keywords", keywords: ["fuel cell"] },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data.warnings).toContain("robots_disallowed");
    expect(res.data.warnings).toContain("budget_exhausted");
    expect(res.data.candidates.some((c) => c.skipReason === "robots_disallowed")).toBe(true);
    expect(res.data.candidates.some((c) => c.skipReason === "budget_exhausted")).toBe(true);
    // Budget constants: at most 6 fetch attempts processed, beyond that skipped.
    expect(res.data.candidates.length).toBe(8);
  });

  test("passes active external reference domain + registry hints to keyword research", async () => {
    const db = makeDb();
    db.run(
      "CREATE TABLE market_external_reference (id TEXT PRIMARY KEY, industry_id TEXT, version_no INTEGER, source_url TEXT, created_at TEXT)",
    );
    db.run(
      "INSERT INTO market_external_reference (id, industry_id, version_no, source_url, created_at) VALUES ('ref-1','ind-1',1,'https://www.gminsights.com/report/rail','2026-12-15T00:00:00Z')",
    );
    let capturedDomainHints: string[] | undefined;
    let capturedFallback: { domains: string[]; baseQuery?: string } | undefined;
    setSearchAssistDepsForTests({
      research: async (_queries, _limit, opts) => {
        capturedDomainHints = opts.domainHints;
        capturedFallback = opts.registryFallback;
        return {
          sources: [],
          quotaExceeded: false,
          providers: [{ name: "tavily", status: "empty", resultCount: 0 }],
          queryDiags: [],
        };
      },
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-hint",
      body: { mode: "keywords", keywords: ["rail signaling"] },
    });
    expect(res.status).toBe(200);
    expect(capturedDomainHints?.[0]).toBe("gminsights.com");
    expect(capturedDomainHints).toContain("kdi.re.kr");
    expect(capturedFallback?.domains.length).toBeGreaterThan(0);
    expect(capturedFallback?.baseQuery).toBe("rail signaling");
  });

  test("keywords mode falls back to registry Playwright when search providers return empty", async () => {
    const db = makeDb();
    const quote = "The global fuel cell market was valued at 21.4 billion USD in 2026 and is growing.";
    const fallbackSource: WebSource = {
      title: "Global Market Insights fuel cell report",
      url: "https://www.gminsights.com/industry-analysis/fuel-cell-market",
      snippet: quote.slice(0, 120),
    };
    setWebProvidersForTests([
      {
        name: "tavily",
        unavailable: () => null,
        search: async (): Promise<ProviderOutcome> => ({ sources: [], status: "empty" }),
      },
    ]);
    setPlaywrightSearchOverrideForTests([fallbackSource]);
    const prevKey = process.env.TAVILY_API_KEY;
    process.env.TAVILY_API_KEY = "test";
    try {
      setSearchAssistDepsForTests({
        fetch: async (url) => okFetch(url, `${quote} Additional context for verification.`),
        askExtract: async () => ({
          items: [
            {
              excerpt_index: 0,
              url: fallbackSource.url,
              quote,
              size_b: 21.4,
              year: 2026,
              market_geography: "global",
              market_geography_evidence: "global fuel cell market",
              publisher: "Global Market Insights",
            },
          ],
        }),
      });
      const res = await runSearchAssist(db, {
        analysisId: "an-global",
        userId: "analyst-fallback",
        body: { mode: "keywords", keywords: ["fuel cell market"] },
      });
      expect(res.status).toBe(200);
      if (res.status !== 200) return;
      expect(res.data.candidates).toHaveLength(1);
      expect(res.data.candidates[0]).toMatchObject({
        url: fallbackSource.url,
        quoteVerified: true,
      });
      expect(res.data.reference_prefill.source_url).toBe(fallbackSource.url);
      expect(res.data.reference_prefill.base_size_b).toBe(21.4);
    } finally {
      if (prevKey === undefined) delete process.env.TAVILY_API_KEY;
      else process.env.TAVILY_API_KEY = prevKey;
      setPlaywrightSearchOverrideForTests(null);
    }
  });

  test("no provider diagnostics when providers are configured but empty results", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      research: async () => ({
        sources: [],
        quotaExceeded: false,
        providers: [{ name: "tavily", status: "empty", resultCount: 0 }],
        queryDiags: [],
      }),
      fetch: async () => {
        throw new Error("should not fetch with no sources");
      },
    });
    const res = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "analyst-1",
      body: { mode: "keywords", keywords: ["nothing"] },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.data).toEqual({
      candidates: [],
      reference_prefill: {},
      quotes: [],
      warnings: ["provider:tavily:empty"],
    });
  });
});

describe("search assist rate limiting", () => {
  test("allows 10 requests per window per user, then 429; resets after window", () => {
    resetSearchAssistRateLimitForTests();
    let now = 1_000_000;
    setSearchAssistClockForTests(() => now);
    for (let i = 0; i < 10; i++) {
      expect(checkSearchAssistRateLimit("user-a", now)).toEqual({ allowed: true });
    }
    const blocked = checkSearchAssistRateLimit("user-a", now);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // other user is independent
    expect(checkSearchAssistRateLimit("user-b", now)).toEqual({ allowed: true });
    now += 60_000;
    expect(checkSearchAssistRateLimit("user-a", now)).toEqual({ allowed: true });
  });

  test("handler returns 429 after exceeding limit (audit still recorded once)", async () => {
    const db = makeDb();
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, QUOTE_DOMESTIC),
      askExtract: async () => ({ items: [] }),
    });
    setSearchAssistClockForTests(() => 500_000);
    for (let i = 0; i < 10; i++) {
      const res = await runSearchAssist(db, {
        analysisId: "an-1",
        userId: "rate-user",
        body: { mode: "url", url: `https://example.com/${i}` },
      });
      expect(res.status).toBe(200);
    }
    const blocked = await runSearchAssist(db, {
      analysisId: "an-1",
      userId: "rate-user",
      body: { mode: "url", url: "https://example.com/11" },
    });
    expect(blocked).toMatchObject({ status: 429, code: "rate_limited" });
    expect(auditRows(db)).toHaveLength(11);
  });
});

describe("search cache (memory LRU + TTL)", () => {
  test("LRU eviction, TTL expiry and success-only key composition", () => {
    let now = 0;
    const cache = new MemoryLruTtlCache<{ n: number }>({ maxEntries: 2, ttlMs: 1000, now: () => now });
    cache.set("a", { n: 1 });
    cache.set("b", { n: 2 });
    expect(cache.get("a")).toEqual({ n: 1 }); // "a" becomes MRU
    cache.set("c", { n: 3 }); // evicts "b"
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toEqual({ n: 1 });
    now = 1000;
    expect(cache.get("a")).toBeUndefined(); // expired
    expect(cache.size).toBe(0);
    expect(new MemoryLruTtlCache({ now: () => 0 }).size).toBe(0);
  });

  test("searchCacheKey uses query, gl, hl and provider", () => {
    const a = searchCacheKey("fuel cell", "kr", "ko", "tavily");
    expect(a).toBe(searchCacheKey(" fuel cell ", "kr", "ko", "tavily"));
    expect(a).not.toBe(searchCacheKey("fuel cell", "us", "en", "tavily"));
    expect(a).not.toBe(searchCacheKey("fuel cell", "kr", "ko", "brave"));
  });

  test("web-research caches successful results only when S1_SEARCH_CACHE_ENABLED=true", async () => {
    process.env.S1_SEARCH_CACHE_ENABLED = "true";
    resetWebResearchStateForTests();
    searchResultCache.set("stale", { sources: [] });
    let calls = 0;
    const provider: SearchProvider = {
      name: "tavily",
      unavailable: () => null,
      search: async (): Promise<ProviderOutcome> => {
        calls++;
        if (calls === 1) return { sources: [], status: "empty" };
        return { sources: [{ title: "A", url: "https://example.com/a", snippet: "s" }], status: "ok" };
      },
    };
    setWebProvidersForTests([provider]);
    const fail1 = await researchSourcesDetailed(["q"], 5, { locale: undefined });
    expect(fail1.sources).toEqual([]);
    expect(calls).toBe(1);
    const ok1 = await researchSourcesDetailed(["q"], 5);
    expect(ok1.sources).toHaveLength(1);
    expect(calls).toBe(2); // failure was not cached
    const ok2 = await researchSourcesDetailed(["q"], 5);
    expect(ok2.sources).toHaveLength(1);
    expect(calls).toBe(2); // success served from cache
    // different locale is a different cache key
    const ok3 = await researchSourcesDetailed(["q"], 5, {
      locale: {
        gl: "us",
        hl: "en",
        acceptLanguage: "en-US,en;q=0.9",
        playwrightLocale: "en-US",
        queryLanguage: "en",
      },
    });
    expect(ok3.sources).toHaveLength(1);
    expect(calls).toBe(3);
    // flag off means no caching (existing behavior)
    delete process.env.S1_SEARCH_CACHE_ENABLED;
    resetWebResearchStateForTests();
    setWebProvidersForTests([provider]);
    calls = 0;
    await researchSourcesDetailed(["q"], 5);
    await researchSourcesDetailed(["q"], 5);
    expect(calls).toBe(2);
  });
});
