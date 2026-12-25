// biome-ignore-all lint/suspicious/noExplicitAny: test-only payload reads — the
// assertions pin exact field values deep inside the stored matrix, so a typed
// envelope would restate every literal twice; the anys never cross a trust boundary.
/**
 * Quantitative web grounding for the S1 sizing pipeline (design
 * 2026-11-06-s1-quantitative-web-grounding): item-level extraction validation
 * (value + excerpt index range + URL match + sanity bounds), the consensus
 * precedence chain (recorded reference > web extraction > LLM prior > unset),
 * the step 5-B `captured_from='web_research'` single persist, anchor URL
 * grounding for validated entries only, honest one-notch grade upgrades with
 * fallback grades intact, and the cost bound of 12 queries/launch at most across
 * the five quantitative steps (2/3/4/5/5-B — fewer when steps 5·5-B are skipped
 * by a recorded reference or an existing forecast) — lib-level against scratch
 * SQLite, driven by the same stubbed LLM seam and the network-free
 * web-research override as sizing-matrix-guard.test.ts.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, describe, afterAll, beforeEach, mock } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { proseKo, proseListKo, summaryKo, pendingKo } from "./helpers/prose-render.ts";
// type-only fixture annotation (below) — import type is erased at runtime
import type { TopDownConsensusSource } from "../../app/web-next/lib/market-sizing-pipeline.ts";
// 순수 스키마·헬퍼 (llm.ts 의존 없음 — 정적 임포트 안전): 권역 퇴화 감지 설계의
// 헬퍼(design 2026-12-11-region-degeneracy-detection)와 하위 호환 가드.
import {
  bandFor,
  global2026,
  isCompleteSizingMatrix,
  markDegenerateRegions,
  projection2030,
  type MatrixRegion,
  type SizingMatrix,
} from "../../app/web-next/lib/market-sizing.ts";
import { storedAnchorEvidenceLabel } from "../../app/web-next/lib/anchor-source-evidence.ts";

const combinedSummary = (s: any): string => summaryKo(s);
const TEST_DB_PATH = testDataPath("test-sizing-web-grounding.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

// LLM seam — same mock.module discipline as sizing-matrix-guard.test.ts: the
// originals are snapshotted BY VALUE before the patch, the wrapper is armed
// only inside the pipeline describe, and disarmed it forwards to the
// pre-patch originals (sibling suites keep their env-driven behavior).
// Extraction calls (R2 protocol, identified by the marker in the instruction)
// are dispatched to their own JSON stub so one run can serve the step parsers
// and the extraction contract independently.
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
  /** 권역 퇴화 감지 전용 — 이 표식이 들어있는 프롬프트에는 JSON 파싱이 실패하는
   *  원문을 돌려 cagrJson === null(오프라인 스켈레톤) 경로를 재현한다. 미설정이면
   *  기존 동작 그대로라 기존 테스트와 무영향. */
  notJsonMarkers?: string[];
  /** JSON.stringify 로는 실을 수 없는 원문(NaN·Infinity 리터럴)을 그대로 흘리는
   *  오버라이드 — 미설정이면 기존 동작 그대로. */
  rawText?: string;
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
    if (llmStub.rawText !== undefined) {
      return Promise.resolve({ source: "llm" as const, text: llmStub.rawText });
    }
    if (llmStub.notJsonMarkers?.some((m) => text.includes(m))) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 원문 — JSON 아님" });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      const items = Array.isArray(llmStub.extractJson.items) ? llmStub.extractJson.items : [];
      if (items.length > 0) {
        return Promise.resolve({ source: "llm" as const, text: JSON.stringify(llmStub.extractJson) });
      }
      // Default grounded web fixture for completion tests (D-1): derive a
      // verified web item from the first LLM source so the anchor is grounded
      // while its number/label stay the test's own stub source.
      const sources = Array.isArray(llmStub.json.sources)
        ? (llmStub.json.sources as Array<Record<string, unknown>>)
        : [];
      const s = sources[0] ?? {};
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          items: [
            {
              excerpt_index: 0,
              url: SOURCES[0].url,
              source_label: typeof s.label === "string" ? s.label : "스텁 소스",
              size_b: typeof s.estimate === "number" ? s.estimate : 12,
              year: typeof s.year === "number" ? s.year : 2026,
              ...(typeof s.cagr === "number" ? { cagr: s.cagr } : {}),
              source_type: typeof s.source_type === "string" ? s.source_type : "trade_association",
              market_geography_evidence: "global market size",
            },
          ],
        }),
      });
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
const { appendExternalReference, resolveExternalReference, supersedeExternalReference } = await import(
  "../../app/web-next/lib/market-calibration.ts"
);
const {
  EXCERPT_VALUE_BOUNDS,
  extractFromExcerpts,
  getQuantSearchQueryCountForTests,
  reconcileDerivedCells,
  resetQuantSearchQueryCountForTests,
  resolveTopDownConsensus,
  runSizingPipeline,
  validateExcerptItems,
} = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();
// Canned search excerpts — the override hands this list to EVERY search call,
// so each quantitative search segment sees the same excerpts. Validated
// extraction items must quote excerpt[0]'s URL back.
const SOURCES = [
  {
    title: "글로벌 리서치 전망 리포트",
    url: "https://example.com/report-1",
    snippet:
      "2026년 글로벌 시장 규모는 12.8B 달러이며 2030년 42.5B 달러 전망, 연평균 성장률은 8.0%이다. 참고 수치: 12B, 14B, 100B, 50B, 30B, 10B, 11B, 8.0B, 0.3B, 480.37B, 44.11B.",
  },
  {
    title: "국내 산업 보고서",
    url: "https://example.com/report-2",
    snippet: "국내 시장은 연평균 6.5% 성장이 전망된다. 2026년 12.8B 12B.",
  },
];
// design 2026-12-11 동일-URL 중복 스텁 — 문자열로는 다르지만 normUrl 동등(scheme/
// www/query/trailing-slash 변형)한 두 발췌 URL. 발췌 검증(URL 정확 일치)은 통과하므로
// 두 항목 모두 웹 접지 앵커 소스로 진입해 중복 통합의 대상이 된다.
const VARIANT_URL_SOURCES = [
  {
    title: "www·쿼리 변형 발췌",
    url: "https://www.example.com/report-1?utm_source=t",
    snippet: "2026년 글로벌 시장 규모는 12.8B 달러이며 2030년 42.5B 달러 전망, 연평균 성장률은 8.0%이다.",
  },
  {
    title: "http·슬래시 변형 발췌",
    url: "http://example.com/report-1/",
    snippet: "국내 시장은 연평균 6.5% 성장이 전망된다. 2026년 12.8B.",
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

// ── R2: 항목 단위 검증 규칙 ──
describe("validateExcerptItems — 항목 단위 검증 규칙 (R2)", () => {
  const fields = ["cagr"];

  test("값 존재 + 인덱스 범위 + URL 일치를 모두 충족한 항목만 provenance와 함께 통과", () => {
    const items = validateExcerptItems(
      [{ source_label: "리서치 기관", url: SOURCES[0].url, excerpt_index: 0, cagr: 0.08 }],
      SOURCES,
      fields,
      EXCERPT_VALUE_BOUNDS,
    );
    expect(items).toEqual([{ excerptIndex: 0, label: "리서치 기관", url: SOURCES[0].url, values: { cagr: 0.08 } }]);
  });

  test("범위 밖 발췌 인덱스는 그 항목만 폐기한다(전체 폐기 아님 — 항목 단위 폴백)", () => {
    const items = validateExcerptItems(
      [
        { source_label: "x", url: SOURCES[0].url, excerpt_index: 99, cagr: 0.08 },
        { source_label: "y", url: SOURCES[1].url, excerpt_index: 1, cagr: 0.065 },
      ],
      SOURCES,
      fields,
      EXCERPT_VALUE_BOUNDS,
    );
    expect(items.map((i) => i.excerptIndex)).toEqual([1]);
  });

  test("URL이 해당 발췌와 불일치하면 폐기한다(발췌에 없는 출처의 값 차단)", () => {
    const items = validateExcerptItems(
      [
        { source_label: "위조 출처", url: "https://fabricated.example.com/x", excerpt_index: 0, cagr: 0.08 },
        { source_label: "정합 출처", url: SOURCES[0].url, excerpt_index: 0, cagr: 0.08 },
      ],
      SOURCES,
      fields,
      EXCERPT_VALUE_BOUNDS,
    );
    expect(items.map((i) => i.label)).toEqual(["정합 출처"]);
  });

  test("값 누락과 상식 경계 밖 값(cagr ≥ 1, 음수)은 폐기한다", () => {
    const items = validateExcerptItems(
      [
        { source_label: "a", url: SOURCES[0].url, excerpt_index: 0 },
        { source_label: "b", url: SOURCES[0].url, excerpt_index: 0, cagr: 1.2 },
        { source_label: "c", url: SOURCES[0].url, excerpt_index: 0, cagr: -0.05 },
        { source_label: "d", url: SOURCES[0].url, excerpt_index: 0, cagr: 0.08 },
      ],
      SOURCES,
      fields,
      EXCERPT_VALUE_BOUNDS,
    );
    expect(items.map((i) => i.label)).toEqual(["d"]);
  });

  test("extractFromExcerpts — 발췌가 비면 추출 호출을 아예 발사하지 않는다(검색 공백 날조 금지)", async () => {
    let called = 0;
    const out = await extractFromExcerpts({
      ask: async () => {
        called++;
        return {};
      },
      industry: "테스트 산업",
      purpose: "단위 테스트",
      excerpts: [],
      schemaHint: `{"source_label":"x","url":"y","excerpt_index":0,"cagr":0.08}`,
      numericFields: ["cagr"],
    });
    expect(out).toEqual([]);
    expect(called).toBe(0);
  });
});

// ── R4/R9: 컨센서스 우선순위 해석 (순수 경로) ──
describe("resolveTopDownConsensus — 우선순위(기록 참조 > 웹 추출 > LLM 선험 > 미입력)", () => {
  // Type-only fix: without the annotation the fixture's captured_from widens to
  // string and fails TopDownConsensusSource assignability (runtime unchanged).
  const ref: TopDownConsensusSource = {
    source_label: "Gartner 전망",
    source_url: "https://example.com/gartner",
    captured_from: "user",
    external_cagr_pct: 8.74,
  };

  test("기록 참조가 웹 추출·LLM 선험보다 우선하고 origin user(원문 URL 포함)를 표기한다", () => {
    const td = resolveTopDownConsensus({
      externalReference: ref,
      llmCagrFrac: 0.09,
      webExtraction: { cagrPct: 7.2, sourceLabel: "웹 출처", sourceUrl: "https://example.com/w" },
    });
    expect(td.topDownCagr).toBe(8.74);
    // ADR-0228 D-5 — the note is the short source-free caveat; the label and
    // origin are carried by td.source (and rendered by the reference chip).
    expect(td.toleranceNote).toBe("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.toleranceNote).not.toContain("Gartner 전망");
    expect(td.source).toEqual({ label: "Gartner 전망", url: "https://example.com/gartner", origin: "user" });
  });

  test("llm_prior 기록 참조는 '파이프라인이 저장한 LLM 선험 참조(검증 필요)'로 표기되고 origin이 captured_from을 따른다 (design 2026-11-13 §3.3c)", () => {
    const td = resolveTopDownConsensus({
      externalReference: { ...ref, captured_from: "llm_prior" as const },
      llmCagrFrac: null,
    });
    expect(td.topDownCagr).toBe(8.74);
    // llm_prior records keep the unverified-source caveat (kind llm_prior), still source-free.
    expect(td.toleranceKind).toBe("llm_prior");
    expect(td.toleranceNote).toBe("LLM 지식 기반 추정 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.toleranceNote).not.toContain("사람이 기록한");
    expect(td.summaryLabel).toBe("8.74% (기록된 외부 참조)");
    expect(td.source).toEqual({ label: "Gartner 전망", url: "https://example.com/gartner", origin: "llm_prior" });
  });

  test("web_research 기록 참조는 '웹 검색으로 입수한 참조'로 표기된다 (design 2026-11-13 §3.3c)", () => {
    const td = resolveTopDownConsensus({
      externalReference: { ...ref, captured_from: "web_research" as const, source_url: null },
      llmCagrFrac: null,
    });
    expect(td.toleranceNote).toBe("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.source).toEqual({ label: "Gartner 전망", origin: "web_research" });
  });

  test("웹 추출 성공분이 LLM 선험보다 우선하고 origin web_research + 출처 {label, url}을 표기한다", () => {
    const td = resolveTopDownConsensus({
      externalReference: null,
      llmCagrFrac: 0.09,
      webExtraction: { cagrPct: 7.26, sourceLabel: "웹 출처", sourceUrl: "https://example.com/w" },
    });
    expect(td.topDownCagr).toBe(7.26);
    expect(td.summaryLabel).toBe("7.26% (웹 검색 추출)");
    expect(td.toleranceKind).toBe("unverified_extract");
    expect(td.toleranceNote).toBe("웹 발췌 값 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.source).toEqual({ label: "웹 출처", url: "https://example.com/w", origin: "web_research" });
  });

  test("웹 추출이 없으면 기존 LLM 선험 경로(문구 불변) — origin llm_prior", () => {
    const td = resolveTopDownConsensus({
      externalReference: null,
      llmCagrFrac: 0.08,
      llmSourceLabel: "글로벌 기관 전망 평균",
    });
    expect(td.topDownCagr).toBe(8);
    expect(td.summaryLabel).toBe("8.00%");
    expect(td.toleranceNote).toBe("LLM 지식 기반 추정 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.source).toEqual({ label: "글로벌 기관 전망 평균", origin: "llm_prior" });
  });

  test("미입력은 source를 실지 않는다(0 — 절대 날조하지 않는다)", () => {
    const td = resolveTopDownConsensus({ externalReference: null, llmCagrFrac: null, webExtraction: null });
    expect(td.topDownCagr).toBe(0);
    expect(td.source).toBeUndefined();
  });
});

// ── 파이프라인 수준: 단계별 흐름·열화·저장·등급·비용 상한 ──
describe("runSizingPipeline — 웹 접지 단계별 흐름", () => {
  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    llmStub.json = {};
    llmStub.extractJson = { items: [] };
    llmStub.notJsonMarkers = undefined;
    llmStub.rawText = undefined;
    resetQuantSearchQueryCountForTests();
    setWebResearchOverrideForTests({ configured: false, sources: [] });
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
    resetQuantSearchQueryCountForTests();
  });

  const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  // One completion object satisfies every step parser (same convention as
  // sizing-matrix-guard.test.ts). design 2026-12-12-step3-4-reconciliation:
  // step 4 no longer proposes baselines — cells derive from the step-3
  // weight × mix × anchorTotal ($12B = the stub anchor) — so the stub carries
  // `regions` + `cagr` only and never a `baseline` key.
  const stubCompletion = () => ({
    position: "midstream",
    note: "스텁 — 가치사슬 위치 고정",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
    // Amendment 2026-12-14 §11 — step 3 회신은 6개 권역 전부에 유효한 가중치·믹스를
    // 실어야 한다(누락 권역은 균등 prior로 채우지 않고 실행을 멈춘다). 그래서 기본
    // 스텁도 여섯 권역을 모두 답한다.
    regions: cleanRegions,
    cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
    overrides: [],
  });

  // ── 구조 스텁 재료 (design 2026-12-11-region-degeneracy-detection · 2026-12-12 정합) ──
  // 기준선 셀은 step 3의 가중치×믹스에서 유도되므로 "권역별로 서로 다른 행"은
  // 이제 step 3 스텁으로 만든다. 정합 스케일·3자리 라운딩 후에도 시그니처가 서로
  // 붙지 않을 만큼 충분히 떨어뜨린 가중치·믹스(합계 100).
  const ANCHOR = 12;
  const STEP3_PROMPT_MARK = "Estimate the weight of each region and the segment mix";
  const STEP4_PROMPT_MARK = "Estimate the 2026→2030 CAGR";
  const cleanWeights: Record<string, number> = {
    china: 30,
    apac_ex_china: 20,
    north_america: 18,
    europe: 14,
    mea: 10,
    latam_row: 8,
  };
  const cleanRegions = REGION_CODES.map((code, i) => ({
    code,
    weight: cleanWeights[code],
    mix: { seg_a: 60 - i * 4, seg_b: 40 + i * 4 },
    adjustment: "스텁 배분",
  }));
  const distinctCagr = Object.fromEntries(
    REGION_CODES.map((r, i) => [r, { seg_a: 0.03 + i * 0.012, seg_b: 0.06 + i * 0.008 }]),
  );
  // LLM 복제(메커니즘 2) 행 — 세 권역이 같은 가중치·믹스을 "제안"해 유도 셀이
  // 정확히 같아진다. CAGR 행도 동일하게 복제한다.
  const twinRow = { seg_a: 0.05, seg_b: 0.05 };
  const twinRegions = cleanRegions.map((r) =>
    ["apac_ex_china", "mea", "latam_row"].includes(r.code) ? { ...r, weight: 10, mix: { seg_a: 50, seg_b: 50 } } : r,
  );
  const omitKey = <T>(rows: Record<string, T>, code: string): Record<string, T> =>
    Object.fromEntries(Object.entries(rows).filter(([k]) => k !== code));
  const stubWith = (
    regions: Array<Record<string, unknown>> | undefined,
    cagr: Record<string, Record<string, number>>,
  ) => ({
    ...stubCompletion(),
    ...(regions === undefined ? {} : { regions }),
    cagr,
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

  const payloadOf = (aid: string): { matrix: Record<string, any>; stepSummaries: Array<Record<string, any>> } => {
    const stored = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string };
    return JSON.parse(stored.payload) as { matrix: Record<string, any>; stepSummaries: Array<Record<string, any>> };
  };

  // 결정 2 — 실패 종료 단언용: 분석 행의 status·error_message.
  const statusOf = (aid: string): string =>
    (db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(aid) as { status: string }).status;
  const errorOf = (aid: string): string =>
    (
      db.query("SELECT error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
        error_message: string | null;
      }
    ).error_message ?? "";
  const versionCountOf = (aid: string): number =>
    (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;

  const matrixOf = (aid: string): Record<string, any> => payloadOf(aid).matrix;

  const referenceRows = (industryId: string): Array<Record<string, any>> =>
    db
      .query("SELECT * FROM market_external_reference WHERE industry_id = ? ORDER BY version_no DESC")
      .all(industryId) as Array<Record<string, any>>;

  const extractionPrompts = (): string[] => llmStub.prompts.filter((p) => p.includes(EXTRACTION_MARKER));

  // D-1 fixture: a complete human-recorded external reference grounds a run
  // without injecting web excerpts (for tests that assert no-excerpt paths).
  const insertGroundedReference = (industryId: string, estimate = 12): void => {
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "검증 기준 참조",
      target_year: 2026,
      external_cagr_pct: 0,
      external_size_b: null,
      market_geography: "global",
      base_year: 2026,
      base_size_b: estimate,
      captured_from: "user",
      created_by: "test",
    });
  };

  test("R1 우선 — 기록 참조가 있으면 컨센서스·전망의 검색/추출/LLM 질의가 모두 생략되고 참조값·user 기원이 유지된다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES }); // 검색이 "가능"해도 참조가 이긴다
    const { aid, industryId } = insertAnalysis("참조 우선 접지 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "분석가 기록 전망",
      source_url: "https://example.com/recorded",
      target_year: 2030,
      external_cagr_pct: 8.7,
      external_size_b: 12 * 1.087 ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    expect(matrix.consistency.topDownCagr).toBe(8.7);
    expect(matrix.consistency.source).toEqual({
      label: "분석가 기록 전망",
      url: "https://example.com/recorded",
      origin: "user",
    });
    // Single-source pinning: the primary's own forward statement is in the
    // reference, so no step-5/5-B separate-source extraction or LLM prior query
    // fires (the step-2 anchor extraction is unrelated and still runs).
    const ext = extractionPrompts();
    expect(ext.some((p) => p.includes("target_year"))).toBe(false);
    expect(llmStub.prompts.join("\n")).not.toContain("공개된 시장 성장률 컨센서스");
    expect(llmStub.prompts.join("\n")).not.toContain("미래 시장 전망치");
    // 재검색 노이즈 없음 — 기록 참조 외 추가 저장 없음(1건 = 시드).
    expect(referenceRows(industryId)).toHaveLength(1);
    // R7 — 참조가 있는 단계(step 5·5-B)의 검색 질의는 발사되지 않는다(앵커 3 + 권역 배분 3 + 성장 맥락 3).
    expect(getQuantSearchQueryCountForTests()).toBe(9);
  });

  test("R4 — 기록 참조가 없고 웹 발췌가 primary로 고정되면 그 출처의 발표 CAGR이 컨센서스가 된다", async () => {
    llmStub.json = { ...stubCompletion(), sources: [] };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          size_b: 12.8,
          year: 2026,
          cagr: 0.08,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("웹 컨센서스 접지 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    expect(matrix.primarySource.label).toBe("글로벌 리서치 전망 리포트");
    expect(matrix.consistency.topDownCagr).toBe(8.0);
    expect(matrix.consistency.source).toEqual({
      label: "글로벌 리서치 전망 리포트",
      url: SOURCES[0].url,
      origin: "web_research",
    });
    // ADR-0228 D-5 — short caveat + kind; the label stays in consistency.source.
    expect(proseKo(matrix.consistency.tolerance)).toBe("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect((matrix.consistency as { toleranceKind?: string }).toleranceKind).toBe("same_source");
    // The removed LLM-prior consensus query never fires.
    expect(llmStub.prompts.join("\n")).not.toContain("공개된 시장 성장률 컨센서스");
    // 컨센서스는 consistency.source로만 표기되고 별도 저장하지 않는다(설계: R9 표기 중복 방지).
    expect(referenceRows(industryId)).toHaveLength(0);
    // R7 — deterministic templates: anchor 3 + allocation 3 + growth 3 + primary forecast 3 = 12 queries.
    expect(getQuantSearchQueryCountForTests()).toBe(12);
  });

  test("R7 열화 — 검색이 공백이고 외부 근거가 없으면 D-1 data_source_required로 멈추고 버전을 저장하지 않는다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: [] }); // 검색 가능하지만 결과 0건
    const { aid, industryId } = insertAnalysis("검색 공백 열화 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    // 발췌가 없으므로 추출 호출이 아예 없다(날조 금지).
    expect(extractionPrompts()).toHaveLength(0);
    const prompts = llmStub.prompts.join("\n");
    expect(prompts).not.toContain("공개된 시장 성장률 컨센서스");
    // D-2: the step 5-B LLM-prior forecast fallback is removed.
    expect(prompts).not.toContain("publicly reported future market forecast");
    expect(versionCountOf(aid)).toBe(0);
    const failure = db.query("SELECT code FROM market_sizing_run_failure WHERE analysis_id = ?").get(aid) as {
      code: string;
    };
    expect(failure.code).toBe("data_source_required");
    expect(referenceRows(industryId)).toHaveLength(0);
  });

  test("R2 계약 위반 — 추출 출력의 발췌 인덱스가 범위 밖이면 항목이 폐기되고 data_source_required로 멈춘다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = { items: [{ source_label: "x", url: SOURCES[0].url, excerpt_index: 99, cagr: 0.08 }] };
    const { aid } = insertAnalysis("계약 위반 폴백 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    // 추출 호출은 발사됐지만 통과 항목이 없어 외부 근거 후보가 0건이다.
    expect(extractionPrompts().length).toBeGreaterThanOrEqual(1);
    expect(versionCountOf(aid)).toBe(0);
    const failure = db
      .query("SELECT code, detail_json FROM market_sizing_run_failure WHERE analysis_id = ?")
      .get(aid) as { code: string; detail_json: string };
    expect(failure.code).toBe("data_source_required");
    expect(JSON.parse(failure.detail_json).candidates[0].reason).toBe("llm_prior_ineligible");
  });

  test("R9 — step 5-B primary 출처 웹 추출 전망은 captured_from='web_research'로 1회 저장되고 sourceUrl을 실는다", async () => {
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        {
          label: "글로벌 리서치 전망 리포트",
          estimate: 12,
          year: 2026,
          status: "consensus",
          methodology: "테스트 고정 앵커",
          sourceUrl: SOURCES[0].url,
          source_type: "trade_association",
          market_geography_evidence: "global market size",
        },
      ],
    };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          target_year: 2030,
          size_b: 42.5,
        },
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          size_b: 12,
          year: 2026,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("웹 전망 저장 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    const rows = referenceRows(industryId);
    expect(rows).toHaveLength(1); // 1회 저장 — 중복 없음
    expect(rows[0].captured_from).toBe("web_research");
    expect(rows[0].source_url).toBe(SOURCES[0].url);
    expect(rows[0].target_year).toBe(2030);
    expect(rows[0].external_size_b).toBeCloseTo(42.5, 5);
    expect(matrix.externalForecast.sourceLabel).toBe("글로벌 리서치 전망 리포트");
    expect(matrix.externalForecast.sourceUrl).toBe(SOURCES[0].url);
    expect(matrix.externalForecast.targetYear).toBe(2030);
    expect(matrix.externalForecast.marketSize).toBeCloseTo(42.5, 5);
    expect(proseKo(matrix.externalForecast.note)).toContain("primary 출처 웹 발췌 전망");
    // 웹 추출이 성공했으므로 LLM 선험 전망 질의는 발사되지 않는다.
    expect(llmStub.prompts.join("\n")).not.toContain("publicly reported future market forecast");
  });

  test("앵커 인용 — 같은 문서(같은 URL)의 5-B 웹 전망은 synthetic external_reference 소스·match 배지를 만들지 않는다", async () => {
    const url = "https://example.com/hydrogen-market";
    const label = "Hydrogen Market Companies, Size & Trends 2026-2035";
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        {
          label,
          estimate: 304.73,
          year: 2026,
          status: "consensus",
          methodology: "테스트 고정 앵커",
          sourceUrl: url,
          source_type: "trade_association",
          market_geography_evidence: "global market size",
        },
      ],
      // 바텀업 2035 외삽 ≈ $599B → 같은 출처의 2035 전망 $594.97B와 ±20% 안.
      cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.078, seg_b: 0.078 }])),
    };
    setWebResearchOverrideForTests({
      configured: true,
      sources: [
        {
          title: label,
          url,
          snippet: "2026년 글로벌 수소 시장 규모는 304.73B 달러이며 2035년 594.97B 달러 전망이다.",
        },
      ],
    });
    llmStub.extractJson = {
      items: [
        {
          source_label: label,
          url,
          excerpt_index: 0,
          size_b: 304.73,
          year: 2026,
        },
        {
          source_label: label,
          url,
          excerpt_index: 0,
          target_year: 2035,
          size_b: 594.97,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("같은 문서 전망 중복 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    // 5-B 전망 자체는 남아 있다 — 같은 출처의 발표 전망은 별도 소스가 아니다.
    expect(matrix.externalForecast?.targetYear).toBe(2035);
    expect(matrix.externalForecast?.marketSize).toBeCloseTo(594.97, 2);
    expect(matrix.externalForecast?.sourceUrl).toBe(url);
    // 이 격차는 인용 조건(±20%) 안이다 — 픽스처가 실제로 synthetic 생성을
    // 발동시킬 수 있었음을 고정한다(회귀가 조용히 지나가지 않게).
    expect(Math.abs(matrix.externalForecast?.gapPct ?? 999)).toBeLessThanOrEqual(20);
    // 같은 URL의 synthetic external_reference 소스는 없다.
    const sources = matrix.anchor.sources as Array<{
      label: string;
      estimate: number;
      status: string;
      methodology?: string;
      sourceUrl?: string;
    }>;
    expect(sources.some((s) => proseKo(s.methodology ?? "").startsWith("external_reference"))).toBe(false);
    expect(sources.some((s) => s.status === "consensus" && s.estimate === 594.97)).toBe(false);
    expect(sources.filter((s) => s.sourceUrl === url && s.status === "consensus")).toHaveLength(1);
    expect(matrix.anchor.externalReferenceMatch).toBeUndefined();
    // 자동 저장된 web_research 참조는 1건 유지되고, distinctVerified는 URL 정체성 기준 그대로다.
    const rows = referenceRows(industryId);
    expect(rows).toHaveLength(1);
    expect(rows[0].captured_from).toBe("web_research");
    expect(rows[0].source_url).toBe(url);
    expect(matrix.anchor.distinctVerified).toBe(1);

    // 재실행(기존 web_research 참조가 primary와 같은 문서로 로드되어도) 합성 행·배지 없음.
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const rerun = matrixOf(aid);
    const rerunSources = rerun.anchor.sources as Array<{ methodology?: any; sourceUrl?: string; status: string }>;
    expect(rerunSources.some((s) => proseKo(s.methodology ?? "").startsWith("external_reference"))).toBe(false);
    expect(rerun.anchor.externalReferenceMatch).toBeUndefined();
    expect(rerun.externalForecast?.targetYear).toBe(2035);
    expect(rerun.externalForecast?.marketSize).toBeCloseTo(594.97, 2);
    expect(rerun.anchor.distinctVerified).toBe(1);
  });

  test("R3 — 앵커 URL 접지는 추출 검증을 통과한 항목에만 붙고, 등급은 한 계단 상승한다(R8)", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // 검증 통과 1건(인덱스 0·URL 일치) + 위반 2건(범위 밖 인덱스·URL 불일치) — 통과분만 반영된다.
    llmStub.extractJson = {
      items: [
        { source_label: "글로벌 리서치 전망 리포트", url: SOURCES[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
        { source_label: "범위 밖", url: SOURCES[1].url, excerpt_index: 7, size_b: 3.0, year: 2026 },
        {
          source_label: "URL 불일치",
          url: "https://fabricated.example.com/x",
          excerpt_index: 1,
          size_b: 4.0,
          year: 2026,
        },
      ],
    };
    const { aid } = insertAnalysis("앵커 접지 등급 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    const withUrl = (matrix.anchor.sources as Array<{ sourceUrl?: string; label: string; note: any }>).filter(
      (s) => s.sourceUrl,
    );
    expect(withUrl).toHaveLength(1);
    expect(withUrl[0].sourceUrl).toBe(SOURCES[0].url);
    expect(withUrl[0].label).toBe("글로벌 리서치 전망 리포트");
    expect(proseListKo(withUrl[0].note, " — ")).toContain("원문 확인 전");
    const anchor = (matrix.sectionConfidence ?? []).find(
      (s: { section: string }) => proseKo(s.section) === "기준 시장규모 (앵커)",
    );
    // 개정 2026-12-14 §3 — 상승 근거는 행 수가 아니라 서로 다른 검증 출처 수다.
    expect(anchor.grade).toBe("B-");
    expect(proseKo(anchor.note)).toBe("실질 단일 소스 — 교차 아님 — 웹 검색 1건 기반, 원문 확인 전");
    // R6 — 성장 전망 발췌(2건)가 맥락으로 주입된 단계: 셀별 CAGR은 C-→C 한 계단.
    const cagr = (matrix.sectionConfidence ?? []).find((s: { section: any }) => proseKo(s.section) === "셀별 CAGR");
    expect(cagr.grade).toBe("C");
    expect(proseKo(cagr.note)).toBe("웹 검색 2건 기반 — 원문 확인 전");
    // R6 — 셀 값은 여전히 LLM+보정 제약 산출(셀 값에 provenance 없음), 발췌는 맥락 블록으로만 존재.
    expect(llmStub.prompts.join("\n")).toContain("[Industry growth outlook excerpts — reference context only]");
    expect(llmStub.prompts.join("\n")).toContain("Do not assign per-cell CAGR values directly from these excerpts");
  });

  test("R7 비용 상한 — 정량 단계 검색 질의는 런당 최대 ~12회(단계별 2~3개)", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("비용 상한 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    // step 2(3) + step 3(3) + step 4(3) + step 5-B primary forecast(3) = 12 —
    // deterministic round-1 templates; the removed consensus-ladder search no longer exists.
    expect(getQuantSearchQueryCountForTests()).toBe(12);
    // Extraction fires for step 2 (anchor) and step 5-B (primary forecast) only.
    expect(extractionPrompts()).toHaveLength(2);
  });

  test("Amendment 2026-11-12c — 폐기된 참조는 primary가 되지 않는다(풀의 다른 출처에서 단일 source 재선택)", async () => {
    llmStub.json = { ...stubCompletion(), sources: [] };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        {
          source_label: "글로벌 리서치 전망 리포트",
          url: SOURCES[0].url,
          excerpt_index: 0,
          size_b: 12.8,
          year: 2026,
          cagr: 0.08,
        },
      ],
    };
    const { aid, industryId } = insertAnalysis("폐기 참조 폴백 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "폐기 예정 사용자 전망",
      source_url: "https://example.com/recorded",
      target_year: 2030,
      external_cagr_pct: 8.7,
      captured_from: "user",
      created_by: "test",
    });
    const retiredId = resolveExternalReference(db, industryId)!.id;
    expect(supersedeExternalReference(db, industryId, retiredId, "test")!.superseded_at).toBeTruthy();
    expect(resolveExternalReference(db, industryId)).toBeNull(); // resolver skips superseded rows
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    // 폐기 참조(8.7%)는 후보에서 빠지고, 웹 발췌 항목이 primary가 되어 그 발표 CAGR(8.0%)을 쓴다.
    expect(matrix.primarySource.label).toBe("글로벌 리서치 전망 리포트");
    expect(matrix.consistency.topDownCagr).toBe(8.0);
    expect(matrix.consistency.source).toEqual({
      label: "글로벌 리서치 전망 리포트",
      url: SOURCES[0].url,
      origin: "web_research",
    });
    // 폐기 행은 그대로 보존되며 이번 실행이 새 참조를 덧붙이지 않는다(컨센서스는 저장하지 않음).
    expect(referenceRows(industryId)).toHaveLength(1);
    expect(
      (
        db.query("SELECT superseded_at FROM market_external_reference WHERE id = ?").get(retiredId) as {
          superseded_at: string;
        }
      ).superseded_at,
    ).toBeTruthy();
  });

  test("앵커 인용 (amendment 2026-11-12) — 참조 규모가 ±20% 안에 들어오면 match 기록 + synthetic 소스", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    const { aid, industryId } = insertAnalysis("앵커 인용 일치 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "기록 전망 보고서",
      source_url: "https://example.com/recorded",
      target_year: 2030,
      external_cagr_pct: 5.8, // 바텀업 ≈5.0 → CAGR 격차 ≈13.8% < 목표선 15% — 미수렴 아님
      external_size_b: 14.0, // 2030 전망 — 2026 앵커는 14 / 1.058^4 로 역투영된다
      market_geography: "global",
      base_year: 2026,
      base_size_b: 14 / 1.058 ** 4,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    const match = matrix.anchor.externalReferenceMatch;
    expect(match).toBeTruthy();
    expect(match.referenceId).toBe(resolveExternalReference(db, industryId)?.id);
    expect(match.sizeB).toBeCloseTo(14.0, 5);
    expect(match.deviationPct).toBeCloseTo(matrix.externalForecast.gapPct, 5);
    expect(Math.abs(match.deviationPct)).toBeLessThanOrEqual(20);
    expect(match.sourceUrl).toBe("https://example.com/recorded");
    const synthetic = (matrix.anchor.sources as Array<{ methodology?: any; label: string; estimate: number }>).at(
      -1,
    ) as { methodology?: any; label: string; estimate: number };
    expect(proseKo(synthetic.methodology ?? "").startsWith("external_reference")).toBe(true);
    expect(synthetic.label).toBe("기록 전망 보고서");
    expect(synthetic.estimate).toBeCloseTo(14.0, 5);
    // Single-source anchor: back-cast from the reference's own 2030 size at 5.8%.
    expect(matrix.anchor.total).toBeCloseTo(14 / 1.058 ** 4, 4);
    expect(matrix.consistency.topDownCagr).toBe(5.8);
    // 수렴 목표선 통일(design 2026-11-13 §3.1) — CAGR 격차(≈13.8%)가 목표선
    // 미만이면 루프는 수렴으로 끝난다(트리거 = 미수렴).
    expect(matrix.calibration.triggered).toBe(false);
  });

  test("앵커 인용 — 격차 ±20% 밖(≈+27%)이면 match·synthetic 소스 모두 없다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    const { aid, industryId } = insertAnalysis("앵커 인용 벗어남 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "크게 벗어난 전망",
      target_year: 2030,
      external_cagr_pct: 11,
      external_size_b: 12 * 1.11 ** 4, // coherent with base 12 @2026; 2030 size ≈ +25% vs our 5% path — 밖
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = matrixOf(aid);
    expect(matrix.anchor.externalReferenceMatch).toBeUndefined();
    expect(
      (matrix.anchor.sources as Array<{ methodology?: any }>).some((s) =>
        proseKo(s.methodology ?? "").startsWith("external_reference"),
      ),
    ).toBe(false);
    expect(matrix.externalForecast.gapPct).toBeGreaterThan(20);
  });

  test("앵커 인용 — 비레거시(기준 연도·규모·범위 완비)지만 CAGR 없는 사용자 참조는 reference_incomplete로 저장 차단된다 (D-7)", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    const { aid, industryId } = insertAnalysis("앵커 인용 CAGR없음 스텁 산업");
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "CAGR 없는 참조",
      target_year: 2030,
      external_cagr_pct: 0,
      external_size_b: null,
      market_geography: "global",
      base_year: 2025,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/reference_incomplete/);
    // D-7: an ineligible user reference is a hard block — no version, failure row.
    expect(versionCountOf(aid)).toBe(0);
    const failures = db
      .query("SELECT code FROM market_sizing_run_failure WHERE analysis_id = ? ORDER BY created_at")
      .all(aid) as Array<{ code: string }>;
    expect(failures[0]?.code).toBe("reference_incomplete");
  });

  // ── 앵커 소스 중복 통합 (design 2026-12-11-anchor-source-dedup) ──
  test("앵커 소스 중복 통합 — 웹 접지 항목이 동일 LLM 출처를 이기고 그 항목이 단일 primary가 된다", async () => {
    // 웹 발췌 추출이 검증한 보고서를 LLM 선험이 같은 라벨로 다시 제시한다 —
    // 풀은 LLM 먼저·웹 나중으로 합쳐지므로 배열 순서 그대로 두면 LLM 쌍둥이가
    // 이기는 잘못된 우선순위가 된다. 우선순위 순서 평가(웹 먼저)로 웹 접지
    // 항목이 이기고, 탈락 항목은 제자리에서 excluded로 뒤집힌다.
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        {
          label: "글로벌 리서치 전망 리포트",
          estimate: 12.8,
          status: "consensus",
          methodology: "LLM이 기억한 동일 보고서",
        },
        { label: "다른 기관 전망", estimate: 10.0, status: "consensus", methodology: "별개의 추정" },
      ],
    };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        { source_label: "글로벌 리서치 전망 리포트", url: SOURCES[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 중복 웹우선 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const payload = payloadOf(aid);
    const sources = payload.matrix.anchor.sources as Array<{
      label: string;
      status: string;
      note: string;
      sourceUrl?: string;
      evidenceClass?: string;
    }>;
    // 배열 위치 보존 — LLM 2개가 앞서고(원래 위치), 웹 항목이 뒤따른다.
    expect(sources).toHaveLength(3);
    expect(sources[0].label).toBe("글로벌 리서치 전망 리포트"); // LLM 쌍둥이 — 제자리에서 탈락
    expect(sources[0].sourceUrl).toBeUndefined();
    expect(sources[0].status).toBe("excluded");
    expect(proseListKo(sources[0].note, " — ")).toContain("동일 소스 중복 — 웹 접지 항목으로 통합");
    expect(sources[1].label).toBe("다른 기관 전망"); // 별개 출처 — 후보에 남지만 단일 선택에서 탈락
    expect(sources[1].status).toBe("excluded");
    expect(sources[2].sourceUrl).toBe(SOURCES[0].url); // 웹 접지 항목 — primary
    expect(sources[2].status).toBe("consensus");
    // Single-source pinning: the anchor is the winner's value, never an average.
    expect(payload.matrix.anchor.total).toBeCloseTo(12.8, 5);
    expect(payload.matrix.anchor.distinctVerified).toBe(1);
    expect(payload.matrix.primarySource.label).toBe("글로벌 리서치 전망 리포트");
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain(
      "단일 출처 고정: 글로벌 리서치 전망 리포트",
    );
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain("실질 단일 소스 — 교차 아님");
    // 선험 항목은 페이로드에 남되 근거 등급이 recollection이다.
    expect(sources[1].evidenceClass).toBe("recollection");
    expect(proseListKo(sources[1].note, " — ")).toContain("모델 기억 — 근거 미확인");
  });

  test("앵커 소스 중복 통합 — normUrl 동등한 두 웹 항목은 하나로 통합된다", async () => {
    // scheme/www/query/trailing-slash만 다른 두 발췌 URL — 발췌 검증(URL 정확
    // 일치)은 각각 통과하지만 같은 출처다. 같은 계층(웹)끼리는 먼저 온 항목이
    // 이기고, 나중 항목은 승자 라벨을 명시한 통합 문구와 함께 excluded가 된다.
    llmStub.json = {
      ...stubCompletion(),
      sources: [],
    };
    setWebResearchOverrideForTests({ configured: true, sources: VARIANT_URL_SOURCES });
    llmStub.extractJson = {
      items: [
        { source_label: "알파 웹 출처", url: VARIANT_URL_SOURCES[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
        { source_label: "베타 웹 출처", url: VARIANT_URL_SOURCES[1].url, excerpt_index: 1, size_b: 12.8, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 중복 동일URL 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const payload = payloadOf(aid);
    const sources = payload.matrix.anchor.sources as Array<{
      label: string;
      status: string;
      note: string;
      sourceUrl?: string;
    }>;
    expect(sources).toHaveLength(2);
    expect(sources[0].label).toBe("알파 웹 출처"); // 먼저 온 웹 항목 — 승자
    expect(sources[0].status).toBe("consensus");
    expect(sources[0].sourceUrl).toBe(VARIANT_URL_SOURCES[0].url);
    expect(sources[1].label).toBe("베타 웹 출처"); // normUrl 동등 — 통합 탈락
    expect(sources[1].status).toBe("excluded");
    expect(proseListKo(sources[1].note, " — ")).toContain("동일 소스 중복 — 알파 웹 출처과(와) 통합");
    // Single-source pinning: the surviving web item is the one primary.
    expect(payload.matrix.anchor.total).toBeCloseTo(12.8, 5);
    expect(payload.matrix.primarySource.label).toBe("알파 웹 출처");
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain("단일 출처 고정: 알파 웹 출처");
  });

  test("앵커 소스 중복 통합 — 재발간판은 fuzzyLabel로 통합되고 별개 출처는 후보로 남는다", async () => {
    // 같은 보고서의 연도·판 표기만 다른 두 LLM 라벨("… 시장 전망 2030 (2025 ed.)"
    // vs "… Outlook 2031")은 generic-word·연도 제거 후 같은 잔여 식별자로
    // 통합된다(동일 계층 — 먼저 온 항목 승). 진짜 다른 출처는 그대로 남는다(음성 대조).
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        {
          label: "Acme 배터리 시장 전망 2030 (2025 ed.)",
          estimate: 8.0,
          status: "consensus",
          methodology: "2030년 전망판",
        },
        { label: "Acme 배터리 Outlook 2031", estimate: 8.4, status: "consensus", methodology: "재발간판" },
        { label: "Bosch 파워셀 연구", estimate: 9.0, status: "consensus", methodology: "별개 출처" },
      ],
    };
    // D-1: a grounded web source is required — keep the LLM pool for the dedup
    // assertions while the verified web source grounds the anchor.
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [{ source_label: "검증 웹 출처", url: SOURCES[0].url, excerpt_index: 0, size_b: 8.0, year: 2026 }],
    };
    const { aid } = insertAnalysis("앵커 중복 재발간판 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const sources = payloadOf(aid).matrix.anchor.sources as Array<{
      label: string;
      status: string;
      note: string;
      sourceUrl?: string;
    }>;
    expect(sources).toHaveLength(4);
    const web = sources.find((s) => s.sourceUrl === SOURCES[0].url);
    expect(web?.status).toBe("consensus");
    expect(web?.label).toBe("검증 웹 출처");
    const republish = sources.find((s) => s.label === "Acme 배터리 Outlook 2031");
    expect(republish?.status).toBe("excluded");
    expect(proseListKo(republish?.note, " — ")).toContain(
      "동일 소스 중복 — Acme 배터리 시장 전망 2030 (2025 ed.)과(와) 통합",
    );
    const bosch = sources.find((s) => s.label === "Bosch 파워셀 연구");
    expect(bosch?.status).toBe("excluded");
    // Single-source pinning: the grounded web source is the anchor (no average);
    // the merged republish estimate (8.4) is never counted.
    expect(payloadOf(aid).matrix.anchor.total).toBeCloseTo(8.0, 5);
    expect(payloadOf(aid).matrix.primarySource.label).toBe("검증 웹 출처");
    expect(payloadOf(aid).matrix.anchor.distinctVerified).toBe(1);
  });

  test("앵커 단일 출처 고정 — 중복 통합·단일 선택 뒤 저장에는 primary 하나만 남는다", async () => {
    // 같은 출처가 두 라벨로 제시되어 하나로 통합되면 남는 합의 소스는 1개 —
    // 평균이 다중 소스 교차처럼 보이지 않도록 요약에 가드 문구를 덧붙인다.
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        { label: "유일 출처 리포트", estimate: 12.0, status: "consensus", methodology: "원판" },
        { label: "유일 출처 리포트", estimate: 12.5, status: "consensus", methodology: "같은 출처의 다른 표기" },
      ],
    };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("앵커 단일소스 가드 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const single = payloadOf(aid);
    const singleSources = single.matrix.anchor.sources as Array<{ status: string; sourceUrl?: string }>;
    expect(singleSources.filter((s) => s.status === "consensus")).toHaveLength(1);
    expect(singleSources.find((s) => s.status === "consensus")?.sourceUrl).toBe(SOURCES[0].url);
    expect(single.matrix.anchor.total).toBeCloseTo(12.0, 5); // 승자 추정치만 반영
    expect(single.matrix.primarySource.label).toBe("유일 출처 리포트");
    expect(combinedSummary(single.stepSummaries.find((s) => s.step === 2))).toContain(
      "단일 출처 고정: 유일 출처 리포트",
    );

    // 대조 — 서로 다른 두 출처가 있으면 최상위 하나만 primary, 다른 하나는 excluded.
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        { label: "갑 출처", estimate: 12.0, status: "consensus", methodology: "첫 출처" },
        { label: "을 출처", estimate: 13.0, status: "consensus", methodology: "둘째 출처" },
      ],
    };
    const { aid: aid2 } = insertAnalysis("앵커 다중소스 대조 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const multi = payloadOf(aid2);
    expect(multi.matrix.anchor.total).toBeCloseTo(12.0, 5);
    expect(multi.matrix.primarySource.label).toBe("갑 출처");
    const multSources = multi.matrix.anchor.sources as Array<{ status: string; sourceUrl?: string }>;
    expect(multSources.filter((s) => s.status === "consensus")).toHaveLength(1);
    expect(multSources.find((s) => s.status === "consensus")?.sourceUrl).toBe(SOURCES[0].url);
  });

  test("앵커 3소스 규칙 라벨 — 검증 출처 1개는 단일 소스, 2개는 교차 부족, 0개는 모델 추정이다", async () => {
    // design 2026-12-11-anchor-source-dedup 개정 2026-12-14 §3 / DEC-20261214-08.
    // 라벨의 근거는 **서로 다른 검증 출처 수**다.
    const step2Label = (payload: { stepSummaries: Array<Record<string, unknown>> }): string =>
      String(combinedSummary(payload.stepSummaries.find((s) => s.step === 2)) ?? "");

    // 1개 — 웹 발췌 추출 1건만 검증 통과.
    llmStub.json = { ...stubCompletion(), sources: [] };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    llmStub.extractJson = {
      items: [
        { source_label: "글로벌 리서치 전망 리포트", url: SOURCES[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 단일 검증 출처 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const single = payloadOf(aid);
    expect(single.matrix.anchor.total).toBeCloseTo(12.8, 5);
    expect(single.matrix.anchor.distinctVerified).toBe(1);
    expect(step2Label(single)).toContain("실질 단일 소스 — 교차 아님");

    // 2개 — 같은 문서가 아니라 서로 다른 URL 두 건.
    const TWO = [
      { title: "알파 시장 리포트", url: "https://example.com/alpha-report", snippet: "2026년 12.8B." },
      { title: "베타 산업 보고서", url: "https://example.org/beta-report", snippet: "2026년 6.5B." },
    ];
    setWebResearchOverrideForTests({ configured: true, sources: TWO });
    llmStub.extractJson = {
      items: [
        { source_label: "알파 시장 리포트", url: TWO[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
        { source_label: "베타 산업 보고서", url: TWO[1].url, excerpt_index: 1, size_b: 6.5, year: 2026 },
      ],
    };
    const { aid: aid2 } = insertAnalysis("앵커 두 검증 출처 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const two = payloadOf(aid2);
    // Single-source pinning: the anchor is the chosen primary's value, never an average.
    expect([12.8, 6.5].some((v) => Math.abs(two.matrix.anchor.total - v) < 0.005)).toBe(true);
    expect(two.matrix.anchor.distinctVerified).toBe(2);
    expect(step2Label(two)).toContain("실질 2개 소스 — 교차 확인 부족");
  });

  test("앵커 3소스 규칙 — 서로 다른 검증 URL 3개면 삼각검증으로 읽는다", async () => {
    // 세 번째 출처는 별도 발췌 목록으로 넣는다(검색 오버라이드는 호출마다 같은 목록).
    const THREE = [
      { title: "글로벌 리서치 전망", url: "https://example.com/global-outlook", snippet: "2026년 12.8B." },
      { title: "국내 산업 보고서", url: "https://example.org/domestic-industry", snippet: "2026년 12.6B." },
      { title: "제3 리서치 기관", url: "https://example.net/third-agency", snippet: "2026년 13.4B." },
    ];
    llmStub.json = { ...stubCompletion(), sources: [] };
    setWebResearchOverrideForTests({ configured: true, sources: THREE });
    llmStub.extractJson = {
      items: [
        { source_label: "글로벌 리서치 전망 리포트", url: THREE[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
        { source_label: "국내 산업 보고서", url: THREE[1].url, excerpt_index: 1, size_b: 12.6, year: 2026 },
        { source_label: "제3 리서치 기관", url: THREE[2].url, excerpt_index: 2, size_b: 13.4, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 삼각검증 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const tri = payloadOf(aid);
    expect(tri.matrix.anchor.distinctVerified).toBe(3);
    expect([12.8, 12.6, 13.4].some((v) => Math.abs(tri.matrix.anchor.total - v) < 0.005)).toBe(true);
    expect(combinedSummary(tri.stepSummaries.find((s) => s.step === 2))).toContain("검증 소스 3개 — 교차 확인");
  });

  test("앵커 3소스 규칙 — 같은 URL이 세 라벨(tracking·slash·fragment 변형)로 와도 정체성은 1개다", async () => {
    // design 2026-12-11-anchor-source-dedup 개정 2026-12-14 §2·§4 — 정체성은
    // URL 하나뿐이다. 라벨을 바꿔 세 번 인용해도 삼각검증이 되지 않는다.
    const SAME = [
      { title: "알파 리서치", url: "https://www.example.com/alpha-report?utm_source=a", snippet: "2026년 12.8B." },
      { title: "베타 산업 보고서", url: "http://example.com/alpha-report/", snippet: "2026년 12.6B." },
      { title: "감마 전망", url: "https://example.com/alpha-report#top", snippet: "2026년 13.4B." },
    ];
    llmStub.json = { ...stubCompletion(), sources: [] };
    setWebResearchOverrideForTests({ configured: true, sources: SAME });
    llmStub.extractJson = {
      items: [
        { source_label: "알파 리서치", url: SAME[0].url, excerpt_index: 0, size_b: 12.8, year: 2026 },
        { source_label: "베타 산업 보고서", url: SAME[1].url, excerpt_index: 1, size_b: 12.6, year: 2026 },
        { source_label: "감마 전망", url: SAME[2].url, excerpt_index: 2, size_b: 13.4, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 동일 URL 세 라벨 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const payload = payloadOf(aid);
    expect(payload.matrix.anchor.distinctVerified).toBe(1);
    // 승자(먼저 온 웹 항목)의 추정치만 수치에 남는다 — 12.6·13.4는 표가 아니다.
    expect(payload.matrix.anchor.total).toBeCloseTo(12.8, 5);
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain("실질 단일 소스 — 교차 아님");
    // 저장된 필드가 UI가 인쇄하는 라벨과 정확히 같다(같은 함수를 쓴다).
    const printed = storedAnchorEvidenceLabel({ distinctVerified: payload.matrix.anchor.distinctVerified });
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain(String(printed));
    // 두 패배 항목은 제자리에서 통합 문구와 함께 excluded로 남는다.
    const sources = payload.matrix.anchor.sources as Array<{ status: string; note: string; evidenceClass?: string }>;
    expect(sources.filter((s) => s.status === "excluded")).toHaveLength(2);
    expect(sources.filter((s) => s.evidenceClass === "verified")).toHaveLength(3);
  });

  test("앵커 3소스 규칙 — 모델 기억은 수치를 끌어가지 않는다(근거 등급과 단일 출처 고정)", async () => {
    const MIXED = [
      { title: "알파 시장 리포트", url: "https://example.com/alpha-report", snippet: "2026년 10B." },
      { title: "베타 산업 보고서", url: "https://example.org/beta-report", snippet: "2026년 11B." },
    ];
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        { label: "기억한 리서치 A", estimate: 40, status: "consensus", methodology: "기억" },
        { label: "기억한 리서치 B", estimate: 45, status: "consensus", methodology: "기억" },
      ],
    };
    setWebResearchOverrideForTests({ configured: true, sources: MIXED });
    llmStub.extractJson = {
      items: [
        { source_label: "알파 시장 리포트", url: MIXED[0].url, excerpt_index: 0, size_b: 10, year: 2026 },
        { source_label: "베타 산업 보고서", url: MIXED[1].url, excerpt_index: 1, size_b: 11, year: 2026 },
      ],
    };
    const { aid } = insertAnalysis("앵커 기억 배제 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const payload = payloadOf(aid);
    // Single-source pinning: the anchor is one verified source's value, never the memories' 40/45.
    expect([10, 11].some((v) => Math.abs(payload.matrix.anchor.total - v) < 0.005)).toBe(true);
    expect(payload.matrix.anchor.distinctVerified).toBe(2);
    expect(combinedSummary(payload.stepSummaries.find((s) => s.step === 2))).toContain(
      "실질 2개 소스 — 교차 확인 부족",
    );
    // Only the selected primary stays consensus; the other verified candidate is excluded by single-source pinning.
    const sources = payload.matrix.anchor.sources as Array<{ label: string; status: string; note: string }>;
    expect(sources.filter((s) => s.status === "consensus")).toHaveLength(1);
    expect(["알파 시장 리포트", "베타 산업 보고서"]).toContain(payload.matrix.primarySource.label);
    // 기억 항목은 페이로드에 남는다 — 다만 recollection으로 표시된다.
    for (const remember of ["기억한 리서치 A", "기억한 리서치 B"]) {
      const row = sources.find((s) => s.label === remember);
      expect(row).toBeDefined();
      expect(proseListKo(row?.note, " — ")).toContain("모델 기억 — 근거 미확인");
    }
  });

  // ── Amendment 2026-12-11 — step 3 권역 배분 접지(맥락 전용)·솔직한 폴백 ──
  test("step 3 접지 — 발췌가 있으면 권역 배분 프롬프트에 참고 맥락 전용 블록과 수요·보정 제약이 함께 주입된다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid, industryId } = insertAnalysis("권역 배분 접지 스텁 산업");
    // demandLine 재료 — 완료된 전방(수요처) 산업 분석 1건 + 큐레이션 엣지.
    const demandInd = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      demandInd,
      "수요처 스텁 산업",
      "수요처 스텁 산업",
      NOW,
    ]);
    const demandAid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      demandAid,
      demandInd,
      "completed",
      "test",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [
        ulid(),
        demandAid,
        1,
        JSON.stringify({
          matrix: {
            anchor: { total: 5.5 },
            innerDemandPrimarySource: true,
            primarySource: {
              label: "Verified demand source",
              url: "https://example.com/demand-verified",
              origin: "pool",
              raw: { sizeB: 5.5, year: 2026, sourceType: "generic_web" },
              toAnchor2026: { anchorTotal: 5.5, method: "same_year", factor: 1 },
              rankKeys: {
                recordedReference: 1,
                consensusTier: 0,
                periodDistance: 0,
                definitionFit: "unassessable_small_pool",
                publicationTier: 4,
                identityOrder: 0,
              },
            },
            cagrBase: { china: { seg_a: 0.08, seg_b: 0.06 } },
          },
        }),
        "test",
        NOW,
      ],
    );
    db.run(
      "INSERT INTO proxy_link (id, from_industry_id, to_industry_id, hop_type, coefficient, evidence_ref, relation, hop_distance, status) VALUES (?,?,?,?,?,?,?,?,?)",
      [ulid(), industryId, demandInd, "engineering", 1.0, "test", "전방", 1, "active"],
    );
    // calibrationConstraints 재료 — 사람이 기록한 외부 참조.
    appendExternalReference(db, {
      industry_id: industryId,
      source_label: "권역 접지 참조 전망",
      source_url: "https://example.com/recorded",
      target_year: 2030,
      external_cagr_pct: 8.7,
      external_size_b: 12 * 1.087 ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const step3 = llmStub.prompts.filter((p) => p.includes("Estimate the weight of each region and the segment mix"));
    expect(step3).toHaveLength(1);
    const prompt = step3[0];
    // R6 — 권역 배분 발췌는 맥락 블록으로만: 참고 맥락 전용 라벨 + 값 배정 금지 문구 + 발췌 렌더링.
    expect(prompt).toContain("[Regional allocation excerpts — reference context only]");
    expect(prompt).toContain("Do not assign weight or mix values directly from these excerpts");
    expect(prompt).toContain(`[1] ${SOURCES[0].title} (${SOURCES[0].url})`);
    // amendment 결정 1 — step 4가 이미 받던 재료(demandLine·calibrationConstraints)를 동일하게 받는다.
    expect(prompt).toContain("[Demand-side evidence");
    expect(prompt).toContain("수요처 스텁 산업");
    expect(prompt).toContain("[Calibration constraints — v2 loop]");
    expect(prompt).toContain("External reference growth rate: 8.70%");
    // 프롬프트 계약 — adjustment는 실제 근거(수요처 지리·보정 드라이버·발췌 [n])를 요구한다.
    expect(prompt).toContain(
      "which demand-side (forward) industry's geography, which correction driver, or which excerpt [n] it relies on",
    );
    expect(prompt).toContain("violates the contract");
  });

  test("step 3 열화 — 검색이 공백이면 권역 배분 발췌 블록이 생략되고 기존 맥락 없는 프롬프트로 간다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: [] }); // 검색 가능하지만 결과 0건
    const { aid, industryId } = insertAnalysis("권역 배분 열화 스텁 산업");
    insertGroundedReference(industryId);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const step3 = llmStub.prompts.filter((p) => p.includes("Estimate the weight of each region and the segment mix"));
    expect(step3).toHaveLength(1);
    const prompt = step3[0];
    expect(prompt).not.toContain("[Regional allocation excerpts — reference context only]");
    expect(prompt).not.toContain("Do not assign weight or mix values directly from these excerpts");
  });

  test("step 3 솔직한 폴백 — 저장 adjustment는 기계 산출문으로 시작하고 LLM 원문 또는 근거 미제공 마커 + 검증 전 접미가 뒤따른다", async () => {
    // china에만 근거 문장을 실은 6권역 회신 — 나머지 5개는 adjustment를 말하지 않았다.
    llmStub.json = {
      ...stubCompletion(),
      regions: cleanRegions.map((r) => (r.code === "china" ? r : { code: r.code, weight: r.weight, mix: r.mix })),
    };
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    const { aid, industryId } = insertAnalysis("권역 폴백 노트 스텁 산업");
    insertGroundedReference(industryId);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const regions = payloadOf(aid).matrix.regions as Array<{ code: string; adjustment: string }>;
    // §5.6 Amendment 2026-12-14b — 기계 절이 먼저("어떻게"), 그다음 가중치가 실제로
    // 어디서 왔는지(이 실행은 권역 prior가 없어 ungrounded), LLM 근거 또는 근거 미제공
    // 마커와 검증 전 접미가 뒤따른다("왜"). 균등 분배는 더 이상 비교 기준이 아니다.
    const china = proseKo(regions.find((r) => r.code === "china")?.adjustment);
    expect(china).toMatch(
      /^기계 산출: 가중치 [\d.]+% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 발췌 없음 — 맥락 없이 LLM 추정 · 앵커 \$12\.00B × 가중치×믹스로 기준선 셀 구성\(소수 3자리 반올림\) — 스텁 배분 — 검증 전$/,
    );
    expect(china).not.toContain("균등 분배");
    for (const r of regions.filter((x) => x.code !== "china")) {
      expect(
        proseKo(r.adjustment).endsWith(" — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전"),
      ).toBe(true);
      expect(proseKo(r.adjustment).startsWith("기계 산출: ")).toBe(true);
      // Amendment 2026-12-14 §11 — 균등 prior 폴백 문구는 더 이상 존재하지 않는다:
      // 가중치는 응답에서 온 정규화 값이고, 기원 절은 그 사실만 말한다.
      expect(proseKo(r.adjustment)).not.toContain("폴백");
    }
    // 노트의 가중치는 정규화 뒤 값이다 — 합계 100이므로 정규화 없이 원문 그대로.
    expect(proseKo(regions.find((r) => r.code === "europe")?.adjustment)).toContain(
      "기계 산출: 가중치 14.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 발췌 없음 — 맥락 없이 LLM 추정",
    );
    // 근거처럼 읽히는 구 자리표시자("LLM 추정 배분")는 adjustment 필드에 더 이상 없다.
    expect(regions.every((r) => !proseKo(r.adjustment).includes("LLM 추정 배분"))).toBe(true);
  });

  // ── 권역 퇴화 감지 (design 2026-12-11-region-degeneracy-detection) ──
  // 정합 설계(2026-12-12) 이후 저장 기준선은 step 3 가중치×믹스에서 유도되므로,
  // 테스트는 구조를 step 3 스텁으로, CAGR을 step 4 스텁으로 분리해 공급한다.
  type StoredRegion = {
    code: string;
    weight: number;
    mix: Record<string, number>;
    adjustment: string;
    valueOrigin?: string;
    degenerateWith?: string[];
    // 권역 prior 편차 (design 2026-12-14-region-share-benchmark-prior §4.1).
    priorWeight?: number;
    weightDeviationPp?: number;
    weightBasis?: "prior" | "model" | "model_unexplained" | "ungrounded";
    weightAdjustmentReason?: string;
  };

  test("퇴화 감지 1 — step 4가 한 권역의 CAGR을 누락하면 그 권역만 valueOrigin 'fallback', 온전히 응답한 권역은 'llm'", async () => {
    llmStub.json = stubWith(cleanRegions, omitKey(distinctCagr, "mea"));
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("권역 누락 기원 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const regions = payloadOf(aid).matrix.regions as StoredRegion[];
    // 누락 권역(mea)의 CAGR 셀은 0.05 폴백 — fallback (구조는 step 3이 온전히 줬다).
    expect(regions.find((r) => r.code === "mea")?.valueOrigin).toBe("fallback");
    for (const code of REGION_CODES.filter((c) => c !== "mea")) {
      expect(regions.find((r) => r.code === code)?.valueOrigin).toBe("llm");
    }
    // 유도 기준선은 권역마다 다르고 CAGR도 달라 퇴화 그룹은 없다(음성 대조).
    expect(regions.every((r) => r.degenerateWith === undefined)).toBe(true);
    // 폴백 권역은 퇴화와 무관하게 요약·pendingInputs에 이름으로 남는다.
    const s4 = payloadOf(aid).stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain("폴백 값 권역: mea — [[needs_verification]]");
    expect(combinedSummary(s4)).not.toContain("동일 값(퇴화)");
    expect(pendingKo(s4)).toContain("퇴화·폴백 권역 실제 수치 입력(mea)");
  });

  test("퇴화 감지 2 — LLM이 같은 가중치·믹스·CAGR 행을 제시한 권역 3개는 서로의 코드로 그룹핑되고 상이 권역은 무영향이다", async () => {
    // 메커니즘 2: LLM이 소수 권역의 구조(가중치·믹스)와 CAGR 행을 통째로 복제 —
    // origin은 llm(모든 층이 LLM 응답)이지만 유도 셀이 정확히 같아 퇴화다.
    llmStub.json = stubWith(
      twinRegions,
      Object.fromEntries(
        REGION_CODES.map((r) => [r, ["apac_ex_china", "mea", "latam_row"].includes(r) ? twinRow : distinctCagr[r]]),
      ),
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("LLM 복제 퇴화 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const regions = payloadOf(aid).matrix.regions as StoredRegion[];
    expect(regions.find((r) => r.code === "apac_ex_china")?.degenerateWith).toEqual(["mea", "latam_row"]);
    expect(regions.find((r) => r.code === "mea")?.degenerateWith).toEqual(["apac_ex_china", "latam_row"]);
    expect(regions.find((r) => r.code === "latam_row")?.degenerateWith).toEqual(["apac_ex_china", "mea"]);
    // 음성 대조 — 상이한 세 권역은 마커 없이 그대로다.
    for (const code of ["china", "north_america", "europe"]) {
      expect(regions.find((r) => r.code === code)?.degenerateWith).toBeUndefined();
      expect(regions.find((r) => r.code === code)?.valueOrigin).toBe("llm");
    }
    // 복제 멤버 전원 origin llm — 그룹핑은 origin과 무관(두 필드가 서로를 함의하지 않는다).
    expect(
      ["apac_ex_china", "mea", "latam_row"].every((c) => regions.find((r) => r.code === c)?.valueOrigin === "llm"),
    ).toBe(true);
  });

  test("퇴화 감지 2b — 혼합 기원: CAGR을 누락한(fallback) 권역도 저장 값이 정확히 같으면 같은 그룹에 들어간다", async () => {
    // 세 권역이 같은 가중치·믹스를 제안받고, latam_row만 step 4에서 CAGR을 누락해
    // 0.05 폴백 — 복제 행(0.05)과 정확히 같은 시그니처.
    llmStub.json = stubWith(
      twinRegions,
      omitKey(
        Object.fromEntries(
          REGION_CODES.map((r) => [r, ["apac_ex_china", "mea", "latam_row"].includes(r) ? twinRow : distinctCagr[r]]),
        ),
        "latam_row",
      ),
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("혼합 기원 퇴화 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const regions = payloadOf(aid).matrix.regions as StoredRegion[];
    const latam = regions.find((r) => r.code === "latam_row");
    const apac = regions.find((r) => r.code === "apac_ex_china");
    const mea = regions.find((r) => r.code === "mea");
    expect(latam?.valueOrigin).toBe("fallback"); // CAGR 폴백
    expect(apac?.valueOrigin).toBe("llm"); // 메커니즘 2
    expect(mea?.valueOrigin).toBe("llm");
    // origin이 갈려도 그룹핑은 된다 — 세 멤버 모두 나머지 둘을 기록.
    expect(latam?.degenerateWith).toEqual(["apac_ex_china", "mea"]);
    expect(apac?.degenerateWith).toEqual(["mea", "latam_row"]);
    expect(mea?.degenerateWith).toEqual(["apac_ex_china", "latam_row"]);
  });

  test("퇴화 감지 3 — 퇴화 런의 step-4 요약·pendingInputs에 검증 마커가 있고 깨끗한 런에는 없다", async () => {
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // 깨끗한 런 — 권역별 상이한 가중치·믹스·CAGR, 전원 온전히 응답.
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    const { aid } = insertAnalysis("퇴화 없는 깨끗한 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const clean = payloadOf(aid);
    const cleanS4 = clean.stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(cleanS4)).not.toContain("동일 값(퇴화)");
    expect(combinedSummary(cleanS4)).not.toContain("폴백 값 권역");
    expect(pendingKo(cleanS4).some((p: string) => p.includes("실제 수치 입력"))).toBe(false);
    const cleanRegionsStored = clean.matrix.regions as StoredRegion[];
    expect(cleanRegionsStored.every((r) => r.valueOrigin === "llm" && r.degenerateWith === undefined)).toBe(true);

    // 퇴화 런 — 3개 권역 LLM 복제.
    llmStub.json = stubWith(
      twinRegions,
      Object.fromEntries(
        REGION_CODES.map((r) => [r, ["apac_ex_china", "mea", "latam_row"].includes(r) ? twinRow : distinctCagr[r]]),
      ),
    );
    const { aid: aid2 } = insertAnalysis("퇴화 마커 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const s4 = payloadOf(aid2).stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain(
      "권역 3개 동일 값(퇴화): apac_ex_china, mea, latam_row — [[needs_verification]]",
    );
    expect(pendingKo(s4)).toContain("퇴화·폴백 권역 실제 수치 입력(apac_ex_china, mea, latam_row)");
  });

  test("퇴화 감지 3b (결정 2로 뒤집힘, design §3.5) — step 3 성공 + step 4 실패(unparseable): 그 단계에서 실패 종료, 버전 없음", async () => {
    // step-4 프롬프트만 JSON 파싱 실패로 떨어뜨린다. 결정 2(design
    // 2026-12-12-s1-consistency)로 CAGR 호출이 실패한 실행은 0.05 폴백 매트릭스를
    // 저장하지 않고 그 자리에서 실패로 끝난다 — 기준선은 이미 유도됐어도 저장 안 된다.
    llmStub.json = stubCompletion(); // china 가중치 100, 나머지 5개 권역 미응답
    llmStub.notJsonMarkers = [STEP4_PROMPT_MARK];
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("스켈레톤 퇴화 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("4단계");
    expect(statusOf(aid)).toBe("failed");
    expect(errorOf(aid)).toContain("4단계(셀별 CAGR·시나리오 밴드)");
    expect(errorOf(aid)).toContain("응답을 JSON으로 해석하지 못했습니다");
    expect(
      (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c,
    ).toBe(0);
  });

  // ── 결정 2·결함 수정 2건 (design 2026-12-12-s1-consistency §3.2 예외·§4.6·§4.7) ──
  test("결함 수정(§4.6) — 잘못된 형태의 CAGR 셀은 0으로 접히지 않고 누락과 같게 0.05 폴백 + 권역 fallback", async () => {
    llmStub.json = stubWith(cleanRegions, {
      ...distinctCagr,
      china: { seg_a: 0.07, seg_b: "0.08" as unknown as number }, // 문자열 — 유한 수 아님
      mea: { seg_a: null as unknown as number, seg_b: 0.04 }, // null
    });
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("잘못된 CAGR 셀 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix } = payloadOf(aid);
    // 유한한 숫자는 그대로, 잘못된 형태는 0.05 폴백("값을 얻지 못했다") — 성장률
    // 0%가 "LLM 추정"으로 표시되던 거짓이 사라진다.
    expect(matrix.cagrBase.china.seg_a).toBe(0.07);
    expect(matrix.cagrBase.china.seg_b).toBe(0.05);
    expect(matrix.cagrBase.mea.seg_a).toBe(0.05);
    expect(matrix.cagrBase.mea.seg_b).toBe(0.04);
    const regions = matrix.regions as StoredRegion[];
    expect(regions.find((r) => r.code === "china")?.valueOrigin).toBe("fallback");
    expect(regions.find((r) => r.code === "mea")?.valueOrigin).toBe("fallback");
    expect(regions.find((r) => r.code === "apac_ex_china")?.valueOrigin).toBe("llm");
    const s4 = payloadOf(aid).stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain("폴백 값 권역: china, mea — [[needs_verification]]");
  });

  test("결함 수정(§4.7) — 범위 밖 밴드 오버라이드는 거부(고정 아님)되고 기본 밴드가 쓰인다; 거부 사실이 요약·pendingInputs에 남는다", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    // china|seg_a 기본 CAGR 0.03, apac_ex_china|seg_a 0.042, north_america|seg_b 0.076.
    llmStub.json.overrides = [
      { region: "china", segment: "seg_a", down: -0.02, up: 0.31 }, // down 음수 + up > 0.25
      { region: "apac_ex_china", segment: "seg_a", down: 0.05, up: 0.06 }, // down > c
      { region: "north_america", segment: "seg_b", down: 0.03, up: 0.09 }, // 0.03 ≤ 0.076 ≤ 0.09 — 정상
    ];
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("밴드 오버라이드 범위 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    // 정상 오버라이드만 저장된다.
    expect(Object.keys(matrix.bandOverrides ?? {})).toEqual(["north_america|seg_b"]);
    // 거부된 셀은 기본 밴드(0.5c ~ 1.55c)로 읽힌다 — market-sizing.ts bandFor 계약.
    expect(bandFor(matrix as any, "china", "seg_a")).toEqual({ down: 0.015, base: 0.03, up: 0.0465 });
    expect(bandFor(matrix as any, "north_america", "seg_b")).toEqual({ down: 0.03, base: 0.076, up: 0.09 });
    const s4 = stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain(
      "밴드 오버라이드 2건 범위 위반으로 미저장(china|seg_a: down -0.02, up 0.31; apac_ex_china|seg_a: down 0.05, up 0.06)",
    );
    expect(pendingKo(s4)).toContain("밴드 오버라이드 재제안 필요(2건)");
  });

  test("결정 2 예외(§3.2) — 웹 발췌 추출 호출만 실패해도 외부 참조가 있으면 접지 없이 정직하게 완료한다", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    llmStub.notJsonMarkers = [EXTRACTION_MARKER]; // 추출 3건만 파싱 실패
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid, industryId } = insertAnalysis("추출 실패 열화 스텁 산업");
    insertGroundedReference(industryId);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(statusOf(aid)).toBe("completed");
    const { matrix, stepSummaries } = payloadOf(aid);
    // URL이 붙는 웹 접지 소스·전망은 하나도 없다 — 검증 통과분만 반영하는 R2 계약.
    expect(matrix.anchor.sources.every((s: { sourceUrl?: string }) => !s.sourceUrl)).toBe(true);
    expect(matrix.externalForecast?.sourceUrl ?? null).toBe(null);
    // 접지 없이 진행한 사실은 요약에 남는다: 앵커는 모델 기억(검증 출처 0개)이고,
    // 개정 2026-12-14 §3의 라벨이 "다중 소스" 대신 그 사실을 말한다.
    expect(combinedSummary(stepSummaries.find((s) => s.step === 2))).toContain("외부 소스 없음 — 모델 추정");
    expect(matrix.anchor.distinctVerified).toBe(0);
  });

  // ── design 2026-12-12-step3-4-reconciliation — 단일 구조 사슬(가중치权威) ──
  const cellsTotal = (rows: Record<string, Record<string, number>>): number =>
    Object.values(rows)
      .flatMap((cells) => Object.values(cells))
      .reduce((a, b) => a + b, 0);

  test("정합 1 — 셀이 내는 권역 점유율 = 가중치 열·파이 값 (보고된 결함의 회귀 잠금, 발산 0)", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("정합 코히어런스 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix } = payloadOf(aid);
    const regions = matrix.regions as StoredRegion[];
    const total = cellsTotal(matrix.baseline2026);
    expect(total).toBeCloseTo(ANCHOR, 2);
    for (const r of regions) {
      const regionCells = Object.values(matrix.baseline2026[r.code] as Record<string, number>).reduce(
        (a, b) => a + b,
        0,
      );
      // 셀이 내는 점유율 = w_i / Σw (3자리) = 저장 가중치 열(= 파이의 value).
      expect((regionCells / total) * 100).toBeCloseTo(cleanWeights[r.code], 3);
      expect(r.weight).toBe(cleanWeights[r.code]);
    }
    // 세그먼트 축도 같은 사슬 — 권역 내 셀 비율 = 저장 믹스.
    const chinaMix = regions.find((r) => r.code === "china")?.mix ?? { seg_a: 0, seg_b: 0 };
    expect(matrix.baseline2026.china.seg_a / matrix.baseline2026.china.seg_b).toBeCloseTo(
      chinaMix.seg_a / chinaMix.seg_b,
      6,
    );
  });

  test("정합 2 — 재정합 수학: 셀 = round3(앵커 × w/Σw × m/Σm), 저장 합계 = 앵커", async () => {
    const weights: Record<string, number> = {
      china: 30,
      apac_ex_china: 20,
      north_america: 18,
      europe: 14,
      mea: 10,
      latam_row: 12,
    }; // Σ = 104
    const mixes: Record<string, Record<string, number>> = {
      china: { seg_a: 70, seg_b: 40 }, // Σm = 110 — mix 계약도 어긴 스텁
      apac_ex_china: { seg_a: 55, seg_b: 45 },
      north_america: { seg_a: 50, seg_b: 50 },
      europe: { seg_a: 35, seg_b: 65 },
      mea: { seg_a: 45, seg_b: 55 },
      latam_row: { seg_a: 60, seg_b: 40 },
    };
    llmStub.json = stubWith(
      REGION_CODES.map((code) => ({ code, weight: weights[code], mix: mixes[code], adjustment: "스텁 배분" })),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("재정합 수학 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix } = payloadOf(aid);
    const W = Object.values(weights).reduce((a, b) => a + b, 0);
    expect(W).toBe(104);
    const round3 = (v: number): number => Math.round(v * 1000) / 1000;
    let preKTotal = 0;
    for (const code of REGION_CODES) {
      const M = Object.values(mixes[code]).reduce((a, b) => a + b, 0);
      for (const seg of ["seg_a", "seg_b"]) {
        const exact = round3(ANCHOR * (weights[code] / W) * (mixes[code][seg] / M));
        preKTotal += exact;
        // k는 라운딩 드리프트만 바로잡는다(|k − 1| ≪ 0.001). 격자 잔여 패스는 최대
        // 셀에 0.001B 칸을 더하거나 뺄 수 있으므로 셀은 도출식과 그 범위 안에서 일치.
        expect(Math.abs(matrix.baseline2026[code][seg] - exact)).toBeLessThanOrEqual(0.0015);
      }
    }
    // 저장 합계 = 앵커 — 0.001B 격자 위에서 정확히(k 한 패스만으로는 이 스텁이 11.999로
    // 남는다 — 잔여 패스가 1격자를 메운다).
    expect(Math.round(cellsTotal(matrix.baseline2026) * 1000)).toBe(Math.round(ANCHOR * 1000));
    // k = 앵커 / 라운딩 전 합계 — 저장 요약의 값과 재현된다.
    const expectedK = ANCHOR / preKTotal;
    const s4 = payloadOf(aid).stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain(
      `라운딩 재정합 k ${expectedK.toFixed(3)} · 라운딩 잔여 1격자(0.001B) 격자 단위 분배(동률 묶음 우선) → 저장 합계 12.000B = 앵커 $12.00B(0.001B 격자 기준)`,
    );
    expect(Math.abs(expectedK - 1)).toBeLessThan(0.001);
  });

  test("정합 3 — 가중치 정규화: 원문 합계 102·87은 저장 셀에 반영되고 요약에 합계·정규화가 밝혀진다; 합계 100은 정규화 절이 없다", async () => {
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // Amendment 2026-12-14 §11 — 6권역 전부 응답해야 한다(누락은 균등 prior가 아니라 정지).
    // 합계가 100이 아니면 정규화는 그대로 일어난다(오프계약 응답은 폴백이 아니다).
    const run = async (weightsByCode: Record<string, number>, name: string) => {
      llmStub.json = stubWith(
        REGION_CODES.map((code) => ({
          code,
          weight: weightsByCode[code],
          mix: { seg_a: 50, seg_b: 50 },
          adjustment: "스텁 배분",
        })),
        distinctCagr,
      );
      const { aid } = insertAnalysis(name);
      await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
      return payloadOf(aid);
    };
    // Σ = 102.
    const w102: Record<string, number> = {
      china: 29,
      apac_ex_china: 19,
      north_america: 15,
      europe: 12,
      mea: 10,
      latam_row: 17,
    };
    const p102 = await run(w102, "가중치 합계 102 스텁 산업");
    expect(Object.values(w102).reduce((a, b) => a + b, 0)).toBe(102);
    for (const code of REGION_CODES) {
      expect(p102.matrix.regions.find((r: StoredRegion) => r.code === code).weight).toBeCloseTo(
        (w102[code] / 102) * 100,
        3,
      );
      // 셀 = 앵커 × (원문 w / 102) × (믹스 / 100) — 정규화된 수학 그대로.
      expect(p102.matrix.baseline2026[code].seg_a).toBeCloseTo((ANCHOR * (w102[code] / 102)) / 2, 3);
    }
    const s3_102 = p102.stepSummaries.find((s) => s.step === 3);
    expect(combinedSummary(s3_102)).toContain(
      " 기계 산출: 가중치 합계 102.00% · 102≠100 — 0.980 배율로 정규화 후 셀 구성 · 가중치×믹스로 기준선 셀 구성(step 4 별도 기준선 제안 없음)",
    );
    // Σ = 87 — 다른 배율.
    const w87 = { china: 23, apac_ex_china: 16, north_america: 13, europe: 10, mea: 8, latam_row: 17 };
    const p87 = await run(w87, "가중치 합계 87 스텁 산업");
    const s3_87 = p87.stepSummaries.find((s) => s.step === 3);
    expect(combinedSummary(s3_87)).toContain(
      " 기계 산출: 가중치 합계 87.00% · 87≠100 — 1.149 배율로 정규화 후 셀 구성",
    );
    expect((p87.matrix.regions as StoredRegion[]).find((r) => r.code === "china")?.weight).toBeCloseTo(
      (23 / 87) * 100,
      3,
    );
    // Σ = 100 — 6개 권역 전원 응답. 정규화 절 없음, 가중치는 원문 그대로.
    const p100 = await run(cleanWeights, "가중치 합계 100 스텁 산업");
    const s3_100 = p100.stepSummaries.find((s) => s.step === 3);
    expect(combinedSummary(s3_100)).toContain(
      " 기계 산출: 가중치 합계 100.00% · 가중치×믹스로 기준선 셀 구성(step 4 별도 기준선 제안 없음)",
    );
    expect(combinedSummary(s3_100)).not.toContain("정규화");
    // 균등 prior 폴백 문구는 어떤 실행에서도 나오지 않는다.
    for (const p of [p102, p87, p100]) {
      const s3 = p.stepSummaries.find((s) => s.step === 3);
      expect(combinedSummary(s3)).not.toContain("균등");
      expect(combinedSummary(s3)).not.toContain("폴백");
    }
  });

  test("정합 4 — 방어: 전 권역 명시적 0 가중치는 실행을 실패로 종료하고 버전을 저장하지 않는다", async () => {
    llmStub.json = stubWith(
      REGION_CODES.map((code) => ({ code, weight: 0, mix: { seg_a: 50, seg_b: 50 }, adjustment: "스텁 배분" })),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("제로 가중치 정합 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("기준선 구조가 모두 0 가중치로 해석되어");
    expect(
      (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c,
    ).toBe(0);
  });

  test("정합 4 — 음수 가중치·무효 믹스는 균등 prior로 접히지 않고 실행을 멈춘다 (Amendment 2026-12-14 §11)", async () => {
    llmStub.json = stubWith(
      cleanRegions.map((r) => {
        if (r.code === "north_america") return { ...r, weight: -5 }; // 음수 — 정규화를 독으로 오염시킬 값
        return r;
      }),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("음수 가중치 정지 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    // 실패 기록은 단계·사유를 말하고, 매트릭스 버전은 저장되지 않는다.
    expect(errorOf(aid)).toContain("3단계(권역·세그먼트 배분)");
    expect(errorOf(aid)).toContain("north_america 가중치");
    expect(statusOf(aid)).toBe("failed");
    expect(versionCountOf(aid)).toBe(0);
    // 유계 재시도 1회 — step 3 호출이 정확히 두 번 발사된다(전 키 무효·전 키 0 믹스도
    // 같은 규칙으로 정지하며, 그 경우들은 sizing-uniform-fallback.test.ts가 고정한다).
    expect(llmStub.prompts.filter((p) => p.includes(STEP3_PROMPT_MARK))).toHaveLength(2);
  });

  test("정합 5 — 같은 가중치·믹스를 응답한 두 권역은 같은 기준선을 유도해 하나의 퇴화 그룹이 된다; CAGR이 다르면 묶지 않는다", async () => {
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // Amendment 2026-12-14 §11 — 누락 권역은 더 이상 같은 균등 prior로 유도되지 않는다.
    // 퇴화 그룹은 이제 "모델이 같은 구조를 두 번 말했다"로만 생긴다: mea와 latam_row에
    // 같은 가중치·같은 믹스를 준다(둘 다 유효한 응답 값이다).
    const twin = cleanRegions.map((r) =>
      ["mea", "latam_row"].includes(r.code) ? { ...r, weight: 10, mix: { seg_a: 50, seg_b: 50 } } : r,
    );
    // (a) step 4도 두 권역의 CAGR을 같게(0.05) 답한다 → 동일 시그니처.
    const twinCagr = { ...distinctCagr, mea: { seg_a: 0.05, seg_b: 0.05 }, latam_row: { seg_a: 0.05, seg_b: 0.05 } };
    llmStub.json = stubWith(twin, twinCagr);
    const { aid } = insertAnalysis("동일 구조 권역 쌍 퇴화 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const regions = payloadOf(aid).matrix.regions as StoredRegion[];
    expect(regions.find((r) => r.code === "mea")?.degenerateWith).toEqual(["latam_row"]);
    expect(regions.find((r) => r.code === "latam_row")?.degenerateWith).toEqual(["mea"]);
    // 구조 층 폴백은 없다 — 기원은 CAGR 층에서만 결정된다(둘 다 CAGR을 받았다 → llm).
    expect(regions.find((r) => r.code === "mea")?.valueOrigin).toBe("llm");
    // (b) 대조 — 같은 유도 기준선, 다른 CAGR: 시그니처는 CAGR 축도 포함 → 묶지 않는다.
    llmStub.json = stubWith(twin, distinctCagr);
    const { aid: aid2 } = insertAnalysis("동일 구조 권역 쌍 대조 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const control = payloadOf(aid2).matrix.regions as StoredRegion[];
    const b = (code: string): number =>
      Object.values(payloadOf(aid2).matrix.baseline2026[code] as Record<string, number>).reduce((x, y) => x + y, 0);
    expect(b("mea")).toBe(b("latam_row"));
    expect(control.find((r) => r.code === "mea")?.degenerateWith).toBeUndefined();
    expect(control.find((r) => r.code === "latam_row")?.degenerateWith).toBeUndefined();
    // 기준선은 같아도 퇴화로 묶이지는 않는다 — 요약에 이름이 없다.
    const s4 = payloadOf(aid2).stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).not.toContain("폴백 값 권역");
    expect(combinedSummary(s4)).not.toContain("동일 값(퇴화)");
  });

  test("정합 5 (결정 2로 뒤집힘, design §3.5) — 이중 실패(step 3·4 모두 unparseable): 3단계에서 멈춘다, 버전 없음", async () => {
    llmStub.json = stubCompletion();
    llmStub.notJsonMarkers = [STEP3_PROMPT_MARK, STEP4_PROMPT_MARK];
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("이중 실패 정지 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("3단계");
    // 균등 스켈레톤(anchorTotal / 18)은 더 이상 저장되지 않는다 — step 3 실패가
    // 곧 실행의 끝이다(design 2026-12-12-s1-consistency 결정 2).
    expect(statusOf(aid)).toBe("failed");
    expect(errorOf(aid)).toContain("3단계(권역·세그먼트 배분)");
    expect(versionCountOf(aid)).toBe(0);
  });

  test("정합 6 — 기계 보고·레이어링: step 3·4 요약은 summarize 뒤 저장 문자열에 덧붙여지고 scale/rawTotal 문구는 없다; step 4 프롬프트는 기준선을 요구하지 않는다", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("기계 보고 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { stepSummaries } = payloadOf(aid);
    const s3 = stepSummaries.find((s) => s.step === 3);
    const s4 = stepSummaries.find((s) => s.step === 4);
    // 덧붙임 — LLM이 쓴 요약 문자열 뒤에 붙는다(재작성에 뭉개지지 않는다).
    expect(combinedSummary(s3).startsWith("스텁 단계 요약 — 테스트 고정문 기계 산출:")).toBe(true);
    expect(combinedSummary(s4).startsWith("스텁 단계 요약 — 테스트 고정문 기계 산출:")).toBe(true);
    expect(combinedSummary(s3)).toContain("가중치×믹스로 기준선 셀 구성(step 4 별도 기준선 제안 없음)");
    expect(combinedSummary(s4)).toMatch(
      / 기계 산출: 가중치·믹스 유도 기준선 — 라운딩 재정합 k 1\.000 → 저장 합계 12\.000B = 앵커 \$12\.00B\(0\.001B 격자 기준\)/,
    );
    // 사라진 1차 배율·LLM 제안 합계 — 문자열 어디에도 없다.
    expect(combinedSummary(s4)).not.toContain("1차 배율");
    expect(combinedSummary(s4)).not.toContain("scale");
    expect(combinedSummary(s4)).not.toContain("rawTotal");
    // step 4 호출은 CAGR·오버라이드만 요청한다.
    const step4Prompt = llmStub.prompts.find((p) => p.includes(STEP4_PROMPT_MARK));
    expect(step4Prompt).toBeDefined();
    expect(step4Prompt).not.toContain('\\"baseline\\":');
    expect(step4Prompt).toContain('\\"cagr\\":');
    expect(step4Prompt).toContain('\\"overrides\\":');
  });

  test("정합 6 — 맥락 부재 투명성: allocExcerpts가 비면 step 3 요약에 발췌 없음 문구가 있고, 발췌가 있으면 없다", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    const { aid, industryId } = insertAnalysis("배분 발췌 공백 스텁 산업");
    insertGroundedReference(industryId);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(combinedSummary(payloadOf(aid).stepSummaries.find((s) => s.step === 3))).toContain(
      "권역 배분 근거 발췌 없음 — 맥락 없이 추정됨",
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid: aid2 } = insertAnalysis("배분 발췌 성공 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    expect(combinedSummary(payloadOf(aid2).stepSummaries.find((s) => s.step === 3))).not.toContain(
      "권역 배분 근거 발췌 없음",
    );
  });

  test("정합 7 — 레거시: 가중치와 무관한 기준선의 저장 매트릭스도 가드를 통과하고 보조 함수가 그대로 돈다", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("레거시 매트릭스 대조 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    // 정합 이전 저장 매트릭스의 형태 — 셀은 별도 LLM 제안이라 가중치와 무관하고,
    // 요약에는 어떤 기계 산출 절도 없다.
    const { matrix } = payloadOf(aid);
    const legacyMatrix: SizingMatrix = {
      ...(matrix as SizingMatrix),
      regions: (matrix.regions as Array<Record<string, any>>).map((r) => ({
        code: r.code,
        label: r.label,
        weight: 100,
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "구형 조정 근거",
      })),
      baseline2026: Object.fromEntries(
        REGION_CODES.map((code, i) => [code, { seg_a: 0.1 + i * 0.37, seg_b: 0.9 - i * 0.11 }]),
      ),
    };
    expect(isCompleteSizingMatrix(legacyMatrix)).toBe(true);
    expect(global2026(legacyMatrix).total).toBeGreaterThan(0);
    expect(Object.keys(projection2030(legacyMatrix))).toHaveLength(6);
  });

  // ── 격자 잔여 패스 + 권역별 기계 산출 노트 (교차 도메인 검토 조건 1·2·5) ──
  // 아래 셀 합계 단언은 잔여 패스를 지우면 실패한다 — 스텁 가중치·믹스는 k 한 패스
  // (곱하고 3자리로 접기)만으로는 저장 합계가 앵커와 어긋나도록 고른 것이다.
  // 격자 잔여 패스 스텁 픽스처 — 권역 코드로 가중치·믹스를 조회하므로 두 표는
  // 코드 키 레코드로 선언한다(구체 키 리터럴은 string 인덱싱을 허용하지 않는다).
  type AwkwardFixture = {
    estimate: number;
    weights: Record<string, number>;
    mixes: Record<string, Record<string, number>>;
    kOnlyTotal: number;
    residualUnits: number;
  };
  const AWKWARD_SMALL: AwkwardFixture = {
    estimate: 0.3,
    weights: {
      china: 78.137,
      apac_ex_china: 99.957,
      north_america: 7.481,
      europe: 35.67,
      mea: 12.623,
      latam_row: 41.877,
    },
    mixes: {
      china: { seg_a: 76.8, seg_b: 23.2 },
      apac_ex_china: { seg_a: 88.3, seg_b: 11.7 },
      north_america: { seg_a: 95.4, seg_b: 4.6 },
      europe: { seg_a: 80.8, seg_b: 19.2 },
      mea: { seg_a: 15.6, seg_b: 84.4 },
      latam_row: { seg_a: 68.6, seg_b: 31.4 },
    },
    kOnlyTotal: 0.299, // k 패스만 남긴 합계 — 앵커 0.3에서 1격자 부족(상대 오차 0.33%)
    residualUnits: 1,
  };
  const AWKWARD_LARGE: AwkwardFixture = {
    estimate: 480.37,
    weights: {
      china: 75.539,
      apac_ex_china: 83.786,
      north_america: 42.958,
      europe: 22.836,
      mea: 59.315,
      latam_row: 25.95,
    },
    mixes: {
      china: { seg_a: 49.1, seg_b: 50.9 },
      apac_ex_china: { seg_a: 77.9, seg_b: 22.1 },
      north_america: { seg_a: 21.9, seg_b: 78.1 },
      europe: { seg_a: 34.2, seg_b: 65.8 },
      mea: { seg_a: 83.7, seg_b: 16.3 },
      latam_row: { seg_a: 63.5, seg_b: 36.5 },
    },
    kOnlyTotal: 480.369, // 같은 방향 — 대형 앵커에서도 1격자 부족
    residualUnits: 1,
  };
  const runAwkward = async (
    fixture: typeof AWKWARD_SMALL,
    cagr: Record<string, Record<string, number>> = distinctCagr,
    // design 2026-12-14-region-share-benchmark-prior §7 D15 — 등가중·동일믹스 표는
    // 근거(명명 출처의 genuinely-equal 분해) 없이는 저장되지 않는다. 등가중 표를
    // 고정하는 테스트는 이 옵션으로 **그 근거를 함께** 대 준다: 발췌 1건이 6권역을
    // 16.67%씩 매출 기준으로 공표하고 해석 라벨을 남기며, 앵커와 같은 총액을 준다.
    opts: { equalSplitPrior?: boolean } = {},
  ) => {
    llmStub.json = {
      ...stubCompletion(),
      sources: [
        { label: "스텁 소스", estimate: fixture.estimate, status: "consensus", methodology: "테스트 고정 앵커" },
      ],
      regions: REGION_CODES.map((code) => ({
        code,
        weight: fixture.weights[code],
        mix: fixture.mixes[code],
        adjustment: "스텁 배분",
      })),
      cagr,
    };
    if (opts.equalSplitPrior) {
      setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
      llmStub.extractJson = {
        items: [
          {
            source_label: "균등 분해 공표 협회",
            url: SOURCES[0].url,
            excerpt_index: 0,
            size_b: fixture.estimate,
            year: 2026,
            source_type: "trade_association",
            region_split: Object.fromEntries(REGION_CODES.map((c) => [c, 16.67])),
            region_split_basis: "revenue",
            region_split_map: "Global report: six published regions, evenly split",
          },
        ],
      };
    } else {
      setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    }
    const { aid } = insertAnalysis(`잔여 패스 ${fixture.estimate}B 스텁 산업`);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    return payloadOf(aid);
  };

  test("잔여 패스 — 소형 앵커($0.3B)·어긋난 가중치: 저장 합계가 0.001B 격자 위에서 앵커와 정확히 같다(k 한 패스만으로는 0.299)", async () => {
    const { matrix, stepSummaries } = await runAwkward(AWKWARD_SMALL);
    const total = cellsTotal(matrix.baseline2026);
    expect(Math.round(total * 1000)).toBe(300);
    expect(total).not.toBeCloseTo(AWKWARD_SMALL.kOnlyTotal, 5);
    const s4 = stepSummaries.find((s) => s.step === 4);
    expect(combinedSummary(s4)).toContain(
      " · 라운딩 잔여 1격자(0.001B) 격자 단위 분배(동률 묶음 우선) → 저장 합계 0.300B = 앵커 $0.30B(0.001B 격자 기준)",
    );
    expect(combinedSummary(s4)).not.toContain("≠ 앵커");
    // 셀은 음수가 아니고 전부 격자 위(소수 3자리)다.
    for (const row of Object.values(matrix.baseline2026 as Record<string, Record<string, number>>)) {
      for (const v of Object.values(row)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(Math.round(v * 1000) / 1000).toBe(v);
      }
    }
  });

  test("잔여 패스 — 대형 앵커($480.37B): 저장 합계 = 앵커(k 한 패스만으로는 480.369)", async () => {
    const { matrix, stepSummaries } = await runAwkward(AWKWARD_LARGE);
    const total = cellsTotal(matrix.baseline2026);
    expect(Math.round(total * 1000)).toBe(480370);
    expect(total).not.toBeCloseTo(AWKWARD_LARGE.kOnlyTotal, 4);
    expect(combinedSummary(stepSummaries.find((s) => s.step === 4))).toContain(
      " → 저장 합계 480.370B = 앵커 $480.37B(0.001B 격자 기준)",
    );
  });

  test("reconcileDerivedCells — 순수 헬퍼: 잔여 ±격자 분배·동등 묶음 보존·음수 셀 금지·합 0 스킵·격자 밖 앵커", () => {
    const sum = (cells: Record<string, Record<string, number>>): number =>
      Object.values(cells)
        .flatMap((c) => Object.values(c))
        .reduce((a, b) => a + b, 0);
    // 잔여 +1 — k 패스 뒤 1격자 부족 → 가장 큰 셀 1개에 +0.001.
    const plus: Record<string, Record<string, number>> = { a: { x: 2.0, y: 2.0 }, b: { x: 0.499, y: 0.5 } };
    expect(reconcileDerivedCells(plus, 5.0)).toMatchObject({ residualUnits: 1, exact: true, storedTotal: 5.0 });
    expect(plus).toEqual({ a: { x: 2.0, y: 2.0 }, b: { x: 0.499, y: 0.501 } });
    // 잔여 −1 — k 패스 뒤 1.999 쌍·0.501·0.500 = 4.999. 묶음 크기 ≤ |잔여|인 가장 큰 묶음은
    // 단독 셀 0.501 — 1.999 쌍의 동등은 그대로다.
    const minus: Record<string, Record<string, number>> = { a: { x: 2.0, y: 2.0 }, b: { x: 0.501, y: 0.5 } };
    expect(reconcileDerivedCells(minus, 4.998)).toMatchObject({ residualUnits: 1, exact: true });
    expect(minus).toEqual({ a: { x: 1.999, y: 1.999 }, b: { x: 0.5, y: 0.5 } });
    // 동등 보존 — 잔여 +2는 단독 최대 셀이 1격자씩 두 번 받는다; 0.5 쌍과 0.75 여덟 셀의
    // 동등(퇴화 감지의 판정 기준)은 라운딩 잔여 때문에 깨지지 않는다.
    const tied: Record<string, Record<string, number>> = {
      big: { x: 1.5 },
      pair: { x: 0.5, y: 0.5 },
      octet: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`s${i}`, 0.75])),
    };
    expect(reconcileDerivedCells(tied, 8.502)).toMatchObject({ residualUnits: 2, exact: true, storedTotal: 8.502 });
    expect(tied.big).toEqual({ x: 1.502 });
    expect(tied.pair).toEqual({ x: 0.5, y: 0.5 });
    expect(new Set(Object.values(tied.octet)).size).toBe(1);
    // 피할 수 없는 동등 깨짐 — 잔여(−1)가 최대 묶음 크기(2)보다 작으면 가장 큰 값 묶음의 앞
    // 셀 하나만 움직인다(정수 격자에서 전부 보존 불가 — 옮긴 칸 수가 노트에 밝혀진다).
    const split: Record<string, Record<string, number>> = { a: { x: 2.0, y: 2.0 }, b: { x: 0.5, y: 0.5 } };
    expect(reconcileDerivedCells(split, 4.993)).toMatchObject({ residualUnits: 1, exact: true });
    expect(split).toEqual({ a: { x: 1.998, y: 1.997 }, b: { x: 0.499, y: 0.499 } });
    // 음수 셀 금지 — 빼야 할 때 최소 셀(0.001)은 건드리지 않는다.
    const tiny: Record<string, Record<string, number>> = {
      a: { x: 0.001 },
      b: { x: 1.407 },
      c: { x: 0.833 },
      d: { x: 0.75 },
    };
    const tinyRes = reconcileDerivedCells(tiny, 2.99); // k 패스 뒤 2.991 — 1격자를 빼야 한다
    expect(tinyRes.residualUnits).toBe(1);
    expect(tiny).toEqual({ a: { x: 0.001 }, b: { x: 1.406 }, c: { x: 0.833 }, d: { x: 0.75 } });
    expect(Math.round(sum(tiny) * 1000)).toBe(2990);
    // 합 0(totalNow = 0 스킵) — 두 패스 모두 실행하지 않는다. k = null, 정합 주장 없음.
    const zero: Record<string, Record<string, number>> = { a: { x: 0 }, b: { x: 0 } };
    expect(reconcileDerivedCells(zero, 0.01)).toEqual({
      k: null,
      residualUnits: 0,
      exact: false,
      storedTotal: 0,
      preResidualBaseline: null,
    });
    expect(zero).toEqual({ a: { x: 0 }, b: { x: 0 } });
    // 격자 위에서 표현할 수 없는 앵커(0.001B 미만 자릿수) — 가장 가까운 격자점에 닿아도
    // 정합으로 세지 않는다(honest).
    const off: Record<string, Record<string, number>> = { a: { x: 1.0 }, b: { x: 1.0 } };
    expect(reconcileDerivedCells(off, 2.0004)).toMatchObject({ exact: false, storedTotal: 2 });
    // 판정용 사본 preResidualBaseline — 잔여 패스 앞(k 패스 뒤)의 값. 12셀 전부 같은 값이고
    // 잔여(+1)가 그 묶음(12)보다 작아 앞쪽 1셀만 움직인다: 저장 셀의 동등은 깨지지만
    // 사본은 깨지지 않는다(퇴화 판정 입력).
    const uniform: Record<string, Record<string, number>> = Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [`r${i}`, { x: 44.113 / 12, y: 44.113 / 12 }]),
    );
    const uniformRes = reconcileDerivedCells(uniform, 44.113);
    expect(uniformRes).toMatchObject({ residualUnits: 1, exact: true, storedTotal: 44.113 });
    expect(Object.values(uniform).filter((row) => row.x !== 3.676 || row.y !== 3.676).length).toBeGreaterThan(0);
    for (const row of Object.values(uniformRes.preResidualBaseline ?? {})) expect(row).toEqual({ x: 3.676, y: 3.676 });
  });

  test("퇴화 판정은 잔여 패스 앞 값 기준 — 균등 6권역·어긋난 앵커($44.11B): 6권역 전부 퇴화 플래그 유지 + 저장 합계는 앵커와 격자 위에서 동일", async () => {
    // 파이프라인 앵커는 항상 소수 2자리(r2)다. 셀 = round3(44.11 / 12) = 3.676 → 합 44.112,
    // 잔여 −1. 동률 묶음(12셀)이 잔여보다 커서 앞쪽 1셀만 3.675이 된다 — 저장 셀로
    // 판정하면 그 권역의 마커가 사라진다(수정 전 코드에서 이 테스트는 실패한다).
    const { matrix, stepSummaries } = await runAwkward(
      {
        ...AWKWARD_SMALL,
        estimate: 44.11,
        weights: Object.fromEntries(REGION_CODES.map((c) => [c, 50])) as typeof AWKWARD_SMALL.weights,
        mixes: Object.fromEntries(REGION_CODES.map((c) => [c, { seg_a: 50, seg_b: 50 }])) as typeof AWKWARD_SMALL.mixes,
        kOnlyTotal: 44.112,
      },
      Object.fromEntries(REGION_CODES.map((c) => [c, { seg_a: 0.05, seg_b: 0.05 }])),
      { equalSplitPrior: true },
    ); // CAGR 행도 동일
    expect(Math.round(cellsTotal(matrix.baseline2026) * 1000)).toBe(44110);
    // 등가중이어도 명명 출처의 genuinely-equal 분해(16.67%×6, 매출 기준)가 증거로
    // 저장돼 있으므로 저장이 거부되지 않고(D15), 퇴화 표식도 그대로 붙는다.
    expect(matrix.anchor.regionPrior.state).toBe("selected");
    expect(matrix.anchor.regionPrior.selected.label).toBe("균등 분해 공표 협회");
    for (const r of matrix.regions) {
      expect(r.degenerateWith, r.code).toHaveLength(5);
      expect(r.weightBasis, r.code).toBe("prior");
    }
    const s4 = combinedSummary(stepSummaries.find((s) => s.step === 4));
    expect(s4).toContain("권역 6개 동일 값(퇴화): ");
    expect(s4).toContain(" → 저장 합계 44.110B = 앵커 $44.11B(0.001B 격자 기준)");
  });

  test("입력 방어 — NaN 가중치는 실행을 멈춘다(균등 prior 없음); 원문의 NaN·Infinity 리터럴은 unparseable 실패다(결정 2)", async () => {
    // (a) JSON 경로 — JSON.stringify 가 NaN 을 null 로 실은고, null 은 무효 가중치다.
    // Amendment 2026-12-14 §11 — 그 권역을 균등 17로 채우던 코드는 삭제됐다.
    llmStub.json = stubWith(
      cleanRegions.map((r) => (r.code === "mea" ? { ...r, weight: Number.NaN } : r)),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("NaN 가중치 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    expect(errorOf(aid)).toContain("mea 가중치");
    expect(errorOf(aid)).toContain("1회 재시도한 응답도 같은 이유로");
    expect(versionCountOf(aid)).toBe(0);
    // (b) 원문 리터럴 — JSON.parse 가 거부하면 결정 2(design 2026-12-12-s1-consistency)로
    // 실행이 실패로 끝난다. rawText는 모든 추적 호출에 적용되므로 첫 추적 호출인
    // step 1이 정지점이다(스켈레톤 저장 없음 — 이것이 이 절의 요지).
    llmStub.rawText = `{"regions":[{"code":"china","weight":NaN,"mix":{"seg_a":50,"seg_b":50}},{"code":"mea","weight":Infinity}]}`;
    const { aid: aid2 } = insertAnalysis("Infinity 리터럴 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).rejects.toThrow("1단계");
    expect(statusOf(aid2)).toBe("failed");
    expect(errorOf(aid2)).toContain("응답을 JSON으로 해석하지 못했습니다");
    expect(versionCountOf(aid2)).toBe(0);
  });

  test("입력 방어 — 부분 무효 믹스도 실행을 멈춘다; 빈 regions 배열도 균등 prior로 채우지 않는다", async () => {
    // (a) partly invalid mix — north_america seg_b 만 무효. 그 키만 균등 믹스로
    // 대체하던 경로는 삭제됐다(한 필드가 그 행의 모든 셀을 움직인다).
    llmStub.json = stubWith(
      cleanRegions.map((r) => (r.code === "north_america" ? { ...r, mix: { seg_a: 37.5, seg_b: "bad" } } : r)),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("부분 무효 믹스 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    expect(errorOf(aid)).toContain("north_america 믹스의 seg_b");
    expect(versionCountOf(aid)).toBe(0);
    // (b) parsed step 3 with regions: [] — 응답은 파싱됐지만 권역이 하나도 없다.
    llmStub.json = { ...stubCompletion(), regions: [] };
    const { aid: aid2 } = insertAnalysis("빈 regions 스텁 산업");
    await expect(runSizingPipeline(db, aid2)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    expect(errorOf(aid2)).toContain("권역 배열이 없거나 비어 있음");
    expect(versionCountOf(aid2)).toBe(0);
    // 두 경우 모두 step 3 호출은 재시도 포함 2회다.
    expect(llmStub.prompts.filter((p) => p.includes(STEP3_PROMPT_MARK))).toHaveLength(4);
  });

  // ── design 2026-12-13-forward-demand-growth-weighted-mean — 셀 규모 가중 평균 ──
  // 전방 산업 payload를 직접 심고(파이프라인 경유 없음) 프롬프트 캡처로만 검증한다.
  // 값 자체의 산술은 demand-growth-weighted-mean.test.ts가 순수 함수로 고정한다.
  const insertDemandRef = (nameKo: string, payload: Record<string, unknown>, analysisName: string): { aid: string } => {
    const { aid, industryId } = insertAnalysis(analysisName);
    const demandInd = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      demandInd,
      nameKo,
      nameKo,
      NOW,
    ]);
    const demandAid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      demandAid,
      demandInd,
      "completed",
      "test",
      NOW,
    ]);
    const matrix = (payload as { matrix?: Record<string, unknown> }).matrix;
    if (matrix && !("primarySource" in matrix)) {
      const anchor = (matrix.anchor as { total?: number } | undefined) ?? {};
      const size = typeof anchor.total === "number" ? anchor.total : 1;
      matrix.primarySource = {
        label: "Verified demand source",
        url: "https://example.com/demand-verified",
        origin: "pool",
        raw: { sizeB: size, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: size, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
      };
    }
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [ulid(), demandAid, 1, JSON.stringify(payload), "test", NOW],
    );
    db.run(
      "INSERT INTO proxy_link (id, from_industry_id, to_industry_id, hop_type, coefficient, evidence_ref, relation, hop_distance, status) VALUES (?,?,?,?,?,?,?,?,?)",
      [ulid(), industryId, demandInd, "engineering", 1.0, "test", "전방", 1, "active"],
    );
    return { aid };
  };
  const promptOf = (prompts: string[], mark: string): string => {
    const hits = prompts.filter((p) => p.includes(mark));
    expect(hits).toHaveLength(1);
    return hits[0];
  };

  test("전방 수요 성장률 — 2026 셀 규모 가중 평균이 세 소비처 프롬프트에 실리고, 축소 세그먼트 문장이 붙는다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // 설계 §3.4 예시 1 — china×construction 9.0B@4%, china×mining 0.5B@20%,
    // europe×other 0.5B@2%, europe×mining 1.0B@−4%(축소).
    // 가중 = 0.43/11.0 = 3.909…% / 전셀 단순 평균 = 5.5% / 양수만 단순 평균 = 8.7%.
    const { aid } = insertDemandRef(
      "가중 평균 수요처 산업",
      {
        matrix: {
          anchor: { total: 11.0 },
          baseline2026: {
            china: { construction: 9.0, mining: 0.5 },
            europe: { other: 0.5, mining: 1.0 },
          },
          cagrBase: {
            china: { construction: 0.04, mining: 0.2 },
            europe: { other: 0.02, mining: -0.04 },
          },
        },
      },
      "가중 평균 소비처 스텁 산업",
    );
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const prompts = llmStub.prompts;
    for (const mark of [STEP3_PROMPT_MARK, STEP4_PROMPT_MARK, "Provide estimates from 3 source perspectives"]) {
      const prompt = promptOf(prompts, mark);
      expect(prompt).toContain("[Demand-side evidence");
      expect(prompt).toContain("가중 평균 수요처 산업");
      expect(prompt).toContain("market size $11.00B");
      expect(prompt).toContain("growth rate 3.91%");
      // 방법 표기 — 무엇으로 가중했고 부호 필터가 없다는 사실을 블록 머리가 밝힌다.
      expect(prompt).toContain("weighted by each industry's 2026 region x segment cell size");
      expect(prompt).toContain("baseline2026");
      expect(prompt).toContain("every weighted CAGR cell is counted regardless of sign");
      // 축소 세그먼트를 포함한 사실 — 혼합 부호 평균을 성장률로 오독하지 않게 한다.
      expect(prompt).toContain("Included CAGR cells contain at least one segment at or below 0% (shrinking)");
      // 무가중 평균(양수만 8.7% / 전셀 5.5%)이 남은 경로가 없다.
      expect(prompt).not.toContain("growth rate 8.70%");
      expect(prompt).not.toContain("growth rate 5.50%");
    }
  });

  test("전방 수요 성장률 열화 — baseline2026이 없는 레거시 payload는 미측정 사유를 인쇄하고 실행은 계속된다", async () => {
    llmStub.json = stubCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertDemandRef(
      "레거시 수요처 산업",
      { matrix: { anchor: { total: 5.5 }, cagrBase: { china: { seg_a: 0.08, seg_b: 0.06 } } } },
      "레거시 소비처 스텁 산업",
    );
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const prompt = promptOf(llmStub.prompts, STEP4_PROMPT_MARK);
    expect(prompt).toContain("[Demand-side evidence");
    expect(prompt).toContain("market size $5.50B");
    expect(prompt).toContain("growth rate not measured (no 2026 cells to weight)");
    // 가중치가 없으므로 단순 평균으로 되돌아가지도, 축소 문장을 붙이지도 않는다.
    expect(prompt).not.toContain("growth rate 7.00%");
    expect(prompt).not.toContain("at or below 0% (shrinking)");
  });

  test("권역별 기계 산출 노트 — 정규화 가중치·가중치 획득 경로(발췌 있음/없음/폴백)·셀 구성 사실, 뒤에 검증 전 접미", async () => {
    // 발췌 있음 — 가중치 획득 경로는 "웹 발췌 맥락 기반 LLM 추정".
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("기계 산출 노트 발췌 있음 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const withExcerpts = payloadOf(aid).matrix.regions as StoredRegion[];
    const china = proseKo(withExcerpts.find((r) => r.code === "china")?.adjustment);
    expect(china).toMatch(
      /^기계 산출: 가중치 30.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 \$[\d.]+B × 가중치×믹스로 기준선 셀 구성\(소수 3자리 반올림\) — 스텁 배분 — 검증 전$/,
    );
    expect(proseKo(withExcerpts.find((r) => r.code === "latam_row")?.adjustment)).toContain(
      "외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반",
    );
    // 어긋난 계약(Σ = 102)에서 노트의 가중치는 정규화 뒤 값이다(원문 29 가 아니라 28.431).
    llmStub.json = stubWith(
      REGION_CODES.map((code) => ({
        code,
        weight: { china: 29, apac_ex_china: 19, north_america: 15, europe: 12, mea: 10, latam_row: 17 }[code],
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "스텁 배분",
      })),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: [] });
    const { aid: aid2, industryId: industryId2 } = insertAnalysis("기계 산출 노트 정규화 스텁 산업");
    insertGroundedReference(industryId2);
    await expect(runSizingPipeline(db, aid2)).resolves.toBeUndefined();
    const noExcerpts = payloadOf(aid2).matrix.regions as StoredRegion[];
    expect(proseKo(noExcerpts.find((r) => r.code === "china")?.adjustment)).toContain(
      "기계 산출: 가중치 28.43% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 발췌 없음 — 맥락 없이 LLM 추정",
    );
    // 모든 노트는 기계 산출문으로 시작하고 검증 전 접미로 끝난다 — 셀 점유율과의 정합은
    // 주장하지 않는다("반올림"까지만).
    for (const r of [...withExcerpts, ...noExcerpts]) {
      expect(proseKo(r.adjustment).startsWith("기계 산출: ")).toBe(true);
      expect(proseKo(r.adjustment).endsWith(" — 검증 전")).toBe(true);
      expect(proseKo(r.adjustment)).not.toContain("정합");
      expect(proseKo(r.adjustment)).not.toContain("정확히");
    }
  });

  // ── 권역 prior (design 2026-12-14-region-share-benchmark-prior) ──────────────
  // 앵커 추출 호출 1회가 지리 필드를 함께 읽고(D2), 하강이 한 출처를 고르면 step 3
  // 프롬프트에 제약으로 실리며(§5.1), 자격 통과 출처가 없으면 state:"none" +
  // ungrounded 라벨로 저장된다(§3.7). 평균 없음(D7).
  const PRIOR_EXCERPT_ITEM = (estimate: number, split: Record<string, number>) => ({
    source_label: "권역 분해 공표 협회",
    url: SOURCES[0].url,
    excerpt_index: 0,
    size_b: estimate,
    year: 2026,
    source_type: "trade_association",
    region_split: split,
    region_split_basis: "revenue",
    region_split_map: "NA=북미, Greater China=중국, EMEA=중동·아프리카",
  });

  test("앵커 추출은 region_split·basis·map·source_type을 보존하고, 없으면 필드 자체를 만들지 않는다 (D2/§4.1)", () => {
    const split = { china: 30, apac_ex_china: 20, north_america: 18, europe: 14, mea: 10, latam_row: 8 };
    const [withSplit] = validateExcerptItems(
      [{ ...PRIOR_EXCERPT_ITEM(12, split) }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      { regionSplit: true },
    );
    expect(withSplit.regionSplit).toEqual(split);
    expect(withSplit.regionSplitBasis).toBe("revenue");
    expect(withSplit.regionSplitMap).toContain("NA=북미");
    expect(withSplit.sourceType).toBe("trade_association");
    // 값이 없으면 필드가 없다 — "그 출처가 분해를 주지 않았다"는 사실 그대로다.
    const [withoutSplit] = validateExcerptItems(
      [{ source_label: "x", url: SOURCES[0].url, excerpt_index: 0, size_b: 12, year: 2026 }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      { regionSplit: true },
    );
    expect(withoutSplit.regionSplit).toBeUndefined();
    expect(withoutSplit.regionSplitBasis).toBeUndefined();
    // 옵션을 켜지 않은 호출(다른 정량 단계)은 구조화 필드를 읽지 않는다.
    const [plain] = validateExcerptItems(
      [{ ...PRIOR_EXCERPT_ITEM(12, split) }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
    );
    expect(plain.regionSplit).toBeUndefined();
    // 형태가 깨진 분해는 "분해 없음"으로 귀결한다(0으로 접지 않는다).
    const [broken] = validateExcerptItems(
      [{ ...PRIOR_EXCERPT_ITEM(12, split), region_split: { china: 30, north_america: "n/a" } }],
      SOURCES,
      ["size_b", "year"],
      EXCERPT_VALUE_BOUNDS,
      { regionSplit: true },
    );
    expect(broken.regionSplit).toEqual({ china: 30 });
  });

  test("자격 통과 출처가 있으면 step 3 프롬프트가 그 한 출처를 제약으로 싣고, 저장 페이로드가 prior를 복원한다 (§5.1/D13/T14/T16)", async () => {
    const split = { ...cleanWeights }; // 모델 가중치와 일치 — 이탈 0
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    llmStub.extractJson = { items: [PRIOR_EXCERPT_ITEM(12, split)] };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("권역 prior 선택 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    // 1. 프롬프트 — 출처명·연도·분해·금지 문장이 실린다.
    const step3Prompts = llmStub.prompts.filter((p) => p.includes(STEP3_PROMPT_MARK));
    expect(step3Prompts).toHaveLength(1); // 이탈이 없으므로 재질의 없음
    expect(step3Prompts[0]).toContain("[External region-share prior");
    expect(step3Prompts[0]).toContain("권역 분해 공표 협회 (2026)");
    expect(step3Prompts[0]).toContain("China 30.00%");
    expect(step3Prompts[0]).toContain("Do not average it with other sources");
    // 2. 저장 — 하강 기록 + 출처 단위 증거가 버전 스냅샷과 함께 간다.
    const prior = matrix.anchor.regionPrior;
    expect(prior.state).toBe("selected");
    expect(prior.selected.label).toBe("권역 분해 공표 협회");
    expect(prior.selected.share).toEqual(split);
    expect(prior.pool).toMatchObject({ evidenceSources: 2, withSplit: 1, admissible: 1 });
    expect(prior.selected.rankKeys.consensusTier).toBe(0);
    const anchorSource = (matrix.anchor.sources as Array<Record<string, unknown>>).find(
      (s) => s.label === "권역 분해 공표 협회",
    );
    expect(anchorSource?.regionSplit).toEqual(split);
    // 3. 권역별 편차는 기계 산출이고 전부 인용(prior)이다.
    for (const r of matrix.regions as StoredRegion[]) {
      expect(r.priorWeight).toBe(split[r.code as keyof typeof split]);
      expect(r.weightDeviationPp).toBe(0);
      expect(r.weightBasis).toBe("prior");
    }
    expect(prior.deviation.totalVariationPp).toBe(0);
    // 4. 요약·등급 — 근거가 붙은 층만 한 계단 오른다(§6.4/D16).
    const s3 = combinedSummary(stepSummaries.find((s) => s.step === 3));
    expect(s3).toContain("권역 prior: 권역 분해 공표 협회 (2026) 1건");
    const grade = (matrix.sectionConfidence ?? []).find(
      (s: { section: any }) => proseKo(s.section) === "권역·세그먼트 배분",
    );
    expect(grade.grade).toBe("B-");
    expect(proseKo(grade.note)).toContain("권역 분해 공표 협회");
  });

  test("prior가 없으면 state:\"none\" + ungrounded 라벨 + 'prior 없음' 문장이 저장된다 (§3.7/§5.2/T15)", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    // 발췌는 있으나 분해가 없는 추출(빈 items) — 대부분 산업의 정상 상태다.
    llmStub.extractJson = { items: [] };
    const { aid } = insertAnalysis("권역 prior 없음 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    const step3Prompt = llmStub.prompts.filter((p) => p.includes(STEP3_PROMPT_MARK))[0];
    expect(step3Prompt).toContain("[No region prior]");
    expect(step3Prompt).toContain("Do not invent a prior");
    const prior = matrix.anchor.regionPrior;
    expect(prior.state).toBe("none");
    expect(prior.reason).toBe("no_qualifying_source");
    expect(prior.pool).toEqual({ evidenceSources: 2, withSplit: 0, admissible: 0 });
    expect(prior.searchedKeys).toEqual(["region_split", "year", "source_type"]);
    expect(prior.skipped.map((s: { reason: string }) => s.reason)).toEqual(["no_split"]);
    // 균등 폴백이 아니다 — 배분은 모델의 값 그대로이고 라벨만 붙는다.
    for (const r of matrix.regions as StoredRegion[]) {
      expect(r.weightBasis).toBe("ungrounded");
      expect(r.priorWeight).toBeUndefined();
    }
    expect(combinedSummary(stepSummaries.find((s) => s.step === 3))).toContain("권역 prior 없음 — 자격 통과 출처 0건");
    expect(matrix.limitations.some((l: any) => proseKo(l).includes("외부 벤치마크와 대조되지 않았다"))).toBe(true);
    const grade = (matrix.sectionConfidence ?? []).find(
      (s: { section: any }) => proseKo(s.section) === "권역·세그먼트 배분",
    );
    expect(grade.grade).toBe("C-");
  });

  // ── 세그먼트 축의 출처 (design 2026-12-14-segment-axis-source-first) ──────────
  // 같은 앵커 추출 호출이 발췌의 `segment_taxonomy`를 읽어 왔으면 그 축이 이
  // 버전의 축이다(이름·순서 보존, 코드만 정규화). 읽지 못했으면 1단계 도출이
  // 남되 `research`로 라벨되고 근거 출처가 함께 저장된다. 규칙 이전 버전은 필드
  // 자체가 없다(화면이 `근거 미기록`으로 읽는다).
  test("출처가 세그먼트 구분을 말하면 그 축을 채택한다 — 이름·순서 그대로, basis:source (§3.1)", async () => {
    // 축이 출처에서 오므로 step 3 스텁도 그 코드로 답한다(축이 셀 키의 SSOT).
    const axisRegions = REGION_CODES.map((code, i) => ({
      code,
      weight: cleanWeights[code],
      mix: { hyperscale_construction: 60 - i * 4, colocation_operations: 40 + i * 4 },
      adjustment: "스텁 배분",
    }));
    const axisCagr = Object.fromEntries(
      REGION_CODES.map((r, i) => [
        r,
        { hyperscale_construction: 0.03 + i * 0.012, colocation_operations: 0.06 + i * 0.008 },
      ]),
    );
    llmStub.json = { ...stubCompletion(), regions: axisRegions, cagr: axisCagr };
    llmStub.extractJson = {
      items: [
        {
          source_label: "세그먼트 구분 공표 협회",
          url: SOURCES[0].url,
          excerpt_index: 0,
          size_b: 12,
          year: 2026,
          segment_taxonomy: [
            { name: "Hyperscale construction", share: 42 },
            { name: "Colocation operations", share: 33 },
          ],
          segment_taxonomy_basis: "revenue",
        },
      ],
    };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("세그먼트 축 출처 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    // 1. 축은 1단계 도출(seg_a/seg_b)이 아니라 **출처의 구분**이다. 이름과 순서가
    //    발췌 그대로이고, 코드만 short_english_snake로 정규화된다.
    expect((matrix.segments as Array<{ code: string; label: string }>).map((s) => s.label)).toEqual([
      "Hyperscale construction",
      "Colocation operations",
    ]);
    expect((matrix.segments as Array<{ code: string }>).map((s) => s.code)).toEqual([
      "hyperscale_construction",
      "colocation_operations",
    ]);
    // 2. 근거가 버전에 남는다 — 출처·링크·연도·발췌 인덱스·원문 이름.
    expect(matrix.segmentAxis.basis).toBe("source");
    expect(matrix.segmentAxis.source).toMatchObject({
      label: "세그먼트 구분 공표 협회",
      url: SOURCES[0].url,
      year: 2026,
      excerptIndex: 0,
      quotedNames: ["Hyperscale construction", "Colocation operations"],
      shares: { hyperscale_construction: 42, colocation_operations: 33 },
      shareBasis: "revenue",
    });
    // 3. 1단계 기록이 무엇을 근거로 삼았는지 말한다(조용한 대체 없음).
    const s1 = combinedSummary(stepSummaries.find((s) => s.step === 1));
    expect(s1).toContain("세그먼트 축: 출처 준용 — 세그먼트 구분 공표 협회 (2026) 발췌 0");
  });

  test("출처가 축을 말하지 않으면 1단계 도출을 리서치 기반으로 라벨하고 근거 출처를 남긴다 (§3.2)", async () => {
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    llmStub.extractJson = {
      items: [{ source_label: "규모만 말한 협회", url: SOURCES[0].url, excerpt_index: 0, size_b: 12, year: 2026 }],
    };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("세그먼트 축 리서치 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    // 축은 1단계 모델 도출 그대로다 — 출처가 말한 구분인 척하지 않는다.
    expect((matrix.segments as Array<{ code: string }>).map((s) => s.code)).toEqual(["seg_a", "seg_b"]);
    expect(matrix.segmentAxis.basis).toBe("research");
    expect(matrix.segmentAxis.source).toBeUndefined();
    expect(matrix.segmentAxis.derivation).toBe("model");
    // 근거 출처는 1단계 프롬프트에 실제로 주입된 외부 리서치 발췌다(URL 포함).
    expect(matrix.segmentAxis.researchSources).toEqual(
      SOURCES.slice(0, 6).map((s: { title: string; url: string }) => ({
        label: s.title,
        url: s.url,
        kind: "web_research",
      })),
    );
    expect(combinedSummary(stepSummaries.find((s) => s.step === 1))).toContain("세그먼트 축: 리서치 기반 — 출처 2건");
  });

  test("1단계 도출도 2개 미만이면 범용 기본값 — basis:generic, 근거 없음을 그대로 기록한다 (§3.3)", async () => {
    const genericRegions = REGION_CODES.map((code, i) => ({
      code,
      weight: cleanWeights[code],
      mix: { primary_demand: 70 - i * 4, secondary_demand: 20 + i * 2, other_demand: 10 + i * 2 },
      adjustment: "스텁 배분",
    }));
    const genericCagr = Object.fromEntries(
      REGION_CODES.map((r, i) => [
        r,
        { primary_demand: 0.03 + i * 0.012, secondary_demand: 0.05 + i * 0.006, other_demand: 0.04 + i * 0.005 },
      ]),
    );
    llmStub.json = { ...stubCompletion(), segments: [], ...{ regions: genericRegions }, cagr: genericCagr };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("세그먼트 축 범용 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix } = payloadOf(aid);
    expect((matrix.segments as Array<{ code: string }>).map((s) => s.code)).toEqual([
      "primary_demand",
      "secondary_demand",
      "other_demand",
    ]);
    expect(matrix.segmentAxis).toEqual({ basis: "generic" });
  });

  test("권역 가중치 계약(R-6) — 채택 출처 분배값을 직접 w_r로 쓰고 LLM 가중치 제안은 숫자가 아니다", async () => {
    // prior의 북미 31% — 채택 출처 분해이므로 LLM 이탈·재질의 없이 그대로 w_r가 된다.
    const split = { china: 24, apac_ex_china: 18, north_america: 31, europe: 17, mea: 6, latam_row: 4 };
    llmStub.json = stubWith(cleanRegions, distinctCagr);
    llmStub.extractJson = { items: [PRIOR_EXCERPT_ITEM(12, split)] };
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("권역 가중치 계약 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const { matrix, stepSummaries } = payloadOf(aid);
    const step3Prompts = llmStub.prompts.filter((p) => p.includes(STEP3_PROMPT_MARK));
    // R-6: one prompt carries the adopted split as narrative/constraint; the LLM
    // numeric weights are ignored and there is no divergence re-ask.
    expect(step3Prompts).toHaveLength(1);
    expect(step3Prompts[0]).toContain("[External region-share prior");
    for (const r of matrix.regions as StoredRegion[]) {
      expect(r.weight).toBe(split[r.code as keyof typeof split]);
      expect(r.weightBasis).toBe("prior");
      expect(r.weightDeviationPp).toBe(0);
      expect(r.priorWeight).toBe(split[r.code as keyof typeof split]);
    }
    expect(matrix.anchor.regionPrior.deviation.totalVariationPp).toBe(0);
    const s3 = stepSummaries.find((s) => s.step === 3);
    expect(combinedSummary(s3)).toContain("권역 prior: 권역 분해 공표 협회 (2026) 1건");
    expect(pendingKo(s3)).not.toContain("권역 prior 이탈 근거 보완");
  });

  test("근거 없는 균등 표(전 권역 동일 가중치·동일 믹스)는 저장을 거부한다 (§7 D15/V6)", async () => {
    llmStub.json = stubWith(
      REGION_CODES.map((code) => ({
        code,
        weight: 100 / 6,
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "스텁 배분",
      })),
      distinctCagr,
    );
    setWebResearchOverrideForTests({ configured: true, sources: SOURCES });
    const { aid } = insertAnalysis("근거 없는 균등 표 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분 저장 거부");
    expect(versionCountOf(aid)).toBe(0);
    expect(errorOf(aid)).toContain("명명 출처가 없다");
  });
});

describe("markDegenerateRegions — 정확 동등 그룹핑과 하위 호환", () => {
  const SEGS = ["seg_a", "seg_b"];
  const region = (code: string): MatrixRegion => ({ code, label: code, weight: 0, mix: {}, adjustment: "" });

  test("정확히 동일한 baseline+CAGR 시그니처 권역끼리 묶고 서로의 코드를 기록한다", () => {
    const regions = [region("a"), region("b"), region("c")];
    const baseline = { a: { seg_a: 1.5, seg_b: 1.2 }, b: { seg_a: 1.5, seg_b: 1.2 }, c: { seg_a: 2.0, seg_b: 1.0 } };
    const cagr = { a: { seg_a: 0.05, seg_b: 0.05 }, b: { seg_a: 0.05, seg_b: 0.05 }, c: { seg_a: 0.07, seg_b: 0.03 } };
    markDegenerateRegions(regions, baseline, cagr, SEGS);
    expect(regions[0].degenerateWith).toEqual(["b"]);
    expect(regions[1].degenerateWith).toEqual(["a"]);
    expect(regions[2].degenerateWith).toBeUndefined(); // 음성 대조 — 상이 권역 무영향
  });

  test("근접값(라운딩 지터)은 묶지 않는다 — 정확 동등만 플래그(설계 §Risks)", () => {
    const regions = [region("a"), region("b")];
    const baseline = { a: { seg_a: 1.001, seg_b: 1.0 }, b: { seg_a: 1.002, seg_b: 1.0 } };
    const cagr = { a: { seg_a: 0.05, seg_b: 0.05 }, b: { seg_a: 0.05, seg_b: 0.05 } };
    markDegenerateRegions(regions, baseline, cagr, SEGS);
    expect(regions[0].degenerateWith).toBeUndefined();
    expect(regions[1].degenerateWith).toBeUndefined();
  });

  test("단일 권역·전원 상이 — 마커 없이 no-op이고 재호출에 멱등이다", () => {
    const single = [region("a")];
    markDegenerateRegions(single, { a: { seg_a: 1, seg_b: 1 } }, { a: { seg_a: 0.05, seg_b: 0.05 } }, SEGS);
    expect(single[0].degenerateWith).toBeUndefined();
    const trio = [region("a"), region("b"), region("c")];
    const row = { seg_a: 1, seg_b: 1 };
    const cagrRow = { seg_a: 0.05, seg_b: 0.05 };
    const baseline = { a: row, b: row, c: row };
    const cagr = { a: cagrRow, b: cagrRow, c: cagrRow };
    markDegenerateRegions(trio, baseline, cagr, SEGS);
    expect(trio.map((r) => r.degenerateWith)).toEqual([
      ["b", "c"],
      ["a", "c"],
      ["a", "b"],
    ]);
    markDegenerateRegions(trio, baseline, cagr, SEGS); // 멱등 — 기존 마커를 지우고 재설정
    expect(trio.map((r) => r.degenerateWith)).toEqual([
      ["b", "c"],
      ["a", "c"],
      ["a", "b"],
    ]);
  });

  test("하위 호환 — 새 필드 없는 저장 매트릭스도 가드를 통과하고 헬퍼가 안전하게 no-op다", () => {
    // regions를 MatrixRegion[]로 명시 타이핑한다 — 리터럴 추론형에는 새 선택 필드가
    // 없어 아래 valueOrigin·degenerateWith 접근이 TS2339로 뜬다(기각 래칫 회귀).
    const legacyRegions: MatrixRegion[] = [
      { code: "china", label: "중국", weight: 100, mix: { seg_a: 100 }, adjustment: "—" },
    ];
    const legacyMatrix = {
      industryLabel: "레거시",
      provenance: "llm-estimate" as const,
      anchor: { sources: [], total: 1 },
      regions: legacyRegions,
      baseline2026: { china: { seg_a: 1 } },
      cagrBase: { china: { seg_a: 0.05 } },
      chainGrade: { grade: "C", statisticalHops: 0, note: "" },
      chainDirection: { position: "downstream" as const, note: "", relatedIndustries: [] },
      qualitative: { opportunityFactors: [], riskFactors: [] },
      consistency: { bottomUpCagr: 5, topDownCagr: 5, tolerance: "t" },
      crossValidation: [],
      limitations: [],
    };
    // 새 필드가 없어도(선택 필드) 가드는 그대로 통과 — 구버전 매트릭스 렌더링 불변.
    expect(isCompleteSizingMatrix(legacyMatrix)).toBe(true);
    expect(() =>
      markDegenerateRegions(legacyMatrix.regions, legacyMatrix.baseline2026, legacyMatrix.cagrBase, ["seg_a"]),
    ).not.toThrow();
    expect(legacyMatrix.regions[0].valueOrigin).toBeUndefined();
    expect(legacyMatrix.regions[0].degenerateWith).toBeUndefined();
    // 새 필드를 실은 매트릭스도 같은 가드를 통과한다(선택 필드 추가는 계약 확장).
    const withFields = {
      ...legacyMatrix,
      regions: [{ ...legacyMatrix.regions[0], valueOrigin: "fallback" as const, degenerateWith: ["mea"] }],
    };
    expect(isCompleteSizingMatrix(withFields)).toBe(true);
  });
});
