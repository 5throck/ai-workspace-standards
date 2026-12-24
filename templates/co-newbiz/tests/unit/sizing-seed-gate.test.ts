/**
 * Seed-route consistency gate + read-time legacy warnings (design
 * 2026-12-12-s1-consistency, 결정 3 §4.3/§4.4.1 and the non-blocking legacy
 * warning §4.5):
 *  - structural violations stay the existing 400 badRequest (3-18);
 *  - numeric-consistency violations are refused 422 matrix_inconsistent with
 *    the violation list, no version row and no audit row (3-16/3-17);
 *  - a consistent seed still lands 201 (3-15 positive);
 *  - the analyses GET exposes `legacyWarnings` per version (allocation checks
 *    1-4 only) computed at read time — the data behind the frontend's
 *    non-blocking legacy banner. CAGR/finiteness are excluded (§4.5).
 * The LLM is never configured and the pipeline never runs here.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-sizing-seed-gate.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
// 결정 2 — stray pipeline runs are impossible here anyway; blank the LLM env so a
// spawn (defense-in-depth path) would fail closed rather than synthesize.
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

const NOW = new Date().toISOString();
let cookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: "seed-analyst",
    role: "analyst",
    password: testPassword("seed-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "seed-analyst", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "seed-analyst", password: testPassword("seed-analyst-123") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
});

afterAll(() => {
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, method: string, body?: unknown) =>
  nextRequest(path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });

function seedAnalysis(nameKo: string): string {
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
}

const versionCount = (aid: string): number =>
  (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c;

/** 2 권역 × 2 세그먼트, 앵커 $4B — 결정 3 점검을 정확히 통과하는 최소 정합 매트릭스. */
const consistentMatrix = (): Record<string, unknown> => ({
  industryLabel: "seed-gate",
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
    sources: [{ label: "시드 소스", estimate: 4, status: "consensus", note: "테스트 고정 앵커" }],
    total: 4,
  },
  regions: [
    { code: "china", label: "중국", weight: 50, mix: { seg_a: 50, seg_b: 50 }, adjustment: "시드 배분" },
    {
      code: "apac_ex_china",
      label: "아시아(중국 제외)",
      weight: 50,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "시드 배분",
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
  chainGrade: { grade: "C", statisticalHops: 0, note: "시드 매트릭스" },
  chainDirection: { position: "midstream", note: "시드", relatedIndustries: [] },
  qualitative: { opportunityFactors: ["시드 기회 요인"], riskFactors: ["시드 위험 요인"] },
  consistency: { bottomUpCagr: 5, topDownCagr: 0, tolerance: "시드" },
  crossValidation: [],
  limitations: [],
});

const seedAuditCount = (aid: string): number =>
  (
    db
      .query("SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.seed' AND target LIKE ?")
      .get(`${aid}%`) as { c: number }
  ).c;

describe("seed — 결정 3 저장 전 정합 점검 (design §4.3·§4.4.1)", () => {
  test("3-15 — 정합 시드는 201로 등록되고 감사 행이 남는다", async () => {
    const aid = seedAnalysis("정합 시드 산업");
    const res = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", consistentMatrix());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { version_no: number } };
    expect(body.data.version_no).toBe(1);
    expect(versionCount(aid)).toBe(1);
    expect(seedAuditCount(aid)).toBe(1);
  });

  test("3-16 — 셀 합계가 앵커와 다른 시드는 422 matrix_inconsistent + 위반 목록, 쓰기 없음(3-17 계약)", async () => {
    const aid = seedAnalysis("셀 합계 위반 시드 산업");
    const m = consistentMatrix() as {
      baseline2026: Record<string, Record<string, number>>;
    };
    m.baseline2026.china.seg_a = 1.5; // 셀 합 4.5 ≠ 앵커 4
    const res = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", m);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      error: {
        code: string;
        message: string;
        details?: {
          violations: Array<{ code: string; region?: string; segment?: string; detail: string }>;
          anchor_total: number;
          cell_total: number;
          tolerances: Record<string, number>;
          remedy: string;
        };
      };
    };
    expect(body.error.code).toBe("matrix_inconsistent");
    expect(body.error.message).toContain("매트릭스가 정합하지 않아 등록하지 않았습니다");
    const d = body.error.details;
    if (!d) throw new Error("422 response must carry details.violations");
    // 무엇이(코드) 어디서(권역·세그먼트) 얼마나(숫자 문장) — 사람이 고칠 수 있는 응답.
    expect(d.violations.some((v) => v.code === "CELL_SUM" && v.detail.includes("4.5"))).toBe(true);
    expect(d.anchor_total).toBe(4);
    expect(d.cell_total).toBe(4.5);
    // 허용 오차는 실제 n·s에서 계산된다(2 권역 × 2 세그먼트).
    expect(d.tolerances).toEqual({ weight_sum: 0.001, mix_sum: 0.001, cell_sum: 0.002 });
    expect(d.remedy).toContain("앵커");
    // 부작용 없음 — 버전·감사 행 모두 없다. 재제출하면 같은 version_no를 받는다.
    expect(versionCount(aid)).toBe(0);
    expect(seedAuditCount(aid)).toBe(0);
  });

  test("422 위반 목록 기계 계약 — 축 위반은 SEGMENT_AXIS로 태깅되고 기존 코드 위반은 코드를 유지한다", async () => {
    const aid = seedAnalysis("축 위반 시드 산업");
    const m = consistentMatrix() as {
      baseline2026: Record<string, Record<string, number>>;
    };
    // 축 밖 권역 키(기계 소비자가 code 없이는 undefined를 받던 사례) + 셀 합 위반을
    // 한 응답에 섞어, 두 종류가 같은 violations[] 배열에서 공존함을 본다.
    m.baseline2026.us = { seg_a: 0.5, seg_b: 0.5 }; // 축 밖 권역 키 → SEGMENT_AXIS
    m.baseline2026.china.seg_a = 1.5; // 셀 합 4.5 ≠ 앵커 4 → CELL_SUM 유지
    const res = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", m);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      error: { details?: { violations: Array<{ code: string; region?: string; segment?: string; detail: string }> } };
    };
    const violations = body.error.details?.violations ?? [];
    // 축 위반에는 code가 태깅된다(파이프라인 stepSummaries 접두어와 같은 식별자).
    expect(violations.some((v) => v.code === "SEGMENT_AXIS" && v.region === "us")).toBe(true);
    // 기존 코드 위반은 코드를 유지한다.
    expect(violations.some((v) => v.code === "CELL_SUM" && v.detail.includes("4.5"))).toBe(true);
    // 기계 소비자 계약 — violations[]의 모든 항목이 비어 있지 않은 code를 가진다.
    expect(violations.every((v) => typeof v.code === "string" && v.code.length > 0)).toBe(true);
    expect(versionCount(aid)).toBe(0);
  });

  test("3-7형 레거시 결함 — 합계는 맞지만 점유율이 어긋난 시드도 REGION_SHARE로 거부된다", async () => {
    const aid = seedAnalysis("점유율 어긋난 시드 산업");
    const m = consistentMatrix() as {
      baseline2026: Record<string, Record<string, number>>;
    };
    // china → apac으로 셀 0.04B(1%p) 이전 — 전체 합계는 앵커와 같다.
    m.baseline2026.china.seg_a = 0.96;
    m.baseline2026.apac_ex_china.seg_a = 1.04;
    const res = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", m);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      error: { details?: { violations: Array<{ code: string; region?: string; detail: string }> } };
    };
    const violations = body.error.details?.violations ?? [];
    expect(violations.some((v) => v.code === "REGION_SHARE" && v.region === "china")).toBe(true);
    expect(violations.some((v) => v.code === "REGION_SHARE" && v.region === "apac_ex_china")).toBe(true);
    expect(violations.some((v) => v.code === "CELL_SUM")).toBe(false);
    expect(versionCount(aid)).toBe(0);
  });

  test("3-18 — 구조 위반은 기존 400(invalid_matrix) 그대로 — 결정 3은 수치 정합만 추가했다", async () => {
    const aid = seedAnalysis("구조 위반 시드 산업");
    const res = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", { hello: 1 });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("invalid_matrix");
    expect(versionCount(aid)).toBe(0);
  });
});

describe("analyses GET — 레거시 저장 매트릭스 경고 데이터 (design §4.5, 차단 없음)", () => {
  test("정합 버전은 legacyWarnings가 비고, 결정 3 이전 형태의 어긋난 버전은 점유율 경고가 실린다", async () => {
    // (a) 음성 — 정합 시드 버전: 경고 없음.
    const okAid = seedAnalysis("레거시 경고 음성 산업");
    expect((await call(`/api/market-overview/analyses/${okAid}/seed`, "POST", consistentMatrix())).status).toBe(201);
    const okGet = await call(`/api/market-overview/analyses/${okAid}`, "GET");
    const okBody = (await okGet.json()) as {
      data: { versions: Array<{ legacyWarnings: Array<{ code: string }> }> };
    };
    expect(okBody.data.versions[0].legacyWarnings).toEqual([]);

    // (b) 양성 — 결정 3 이전 세계의 저장 매트릭스(직접 INSERT): 셀이 가중치와 무관하게
    // 따로 저장된 레거시 형태. 차단 없이 읽힌다(페이지는 정상) — 경고 데이터만 실린다.
    const legacyAid = seedAnalysis("레거시 경고 양성 산업");
    const legacy = consistentMatrix() as {
      industryLabel: string;
      anchor: { total: number };
      baseline2026: Record<string, Record<string, number>>;
    };
    legacy.industryLabel = "legacy-seed-gate";
    legacy.baseline2026.china.seg_a = 0.96;
    legacy.baseline2026.apac_ex_china.seg_a = 1.04;
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [
        ulid(),
        legacyAid,
        1,
        JSON.stringify({ methodology: "systematic-market-sizing v1.2", matrix: legacy, stepSummaries: [] }),
        "test",
        NOW,
      ],
    );
    db.run("UPDATE market_sizing_analysis SET status = 'completed', completed_at = ? WHERE id = ?", [NOW, legacyAid]);
    const get = await call(`/api/market-overview/analyses/${legacyAid}`, "GET");
    expect(get.status).toBe(200);
    const body = (await get.json()) as {
      data: {
        versions: Array<{ legacyWarnings: Array<{ code: string; region?: string; detail: string }> }>;
      };
    };
    const warnings = body.data.versions[0].legacyWarnings;
    expect(warnings.some((w) => w.code === "REGION_SHARE" && w.region === "china")).toBe(true);
    expect(warnings.some((w) => w.code === "REGION_SHARE" && w.region === "apac_ex_china")).toBe(true);
    // §4.5 — 점유율 정합 4항만 본다: CAGR 범위·유한성은 경고 대상에서 뺀다.
    expect(warnings.every((w) => ["WEIGHT_SUM", "MIX_SUM", "CELL_SUM", "REGION_SHARE"].includes(w.code))).toBe(true);
  });

  test("손상된 버전 페이로드는 GET 500 대신 200 + legacyWarnings 빈 배열(QA LOW-1)", async () => {
    const corruptAid = seedAnalysis("손상 페이로드 산업");
    // (a) regions:[null] — 레코드가 아닌 권역 항목은 점검 전에 떨어뜨린다.
    // 남는 잘록힌 권역이 없으므로 계산 결과도 빈 배열(선택: 계산된 부분집합 대신
    // 이 파일의 가드는 "남은 권역이 있으면 그 위에서만 계산"을 구현한다).
    const corruptRegions = consistentMatrix();
    delete (corruptRegions as { regions?: unknown }).regions;
    (corruptRegions as { regions: unknown }).regions = [null];
    // (b) segments:"x" — 배열이 아닌 segments는 가드에서 빈 배열로 귀결한다.
    const corruptSegments = consistentMatrix() as { segments: unknown };
    corruptSegments.segments = "x";
    const corruptPayloads = [corruptRegions, corruptSegments];
    for (const [i, matrix] of corruptPayloads.entries()) {
      db.run(
        "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
        [
          ulid(),
          corruptAid,
          i + 1,
          JSON.stringify({ methodology: "corrupt-fixture", matrix, stepSummaries: [] }),
          "test",
          NOW,
        ],
      );
    }
    const res = await call(`/api/market-overview/analyses/${corruptAid}`, "GET");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { versions: Array<{ version_no: number; legacyWarnings: unknown[] }> };
    };
    const byVersion = new Map(body.data.versions.map((v) => [v.version_no, v.legacyWarnings]));
    expect(byVersion.get(1)).toEqual([]);
    expect(byVersion.get(2)).toEqual([]);
  });
});
