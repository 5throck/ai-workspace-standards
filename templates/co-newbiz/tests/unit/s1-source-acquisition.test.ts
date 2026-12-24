// @version 1.0.0
/**
 * WP4b — S1 Phase 2 source acquisition integration: full-text/PDF/table fetch +
 * quote verification, metadata/dedupe, unit/currency normalization, citation
 * snowballing/original-source lineage and diagnostics (design D-4/D-5/D-6/D-7/D-8/D-14).
 * All network/LLM paths are injected stubs (no real network/LLM/DB writes).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SourceFetchResult } from "../../app/web-next/lib/source-fetch.ts";
import { proseKo, proseListKo, summaryKo, pendingKo } from "./helpers/prose-render.ts";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-source-acquisition.sqlite");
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
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;

const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const REFERENCE_MARKER = "Citation reference extraction";

interface CapturedCall {
  agent: { key: string; purpose: string; detail?: Record<string, unknown> };
  maxTokens?: number;
  text: string;
}
const llmStub: {
  armed: boolean;
  extractionItems: Array<Record<string, unknown>> | ((text: string) => Array<Record<string, unknown>>);
  forecastItems: Array<Record<string, unknown>>;
  referenceResponse: string;
  calls: CapturedCall[];
} = {
  armed: false,
  extractionItems: [],
  forecastItems: [],
  referenceResponse: JSON.stringify({ references: [] }),
  calls: [],
};

const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
function healthyCompletion(): Record<string, unknown> {
  return {
    position: "midstream",
    note: "stub",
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
    opts?: { maxTokens?: number; agent?: CapturedCall["agent"] },
  ) => {
    if (!llmStub.armed) {
      return realCompleteOrFallback(
        messages as Parameters<typeof realCompleteOrFallback>[0],
        fallback as Parameters<typeof realCompleteOrFallback>[1],
        opts as Parameters<typeof realCompleteOrFallback>[2],
      );
    }
    const text = JSON.stringify(messages);
    if (opts?.agent) llmStub.calls.push({ agent: opts.agent, maxTokens: opts.maxTokens, text });
    if (text.includes(REFERENCE_MARKER) || opts?.agent?.purpose === "S1 데이터 출처 검색 — 인용 원출처 검증") {
      return Promise.resolve({ source: "llm" as const, text: llmStub.referenceResponse });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      if (opts?.agent?.detail?.step === "forecast") {
        return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items: llmStub.forecastItems }) });
      }
      const items =
        typeof llmStub.extractionItems === "function" ? llmStub.extractionItems(text) : llmStub.extractionItems;
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items }) });
    }
    if (opts?.maxTokens === 400) return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    return Promise.resolve({ source: "llm" as const, text: JSON.stringify(healthyCompletion()) });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const wr = await import("../../app/web-next/lib/web-research.ts");
const pipeline = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { EXCERPT_VALUE_BOUNDS, assessForecastCoherence, validateExcerptItems, validateExcerptItemsDetailed } =
  await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { PUBLICATION_TIERS, publicationTierForSourceType, sourceTypeForCategory } = await import(
  "../../app/web-next/lib/market-pinning.ts"
);
const { S1_SEARCH_BUDGET } = await import("../../app/web-next/lib/s1-query-expansion.ts");

const NOW = new Date().toISOString();
let industryId = "";

beforeEach(() => {
  llmStub.armed = true;
  industryId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    `K${industryId.slice(-6)}`,
    "수소 연료전지",
    "hydrogen fuel cell",
    NOW,
  ]);
  llmStub.extractionItems = [];
  llmStub.forecastItems = [];
  llmStub.referenceResponse = JSON.stringify({ references: [] });
  llmStub.calls = [];
  wr.setWebProvidersForTests(null);
  wr.setWebResearchOverrideForTests(null);
  wr.resetWebResearchStateForTests();
  pipeline.setSourceAcquisitionDepsForTests(null);
  delete process.env.S1_SEARCH_LLM_EXPANSION_ENABLED;
  delete process.env.S1_TAVILY_ADVANCED_ENABLED;
  delete process.env.S1_SEARCH_MAX_ROUNDS;
});

afterEach(() => {
  llmStub.armed = false;
  wr.setWebResearchOverrideForTests(null);
  wr.resetWebResearchStateForTests();
  pipeline.setSourceAcquisitionDepsForTests(null);
});

afterAll(() => {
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

function insertAnalysis(opts: { geography: "domestic" | "global"; countryIso?: string | null }): string {
  const aid = ulid();
  const dbNow = getDb(TEST_DB_PATH);
  dbNow.run(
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
const payloadOf = (analysisId: string): { matrix: Record<string, any> } =>
  JSON.parse(
    (
      db
        .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
        .get(analysisId) as { payload: string }
    ).payload,
  );

function okResult(url: string, opts: Partial<SourceFetchResult> & { text: string }): SourceFetchResult {
  const text = opts.text;
  return {
    url,
    finalUrl: opts.finalUrl ?? url,
    status: "ok",
    httpStatus: 200,
    kind: opts.kind ?? "html",
    ...(opts.title ? { title: opts.title } : {}),
    tablesText: opts.tablesText ?? "",
    links: opts.links ?? [],
    fetchedAt: opts.fetchedAt ?? "2026-12-15T00:00:00.000Z",
    charCount: text.length,
    untrusted: true,
    ...opts,
  };
}

function failedResult(
  url: string,
  reason: NonNullable<SourceFetchResult["reason"]>,
  kind: SourceFetchResult["kind"] = "html",
): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "failed",
    kind,
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: "2026-12-15T00:00:00.000Z",
    charCount: 0,
    reason,
    untrusted: true,
  };
}

describe("validateExcerptItems — full-text quote verification and unit normalization", () => {
  const SOURCES = [
    { title: "Report A", url: "https://example.com/a" },
    { title: "Report B", url: "https://example.com/b" },
  ];
  const TEXT_A =
    "The global hydrogen fuel cell market size was USD 12.5 billion in 2026 and is expected to grow. " +
    "South Korea hydrogen market size was KRW 1350 eok in 2026.";

  test("full-text mode requires a quote verified in fetched text and rejects unverified items per-item", () => {
    const rejections: Array<{ url?: string; reason: string }> = [];
    const raw = [
      {
        source_label: "A1",
        url: SOURCES[0].url,
        excerpt_index: 0,
        quote: "global hydrogen fuel cell market size was USD 12.5 billion in 2026",
        size_b: 12.5,
        year: 2026,
        market_geography_evidence: "global hydrogen fuel cell market",
      },
      {
        source_label: "A2-unverified",
        url: SOURCES[0].url,
        excerpt_index: 0,
        quote: "this sentence is not present in the fetched source document at all",
        size_b: 9,
        year: 2026,
      },
    ];
    const res = validateExcerptItemsDetailed(raw, SOURCES, ["size_b", "year"], EXCERPT_VALUE_BOUNDS, {
      requireQuoteVerification: true,
      fetchedTexts: { [SOURCES[0].url]: TEXT_A },
      fetchedSourceInfo: { [SOURCES[0].url]: { kind: "html", text: TEXT_A, tablesText: "" } },
      onRejection: (r) => rejections.push({ url: r.url, reason: r.reason }),
    });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].quote).toBe("global hydrogen fuel cell market size was USD 12.5 billion in 2026");
    expect(res.items[0].extractionSource).toBe("full_text");
    expect(res.items[0].lineage).toMatchObject({ kind: "direct", depth: 0, verification: "quote_verified" });
    expect(res.rejected).toEqual([expect.objectContaining({ url: SOURCES[0].url, reason: "quote_not_found" })]);
    expect(rejections).toEqual([{ url: SOURCES[0].url, reason: "quote_not_found" }]);

    // Default snippet mode keeps legacy shape (no extractionSource/quote requirement).
    const snippet = validateExcerptItems(
      [{ source_label: "A", url: SOURCES[0].url, excerpt_index: 0, size_b: 12.5, year: 2026 }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      { regionSplit: true },
    );
    expect(snippet).toEqual([
      { excerptIndex: 0, label: "A", url: SOURCES[0].url, values: { size_b: 12.5, year: 2026 } },
    ]);
  });

  test("unit/currency normalization: USD legacy compat, non-USD without fx rejected, with fx converted", () => {
    const text = TEXT_A;
    const base = {
      source_label: "KRW",
      url: SOURCES[1].url,
      excerpt_index: 1,
      quote: "South Korea hydrogen market size was KRW 1350 eok in 2026",
      year: 2026,
      market_geography_evidence: "South Korea hydrogen market",
    };
    const missingFx = validateExcerptItemsDetailed(
      [{ ...base, value: 1350, unit: "krw_eok" }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [SOURCES[1].url]: text },
        fetchedSourceInfo: { [SOURCES[1].url]: { kind: "html", text } },
      },
    );
    expect(missingFx.items).toHaveLength(0);
    expect(missingFx.rejected[0].reason).toBe("fx_rate_missing");

    const withFx = validateExcerptItemsDetailed(
      [{ ...base, value: 1350, unit: "krw_eok", fx_rate: 1350, fx_date: "2026-12-15" }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [SOURCES[1].url]: text },
        fetchedSourceInfo: { [SOURCES[1].url]: { kind: "html", text } },
      },
    );
    expect(withFx.items).toHaveLength(1);
    expect(withFx.items[0].values.size_b).toBeCloseTo(0.1, 10);
    expect(withFx.items[0].originalUnit).toBe("krw_eok");
    expect(withFx.items[0].fxRate).toBe(1350);
    expect(withFx.items[0].fxDate).toBe("2026-12-15");

    const eurMissing = validateExcerptItemsDetailed(
      [
        {
          source_label: "EUR",
          url: SOURCES[1].url,
          excerpt_index: 1,
          quote: "South Korea hydrogen market size was KRW 1350 eok in 2026",
          year: 2026,
          value: 2.5,
          unit: "eur_b",
        },
      ],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [SOURCES[1].url]: text },
        fetchedSourceInfo: { [SOURCES[1].url]: { kind: "html", text } },
      },
    );
    expect(eurMissing.items).toHaveLength(0);
    expect(eurMissing.rejected[0].reason).toBe("fx_rate_missing");

    const usdLegacy = validateExcerptItemsDetailed(
      [
        {
          source_label: "USD",
          url: SOURCES[0].url,
          excerpt_index: 0,
          quote: "global hydrogen fuel cell market size was USD 12.5 billion in 2026",
          size_b: 12.5,
          year: 2026,
        },
      ],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [SOURCES[0].url]: text },
        fetchedSourceInfo: { [SOURCES[0].url]: { kind: "html", text } },
      },
    );
    expect(usdLegacy.items).toHaveLength(1);
    expect(usdLegacy.items[0].values.size_b).toBe(12.5);
  });

  test("snippet path grounds numbers in snippet text and records quote/number rejections", () => {
    const snippetSources = [
      {
        title: "Snippet report",
        url: "https://example.com/snippet",
        snippet: "2026년 시장 규모 12.5B CAGR 5.2%",
      },
    ];
    const ok = validateExcerptItemsDetailed(
      [
        {
          source_label: "OK",
          url: snippetSources[0].url,
          excerpt_index: 0,
          quote: "시장 규모 12.5B CAGR 5.2%",
          size_b: 12.5,
          year: 2026,
          cagr: 0.052,
        },
      ],
      snippetSources,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
    );
    expect(ok.items).toHaveLength(1);
    expect(ok.rejected).toHaveLength(0);

    const badNumbers = validateExcerptItemsDetailed(
      [
        {
          source_label: "Fabricated numbers",
          url: snippetSources[0].url,
          excerpt_index: 0,
          size_b: 141.75,
          year: 2026,
          cagr: 0.527,
        },
      ],
      snippetSources,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
    );
    expect(badNumbers.items).toHaveLength(0);
    expect(badNumbers.rejected[0].reason).toBe("number_not_in_source");

    const badQuote = validateExcerptItemsDetailed(
      [
        {
          source_label: "Fabricated quote",
          url: snippetSources[0].url,
          excerpt_index: 0,
          quote: "this quote is not in the snippet at all",
          size_b: 12.5,
          year: 2026,
        },
      ],
      snippetSources,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
    );
    expect(badQuote.items).toHaveLength(0);
    expect(badQuote.rejected[0].reason).toBe("quote_not_found");
  });

  test("table/PDF extractionSource is attributed from fetched source info", () => {
    const tableSource = [{ title: "Table report", url: "https://example.com/table" }];
    const tableText = "Some body text without the number.\n\nRegion | Size (USD B) | Year\nGlobal | 12.5 | 2026";
    const table = validateExcerptItemsDetailed(
      [
        {
          source_label: "Table",
          url: tableSource[0].url,
          excerpt_index: 0,
          quote: "Global | 12.5 | 2026",
          size_b: 12.5,
          year: 2026,
        },
      ],
      tableSource,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [tableSource[0].url]: tableText },
        fetchedSourceInfo: {
          [tableSource[0].url]: {
            kind: "html",
            text: "Some body text without the number.",
            tablesText: "Region | Size (USD B) | Year\nGlobal | 12.5 | 2026",
          },
        },
      },
    );
    expect(table.items[0].extractionSource).toBe("table");

    const pdfSource = [{ title: "PDF report", url: "https://example.com/r.pdf" }];
    const pdfText = "The global hydrogen market size was USD 12.5 billion in 2026.";
    const pdf = validateExcerptItemsDetailed(
      [
        {
          source_label: "PDF",
          url: pdfSource[0].url,
          excerpt_index: 0,
          quote: "global hydrogen market size was USD 12.5 billion in 2026",
          size_b: 12.5,
          year: 2026,
        },
      ],
      pdfSource,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      {
        requireQuoteVerification: true,
        fetchedTexts: { [pdfSource[0].url]: pdfText },
        fetchedSourceInfo: { [pdfSource[0].url]: { kind: "pdf", text: pdfText } },
      },
    );
    expect(pdf.items[0].extractionSource).toBe("pdf");
  });
});

describe("market-pinning additive source_type mapping", () => {
  test("new additive types map to publication tiers without changing existing mappings", () => {
    expect(PUBLICATION_TIERS.company_filing).toBe(0);
    expect(PUBLICATION_TIERS.trade_association).toBe(1);
    expect(PUBLICATION_TIERS.commissioned_research).toBe(2);
    expect(PUBLICATION_TIERS.trade_press).toBe(3);
    expect(PUBLICATION_TIERS.generic_web).toBe(4);
    expect(PUBLICATION_TIERS.llm_prior).toBe(5);
    expect(publicationTierForSourceType("government_official")).toBe(0);
    expect(publicationTierForSourceType("research_institute")).toBe(1);
    expect(publicationTierForSourceType("academic")).toBe(1);
    expect(publicationTierForSourceType("broker_research")).toBe(2);
    expect(publicationTierForSourceType("unknown_type")).toBeNull();
    expect(sourceTypeForCategory("research_institute")).toBe("research_institute");
    expect(sourceTypeForCategory("broker_research")).toBe("broker_research");
    expect(sourceTypeForCategory("government_official")).toBe("government_official");
    expect(sourceTypeForCategory("market_research")).toBe("commissioned_research");
  });
});

describe("S1 pipeline Phase 2 source acquisition (injected fetch, stubbed LLM)", () => {
  test("full-text HTML quote-verified item becomes primarySource with metadata/quote/extractionSource", async () => {
    const url = "https://www.iea.org/reports/hydrogen-2026";
    const quote = "global hydrogen fuel cell market size was USD 12.5 billion in 2026";
    const text =
      "IEA hydrogen report 2026. " +
      "The global hydrogen fuel cell market size was USD 12.5 billion in 2026 and is expected to grow strongly. " +
      "Author: Jane Doe. Published 2026-07-01.";
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [{ title: "IEA Hydrogen Report", url, snippet: "snippet" }],
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => okResult(target, { text, title: "Hydrogen Report 2026" }),
    });
    llmStub.extractionItems = [
      {
        source_label: "IEA Hydrogen Report 2026",
        url,
        excerpt_index: 0,
        quote,
        size_b: 12.5,
        year: 2026,
        cagr: 0.08,
        source_type: "government_official",
        publisher: "IEA",
        report_title: "Hydrogen Report 2026",
        author: "Jane Doe",
        published_at: "2026-07-01",
        market_geography: "global",
        market_geography_evidence: "global hydrogen fuel cell market",
      },
    ];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.primarySource.url).toBe(url);
    expect(m.primarySource.quote).toBe(quote);
    expect(m.primarySource.extractionSource).toBe("full_text");
    expect(m.primarySource.publisher).toMatch(/IEA|국제에너지기구/);
    expect(m.primarySource.reportTitle).toBe("Hydrogen Report 2026");
    expect(m.primarySource.author).toBe("Jane Doe");
    expect(m.primarySource.publishedAt).toBe("2026-07-01");
    expect(m.primarySource.credibilityTier).toBe(1);
    expect(m.primarySource.sourceCategory).toBe("government_official");
    expect(m.primarySource.lineage).toMatchObject({ kind: "direct", depth: 0, verification: "quote_verified" });
    const source = (m.anchor.sources as Array<Record<string, unknown>>).find((s) => s.sourceUrl === url);
    expect(source?.quote).toBe(quote);
    expect(source?.extractionSource).toBe("full_text");
    expect(source?.sourceType).toBe("government_official");
    // Extraction call detail carries extractionSource/counts metadata (no raw text).
    const extractCall = llmStub.calls.find((c) => c.text.includes(EXTRACTION_MARKER));
    expect(extractCall?.agent.detail?.extractionSource).toBe("full_text");
    expect(extractCall?.agent.detail?.counts).toMatchObject({ excerpts: 1 });
    expect(JSON.stringify(extractCall?.agent.detail)).not.toContain("The global hydrogen fuel cell market");
  });

  test("unverified quote is rejected per-item and other items are still processed (pipeline success)", async () => {
    const urls = ["https://example.com/good", "https://example.com/bad"];
    const text = "The global hydrogen fuel cell market size was USD 12.5 billion in 2026 and grows.";
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: urls.map((url, i) => ({ title: `Report ${i}`, url, snippet: "s" })),
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => okResult(target, { text }),
    });
    llmStub.extractionItems = [
      {
        source_label: "Good",
        url: urls[0],
        excerpt_index: 0,
        quote: "global hydrogen fuel cell market size was USD 12.5 billion in 2026",
        size_b: 12.5,
        year: 2026,
        market_geography: "global",
      },
      {
        source_label: "Bad",
        url: urls[1],
        excerpt_index: 1,
        quote: "a quote that does not exist anywhere in the fetched document text",
        size_b: 9.9,
        year: 2026,
        market_geography: "global",
      },
    ];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.primarySource.url).toBe(urls[0]);
    expect(m.anchor.total).toBe(12.5);
    const sources = m.anchor.sources as Array<{ sourceUrl?: string }>;
    expect(sources.some((s) => s.sourceUrl === urls[1])).toBe(false);
  });

  test("snippet path stays compatible when fetch fails (extractionSource snippet)", async () => {
    const url = "https://example.com/snippet-report";
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [{ title: "Snippet report", url, snippet: "2026 global market size 10B" }],
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => failedResult(target, "inaccessible"),
    });
    llmStub.extractionItems = [
      {
        source_label: "Snippet report",
        url,
        excerpt_index: 0,
        size_b: 10,
        year: 2026,
        source_type: "trade_association",
        market_geography: "global",
      },
    ];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.primarySource.url).toBe(url);
    expect(m.primarySource.extractionSource).toBe("snippet");
    const source = (m.anchor.sources as Array<Record<string, unknown>>).find((s) => s.sourceUrl === url);
    expect(source?.extractionSource).toBe("snippet");
  });

  test("robots_disallowed / inaccessible / pdf_text_empty skips are recorded in failure diagnostics", async () => {
    const sources = [
      { title: "Robots", url: "https://example.com/robots" },
      { title: "Blocked", url: "https://example.com/blocked" },
      { title: "Empty PDF", url: "https://example.com/empty.pdf" },
    ];
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: sources.map((s) => ({ ...s, snippet: "s" })),
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => {
        if (target.endsWith("/robots")) return failedResult(target, "robots_disallowed");
        if (target.endsWith("/blocked")) return failedResult(target, "inaccessible");
        return failedResult(target, "pdf_text_empty", "pdf");
      },
    });
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ skipped: Array<{ reason: string; url?: string }> }>;
    const reasons = rounds.flatMap((r) => r.skipped.map((s) => s.reason));
    expect(reasons).toContain("robots_disallowed");
    expect(reasons).toContain("inaccessible");
    expect(reasons).toContain("pdf_text_empty");
    expect((search.totals as Record<string, number>).fetches).toBeGreaterThanOrEqual(3);
  });

  test("fetch budget is shared across rounds and capped at maxFetchesPerStage with budget_exhausted", async () => {
    const sources = Array.from({ length: 10 }, (_, i) => ({
      title: `Report ${i}`,
      url: `https://example.com/report-${i}`,
      snippet: "s",
    }));
    wr.setWebResearchOverrideForTests({ configured: true, sources });
    let fetchCalls = 0;
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => {
        fetchCalls++;
        return okResult(target, { text: `Full text for ${target} with no numbers.` });
      },
    });
    llmStub.extractionItems = [];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    expect(fetchCalls).toBeLessThanOrEqual(S1_SEARCH_BUDGET.maxFetchesPerStage);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ skipped: Array<{ reason: string }> }>;
    const reasons = rounds.flatMap((r) => r.skipped.map((s) => s.reason));
    expect(reasons).toContain("budget_exhausted");
    expect((search.totals as Record<string, number>).fetches).toBe(fetchCalls);
  });

  test("republished duplicate documents are deduped with duplicate_republished skip", async () => {
    const urls = ["https://example.com/original", "https://example.com/republished"];
    const body =
      "The global hydrogen fuel cell market size was USD 12.5 billion in 2026 and is expected to grow strongly. ".repeat(
        4,
      );
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: urls.map((url, i) => ({ title: `Report ${i}`, url, snippet: "s" })),
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => okResult(target, { text: body, title: "Same Report" }),
    });
    llmStub.extractionItems = [];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ skipped: Array<{ reason: string; url?: string }> }>;
    expect(rounds.some((r) => r.skipped.some((s) => s.reason === "duplicate_republished"))).toBe(true);
  });

  test("citation snowballing: original fetched & quote verified → lineage item in payload pool", async () => {
    const citingUrl = "https://kdi.re.kr/reports/citing-report";
    const originalUrl = "https://www.iea.org/reports/global-ev-outlook-2025";
    const quote = "global hydrogen fuel cell market size was USD 12.5 billion in 2026";
    const citingText =
      `The global hydrogen fuel cell market size was USD 12.5 billion in 2026.\n` +
      `References\n[1] IEA (2025), Global EV Outlook 2025, ${originalUrl}`;
    const originalText =
      `Global EV Outlook 2025. The global hydrogen fuel cell market size was USD 12.5 billion in 2026, ` +
      `according to the international outlook.`;
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [{ title: "KDI citing report", url: citingUrl, snippet: "s" }],
    });
    const fetched: string[] = [];
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => {
        fetched.push(target);
        if (target === citingUrl) {
          return okResult(target, {
            text: citingText,
            title: "KDI 산업 리포트",
            links: [{ href: originalUrl, text: "Global EV Outlook 2025" }],
          });
        }
        if (target === originalUrl) {
          return okResult(target, { text: originalText, title: "Global EV Outlook 2025" });
        }
        return failedResult(target, "inaccessible");
      },
      referenceSearch: async () => [],
    });
    llmStub.extractionItems = [
      {
        source_label: "KDI citing report",
        url: citingUrl,
        excerpt_index: 0,
        quote,
        size_b: 12.5,
        year: 2026,
        market_geography: "global",
        market_geography_evidence: "global hydrogen fuel cell market",
      },
    ];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    const sources = m.anchor.sources as Array<Record<string, unknown>>;
    const lineageSource = sources.find(
      (s) => s.lineage && (s.lineage as Record<string, unknown>).kind === "cited_reference",
    );
    expect(lineageSource).toBeDefined();
    expect(lineageSource?.sourceUrl).toBe(originalUrl);
    expect(lineageSource?.quote).toBe(quote);
    expect(lineageSource?.sourceType).toBe("government_official");
    expect(lineageSource?.lineage).toMatchObject({
      kind: "cited_reference",
      depth: 1,
      citedFromUrl: citingUrl,
      resolution: "explicit_url",
      verification: "quote_verified",
    });
    expect(fetched).toContain(originalUrl);
    // Original source is preferred as primary over the citing report.
    expect(m.primarySource.url).toBe(originalUrl);
  });

  test("citation snowballing skips unresolved/inaccessible/cycle/depth_limit deterministically", async () => {
    const urlA = "https://kdi.re.kr/reports/a";
    const urlB = "https://www.iea.org/reports/b";
    const urlC = "https://www.iea.org/reports/c";
    const urlD = "https://www.iea.org/reports/d";
    const textA =
      `Report A.\nReferences\n[1] Missing source (2024) with no locator\n` +
      `[2] IEA (2025), Report B, ${urlB}\n[3] Self cycle, ${urlA}`;
    const textB = `Report B. The global hydrogen market outlook.\nReferences\n[1] IEA (2025), Report C, ${urlC}`;
    const textC = `Report C. The global hydrogen market outlook.\nReferences\n[1] IEA (2025), Report D, ${urlD}`;
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [{ title: "Report A", url: urlA, snippet: "s" }],
    });
    const fetched: string[] = [];
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => {
        fetched.push(target);
        if (target === urlA) return okResult(target, { text: textA, title: "Report A" });
        if (target === urlB) return okResult(target, { text: textB, title: "Report B" });
        if (target === urlC) return okResult(target, { text: textC, title: "Report C" });
        return failedResult(target, "inaccessible");
      },
      referenceSearch: async () => [],
    });
    llmStub.extractionItems = [];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const search = failureDetailOf(aid).search as Record<string, unknown>;
    const rounds = search.rounds as Array<{ skipped: Array<{ reason: string }> }>;
    const reasons = rounds.flatMap((r) => r.skipped.map((s) => s.reason));
    expect(reasons).toContain("unresolved");
    expect(reasons).toContain("already_visited");
    expect(reasons).toContain("depth_limit");
    expect(fetched).toContain(urlB);
    expect(fetched).toContain(urlC);
  });
});

describe("S1 step 5-B forecast coherence gate", () => {
  const forecastUrl = "https://example.com/forecast-report";

  function setupForecastScenario(forecastItems: Array<Record<string, unknown>>): string {
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [
        {
          title: "Research and Markets report",
          url: forecastUrl,
          snippet: "2026 30.03B CAGR 5.2% 2030 141.75B 52.7% 36.5B 5.0%",
        },
      ],
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => failedResult(target, "inaccessible"),
    });
    llmStub.extractionItems = [
      {
        source_label: "Research and Markets",
        url: forecastUrl,
        excerpt_index: 0,
        size_b: 30.03,
        year: 2026,
        cagr: 0.052,
        source_type: "commissioned_research",
        market_geography: "global",
        market_geography_evidence: "global traffic signal market",
      },
    ];
    llmStub.forecastItems = forecastItems;
    return insertAnalysis({ geography: "global", countryIso: "us" });
  }

  test("assessForecastCoherence: implied/stated mismatch rejects; no-CAGR stated mismatch rejects; legacy no-CAGR passes", () => {
    const incoherent = assessForecastCoherence({
      sourceLabel: "Research and Markets",
      fc: { targetYear: 2030, sizeB: 141.75, cagr: 0.527 },
      primary: { year: 2026, sizeB: 30.03, statedCagr: 0.052 },
    });
    expect(incoherent.coherent).toBe(false);
    expect(incoherent.reason).toBe("stated_cagr_gap");
    const coercedByImplied = assessForecastCoherence({
      sourceLabel: "Research and Markets",
      fc: { targetYear: 2030, sizeB: 141.75 },
      primary: { year: 2026, sizeB: 30.03, statedCagr: 0.052 },
    });
    expect(coercedByImplied.coherent).toBe(false);
    expect(coercedByImplied.reason).toBe("implied_cagr_gap");
    const coherent = assessForecastCoherence({
      sourceLabel: "Research and Markets",
      fc: { targetYear: 2030, sizeB: 36.5, cagr: 0.05 },
      primary: { year: 2026, sizeB: 30.03, statedCagr: 0.052 },
    });
    expect(coherent.coherent).toBe(true);
    const legacy = assessForecastCoherence({
      sourceLabel: "Primary",
      fc: { targetYear: 2030, sizeB: 42.5 },
      primary: { year: 2026, sizeB: 12, statedCagr: null },
    });
    expect(legacy.coherent).toBe(true);
  });

  test("incoherent forecast (141.75B @2030, 52.7%) is rejected: no externalForecast/calibration, warning stored, topDownCagr stays 5.2", async () => {
    const aid = setupForecastScenario([
      {
        source_label: "Research and Markets",
        url: forecastUrl,
        excerpt_index: 0,
        target_year: 2030,
        size_b: 141.75,
        year: 2026,
        base_year: 2026,
        base_size_b: 30.03,
        cagr: 0.527,
      },
    ]);
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.anchor.total).toBe(30.03);
    expect(m.externalForecast).toBeUndefined();
    expect(m.calibration).toBeUndefined();
    expect(m.consistency.topDownCagr).toBeCloseTo(5.2, 5);
    const warnings = (m.consistency.warnings ?? []) as Array<{ code: string; detail: string; section?: string }>;
    const warning = warnings.find((w) => w.code === "forecast_incoherent");
    expect(warning).toBeDefined();
    expect(warning?.section).toBe("consistency");
    expect(proseKo(warning?.detail)).toContain("Research and Markets");
    expect(proseKo(warning?.detail)).toContain("2030");
    expect(proseKo(warning?.detail)).toContain("141.75");
    expect(proseKo(warning?.detail)).toContain("52.70%");
    expect(proseKo(warning?.detail)).toContain("5.20%");
    // No gapAnalysis / calibration-driver LLM call and no auto-saved reference.
    expect(llmStub.calls.some((c) => c.text.includes("Our estimate (extrapolated from historical growth"))).toBe(false);
    expect(llmStub.calls.some((c) => c.text.includes("Attribute the growth-rate gap"))).toBe(false);
    const refs = db
      .query(
        "SELECT COUNT(*) AS n FROM market_external_reference WHERE industry_id = ? AND created_by = 'market-sizing-pipeline'",
      )
      .get(industryId) as { n: number };
    expect(refs.n).toBe(0);
  });

  test("forecast without cagr but inconsistent with primary stated CAGR (141.75B vs 5.2%) is rejected", async () => {
    const aid = setupForecastScenario([
      {
        source_label: "Research and Markets",
        url: forecastUrl,
        excerpt_index: 0,
        target_year: 2030,
        size_b: 141.75,
        year: 2026,
      },
    ]);
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.externalForecast).toBeUndefined();
    expect(m.calibration).toBeUndefined();
    const warnings = (m.consistency.warnings ?? []) as Array<{ code: string; detail: string }>;
    expect(warnings.some((w) => w.code === "forecast_incoherent" && proseKo(w.detail).includes("implied CAGR"))).toBe(
      true,
    );
  });

  test("same publisher's different report (Research and Markets 5851154 vs primary 5939120) is rejected by strict URL identity; primary report forecast accepted", async () => {
    const primaryUrl = "https://www.researchandmarkets.com/reports/5939120/traffic-signals-market-report";
    const wrongUrl = "https://www.researchandmarkets.com/report/traffic-signal-controller";
    wr.setWebResearchOverrideForTests({
      configured: true,
      sources: [
        {
          title: "Traffic Signals Market Report 2026",
          url: primaryUrl,
          snippet: "2026 30.03B CAGR 5.2% 2030 36.81B",
        },
        {
          title: "Traffic Signal Controller Market Report 2026",
          url: wrongUrl,
          snippet: "2026 26.06B CAGR 52.7% 2030 141.75B",
        },
      ],
    });
    pipeline.setSourceAcquisitionDepsForTests({
      fetch: async (target) => failedResult(target, "inaccessible"),
    });
    llmStub.extractionItems = [
      {
        source_label: "Research and Markets",
        url: primaryUrl,
        excerpt_index: 0,
        size_b: 30.03,
        year: 2026,
        cagr: 0.052,
        source_type: "commissioned_research",
        market_geography: "global",
        market_geography_evidence: "global traffic signal market",
      },
    ];
    // Forecast extraction returns the wrong same-publisher report FIRST, then the primary report.
    llmStub.forecastItems = [
      {
        source_label: "Research and Markets",
        url: wrongUrl,
        excerpt_index: 1,
        target_year: 2030,
        size_b: 141.75,
        year: 2026,
        cagr: 0.527,
      },
      {
        source_label: "Research and Markets",
        url: primaryUrl,
        excerpt_index: 0,
        target_year: 2030,
        size_b: 36.81,
        year: 2026,
        cagr: 0.052,
      },
    ];
    const aid = insertAnalysis({ geography: "global", countryIso: "us" });
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.primarySource.url).toBe(primaryUrl);
    expect(m.externalForecast).toBeDefined();
    expect(m.externalForecast.sourceUrl).toBe(primaryUrl);
    expect(m.externalForecast.targetYear).toBe(2030);
    expect(m.externalForecast.marketSize).toBe(36.81);
    expect(m.externalForecast.cagr).toBeCloseTo(0.052, 6);
    const warnings = (m.consistency.warnings ?? []) as Array<{ code: string; detail: string }>;
    const mismatch = warnings.find((w) => w.code === "forecast_source_mismatch");
    expect(mismatch).toBeDefined();
    expect(proseKo(mismatch?.detail)).toContain("different_report");
    expect(proseKo(mismatch?.detail)).toContain("5939120");
    expect(proseKo(mismatch?.detail)).toContain("traffic-signal-controller");
    expect(warnings.some((w) => w.code === "forecast_incoherent")).toBe(false);
    // The step 5-B search query carries report-specific identifier (report ID) not just publisher label.
    expect(llmStub.calls.some((c) => c.text.includes("5939120"))).toBe(true);
    // Coherence gate accepts 36.81@2030@5.2% and still rejects 141.75@2030@52.7%.
    expect(
      assessForecastCoherence({
        sourceLabel: "Research and Markets",
        fc: { targetYear: 2030, sizeB: 36.81, cagr: 0.052 },
        primary: { year: 2026, sizeB: 30.03, statedCagr: 0.052 },
      }).coherent,
    ).toBe(true);
    expect(
      assessForecastCoherence({
        sourceLabel: "Research and Markets",
        fc: { targetYear: 2030, sizeB: 141.75, cagr: 0.527 },
        primary: { year: 2026, sizeB: 30.03, statedCagr: 0.052 },
      }).coherent,
    ).toBe(false);
  });

  test("coherent forecast (~36.5B @2030, ~5.0%) is accepted and computes externalForecast/calibration", async () => {
    const aid = setupForecastScenario([
      {
        source_label: "Research and Markets",
        url: forecastUrl,
        excerpt_index: 0,
        target_year: 2030,
        size_b: 36.5,
        year: 2026,
        cagr: 0.05,
      },
    ]);
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = payloadOf(aid).matrix;
    expect(m.externalForecast).toBeDefined();
    expect(m.externalForecast.sourceLabel).toBe("Research and Markets");
    expect(m.externalForecast.targetYear).toBe(2030);
    expect(m.externalForecast.marketSize).toBe(36.5);
    expect(m.externalForecast.cagr).toBeCloseTo(0.05, 6);
    expect(m.calibration).toBeDefined();
    expect(m.consistency.topDownCagr).toBeCloseTo(5.2, 5);
    const warnings = (m.consistency.warnings ?? []) as Array<{ code: string }>;
    expect(warnings.some((w) => w.code === "forecast_incoherent")).toBe(false);
  });
});
