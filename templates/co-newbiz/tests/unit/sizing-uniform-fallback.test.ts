/**
 * 균등 prior 제조 금지 (design 2026-12-12-s1-consistency Amendment 2026-12-14 §11,
 * DEC-20261214-04). 세 가지를 한 파일에서 고정한다:
 *
 *  1. `readRegionAllocation` 계약 — 응답의 빈칸은 균등값이 아니라 사실("모델이 그
 *     권역을 다루지 않았다")이고, 명시적 0은 유효한 값이다.
 *  2. 파이프라인 — 사용 불가한 배분은 유계 재시도 1회 뒤 실행을 멈추고 버전을
 *     저장하지 않는다. 첫 응답이 쓸 만하면 재시도하지 않는다. 파싱 실패는 재시도
 *     대상이 아니다(결정 2의 별개 사건).
 *  3. 읽기 시점 감지 — 이 수정 이전에 저장된 실제 프로덕션 형태(6권역 16.67/16.66,
 *     전 권역 동일 믹스 21/13/42/24)에서 발화하고, 정상 비대칭·근접 동률에서는
 *     발화하지 않는다. GET 라우트가 버전마다 그 서명을 싣는다.
 *
 * 실제 페이로드: market_sizing_analysis `01M9A0YCYACW14794BPY9VCJTG` v11(프로덕션
 * SQLite에서 읽어 확인). 테스트는 DB에 의존하지 않도록 그 모양을 픽스처로 복사한다.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, describe, afterAll, beforeAll, beforeEach, mock } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { proseKo, proseListKo, summaryKo, pendingKo } from "./helpers/prose-render.ts";

const TEST_DB_PATH = testDataPath("test-sizing-uniform-fallback.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
const STEP3_MARK = "Estimate the weight of each region and the segment mix";
// Mutable stub — `step3Queue` answers successive step-3 calls in order (the retry
// path needs a second reply), everything else reads `json`.
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const WEB_EXCERPT_SOURCE = {
  title: "검증 웹 출처",
  url: "https://example.com/verified-src",
  snippet: "시장 규모 및 구성 검증 발췌 — 2026년 12B",
};
const llmStub: {
  armed: boolean;
  json: Record<string, unknown>;
  step3Queue: Array<Record<string, unknown>>;
  prompts: string[];
  notJsonMarkers?: string[];
} = { armed: false, json: {}, step3Queue: [], prompts: [] };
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
    if (llmStub.notJsonMarkers?.some((m) => text.includes(m))) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 원문 — JSON 아님" });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      const sources = Array.isArray(llmStub.json.sources)
        ? (llmStub.json.sources as Array<Record<string, unknown>>)
        : [];
      if (sources.length === 0) {
        return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items: [] }) });
      }
      const s = sources[0] ?? {};
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          items: [
            {
              excerpt_index: 0,
              url: WEB_EXCERPT_SOURCE.url,
              source_label: typeof s.label === "string" ? s.label : "검증 웹 출처",
              size_b: typeof s.estimate === "number" ? s.estimate : 12,
              year: typeof s.year === "number" ? s.year : 2026,
              ...(typeof s.cagr === "number" ? { cagr: s.cagr } : {}),
              source_type: typeof s.source_type === "string" ? s.source_type : "trade_association",
              market_geography: "global",
              market_geography_evidence: "global market size",
            },
          ],
        }),
      });
    }
    if (text.includes(STEP3_MARK) && llmStub.step3Queue.length) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify(llmStub.step3Queue.shift()) });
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
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { runSizingPipeline } = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { readRegionAllocation } = await import("../../app/web-next/lib/sizing-allocation.ts");
const { detectUniformFallback, UNIFORM_FALLBACK_WEIGHT_TOLERANCE_PCT } = await import(
  "../../app/web-next/lib/market-sizing.ts"
);
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");

const NOW = "2026-12-14T00:00:00Z";
const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
const SEGMENT_CODES = ["seg_a", "seg_b"];

// ── 1. 회신 읽기 계약 ──────────────────────────────────────────────────────────
describe("readRegionAllocation — 빈칸은 값이 아니다, 명시적 0은 값이다", () => {
  const table = (overrides: Record<string, Record<string, unknown>> = {}) => ({
    regions: REGION_CODES.map((code) => ({
      code,
      weight: 100 / 6,
      mix: { seg_a: 60, seg_b: 40 },
      adjustment: "근거 문장",
      ...(overrides[code] ?? {}),
    })),
  });
  const read = (raw: Record<string, unknown> | null) =>
    readRegionAllocation(raw, REGION_CODES, SEGMENT_CODES, "근거 미제공");

  test("정상 응답 — 원문 가중치·믹스를 그대로 돌려주고 아무것도 만들지 않는다", () => {
    const out = read(table());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.regions.map((r) => r.code)).toEqual(REGION_CODES);
    expect(out.regions[0].weight).toBeCloseTo(100 / 6, 9);
    expect(out.regions[0].mix).toEqual({ seg_a: 60, seg_b: 40 });
    expect(out.zeroWeightRegions).toEqual([]);
  });

  test("명시적 0 가중치·0 믹스 값은 유효하다 — '이 권역은 다루지 않는다'는 응답을 보존한다", () => {
    // 0 가중치만으로는 정지 사유가 아니다(아래 zeroWeightOnly).
    const zeroWeightOnly = read(table({ china: { weight: 0 } }));
    expect(zeroWeightOnly.ok).toBe(true);
    if (!zeroWeightOnly.ok) return;
    expect(zeroWeightOnly.regions.find((r) => r.code === "china")?.weight).toBe(0);
    expect(zeroWeightOnly.zeroWeightRegions).toEqual(["china"]);
    // 0 가중치 + 전 키 0 믹스(합 0)는 분포가 아니다 — 그건 사용 불가다.
    const out = read(table({ china: { weight: 0, mix: { seg_a: 0, seg_b: 0 } } }));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out).toMatchObject({ code: "mix_zero_sum", region: "china" });
  });

  test("명시적 0 믹스 엔트리는 그대로 0 — 행 합이 0보다 크면 유효하다", () => {
    const out = read(table({ europe: { mix: { seg_a: 100, seg_b: 0 } } }));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.regions.find((r) => r.code === "europe")?.mix).toEqual({ seg_a: 100, seg_b: 0 });
  });

  test("사용 불가 사유 — 누락·음수·비유한·분포 붕괴는 코드로 보고된다", () => {
    expect(read(null)).toEqual({ ok: false, code: "no_regions" });
    expect(read({ regions: [] })).toEqual({ ok: false, code: "no_regions" });
    expect(read({ regions: "nope" })).toEqual({ ok: false, code: "no_regions" });
    expect(read(table({ mea: { weight: undefined } }))).toMatchObject({ code: "weight_invalid", region: "mea" });
    expect(read(table({ mea: { weight: -1 } }))).toMatchObject({ code: "weight_invalid", region: "mea" });
    expect(read(table({ mea: { weight: null } }))).toMatchObject({ code: "weight_invalid", region: "mea" });
    // 권역 누락 — 균등 가중치를 만들지 않는다.
    expect(read({ regions: table().regions.filter((r) => r.code !== "latam_row") })).toMatchObject({
      code: "region_absent",
      region: "latam_row",
    });
    expect(read(table({ europe: { mix: { seg_a: 60 } } }))).toMatchObject({
      code: "mix_invalid",
      region: "europe",
      segment: "seg_b",
    });
    expect(read(table({ europe: { mix: null } }))).toMatchObject({ code: "mix_invalid", region: "europe" });
    expect(read(table({ europe: { mix: { seg_a: 0, seg_b: 0 } } }))).toMatchObject({
      code: "mix_zero_sum",
      region: "europe",
    });
  });

  test("adjustment 누락은 '근거 미제공' 마커로 표기된다(근거처럼 읽히는 자리표시자 금지)", () => {
    const out = read(table({ europe: { adjustment: "  " } }));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.regions.find((r) => r.code === "europe")?.adjustment).toBe("근거 미제공");
    expect(out.regions.find((r) => r.code === "china")?.adjustment).toBe("근거 문장");
  });
});

// ── 2. 파이프라인 ──────────────────────────────────────────────────────────────
describe("runSizingPipeline — 사용 불가한 권역 배분은 멈춘다 (Amendment 2026-12-14 §11)", () => {
  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    llmStub.step3Queue.length = 0;
    llmStub.notJsonMarkers = undefined;
    llmStub.json = healthyCompletion();
    setWebResearchOverrideForTests({ configured: true, sources: [WEB_EXCERPT_SOURCE] });
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
  });

  const weights: Record<string, number> = {
    china: 30,
    apac_ex_china: 20,
    north_america: 18,
    europe: 14,
    mea: 10,
    latam_row: 8,
  };
  const regionsOf = (mixes: Record<string, Record<string, number>> = {}): Array<Record<string, unknown>> =>
    REGION_CODES.map((code, i) => ({
      code,
      weight: weights[code],
      mix: mixes[code] ?? { seg_a: 60 - i * 4, seg_b: 40 + i * 4 },
      adjustment: "스텁 배분",
    }));
  function healthyCompletion() {
    return {
      position: "midstream",
      note: "스텁 — 가치사슬 위치 고정",
      relatedIndustries: [],
      segments: [
        { code: "seg_a", label: "세그먼트A" },
        { code: "seg_b", label: "세그먼트B" },
      ],
      sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
      regions: regionsOf(),
      cagr: Object.fromEntries(REGION_CODES.map((r, i) => [r, { seg_a: 0.03 + i * 0.012, seg_b: 0.06 + i * 0.008 }])),
      overrides: [],
    };
  }
  const insertAnalysis = (nameKo: string): string => {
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
    return aid;
  };
  const row = (aid: string) =>
    db.query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      error_message: string | null;
    };
  const versionCount = (aid: string): number =>
    (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;
  const payloadOf = (aid: string) =>
    JSON.parse(
      (db.query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { payload: string })
        .payload,
    ) as {
      matrix: { regions: Array<{ code: string; weight: number; mix: Record<string, number>; adjustment: string }> };
      stepSummaries: Array<{ step: number; summary: string }>;
    };
  const step3Calls = (): number => llmStub.prompts.filter((p) => p.includes(STEP3_MARK)).length;

  test("첫 응답이 비어 있고 재시도가 쓸 만하면 — 재시도 1회로 완료하고 재시도 값만 저장한다", async () => {
    llmStub.step3Queue = [
      { regions: [] }, // 의미적으로 빈 응답 — 파싱은 성공했다
      healthyCompletion(),
    ];
    const aid = insertAnalysis("재시도 회복 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(step3Calls()).toBe(2);
    const stored = payloadOf(aid);
    expect(stored.matrix.regions.map((r) => r.weight)).toEqual([30, 20, 18, 14, 10, 8]);
    const s3 = summaryKo(stored.stepSummaries.find((s) => s.step === 3));
    // 재시도 사실과 첫 응답의 사유가 저장 요약에 남는다(조용한 회복 금지).
    expect(s3).toContain("권역 배분 응답 1회 재시도(첫 응답 사용 불가: 권역 배열이 없거나 비어 있음) 후 재산출");
    expect(row(aid).status).toBe("completed");
  });

  test("첫 응답이 쓸 만하면 재시도하지 않는다 — step 3 호출은 1회", async () => {
    const aid = insertAnalysis("재시도 없음 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(step3Calls()).toBe(1);
    expect(summaryKo(payloadOf(aid).stepSummaries.find((s) => s.step === 3))).not.toContain("재시도");
  });

  test("재시도도 사용 불가하면 — 실행 정지, 버전 없음, 실패 기록이 단계·사유·재시도를 말한다", async () => {
    llmStub.step3Queue = [{ regions: [] }, { regions: [] }];
    const aid = insertAnalysis("재시도 실패 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    expect(step3Calls()).toBe(2); // 재시도는 1회뿐 — 3회째 호출 없음
    const failed = row(aid);
    expect(failed.status).toBe("failed");
    expect(failed.error_message).toContain("3단계(권역·세그먼트 배분)");
    expect(failed.error_message).toContain("권역 배열이 없거나 비어 있음");
    expect(failed.error_message).toContain("1회 재시도한 응답도 같은 이유로");
    expect(failed.error_message).toContain("균등값으로 채우지 않고");
    expect(failed.error_message).toContain("이번 실행의 결과는 저장되지 않았습니다");
    expect(versionCount(aid)).toBe(0);
    // 감사 행 — 원인이 응답 내용임을 별도 행동명으로 남긴다.
    const audits = db.query("SELECT action FROM audit_log WHERE target = ?").all(aid) as Array<{ action: string }>;
    expect(audits.some((a) => a.action === "market_sizing_analysis.allocation_unusable")).toBe(true);
    expect(audits.some((a) => a.action === "market_sizing_analysis.llm_failure")).toBe(false);
  });

  test("부분 결손 — 한 권역의 믹스만 빠져도 정지한다(부분 제조는 더 작은 결함이 아니다)", async () => {
    const broken = { ...healthyCompletion(), regions: regionsOf() };
    (broken.regions.find((r) => r.code === "north_america") as { mix: unknown }).mix = { seg_a: 50 };
    llmStub.step3Queue = [broken, broken];
    const aid = insertAnalysis("부분 믹스 결손 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("권역 배분으로 사용할 수 없습니다");
    // 사유는 권역과 세그먼트를 이름으로 말한다 — 사람이 무엇이 빠졌는지 안다.
    expect(row(aid).error_message).toContain("north_america 믹스의 seg_b 없음·무효");
    expect(versionCount(aid)).toBe(0);
  });

  test("파싱 실패는 재시도 대상이 아니다 — 결정 2가 그 자리에서 멈춘다(다른 사건, 다른 문형)", async () => {
    llmStub.notJsonMarkers = [STEP3_MARK];
    const aid = insertAnalysis("파싱 실패 재시도 없음 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("3단계");
    expect(step3Calls()).toBe(1);
    expect(row(aid).error_message).toContain("응답을 JSON으로 해석하지 못했습니다");
    expect(row(aid).error_message).not.toContain("권역 배분으로 사용할 수 없습니다");
    expect(versionCount(aid)).toBe(0);
  });

  test("명시적 0 가중치는 정상 동작한다 — 0 셀이 정당하게 유도되고 요약이 그 사실을 밝힌다", async () => {
    llmStub.step3Queue = [
      {
        ...healthyCompletion(),
        regions: REGION_CODES.map((code, i) => ({
          code,
          weight: code === "china" ? 0 : [33, 25, 21, 13, 8][i - 1],
          mix: { seg_a: 60 - i * 4, seg_b: 40 + i * 4 },
          adjustment: "스텁 배분",
        })),
      },
    ];
    const aid = insertAnalysis("명시적 0 가중치 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const stored = payloadOf(aid);
    const china = stored.matrix.regions.find((r) => r.code === "china");
    expect(china?.weight).toBe(0);
    expect(proseKo(china?.adjustment)).toContain("명시적 0% — 모델이 이 권역을 다루지 않는다고 응답");
    const matrix = JSON.parse(
      (db.query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { payload: string })
        .payload,
    ) as { matrix: { baseline2026: Record<string, Record<string, number>> } };
    expect(Object.values(matrix.matrix.baseline2026.china).reduce((a, b) => a + b, 0)).toBe(0);
    // 다른 권역은 정상 배분된다(전체 정지는 아니다).
    expect(stored.matrix.regions.find((r) => r.code === "mea")?.weight).toBe(13);
    expect(summaryKo(stored.stepSummaries.find((s) => s.step === 3))).toContain("명시적 0% 가중치 권역 1개(china)");
  });

  test("모든 가중치가 명시적 0이면 기존 방어가 그대로 멈춘다(DEC-20261104-06 item A)", async () => {
    llmStub.step3Queue = [
      {
        ...healthyCompletion(),
        regions: REGION_CODES.map((code) => ({ code, weight: 0, mix: { seg_a: 50, seg_b: 50 }, adjustment: "x" })),
      },
    ];
    const aid = insertAnalysis("전 권역 0 가중치 스텁 산업");
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("기준선 구조가 모두 0 가중치");
    expect(versionCount(aid)).toBe(0);
  });

  test("성공한 실행은 균등 서명을 만들지 않는다 — 저장 매트릭스는 감지기에 걸리지 않는다", async () => {
    const aid = insertAnalysis("정상 비대칭 스텁 산업");
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const matrix = JSON.parse(
      (db.query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { payload: string })
        .payload,
    ) as { matrix: Parameters<typeof detectUniformFallback>[0] };
    expect(detectUniformFallback(matrix.matrix)).toBeNull();
  });
});

// ── 3. 읽기 시점 감지 ──────────────────────────────────────────────────────────
// 프로덕션 v11 페이로드의 모양 그대로(값은 SQLite에서 읽은 실제 저장값).
const REAL_MIX = {
  construction_commissioni: 21,
  hyperscale_operations: 13,
  enterprise_operations: 42,
  colocation_operations: 24,
};
const REAL_UNIFORM = {
  segments: [
    { code: "construction_commissioni", label: "데이터센터 건설·시운전" },
    { code: "hyperscale_operations", label: "하이퍼스케일 데이터센터 운영" },
    { code: "enterprise_operations", label: "기업 데이터센터 운영" },
    { code: "colocation_operations", label: "코로케이션 데이터센터 운영" },
  ],
  regions: [
    { code: "china", label: "중국", weight: 16.67, mix: REAL_MIX, adjustment: "실제 저장 노트" },
    { code: "apac_ex_china", label: "아시아(중국 제외)", weight: 16.67, mix: REAL_MIX, adjustment: "실제 저장 노트" },
    { code: "north_america", label: "북미", weight: 16.67, mix: REAL_MIX, adjustment: "실제 저장 노트" },
    { code: "europe", label: "유럽", weight: 16.67, mix: REAL_MIX, adjustment: "실제 저장 노트" },
    { code: "mea", label: "중동·아프리카", weight: 16.66, mix: REAL_MIX, adjustment: "실제 저장 노트" },
    { code: "latam_row", label: "중남미/기타", weight: 16.66, mix: REAL_MIX, adjustment: "실제 저장 노트" },
  ],
};

describe("detectUniformFallback — 저장된 균등 prior 산출물의 서명", () => {
  test("실제 프로덕션 형태에서 발화한다 — 가중치 16.67/16.66 ×6 + 전 권역 동일 믹스", () => {
    const finding = detectUniformFallback(REAL_UNIFORM);
    expect(finding).not.toBeNull();
    expect(finding?.code).toBe("UNIFORM_FALLBACK_STRUCTURE");
    // 표시에 쓰는 값: 공유 가중치(최솟값)와 축 전체.
    expect(finding?.equalWeight).toBe(16.66);
    expect(finding?.regions).toEqual(REGION_CODES);
    expect(finding?.segments).toEqual(REAL_UNIFORM.segments.map((s) => s.code));
  });

  test("정상 비대칭 매트릭스에서는 발화하지 않는다 — 가중치도 믹스도 서로 다르다", () => {
    const genuine = {
      segments: REAL_UNIFORM.segments,
      regions: REAL_UNIFORM.regions.map((r, i) => ({
        ...r,
        weight: [30, 20, 18, 14, 10, 8][i],
        mix: {
          construction_commissioni: 40 - i * 3,
          hyperscale_operations: 20 + i,
          enterprise_operations: 25,
          colocation_operations: 15 + i * 2,
        },
      })),
    };
    expect(detectUniformFallback(genuine)).toBeNull();
  });

  test("근접 동률은 정상 추정이다 — 가중치 차이가 허용치를 넘으면 믹스가 같아도 발화하지 않는다", () => {
    const nearTie = {
      segments: REAL_UNIFORM.segments,
      regions: REAL_UNIFORM.regions.map((r, i) => ({ ...r, weight: i % 2 === 0 ? 16.68 : 16.7 })),
    };
    // max−min = 0.02 > 0.01 — 3자리 저장값의 정상 산포를 넘는 실제 차이다.
    expect(0.02).toBeGreaterThan(UNIFORM_FALLBACK_WEIGHT_TOLERANCE_PCT);
    expect(detectUniformFallback(nearTie)).toBeNull();
    // 경계 — 0.01 차이는 발화한다(균등 prior가 잔여 패스로 흩어진 폭).
    const spread = {
      ...nearTie,
      regions: nearTie.regions.map((r, i) => ({ ...r, weight: i % 2 === 0 ? 16.66 : 16.67 })),
    };
    expect(detectUniformFallback(spread)).not.toBeNull();
  });

  test("가중치가 같아도 믹스가 다르면 발화하지 않는다 — 실제로 균등한 시장은 정상 산출", () => {
    const equalWeights = {
      segments: REAL_UNIFORM.segments,
      regions: REAL_UNIFORM.regions.map((r, i) => ({
        ...r,
        mix: { ...REAL_MIX, enterprise_operations: 42 - i },
      })),
    };
    expect(detectUniformFallback(equalWeights)).toBeNull();
  });

  test("2권역·1세그먼트는 제외한다 — 반반 분할·단일 세그먼트는 정상 추정이 흔하다", () => {
    const twoRegions = {
      segments: REAL_UNIFORM.segments,
      regions: REAL_UNIFORM.regions.slice(0, 2).map((r) => ({ ...r, weight: 50 })),
    };
    expect(detectUniformFallback(twoRegions)).toBeNull();
    const oneSegment = {
      segments: [REAL_UNIFORM.segments[0]],
      regions: REAL_UNIFORM.regions.map((r) => ({ ...r, mix: { construction_commissioni: 100 } })),
    };
    expect(detectUniformFallback(oneSegment)).toBeNull();
  });

  test("형태가 깨진 입력은 null — 읽기 경로가 추측하지 않는다", () => {
    expect(detectUniformFallback(null)).toBeNull();
    expect(detectUniformFallback(undefined)).toBeNull();
    expect(detectUniformFallback({ regions: [], segments: [] })).toBeNull();
    const badWeight = {
      segments: REAL_UNIFORM.segments,
      regions: [{ ...REAL_UNIFORM.regions[0], weight: Number.NaN }, ...REAL_UNIFORM.regions.slice(1)],
    };
    expect(detectUniformFallback(badWeight)).toBeNull();
  });
});

// ── 4. GET 라우트 — 버전마다 서명을 싣는다 ─────────────────────────────────────
describe("GET /api/market-overview/analyses/[id] — uniformFallback 필드", () => {
  let cookie = "";
  beforeAll(async () => {
    await createUser(db, {
      userId: "uniform-reader",
      role: "analyst",
      password: testPassword("uniform-reader-123"),
      createdBy: "test",
      now: NOW,
    });
    approveUser(db, { userId: "uniform-reader", approvedBy: "test", now: NOW });
    db.run("UPDATE app_user SET must_change_password = 0");
    const res = await nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "uniform-reader", password: testPassword("uniform-reader-123") }),
    });
    cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
  });
  const call = (path: string) => nextRequest(path, { method: "GET", headers: { cookie } });
  const seedAnalysis = (nameKo: string): string => {
    const indId = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [indId, nameKo, nameKo, NOW]);
    const aid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      aid,
      indId,
      "completed",
      "test",
      NOW,
    ]);
    return aid;
  };
  const insertVersion = (aid: string, no: number, matrix: unknown): void => {
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [ulid(), aid, no, JSON.stringify({ methodology: "fixture", matrix, stepSummaries: [] }), "test", NOW],
    );
  };

  test("실제 균등 페이로드는 버전에 서명이 실리고, 정상 비대칭 버전은 null이다", async () => {
    const aid = seedAnalysis("균등 서명 읽기 산업");
    const groundingAnchor = {
      sources: [
        {
          label: "검증 웹 출처",
          estimate: 12,
          sourceUrl: "https://example.com/verified-src",
          evidenceClass: "verified",
        },
      ],
      total: 12,
    };
    insertVersion(aid, 1, {
      ...REAL_UNIFORM,
      baseline2026: {},
      cagrBase: {},
      anchor: groundingAnchor,
    });
    const asymmetric = {
      segments: REAL_UNIFORM.segments,
      regions: REAL_UNIFORM.regions.map((r, i) => ({
        ...r,
        weight: [30, 20, 18, 14, 10, 8][i],
        mix: {
          construction_commissioni: 40 - i,
          hyperscale_operations: 20 + i,
          enterprise_operations: 25,
          colocation_operations: 15,
        },
      })),
      baseline2026: {},
      cagrBase: {},
      anchor: groundingAnchor,
    };
    insertVersion(aid, 2, asymmetric);
    const res = await call(`/api/market-overview/analyses/${aid}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        versions: Array<{
          version_no: number;
          uniformFallback: { code: string; equalWeight: number; regions: string[] } | null;
        }>;
      };
    };
    // 최신 버전(v2, 비대칭)은 서명이 없다.
    expect(body.data.versions[0].version_no).toBe(2);
    expect(body.data.versions[0].uniformFallback).toBeNull();
    // 균등 버전(v1)은 서명이 실린다 — 배너가 읽는 필드.
    const v1 = body.data.versions.find((v) => v.version_no === 1);
    expect(v1?.uniformFallback?.code).toBe("UNIFORM_FALLBACK_STRUCTURE");
    expect(v1?.uniformFallback?.equalWeight).toBe(16.66);
    expect(v1?.uniformFallback?.regions).toEqual(REGION_CODES);
  });

  test("손상된 페이로드는 500이 아니라 null — 읽기 경로는 실패하지 않는다", async () => {
    const aid = seedAnalysis("손상 서명 읽기 산업");
    insertVersion(aid, 1, { segments: "x", regions: [null] });
    const res = await call(`/api/market-overview/analyses/${aid}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { versions: Array<{ uniformFallback: unknown }> } };
    // D-9 read guard hides unparseable/ungrounded payloads; the read must not 500.
    expect(body.data.versions).toEqual([]);
  });
});

afterAll(() => {
  llmStub.armed = false;
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});
