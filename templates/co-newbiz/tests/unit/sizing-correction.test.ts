/**
 * Correction write path (design 2026-12-12-s1-consistency §5, 결정 4, tests §8.4).
 *
 *  - 4-10 preview is side-effect free and hands the save path the same numbers.
 *  - 4-1/4-2/4-3/4-4 a correction re-derives every cell and every stored derived
 *    number from the inputs, using the SAME pure derivation the pipeline uses —
 *    the stored result equals a fresh `deriveMatrix` on the same inputs.
 *  - 4-5 the change record + changelog line + audit row land on the new version,
 *    and the base version is never mutated.
 *  - 4-6/4-7/4-8/4-9/4-11 the refusal conditions.
 *  - §5.6 the region note carries the correction and the region's valueOrigin
 *    becomes "user".
 *  - a corrected matrix passes the very gate the pipeline applies.
 * The pipeline itself never runs here (LLM env blanked, no LLM configured).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-sizing-correction.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const LLM_ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
const LLM_ENV_ORIGINALS = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
for (const k of LLM_ENV_KEYS) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { checkMatrixConsistency, checkSegmentAxis, bandFor } = await import("../../app/web-next/lib/market-sizing.ts");
/** 저장 페이로드의 `matrix`는 JSON이라 `Record<string, any>`다 — 밴드 헬퍼가 기대하는 타입. */
type SizingMatrixArg = Parameters<typeof bandFor>[0];
const { deriveMatrix, rollupCagr, toCagrPct } = await import("../../app/web-next/lib/market-sizing-derivation.ts");

const NOW = new Date().toISOString();
let cookie = "";
let viewerCookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: "corr-analyst",
    role: "analyst",
    password: testPassword("corr-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "corr-analyst", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "corr-viewer",
    role: "viewer",
    password: testPassword("corr-viewer-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "corr-viewer", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "corr-analyst", password: testPassword("corr-analyst-123") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
  const resViewer = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "corr-viewer", password: testPassword("corr-viewer-123") }),
  });
  viewerCookie = (resViewer.headers.getSetCookie()[0] ?? "").split(";")[0];
});

afterAll(() => {
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, method: string, body?: unknown, as: "analyst" | "viewer" = "analyst") =>
  nextRequest(path, {
    method,
    headers: { cookie: as === "analyst" ? cookie : viewerCookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** 2 권역 × 2 세그먼트, 앵커 $4B, 가중치 50/50 — 결정 3 점검을 정확히 통과하는 최소 정합 매트릭스. */
const baseMatrix = (): Record<string, unknown> => ({
  industryLabel: "correction-base",
  provenance: "llm-estimate",
  primarySource: {
    label: "Verified web source",
    url: "https://example.com/verified",
    origin: "pool",
    raw: { sizeB: 4, year: 2026, sourceType: "generic_web" },
  },
  segments: [
    { code: "seg_a", label: "세그먼트A" },
    { code: "seg_b", label: "세그먼트B" },
  ],
  anchor: {
    sources: [{ label: "기준 소스", estimate: 4, status: "consensus", note: "테스트 고정 앵커" }],
    total: 4,
  },
  regions: [
    {
      code: "china",
      label: "중국",
      weight: 50,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "LLM 근거 문장 — 보정 전 숫자를 설명한다",
      valueOrigin: "llm",
    },
    {
      code: "apac_ex_china",
      label: "아시아(중국 제외)",
      weight: 50,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "LLM 근거 문장",
      valueOrigin: "llm",
    },
  ],
  baseline2026: {
    china: { seg_a: 1, seg_b: 1 },
    apac_ex_china: { seg_a: 1, seg_b: 1 },
  },
  cagrBase: {
    china: { seg_a: 0.05, seg_b: 0.05 },
    apac_ex_china: { seg_a: 0.05, seg_b: 0.05 },
  },
  chainGrade: { grade: "C", statisticalHops: 0, note: "테스트 매트릭스" },
  chainDirection: { position: "midstream", note: "테스트", relatedIndustries: [] },
  qualitative: { opportunityFactors: ["기회 요인"], riskFactors: ["위험 요인"] },
  consistency: { bottomUpCagr: 5, topDownCagr: 0, tolerance: "테스트" },
  crossValidation: [],
  limitations: [],
});

/** 기준 버전 1을 직접 넣는다(seed 라우트는 정합 점검을 거치므로 "어긋난 레거시"를 못 만든다). */
function seedBase(matrix: Record<string, unknown> = baseMatrix()): string {
  const indId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    indId,
    `산업-${indId.slice(0, 6)}`,
    "industry",
    NOW,
  ]);
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [aid, indId, "completed", "test", NOW, NOW],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    [
      ulid(),
      aid,
      1,
      JSON.stringify({
        methodology: "systematic-market-sizing v1.3.0",
        matrix,
        stepSummaries: [
          { step: 3, summary: "3단계 요약", source: "llm", pendingInputs: [] },
          { step: 4, summary: "4단계 요약", source: "llm", pendingInputs: [] },
          { step: 5, summary: "5단계 요약", source: "llm", pendingInputs: [] },
        ],
        scope: { regions: ["china", "apac_ex_china"], segments: ["seg_a", "seg_b"], unit_basis: "usd_b_year" },
      }),
      "v1 — 최초 분석",
      "test",
      NOW,
    ],
  );
  return aid;
}

const versionCount = (aid: string): number =>
  (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;

const correctAuditCount = (aid: string): number =>
  (
    db
      .query("SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.correct' AND target LIKE ?")
      .get(`${aid}%`) as { c: number }
  ).c;

const latestPayload = (aid: string): { matrix: Record<string, any>; stepSummaries: any[]; scope?: any } =>
  JSON.parse(
    (
      db
        .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
        .get(aid) as { payload: string }
    ).payload,
  );

const weightCorrection = {
  base_version_no: 1,
  reason: "중국 실제 점유율이 배분 표보다 높다는 리서치 확인",
  changes: [{ kind: "weight", region: "china", to: 60 }],
};

describe("미리보기 — 쓰기 없음 (§5.5, 4-10)", () => {
  test("preview는 버전도 감사 행도 만들지 않고, 저장 경로와 같은 수를 보여준다", async () => {
    const aid = seedBase();
    const before = versionCount(aid);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", weightCorrection);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        anchor: { from: number; to: number };
        regions: Array<{ code: string; weightFrom: number; weightTo: number; renormalized: boolean }>;
        cells: Array<{ region: string; segment: string; from: number; to: number }>;
        summary: { total2026To: number; bottomUpCagrTo: number };
        consistency: unknown[];
        changes: Array<{ kind: string; from: number; to: number }>;
      };
      meta: { consistent: boolean };
    };
    // 부작용 없음 — 버전·감사 행 불변.
    expect(versionCount(aid)).toBe(before);
    expect(correctAuditCount(aid)).toBe(0);
    expect(body.meta.consistent).toBe(true);
    expect(body.data.consistency).toEqual([]);
    const china = body.data.regions.find((r) => r.code === "china");
    const apac = body.data.regions.find((r) => r.code === "apac_ex_china");
    expect(china?.weightFrom).toBe(50);
    expect(china?.weightTo).toBe(60);
    // 나머지 권역은 비례 재정규화되고, 그 사실이 미리보기에 보인다(조용한 재스케일 금지).
    expect(apac?.weightTo).toBe(40);
    expect(apac?.renormalized).toBe(true);
    expect(body.data.changes[0]).toMatchObject({ kind: "weight", from: 50, to: 60 });
    // 셀도 다시 유도됐다 — china 셀 합 1+1 → 앵커 4 × 60% = 2.4.
    const chinaCells = body.data.cells.filter((c) => c.region === "china");
    expect(chinaCells.reduce((a, c) => a + c.to, 0)).toBeCloseTo(2.4, 6);
    expect(body.data.summary.total2026To).toBeCloseTo(4, 6);

    // 저장하고 나면 같은 요청이 미리보기와 같은 매트릭스를 만든다(미리보기 ≠ 저장 불가).
    const save = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    expect(save.status).toBe(201);
    const stored = latestPayload(aid).matrix;
    for (const row of body.data.cells) {
      expect(stored.baseline2026[row.region][row.segment]).toBe(row.to);
    }
  });
});

describe("저장 — 새 버전·변경 기록·재계산 (§5.1·§5.4, 4-1/4-4/4-5)", () => {
  test("가중치 보정은 모든 셀을 재유도하고 새 버전 N+1과 변경 기록을 남긴다", async () => {
    const aid = seedBase();
    const beforePayload = latestPayload(aid);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { analysis_id: string; version_no: number; consistency: unknown[]; changelog: string };
    };
    expect(body.data.version_no).toBe(2);
    expect(body.data.consistency).toEqual([]);
    expect(versionCount(aid)).toBe(2);
    expect(correctAuditCount(aid)).toBe(1);

    const payload = latestPayload(aid);
    const m = payload.matrix;
    // 새 버전 페이로드 — 가중치·셀·요약이 모두 재계산됐다.
    expect(m.regions.find((r: any) => r.code === "china").weight).toBe(60);
    expect(m.regions.find((r: any) => r.code === "apac_ex_china").weight).toBe(40);
    expect(m.baseline2026.china.seg_a + m.baseline2026.china.seg_b).toBeCloseTo(2.4, 6);
    expect(m.baseline2026.apac_ex_china.seg_a + m.baseline2026.apac_ex_china.seg_b).toBeCloseTo(1.6, 6);
    // scope의 양수 가중치 필터도 다시 계산됐다(§5.3a).
    expect(payload.scope.regions).toEqual(["china", "apac_ex_china"]);
    // 4-5 변경 기록 — from/to/by/reason/재정규화 목록.
    expect(m.corrections).toHaveLength(1);
    const rec = m.corrections[0];
    expect(rec.seq).toBe(1);
    expect(rec.version_no).toBe(2);
    expect(rec.by).toBe("corr-analyst");
    expect(rec.reason).toBe(weightCorrection.reason);
    expect(rec.changes).toHaveLength(1);
    expect(rec.changes[0]).toMatchObject({ kind: "weight", region: "china", from: 50, to: 60 });
    expect(rec.changes[0].renormalized).toEqual([{ region: "apac_ex_china", from: 50, to: 40 }]);
    expect(body.data.changelog).toContain("사람 보정 1건");
    expect(body.data.changelog).toContain("china 가중치 50 → 60");
    // 기계 사실 문구가 저장 요약에 덧붙는다(§5.3b) — LLM 서술은 지우지 않는다.
    const step3 = payload.stepSummaries.find((s: any) => s.step === 3);
    expect(step3.summary).toContain("3단계 요약");
    expect(step3.summary).toContain("사람 보정 v2");

    // 기준 버전은 변이되지 않는다(ADR-0005 — 버전은 추가 전용).
    const v1 = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = 1")
      .get(aid) as { payload: string };
    expect(JSON.parse(v1.payload)).toEqual(beforePayload);
  });

  test("4-4/4-10 — 저장된 수치는 같은 입력으로 다시 계산한 파이프라인 도출값과 정확히 같다", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "성장률 가정 조정",
      changes: [
        { kind: "cagr", region: "china", segment: "seg_a", to: 0.08 },
        { kind: "anchor", to: 5 },
      ],
    });
    const m = latestPayload(aid).matrix;
    const segCodes = ["seg_a", "seg_b"];
    const regionCodes = ["china", "apac_ex_china"];
    // 같은 입력(저장된 가중치·믹스·CAGR)으로 순수 도출을 다시 돌린다.
    const derived = deriveMatrix({
      anchorTotal: m.anchor.total,
      regions: m.regions.map((r: any) => ({ code: r.code, weight: r.weight, mix: r.mix })),
      segmentCodes: segCodes,
      cagrInput: m.cagrBase,
    });
    expect(derived.baseline2026).toEqual(m.baseline2026);
    expect(derived.cagrBase).toEqual(m.cagrBase);
    // 바텀업 CAGR도 같은 산술 — 저장값(1자리 %)과 일치.
    const bottomUp = toCagrPct(rollupCagr(m.anchor.total, m.baseline2026, m.cagrBase, regionCodes, segCodes));
    expect(m.consistency.bottomUpCagr).toBe(bottomUp);
    // 앵커 변경은 셀 전체를 같은 비율로 움직인다(4-2) — 구조(점유율)는 불변.
    const chinaShare = (m.baseline2026.china.seg_a + m.baseline2026.china.seg_b) / 5;
    expect(chinaShare).toBeCloseTo(0.5, 6);
  });

  test("보정된 매트릭스는 파이프라인이 쓰는 게이트를 그대로 통과한다", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    const m = latestPayload(aid).matrix;
    expect(checkMatrixConsistency(m as never)).toEqual([]);
    expect(checkSegmentAxis(m as never)).toEqual([]);
  });

  test("§5.6 — 권역 근거 열에 기계 노트가 붙고 사람이 넣은 권역은 valueOrigin='user'", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    const m = latestPayload(aid).matrix;
    const china = m.regions.find((r: any) => r.code === "china");
    expect(china.valueOrigin).toBe("user");
    expect(china.adjustment).toContain("사람 보정: 가중치 50 → 60");
    expect(china.adjustment).toContain(weightCorrection.reason);
    expect(china.adjustment).toContain("보정 전 숫자를 설명한다"); // 기존 문장은 지우지 않는다
    // 재정규화만 된 권역은 사람이 수치를 넣은 것이 아니다 — 기원을 바꾸지 않는다.
    const apac = m.regions.find((r: any) => r.code === "apac_ex_china");
    expect(apac.valueOrigin).toBe("llm");
    // 다만 그 수가 **움직였다**는 사실과 지금 값은 근거 열이 말한다(수치 검토 2026-12-14) —
    // 모델 문장이 옛 수를 인용한 채 남으면 표가 스스로와 어긋난다.
    expect(apac.adjustment).toContain("LLM 근거 문장");
    expect(apac.adjustment).toContain("재정규화로 가중치 50 → 40 (china 가중치 보정)");
  });
});

describe("저장 거부 — 정합 위반 (§4.4.1 모양, 4-x)", () => {
  test("유도로 고칠 수 없는 기준 버전은 422 + 위반 목록으로 거부되고 쓰기가 없다", async () => {
    const broken = baseMatrix() as { anchor: { total: number } };
    broken.anchor.total = 0; // 앵커 0 — 점유율이 정의되지 않는다(§4.2 마지막 줄)
    const aid = seedBase(broken as unknown as Record<string, unknown>);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "앵커가 0인 레거시 버전",
      changes: [{ kind: "weight", region: "china", to: 60 }],
    });
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      error: {
        code: string;
        details?: {
          violations: Array<{ code: string; detail: string }>;
          anchor_total: number;
          cell_total: number;
          tolerances: Record<string, number>;
        };
      };
    };
    expect(body.error.code).toBe("matrix_inconsistent");
    const d = body.error.details;
    if (!d) throw new Error("422 must carry details.violations");
    expect(d.violations.some((v) => v.code === "CELL_SUM")).toBe(true);
    expect(d.anchor_total).toBe(0);
    expect(d.tolerances).toEqual({ weight_sum: 0.001, mix_sum: 0.001, cell_sum: 0.002 });
    expect(versionCount(aid)).toBe(1);
    expect(correctAuditCount(aid)).toBe(0);
  });

  test("4-6 낡은 base_version_no → 409, 쓰기 없음", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection); // v2
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection); // still v1
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("base_version_stale");
    expect(versionCount(aid)).toBe(2);
  });

  test("4-7 reason 없음 → 400 · 4-11 변경 없음 → 400 · 범위 밖 CAGR → 400", async () => {
    const aid = seedBase();
    const noReason = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "   ",
      changes: [{ kind: "weight", region: "china", to: 60 }],
    });
    expect(noReason.status).toBe(400);
    const noChanges = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "변경 없음",
      changes: [],
    });
    expect(noChanges.status).toBe(400);
    const badCagr = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "범위 밖",
      changes: [{ kind: "cagr", region: "china", segment: "seg_a", to: 0.31 }],
    });
    expect(badCagr.status).toBe(400);
    const badRegion = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "축 밖",
      changes: [{ kind: "weight", region: "mars", to: 10 }],
    });
    expect(badRegion.status).toBe(400);
    expect(versionCount(aid)).toBe(1);
  });

  test("4-8 viewer 권한 거부 · 4-9 재분석 중 → 409", async () => {
    const aid = seedBase();
    const viewer = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection, "viewer");
    expect(viewer.status).toBe(403);
    db.run("UPDATE market_sizing_analysis SET rerun_in_progress = 1 WHERE id = ?", [aid]);
    const busy = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    expect(busy.status).toBe(409);
    expect(versionCount(aid)).toBe(1);
  });
});

describe("동시 보정 — UNIQUE 충돌은 409로 접힌다 (F2)", () => {
  test("같은 기준 버전으로 준비된 두 저장이 겹치면 하나는 201, 하나는 409 base_version_stale — 버전·감사 행은 +1씩", async () => {
    const aid = seedBase();
    const before = versionCount(aid);
    // 두 요청이 같은 latest.version_no(1)를 읽고 각자 v2를 넣으려 한다 — 창은 비원자적이다.
    // 하나는 INSERT가 0행을 바꾸고 409로 접혀야 하고, UNIQUE 예외가 500으로 새면 안 된다.
    const [a, b] = await Promise.all([
      call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection),
      call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const stale = a.status === 409 ? a : b;
    const body = (await stale.json()) as { error: { code: string; details?: { latest_version_no: number } } };
    expect(body.error.code).toBe("base_version_stale");
    expect(body.error.details?.latest_version_no).toBe(2);
    expect(versionCount(aid)).toBe(before + 1);
    expect(correctAuditCount(aid)).toBe(1);
  });
});

describe("변경 기록은 저장된 값을 말한다 (N1·N2)", () => {
  /** 3 권역 기준 매트릭스 — 요청 값과 저장 값이 정규화 반올림에서 갈리는 모양. */
  function baseMatrix3(weights: [number, number, number]): Record<string, unknown> {
    const m = baseMatrix() as Record<string, any>;
    const codes = ["china", "apac_ex_china", "latam"];
    m.regions = codes.map((code, i) => ({
      code,
      label: code,
      weight: weights[i],
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: `note ${code}`,
      valueOrigin: "llm",
    }));
    m.baseline2026 = Object.fromEntries(codes.map((c) => [c, { seg_a: 1, seg_b: 1 }]));
    m.cagrBase = Object.fromEntries(codes.map((c) => [c, { seg_a: 0.05, seg_b: 0.05 }]));
    return m;
  }
  const storedWeight = (m: Record<string, any>, code: string): number =>
    m.regions.find((r: any) => r.code === code).weight;

  test("가중치 편집 하나 — 기록의 to는 요청 값이 아니라 저장 값이다(20 → 51 요청, 50.999 저장)", async () => {
    const aid = seedBase(baseMatrix3([20, 5, 75]));
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "단일 편집",
      changes: [{ kind: "weight", region: "china", to: 51 }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    const rec = m.corrections[0].changes[0];
    const stored = storedWeight(m, "china");
    // 나머지 두 권역을 49로 재정규화하면 합이 100.001이 되고, 다시 정규화한 저장 값은 50.999다.
    expect(stored).toBe(50.999);
    expect(rec).toMatchObject({ kind: "weight", region: "china", from: 20, to: 50.999 });
    expect(rec.to).toBe(stored);
    expect(rec.renormalized).toEqual([
      { region: "apac_ex_china", from: 5, to: 3.063 },
      { region: "latam", from: 75, to: 45.938 },
    ]);
    // changelog·권역 노트도 같은 수를 말한다(요청 값 51이 아니라).
    const body = (await res.json()) as { data: { changelog: string } };
    expect(body.data.changelog).toContain("china 가중치 20 → 50.999");
    expect(m.regions.find((r: any) => r.code === "china").adjustment).toContain("가중치 20 → 50.999");
  });

  test("가중치 편집 둘 — 뒤의 편집이 앞의 편집을 재정규화한 최종 저장 값을 기록한다", async () => {
    const aid = seedBase(baseMatrix3([20, 5, 75]));
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "두 편집",
      changes: [
        { kind: "weight", region: "china", to: 40 },
        { kind: "weight", region: "latam", to: 60 },
      ],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    const [china, latam] = m.corrections[0].changes;
    // 요청 순서의 중간값(중국 40, 라탐 56.25)은 어느 버전에도 없다 — 기록은 저장 값을 적는다.
    expect(china).toMatchObject({ kind: "weight", region: "china", from: 20, to: 36.571 });
    expect(latam).toMatchObject({ kind: "weight", region: "latam", from: 75, to: 60 });
    expect(china.to).toBe(storedWeight(m, "china"));
    expect(latam.to).toBe(storedWeight(m, "latam"));
    // from은 기준 버전에 저장돼 있던 값이다(라탐 75 — 재정규화 중간값 56.25가 아니다).
    expect(latam.from).toBe(75);
    // 재정규화 목록은 편집 대상이 아닌 권역만, 기록에 한 번만 실린다.
    expect(china.renormalized).toEqual([{ region: "apac_ex_china", from: 5, to: 3.429 }]);
    expect(latam.renormalized).toBeUndefined();
    const body = (await res.json()) as { data: { changelog: string } };
    expect(body.data.changelog).toContain("china 가중치 20 → 36.571");
    expect(body.data.changelog).toContain("latam 가중치 75 → 60");
    expect(m.regions.find((r: any) => r.code === "latam").adjustment).toContain("가중치 75 → 60");
  });

  test("나머지 권역이 전부 0 — 남은 권역의 저장 점유율 100을 기록한다(N2)", async () => {
    const aid = seedBase(baseMatrix3([100, 0, 0]));
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "유일 권역",
      changes: [{ kind: "weight", region: "china", to: 40 }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    const rec = m.corrections[0].changes[0];
    // 40은 유일한 양수 가중치라 저장 점유율이 100이다 — 요청 값 40을 적으면 거짓이 된다.
    expect(storedWeight(m, "china")).toBe(100);
    expect(rec).toMatchObject({ kind: "weight", region: "china", from: 100, to: 100 });
    expect(rec.renormalized).toBeUndefined();
  });
});

describe("저장 문면의 수 표기 — 이진 부동소수 잔여를 인용하지 않는다 (수치 검토 2026-12-14)", () => {
  /** 앵커 $12B · 2 권역 50/50 — 12 × 1.2가 정확하지 않은 수를 만드는 기준 매트릭스. */
  function baseMatrixAnchor12(): Record<string, unknown> {
    const m = baseMatrix() as Record<string, any>;
    m.anchor.total = 12;
    m.baseline2026 = { china: { seg_a: 3, seg_b: 3 }, apac_ex_china: { seg_a: 3, seg_b: 3 } };
    return m;
  }

  /** 3 권역 — apac의 기준 가중치가 레거시 페이로드의 잔여를 그대로 지고 있다. */
  function baseMatrixNoisy(): Record<string, unknown> {
    const m = baseMatrix() as Record<string, any>;
    const rows: Array<[string, number]> = [
      ["china", 60],
      ["apac_ex_china", 20.000000000000004],
      ["latam", 19.999999999999996],
    ];
    m.regions = rows.map(([code, weight]) => ({
      code,
      label: code,
      weight,
      mix: { seg_a: 50, seg_b: 50 },
      // 모델 문장은 **보정 전** 수를 인용한다 — 이 문장이 옛 수를 설명한 채 남으면 표가 어긋난다.
      adjustment: code === "apac_ex_china" ? "아시아는 점유율 20%로 본다" : `note ${code}`,
      valueOrigin: "llm",
    }));
    m.baseline2026 = Object.fromEntries(rows.map(([code]) => [code, { seg_a: 1, seg_b: 1 }]));
    m.cagrBase = Object.fromEntries(rows.map(([code]) => [code, { seg_a: 0.05, seg_b: 0.05 }]));
    return m;
  }

  test("앵커 보정 — 저장 값은 요청한 수 그대로, changelog는 14.4 (12 × 1.2)", async () => {
    const aid = seedBase(baseMatrixAnchor12());
    // 화면이 계산한 수를 그대로 보낸 경우 — 소수 잔여가 붙어 있다.
    const raised = 12 * 1.2;
    expect(raised).not.toBe(14.4);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "앵커 상향",
      changes: [{ kind: "anchor", to: raised }],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { changelog: string } };
    const payload = latestPayload(aid);
    // 저장 값은 바뀌지 않는다 — 표기만 걷어낸다.
    expect(payload.matrix.anchor.total).toBe(raised);
    expect(payload.matrix.corrections[0].changes[0]).toMatchObject({ kind: "anchor", from: 12, to: raised });
    // 사람이 읽는 문면에는 잔여가 없다.
    expect(body.data.changelog).toContain("앵커 12 → 14.4");
    expect(body.data.changelog).not.toContain("14.399999999999999");
    const step3 = payload.stepSummaries.find((s: any) => s.step === 3);
    expect(step3.summary).toContain("앵커 12 → 14.4");
    expect(step3.summary).not.toContain("14.399999999999999");
  });

  test("재정규화로 움직인 권역 — 근거 열이 옮긴 수와 이유를 말한다 (수치 검토 F2)", async () => {
    const aid = seedBase(baseMatrixNoisy());
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "중국 실제 점유율이 더 높다",
      changes: [{ kind: "weight", region: "china", to: 40 }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    const apac = m.regions.find((r: any) => r.code === "apac_ex_china");
    const moved = m.corrections[0].changes[0].renormalized.find((x: any) => x.region === "apac_ex_china");
    // 기원은 여전히 모델이다 — 사람이 넣은 수가 아니다(폴백 칩도 그대로).
    expect(apac.valueOrigin).toBe("llm");
    // 모델 문장은 지우지 않되, 옮긴 수와 옮긴 이유를 그 뒤에 붙인다.
    expect(apac.adjustment).toContain("아시아는 점유율 20%로 본다");
    expect(apac.adjustment).toContain(`재정규화로 가중치 20 → ${moved.to} (china 가중치 보정)`);
    // 문면 어디에도 잔여가 남지 않는다.
    expect(apac.adjustment).not.toContain("20.000000000000004");
    expect(apac.adjustment.indexOf("재정규화로")).toBeGreaterThan(apac.adjustment.indexOf("20%로 본다"));
  });
});

describe("감사 행은 버전과 같은 트랜잭션이다 (F1)", () => {
  test("감사 INSERT가 실패하면 버전 행도 남지 않는다", async () => {
    const aid = seedBase();
    const before = versionCount(aid);
    // 한 요청 동안만 감사 테이블 쓰기를 막는다 — 버전 INSERT는 이미 지나갔다.
    db.run(
      "CREATE TRIGGER test_audit_block BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'audit unavailable (test)'); END",
    );
    let failed: unknown = null;
    try {
      await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    } catch (e) {
      failed = e;
    } finally {
      db.run("DROP TRIGGER IF EXISTS test_audit_block");
    }
    // 감사 실패는 요청을 실패시킨다(조용히 성공한 척하지 않는다).
    expect(failed).not.toBeNull();
    // 그리고 버전 행은 롤백됐다 — 감사 없는 버전은 추적 불가능한 쓰기다.
    expect(versionCount(aid)).toBe(before);
    expect(correctAuditCount(aid)).toBe(0);
  });
});

describe("잔여 패스 뒤 저장 셀도 게이트를 통과한다 (수치 판정, design §4.3·§10 편차 2)", () => {
  test("정상 매트릭스는 k·잔여 재정합 뒤에도 거부되지 않는다 — 드리프트/허용치 ≤ n/(n+1) < 1", () => {
    // 보정 경로는 자기가 저장할 값(잔여 패스 **뒤** 셀)을 판정한다. 파이프라인이
    // REGION_SHARE만 잔여 패스 앞 값으로 보는 것과 다른 기준선이지만, 두 기준선의
    // 차이는 허용치보다 작다(드리프트/허용치 ≤ n/(n+1)) — 정상 산출이 거부되지 않는다.
    let seed = 20261213;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let cases = 0;
    let residualShifted = 0;
    for (const n of [2, 3, 4, 5, 6]) {
      for (const s of [2, 3, 4, 5, 6]) {
        for (const anchor of [0.5, 1, 4, 12, 50]) {
          const regionCodes = Array.from({ length: n }, (_, i) => `r${i}`);
          const segCodes = Array.from({ length: s }, (_, i) => `s${i}`);
          const regions = regionCodes.map((code) => {
            const raw = segCodes.map(() => 0.001 + rnd());
            const sum = raw.reduce((a, b) => a + b, 0);
            const mix: Record<string, number> = {};
            segCodes.forEach((seg, i) => {
              mix[seg] = (raw[i] / sum) * 100;
            });
            return { code, weight: 0.01 + rnd() * 10, mix };
          });
          const derived = deriveMatrix({ anchorTotal: anchor, regions, segmentCodes: segCodes });
          if (derived.reconcile.residualUnits > 0) residualShifted++;
          const m = {
            segments: segCodes.map((c) => ({ code: c, label: c })),
            anchor: { total: anchor, sources: [] },
            regions: regions.map((r) => ({
              code: r.code,
              label: r.code,
              weight: derived.structure.storedWeight[r.code],
              mix: derived.structure.storedMix[r.code],
            })),
            baseline2026: derived.baseline2026,
            cagrBase: derived.cagrBase,
          };
          expect(checkMatrixConsistency(m as never)).toEqual([]);
          expect(checkSegmentAxis(m as never)).toEqual([]);
          cases++;
        }
      }
    }
    expect(cases).toBe(125);
    // 회귀가 의미를 가지려면 잔여 패스가 실제로 칸을 옮긴 경우가 있어야 한다.
    expect(residualShifted).toBeGreaterThan(0);
  });
});

describe("미리보기와 저장이 다른 수를 낼 수 없다 (§5.5, F3)", () => {
  test("초안을 고치면 미리보기는 무효가 되고 저장이 닫힌다 — 본문 비교가 상태에 붙어 있다", async () => {
    const { canSaveCorrection } = await import("../../app/web-next/components/stages/market/useSizingCorrection.ts");
    const preview = {
      base_version_no: 1,
      new_version_no: 2,
      anchor: { from: 4, to: 4 },
      regions: [],
      segments: [],
      cells: [],
      summary: {},
      changes: [{ kind: "weight", region: "china", from: 50, to: 60 }],
      consistency: [],
    } as never;
    const base = { ready: true, reason: "사유", changeCount: 1, preview, previewedBody: '{"changes":[1]}' };
    // 미리 본 그 본문 — 저장 가능.
    expect(canSaveCorrection({ ...base, body: '{"changes":[1]}' })).toBe(true);
    // 미리 본 뒤 초안이 바뀐 본문 — 미리보기가 낡았으므로 저장 불가.
    expect(canSaveCorrection({ ...base, body: '{"changes":[1,2]}' })).toBe(false);
    // 미리보기가 버려진 상태·정합 위반·변경 없음도 저장 불가.
    expect(canSaveCorrection({ ...base, body: '{"changes":[1]}', preview: null })).toBe(false);
    expect(
      canSaveCorrection({
        ...base,
        body: '{"changes":[1]}',
        preview: { ...(preview as object), consistency: [{}] } as never,
      }),
    ).toBe(false);
    expect(canSaveCorrection({ ...base, body: '{"changes":[1]}', changeCount: 0 })).toBe(false);

    // 그리고 화면의 모든 초안 변경자는 미리보기를 버린다(상태 없이 확인할 수 있는 유일한 층).
    const src = readFileSync(
      new URL("../../app/web-next/components/stages/market/useSizingCorrection.ts", import.meta.url),
      "utf8",
    );
    for (const fn of ["setAnchor", "setReason", "setWeight", "setMix", "setCellField"]) {
      const at = src.indexOf(`const ${fn} = (`);
      expect(at).toBeGreaterThan(-1);
      expect(src.slice(at, at + 160)).toContain("clearPreview();");
    }
    // 셀 표면의 세 변경자(§5.7 조각 2)는 위 검사를 통과하는 setCellField로 모인다.
    for (const fn of ["setCagr", "setBandDown", "setBandUp"]) {
      const at = src.indexOf(`const ${fn} = (`);
      expect(at).toBeGreaterThan(-1);
      expect(src.slice(at, at + 160)).toContain("setCellField(");
    }
  });
});

describe("두 번째 보정 — 누적 기록 (§5.4)", () => {
  test("직전 버전의 corrections를 이어받아 seq가 2가 되고 버전 이력이 남는다", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", weightCorrection);
    const second = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "믹스 보정",
      changes: [{ kind: "mix", region: "china", segment: "seg_a", to: 70 }],
    });
    expect(second.status).toBe(201);
    const m = latestPayload(aid).matrix;
    expect(m.corrections).toHaveLength(2);
    expect(m.corrections.map((c: any) => c.seq)).toEqual([1, 2]);
    expect(m.corrections[0].changes[0]).toMatchObject({ kind: "weight", region: "china", from: 50, to: 60 });
    expect(m.corrections[1].changes[0]).toMatchObject({
      kind: "mix",
      region: "china",
      segment: "seg_a",
      from: 50,
      to: 70,
    });
    // 같은 권역의 나머지 세그먼트는 비례 재정규화된다(50 → 30).
    expect(m.regions.find((r: any) => r.code === "china").mix.seg_b).toBe(30);
    // 믹스 변경은 그 권역 셀만 재유도한다(4-3) — 다른 권역 셀은 불변.
    expect(m.baseline2026.apac_ex_china).toEqual({ seg_a: 0.8, seg_b: 0.8 });
  });
});

// ── 조각 2 — 셀별 CAGR·밴드 오버라이드 (§5.7, §4.7) ──────────────────────────
describe("셀별 CAGR 편집 — 보정 경로가 받는다 (§5.2·§5.7 조각 2, 4-4)", () => {
  test("CAGR 하나만 바꾸면 셀은 그대로이고 파생 수치(바텀업·2030 규모)가 다시 계산된다", async () => {
    const aid = seedBase();
    const before = latestPayload(aid);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "중국 건설 세그먼트 성장률 리서치 반영",
      changes: [{ kind: "cagr", region: "china", segment: "seg_a", to: 0.08 }],
    });
    expect(res.status).toBe(201);
    const after = latestPayload(aid);
    // 입력만 바뀐다 — 2026 셀·가중치·믹스는 불변(결정 1: 셀은 앵커·가중치·믹스에서 유도).
    expect(after.matrix.cagrBase.china.seg_a).toBe(0.08);
    expect(after.matrix.baseline2026).toEqual(before.matrix.baseline2026);
    // 파생 수치는 전체 재계산된다(§5.3a) — 기준 버전 값과 다르다.
    expect(after.matrix.consistency.bottomUpCagr).not.toBe(before.matrix.consistency.bottomUpCagr);
    const expected = toCagrPct(
      rollupCagr(
        after.matrix.anchor.total,
        after.matrix.baseline2026,
        after.matrix.cagrBase,
        ["china", "apac_ex_china"],
        ["seg_a", "seg_b"],
      ),
    );
    expect(after.matrix.consistency.bottomUpCagr).toBe(expected);
    // 변경 기록은 전 → 후를 적는다.
    expect(after.matrix.corrections[0].changes[0]).toMatchObject({
      kind: "cagr",
      region: "china",
      segment: "seg_a",
      from: 0.05,
      to: 0.08,
    });
    // 셀 값은 그대로지만 기원은 사람이 넣은 값이다(§5.6 — 수치를 넣은 권역).
    expect(after.matrix.regions.find((r: any) => r.code === "china").valueOrigin).toBe("user");
  });

  test("미리보기는 CAGR의 전 → 후를 함께 보여준다 — 저장 전에 그 수를 볼 수 있다", async () => {
    const aid = seedBase();
    const res = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", {
      base_version_no: 1,
      reason: "성장률 가정 조정",
      changes: [{ kind: "cagr", region: "china", segment: "seg_a", to: 0.08 }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { cells: any[] } };
    const cell = body.data.cells.find((c) => c.region === "china" && c.segment === "seg_a");
    expect(cell).toMatchObject({ cagr: 0.08, cagrFrom: 0.05 });
    expect(versionCount(aid)).toBe(1); // 미리보기는 쓰지 않는다
  });
});

describe("밴드 오버라이드 — 거부이지 고정이 아니다 (§4.7, 5-13·5-14)", () => {
  test("5-14 음성 대조 — 0 ≤ down ≤ c ≤ up ≤ 0.25인 오버라이드는 저장되고 기록에 남는다", async () => {
    const aid = seedBase();
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "건설 세그먼트 변동성이 리서치와 다르다",
      changes: [{ kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.12 }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    expect(m.bandOverrides["china|seg_a"]).toEqual({
      down: 0.02,
      up: 0.12,
      reason: "건설 세그먼트 변동성이 리서치와 다르다",
    });
    // 기록은 두 경계의 앞뒤를 함께 진다(기본 밴드 0.025–0.0775 → 0.02–0.12).
    expect(m.corrections[0].changes[0]).toMatchObject({
      kind: "band",
      region: "china",
      segment: "seg_a",
      from: 0.025,
      to: 0.02,
      band: {
        from: { down: 0.025, up: 0.0775 },
        to: { down: 0.02, up: 0.12 },
        fromOverride: false,
      },
    });
    // 밴드는 셀 값의 기원이 아니다 — 폴백 칩이 사라지지 않는다(§4.7).
    expect(m.regions.find((r: any) => r.code === "china").valueOrigin).toBe("llm");
    // 밴드가 셀 값·성장률을 바꾸지 않는다.
    expect(m.cagrBase.china.seg_a).toBe(0.05);
    expect(m.baseline2026.china.seg_a).toBe(1);
  });

  test("5-13 음성·양성 — 범위 밖 오버라이드는 고정 없이 거부되고 위반이 구체적으로 실린다", async () => {
    const cases: Array<{ change: Record<string, unknown>; code: string }> = [
      { change: { down: -0.02, up: 0.12 }, code: "BAND_RANGE" },
      { change: { down: 0.02, up: 0.31 }, code: "BAND_RANGE" },
      { change: { down: 0.09, up: 0.12 }, code: "BAND_ORDER" }, // down > c
      { change: { down: 0.01, up: 0.03 }, code: "BAND_ORDER" }, // up < c
    ];
    for (const { change, code } of cases) {
      const aid = seedBase();
      const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
        base_version_no: 1,
        reason: "범위 위반 확인",
        changes: [{ kind: "band", region: "china", segment: "seg_a", ...change }],
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as {
        error: { code: string; details?: { violations?: Array<Record<string, unknown>> } };
      };
      expect(body.error.code).toBe("band_override_rejected");
      const violations = body.error.details?.violations ?? [];
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0]).toMatchObject({ code, region: "china", segment: "seg_a" });
      // 위반 문면은 숫자를 담는다 — 사람이 무엇이 얼마나 어긋났는지 안다.
      expect(String(violations[0].detail)).toContain("china/seg_a");
      // 쓰기가 없다: 버전 0개 추가, 감사 행 없음.
      expect(versionCount(aid)).toBe(1);
      expect(correctAuditCount(aid)).toBe(0);
      // 미리보기도 같은 판정을 한다(§5.5 규칙 2 — 미리보기와 저장이 다를 수 없다).
      const preview = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", {
        base_version_no: 1,
        reason: "범위 위반 확인",
        changes: [{ kind: "band", region: "china", segment: "seg_a", ...change }],
      });
      expect(preview.status).toBe(400);
    }
  });

  test("밴드와 CAGR을 함께 보정하면 밴드는 보정 **후** CAGR에 대고 판정된다", async () => {
    const aid = seedBase();
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "성장률과 변동 폭을 함께 조정",
      changes: [
        { kind: "cagr", region: "china", segment: "seg_a", to: 0.1 },
        { kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.18 },
      ],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    expect(m.cagrBase.china.seg_a).toBe(0.1);
    expect(m.bandOverrides["china|seg_a"]).toMatchObject({ down: 0.02, up: 0.18 });
    // 요청 순서가 판정을 바꾸지 않는다 — 같은 두 값을 뒤집어 보내도 같은 결과다.
    const aid2 = seedBase();
    const res2 = await call(`/api/market-overview/analyses/${aid2}/corrections`, "POST", {
      base_version_no: 1,
      reason: "성장률과 변동 폭을 함께 조정",
      changes: [
        { kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.18 },
        { kind: "cagr", region: "china", segment: "seg_a", to: 0.1 },
      ],
    });
    expect(res2.status).toBe(201);
    const m2 = latestPayload(aid2).matrix;
    expect(m2.bandOverrides["china|seg_a"]).toMatchObject({ down: 0.02, up: 0.18 });
    expect(m2.cagrBase.china.seg_a).toBe(0.1);
  });

  test("CAGR만 바꿔 기존 밴드가 성립하지 않게 되면 거부한다 — 밴드 변경을 함께 보내라는 뜻이다", async () => {
    const aid = seedBase();
    const first = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "밴드 먼저",
      changes: [{ kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.06 }],
    });
    expect(first.status).toBe(201);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "성장률만 올린다",
      changes: [{ kind: "cagr", region: "china", segment: "seg_a", to: 0.1 }],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; details?: { violations?: any[] } } };
    expect(body.error.code).toBe("band_override_rejected");
    expect(body.error.details?.violations?.[0]).toMatchObject({
      code: "BAND_ORDER",
      region: "china",
      segment: "seg_a",
    });
    expect(String(body.error.details?.violations?.[0].detail)).toContain("send the band change with this correction");
    expect(versionCount(aid)).toBe(2); // 거부된 요청은 버전을 만들지 않는다
    // 이어받은 오버라이드는 보정 버전에도 그대로 있다(입력이 아니면 손대지 않는다).
    expect(latestPayload(aid).matrix.bandOverrides["china|seg_a"]).toMatchObject({ down: 0.02, up: 0.06 });
  });

  test("밴드 편집은 changelog·권역 노트에 두 경계로 남고, 기존 오버라이드의 변경도 기록된다", async () => {
    const aid = seedBase();
    await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "1차 밴드",
      changes: [{ kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.12 }],
    });
    const second = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "변동 폭 확대",
      changes: [{ kind: "band", region: "china", segment: "seg_a", down: 0.01, up: 0.2 }],
    });
    expect(second.status).toBe(201);
    const body = (await second.json()) as { data: { changelog: string } };
    expect(body.data.changelog).toContain("밴드");
    expect(body.data.changelog).toContain("0.02~0.12 → 0.01~0.2");
    const m = latestPayload(aid).matrix;
    // 두 번째 기록은 오버라이드에서 오버라이드로 — fromOverride가 참이다.
    expect(m.corrections[1].changes[0]).toMatchObject({
      kind: "band",
      from: 0.02,
      to: 0.01,
      band: { from: { down: 0.02, up: 0.12 }, to: { down: 0.01, up: 0.2 }, fromOverride: true },
    });
    expect(m.regions.find((r: any) => r.code === "china").adjustment).toContain("밴드 seg_a");
  });
});

describe("밴드 오버라이드 제거 — 값이 아니라 변경 종류다 (§10.8, DEC-20261214-02)", () => {
  const SET = (aid: string, base: number, down: number, up: number) =>
    call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: base,
      reason: "밴드 먼저",
      changes: [{ kind: "band", region: "china", segment: "seg_a", down, up }],
    });

  test("set 다음 remove는 모델의 밴드를 되살리고, 기록은 from과 removed로 남는다(to 없음)", async () => {
    const aid = seedBase();
    expect((await SET(aid, 1, 0.02, 0.12)).status).toBe(201);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "리서치와 다르지 않아 되돌린다",
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    // 오버라이드가 하나뿐이었으므로 컨테이너 키 자체가 사라진다.
    expect(m.bandOverrides).toBeUndefined();
    // 유효 밴드는 다시 **모델이 유도한** 기본 밴드(0.5c–1.55c)다.
    const restored = bandFor(m as unknown as SizingMatrixArg, "china", "seg_a");
    expect(restored.base).toBe(0.05);
    expect(restored.down).toBeCloseTo(0.025, 10);
    expect(restored.up).toBeCloseTo(0.0775, 10);
    const change = m.corrections[1].changes[0];
    expect(change).toMatchObject({
      kind: "band_remove",
      region: "china",
      segment: "seg_a",
      from: 0.02,
      removed: true,
      band: { from: { down: 0.02, up: 0.12 }, to: null, fromOverride: true },
    });
    // 지어낸 `to`가 없다 — 제거는 값 변경이 아니다.
    expect("to" in change).toBe(false);
    // 셀 값·성장률·믹스·가중치는 손대지 않는다(밴드는 값의 기원이 아니다).
    expect(m.cagrBase.china.seg_a).toBe(0.05);
    expect(m.baseline2026.china.seg_a).toBe(1);
    expect(m.regions.find((r: any) => r.code === "china").weight).toBe(50);
    expect(m.regions.find((r: any) => r.code === "china").mix).toEqual({ seg_a: 50, seg_b: 50 });
    // 기원도 그대로 — 제거는 사람이 넣은 수치가 아니다(§4.7, §5.6).
    expect(m.regions.find((r: any) => r.code === "china").valueOrigin).toBe("llm");
    // changelog·권역 노트는 제거를 제거라고 적는다(화살표·뒤 숫자 없음).
    const body = (await res.json()) as { data: { changelog: string } };
    expect(body.data.changelog).toContain("밴드 제거");
    expect(body.data.changelog).toContain("0.02~0.12");
    expect(body.data.changelog).not.toContain("0.02~0.12 →");
    expect(m.regions.find((r: any) => r.code === "china").adjustment).toContain("밴드 제거 seg_a");
    // 쓰기는 새 버전 하나 + 감사 한 행이다.
    expect(versionCount(aid)).toBe(3);
    expect(correctAuditCount(aid)).toBe(2);
  });

  test("없는 오버라이드의 제거는 400이고 아무것도 쓰지 않는다 — 조용한 무변경을 기록하지 않는다", async () => {
    const aid = seedBase();
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "지울 것이 있다고 본다",
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("band_override_missing");
    expect(versionCount(aid)).toBe(1);
    expect(correctAuditCount(aid)).toBe(0);
    // 미리보기도 같은 거부다(§5.5 규칙 2 — 화면이 저장 전에 같은 답을 본다).
    const preview = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", {
      base_version_no: 1,
      reason: "지울 것이 있다고 본다",
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(preview.status).toBe(400);
    expect(((await preview.json()) as { error: { code: string } }).error.code).toBe("band_override_missing");
  });

  test("유효·무효가 섞인 요청은 통째로 거부된다 — 반쪽 저장 없음", async () => {
    const aid = seedBase();
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "한 칸은 유효, 한 칸은 지울 것이 없다",
      changes: [
        { kind: "band", region: "china", segment: "seg_b", down: 0.02, up: 0.12 },
        { kind: "band_remove", region: "apac_ex_china", segment: "seg_a" },
      ],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("band_override_missing");
    const m = latestPayload(aid).matrix;
    // 유효했던 쪽도 저장되지 않았다 — 요청 단위의 원자성.
    expect(m.bandOverrides).toBeUndefined();
    expect(versionCount(aid)).toBe(1);
    expect(correctAuditCount(aid)).toBe(0);
  });

  test("같은 칸의 set과 remove는 400 conflicting_change다 — 어느 쪽이 이겼는지 기록이 말할 수 없다", async () => {
    const aid = seedBase();
    expect((await SET(aid, 1, 0.02, 0.12)).status).toBe(201);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "둘 다 보낸다",
      changes: [
        { kind: "band", region: "china", segment: "seg_a", down: 0.01, up: 0.2 },
        { kind: "band_remove", region: "china", segment: "seg_a" },
      ],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("conflicting_change");
    // 앞 버전 상태 그대로 — 오버라이드는 살아 있다.
    expect(latestPayload(aid).matrix.bandOverrides["china|seg_a"]).toMatchObject({ down: 0.02, up: 0.12 });
    expect(versionCount(aid)).toBe(2);
  });

  test("제거에 값을 실어 보내면 400 invalid_change다 — 값 없는 변경이다", async () => {
    const aid = seedBase();
    expect((await SET(aid, 1, 0.02, 0.12)).status).toBe(201);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "값을 함께 보낸다",
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a", down: 0.02, up: 0.12 }],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_change");
    expect(versionCount(aid)).toBe(2);
  });

  test("미리보기는 제거된 칸을 유도 밴드로 보이고, 그 미리보기가 곧 저장 상태다", async () => {
    const aid = seedBase();
    expect((await SET(aid, 1, 0.02, 0.12)).status).toBe(201);
    const body = { base_version_no: 2, reason: "되돌린다" };
    const preview = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", {
      ...body,
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(preview.status).toBe(200);
    const p = (await preview.json()) as {
      data: { cells: any[]; changes: any[] };
    };
    const cell = p.data.cells.find((c) => c.region === "china" && c.segment === "seg_a");
    // 앞 = 저장돼 있던 오버라이드, 뒤 = null(오버라이드 없음 = 유도 밴드).
    expect(cell.band).toEqual({ from: { down: 0.02, up: 0.12 }, to: null });
    // 변경 목록은 제거라고 말한다(밴드 set이 아니다).
    expect(p.data.changes.map((c) => c.kind)).toEqual(["band_remove"]);
    expect(versionCount(aid)).toBe(2); // 미리보기는 쓰지 않는다
    const saved = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      ...body,
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(saved.status).toBe(201);
    // 미리보기와 저장이 같은 수를 낸다 — 저장된 매트릭스의 유효 밴드가 미리보기의 "뒤"다.
    const m = latestPayload(aid).matrix;
    expect(m.bandOverrides).toBeUndefined();
    expect(bandFor(m as unknown as SizingMatrixArg, "china", "seg_a").up).toBeCloseTo(0.0775, 10);
  });

  test("제거는 다른 칸의 오버라이드를 건드리지 않고, 오버라이드가 여럿이면 남은 것이 기록된다", async () => {
    const aid = seedBase();
    await SET(aid, 1, 0.02, 0.12);
    const second = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 2,
      reason: "다른 칸도 오버라이드",
      changes: [{ kind: "band", region: "apac_ex_china", segment: "seg_b", down: 0.03, up: 0.09 }],
    });
    expect(second.status).toBe(201);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 3,
      reason: "중국만 되돌린다",
      changes: [{ kind: "band_remove", region: "china", segment: "seg_a" }],
    });
    expect(res.status).toBe(201);
    const m = latestPayload(aid).matrix;
    expect(m.bandOverrides["china|seg_a"]).toBeUndefined();
    expect(m.bandOverrides["apac_ex_china|seg_b"]).toMatchObject({ down: 0.03, up: 0.09 });
  });
});
