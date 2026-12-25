/** Incomplete-matrix guard + demo seed shape (S1 report crash, 2026-10-09).
 *  Also covers the zero-weight fail-closed guard (DEC-20261104-06 item A,
 *  migrated to assertUsableWeights by design 2026-12-12-step3-4-reconciliation):
 *  the helper unit tests plus the §6 T1/T2 pipeline-level runs, driven by a
 *  stubbed LLM seam (mocked llm module — degenerate completion, no network). */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, describe, afterAll, beforeEach, mock } from "bun:test";
import { proseKo, proseListKo, summaryKo, pendingKo } from "./helpers/prose-render.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
// type-only fixture annotation (below) — import type is erased at runtime
import type { TopDownConsensusSource } from "../../app/web-next/lib/market-sizing-pipeline.ts";

const TEST_DB_PATH = testDataPath("test-sizing-matrix-guard.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
// Snapshot the originals BY VALUE before mock.module: bun patches the module
// namespace in place, so `realLlm.fn()` inside the wrapper would dereference
// the patched export and recurse forever (verified: Maximum call stack size
// exceeded). The wrapper is ARMED only inside the pipeline describe
// (beforeEach/afterAll) — bun test runs sibling files in one process, so an
// always-on patch would leak the stub into the offline suites; disarmed, it
// forwards to these pre-patch originals and is behaviorally invisible.
const realLlmSnapshot = { ...realLlm };
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
// Mutable stub — each test swaps the completion object the seam returns.
// `prompts` records the armed branch's serialized messages so tests can assert
// which pipeline LLM queries fired (addendum 2026-11-06: the step-5 consensus
// query must be SKIPPED when a recorded external reference exists).
// notJsonMarkers — a prompt carrying one of these gets non-JSON text back, so a
// step's askJson parses to null (the same seam market-sizing-web-grounding uses).
const llmStub: {
  armed: boolean;
  json: Record<string, unknown>;
  prompts: string[];
  notJsonMarkers?: string[];
} = {
  armed: false,
  json: {},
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
    if (llmStub.notJsonMarkers?.some((m) => text.includes(m))) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 원문 — JSON 아님" });
    }
    if (text.includes("Web excerpt quantitative extraction")) {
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
              source_label: typeof s.label === "string" ? s.label : "스텁 소스",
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
    return Promise.resolve({
      source: "llm" as const,
      text: opts?.maxTokens === 400 ? "스텁 단계 요약 — 테스트 고정문" : JSON.stringify(llmStub.json),
    });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { seedS1ToS12Demo } = await import("../../scripts/co-newbiz/seed-s1-s12-demo.ts");
const {
  checkMatrixConsistency,
  checkSegmentAxis,
  consistencyTolerances,
  isCompleteSizingMatrix,
  global2026,
  projection2030,
  regionShareTolerancePct,
} = await import("../../app/web-next/lib/market-sizing.ts");
const { assertUsableWeights, runSizingPipeline, resolveTopDownConsensus } = await import(
  "../../app/web-next/lib/market-sizing-pipeline.ts"
);
const { appendExternalReference, acceptedCalibrationDrivers, EXCLUSION_PROPOSAL_BY } = await import(
  "../../app/web-next/lib/market-calibration.ts"
);
const { evaluateProcess } = await import("../../app/web-next/lib/process-flow.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");
const WEB_EXCERPT_SOURCE = {
  title: "검증 웹 출처",
  url: "https://example.com/verified-src",
  snippet: "시장 규모 및 구성 검증 발췌 — 2026년 12B",
};
const GROUNDED_WEB_OVERRIDE = { configured: true, sources: [WEB_EXCERPT_SOURCE] };

describe("isCompleteSizingMatrix", () => {
  test("rejects the old demo shape and non-objects", () => {
    const old = { tam_krw_m: 120000, cagr: 0.13, competitive: { concentration: "moderate", key_players: ["A"] } };
    expect(isCompleteSizingMatrix(old)).toBe(false);
    expect(isCompleteSizingMatrix(null)).toBe(false);
    expect(isCompleteSizingMatrix(undefined)).toBe(false);
    expect(isCompleteSizingMatrix({ regions: [] })).toBe(false);
  });
});

// DEC-20261104-06 item A — under design 2026-12-12-step3-4-reconciliation the
// step-3 weights are the single structural chain: every baseline cell is derived
// from weight × mix × anchor. An all-zero weight sum therefore collapses every
// cell to 0, so the fail-closed guard moved upstream to the weights. The guard is
// the smallest deterministic seam.
describe("assertUsableWeights — zero-weight fail-closed guard (item A)", () => {
  test("rawWeightSum ≤ 0 (explicit zeros, negatives) throws the user-readable retry guidance", () => {
    const msg = "기준선 구조가 모두 0 가중치로 해석되어 분석을 완료하지 못했습니다 — 재분석으로 재시도하세요";
    expect(() => assertUsableWeights(0)).toThrow(msg); // six regions, every weight explicit 0
    expect(() => assertUsableWeights(-3)).toThrow(msg); // defensive — negative sums never reach it
  });

  test("positive sums pass — a contract-honoring or off-contract weight table is unaffected", () => {
    expect(() => assertUsableWeights(100)).not.toThrow(); // prompt contract honored
    // design 2026-12-12-s1-consistency 결정 2 — a whole-run uniform prior can no
    // longer occur (a failed step-3 call stops the run), but the guard itself is
    // unchanged: off-contract raw sums still normalize downstream.
    expect(() => assertUsableWeights(102)).not.toThrow();
    expect(() => assertUsableWeights(87.5)).not.toThrow(); // off-contract raw sum — normalized + reported
  });

  test("the guard is wired into Step 3 right after the weight table is built, before any version persist — and only for parsed step-3 completions", () => {
    const src = readFileSync("app/web-next/lib/market-sizing-pipeline.ts", "utf8");
    expect(src).toContain("assertUsableWeights(rawWeightSum, outputLocale)");
    const read = src.indexOf("let allocation = readAllocation(allocJson)");
    const retry = src.indexOf("if (!allocation.ok)", read);
    const stop = src.indexOf("throw new SizingAllocationUnusable(");
    const call = src.indexOf("assertUsableWeights(rawWeightSum, outputLocale)");
    const step4 = src.indexOf("Step 4: per-cell");
    const persist = src.indexOf("INSERT INTO market_sizing_version");
    // Amendment 2026-12-14 §11 — 사용 불가한 배분은 읽기 → 1회 재시도 → 정지 순서로
    // 처리되고, 그 뒤에야 가중치 방어(전 권역 명시적 0)가 온다. 모두 저장 앞이다.
    expect(read).toBeGreaterThan(-1);
    expect(retry).toBeGreaterThan(read);
    expect(stop).toBeGreaterThan(retry);
    expect(call).toBeGreaterThan(stop);
    expect(step4).toBeGreaterThan(call); // upstream of the cell derivation it protects
    expect(persist).toBeGreaterThan(call);
    // The old step-4 baseline guard is gone — no dead export, no second guard.
    expect(src).not.toContain("assertUsableBaseline");
    // 균등 prior 는 저장 값이 될 수 없다 — 상수 이름도 값도 남기지 않는다.
    expect(src).not.toContain("uniformWeight");
    expect(src).not.toContain("uniformMix");
  });
});

// §6 T1/T2 (DEC-20261104-06) — the guard at PIPELINE level, driven the same way
// the wave-c3 offline suites drive runSizingPipeline, with the LLM seam swapped
// from null (synthesis skeleton) to a PARSED degenerate completion: the guard's
// carve-out (allocJson !== null) is exactly what must fire here. A step-3 call
// that fails outright no longer stores a skeleton — decision 2 (design
// 2026-12-12-s1-consistency) stops the run at that step and stores nothing. A
// healthy completion completes and stores a sane bottomUpCagr (T2) — the guard
// fires only on the degenerate condition.
describe("runSizingPipeline — zero-baseline fail-closed (§6 T1/T2)", () => {
  // Fixed past date (same convention as synergy-rescore.test.ts) so the demo
  // seed describe's newest-version query always sorts the seeder's rows first.
  const NOW = "2026-10-18T00:00:00Z";
  // The armed window is this describe only: the stub forces parsed completions
  // regardless of ambient .env config, and the web-research test override (the
  // seam those suites use) keeps the healthy T2 run offline. Both are released
  // on exit so sibling suites keep their env-driven behavior — no env mutation.
  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    llmStub.notJsonMarkers = undefined;
    setWebResearchOverrideForTests(GROUNDED_WEB_OVERRIDE);
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
  });
  const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  // Resolved per test — the demo-seed describe's collection-time resetDb()
  // closes and reopens the connection after this describe's callback ran.
  const db = () => getDb(TEST_DB_PATH);

  // One completion object satisfies every Step parser: Steps 5-B..8 read keys
  // this stub omits and fall back exactly like the offline (null) path does.
  // Step 4 no longer proposes baselines (cells derive from the step-3 weights),
  // so the stub carries `regions` + `cagr` only; `weight` overrides the step-3 table.
  // design 2026-12-14-region-share-benchmark-prior §7 D15 — 권역 가중치가 전부 같고
  // (반올림 안에서) 권역 간 믹스가 동일하며 이를 뒷받침하는 명명 출처가 없는 표는
  // 이제 **저장되지 않는다**. 스텁의 기본형은 "건전한 표"여야 하므로 권역마다 다른
  // 가중치를 쓴다(인자 평균 1.0 → 합 100 유지). 등가중 표 자체를 고정하는 테스트는
  // 근거(명명 출처의 균등 분해)를 함께 대야 통과한다.
  const STUB_WEIGHT_FACTORS = [1.6, 1.3, 1.0, 0.85, 0.7, 0.55];
  const round2 = (v: number): number => Math.round(v * 100) / 100;
  const stubCompletion = (weight?: number) => {
    const base = weight ?? 100 / REGION_CODES.length;
    return {
      position: "midstream",
      note: "스텁 — 가치사슬 위치 고정",
      relatedIndustries: [],
      segments: [
        { code: "seg_a", label: "세그먼트A" },
        { code: "seg_b", label: "세그먼트B" },
      ],
      sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
      regions: REGION_CODES.map((r, i) => ({
        code: r,
        weight: round2(base * STUB_WEIGHT_FACTORS[i]),
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "스텁 배분",
      })),
      cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
      overrides: [],
    };
  };

  const insertAnalysis = (nameKo: string): string => {
    const indId = ulid();
    db().run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      indId,
      nameKo,
      nameKo,
      NOW,
    ]);
    const aid = ulid();
    db().run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)",
      [aid, indId, "in_progress", "test", NOW],
    );
    return aid;
  };

  const versionCount = (aid: string): number =>
    (db().query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;

  const analysisRow = (aid: string) =>
    db().query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      error_message: string | null;
    };

  test("§6 T1 case 1 — every step-3 weight explicit 0: status failed, error_message set, NO version persisted", async () => {
    llmStub.json = stubCompletion(0);
    const aid = insertAnalysis("제로 가중치 스텁 산업");
    await expect(runSizingPipeline(db(), aid)).rejects.toThrow("기준선 구조가 모두 0 가중치로 해석되어");
    const row = analysisRow(aid);
    expect(row.status).toBe("failed");
    expect(row.error_message).toContain("재분석으로 재시도");
    expect(versionCount(aid)).toBe(0);
  });

  test("결정 2 (design §3.5 flip) — step 3 fails outright (unparseable): the run stops at step 3, nothing is stored", async () => {
    llmStub.json = stubCompletion(0); // would throw if parsed — it never is
    llmStub.notJsonMarkers = ["Estimate the weight of each region and the segment mix"];
    const aid = insertAnalysis("스텝3 실패 정지 스텁 산업");
    await expect(runSizingPipeline(db(), aid)).rejects.toThrow("3단계");
    const row = analysisRow(aid);
    expect(row.status).toBe("failed");
    // design §3.4 failure record — the stop point (step + title) and the cause are named.
    expect(row.error_message).toContain("3단계(권역·세그먼트 배분)");
    expect(row.error_message).toContain("응답을 JSON으로 해석하지 못했습니다");
    expect(row.error_message).toContain("저장되지 않았습니다");
    expect(versionCount(aid)).toBe(0);
  });

  test("§6 T2 — a healthy weight table still completes and stores a sane bottomUpCagr", async () => {
    // Weights sum to 100 → cells = $12B × weight × mix; every stub cell CAGR 0.05.
    llmStub.json = stubCompletion(100 / 6);
    const aid = insertAnalysis("건전 가중치 스텁 산업");
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const row = analysisRow(aid);
    expect(row.status).toBe("completed");
    expect(row.error_message).toBeNull();
    const stored = db().query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as {
      payload: string;
    };
    const matrix = (
      JSON.parse(stored.payload) as {
        matrix: { baseline2026: Record<string, Record<string, number>>; consistency: { bottomUpCagr: number } };
      }
    ).matrix;
    const total = Object.values(matrix.baseline2026)
      .flatMap((cells) => Object.values(cells))
      .reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(12, 0);
    // every stub cell CAGR 0.05 → bottom-up rollup ≈ 5.0 pct points (not the degenerate −100)
    expect(matrix.consistency.bottomUpCagr).toBeCloseTo(5, 1);
  });

  // Addendum 2026-11-06 (design 2026-09-18-s1-growth-gap-calibration) — the
  // recorded external reference now feeds step 5's top-down consensus: the
  // LLM prior query is SKIPPED entirely and the tolerance note names the
  // person-recorded, source-verified reference.
  test("addendum — 기록된 외부 참조가 있으면 step 5 컨센서스는 참조값을 쓰고 LLM 선험 질의를 스킵한다", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const aid = insertAnalysis("참조 컨센서스 스텁 산업");
    const industryId = (
      db().query("SELECT industry_id FROM market_sizing_analysis WHERE id = ?").get(aid) as { industry_id: string }
    ).industry_id;
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "스텁 리서치 기관 전망",
      target_year: 2030,
      external_cagr_pct: 8.7,
      external_size_b: 12 * 1.087 ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const stored = db().query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as {
      payload: string;
    };
    const matrix = (
      JSON.parse(stored.payload) as { matrix: { consistency: { topDownCagr: number; tolerance: string } } }
    ).matrix;
    // The stub's `cagr` is the step-4 matrix object (not a number), so an LLM
    // prior path would yield 0 — 8.7 can only come from the recorded reference.
    expect(matrix.consistency.topDownCagr).toBe(8.7);
    // Single-source pinning: the primary source's own stated CAGR is the only input.
    // ADR-0228 D-5: the persisted note is the short caveat (source/CAGR basis live in
    // consistency.source and the reference chip) and carries a stable toleranceKind.
    expect(proseKo(matrix.consistency.tolerance)).toBe("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect((matrix.consistency as { toleranceKind?: string }).toleranceKind).toBe("same_source");
    expect(proseKo(matrix.consistency.tolerance)).not.toContain("스텁 리서치 기관 전망");
    // The tracked LLM prior queries are not burned: step-5 consensus AND the
    // step 5-B forecast ask (both reuse the same recorded reference) are skipped.
    const prompts = llmStub.prompts.join("\n");
    expect(prompts).not.toContain("공개된 시장 성장률 컨센서스");
    expect(prompts).not.toContain("미래 시장 전망치");
  });

  test("addendum — 참조가 없으면 기존 LLM 선험 질의를 유지하고 미입력 노트가 보정 루프 기록 경로를 안내한다", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const aid = insertAnalysis("레거시 컨센서스 스텁 산업");
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const stored = db().query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").get(aid) as {
      payload: string;
    };
    const matrix = (
      JSON.parse(stored.payload) as { matrix: { consistency: { topDownCagr: number; tolerance: string } } }
    ).matrix;
    // Single-source pinning: the removed LLM consensus ladder is never queried.
    // The primary source carries no CAGR, so the consensus stays unset (0) —
    // never fabricated from another source.
    const prompts = llmStub.prompts.join("\n");
    expect(prompts).not.toContain("공개된 시장 성장률 컨센서스");
    // D-2: the step 5-B LLM-prior forecast fallback is removed — never asked.
    expect(prompts).not.toContain("publicly reported future market forecast");
    expect(matrix.consistency.topDownCagr).toBe(0);
    expect(proseKo(matrix.consistency.tolerance)).toBe(
      "탑다운 컨센서스 미입력 — primary가 CAGR·두 점 정보를 제공하지 않았습니다(다른 출처로 채우지 않음).",
    );
  });
});

// 결정 2 — 호출 실패의 나머지 경로 (design 2026-12-12-s1-consistency §3, 테스트 계획 §8.2):
// 보호 모드 재분석 실패(2-6), 미설정·불완전 설정 시작 관문(2-10·2-10a), 감사 행(2-13).
// 같은 스텁 seam(armed) 위에서 건강한 완성형과 실패 주입만 갈아끼운다.
describe("runSizingPipeline — 결정 2: 보호 모드 실패·미설정 시작 관문·감사 행", () => {
  const NOW = "2026-12-12T00:00:00Z";
  const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  const STEP3_MARK = "Estimate the weight of each region and the segment mix";
  const STEP4_MARK = "Estimate the 2026→2030 CAGR";
  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    llmStub.notJsonMarkers = undefined;
    setWebResearchOverrideForTests(GROUNDED_WEB_OVERRIDE);
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
  });
  const db = () => getDb(TEST_DB_PATH);

  // 건강한 완성형 — 6 권역 × 서로 다른 가중치(합 100) × 50/50, 앵커 $12B(결정 3 점검
  // 통과). 등가중(100/6) 표는 design 2026-12-14-region-share-benchmark-prior §7 D15로
  // 근거 없이는 저장되지 않으므로, "건강한 완성형"은 더 이상 등가중이 아니다.
  const GUARD_WEIGHT_FACTORS = [1.6, 1.3, 1.0, 0.85, 0.7, 0.55];
  const stubCompletion = () => ({
    position: "midstream",
    note: "스텁 — 가치사슬 위치 고정",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
    regions: REGION_CODES.map((r, i) => ({
      code: r,
      weight: Math.round((100 / REGION_CODES.length) * GUARD_WEIGHT_FACTORS[i] * 100) / 100,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "스텁 배분",
    })),
    cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
    overrides: [],
  });

  const insertAnalysis = (nameKo: string, status = "in_progress"): string => {
    const indId = ulid();
    db().run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      indId,
      nameKo,
      nameKo,
      NOW,
    ]);
    const aid = ulid();
    db().run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)",
      [aid, indId, status, "test", NOW],
    );
    return aid;
  };
  const insertVersion = (aid: string, no: number): string => {
    const vid = ulid();
    db().run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [vid, aid, no, JSON.stringify({ matrix: { anchor: { total: 12 } } }), "test", NOW],
    );
    return vid;
  };
  const versionCount = (aid: string): number =>
    (db().query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;
  const analysisRow = (aid: string) =>
    db().query("SELECT status, rerun_in_progress, error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      rerun_in_progress: number;
      error_message: string | null;
    };

  test("2-6 — 보호 모드 재분석 실패: status는 completed로 남고 rerun_in_progress=0, 이전 완료 버전은 유지된다", async () => {
    llmStub.json = stubCompletion();
    llmStub.notJsonMarkers = [STEP3_MARK];
    const aid = insertAnalysis("보호 모드 실패 스텁 산업", "completed");
    insertVersion(aid, 1);
    // rerun/route.ts의 보호 모드 시작 상태를 재현한다(status 유지 + 플래그 1).
    db().run("UPDATE market_sizing_analysis SET rerun_in_progress = 1 WHERE id = ?", [aid]);
    await expect(runSizingPipeline(db(), aid)).rejects.toThrow("3단계");
    const row = analysisRow(aid);
    // 결함 3-c 수정 — status·completed_at은 건드리지 않는다(이전 완료 버전이
    // '최신 완료 버전' 조회에 계속 잡힌다).
    expect(row.status).toBe("completed");
    expect(row.rerun_in_progress).toBe(0);
    expect(row.error_message).toContain("3단계(권역·세그먼트 배분)");
    expect(versionCount(aid)).toBe(1);
  });

  test("2-13 — 추적 호출 실패는 market_sizing_analysis.llm_failure 감사 행 1건을 남긴다", async () => {
    llmStub.json = stubCompletion();
    llmStub.notJsonMarkers = [STEP4_MARK];
    const aid = insertAnalysis("감사 행 스텁 산업");
    await expect(runSizingPipeline(db(), aid)).rejects.toThrow("4단계");
    const rows = db()
      .query("SELECT target FROM audit_log WHERE action = 'market_sizing_analysis.llm_failure'")
      .all() as Array<{ target: string }>;
    expect(rows.filter((r) => r.target === aid)).toHaveLength(1);
    expect(versionCount(aid)).toBe(0);
  });

  test("2-10 — LLM 미설정: 어떤 단계도 실행하지 않고 1단계 실패 기록, 버전 0개", async () => {
    llmStub.armed = false; // stub이 아니라 '정말 미설정' 환경이다
    // root-env 로더는 undefined 키만 채우므로 delete가 아니라 ""로 가린다 —
    // 지워도 첫 getProviderConfig에서 .env 값이 재주입될 수 있다(wave-c3와 같은 규율).
    const LLM_ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
    const saved = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
    for (const [k] of saved) process.env[k] = "";
    try {
      const aid = insertAnalysis("미설정 시작 관문 스텁 산업");
      await expect(runSizingPipeline(db(), aid)).rejects.toThrow("LLM 미설정");
      const row = analysisRow(aid);
      expect(row.status).toBe("failed");
      expect(row.error_message).toContain("1단계(축·프록시 구조 정의)");
      expect(row.error_message).toContain("CO_NEWBIZ_LLM_PROVIDER·API_KEY·MODEL");
      expect(versionCount(aid)).toBe(0);
      // 어떤 단계 요약도 수집되지 않았다 — 버전 페이로드 자체가 없다(위 versionCount 0).
    } finally {
      for (const [k, v] of saved) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test("2-10a — 불완전한 설정(PROVIDER만 지정): misconfigured 문구, 버전 0개", async () => {
    llmStub.armed = false;
    const LLM_ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
    const saved = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
    process.env.CO_NEWBIZ_LLM_PROVIDER = "custom";
    process.env.CO_NEWBIZ_LLM_API_KEY = "";
    process.env.CO_NEWBIZ_LLM_MODEL = "";
    try {
      const aid = insertAnalysis("설정 불완전 스텁 산업");
      await expect(runSizingPipeline(db(), aid)).rejects.toThrow("LLM 설정 불완전");
      const row = analysisRow(aid);
      expect(row.error_message).toContain("API_KEY 또는 MODEL이 없습니다");
      expect(versionCount(aid)).toBe(0);
    } finally {
      for (const [k, v] of saved) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

// 결정 3 — 저장 전 정합 점검의 순수 함수 단위 테스트 (design §4, 테스트 계획 §8.3
// 3-1..3-12). REGION_SHARE 허용치는 regionShareTolerancePct(설계 공식 + 전체 셀
// 반올림 교차항·잔여 분배 드리프트 — 함수 주석의 설계 편차 기록 참조)를 쓴다.
describe("checkMatrixConsistency·checkSegmentAxis — 저장 전 정합 점검 순수 함수", () => {
  const SEGS = [
    { code: "seg_a", label: "A" },
    { code: "seg_b", label: "B" },
  ];
  const WEIGHTS: Record<string, number> = {
    china: 30,
    apac_ex_china: 20,
    north_america: 18,
    europe: 14,
    mea: 10,
    latam_row: 8,
  };
  const REGION_CODES = Object.keys(WEIGHTS);
  const ANCHOR = 12;
  // 파이프라인 산출 형태: cell = round3(앵커 × w/100 × 0.5) — 소수 3자리로 정확히 떨어진다.
  const cell = (code: string): number => Math.round(((ANCHOR * WEIGHTS[code]) / 100 / 2) * 1000) / 1000;
  const consistent = (over: Partial<Parameters<typeof checkMatrixConsistency>[0]> = {}) => ({
    regions: REGION_CODES.map((code) => ({
      code,
      label: code,
      weight: WEIGHTS[code],
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "",
    })),
    baseline2026: Object.fromEntries(REGION_CODES.map((c) => [c, { seg_a: cell(c), seg_b: cell(c) }])),
    cagrBase: Object.fromEntries(REGION_CODES.map((c) => [c, { seg_a: 0.05, seg_b: 0.05 }])),
    anchor: { sources: [], total: ANCHOR },
    segments: SEGS,
    ...over,
  });

  test("3-1 — 정합 매트릭스(파이프라인 산출 형태): []", () => {
    expect(checkMatrixConsistency(consistent())).toEqual([]);
    expect(checkSegmentAxis(consistent())).toEqual([]);
  });

  test("3-2 — 가중치 합 100.002(6 권역, 허용 0.003 이내): [] — 음성", () => {
    const m = consistent({
      regions: consistent().regions.map((r) => (r.code === "china" ? { ...r, weight: WEIGHTS.china + 0.002 } : r)),
    });
    expect(checkMatrixConsistency(m)).toEqual([]);
  });

  test("3-3 — 가중치 합 100.1: WEIGHT_SUM", () => {
    const m = consistent({
      regions: consistent().regions.map((r) => (r.code === "china" ? { ...r, weight: WEIGHTS.china + 0.1 } : r)),
    });
    const codes = checkMatrixConsistency(m).map((v) => v.code);
    expect(codes).toContain("WEIGHT_SUM");
  });

  test("3-4 — 한 권역 믹스 합 100.05: MIX_SUM(그 권역만)", () => {
    const m = consistent({
      regions: consistent().regions.map((r) => (r.code === "mea" ? { ...r, mix: { seg_a: 50.05, seg_b: 50 } } : r)),
    });
    const violations = checkMatrixConsistency(m).filter((v) => v.code === "MIX_SUM");
    expect(violations).toHaveLength(1);
    expect(violations[0].region).toBe("mea");
  });

  test("3-5 — 셀 합계가 앵커와 0.005 다름(18셀, 허용 0.009): [] — 음성", () => {
    const base = consistent();
    const scale = (ANCHOR + 0.005) / ANCHOR;
    const m = consistent({
      baseline2026: Object.fromEntries(
        Object.entries(base.baseline2026).map(([c, row]) => [
          c,
          Object.fromEntries(Object.entries(row).map(([s, v]) => [s, Math.round(v * scale * 1000) / 1000])),
        ]),
      ),
    });
    expect(checkMatrixConsistency(m).filter((v) => v.code === "CELL_SUM")).toEqual([]);
  });

  test("3-6 — 셀 합계가 앵커와 0.05 다름: CELL_SUM", () => {
    const base = consistent();
    const scale = (ANCHOR + 0.05) / ANCHOR;
    const m = consistent({
      baseline2026: Object.fromEntries(
        Object.entries(base.baseline2026).map(([c, row]) => [
          c,
          Object.fromEntries(Object.entries(row).map(([s, v]) => [s, Math.round(v * scale * 1000) / 1000])),
        ]),
      ),
    });
    expect(checkMatrixConsistency(m).map((v) => v.code)).toContain("CELL_SUM");
  });

  test("3-7 — 1%p를 china→apac으로 옮김(합계 보존): REGION_SHARE 2건, CELL_SUM 없음 — '합계는 맞지만 구조가 어긋난' 레거시 결함", () => {
    const base = consistent();
    const shift = ANCHOR * 0.01; // 0.12B = 1%p
    const m = consistent({
      baseline2026: {
        ...base.baseline2026,
        china: { seg_a: cell("china") - shift / 2, seg_b: cell("china") - shift / 2 },
        apac_ex_china: { seg_a: cell("apac_ex_china") + shift / 2, seg_b: cell("apac_ex_china") + shift / 2 },
      },
    });
    const violations = checkMatrixConsistency(m);
    expect(violations.filter((v) => v.code === "REGION_SHARE")).toHaveLength(2);
    expect(violations.filter((v) => v.code === "CELL_SUM")).toEqual([]);
  });

  test("3-8(적응) — 같은 상대 오차라도 앵커가 크면 잡히고 작으면 통과한다 — 허용 오차의 앵커 반비례(설계 편차: 절대 $0.002 고정 대신 상대 오차로 시연)", () => {
    // 허용치가 앵커에 반비례함을 고정한다: 같은 0.2%p 셀 오차가 작은 앵커에선
    // 반올림 잔여 이내(통과), 큰 앵커에선 허용치 초과(위반). 설계 본문의 절대
    // $0.002 시연 숫자는 regionShareTolerancePct의 교차항 확장으로 갈음했다.
    const smallTol = regionShareTolerancePct(6, 2, 0.8);
    const largeTol = regionShareTolerancePct(6, 2, 80);
    expect(smallTol).toBeGreaterThan(0.2); // 0.2%p 오차는 작은 앵커에서 통과
    expect(largeTol).toBeLessThan(0.2); // 같은 상대 오차가 큰 앵커에선 허용치 초과
    expect(consistencyTolerances(6, 2)).toEqual({ weightSum: 0.003, mixSum: 0.001, cellSum: 0.006 });
  });

  test("3-9 — CAGR −0.01·0.251은 CAGR_RANGE, 0·0.25는 경계 포함 통과", () => {
    const cagrWith = (chinaRow: Record<string, number>) =>
      Object.fromEntries(REGION_CODES.map((c) => [c, c === "china" ? chinaRow : { seg_a: 0.05, seg_b: 0.05 }]));
    const out = consistent({ cagrBase: cagrWith({ seg_a: -0.01, seg_b: 0.251 }) });
    const violations = checkMatrixConsistency(out).filter((v) => v.code === "CAGR_RANGE");
    expect(violations).toHaveLength(2);
    const bounds = consistent({ cagrBase: cagrWith({ seg_a: 0, seg_b: 0.25 }) });
    expect(checkMatrixConsistency(bounds)).toEqual([]);
  });

  test("3-10 — CAGR NaN·문자열은 유한성 위반(CAGR_RANGE)", () => {
    const cagrWith = (chinaRow: Record<string, number>) =>
      Object.fromEntries(REGION_CODES.map((c) => [c, c === "china" ? chinaRow : { seg_a: 0.05, seg_b: 0.05 }]));
    const m = consistent({
      // 문자열이 저장 페이로드에 섞여 들어온 형태를 재현한다 — 타입 시스템 우회는 테스트 전용.
      cagrBase: cagrWith({ seg_a: Number.NaN, seg_b: "0.05" as unknown as number }),
    });
    const violations = checkMatrixConsistency(m).filter((v) => v.code === "CAGR_RANGE");
    expect(violations).toHaveLength(2);
    expect(violations.every((v) => v.region === "china")).toBe(true);
  });

  test("3-11 — 명시적 0 가중치 권역(셀 전부 0): [] — 음성", () => {
    const m = consistent({
      regions: consistent().regions.map((r) =>
        r.code === "latam_row"
          ? { ...r, weight: 0 }
          : { ...r, weight: WEIGHTS[r.code] * (100 / (100 - WEIGHTS.latam_row)) },
      ),
      baseline2026: {
        ...Object.fromEntries(
          REGION_CODES.filter((c) => c !== "latam_row").map((c) => [
            c,
            {
              seg_a: Math.round(((ANCHOR * (WEIGHTS[c] * (100 / (100 - WEIGHTS.latam_row)))) / 100 / 2) * 1000) / 1000,
              seg_b: Math.round(((ANCHOR * (WEIGHTS[c] * (100 / (100 - WEIGHTS.latam_row)))) / 100 / 2) * 1000) / 1000,
            },
          ]),
        ),
        latam_row: { seg_a: 0, seg_b: 0 },
      },
    });
    expect(checkMatrixConsistency(m)).toEqual([]);
  });

  test("3-12 — anchor.total = 0: CELL_SUM 하나, REGION_SHARE 없음, 0으로 나누기 없음", () => {
    const m = consistent({ anchor: { sources: [], total: 0 } });
    const violations = checkMatrixConsistency(m);
    expect(violations.map((v) => v.code)).toEqual(["CELL_SUM"]);
  });

  test("축 정합 — 축 밖 셀 키·빈 셀은 checkSegmentAxis가 보고한다(결정 3의 일곱 번째 항목)", () => {
    const foreign = consistent({
      baseline2026: { ...consistent().baseline2026, ghost_region: { seg_a: 1, seg_b: 1 } },
    });
    expect(checkSegmentAxis(foreign)).toHaveLength(1); // 축 밖 권역 키 1건(baseline2026)
    const missing = consistent({
      baseline2026: Object.fromEntries(
        Object.entries(consistent().baseline2026).map(([c, row]) => [
          c,
          Object.fromEntries(Object.entries(row).filter(([s]) => s !== "seg_b")),
        ]),
      ),
    });
    const violations = checkSegmentAxis(missing);
    expect(violations).toHaveLength(6); // 6 권역 모두 seg_b 셀 누락
    expect(violations.every((v) => v.segment === "seg_b")).toBe(true);
  });
});

// Amendments 2026-11-13a/b at PIPELINE level — the rerun startup runs the
// deterministic feasibility sweep itself (soft constraint into the step-2/4
// prompts, persisted with the pipeline's system actor) and the rerun end
// inserts a leave-one-out exclusion PROPOSAL when the gap worsened beyond the
// noise band. Real pipeline runs on the same stubbed-LLM seam as the guard
// suite above.
describe("runSizingPipeline — MC sweep injection + exclusion proposal (amendments 2026-11-13a/b)", () => {
  const NOW = "2026-11-13T00:00:00Z";
  beforeEach(() => {
    llmStub.armed = true;
    llmStub.prompts.length = 0;
    setWebResearchOverrideForTests(GROUNDED_WEB_OVERRIDE);
  });
  afterAll(() => {
    llmStub.armed = false;
    setWebResearchOverrideForTests(null);
  });
  const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  const db = () => getDb(TEST_DB_PATH);

  // Same healthy completion shape as the guard describe above: 6 regions × 2
  // cells × $1.0B = the $12B anchor, every cell CAGR 0.05 → our CAGR 5.0%.
  // `weight` overrides the step-3 table exactly like the guard describe's stub —
  // step 4 no longer proposes baselines, so the completion carries none.
  // design 2026-12-14-region-share-benchmark-prior §7 D15 — 권역 가중치가 전부 같고
  // (반올림 안에서) 권역 간 믹스가 동일하며 이를 뒷받침하는 명명 출처가 없는 표는
  // 이제 **저장되지 않는다**. 스텁의 기본형은 "건전한 표"여야 하므로 권역마다 다른
  // 가중치를 쓴다(인자 평균 1.0 → 합 100 유지). 등가중 표 자체를 고정하는 테스트는
  // 근거(명명 출처의 균등 분해)를 함께 대야 통과한다.
  const STUB_WEIGHT_FACTORS = [1.6, 1.3, 1.0, 0.85, 0.7, 0.55];
  const round2 = (v: number): number => Math.round(v * 100) / 100;
  const stubCompletion = (weight?: number) => {
    const base = weight ?? 100 / REGION_CODES.length;
    return {
      position: "midstream",
      note: "스텁 — 가치사슬 위치 고정",
      relatedIndustries: [],
      segments: [
        { code: "seg_a", label: "세그먼트A" },
        { code: "seg_b", label: "세그먼트B" },
      ],
      sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
      regions: REGION_CODES.map((r, i) => ({
        code: r,
        weight: round2(base * STUB_WEIGHT_FACTORS[i]),
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "스텁 배분",
      })),
      cagr: Object.fromEntries(REGION_CODES.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
      overrides: [],
    };
  };

  // Previous completed version carrying the calibration block the rerun reads
  // (gap + bottom-up CAGR basis). The analysis itself is 'completed' — that is
  // the status the prev-version query requires and a rerun keeps until the new
  // version lands.
  const seedPrevVersion = (aid: string, gapPct: number): string => {
    const vid = ulid();
    db().run(
      `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at)
       VALUES (?,?,?,?,?,?)`,
      [
        vid,
        aid,
        1,
        JSON.stringify({
          matrix: {
            anchor: {
              total: 12,
              sources: [
                {
                  label: "스텁 소스",
                  sourceUrl: "https://example.com/verified-src",
                  evidenceClass: "verified",
                },
              ],
            },
            calibration: { gapPct, ourCagrPct: 5, externalCagrPct: 10, triggered: gapPct >= 15 },
          },
        }),
        "test",
        NOW,
      ],
    );
    return vid;
  };

  const insertAnalysisCompleted = (nameKo: string): { aid: string; industryId: string } => {
    const industryId = ulid();
    db().run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      industryId,
      nameKo,
      nameKo,
      NOW,
    ]);
    const aid = ulid();
    db().run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)",
      [aid, industryId, "completed", "test", NOW],
    );
    return { aid, industryId };
  };

  const insertAcceptedDriver = (
    industryId: string,
    versionId: string,
    id: string,
    driver: string,
    impact: number,
  ): void => {
    db().run(
      `INSERT INTO industry_driver_calibration (id, industry_id, version_id, driver, direction, impact_pct, rationale, status, proposed_by, decided_by, decided_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, industryId, versionId, driver, "upside", impact, "테스트 근거", "accepted", "test", "analyst", NOW, NOW],
    );
  };

  test("AC-11 — unconverged prev gap + accepted drivers + CAGR reference → the rerun consumes a persisted sweep and the prompts carry the soft-constraint block", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const { aid, industryId } = insertAnalysisCompleted("스윕 주입 스텁 산업");
    const prevVersionId = seedPrevVersion(aid, 30);
    insertAcceptedDriver(industryId, prevVersionId, "idc-am1-a", "과대 상승 가정", 45);
    insertAcceptedDriver(industryId, prevVersionId, "idc-am1-b", "소폭 수요 상승", 5);
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "스윕 스텁 리서치 기관 전망",
      target_year: 2030,
      external_cagr_pct: 10,
      external_size_b: 12 * (1 + 10 / 100) ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    // The sweep ran in-process with the pipeline's system actor and attached to
    // the PREVIOUS baseline's version number (the new version row did not exist
    // at startup — amendment 2026-11-13a persistence semantics).
    const sweep = db()
      .query("SELECT * FROM calibration_sweep_result WHERE industry_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(industryId) as {
      created_by: string;
      version_no: number;
      feasible_ratio: number;
      convergence_target_pct?: number;
    };
    expect(sweep.created_by).toBe("market-sizing-pipeline");
    expect(sweep.version_no).toBe(1);
    expect(sweep.feasible_ratio).toBeGreaterThanOrEqual(0);
    // The step-2/4 prompt constraints carried the injected block.
    const prompts = llmStub.prompts.join("\n");
    expect(prompts).toContain("Latest Monte Carlo sweep");
    expect(prompts).toContain("Prioritize this combination's upper-bound contribution when estimating cell CAGR");
    // The new payload records the fresh CAGR gap (our 5.0 vs external 10 → 50%).
    const stored = db()
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { payload: string };
    const matrix = (JSON.parse(stored.payload) as { matrix: { calibration: { gapPct: number; triggered: boolean } } })
      .matrix;
    expect(matrix.calibration.gapPct).toBe(50);
    expect(matrix.calibration.triggered).toBe(true);
  });

  test("AC-12 — converged prev gap → no sweep block, no sweep row (accepted drivers present)", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const { aid, industryId } = insertAnalysisCompleted("스윕 미주입 스텁 산업");
    const prevVersionId = seedPrevVersion(aid, 9);
    insertAcceptedDriver(industryId, prevVersionId, "idc-am1-c", "소폭 수요 상승", 5);
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "수렴 스텁 리서치 기관 전망",
      target_year: 2030,
      external_cagr_pct: 5.5,
      external_size_b: 12 * (1 + 5.5 / 100) ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12, // our 5.0 → new gap 9.1 (still converged, ~no worsening)
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const sweepCount = (
      db().query("SELECT COUNT(*) c FROM calibration_sweep_result WHERE industry_id = ?").get(industryId) as {
        c: number;
      }
    ).c;
    expect(sweepCount).toBe(0);
    expect(llmStub.prompts.join("\n")).not.toContain("Latest Monte Carlo sweep");
  });

  test("AC-exclusion — gap worsening beyond the noise band inserts ONE exclusion proposal (top leave-one-out candidate, reference-quality warning, never auto-excludes)", async () => {
    // Single-source pinning: make the llm_prior recorded reference the only
    // candidate so it is the pinned primary and its forecast feeds calibration.
    llmStub.json = { ...stubCompletion(100 / 6), sources: [] };
    const { aid, industryId } = insertAnalysisCompleted("제외 제안 스텁 산업");
    const prevVersionId = seedPrevVersion(aid, 30); // new gap 50 — worsened by 20 ≫ 3pp band
    insertAcceptedDriver(industryId, prevVersionId, "idc-am2-a", "과대 상승 가정", 45);
    insertAcceptedDriver(industryId, prevVersionId, "idc-am2-b", "소폭 수요 상승", 5);
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "제외 스텁 파이프라인 웹 참조",
      source_url: "https://example.com/verified-src",
      target_year: 2030,
      external_cagr_pct: 10,
      external_size_b: 12 * (1 + 10 / 100) ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "web_research", // non-user reference — the quality warning must fire
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const proposals = db()
      .query(
        "SELECT * FROM industry_driver_calibration WHERE industry_id = ? AND proposed_by = ? AND status = 'proposed'",
      )
      .all(industryId, EXCLUSION_PROPOSAL_BY) as Array<{
      driver: string;
      version_id: string;
      rationale: string;
      status: string;
    }>;
    expect(proposals.length).toBe(1);
    const p = proposals[0];
    // The top leave-one-out candidate is the overshooting driver (same math as
    // the calibration-sweep suite pins).
    expect(p.driver).toBe("과대 상승 가정");
    // version_id = the NEW version (the GET's version JOIN exposes it in the panel).
    const newest = db()
      .query("SELECT id FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(aid) as { id: string };
    expect(p.version_id).toBe(newest.id);
    // Evidence: gap worsening, leave-one-out table, ranked recommendation, and
    // the reference-quality warning for the non-user reference.
    expect(p.rationale).toContain("격차 악화: 이전 버전 30.00% → 이번 버전 50.00%");
    expect(p.rationale).toContain("leave-one-out");
    expect(p.rationale).toContain("권고: 과대 상승 가정");
    expect(p.rationale).toContain("참조 품질 주의");
    expect(p.rationale).toContain("web_research");
    // R6 — the pipeline NEVER auto-excludes: the accepted set is untouched.
    expect(acceptedCalibrationDrivers(db(), industryId).map((d) => d.driver)).toContain("과대 상승 가정");
  });

  test("AC-exclusion guard — no CAGR-bearing reference → no exclusion proposal even with worsening", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const { aid, industryId } = insertAnalysisCompleted("제외 가드 스텁 산업");
    seedPrevVersion(aid, 30);
    // No external reference at all — the ladder falls back to the LLM prior
    // (stub yields no scalar cagr → no consensus → no CAGR-bearing reference).
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const proposals = db()
      .query("SELECT COUNT(*) c FROM industry_driver_calibration WHERE industry_id = ? AND proposed_by = ?")
      .get(industryId, EXCLUSION_PROPOSAL_BY) as { c: number };
    expect(proposals.c).toBe(0);
  });

  test("AC-15 arm 1 — worsening WITHIN the noise band proposes nothing", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const { aid, industryId } = insertAnalysisCompleted("제외 소음대 스텁 산업");
    const prevVersionId = seedPrevVersion(aid, 6.5);
    insertAcceptedDriver(industryId, prevVersionId, "idc-am2-c", "소폭 수요 상승", 5);
    // our 5.0 vs external 5.5 → new gap 9.1 — worsened by ~2.6pp, INSIDE the ±3pp
    // noise band (observed same-input drift evidence), so no exclusion review.
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "소음대 스텁 리서치 기관 전망",
      target_year: 2030,
      external_cagr_pct: 5.5,
      external_size_b: 12 * (1 + 5.5 / 100) ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const proposals = db()
      .query("SELECT COUNT(*) c FROM industry_driver_calibration WHERE industry_id = ? AND proposed_by = ?")
      .get(industryId, EXCLUSION_PROPOSAL_BY) as { c: number };
    expect(proposals.c).toBe(0);
    // Same gate family as AC-12: the gap never crossed the goal line, so no sweep either.
    const sweeps = (
      db().query("SELECT COUNT(*) c FROM calibration_sweep_result WHERE industry_id = ?").get(industryId) as {
        c: number;
      }
    ).c;
    expect(sweeps).toBe(0);
  });

  test("AC-15 arm 2 — worsening beyond the band with NO accepted drivers proposes nothing (and sweeps nothing)", async () => {
    llmStub.json = stubCompletion(100 / 6);
    const { aid, industryId } = insertAnalysisCompleted("제외 드라이버 부재 스텁 산업");
    seedPrevVersion(aid, 30);
    // our 5.0 vs external 10 → new gap 50, worsened by 20pp ≫ band — but there is
    // no accepted driver to leave out, so leave-one-out has nothing to rank.
    appendExternalReference(db(), {
      industry_id: industryId,
      source_label: "드라이버 부재 스텁 리서치 기관 전망",
      target_year: 2030,
      external_cagr_pct: 10,
      external_size_b: 12 * (1 + 10 / 100) ** 4,
      market_geography: "global",
      base_year: 2026,
      base_size_b: 12,
      captured_from: "user",
      created_by: "test",
    });
    await expect(runSizingPipeline(db(), aid)).resolves.toBeUndefined();
    const proposals = db()
      .query("SELECT COUNT(*) c FROM industry_driver_calibration WHERE industry_id = ? AND proposed_by = ?")
      .get(industryId, EXCLUSION_PROPOSAL_BY) as { c: number };
    expect(proposals.c).toBe(0);
    const sweeps = (
      db().query("SELECT COUNT(*) c FROM calibration_sweep_result WHERE industry_id = ?").get(industryId) as {
        c: number;
      }
    ).c;
    expect(sweeps).toBe(0);
  });
});

// resolveTopDownConsensus — the pure step-5 consensus resolution (addendum
// 2026-11-06). Pipeline-level tests above cover the reference-present and
// reference-absent runs; these unit cases pin the wording of every note
// including the LLM-prior-success path the pipeline stub cannot reach (its
// shared `cagr` key is the step-4 matrix object).
describe("resolveTopDownConsensus — step 5 우선순위(기록 참조 > LLM 선험 > 0)", () => {
  // Type-only fix: without the annotation captured_from widens to string and
  // fails TopDownConsensusSource assignability (runtime unchanged).
  const ref: TopDownConsensusSource = { source_label: "Gartner 전망", captured_from: "user", external_cagr_pct: 8.74 };

  test("기록 참조가 있으면 external_cagr_pct(%)를 소수 2자리로 쓰고 짧은 주의 노트를 돌려준다", () => {
    const td = resolveTopDownConsensus({ externalReference: ref, llmCagrFrac: null });
    expect(td.topDownCagr).toBe(8.74);
    expect(td.cagrBasis).toBe("stated");
    expect(td.summaryLabel).toBe("8.74% (기록된 외부 참조)");
    // ADR-0228 D-5 — short source-free caveat; origin/label are carried by td.source and the chip.
    expect(td.toleranceNote).toBe("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.toleranceKind).toBe("same_source");
    expect(td.pendingInputs).toEqual(["컨센서스 원문 출처 주기적 재확인"]);
  });

  test("LLM 선험 성공(분수 0.08) → 8.0, 기존 LLM 추정 노트 문구 유지", () => {
    const td = resolveTopDownConsensus({ externalReference: null, llmCagrFrac: 0.08 });
    expect(td.topDownCagr).toBe(8);
    expect(td.summaryLabel).toBe("8.00%");
    expect(td.toleranceNote).toBe("LLM 지식 기반 추정 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)");
    expect(td.toleranceKind).toBe("llm_prior");
    expect(td.pendingInputs).toEqual(["컨센서스 CAGR의 원문 출처 확인"]);
  });

  test("둘 다 없으면 0(미입력) — 절대 날조하지 않고 보정 루프 기록 경로를 안내한다", () => {
    const td = resolveTopDownConsensus({ externalReference: null, llmCagrFrac: null });
    expect(td.topDownCagr).toBe(0);
    expect(td.summaryLabel).toBe("미입수");
    expect(td.toleranceNote).toBe(
      "탑다운 컨센서스 미입력 — 보정 루프에서 외부 참조를 기록하면 재분석 때 컨센서스로 사용됩니다. 내부 정합성 확인으로만 사용(독립 검증 아님).",
    );
    expect(td.pendingInputs).toEqual(["보정 루프에서 외부 참조로 탑다운 컨센서스 CAGR 기록"]);
  });

  test("기록 참조의 external_cagr_pct가 0이면(퇴화 레코드) 컨센서스로 쓰지 않는다 — 미입력 폴백", () => {
    const td = resolveTopDownConsensus({ externalReference: { ...ref, external_cagr_pct: 0 }, llmCagrFrac: null });
    expect(td.topDownCagr).toBe(0);
    expect(td.toleranceNote).toContain("탑다운 컨센서스 미입력");
    expect(td.toleranceKind).toBe("not_entered");
  });

  test("stated CAGR NULL(미기재)이고 크기가 있으면 함의 CAGR을 쓰되 cagrBasis=implied로 산출값을 표시한다 (ADR-0228 D-2)", () => {
    const td = resolveTopDownConsensus({
      externalReference: {
        ...ref,
        external_cagr_pct: null,
        base_year: 2026,
        base_size_b: 304.73,
        target_year: 2035,
        external_size_b: 594.97,
      },
      llmCagrFrac: null,
    });
    // (594.97 / 304.73) ^ (1/9) - 1 = 7.72% — derived from the sizes, flagged implied.
    expect(td.topDownCagr).toBe(7.72);
    expect(td.cagrBasis).toBe("implied");
    expect(td.toleranceKind).toBe("same_source");
  });

  test("stated CAGR NULL이고 크기도 없으면 컨센서스로 쓰지 않는다 (0이 아닌 미기재)", () => {
    const td = resolveTopDownConsensus({ externalReference: { ...ref, external_cagr_pct: null }, llmCagrFrac: null });
    expect(td.topDownCagr).toBe(0);
    expect(td.cagrBasis).toBeUndefined();
    expect(td.toleranceKind).toBe("not_entered");
  });
});

describe("demo seed", () => {
  resetDb();
  const demo = seedS1ToS12Demo(TEST_DB_PATH, { humanDecisions: false });
  const db = getDb(TEST_DB_PATH);
  const row = db
    .query("SELECT payload FROM market_sizing_version WHERE id IS NOT NULL ORDER BY created_at DESC LIMIT 1")
    .get() as { payload: string };
  const matrix = (JSON.parse(row.payload) as { matrix: unknown }).matrix;

  test("seeded payload passes the guard and report helpers run", () => {
    expect(isCompleteSizingMatrix(matrix)).toBe(true);
    if (!isCompleteSizingMatrix(matrix)) return;
    expect(matrix.regions.length).toBeGreaterThanOrEqual(2);
    expect((matrix.segments ?? []).length).toBeGreaterThanOrEqual(2);
    expect(global2026(matrix).total).toBeGreaterThan(0);
    expect(Object.keys(projection2030(matrix))).toHaveLength(matrix.regions.length);
  });

  test("S1 predicate still reads the competitive structure", () => {
    const missing = evaluateProcess({ type: "opportunity", id: demo.opportunityId }).requiredArtifacts;
    expect(missing).not.toContain("경쟁 구조");
  });
});

afterAll(() => {
  llmStub.armed = false;
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  resetDb();
});
