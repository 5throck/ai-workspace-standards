// @version 1.0.0
/**
 * S1 search pipeline integration — WP4a (design 2026-12-15-s1-search-source-acquisition
 * D-1/D-2/D-3/D-10/D-14/D-16/D-17, §4.1):
 *  - global locale us/en + English queries (no Korean/2025 hardcoding) and country fallback;
 *  - domestic Korean queries incl. report/broker patterns and KSIC aliases;
 *  - anchor multi-round retry loop within budget, early stop, all-providers-unavailable stop,
 *    candidate cap skips, LLM query expansion digit guard + single call per stage;
 *  - failure detail_json.search shape with search_run_id + failure_causes;
 *  - stable catalog purposes + detail metadata + analysis/context attribution across LLM calls.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type * as wrT from "../../app/web-next/lib/web-research.ts";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-search-pipeline-rounds.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const ENV_KEYS = [
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "CHROME_PATH",
  "S1_SEARCH_LLM_EXPANSION_ENABLED",
  "S1_TAVILY_ADVANCED_ENABLED",
  "S1_SEARCH_MAX_ROUNDS",
] as const;
const ENV_ORIGINALS = ENV_KEYS.map((k) => [k, process.env[k]] as const);
process.env.TAVILY_API_KEY = "testkey";
process.env.WEB_SEARCH_DDG_ENABLED = "false";
delete process.env.BRAVE_SEARCH_API_KEY;
delete process.env.SERPER_API_KEY;
delete process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
delete process.env.CHROME_PATH;
delete process.env.S1_SEARCH_LLM_EXPANSION_ENABLED;
delete process.env.S1_TAVILY_ADVANCED_ENABLED;
delete process.env.S1_SEARCH_MAX_ROUNDS;

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const EXPANSION_MARKER = "search-query expansion assistant";

interface CapturedAgentCall {
  agent: {
    key: string;
    purpose: string;
    contextType?: string;
    contextId?: string;
    detail?: Record<string, unknown>;
  };
  maxTokens?: number;
  text: string;
}

const llmStub: {
  armed: boolean;
  expansionResponse: string | null;
  extractionItems: Array<Record<string, unknown>>;
  calls: CapturedAgentCall[];
  onCall?: () => void;
} = {
  armed: false,
  expansionResponse: null,
  extractionItems: [],
  calls: [],
};

const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
function healthyCompletion(): Record<string, unknown> {
  return {
    position: "midstream",
    note: "스텁 — 가치사슬 위치 고정",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [],
    regions: REGION_CODES.map((code, i) => ({
      code,
      weight: [30, 20, 18, 14, 10, 8][i],
      mix: { seg_a: 55 - i * 3, seg_b: 45 + i * 3 },
      adjustment: "테스트 배분 근거 문장입니다",
    })),
    cagr: Object.fromEntries(REGION_CODES.map((r, i) => [r, { seg_a: 0.04 + i * 0.01, seg_b: 0.06 + i * 0.008 }])),
    overrides: [],
  };
}

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => (llmStub.armed ? true : realIsLlmConfigured()),
  completeOrFallback: (
    messages: unknown,
    fallback: unknown,
    opts?: { maxTokens?: number; agent?: CapturedAgentCall["agent"] },
  ) => {
    if (!llmStub.armed) {
      return realCompleteOrFallback(
        messages as Parameters<typeof realCompleteOrFallback>[0],
        fallback as Parameters<typeof realCompleteOrFallback>[1],
        opts as Parameters<typeof realCompleteOrFallback>[2],
      );
    }
    const text = JSON.stringify(messages);
    if (opts?.agent) {
      llmStub.calls.push({
        agent: opts.agent,
        maxTokens: opts.maxTokens,
        text,
      });
    }
    llmStub.onCall?.();
    if (text.includes(EXPANSION_MARKER) || opts?.agent?.purpose === "S1 데이터 출처 검색 — 질의 확장") {
      return Promise.resolve({
        source: "llm" as const,
        text: llmStub.expansionResponse ?? JSON.stringify({ queries: [] }),
      });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items: llmStub.extractionItems }) });
    }
    if (opts?.maxTokens === 400) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    }
    return Promise.resolve({
      source: "llm" as const,
      text: JSON.stringify(healthyCompletion()),
    });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const wr = await import("../../app/web-next/lib/web-research.ts");
const ps = await import("../../app/web-next/lib/playwright-search.ts");
const pipeline = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { PROMPTS } = await import("../../app/web-next/lib/prompts.generated.ts");
const activeRuns = await import("../../app/web-next/lib/market-sizing-active-runs.ts");

const NOW = new Date().toISOString();
const realNow = Date.now;

interface SearchCall {
  query: string;
  locale: wrT.SearchLocaleProfile | undefined;
  maxResults: number;
  tavilyAdvanced?: boolean;
  domainHints?: string[];
}

let searchCalls: SearchCall[] = [];

function fakeProvider(
  name: wrT.ProviderName,
  handler: (
    query: string,
    maxResults: number,
    locale?: wrT.SearchLocaleProfile,
    callOpts?: wrT.SearchProviderCallOptions,
  ) => Promise<wrT.ProviderOutcome>,
  searchManyHandler?: (
    queries: string[],
    maxResults: number,
    locale?: wrT.SearchLocaleProfile,
  ) => Promise<wrT.ProviderOutcome>,
): wrT.SearchProvider {
  return {
    name,
    unavailable: () => null,
    search: async (query, maxResults, locale, callOpts) => {
      searchCalls.push({
        query,
        locale,
        maxResults,
        tavilyAdvanced: callOpts?.tavilyAdvanced === true,
        ...(callOpts?.domainHints ? { domainHints: callOpts.domainHints } : {}),
      });
      return handler(query, maxResults, locale, callOpts);
    },
    ...(searchManyHandler
      ? {
          searchMany: async (queries: string[], maxResults: number, locale?: wrT.SearchLocaleProfile) => {
            for (const query of queries) searchCalls.push({ query, locale, maxResults });
            return searchManyHandler(queries, maxResults, locale);
          },
        }
      : {}),
  };
}

function insertIndustry(nameKo: string, nameEn: string, ksicCode: string | null = `K${ulid().slice(-6)}`): string {
  const id = `ind-${ulid()}`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    id,
    ksicCode,
    nameKo,
    nameEn,
    NOW,
  ]);
  return id;
}

function insertAnalysis(
  industryId: string,
  opts: { geography: "domestic" | "global"; countryIso?: string | null },
): string {
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, country_iso) VALUES (?,?,?,?,?,?,?)",
    [aid, industryId, "in_progress", "test", NOW, opts.geography, opts.countryIso ?? null],
  );
  return aid;
}

const failureDetailOf = (analysisId: string): Record<string, unknown> => {
  const row = db
    .query(
      "SELECT code, detail_json FROM market_sizing_run_failure WHERE analysis_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .get(analysisId) as { code: string; detail_json: string } | null;
  if (!row) throw new Error("expected a failure row");
  return JSON.parse(row.detail_json) as Record<string, unknown>;
};

beforeEach(() => {
  globalThis.Date.now = realNow;
  llmStub.armed = true;
  llmStub.expansionResponse = JSON.stringify({ queries: [] });
  llmStub.extractionItems = [];
  llmStub.calls = [];
  llmStub.onCall = undefined;
  activeRuns.clearActiveRunsForTests();
  searchCalls = [];
  pipeline.resetQuantSearchQueryCountForTests();
  wr.setWebResearchOverrideForTests(null);
  wr.setWebProvidersForTests(null);
  ps.setPlaywrightSearchOverrideForTests(null);
  pipeline.setSourceAcquisitionDepsForTests(null);
  wr.resetWebResearchStateForTests();
  delete process.env.S1_SEARCH_LLM_EXPANSION_ENABLED;
  delete process.env.S1_TAVILY_ADVANCED_ENABLED;
  delete process.env.S1_SEARCH_MAX_ROUNDS;
});

afterEach(() => {
  globalThis.Date.now = realNow;
  llmStub.armed = false;
  llmStub.onCall = undefined;
  activeRuns.clearActiveRunsForTests();
  wr.setWebProvidersForTests(null);
  ps.setPlaywrightSearchOverrideForTests(null);
  pipeline.setSourceAcquisitionDepsForTests(null);
  wr.resetWebResearchStateForTests();
  wr.setWebResearchOverrideForTests(null);
});

afterAll(() => {
  globalThis.Date.now = realNow;
  llmStub.armed = false;
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  resetDb();
  for (const [k, v] of ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      void attempt;
    }
  }
});

describe("S1 search pipeline — locale + deterministic/expanded query routing", () => {
  test("global analysis uses us/en locale and English queries with no Korean or 2025 hardcoding", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    const industryId = insertIndustry("조선", "shipbuilding", "311");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);

    expect(searchCalls.length).toBeGreaterThan(0);
    for (const call of searchCalls) {
      expect(call.locale?.gl).toBe("us");
      expect(call.locale?.hl).toBe("en");
      expect(call.locale?.queryLanguage).toBe("en");
      expect(call.locale?.playwrightLocale).toBe("en-US");
      expect(call.locale?.acceptLanguage).toBe("en-US,en;q=0.9");
      expect(call.query).not.toMatch(/[가-힣]/);
      expect(call.query).not.toContain("2025");
    }
    const queries = searchCalls.map((c) => c.query);
    expect(queries.some((q) => q.includes("shipbuilding") && q.includes("market size 2026"))).toBe(true);
    expect(queries.some((q) => q.includes("market research report PDF"))).toBe(true);

    const detail = failureDetailOf(aid);
    const search = detail.search as Record<string, unknown>;
    expect(search).toBeDefined();
    expect(search.analysis_id).toBe(aid);
    expect(typeof search.search_run_id).toBe("string");
    expect((search.search_run_id as string).length).toBeGreaterThanOrEqual(20);
    expect(search.stage).toBe("anchor");
    expect(search.geography).toBe("global");
    expect(search.locale).toEqual({ gl: "us", hl: "en", locale_fallback: false });
    expect(typeof search.started_at).toBe("string");
    expect(typeof search.finished_at).toBe("string");
    const rounds = search.rounds as Array<Record<string, unknown>>;
    expect(rounds.length).toBe(3);
    expect(rounds[0].round).toBe(1);
    const roundQueries = rounds.flatMap(
      (r) =>
        r.queries as Array<{
          query: string;
          origin: string;
          family?: string;
          providers: unknown[];
          resultCount: number;
        }>,
    );
    expect(roundQueries.length).toBeLessThanOrEqual(8);
    expect(roundQueries.some((q) => q.origin === "template")).toBe(true);
    expect(roundQueries[0].providers).toBeDefined();
    expect(Array.isArray(roundQueries[0].providers)).toBe(true);
    expect(roundQueries[0].resultCount).toBe(0);
    const totals = search.totals as Record<string, number>;
    expect(totals.queries).toBe(roundQueries.length);
    expect(totals.llmExpansionCalls).toBe(1);
    expect(Array.isArray(search.candidates)).toBe(true);
    expect(Array.isArray(search.failure_causes)).toBe(true);
    // existing data_source_required detail fields are preserved
    expect(detail.geography).toBe("global");
    expect(detail.reason).toBe("no_external_source");
    expect(Array.isArray(detail.requiredMaterials)).toBe(true);
  });

  test("Korean-only industry name global queries keep the Korean name and never emit generic market-market queries", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    const industryId = insertIndustry("철도 신호 시스템", "철도 신호 시스템");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);

    expect(searchCalls.length).toBeGreaterThan(0);
    for (const call of searchCalls) {
      expect(call.locale?.hl).toBe("en");
      expect(call.query).toContain("철도 신호 시스템");
      expect(call.query).not.toMatch(/(^|\s)market\s+market(\s|$)/i);
    }
    const queries = searchCalls.map((c) => c.query);
    expect(queries).toContain("철도 신호 시스템 market size 2026");
    expect(queries.some((q) => q.includes("global market size billion USD 2026"))).toBe(true);
  });

  test("recorded user reference (2025→2035 GM Insights style) is selected primary without data_source_required", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    const industryId = insertIndustry("철도 신호 시스템", "철도 신호 시스템");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
    db.run(
      `INSERT INTO market_external_reference
        (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b,
         captured_from, created_by, created_at, market_geography, base_year, base_size_b)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        `mer-${ulid()}`,
        industryId,
        1,
        "GM Insights",
        "https://www.gminsights.com/ko/industry-analysis/railway-signaling-system-market",
        2035,
        4.6,
        33.49,
        "user",
        "test",
        NOW,
        "global",
        2025,
        21.4,
      ],
    );

    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const version = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string } | undefined;
    expect(version).toBeDefined();
    if (!version) return;
    const payload = JSON.parse(version.payload) as {
      matrix?: { primarySource?: { label?: string; origin?: string } };
    };
    expect(payload.matrix?.primarySource?.label).toBe("GM Insights");
    expect(payload.matrix?.primarySource?.origin).toBe("recorded_reference");
    const failures = db.query("SELECT COUNT(*) AS n FROM market_sizing_run_failure WHERE analysis_id = ?").get(aid) as {
      n: number;
    };
    expect(failures.n).toBe(0);
  });

  test("unrecognized countryIso records locale_fallback in failure diagnostics", async () => {
    const quota = fakeProvider("tavily", async () => ({ sources: [], status: "quota_exceeded", http: 432 }));
    wr.setWebProvidersForTests([quota]);
    const industryId = insertIndustry("연료전지", "fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "zz" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    expect(search.locale).toEqual({ gl: "us", hl: "en", locale_fallback: true });
    expect(searchCalls.every((c) => c.locale?.gl === "us" && c.locale?.hl === "en")).toBe(true);
  });

  test("domestic analysis uses kr/ko locale, Korean report/research queries and KSIC aliases", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    const industryId = insertIndustry("2차전지 제조", "battery manufacturing", "28202");
    const aid = insertAnalysis(industryId, { geography: "domestic" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);

    expect(searchCalls.length).toBeGreaterThan(0);
    for (const call of searchCalls) {
      expect(call.locale?.gl).toBe("kr");
      expect(call.locale?.hl).toBe("ko");
      expect(call.locale?.queryLanguage).toBe("ko");
      expect(call.locale?.playwrightLocale).toBe("ko-KR");
    }
    const queries = searchCalls.map((c) => c.query);
    expect(queries.some((q) => q.includes("2차전지 제조") && q.includes("국내 시장 규모 2026"))).toBe(true);
    expect(queries.some((q) => q.includes("산업 전망 보고서 PDF"))).toBe(true);
    // broker/research report pattern (round 2) and domain targeting
    expect(queries.some((q) => q.includes("증권사 리포트") || q.includes("애널리스트 보고서"))).toBe(true);
    expect(queries.some((q) => q.startsWith("site:") || q.includes("산업분석 보고서"))).toBe(true);
    // KSIC alias variants from ksic-aliases.json (max 6, no terms equal to the industry name)
    const aliases = pipeline.loadKsicAliasesForIndustry("28202", "2차전지 제조", "battery manufacturing");
    expect(aliases.length).toBeGreaterThan(0);
    expect(aliases.length).toBeLessThanOrEqual(6);
    expect(aliases).toContain("배터리");
    expect(aliases).not.toContain("2차전지 제조");
    expect(queries.some((q) => aliases.some((a) => q.includes(a)))).toBe(true);

    const search = failureDetailOf(aid).search as Record<string, unknown>;
    expect(search.locale).toEqual({ gl: "kr", hl: "ko", locale_fallback: false });
    const rounds = search.rounds as Array<{ queries: Array<{ origin: string; family?: string }> }>;
    const families = rounds.flatMap((r) => r.queries.map((q) => q.family ?? ""));
    expect(families).toContain("broker_report");
    expect(families).toContain("domain_target");
    expect(families).toContain("alias_variant");
  });
});

describe("S1 search pipeline — multi-round retry, stop conditions, expansion guard and caps", () => {
  test("empty results retry through rounds 2 and 3 within the per-stage query budget", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    expect(activeRuns.isActiveRun(aid)).toBe(false);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ round: number; queries: unknown[]; groundedCount: number }>;
    expect(rounds.map((r) => r.round)).toEqual([1, 2, 3]);
    expect(rounds[0].queries.length).toBe(3);
    expect(rounds[1].queries.length).toBe(4);
    expect(rounds[2].queries.length).toBe(1);
    for (const r of rounds) expect(r.groundedCount).toBe(0);
    expect((search.totals as Record<string, number>).queries).toBe(8);
    const diagnosticQueries = rounds.flatMap((r) => (r.queries as Array<{ query: string }>).map((q) => q.query));
    expect(diagnosticQueries.length).toBe(8);
    const calledQueries = new Set(searchCalls.map((c) => c.query));
    for (const q of diagnosticQueries) expect(calledQueries.has(q)).toBe(true);
    // all executed queries are unique across rounds
    const executed = diagnosticQueries.map((q) => q.toLowerCase());
    expect(new Set(executed).size).toBe(executed.length);
    expect(diagnosticQueries.length).toBeLessThanOrEqual(8);
  });

  test("all providers unavailable stops after round 1 with provider failure_causes", async () => {
    const quota = fakeProvider("tavily", async () => ({ sources: [], status: "quota_exceeded", http: 432 }));
    wr.setWebProvidersForTests([quota]);
    const industryId = insertIndustry("로봇", "robotics");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    expect((search.rounds as unknown[]).length).toBe(1);
    expect((search.totals as Record<string, number>).queries).toBe(3);
    expect((search.failure_causes as string[]).join(" ")).toContain("Tavily 쿼터 초과(432)");
    const providers = (search.rounds as Array<{ queries: Array<{ providers: Array<Record<string, unknown>> }> }>)[0]
      .queries[0].providers;
    expect(providers[0]).toMatchObject({ name: "tavily", status: "quota_exceeded", http: 432 });
    // expansion must not run when round 1 already proved all providers unavailable
    expect((search.totals as Record<string, number>).llmExpansionCalls).toBe(0);
  });

  test("early stop when round 1 yields a grounded in-scope item with size_b/year", async () => {
    const source = {
      title: "hydrogen fuel cell market report 2026",
      url: "https://example.com/h2-report",
      snippet: "hydrogen fuel cell market size 12B USD 2026 CAGR 8.0%",
    };
    const provider = fakeProvider("tavily", async () => ({ sources: [source], status: "ok" }));
    wr.setWebProvidersForTests([provider]);
    llmStub.extractionItems = [
      {
        excerpt_index: 0,
        url: source.url,
        source_label: "Example Report",
        size_b: 12,
        year: 2026,
        cagr: 0.08,
        source_type: "trade_association",
        market_geography: "global",
        market_geography_evidence: "global market size",
      },
    ];
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
    let activeDuringRun = false;
    llmStub.onCall = () => {
      if (activeRuns.isActiveRun(aid)) activeDuringRun = true;
    };

    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(activeDuringRun).toBe(true);
    expect(activeRuns.isActiveRun(aid)).toBe(false);
    // Round 1 anchor fired 3 queries; no round-2 report pattern and no expansion call.
    const queries = searchCalls.map((c) => c.query);
    expect(queries.filter((q) => q.includes("sell-side industry report market size")).length).toBe(0);
    expect(queries.filter((q) => q.includes("research institute") || q.includes("증권사 리포트")).length).toBe(0);
    const expansionCalls = llmStub.calls.filter((c) => c.agent.purpose === "S1 데이터 출처 검색 — 질의 확장");
    expect(expansionCalls.length).toBe(0);
    const extractionCalls = llmStub.calls.filter((c) => c.text.includes(EXTRACTION_MARKER));
    expect(extractionCalls.length).toBeGreaterThanOrEqual(1);
    expect(extractionCalls[0].agent.detail?.round).toBe(1);
  });

  test("LLM query expansion is called once per stage, digit-bearing/invalid queries are ignored, valid ones used", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    llmStub.expansionResponse = JSON.stringify({
      queries: [
        "hydrogen fuel cell 2026 outlook", // digit-bearing -> dropped
        "hydrogen fuel cell industry outlook report", // valid
        "hydrogen fuel cell research institute report", // valid
        "hydrogen fuel cell industry outlook report", // duplicate -> dropped
        123, // non-string -> dropped
      ],
    });
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const queries = searchCalls.map((c) => c.query);
    expect(queries.some((q) => q === "hydrogen fuel cell industry outlook report")).toBe(true);
    expect(queries.some((q) => q === "hydrogen fuel cell research institute report")).toBe(true);
    expect(queries.some((q) => q.includes("2026 outlook"))).toBe(false);
    expect(queries.filter((q) => q === "hydrogen fuel cell industry outlook report").length).toBe(1);
    const expansionCalls = llmStub.calls.filter((c) => c.agent.purpose === "S1 데이터 출처 검색 — 질의 확장");
    expect(expansionCalls.length).toBe(1);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    expect((search.totals as Record<string, number>).llmExpansionCalls).toBe(1);
    const rounds = search.rounds as Array<{ queries: Array<{ origin: string; query: string }> }>;
    expect(rounds[1].queries.some((q) => q.origin === "llm_expansion")).toBe(true);
    expect(rounds[1].queries.some((q) => q.origin === "llm_expansion" && q.query.includes("2026"))).toBe(false);
    // round 3 never calls expansion again
    expect(rounds[2].queries.every((q) => q.origin !== "llm_expansion")).toBe(true);
  });

  test("LLM expansion failure or empty output falls back to deterministic queries without blocking search", async () => {
    const empty = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([empty]);
    llmStub.expansionResponse = "not json at all";
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ queries: Array<{ origin: string }> }>;
    expect(rounds.length).toBe(3);
    expect(rounds[1].queries.some((q) => q.origin === "template" || q.origin === "domain_target")).toBe(true);
    expect((search.totals as Record<string, number>).queries).toBe(8);
  });

  test("candidate cap skips extra results with candidate_cap and records origin/candidate diagnostics", async () => {
    let callCounter = 0;
    const provider = fakeProvider(
      "tavily",
      async () => ({ sources: [], status: "empty" }),
      async (queries) => {
        callCounter++;
        const sources: wrT.WebSource[] = [];
        let n = 0;
        for (const q of queries) {
          for (let k = 0; k < 8; k++) {
            sources.push({
              title: `report ${callCounter}-${n}`,
              url: `https://example.com/report-${callCounter}-${n}-${q.length}`,
              snippet: "2026 market size snippet",
            });
            n++;
          }
        }
        return { sources, status: "ok" as const };
      },
    );
    wr.setWebProvidersForTests([provider]);
    llmStub.extractionItems = [];
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ skipped: Array<{ reason: string; url?: string }> }>;
    expect(rounds.some((r) => r.skipped.some((s) => s.reason === "candidate_cap"))).toBe(true);
    const candidates = search.candidates as Array<Record<string, unknown>>;
    expect(candidates.length).toBeLessThanOrEqual(24);
    expect(candidates.length).toBe(24);
    expect(candidates[0]).toMatchObject({
      url: expect.stringContaining("https://example.com"),
      status: "skipped",
      reason: "not_extracted",
    });
    expect(candidates[0].category).toBe("generic_web");
    expect(typeof candidates[0].credibilityTier).toBe("number");
    expect((search.totals as Record<string, number>).candidates).toBe(candidates.length);
  });
});

describe("S1 search pipeline — dynamic domain hints and registry Playwright fallback", () => {
  const failedFetch = (url: string) => ({
    url,
    finalUrl: url,
    status: "failed" as const,
    kind: "html" as const,
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: 0,
    reason: "inaccessible" as const,
    untrusted: true as const,
  });

  test("anchor falls back to registry-targeted Playwright when providers return nothing and extraction uses it", async () => {
    const fallbackSource: wrT.WebSource = {
      title: "Global Market Insights hydrogen report",
      url: "https://www.gminsights.com/industry-analysis/hydrogen-fuel-cell-market",
      snippet: "hydrogen fuel cell market size 12B USD 2026 CAGR 8.0%",
    };
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [], status: "empty" }))]);
    ps.setPlaywrightSearchOverrideForTests([fallbackSource]);
    pipeline.setSourceAcquisitionDepsForTests({ fetch: async (url) => failedFetch(url) });
    llmStub.extractionItems = [
      {
        excerpt_index: 0,
        url: fallbackSource.url,
        source_label: "Global Market Insights",
        size_b: 12,
        year: 2026,
        cagr: 0.08,
        source_type: "commissioned_research",
        market_geography: "global",
        market_geography_evidence: "global market size",
      },
    ];
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const extractionPrompts = llmStub.calls.filter((c) => c.text.includes(EXTRACTION_MARKER));
    expect(extractionPrompts.length).toBeGreaterThanOrEqual(1);
    expect(extractionPrompts.some((c) => c.text.includes(fallbackSource.url))).toBe(true);
    const version = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string } | undefined;
    expect(version).toBeDefined();
    if (!version) return;
    const payload = JSON.parse(version.payload) as {
      matrix?: { anchor?: { sources?: Array<{ sourceUrl?: string }> } };
    };
    expect(payload.matrix?.anchor?.sources?.some((s) => s.sourceUrl === fallbackSource.url)).toBe(true);
  });

  test("registry fallback diagnostics record bounded site: queries, provider status and origin", async () => {
    const fallbackSource: wrT.WebSource = {
      title: "Global Market Insights robotics report",
      url: "https://www.gminsights.com/industry-analysis/robotics-market",
      snippet: "robotics market size report",
    };
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [], status: "empty" }))]);
    ps.setPlaywrightSearchOverrideForTests([fallbackSource]);
    pipeline.setSourceAcquisitionDepsForTests({ fetch: async (url) => failedFetch(url) });
    llmStub.extractionItems = [];
    const industryId = insertIndustry("로봇", "robotics");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{
      queries: Array<{ query: string; origin: string; providers: Array<Record<string, unknown>> }>;
      skipped: Array<{ reason: string; detail?: string }>;
    }>;
    const fallbackQueries = rounds[0].queries.filter((q) => q.origin === "registry_fallback");
    expect(fallbackQueries).toHaveLength(2);
    for (const q of fallbackQueries) {
      expect(q.query.startsWith("site:")).toBe(true);
      expect(q.providers[0]).toMatchObject({ name: "playwright", status: "ok" });
    }
    const candidates = search.candidates as Array<{ url: string; status: string }>;
    expect(candidates.some((c) => c.url === fallbackSource.url)).toBe(true);
    expect((search.totals as Record<string, number>).queries).toBeLessThanOrEqual(8);
  });

  test("external reference source_url domain is included first in anchor domain hints and round-2 targets", async () => {
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [], status: "empty" }))]);
    pipeline.setSourceAcquisitionDepsForTests({ fetch: async (url) => failedFetch(url) });
    const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
    db.run(
      `INSERT INTO market_external_reference
        (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b,
         captured_from, created_by, created_at, market_geography, base_year, base_size_b)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        `mer-${ulid()}`,
        industryId,
        1,
        "Global Market Insights",
        "https://www.gminsights.com/ko/industry-analysis/hydrogen-fuel-cell-market",
        2035,
        4.6,
        33.49,
        "user",
        "test",
        NOW,
        "global",
        2025,
        21.4,
      ],
    );
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();

    const hintSets = searchCalls.map((c) => c.domainHints).filter((h): h is string[] => Array.isArray(h));
    expect(hintSets.length).toBeGreaterThan(0);
    expect(hintSets.some((h) => h[0] === "gminsights.com")).toBe(true);
    expect(hintSets.some((h) => h.includes("iea.org"))).toBe(true);
    expect(searchCalls.some((c) => c.query.startsWith("site:gminsights.com"))).toBe(true);
  });

  test("registry fallback is skipped when Playwright is disabled, with a recorded skip reason", async () => {
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [], status: "empty" }))]);
    ps.setPlaywrightSearchOverrideForTests([
      {
        title: "Global Market Insights report",
        url: "https://www.gminsights.com/industry-analysis/disabled-fallback-market",
        snippet: "disabled fallback report",
      },
    ]);
    pipeline.setSourceAcquisitionDepsForTests({ fetch: async (url) => failedFetch(url) });
    llmStub.extractionItems = [];
    const prev = process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
    process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED = "false";
    try {
      const industryId = insertIndustry("로봇", "robotics");
      const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
      await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
      const search = failureDetailOf(aid).search as Record<string, unknown>;
      const rounds = search.rounds as Array<{
        queries: Array<{ origin: string; query: string }>;
        skipped: Array<{ reason: string; detail?: string }>;
      }>;
      expect(rounds[0].queries.every((q) => q.origin !== "registry_fallback")).toBe(true);
      expect(
        rounds[0].skipped.some((s) => s.reason === "registry_fallback_skipped" && s.detail === "playwright_disabled"),
      ).toBe(true);
      const candidates = (search.candidates ?? []) as Array<{ url?: string }>;
      expect(candidates.some((c) => c.url?.includes("disabled-fallback-market"))).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
      else process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED = prev;
    }
  });

  test("anchor domain hints load the DB-backed registry (deactivated seed dropped, admin entry included)", async () => {
    const store = await import("../../app/web-next/lib/s1-source-domains-store.ts");
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [], status: "empty" }))]);
    ps.setPlaywrightSearchOverrideForTests(null);
    pipeline.setSourceAcquisitionDepsForTests({ fetch: async (url) => failedFetch(url) });
    llmStub.extractionItems = [];
    const adminId = `admin-registry-${ulid().slice(-6).toLowerCase()}`;
    const adminDomain = `${adminId}.com`;
    let ieaWasActive = true;
    try {
      const iea = store.getSourceDomain(db, "iea");
      expect(iea).not.toBeNull();
      ieaWasActive = iea?.active ?? true;
      store.updateSourceDomain(db, "iea", { active: false }, "test");
      store.createSourceDomain(
        db,
        {
          id: adminId,
          name_ko: "관리자 등록 도메인",
          name_en: "Admin Registry Domain",
          domains: [adminDomain],
          category: "government_official",
          markets: ["global"],
          priority: 1,
          active: true,
        },
        "test",
      );
      const industryId = insertIndustry("수소 연료전지", "hydrogen fuel cell");
      const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
      await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
      const hintSets = searchCalls.map((c) => c.domainHints).filter((h): h is string[] => Array.isArray(h));
      expect(hintSets.length).toBeGreaterThan(0);
      expect(hintSets.every((h) => !h.includes("iea.org"))).toBe(true);
      expect(hintSets.some((h) => h.includes(adminDomain))).toBe(true);
      expect(searchCalls.every((c) => !c.query.includes("site:iea.org"))).toBe(true);
    } finally {
      if (ieaWasActive) store.updateSourceDomain(db, "iea", { active: true }, "test");
      db.run("DELETE FROM s1_source_domain WHERE id = ?", [adminId]);
      store.invalidateSourceDomainRegistryCache();
    }
  });
});

describe("S1 search pipeline — stable LLM purposes, detail metadata and search_run_id linkage", () => {
  test("askJson, summarize, excerpt extraction and query expansion keep catalog purposes and carry search_run_id", async () => {
    const source = {
      title: "국내 시장 보고서",
      url: "https://example.com/domestic-report",
      snippet: "market size 12B",
    };
    const provider = fakeProvider("tavily", async () => ({ sources: [source], status: "ok" }));
    wr.setWebProvidersForTests([provider]);
    // Extraction returns no verified items -> round 2 retry triggers query expansion;
    // the run ends at data_source_required, persisting diagnostics for linkage.
    llmStub.extractionItems = [];
    const industryId = insertIndustry("연료전지", "fuel cell");
    const aid = insertAnalysis(industryId, { geography: "domestic" });

    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const searchRunId = search.search_run_id as string;
    expect(typeof searchRunId).toBe("string");

    const stablePurposes = new Set(Object.values(PROMPTS).map((p) => p.purpose as string));
    for (const call of llmStub.calls) {
      expect(stablePurposes.has(call.agent.purpose)).toBe(true);
      expect(call.agent.purpose).not.toContain("S1 파이프라인 —");
      expect(call.agent.purpose).not.toContain("S1 시장규모 단계 요약 —");
      expect(call.agent.detail?.analysis_id).toBe(aid);
      expect(call.agent.detail?.search_run_id).toBe(searchRunId);
      expect(call.agent.detail?.stage).toBe("S1");
    }

    const expansion = llmStub.calls.find((c) => c.agent.purpose === "S1 데이터 출처 검색 — 질의 확장");
    expect(expansion).toBeDefined();
    expect(expansion!.agent.contextType).toBe("market_sizing_analysis");
    expect(expansion!.agent.contextId).toBe(aid);
    expect(expansion!.agent.detail).toMatchObject({
      role: "query_expand",
      step: "anchor",
      round: 2,
    });
    // no expanded/raw query strings or digits in expansion detail
    expect(JSON.stringify(expansion!.agent.detail)).not.toContain("market size");

    const extraction = llmStub.calls.find((c) => c.text.includes(EXTRACTION_MARKER));
    expect(extraction).toBeDefined();
    expect(extraction!.agent.purpose).toBe(PROMPTS["s1.search_excerpt_extract"].purpose);
    expect(extraction!.agent.contextType).toBe("market_sizing_analysis");
    expect(extraction!.agent.contextId).toBe(aid);
    expect(extraction!.agent.detail).toMatchObject({
      role: "excerpt_extract",
      step: "anchor",
      round: 1,
      purposeDetail: "S1 step 2 — 웹 발췌 시장규모 추정 추출",
    });
    expect(JSON.stringify(extraction!.agent.detail)).not.toContain("국내 시장 규모 2026");
    expect(JSON.stringify(extraction!.agent.detail)).not.toContain("global market size");

    const ask = llmStub.calls.find((c) => c.agent.purpose === PROMPTS["s1.sizing_ask_json"].purpose);
    expect(ask).toBeDefined();
    expect(ask!.agent.contextType).toBe("market_sizing_analysis");
    expect(ask!.agent.contextId).toBe(aid);
    expect(ask!.agent.detail).toMatchObject({ role: "sizing_ask_json", stage: "S1" });
    expect(typeof ask!.agent.detail?.step).toBe("string");

    const summary = llmStub.calls.find((c) => c.agent.purpose === PROMPTS["s1.sizing_summarize"].purpose);
    expect(summary).toBeDefined();
    expect(summary!.agent.detail).toMatchObject({ role: "summarize", stage: "S1" });
    expect(typeof summary!.agent.detail?.title).toBe("string");
    expect(searchRunId).toBe((extraction!.agent.detail as Record<string, unknown>).search_run_id as string);
  });

  test("Tavily advanced option stays off by default and turns on only with S1_TAVILY_ADVANCED_ENABLED", async () => {
    const provider = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }));
    wr.setWebProvidersForTests([provider]);
    const industryId = insertIndustry("연료전지", "fuel cell");
    const aid = insertAnalysis(industryId, { geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    expect(searchCalls.length).toBeGreaterThan(0);
    expect(searchCalls.every((c) => c.tavilyAdvanced !== true)).toBe(true);

    // Explicit opt-in: round 1 stays basic, later rounds pass tavilyAdvanced=true.
    searchCalls = [];
    process.env.S1_TAVILY_ADVANCED_ENABLED = "true";
    const industryId2 = insertIndustry("연료전지", "fuel cell");
    const aid2 = insertAnalysis(industryId2, { geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid2)).rejects.toThrow(/data_source_required/);
    expect(searchCalls.some((c) => c.tavilyAdvanced === true)).toBe(true);
    const firstAdvancedIndex = searchCalls.findIndex((c) => c.tavilyAdvanced === true);
    expect(firstAdvancedIndex).toBeGreaterThan(0);
    expect(searchCalls.slice(0, firstAdvancedIndex).every((c) => c.tavilyAdvanced !== true)).toBe(true);
  });
});
