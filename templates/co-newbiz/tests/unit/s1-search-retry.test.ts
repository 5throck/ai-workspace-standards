// @version 1.0.0
// S1 multi-round retry choreography, query dedupe/canonical URLs, queryDiags, provider fallthrough,
// circuit breaking and deadline enforcement (design 2026-12-15-s1-search-source-acquisition D-1/D-3).
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type * as wrT from "../../app/web-next/lib/web-research.ts";
import {
  S1_SEARCH_BUDGET,
  buildDeterministicQueries,
  canonicalUrlKey,
  dedupeQueries,
  evaluateRetry,
  needsAnotherRound,
  type QuerySeed,
} from "../../app/web-next/lib/s1-query-expansion.ts";
import {
  buildRoundFromWebResearch,
  createSearchDiagnostics,
  finalize,
  recordCandidate,
  recordGroundedCount,
  addRound,
} from "../../app/web-next/lib/s1-search-diagnostics.ts";

const wr = await import("../../app/web-next/lib/web-research.ts");
const ps = await import("../../app/web-next/lib/playwright-search.ts");

const ENV_KEYS = [
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
] as const;
const savedEnv: Record<string, string | undefined> = {};
const ORIGINAL_FETCH = globalThis.fetch;
const src = (u: string, snippet = "s"): wrT.WebSource => ({
  title: `title-${u}`,
  url: `https://${u}.example.com/x`,
  snippet,
});

beforeEach(() => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.env.WEB_SEARCH_DDG_ENABLED = "false";
  wr.setWebResearchOverrideForTests(null);
  ps.setPlaywrightSearchOverrideForTests(null);
  wr.resetWebResearchStateForTests();
  globalThis.fetch = (async () => {
    throw new Error("no real network in tests");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  wr.setWebProvidersForTests(null);
  wr.resetWebResearchStateForTests();
  wr.setWebResearchOverrideForTests(null);
  ps.setPlaywrightSearchOverrideForTests(null);
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

function fakeProvider(
  name: wrT.ProviderName,
  handler: (q: string, callOpts?: wrT.SearchProviderCallOptions) => Promise<wrT.ProviderOutcome>,
  log?: string[],
): wrT.SearchProvider {
  return {
    name,
    unavailable: () => null,
    search: async (q: string, _max: number, _locale?: unknown, callOpts?: wrT.SearchProviderCallOptions) => {
      log?.push(`${name}:${q}`);
      return handler(q, callOpts);
    },
  };
}

describe("multi-round retry loop choreography (D-3)", () => {
  const ctx = {
    marketGeography: "domestic" as const,
    industryName: "수소 연료전지",
    industryNameEn: "hydrogen fuel cell",
    aliases: ["수소전지"],
    baseYear: 2026,
  };

  test("round 1 zero verified -> round 2 -> resolved early; queries deduped and capped at stage budget", () => {
    const usedQueries = new Set<string>();
    const allSeeds: QuerySeed[] = [];
    const addRoundSeeds = (round: 1 | 2) => {
      const seeds = buildDeterministicQueries({ ctx, step: "anchor", round });
      const fresh = dedupeQueries(seeds.filter((s) => !usedQueries.has(s.query.toLowerCase())));
      allSeeds.push(...fresh);
      for (const s of fresh) usedQueries.add(s.query.toLowerCase());
      expect(fresh.length).toBeLessThanOrEqual(S1_SEARCH_BUDGET.maxQueriesPerRound);
      expect(allSeeds.length).toBeLessThanOrEqual(S1_SEARCH_BUDGET.maxQueriesPerStage);
    };

    const d1 = evaluateRetry({ verifiedCount: 0, scopePassCount: 0, candidates: [] }, { round: 1 });
    expect(d1.needsAnotherRound).toBe(true);
    expect(d1.nextRound).toBe(2);
    addRoundSeeds(1);
    addRoundSeeds(2);

    const d2 = evaluateRetry(
      {
        candidates: [{ grounded: true, scopePass: true, sizeB: 12.4, year: 2026 }],
        verifiedCount: 1,
        scopePassCount: 1,
      },
      { round: 2, stageQueriesUsed: allSeeds.length, runQueriesUsed: allSeeds.length },
    );
    expect(d2.needsAnotherRound).toBe(false);
    expect(allSeeds.some((s) => s.family === "broker_report")).toBe(true);
    expect(new Set(allSeeds.map((s) => s.query.toLowerCase())).size).toBe(allSeeds.length);
    expect(needsAnotherRound({ verifiedCount: 0 }, { round: 1, stageQueriesUsed: 8 })).toBe(false);
  });

  test("canonical URL dedupe filters republished/tracking variants across rounds while keeping original URL", () => {
    const candidates = [
      { url: "https://www.example.com/report.pdf?utm_source=a&lang=ko", title: "A" },
      { url: "https://example.com/report.pdf?lang=ko&utm_medium=b#page=2", title: "A copy" },
      { url: "https://example.com/report.pdf?lang=en", title: "B" },
    ];
    const seen = new Set<string>();
    const kept: typeof candidates = [];
    for (const c of candidates) {
      const key = canonicalUrlKey(c.url);
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(c);
    }
    expect(kept).toHaveLength(2);
    expect(kept[0].url).toBe(candidates[0].url); // original URL preserved for citation
    expect(kept[1].url).toBe(candidates[2].url);
  });
});

describe("researchSourcesDetailed queryDiags + provider fallthrough", () => {
  test("multi-query run records per-query provider diagnostics, counts and origins", async () => {
    const log: string[] = [];
    const tavily = fakeProvider("tavily", async () => ({ sources: [], status: "empty" }), log);
    const brave = fakeProvider(
      "brave",
      async (q) => (q === "q1" ? { sources: [src("b1"), src("b2")], status: "ok" } : { sources: [], status: "empty" }),
      log,
    );
    const serper = fakeProvider("serper", async () => ({ sources: [src("s-should-not-run")], status: "ok" }), log);
    wr.setWebProvidersForTests([tavily, brave, serper]);
    const r = await wr.researchSourcesDetailed(["q1", "q2"], 5, {
      queryOrigins: ["template", "llm_expansion"],
    });
    expect(log).toEqual(["tavily:q1", "tavily:q2", "brave:q1", "brave:q2"]);
    expect(r.sources.map((s) => s.url)).toEqual(["https://b1.example.com/x", "https://b2.example.com/x"]);
    expect(r.queryDiags).toHaveLength(2);
    expect(r.queryDiags[0]).toMatchObject({
      query: "q1",
      origin: "template",
      status: "ok",
      resultCount: 2,
    });
    expect(r.queryDiags[0].providers.map((p) => [p.name, p.status, p.resultCount])).toEqual([
      ["tavily", "empty", 0],
      ["brave", "ok", 2],
    ]);
    expect(r.queryDiags[1]).toMatchObject({
      query: "q2",
      origin: "llm_expansion",
      status: "empty",
      resultCount: 0,
    });
    expect(r.queryDiags[1].providers.map((p) => [p.name, p.status, p.resultCount])).toEqual([
      ["tavily", "empty", 0],
      ["brave", "empty", 0],
    ]);
    expect(r.providers.find((p) => p.name === "serper")).toBeUndefined();
  });

  test("query origins can be keyed by query text and queryDiags feed diagnostics rounds", async () => {
    wr.setWebProvidersForTests([fakeProvider("tavily", async () => ({ sources: [src("t1")], status: "ok" }))]);
    const r = await wr.researchSourcesDetailed(["anchor query"], 5, {
      queryOrigins: { "anchor query": "domain_target" },
    });
    const round = buildRoundFromWebResearch({
      round: 1,
      queryDiags: r.queryDiags,
      families: { "anchor query": "domain_target" },
      groundedCount: 0,
    });
    expect(round.queries[0].origin).toBe("domain_target");
    expect(round.queries[0].family).toBe("domain_target");
    expect(round.queries[0].providers[0]).toMatchObject({
      name: "tavily",
      status: "ok",
      resultCount: 1,
    });
  });

  test("provider failure falls through to next provider and opens circuit for quota/blocked/http_error", async () => {
    const log: string[] = [];
    wr.setWebProvidersForTests([
      fakeProvider("tavily", async () => ({ sources: [], status: "quota_exceeded", http: 432 }), log),
      fakeProvider("brave", async () => ({ sources: [src("b")], status: "ok" }), log),
    ]);
    const r = await wr.researchSourcesDetailed(["q"], 5);
    expect(r.quotaExceeded).toBe(true);
    expect(r.sources.map((s) => s.url)).toEqual(["https://b.example.com/x"]);
    expect(wr.isProviderCircuitOpen("tavily")).toBe(true);
    expect(wr.isProviderCircuitOpen("brave")).toBe(false);
    expect(wr.allProvidersUnavailable(r.providers)).toBe(false);

    for (const status of ["blocked", "http_error", "quota_exceeded"] as const) {
      wr.resetWebResearchStateForTests();
      wr.setWebProvidersForTests([
        fakeProvider("tavily", async () => ({ sources: [], status, http: status === "http_error" ? 503 : 432 })),
      ]);
      const failed = await wr.researchSourcesDetailed(["q"], 5);
      expect(wr.isProviderCircuitOpen("tavily")).toBe(true);
      expect(wr.allProvidersUnavailable(failed.providers)).toBe(true);
      expect(failed.sources).toEqual([]);
    }
  });

  test("results from any provider are consumed and later providers are skipped even when earlier quota failed", async () => {
    const log: string[] = [];
    wr.setWebProvidersForTests([
      fakeProvider("tavily", async () => ({ sources: [], status: "quota_exceeded", http: 432 }), log),
      fakeProvider("brave", async () => ({ sources: [], status: "empty" }), log),
      fakeProvider("serper", async () => ({ sources: [src("s")], status: "ok" }), log),
      fakeProvider("ddg", async () => ({ sources: [src("d")], status: "ok" }), log),
      fakeProvider("playwright", async () => ({ sources: [src("p")], status: "ok" }), log),
    ]);
    const r = await wr.researchSourcesDetailed(["q1", "q2"], 5, { playwright: true });
    expect(r.sources.map((s) => s.url)).toEqual(["https://s.example.com/x"]);
    expect(r.quotaExceeded).toBe(true);
    expect(log.some((x) => x.startsWith("ddg:"))).toBe(false);
    expect(log.some((x) => x.startsWith("playwright:"))).toBe(false);
    expect(log.filter((x) => x.startsWith("serper:"))).toHaveLength(2); // serper runs all queries while its own run has no results at q1? q1 ok
    // runProvider stops the same provider's remaining queries only on quota/blocked — serper returned ok on q1 and still processed q2
  });
});

describe("deadline and timeout enforcement", () => {
  test("caller deadline stops later providers and caps per-query timeout passed to providers", async () => {
    let t = 1_000_000;
    wr.setWebResearchClockForTests(() => t);
    const log: string[] = [];
    const timeouts: number[] = [];
    let tavilyCalls = 0;
    wr.setWebProvidersForTests([
      fakeProvider("tavily", async () => {
        if (tavilyCalls++ === 0) t += 10_000; // first query consumes most of the deadline
        return { sources: [], status: "empty" };
      }),
      fakeProvider(
        "brave",
        async (_q, callOpts) => {
          if (callOpts?.timeoutMs !== undefined) timeouts.push(callOpts.timeoutMs);
          return { sources: [src("late")], status: "ok" };
        },
        log,
      ),
    ]);
    const deadlineAt = t + 15_000;
    const r = await wr.researchSourcesDetailed(["q1", "q2"], 5, { deadlineAt });
    // tavily's first query consumed 10s; its second query is still within the 15s deadline
    expect(r.providers.map((p) => p.name)).toEqual(["tavily", "brave"]);
    expect(timeouts.length).toBe(2); // one per brave query (q1, q2)
    expect(timeouts.every((ms) => ms > 0 && ms <= 5_000)).toBe(true);
    expect(r.sources).toHaveLength(1);
  });

  test("expired deadline skips remaining providers without calling them", async () => {
    let t = 2_000_000;
    wr.setWebResearchClockForTests(() => t);
    const log: string[] = [];
    wr.setWebProvidersForTests([
      fakeProvider(
        "tavily",
        async () => {
          t += 20_000;
          return { sources: [], status: "empty" };
        },
        log,
      ),
      fakeProvider("ddg", async () => ({ sources: [src("never")], status: "ok" }), log),
    ]);
    const r = await wr.researchSourcesDetailed(["q"], 5, { deadlineAt: t + 5_000 });
    expect(log).toEqual(["tavily:q"]);
    expect(r.providers.map((p) => p.name)).toEqual(["tavily"]);
    expect(r.sources).toEqual([]);
  });

  test("a hanging fetch is aborted by the per-call deadline (bounded test wait)", async () => {
    // Empty (not deleted) keys stop the root-.env loader from re-populating them,
    // so DuckDuckGo is the only active provider and the test is deterministic.
    process.env.TAVILY_API_KEY = "";
    process.env.BRAVE_SEARCH_API_KEY = "";
    process.env.SERPER_API_KEY = "";
    process.env.WEB_SEARCH_DDG_ENABLED = "";
    // Freeze the research clock so the pre-provider deadline check cannot race
    // the real-time AbortSignal timeout; the per-call timeout still fires.
    const frozenNow = 3_000_000;
    wr.setWebResearchClockForTests(() => frozenNow);
    let fetchCalls = 0;
    globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        fetchCalls++;
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new Error("aborted"));
          return;
        }
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })) as unknown as typeof fetch;
    const started = Date.now();
    const r = await wr.researchSourcesDetailed(["q"], 5, { deadlineAt: frozenNow + 80 });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(2_000);
    expect(fetchCalls).toBe(1);
    expect(r.providers.find((p) => p.name === "ddg")?.status).toBe("http_error");
    expect(r.sources).toEqual([]);
  });
});

describe("diagnostics builder integration (D-10/D-17)", () => {
  test("create -> addRound -> record -> finalize carries run id, locale, totals and scrubs", () => {
    let diag = createSearchDiagnostics({
      ctx: { marketGeography: "global", countryIso: "zz" },
      search_run_id: "01TESTRUNID000000000000000",
      analysis_id: "analysis-1",
      stage: "S1",
      nowMs: Date.parse("2026-12-15T00:00:00.000Z"),
    });
    expect(diag.search_run_id).toBe("01TESTRUNID000000000000000");
    expect(diag.locale).toEqual({ gl: "us", hl: "en", locale_fallback: true });
    diag = addRound(diag, { round: 1, groundedCount: 0 });
    diag = recordGroundedCount(diag, 1, 1);
    diag = recordCandidate(diag, {
      title: "Report",
      url: "https://example.com/a?token=supersecret&x=1",
      status: "skipped",
      reason: "quote_not_found",
      quote: "q".repeat(600),
    });
    diag = finalize(diag, "2026-12-15T00:00:02.500Z");
    expect(diag.totals.durationMs).toBe(2500);
    expect(diag.totals.candidates).toBe(1);
    expect(diag.rounds[0].groundedCount).toBe(1);
    expect(diag.candidates[0].url).not.toContain("supersecret");
    expect(diag.candidates[0].quote?.length).toBe(500);
  });
});
