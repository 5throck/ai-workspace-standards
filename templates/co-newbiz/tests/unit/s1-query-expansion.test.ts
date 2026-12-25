// @version 1.0.0
// S1 deterministic query templates, expansion guard, URL canonicalization, retry predicate and budget
// (design 2026-12-15-s1-search-source-acquisition D-2 / D-3 / §7.1).
import { describe, expect, test } from "bun:test";
import {
  S1_SEARCH_BUDGET,
  budgetAllowsNextRound,
  buildDeterministicQueries,
  buildExpansionPrompt,
  canUseLlmExpansion,
  canonicalUrlKey,
  clampQueriesToBudget,
  deadlineFromStageStart,
  dedupeQueries,
  domainHintsForMarket,
  domainTargetQuery,
  evaluateRetry,
  isWithinDeadline,
  needsAnotherRound,
  remainingBudget,
  validateExpandedQueries,
  type QueryExpansionInput,
  type QueryStep,
  type SourceDomainRegistryLike,
} from "../../app/web-next/lib/s1-query-expansion.ts";
import type { SearchMarketContext } from "../../app/web-next/lib/s1-search-locale.ts";

const HANGUL = /[가-힣]/;

const domesticCtx: SearchMarketContext = {
  marketGeography: "domestic",
  industryName: "수소 연료전지",
  industryNameEn: "hydrogen fuel cell",
  aliases: ["수소전지", "연료전지"],
  baseYear: 2026,
};

const globalCtx: SearchMarketContext = {
  marketGeography: "global",
  countryIso: "us",
  industryName: "수소 연료전지",
  industryNameEn: "hydrogen fuel cell",
  aliases: ["H2 fuel cell", "연료전지"],
  baseYear: 2026,
};

const registry: SourceDomainRegistryLike = {
  version: "test",
  categories: {
    research_institute: { credibilityTier: 2 },
    government_official: { credibilityTier: 1 },
    broker_research: { credibilityTier: 3 },
    market_research: { credibilityTier: 3 },
    trade_press: { credibilityTier: 4 },
  },
  entries: [
    {
      id: "kiet",
      name: { ko: "테스트연구원", en: "Test Institute" },
      domains: ["kiet.example.kr"],
      markets: ["domestic"],
      category: "research_institute",
      priority: 1,
    },
    {
      id: "broker",
      name: { ko: "테스트증권", en: "Test Securities" },
      domains: ["research.testbroker.example.com"],
      markets: ["domestic", "global"],
      category: "broker_research",
      priority: 1,
    },
    {
      id: "iea",
      name: { ko: "국제에너지기구", en: "IEA Test" },
      domains: ["iea.example.org"],
      markets: ["global"],
      category: "government_official",
      priority: 1,
    },
    {
      id: "gmr",
      name: { en: "Global Market Research" },
      domains: ["gmr.example.com"],
      markets: ["global"],
      category: "market_research",
      priority: 2,
    },
    {
      id: "press",
      name: { en: "Trade Press" },
      domains: ["press.example.org"],
      markets: ["global"],
      category: "trade_press",
      priority: 1,
    },
  ],
};

const STEPS: QueryStep[] = [
  "anchor",
  "allocation",
  "growth",
  "forecast",
  "consensus",
  "qualitative",
  "pipeline",
  "regulatory",
];

const seeds = (input: QueryExpansionInput, reg: SourceDomainRegistryLike | null = null) =>
  buildDeterministicQueries(input, reg);

describe("S1_SEARCH_BUDGET", () => {
  test("matches D-3 constants exactly", () => {
    expect(S1_SEARCH_BUDGET).toEqual({
      maxRounds: 3,
      maxQueriesPerRound: 4,
      maxQueriesPerStage: 8,
      maxQueriesPerRun: 24,
      maxCandidatesPerStage: 24,
      maxFetchesPerStage: 6,
      maxFetchesPerRun: 12,
      maxLlmExpansionCallsPerStage: 1,
      maxReferenceHops: 2,
      maxReferencesPerDocument: 5,
      stageDeadlineMs: 45_000,
    });
  });
});

describe("deterministic query templates", () => {
  test("domestic anchor round 1: 3 Korean templates with injected baseYear and no hardcoded 2025", () => {
    const out = seeds({ ctx: domesticCtx, step: "anchor", round: 1 });
    expect(out).toHaveLength(3);
    expect(out.every((s) => s.origin === "template")).toBe(true);
    expect(out.map((s) => s.query)).toEqual([
      "수소 연료전지 국내 시장 규모 2026",
      "수소 연료전지 한국 시장 규모 전망 2026",
      "수소 연료전지 산업 전망 보고서 PDF",
    ]);
    const joined = out.map((s) => s.query).join(" ");
    expect(joined).not.toContain("2025");
    expect(HANGUL.test(joined)).toBe(true);
  });

  test("baseYear is a variable: 2032 propagates and 2026/2025 do not appear", () => {
    const ctx = { ...domesticCtx, baseYear: 2032 };
    const out = seeds({ ctx, step: "anchor", round: 1 });
    const joined = out.map((s) => s.query).join(" ");
    expect(joined).toContain("2032");
    expect(joined).not.toContain("2026");
    expect(joined).not.toContain("2025");
  });

  test("global anchor round 1: 3 English templates, no Korean text, no 2025", () => {
    const out = seeds({ ctx: globalCtx, step: "anchor", round: 1 });
    expect(out).toHaveLength(3);
    expect(out.map((s) => s.query)).toEqual([
      "hydrogen fuel cell market size 2026",
      "hydrogen fuel cell global market size billion USD 2026",
      "hydrogen fuel cell market research report PDF CAGR",
    ]);
    const joined = out.map((s) => s.query).join(" ");
    expect(HANGUL.test(joined)).toBe(false);
    expect(joined).not.toContain("2025");
  });

  test("global falls back to a non-Korean alias when industryNameEn is missing", () => {
    const out = seeds({
      ctx: {
        marketGeography: "global",
        industryName: "수소 연료전지",
        aliases: ["H2 fuel cell"],
        baseYear: 2026,
      },
      step: "anchor",
      round: 1,
    });
    expect(out[0].query).toContain("H2 fuel cell");
    expect(HANGUL.test(out.map((s) => s.query).join(" "))).toBe(false);
  });

  test("Korean-only industry name global queries fall back to the Korean name, never literal market", () => {
    const koreanOnlyCtx: SearchMarketContext = {
      marketGeography: "global",
      countryIso: "us",
      industryName: "철도 신호 시스템",
      industryNameEn: "철도 신호 시스템",
      aliases: [],
      baseYear: 2026,
    };
    const allQueries: string[] = [];
    for (const step of STEPS) {
      for (const round of [1, 2, 3] as const) {
        const out = seeds(
          {
            ctx: koreanOnlyCtx,
            step,
            round,
            ...(round === 3 ? { feedback: { missingFields: ["size_b"], zeroGrounded: true, skipReasons: [] } } : {}),
          },
          registry,
        );
        const queries = out.map((s) => s.query);
        allQueries.push(...queries);
        for (const q of queries) {
          expect(q).not.toMatch(/(^|\s)market\s+market(\s|$)/i);
          expect(q).toMatch(/철도 신호 시스템/);
        }
      }
    }
    expect(allQueries).toContain("철도 신호 시스템 market size 2026");
    expect(allQueries).toContain("철도 신호 시스템 global market size billion USD 2026");
    expect(allQueries.some((q) => q === "market market size 2026")).toBe(false);
  });

  test("forecast derives years from baseYear (baseYear+4), never a fixed year", () => {
    const a = seeds({ ctx: { ...globalCtx, baseYear: 2026 }, step: "forecast", round: 1 });
    expect(a.map((s) => s.query).join(" ")).toContain("2030");
    expect(a.map((s) => s.query).join(" ")).not.toContain("2025");
    const b = seeds({ ctx: { ...globalCtx, baseYear: 2032 }, step: "forecast", round: 1 });
    expect(b.map((s) => s.query).join(" ")).toContain("2036");
    const ko = seeds({ ctx: { ...domesticCtx, baseYear: 2032 }, step: "forecast", round: 1 });
    expect(ko[0].query).toContain("2036");
  });

  test("every step respects round caps 3 / 4 / 4 and language separation", () => {
    for (const step of STEPS) {
      const ko1 = seeds({ ctx: domesticCtx, step, round: 1 });
      const ko2 = seeds({ ctx: domesticCtx, step, round: 2 }, registry);
      const ko3 = seeds({ ctx: domesticCtx, step, round: 3 });
      expect(ko1.length).toBeLessThanOrEqual(3);
      expect(ko2.length).toBeLessThanOrEqual(4);
      expect(ko3.length).toBeLessThanOrEqual(4);
      expect(ko1.length).toBeGreaterThan(0);
      const en1 = seeds({ ctx: globalCtx, step, round: 1 });
      expect(en1.length).toBeLessThanOrEqual(3);
      expect(HANGUL.test(en1.map((s) => s.query).join(" "))).toBe(false);
      expect(en1.map((s) => s.query).join(" ")).not.toContain("2025");
      const en2 = seeds({ ctx: globalCtx, step, round: 2 });
      expect(en2.length).toBeLessThanOrEqual(4);
      expect(HANGUL.test(en2.map((s) => s.query).join(" "))).toBe(false);
    }
  });

  test("round 2 domestic report patterns exist without any hardcoded publisher names", () => {
    const out = seeds({ ctx: { ...domesticCtx, aliases: [] }, step: "anchor", round: 2 });
    const joined = out.map((s) => s.query).join(" | ");
    expect(joined).toContain("증권사 리포트");
    expect(joined).toContain("애널리스트 보고서");
    expect(joined).toContain("연구기관 보고서");
    expect(joined).toContain("산업 전망 보고서 PDF");
    expect(joined).not.toContain("미래에셋");
    expect(joined).not.toContain("한국투자증권");
    expect(out.every((s) => s.origin === "template")).toBe(true);
  });

  test("round 2 uses injected registry for domain_target and publisher hints only", () => {
    const without = seeds({ ctx: domesticCtx, step: "anchor", round: 2 }, null);
    expect(without.some((s) => s.origin === "domain_target")).toBe(false);
    expect(without.map((s) => s.query).join(" ")).not.toContain("테스트증권");

    const withReg = seeds({ ctx: domesticCtx, step: "anchor", round: 2 }, registry);
    expect(withReg.some((s) => s.origin === "domain_target")).toBe(true);
    expect(withReg.map((s) => s.query).join(" ")).toContain("site:kiet.example.kr");
    expect(withReg.map((s) => s.query).join(" ")).toContain("테스트증권");
    expect(withReg.map((s) => s.query).join(" ")).toContain("수소전지"); // alias variant

    const globalReg = seeds({ ctx: globalCtx, step: "anchor", round: 2 }, registry);
    const globalJoined = globalReg.map((s) => s.query).join(" ");
    expect(globalJoined).toContain("site:iea.example.org");
    expect(globalJoined).toContain("Test Securities"); // broker registry name.en used as publisher hint
    expect(globalJoined).not.toContain("press.example.org"); // trade_press not a priority category
    expect(HANGUL.test(globalJoined)).toBe(false);
  });

  test("explicit domainHints/publisherHints are accepted without a registry", () => {
    const out = seeds(
      {
        ctx: globalCtx,
        step: "anchor",
        round: 2,
        domainHints: ["custom.example.com"],
        publisherHints: ["Example Research"],
      },
      null,
    );
    const joined = out.map((s) => s.query).join(" ");
    expect(joined).toContain("site:custom.example.com");
    expect(joined).toContain("Example Research");
  });

  test("round 3 feedback drives fallback queries and never emits domain targets", () => {
    const sizeMissing = seeds({
      ctx: globalCtx,
      step: "anchor",
      round: 3,
      feedback: { missingFields: ["size_b"], zeroGrounded: true, skipReasons: [] },
    });
    expect(sizeMissing.some((s) => s.query.includes("USD billion"))).toBe(true);
    expect(sizeMissing.every((s) => s.origin === "template")).toBe(true);
    expect(sizeMissing.some((s) => s.query.includes("site:"))).toBe(false);

    const koSize = seeds({
      ctx: domesticCtx,
      step: "anchor",
      round: 3,
      feedback: { missingFields: ["size_b"], zeroGrounded: true, skipReasons: [] },
    });
    expect(koSize.some((s) => s.query.includes("십억 달러"))).toBe(true);

    const scope = seeds({
      ctx: { ...globalCtx, countryIso: "jp" },
      step: "anchor",
      round: 3,
      feedback: { missingFields: [], zeroGrounded: false, skipReasons: ["scope_mismatch"] },
    });
    expect(scope.some((s) => s.query.includes("Japan market size"))).toBe(true);

    const koScope = seeds({
      ctx: domesticCtx,
      step: "anchor",
      round: 3,
      feedback: { missingFields: [], zeroGrounded: false, skipReasons: ["scope_mismatch"] },
    });
    expect(koScope.some((s) => s.query.includes("국내 시장 규모"))).toBe(true);

    const missingYear = seeds({
      ctx: globalCtx,
      step: "anchor",
      round: 3,
      feedback: { missingFields: ["year"], zeroGrounded: false, skipReasons: [] },
    });
    expect(missingYear.some((s) => s.query.includes("by year"))).toBe(true);
    expect(missingYear.length).toBeLessThanOrEqual(4);
  });

  test("extraQueries are merged into round 1 as extra_query seeds (max 3 total)", () => {
    const out = seeds({
      ctx: { ...domesticCtx, extraQueries: ["  수소충전소  시장  ", "수소충전소 시장", "   "] },
      step: "anchor",
      round: 1,
    });
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({ query: "수소충전소 시장", origin: "extra_query", family: "extra_query" });
    expect(out.filter((s) => s.origin === "extra_query")).toHaveLength(1);
  });
});

describe("domain hints and site formatting", () => {
  test("domainHintsForMarket filters by market/category/priority, dedupes and caps", () => {
    expect(domainHintsForMarket(registry, { marketGeography: "domestic" })).toEqual([
      "kiet.example.kr",
      "research.testbroker.example.com",
    ]);
    expect(domainHintsForMarket(registry, { marketGeography: "global" })).toEqual([
      "iea.example.org",
      "gmr.example.com",
    ]);
    expect(domainHintsForMarket(registry, { marketGeography: "global" }, 1)).toEqual(["iea.example.org"]);
    expect(domainHintsForMarket(null, { marketGeography: "global" })).toEqual([]);
  });

  test("domainTargetQuery supports site: and the DDG/Playwright prose fallback", () => {
    expect(domainTargetQuery("https://www.Example.com/path", "market size", true)).toBe("site:example.com market size");
    expect(domainTargetQuery("example.com", " market   size ", false)).toBe("example.com market size");
  });
});

describe("validateExpandedQueries", () => {
  test("accepts object or array form; rejects digits, non-strings, length, control chars, delimiters", () => {
    expect(
      validateExpandedQueries({
        queries: [
          "hydrogen fuel cell industry report PDF",
          "hydrogen market size 2026",
          "market outlook \uFF12\uFF10\uFF12\uFF16",
          42,
          null,
          "a".repeat(121),
          "line\nbreak query",
          "<<<delimiter>>> query",
          "  secret\ttab  ",
        ],
      }),
    ).toEqual(["hydrogen fuel cell industry report PDF"]);
    expect(validateExpandedQueries(["valid query one", "valid query two"], 1)).toEqual(["valid query one"]);
    expect(validateExpandedQueries("not an array")).toEqual([]);
  });

  test("dedupes case-insensitively against input and existing deterministic queries; strips zero-width", () => {
    const out = validateExpandedQueries(
      ["Hydrogen Market Outlook", "hydrogen   market outlook", "hydrogen\u200b market outlook", "새 쿼리"],
      4,
      ["new query"],
    );
    expect(out).toEqual(["Hydrogen Market Outlook", "새 쿼리"]);
  });

  test("default limit is 4", () => {
    expect(validateExpandedQueries(["one", "two", "three", "four", "five"])).toEqual(["one", "two", "three", "four"]);
  });
});

describe("buildExpansionPrompt", () => {
  test("contains the no-number/no-year guard, JSON contract, language and feedback summary", () => {
    const prompt = buildExpansionPrompt({
      ctx: globalCtx,
      step: "anchor",
      round: 2,
      feedback: { missingFields: ["size_b"], zeroGrounded: true, skipReasons: ["scope_mismatch"] },
    });
    expect(prompt).toContain(
      "Do not use digits, amounts, percentages, or numbers. Do not use years either (the pipeline adds them). Generate search keywords and phrases only.",
    );
    expect(prompt).toContain('{"queries":["..."]}');
    expect(prompt).toContain("at most 4 queries");
    expect(prompt).toContain("English search phrases only");
    expect(prompt).toContain("hydrogen fuel cell");
    expect(prompt).toContain("size_b");
    expect(prompt).toContain("scope_mismatch");
  });

  test("domestic prompt requests Korean queries", () => {
    const prompt = buildExpansionPrompt({ ctx: domesticCtx, step: "anchor", round: 2 });
    expect(prompt).toContain("Korean search queries only.");
    expect(prompt).toContain("[Market] domestic");
  });
});

describe("canonicalUrlKey and dedupeQueries", () => {
  test("normalizes host/port/fragment/tracking params and sorts remaining query params", () => {
    const a = canonicalUrlKey("HTTPS://WWW.Example.com:443/Report/Path.pdf?b=2&utm_source=x&a=1&gclid=z#frag");
    expect(a).toBe("https://example.com/Report/Path.pdf?a=1&b=2");
    expect(canonicalUrlKey("https://example.com/Report/Path.pdf?a=1&b=2&fbclid=abc&ref=home&utm_medium=m")).toBe(a);
    expect(canonicalUrlKey("https://example.com/other.pdf?a=1&b=2")).not.toBe(a);
    expect(canonicalUrlKey("https://example.com/a?x=1&x=2&a=0")).toBe("https://example.com/a?a=0&x=1&x=2");
  });

  test("empty/invalid inputs stay safe", () => {
    expect(canonicalUrlKey("")).toBe("");
    expect(canonicalUrlKey("not a url")).toBe("not a url");
    expect(canonicalUrlKey("https://www.example.com/")).toBe("https://example.com/");
  });

  test("dedupeQueries works for strings and seeds and respects limit", () => {
    expect(dedupeQueries(["A  query", "a query", "b query", "B QUERY"])).toEqual(["A query", "b query"]);
    expect(dedupeQueries(["a", "b", "c"], 2)).toEqual(["a", "b"]);
    const seedsIn = [
      { query: "Market Size", origin: "template" as const, family: "a" },
      { query: "market   size", origin: "domain_target" as const, family: "b" },
      { query: "other", origin: "template" as const, family: "c" },
    ];
    expect(dedupeQueries(seedsIn)).toEqual([seedsIn[0], seedsIn[2]]);
  });
});

describe("retry predicate and budget helpers", () => {
  test("verified zero triggers retry with reasons and next round", () => {
    const d = evaluateRetry(
      {
        candidates: [{ grounded: false, scopePass: false, sizeB: 10, year: 2026 }],
        verifiedCount: 0,
        scopePassCount: 0,
      },
      { round: 1, stageQueriesUsed: 3, runQueriesUsed: 3 },
    );
    expect(d.needsAnotherRound).toBe(true);
    expect(d.reasons).toContain("zero_verified");
    expect(d.reasons).toContain("zero_scope_pass");
    expect(d.nextRound).toBe(2);
    expect(needsAnotherRound({ verifiedCount: 0 }, { round: 1 })).toBe(true);
  });

  test("scope-pass zero or missing required fields triggers retry", () => {
    const scope = evaluateRetry(
      {
        candidates: [{ grounded: true, scopePass: false, sizeB: 10, year: 2026 }],
        verifiedCount: 1,
        scopePassCount: 0,
      },
      { round: 1 },
    );
    expect(scope.needsAnotherRound).toBe(true);
    expect(scope.reasons).toEqual(["zero_scope_pass"]);

    const missing = evaluateRetry(
      {
        candidates: [
          { grounded: true, scopePass: true, sizeB: 10, year: null },
          { grounded: false, scopePass: false, sizeB: null, year: 2026 },
        ],
        verifiedCount: 1,
        scopePassCount: 1,
      },
      { round: 2 },
    );
    expect(missing.needsAnotherRound).toBe(true);
    expect(missing.reasons).toEqual(["missing_required_fields"]);
  });

  test("all conditions resolved ends the loop early", () => {
    const d = evaluateRetry(
      {
        candidates: [
          { grounded: true, scopePass: true, sizeB: 12.5, year: 2026 },
          { grounded: false, scopePass: false },
        ],
      },
      { round: 1 },
    );
    expect(d.needsAnotherRound).toBe(false);
    expect(d.reasons).toEqual([]);
    expect(d.blockers).toEqual([]);
    expect(d.nextRound).toBeNull();
  });

  test("all providers unavailable stops retry even when candidates are empty", () => {
    const viaList = evaluateRetry(
      {
        providers: [
          { name: "tavily", status: "quota_exceeded", http: 432 },
          { name: "ddg", status: "blocked" },
        ],
      },
      { round: 1 },
    );
    expect(viaList.needsAnotherRound).toBe(false);
    expect(viaList.blockers).toContain("all_providers_unavailable");
    expect(needsAnotherRound({ candidates: [], verifiedCount: 0 }, { allProvidersUnavailable: true })).toBe(false);
    expect(
      needsAnotherRound(
        { providers: [{ status: "quota_exceeded" }, { status: "ok" }], verifiedCount: 0 },
        { round: 1 },
      ),
    ).toBe(true);
  });

  test("budget, deadline and max-round blockers stop retry", () => {
    const base = { verifiedCount: 0 };
    expect(needsAnotherRound(base, { round: 3, maxRounds: 3 })).toBe(false);
    expect(needsAnotherRound(base, { round: 1, deadlineAt: 1000, now: 1000 })).toBe(false);
    expect(needsAnotherRound(base, { round: 1, stageQueriesUsed: 8 })).toBe(false);
    expect(needsAnotherRound(base, { round: 1, runQueriesUsed: 24 })).toBe(false);
    const d = evaluateRetry(base, { round: 1, deadlineAt: 1000, now: 2000, stageQueriesUsed: 8 });
    expect(d.blockers).toContain("deadline_exceeded");
    expect(d.blockers).toContain("stage_query_budget_exhausted");
    expect(evaluateRetry({ ...base, stop: true }, { round: 1 }).blockers).toContain("stop_requested");
  });

  test("budget helpers compute remaining/clamp/deadline/llm-expansion checks", () => {
    expect(remainingBudget({ round: 1, stageQueriesUsed: 3, runQueriesUsed: 5 })).toEqual({
      rounds: 2,
      queriesStage: 5,
      queriesRun: 19,
      fetchesStage: 6,
      fetchesRun: 12,
      llmExpansionCalls: 1,
    });
    expect(deadlineFromStageStart(1000)).toBe(46_000);
    expect(isWithinDeadline(2000, 1000)).toBe(true);
    expect(isWithinDeadline(2000, 2000)).toBe(false);
    expect(isWithinDeadline(undefined, 999_999)).toBe(true);
    expect(budgetAllowsNextRound({ round: 1, stageQueriesUsed: 2, runQueriesUsed: 2 })).toEqual({
      allowed: true,
      reasons: [],
    });
    expect(budgetAllowsNextRound({ round: 3 }).reasons).toContain("max_rounds_reached");
    expect(canUseLlmExpansion({ llmExpansionCalls: 0 })).toBe(true);
    expect(canUseLlmExpansion({ llmExpansionCalls: 1 })).toBe(false);
    expect(clampQueriesToBudget(["a", "b", "c", "d"], { stageQueriesUsed: 6, runQueriesUsed: 0 })).toEqual(["a", "b"]);
    expect(clampQueriesToBudget(["a"], { stageQueriesUsed: 8 })).toEqual([]);
  });
});

describe("display tags never reach a query (design 2026-12-15-industry-name-en-auto)", () => {
  const tagged: SearchMarketContext = {
    marketGeography: "global",
    countryIso: "us",
    industryName: "OT 보안 [시연]",
    industryNameEn: "Operational technology (OT) security [demo]",
    aliases: ["산업제어 보안 (시연)", "ICS security (demo)"],
    baseYear: 2026,
  };
  const BRACKET_TAG = /\[[^\]]*\]|\((시연|demo)\)/i;

  test("English queries use the cleaned name_en, without bracket or parenthesized tags", () => {
    const seeds = buildDeterministicQueries({ ctx: tagged, step: "anchor", round: 1 }, null);
    expect(seeds.length).toBeGreaterThan(0);
    for (const seed of seeds) {
      expect(seed.query).not.toMatch(BRACKET_TAG);
      expect(seed.query).not.toMatch(HANGUL);
    }
    expect(seeds.some((s) => s.query.includes("Operational technology (OT) security"))).toBe(true);
  });

  test("Korean queries drop the tag but keep the name", () => {
    const seeds = buildDeterministicQueries(
      { ctx: { ...tagged, marketGeography: "domestic", countryIso: undefined }, step: "anchor", round: 1 },
      null,
    );
    expect(seeds.length).toBeGreaterThan(0);
    for (const seed of seeds) expect(seed.query).not.toMatch(BRACKET_TAG);
    expect(seeds.some((s) => s.query.includes("OT 보안"))).toBe(true);
  });

  test("a Hangul-only English name falls back to the cleaned Korean name, with no tag", () => {
    const ctx: SearchMarketContext = {
      marketGeography: "global",
      countryIso: "us",
      industryName: "OT 보안 [시연]",
      industryNameEn: "OT 보안",
      aliases: [],
      baseYear: 2026,
    };
    const seeds = buildDeterministicQueries({ ctx, step: "anchor", round: 1 }, null);
    for (const seed of seeds) expect(seed.query).not.toMatch(BRACKET_TAG);
    expect(seeds.some((s) => s.query.includes("OT 보안 market size"))).toBe(true);
  });

  test("the LLM expansion prompt carries the cleaned industry name and aliases", () => {
    const prompt = buildExpansionPrompt({ ctx: tagged, step: "anchor", round: 2 });
    expect(prompt).not.toMatch(/시연|\bdemo\b/i);
    expect(prompt).toContain("[Industry name] Operational technology (OT) security");
    expect(prompt).toContain("[Aliases] 산업제어 보안, ICS security");
  });

  test("a qualifier that is part of a real name survives (parentheses are stripped only for tag words)", () => {
    const ctx: SearchMarketContext = {
      marketGeography: "domestic",
      industryName: "에너지저장장치(ESS)",
      industryNameEn: "Energy storage system (ESS)",
      aliases: [],
      baseYear: 2026,
    };
    const seeds = buildDeterministicQueries({ ctx, step: "anchor", round: 1 }, null);
    expect(seeds.some((s) => s.query.includes("에너지저장장치(ESS)"))).toBe(true);
  });
});
