// @version 1.0.0
/**
 * S1 pipeline integration (stubbed LLM): single-source domestic/global runs,
 * composition gate F=P block / F≠P degraded, failure store, reference conflict
 * waiver, domestic KR-only country row, national_uniform.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe, mock } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { proseKo, proseListKo, summaryKo, pendingKo } from "./helpers/prose-render.ts";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-pipeline-integration.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const ENV_KEYS = [
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "CHROME_PATH",
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
] as const;
const ENV_ORIGINALS = ENV_KEYS.map((k) => [k, process.env[k]] as const);
process.env.TAVILY_API_KEY = "";
delete process.env.BRAVE_SEARCH_API_KEY;
delete process.env.SERPER_API_KEY;
process.env.WEB_SEARCH_DDG_ENABLED = "false";
delete process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
delete process.env.CHROME_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
let scenario:
  | "domestic_segmented"
  | "domestic_no_source"
  | "fp_fail"
  | "fdiff_degraded"
  | "national_uniform"
  | "ref_conflict" = "domestic_segmented";
const prompts: string[] = [];
const agentCalls: Array<{
  key: string;
  purpose: string;
  contextType?: string;
  contextId?: string;
  detail?: Record<string, unknown>;
}> = [];
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const WEB_EXCERPT_SOURCES = [
  {
    title: "검증 웹 출처 1",
    url: "https://example.com/alpha-market-report",
    snippet: "시장 규모 및 구성 검증 발췌 1: 2026년 100B 50B 2030년 150B CAGR 8.0% 6.0% 11.0%",
  },
  {
    title: "검증 웹 출처 2",
    url: "https://example.com/beta-market-report",
    snippet: "시장 규모 및 구성 검증 발췌 2: 2026년 105B CAGR 8.0%",
  },
];

function sourcesForScenario(scn: typeof scenario): Array<Record<string, unknown>> {
  if (scn === "domestic_segmented" || scn === "domestic_no_source") {
    return [
      {
        label: scn === "domestic_no_source" ? "Global only report" : "KR SIA 2026",
        estimate: 100,
        year: 2026,
        cagr: 0.08,
        status: "consensus",
        source_type: "trade_association",
        market_geography_evidence: scn === "domestic_no_source" ? "global market size" : "South Korea market size",
        ...(scn === "domestic_segmented"
          ? {
              segment_split: [
                { label: "Construction", share_pct: 40, cagr: 0.07 },
                { label: "Mining", share_pct: 60, cagr: 0.09 },
              ],
            }
          : {}),
      },
    ];
  }
  if (scn === "national_uniform") {
    return [
      {
        label: "KR national source",
        estimate: 50,
        year: 2026,
        cagr: 0.06,
        status: "consensus",
        source_type: "trade_association",
        market_geography_evidence: "South Korea market size",
      },
    ];
  }
  if (scn === "fp_fail") {
    return [
      {
        label: "SIA 2026",
        estimate: 100,
        year: 2026,
        cagr: 0.11,
        status: "consensus",
        source_type: "trade_association",
        market_geography_evidence: "global market size",
        segment_split: [
          { label: "Construction", share_pct: 50, cagr: 0.08 },
          { label: "Mining", share_pct: 50, cagr: 0.08 },
        ],
      },
    ];
  }
  return [
    {
      label: "SIA 2026",
      estimate: 100,
      year: 2026,
      cagr: 0.11,
      status: "consensus",
      source_type: "company_filing",
      market_geography_evidence: "global market size",
    },
    {
      label: "WSTS segments",
      estimate: 105,
      year: 2026,
      cagr: 0.08,
      status: "consensus",
      source_type: "trade_association",
      market_geography_evidence: "global market size",
      segment_split: [
        { label: "Construction", share_pct: 50, cagr: 0.08 },
        { label: "Mining", share_pct: 50, cagr: 0.08 },
      ],
    },
  ];
}

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => true,
  completeOrFallback: (
    messages: unknown,
    _fallback: unknown,
    opts?: { maxTokens?: number; agent?: (typeof agentCalls)[number] },
  ) => {
    const text = JSON.stringify(messages);
    prompts.push(text);
    if (opts?.agent) agentCalls.push(opts.agent);
    if (opts?.maxTokens === 400) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      if (
        text.includes("published by the primary source") &&
        (scenario === "fp_fail" || scenario === "fdiff_degraded")
      ) {
        return Promise.resolve({
          source: "llm" as const,
          text: JSON.stringify({
            items: [
              {
                excerpt_index: 0,
                url: WEB_EXCERPT_SOURCES[0].url,
                source_label: "SIA 2026",
                target_year: 2030,
                size_b: 150,
                year: 2026,
                base_year: 2026,
                base_size_b: 100,
                cagr: 0.11,
              },
            ],
          }),
        });
      }
      const items = sourcesForScenario(scenario).map((s, i) => ({
        excerpt_index: i,
        url: WEB_EXCERPT_SOURCES[i % WEB_EXCERPT_SOURCES.length].url,
        source_label: s.label,
        size_b: s.estimate,
        year: s.year,
        ...(typeof s.cagr === "number" ? { cagr: s.cagr } : {}),
        source_type: s.source_type,
        market_geography_evidence: s.market_geography_evidence,
        ...(Array.isArray(s.segment_split) ? { segment_split: s.segment_split } : {}),
      }));
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items }) });
    }
    if (text.includes("Analyze where this industry sits in the value chain")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          position: "midstream",
          note: "x",
          relatedIndustries: [],
          segments: [
            { code: "construction", label: "건설" },
            { code: "mining", label: "광산" },
          ],
        }),
      });
    }
    if (text.includes("Analyze the competitive structure of this market")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({ structure: "경쟁적", players: [] }),
      });
    }
    if (text.includes("Provide estimates from 3 source perspectives")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({ sources: sourcesForScenario(scenario) }),
      });
    }
    if (text.includes("Estimate the weight of each region and the segment mix")) {
      const codes = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
      const segs = text.includes("construction") ? ["construction", "mining"] : ["national_total"];
      const regions = codes.map((code, i) => ({
        code,
        weight: i === 0 ? 20 : 16,
        mix: Object.fromEntries(segs.map((sg) => [sg, 50])),
        adjustment: "충분히 구체적인 배분 근거 문장입니다",
      }));
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ regions }) });
    }
    if (text.includes("publicly reported future market forecast")) {
      if (scenario === "fp_fail" || scenario === "fdiff_degraded") {
        return Promise.resolve({
          source: "llm" as const,
          text: JSON.stringify({
            available: true,
            sourceLabel: "SIA 2026",
            targetYear: 2030,
            marketSize: 150,
            cagr: 0.11,
            note: "x",
          }),
        });
      }
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ available: false }) });
    }
    return Promise.resolve({ source: "llm" as const, text: JSON.stringify({}) });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const pipeline = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const wr = await import("../../app/web-next/lib/web-research.ts");
wr.setWebProvidersForTests([]);
wr.setWebResearchOverrideForTests({ configured: true, sources: WEB_EXCERPT_SOURCES });

const NOW = new Date().toISOString();
const industryId = ulid();

beforeAll(() => {
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99803",
    "S1 파이프라인 테스트 산업",
    "s1 pipeline test",
    NOW,
  ]);
});

afterAll(() => {
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  wr.setWebProvidersForTests(null);
  wr.setWebResearchOverrideForTests(null);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  for (const [k, v] of ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function newAnalysis(
  geography: "domestic" | "global" | null,
  outputLocale?: string,
  indId: string = industryId,
): string {
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, output_locale) VALUES (?,?,?,?,?,?,?)",
    [aid, indId, "in_progress", "test", NOW, geography, outputLocale ?? null],
  );
  return aid;
}

const versionsOf = (aid: string) =>
  db
    .query("SELECT version_no, payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no")
    .all(aid) as Array<{
    version_no: number;
    payload: string;
  }>;
const failuresOf = (aid: string) =>
  db
    .query("SELECT code, route, version_attempt FROM market_sizing_run_failure WHERE analysis_id = ?")
    .all(aid) as Array<{
    code: string;
    route: string;
    version_attempt: number;
  }>;
const matrixOf = (aid: string) => JSON.parse(versionsOf(aid)[0].payload).matrix;

describe("pipeline single-source pinning (stubbed LLM)", () => {
  test("domestic segmented: KR single axis, external segment shares/CAGRs, KR country row, sourcePinning", async () => {
    scenario = "domestic_segmented";
    agentCalls.length = 0;
    const aid = newAnalysis("domestic");
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    // D-16/D-17: stable catalog purposes + analysis/search_run_id detail metadata.
    const ask = agentCalls.find((c) => c.purpose === "S1 시장규모 산정 — 근거 기반 도출");
    expect(ask).toBeDefined();
    expect(ask!.contextType).toBe("market_sizing_analysis");
    expect(ask!.contextId).toBe(aid);
    expect(ask!.detail?.analysis_id).toBe(aid);
    expect(typeof ask!.detail?.search_run_id).toBe("string");
    expect(ask!.detail?.stage).toBe("S1");
    expect(agentCalls.every((c) => !c.purpose.startsWith("S1 파이프라인 —"))).toBe(true);
    const extraction = agentCalls.find((c) => c.purpose === "S1 데이터 출처 검색 — 웹 발췌 시장규모 추출");
    expect(extraction).toBeDefined();
    expect(extraction!.detail).toMatchObject({ role: "excerpt_extract", step: "anchor", analysis_id: aid });
    const summary = agentCalls.find((c) => c.purpose === "S1 시장규모 단계 요약");
    expect(summary).toBeDefined();
    expect(summary!.detail).toMatchObject({ role: "summarize", step: "structure", analysis_id: aid });
    expect(summary!.detail?.title).toBe("시장 구조 정의");
    const m = matrixOf(aid);
    expect(m.marketGeography).toBe("domestic");
    expect(m.domesticGrowthMode).toBe("segmented");
    expect(m.regions).toHaveLength(1);
    expect(m.regions[0].code).toBe("KR");
    expect(m.regions[0].weight).toBe(100);
    expect(m.anchor.total).toBe(100);
    expect(m.baseline2026.KR.construction).toBeCloseTo(40, 2);
    expect(m.baseline2026.KR.mining).toBeCloseTo(60, 2);
    expect(m.cagrBase.KR.construction).toBeCloseTo(0.07, 6);
    expect(m.cagrBase.KR.mining).toBeCloseTo(0.09, 6);
    expect(m.sourcePinning.state).toBe("pinned");
    expect(m.sourcePinning.regionAxis.source).toBe("domestic_kr");
    expect(m.sourcePinning.segmentAxis.sourceLabel).toBe("KR SIA 2026");
    expect(m.anchor.regionPrior.state).toBe("not_applicable");
    expect(m.primarySource.label).toBe("KR SIA 2026");
    expect(m.sourcePinning.countryCapture.status).toBe("captured");
    expect(m.sourcePinning.countryCapture.capturedRows).toBe(1);
    const rows = db
      .query(
        "SELECT iso_code, value, market_geography, value_status FROM fact_market_country_observation WHERE analysis_id = ?",
      )
      .all(aid) as Array<{ iso_code: string; value: number; market_geography: string; value_status: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ iso_code: "KR", value: 100, market_geography: "domestic", value_status: "stated" });
  });

  test("domestic national_uniform: uniform c_N across segments, synthetic national_total, non_independent label", async () => {
    scenario = "national_uniform";
    const aid = newAnalysis("domestic");
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const m = matrixOf(aid);
    expect(m.domesticGrowthMode).toBe("national_uniform");
    expect(m.segments.map((s: { code: string }) => s.code)).toEqual(["national_total"]);
    expect(m.cagrBase.KR.national_total).toBeCloseTo(0.06, 6);
    expect(m.regions[0].mix).toEqual({ national_total: 100 });
    expect(m.sourcePinning.segmentAxis.source).toBe("national_uniform");
    expect(proseKo(m.consistency.tolerance)).toContain("non_independent");
  });

  test("domestic with only a global source → blocked domestic_source_unavailable, failure row, no version", async () => {
    scenario = "domestic_no_source";
    const aid = newAnalysis("domestic");
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow();
    expect(versionsOf(aid).length).toBe(0);
    const rows = failuresOf(aid);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ code: "domestic_source_unavailable", route: "pipeline", version_attempt: 1 });
    const detail = JSON.parse(
      (
        db.query("SELECT detail_json FROM market_sizing_run_failure WHERE analysis_id = ?").get(aid) as {
          detail_json: string;
        }
      ).detail_json,
    );
    expect(detail.externalCandidateCount).toBe(1);
    expect(detail.candidates.some((c: { reason: string }) => c.reason === "scope_mismatch")).toBe(true);
  });

  test("F=P coherence failure (11% stated vs 8% composed) → blocked SOURCE_COHERENCE, no version", async () => {
    scenario = "fp_fail";
    const aid = newAnalysis("global");
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/SOURCE_COHERENCE/);
    expect(versionsOf(aid).length).toBe(0);
    const rows = failuresOf(aid);
    expect(rows[0].code).toBe("SOURCE_COHERENCE");
    const detail = JSON.parse(
      (
        db.query("SELECT detail_json FROM market_sizing_run_failure WHERE analysis_id = ?").get(aid) as {
          detail_json: string;
        }
      ).detail_json,
    );
    expect(detail.coherence.status).toBe("fail");
    expect(detail.coherence.gapPpPerYear).toBeCloseTo(3, 1);
    expect(detail.coherence.compositionOrigin).toBe("primary");
  });

  test("F≠P coherence failure saves degraded + label, segment source fallback recorded", async () => {
    scenario = "fdiff_degraded";
    const aid = newAnalysis("global");
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(versionsOf(aid).length).toBe(1);
    const m = matrixOf(aid);
    expect(m.sourcePinning.state).toBe("degraded");
    expect(m.sourcePinning.degradation.code).toBe("segment_source_divergence");
    expect(m.sourcePinning.coherence.status).toBe("fail");
    expect(m.sourcePinning.coherence.compositionOrigin).toBe("segment_source");
    expect(m.sourcePinning.segmentSource.label).toBe("WSTS segments");
    expect(m.primarySource.label).toBe("SIA 2026");
    expect(m.anchor.total).toBe(100);
    expect(m.sourcePinning.waived).toBe(false);
    expect(m.sourcePinning.waiver).toBeNull();
    expect(failuresOf(aid).length).toBe(0);
  });

  test("user recorded reference scope mismatch blocks unless a human waiver exists", async () => {
    scenario = "ref_conflict";
    const aid = newAnalysis("global");
    const refId = "mer-conflict-ref";
    db.run(
      `INSERT INTO market_external_reference (id, industry_id, version_no, source_label, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, market_geography, base_year, base_size_b)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        refId,
        industryId,
        500,
        "Domestic user ref",
        2030,
        8,
        100 * 1.08 ** 4,
        "user",
        "test",
        NOW,
        "domestic",
        2026,
        100,
      ],
    );
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/reference_scope_mismatch/);
    expect(versionsOf(aid).length).toBe(0);
    const fails = failuresOf(aid);
    expect(fails[0].code).toBe("reference_scope_mismatch");

    // Retire/waive: add human waiver for reference_conflict on the reference id
    const { createWaiver } = await import("../../app/web-next/lib/market-waiver.ts");
    createWaiver(db, {
      industryId,
      analysisId: aid,
      scope: "reference_conflict",
      subjectKey: refId,
      actor: "s1ana",
      reason: "사람이 참조 충돌 예외 승인",
      decId: "DEC-20261214-09",
      at: NOW,
    });
    const aid2 = newAnalysis("global");
    // waiver matched analysisId-specific first row; create one for aid2 too (industry-level analysisId null alternative)
    createWaiver(db, {
      industryId,
      analysisId: null,
      scope: "reference_conflict",
      subjectKey: refId,
      actor: "s1ana",
      reason: "산업 단위 예외",
      decId: "DEC-20261214-09",
      at: NOW,
    });
    await expect(pipeline.runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const m = matrixOf(aid2);
    expect(m.sourcePinning.waiver?.reason).toBe("산업 단위 예외");
    expect(m.sourcePinning.waived).toBe(true);
    // clean up active reference so later tests (none after) unaffected
    db.run("UPDATE market_external_reference SET superseded_at = ? WHERE industry_id = ?", [NOW, industryId]);
  });

  test("analysis output_locale en renders English directives and records detail.outputLocale on every S1 call", async () => {
    scenario = "domestic_segmented";
    agentCalls.length = 0;
    prompts.length = 0;
    const enIndustryId = ulid();
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      enIndustryId,
      "99804",
      "S1 로케일 테스트 산업",
      "s1 locale test",
      NOW,
    ]);
    const aid = newAnalysis("domestic", "en", enIndustryId);
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(prompts.length).toBeGreaterThan(0);
    const joined = prompts.join("\n");
    expect(joined).toContain("Write every narrative value in English.");
    expect(joined).not.toContain("Write every narrative value in Korean.");
    expect(agentCalls.length).toBeGreaterThan(0);
    for (const call of agentCalls) expect(call.detail?.outputLocale).toBe("en");

    // PR 7 write path: payload meta.outputLocale, deterministic prose codes,
    // changelog/confidence_basis encoded refs, and localized_content source rows
    // in the same transaction as the immutable version.
    const version = db
      .query(
        "SELECT id, payload, changelog, confidence_basis FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1",
      )
      .get(aid) as { id: string; payload: string; changelog: string; confidence_basis: string };
    const parsed = JSON.parse(version.payload) as {
      meta?: { outputLocale?: string; changelog?: any };
      matrix: any;
      stepSummaries: any[];
    };
    expect(parsed.meta?.outputLocale).toBe("en");
    expect(parsed.meta?.changelog).toMatchObject({ code: "payload.s1.changelog.first", params: {} });
    expect(parsed.matrix.consistency.tolerance).toMatchObject({ code: expect.stringMatching(/^payload\.s1\./) });
    expect(parsed.stepSummaries[0].pendingInputs[0]).toMatchObject({ code: "payload.s1.pending.hops" });
    expect(JSON.parse(version.changelog)).toMatchObject({ code: "payload.s1.changelog.first" });
    expect(JSON.parse(version.confidence_basis)).toMatchObject({
      code: expect.stringMatching(/^payload\.s1\.confidence_basis\./),
    });
    const localized = db
      .query(
        "SELECT id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status, source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at FROM localized_content WHERE entity_type = 'market_sizing_version' AND entity_id = ? ORDER BY field_path",
      )
      .all(version.id) as Array<Record<string, any>>;
    expect(localized.length).toBeGreaterThan(0);
    expect(localized.some((r) => r.field_path === "/stepSummaries/0/summary")).toBe(true);
    expect(localized.some((r) => r.field_path.includes("consistency/tolerance"))).toBe(false);
    for (const row of localized) {
      expect(row.entity_type).toBe("market_sizing_version");
      expect(row.entity_id).toBe(version.id);
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
      expect(row.source_hash).toBe(row.content_hash);
      expect(row.source_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.created_by).toBe("market-sizing-pipeline");
      expect(row.created_at).toBeTruthy();
      expect(row.id.length).toBeGreaterThan(10);
    }
    expect(localized.find((r) => r.field_path === "/stepSummaries/0/summary")?.prompt_key).toBe("s1.sizing_summarize");

    // Request-only policy: the en source version enqueues no automatic localization job.
    const jobs = db
      .query(
        "SELECT kind, resource_class, payload_json FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = ?",
      )
      .all(version.id) as Array<{ kind: string; resource_class: string; payload_json: string }>;
    expect(jobs).toHaveLength(0);
  });

  test("S1 rerun requested with locale en stores output_locale=en, en source rows and code fields (no automatic localize job)", async () => {
    scenario = "domestic_segmented";
    agentCalls.length = 0;
    prompts.length = 0;
    const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
    const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
    const userId = `s1-rerun-locale-${ulid().slice(0, 8)}`;
    const password = testPassword("s1-rerun-locale-123");
    await createUser(db, { userId, role: "analyst", password, createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
    db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [userId]);
    const login = await nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId, password }),
    });
    const cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];

    const enIndustryId = ulid();
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      enIndustryId,
      "99805",
      "S1 재실행 로케일 산업",
      "s1 rerun locale industry",
      NOW,
    ]);
    const aid = ulid();
    db.run(
      `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography, output_locale)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [aid, enIndustryId, "failed", 0, "v1", userId, NOW, null, "domestic", "ko"],
    );

    const rerun = await nextRequest(`/api/market-overview/analyses/${aid}/rerun`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "accept-language": "ko" },
      body: JSON.stringify({ locale: "en" }),
    });
    expect(rerun.status).toBe(200);

    // The route runs the pipeline detached; wait for the new immutable version.
    let version: { id: string; payload: string; changelog: string; confidence_basis: string } | null = null;
    for (let i = 0; i < 100; i++) {
      version = db
        .query(
          "SELECT id, payload, changelog, confidence_basis FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1",
        )
        .get(aid) as typeof version;
      if (version) break;
      await Bun.sleep(25);
    }
    expect(version).not.toBeNull();

    const analysis = db.query("SELECT output_locale, status FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      output_locale: string;
      status: string;
    };
    expect(analysis.output_locale).toBe("en");
    expect(analysis.status).toBe("completed");

    const parsed = JSON.parse(version!.payload) as {
      meta?: { outputLocale?: string };
      matrix: { consistency: { tolerance: unknown } };
      stepSummaries: Array<{ summary: string; summaryCodes?: unknown[]; pendingInputs: unknown[] }>;
    };
    expect(parsed.meta?.outputLocale).toBe("en");
    expect(parsed.matrix.consistency.tolerance).toMatchObject({
      code: expect.stringMatching(/^payload\.s1\.tolerance\./),
    });
    expect(parsed.stepSummaries[0]!.pendingInputs[0]).toMatchObject({
      code: expect.stringMatching(/^payload\.s1\./),
    });
    // Narrative summary is English (the mock returns English directives; the
    // stored narrative itself is free text, deterministic clauses are codes).
    expect(parsed.stepSummaries[0]!.summaryCodes).toBeDefined();

    const sourceRows = db
      .query(
        "SELECT field_path, locale, is_source, provenance, status FROM localized_content WHERE entity_type = 'market_sizing_version' AND entity_id = ?",
      )
      .all(version!.id) as Array<{
      field_path: string;
      locale: string;
      is_source: number;
      provenance: string;
      status: string;
    }>;
    expect(sourceRows.length).toBeGreaterThan(0);
    for (const row of sourceRows) {
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
    }
    expect(sourceRows.some((r) => r.field_path === "/stepSummaries/0/summary")).toBe(true);
    expect(sourceRows.some((r) => r.field_path.includes("consistency/tolerance"))).toBe(false);

    const jobs = db
      .query(
        "SELECT payload_json FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = ?",
      )
      .all(version!.id) as Array<{ payload_json: string }>;
    expect(jobs).toHaveLength(0);
  });
});
