/**
 * S1 growth-consensus staleness (design 2026-09-18-s1-growth-gap-calibration,
 * amendment 2026-11-12): the staleness comparator (recorded external reference
 * newer than the displayed analysis version), the rerun-CTA visibility modes
 * (gap-gated / staleness-gated / both / neither), the pipeline fallback fix —
 * a size-only (CAGR 0) auto-saved reference no longer suppresses the web/LLM
 * consensus fallback, and the CAGR-bearing reference path is unchanged —
 * lib-level against scratch SQLite, driven by the same stubbed LLM seam and
 * the network-free web-research override as market-sizing-web-grounding.test.ts.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, describe, afterAll, beforeEach, mock } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-growth-staleness.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

// LLM seam — same mock.module discipline as market-sizing-web-grounding.test.ts.
const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const llmStub: {
  armed: boolean;
  json: Record<string, unknown>;
  extractJson: Record<string, unknown>;
  prompts: string[];
} = {
  armed: false,
  json: {},
  extractJson: { items: [] },
  prompts: [],
};
mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => (llmStub.armed ? true : realIsLlmConfigured()),
  completeOrFallback: (messages: unknown, fallback: unknown, opts?: { maxTokens?: number }) => {
    if (!llmStub.armed) {
      return realCompleteOrFallback(
        messages as Parameters<typeof realCompleteOrFallback>[0],
        fallback as Parameters<typeof realCompleteOrFallback>[1],
        opts as Parameters<typeof realCompleteOrFallback>[2],
      );
    }
    const text = JSON.stringify(messages);
    llmStub.prompts.push(text);
    if (text.includes(EXTRACTION_MARKER)) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify(llmStub.extractJson) });
    }
    return Promise.resolve({
      source: "llm" as const,
      text: opts?.maxTokens === 400 ? "스텁 단계 요약 — 테스트 고정문" : JSON.stringify(llmStub.json),
    });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { appendExternalReference, supersedeExternalReference, isRetiredSource } = await import(
  "../../app/web-next/lib/market-calibration.ts"
);
const { runSizingPipeline } = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");
const { CONVERGENCE_GOAL_PCT, consensusCitesSupersededReference, referenceNewerThanVersion, rerunCtaMode } =
  await import("../../app/web-next/lib/market-reference-staleness.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();
const SOURCES = [
  {
    title: "글로벌 리서치 전망 리포트",
    url: "https://example.com/report-1",
    snippet: "2026년 글로벌 시장 규모는 12.8B 달러이며 2030년 42.5B 달러 전망, 연평균 성장률은 8.0%이다. 참고 12B.",
  },
];

afterAll(async () => {
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  resetDb();
  setWebResearchOverrideForTests(null);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

// ── C1: staleness comparator ──
describe("referenceNewerThanVersion — 참조 기록 시각 vs 표시 버전 생성 시각", () => {
  test("reference newer than the version is stale (banner)", () => {
    expect(referenceNewerThanVersion("2026-11-11T13:37:00.000Z", "2026-11-09T08:18:00.000Z")).toBe(true);
  });

  test("reference older than the version is not stale (reference already reflected)", () => {
    expect(referenceNewerThanVersion("2026-11-09T08:46:00.000Z", "2026-11-11T13:37:00.000Z")).toBe(false);
  });

  test("equal timestamps are not stale", () => {
    const ts = "2026-11-11T13:37:00.000Z";
    expect(referenceNewerThanVersion(ts, ts)).toBe(false);
  });

  test("missing or unparseable inputs fail closed to not-stale", () => {
    expect(referenceNewerThanVersion(null, NOW)).toBe(false);
    expect(referenceNewerThanVersion(NOW, undefined)).toBe(false);
    expect(referenceNewerThanVersion("", "")).toBe(false);
    expect(referenceNewerThanVersion("not-a-date", NOW)).toBe(false);
    expect(referenceNewerThanVersion(NOW, "not-a-date")).toBe(false);
  });
});

// ── C1b: superseded-reference comparator (design 2026-11-13 §3.3b) ──
describe("consensusCitesSupersededReference — 표시 버전 vs 폐기 시각", () => {
  test("version created BEFORE the supersede cites the retired row (the drone v4 case)", () => {
    // Verified real case: drone v4 created 2026-11-13 01:20, reference
    // superseded 2026-11-13 01:22 — v4's consensus still shows the old top-down.
    expect(consensusCitesSupersededReference("2026-11-13T01:22:00.000Z", "2026-11-13T01:20:00.000Z")).toBe(true);
  });

  test("version created AFTER the supersede does not cite the retired row (ladder resumed)", () => {
    expect(consensusCitesSupersededReference("2026-11-13T01:22:00.000Z", "2026-11-13T01:30:00.000Z")).toBe(false);
  });

  test("equal timestamps are not stale (fail-closed)", () => {
    const ts = "2026-11-13T01:22:00.000Z";
    expect(consensusCitesSupersededReference(ts, ts)).toBe(false);
  });

  test("missing or unparseable inputs fail closed to not-stale", () => {
    expect(consensusCitesSupersededReference(null, NOW)).toBe(false);
    expect(consensusCitesSupersededReference(NOW, undefined)).toBe(false);
    expect(consensusCitesSupersededReference("", "")).toBe(false);
    expect(consensusCitesSupersededReference("not-a-date", NOW)).toBe(false);
    expect(consensusCitesSupersededReference(NOW, "not-a-date")).toBe(false);
  });
});

// ── C2: rerun CTA visibility modes (goal line = 15) ──
describe("rerunCtaMode — 목표선 격차 게이트·staleness 조합별 CTA 표시", () => {
  test("goal line is the unified 15", () => {
    expect(CONVERGENCE_GOAL_PCT).toBe(15);
  });

  test("gap-gated only — the gap block owns the CTA at or above the goal line", () => {
    expect(rerunCtaMode(25, false)).toBe("gap");
    // boundary: gap 15.0 is unconverged → gap CTA
    expect(rerunCtaMode(15, false)).toBe("gap");
  });

  test("staleness-gated only — CTA appears without externalForecast/gap", () => {
    expect(rerunCtaMode(undefined, true)).toBe("staleness");
    // small gap below the 15% goal line — still staleness-driven
    expect(rerunCtaMode(5, true)).toBe("staleness");
    expect(rerunCtaMode(14.9, true)).toBe("staleness");
  });

  test("both — gap block keeps its CTA (no duplicate button)", () => {
    expect(rerunCtaMode(25, true)).toBe("gap");
  });

  test("neither — no CTA", () => {
    expect(rerunCtaMode(undefined, false)).toBe("none");
    expect(rerunCtaMode(14.9, false)).toBe("none");
  });
});

// ── C3: pipeline fallback ──
describe("runSizingPipeline — size-only 참조가 컨센서스 폴백을 막지 않는다 (C3)", () => {
  const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  const stubCompletion = (baseline?: Record<string, Record<string, number>>) => ({
    position: "midstream",
    note: "스텁 — 가치사슬 위치 고정",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
    // design 2026-12-14-region-share-benchmark-prior §7 D15 — 근거 없는 등가중·동일믹스
    // 표는 저장이 거부된다. 스텁은 "건전한 표"여야 하므로 권역마다 다른 가중치를 쓴다
    // (인자 평균 1.0 → 합 100).
    regions: REGION_CODES.map((r, i) => ({
      code: r,
      weight: Math.round((100 / REGION_CODES.length) * [1.6, 1.3, 1.0, 0.85, 0.7, 0.55][i] * 100) / 100,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "스텁 배분",
    })),
    ...(baseline === undefined ? {} : { baseline }),
    cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
    overrides: [],
  });

  const insertAnalysis = (nameKo: string): { aid: string; industryId: string } => {
    const indId = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [indId, nameKo, nameKo, NOW]);
    const aid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      aid,
      indId,
      "in_progress",
      "test",
      NOW,
    ]);
    return { aid, industryId: indId };
  };

  type MatrixShape = {
    consistency: { topDownCagr: number; source?: { label: string; url?: string; origin: string }; tolerance?: string };
  };
  const matrixOf = (aid: string): MatrixShape => {
    const stored = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string };
    return (JSON.parse(stored.payload) as { matrix: MatrixShape }).matrix;
  };

  const seedSizeOnlyReference = (industryId: string): void => {
    // 파이프라인이 자동 저장하는 규모 기준(web_research) 참조 — external_cagr_pct 0.
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "웹 검색 발췌 전망",
      source_url: "https://example.com/size-only",
      target_year: 2030,
      external_cagr_pct: 0,
      external_size_b: 42.5,
      // Legacy completeness gate: basis year mirrored at the target year so the
      // size-only row stays an ineligible pool candidate (no own CAGR).
      base_year: 2030,
      base_size_b: 42.5,
      market_geography: "global",
      captured_from: "web_research",
      created_by: "market-sizing-pipeline",
    });
  };

  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    llmStub.json = {};
    llmStub.extractJson = { items: [] };
    setWebResearchOverrideForTests({ configured: false, sources: [] });
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
  });

  // Single-source rule (2026-12-04) — a size-only reference now feeds the
  // step-5 consensus itself (target-year size converted to an implied CAGR vs
  // our 2026 anchor) instead of a separate web/LLM consensus search, so step 5
  // and step 5-B always cite the same source.
  test("size-only reference → the consensus is the same reference's size-implied CAGR, no separate consensus search", async () => {
    llmStub.json = stubCompletion(Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 1.0, seg_b: 1.0 }])));
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          size_b: 12,
          year: 2026,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("규모 전용 참조 단일 출처 스텁 산업");
    seedSizeOnlyReference(industryId);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const stored = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string };
    const m = (JSON.parse(stored.payload) as { matrix: MatrixShape & { anchor: { total: number } } }).matrix;
    // New single-source rule: an auto-captured size-only reference is an
    // ordinary pool candidate (no own CAGR → ineligible) and never supplies a
    // second source's top-down consensus. The primary source has no c_P here,
    // so top-down is not entered (0) and no source is attached.
    expect(m.consistency.topDownCagr).toBe(0);
    expect(m.consistency.source).toBeUndefined();
    // step 2 anchor extraction + primary-only step 5-B forecast extraction —
    // no independent step-5 consensus extraction/ladder.
    expect(llmStub.prompts.filter((p) => p.includes(EXTRACTION_MARKER))).toHaveLength(2);
    expect(llmStub.prompts.join("\n")).not.toContain("공개된 시장 성장률 컨센서스");
  });

  // Retired-source block (2026-12-04) — a source a person retired in the
  // calibration loop must never be auto-picked again on rerun.
  test("retired source returned again by web search → not re-selected for forecast or consensus, not re-saved", async () => {
    llmStub.json = stubCompletion(Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 1.0, seg_b: 1.0 }])));
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          cagr: 0.08,
          target_year: 2030,
          size_b: 42.5,
          year: 2026,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("폐기 출처 재선정 차단 스텁 산업");
    const ref = appendExternalReference(db, {
      industry_id: industryId,
      source_label: "글로벌 리서치 전망 리포트",
      source_url: `${SOURCES[0].url}/`,
      target_year: 2030,
      external_cagr_pct: 0,
      external_size_b: 42.5,
      captured_from: "web_research",
      created_by: "market-sizing-pipeline",
    });
    supersedeExternalReference(db, industryId, ref.id, "analyst");
    // D-1: the only web source is retired, so there is no eligible external
    // grounded source — the run fails data_source_required and saves nothing
    // (the retired source is neither re-selected nor re-saved).
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/primary_source_unavailable/);
    const versions = db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ?").get(aid) as {
      n: number;
    };
    expect(versions.n).toBe(0);
    const failure = db
      .query("SELECT code, detail_json FROM market_sizing_run_failure WHERE analysis_id = ?")
      .get(aid) as { code: string; detail_json: string };
    expect(failure.code).toBe("primary_source_unavailable");
    expect(JSON.parse(failure.detail_json).candidates.some((c: { reason: string }) => c.reason === "retired")).toBe(
      true,
    );
    const active = db
      .query("SELECT COUNT(*) AS n FROM market_external_reference WHERE industry_id = ? AND superseded_at IS NULL")
      .get(industryId) as { n: number };
    expect(active.n).toBe(0);
  });

  test("legacy incomplete user reference (no base fields/geography) blocks with reference_legacy_incomplete (D-4)", async () => {
    llmStub.json = stubCompletion(Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 1.0, seg_b: 1.0 }])));
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid, industryId } = insertAnalysis("CAGR 참조 불변 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "분석가 기록 전망",
      source_url: "https://example.com/recorded",
      target_year: 2030,
      external_cagr_pct: 8.7,
      captured_from: "user",
      created_by: "test",
    });
    // D-4: a user reference without base year/size/geography is legacy
    // incomplete and blocks the run before any LLM call.
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/reference_legacy_incomplete/);
    const failures = db
      .query("SELECT code, route FROM market_sizing_run_failure WHERE analysis_id = ?")
      .all(aid) as Array<{ code: string; route: string }>;
    expect(failures[0].code).toBe("reference_legacy_incomplete");
    expect(failures[0].route).toBe("pipeline");
  });
});

describe("isRetiredSource — URL/label normalization", () => {
  const retired = [{ label: "Global Research  Outlook 2030", url: "https://www.example.com/r/1/?utm=x" }];
  test("URL match ignores scheme, www, query and trailing slash", () => {
    expect(isRetiredSource(retired, { url: "http://example.com/r/1" })).toBe(true);
  });
  test("label match ignores case, spacing and punctuation", () => {
    expect(isRetiredSource(retired, { label: "global research outlook-2030" })).toBe(true);
  });
  test("fuzzy: a re-dated edition of the same report is caught by label identity and by URL path", () => {
    const r = [
      {
        label: "Acme Battery Market Report 2030 (2025 ed.)",
        url: "https://research.acme.com/reports/battery-2025.html",
      },
    ];
    expect(isRetiredSource(r, { label: "ACME Battery Outlook 2031" })).toBe(true);
    expect(isRetiredSource(r, { url: "https://www.research.acme.com/reports/battery-2026.html?ref=x" })).toBe(true);
  });
  test("fuzzy does not over-block: bare domains, generic-only labels and other reports stay allowed", () => {
    const r = [{ label: "Global Market Report 2030", url: "https://research.acme.com/" }];
    // label collapses to < 6 chars once generic words go → exact match only
    expect(isRetiredSource(r, { label: "World Market Outlook 2031" })).toBe(false);
    // bare domain never fuzzy-matches (would block a whole publisher)
    expect(isRetiredSource(r, { url: "https://research.acme.com/reports/other-2030" })).toBe(false);
    const r2 = [{ label: "Acme Battery Market Report 2030", url: "https://research.acme.com/reports/battery-2025" }];
    expect(isRetiredSource(r2, { label: "Acme Solar Market Report 2030" })).toBe(false);
    expect(isRetiredSource(r2, { url: "https://research.acme.com/reports/solar-2025" })).toBe(false);
  });
  test("a different source is not retired; empty candidate never matches", () => {
    expect(isRetiredSource(retired, { label: "Other Outlook", url: "https://example.com/r/2" })).toBe(false);
    expect(isRetiredSource(retired, {})).toBe(false);
  });
});
