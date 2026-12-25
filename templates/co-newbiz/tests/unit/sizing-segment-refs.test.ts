/**
 * Segment references (design 2026-12-12-s1-consistency-design §6.4 (나)·§6.5,
 * 결정 5 조각 1 ⑥; tests §8.5 5-4/5-5/5-6; write gate §6.4 · §9.2 item 1).
 *
 * Two halves of ONE predicate — stored segment codes ⊆ the pinned version's
 * axis (`checkSegmentReferences`):
 *
 *  - WRITE gate (the deferred slice, §9.2 item 1): a segment code the pinned S1
 *    version does not define is a 400 `invalid_request` naming the code and the
 *    axis, on BOTH write paths that store a segment code
 *    (`target_scope_segment.code`, `entry_market_step.segment_tags_json`).
 *    A code that is already stored is NOT graced: re-saving a chain/target
 *    scope that still carries the stale code is refused until the person picks
 *    an axis code — the read notice says so.
 *  - READ notice (§6.4 (나)): a row saved BEFORE the gate keeps reading, and
 *    the entry-market-derivation GET still reports the stale code with the
 *    pinned version and the earlier version it was last valid in (auto-link
 *    moved the opportunity to a newer version whose axis renamed the code).
 *    The gate never rewrites, never blocks a read, never silently drops.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-sizing-segment-refs.sqlite");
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
const { checkSegmentReferences, SEGMENTS } = await import("../../app/web-next/lib/market-sizing.ts");
const { readSizingSegmentAxis } = await import("../../app/web-next/lib/sizing-payload.ts");
const { writeTargetScope, readTargetScope } = await import("../../db/repositories/entry-market.repository.ts");

const NOW = new Date().toISOString();
let cookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: "segref-analyst",
    role: "analyst",
    password: testPassword("segref-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "segref-analyst", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "segref-analyst", password: testPassword("segref-analyst-123") }),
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
  nextRequest(path, {
    method,
    headers: { cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const AXIS = [
  { code: "seg_a", label: "세그먼트A" },
  { code: "seg_b", label: "세그먼트B" },
];

/** One industry + one completed analysis + one version carrying `payload` +
 *  one opportunity PINNED to it. */
function seedPinnedOpportunity(payload: unknown): { oppId: string; analysisId: string; versionId: string } {
  const indId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    indId,
    "세그먼트참조산업",
    "segment-ref-industry",
    NOW,
  ]);
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [aid, indId, "completed", "test", NOW, NOW],
  );
  const vid = ulid();
  const obj = payload as { matrix?: Record<string, unknown> };
  if (obj && typeof obj === "object" && obj.matrix && typeof obj.matrix === "object") {
    if (!("primarySource" in obj.matrix)) {
      obj.matrix.primarySource = {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: 4, year: 2026, sourceType: "generic_web" },
      };
    }
  }
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    [vid, aid, 1, JSON.stringify(obj), "v1", "test", NOW],
  );
  const oppId = ulid();
  db.run(
    `INSERT INTO opportunity (id, name, created_by, created_at, sizing_analysis_id, sizing_version_id)
     VALUES (?,?,?,?,?,?)`,
    [oppId, "세그먼트 참조 기회", "test", NOW, aid, vid],
  );
  return { oppId, analysisId: aid, versionId: vid };
}

/** The pipeline's real payload shape: {matrix: {segments, regions, …}}. */
function matrixPayload(segments: Array<{ code: string; label: string }>): unknown {
  return {
    methodology: "systematic-market-sizing v1.3.0",
    matrix: {
      provenance: "llm-estimate",
      primarySource: {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: 4, year: 2026, sourceType: "generic_web" },
      },
      segments,
      anchor: { total: 4, sources: [] },
      regions: [
        {
          code: "china",
          label: "중국",
          weight: 50,
          mix: Object.fromEntries(segments.map((s) => [s.code, 50])),
          valueOrigin: "llm",
        },
        {
          code: "apac_ex_china",
          label: "아시아(중국 제외)",
          weight: 50,
          mix: Object.fromEntries(segments.map((s) => [s.code, 50])),
          valueOrigin: "llm",
        },
      ],
      baseline2026: Object.fromEntries(
        ["china", "apac_ex_china"].map((r) => [r, Object.fromEntries(segments.map((s) => [s.code, 1]))]),
      ),
      cagrBase: Object.fromEntries(
        ["china", "apac_ex_china"].map((r) => [r, Object.fromEntries(segments.map((s) => [s.code, 0.05]))]),
      ),
      consistency: { bottomUpCagr: 5 },
    },
    stepSummaries: [{ step: 3, summary: "3단계", source: "llm", pendingInputs: [] }],
    scope: {
      regions: ["china", "apac_ex_china"],
      segments: segments.map((s) => s.code),
      unit_basis: "usd_b_year",
    },
  };
}

/** v1 축: legacy_seg / seg_a. v2 축: seg_a / seg_b (재분석이 코드 이름을 바꿨다). */
function seedVersionMove(): { oppId: string; analysisId: string } {
  const indId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    indId,
    "세그먼트참조산업",
    "segment-ref-industry",
    NOW,
  ]);
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [aid, indId, "completed", "test", NOW, NOW],
  );
  const versions = [
    { no: 1, segments: [{ code: "legacy_seg", label: "옛 세그먼트" }, ...AXIS] },
    { no: 2, segments: AXIS },
  ];
  let v2Id = "";
  for (const v of versions) {
    const vid = ulid();
    if (v.no === 2) v2Id = vid;
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
      [vid, aid, v.no, JSON.stringify(matrixPayload(v.segments)), `v${v.no}`, "test", NOW],
    );
  }
  const oppId = ulid();
  db.run(
    `INSERT INTO opportunity (id, name, created_by, created_at, sizing_analysis_id, sizing_version_id)
     VALUES (?,?,?,?,?,?)`,
    [oppId, "세그먼트 참조 기회", "test", NOW, aid, v2Id],
  );
  return { oppId, analysisId: aid };
}

describe("checkSegmentReferences — 순수 점검 (§6.4 (나))", () => {
  test("축에 없는 코드만 위반으로 보고한다 — 저장을 막지 않는 형제 점검", () => {
    const stale = checkSegmentReferences(["seg_a", "construction"], AXIS);
    expect(stale).toHaveLength(1);
    expect(stale[0].code).toBe("construction");
  });

  test("5-6 음성 대조: 모든 코드가 축에 있으면 위반 없음", () => {
    expect(checkSegmentReferences(["seg_a", "seg_b"], AXIS)).toEqual([]);
    expect(checkSegmentReferences([], AXIS)).toEqual([]);
  });

  test("공백·중복은 한 번만, 비문자열은 건너뛴다", () => {
    const stale = checkSegmentReferences([" old_seg ", "old_seg", "", "  "], AXIS);
    expect(stale).toHaveLength(1);
    expect(stale[0].code).toBe("old_seg");
  });

  test("축이 비어 있으면 알 수 없음이 아니라 전부 축 밖이다 — 호출자가 축 유무를 먼저 본다", () => {
    expect(checkSegmentReferences(["seg_a"], [])).toHaveLength(1);
  });
});

describe("readSizingSegmentAxis — 고정 버전의 축 해석", () => {
  test("매트릭스의 segments가 축이다 (라벨이 없어도 코드는 축)", () => {
    const axis = readSizingSegmentAxis(
      JSON.stringify({ matrix: { segments: [{ code: "seg_a" }, { code: "seg_b", label: "B" }] } }),
    );
    expect(axis).toEqual({ codes: ["seg_a", "seg_b"], source: "matrix" });
  });

  test("segments 필드가 없는 레거시 매트릭스는 상수 축(SEGMENTS)이다", () => {
    const axis = readSizingSegmentAxis(
      JSON.stringify({ matrix: { regions: [{ code: "china" }], baseline2026: { china: {} } } }),
    );
    expect(axis.source).toBe("legacy-constant");
    expect(axis.codes).toEqual(SEGMENTS.map((s) => s.code));
  });

  test("축을 알 수 없으면 빈 축 — 무엇도 거부해서는 안 된다", () => {
    expect(readSizingSegmentAxis(null)).toEqual({ codes: [], source: "unknown" });
    expect(readSizingSegmentAxis("not json")).toEqual({ codes: [], source: "unknown" });
    // 선언된 축이 비었으면 레거시 상수로 대체하지 않는다(그 페이로드의 축은 비어 있다).
    expect(readSizingSegmentAxis(JSON.stringify({ matrix: { segments: [] } }))).toEqual({
      codes: [],
      source: "unknown",
    });
    // 매트릭스가 없으면 축이 없다.
    expect(
      readSizingSegmentAxis(JSON.stringify({ anchor: { total: 1 }, scope: { regions: ["china"], segments: ["x"] } })),
    ).toEqual({
      codes: [],
      source: "unknown",
    });
  });
});

describe("쓰기 게이트 — 고정 버전 축 밖 코드는 400 (§6.4 · §9.2 항목 1)", () => {
  test("축에 있는 코드는 저장된다", async () => {
    const { oppId } = seedPinnedOpportunity(matrixPayload(AXIS));
    const res = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["china"],
      segments: ["seg_a", "seg_b"],
    });
    expect(res.status).toBe(200);
    expect(readTargetScope(db, oppId)?.segments).toEqual(["seg_a", "seg_b"]);
  });

  test("축 밖 코드는 400 — 메시지가 코드와 축을 이름으로 부르고, 아무것도 저장되지 않는다", async () => {
    const { oppId } = seedPinnedOpportunity(matrixPayload(AXIS));
    const res = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["china"],
      segments: ["seg_a", "construction"],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      data: unknown;
      error: { code: string; message: string; details?: Record<string, unknown> };
    };
    expect(body.data).toBeNull();
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.message).toContain('"construction"');
    expect(body.error.message).toContain("seg_a, seg_b");
    expect(body.error.details).toMatchObject({
      segment_codes: "construction",
      axis: "seg_a, seg_b",
      pinned_version_no: 1,
    });
    // 쓰기는 일어나지 않았다 — 부분 저장도 없다.
    expect(readTargetScope(db, oppId)).toBeNull();
  });

  test("지역 경로는 종전 그대로 — 축 밖 권역은 400, 매트릭스 권역은 200", async () => {
    const { oppId } = seedPinnedOpportunity(matrixPayload(AXIS));
    const bad = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["mars"],
      segments: ["seg_a"],
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { message: string } }).error.message).toContain(
      "regions must include at least one",
    );
    const good = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["apac_ex_china"],
      segments: ["seg_a"],
    });
    expect(good.status).toBe(200);
  });

  test("세그먼트 축은 권역 독립이다 — 한 권역에서 유효한 코드는 다른 권역에서도 유효하다", async () => {
    const { oppId } = seedPinnedOpportunity(matrixPayload(AXIS));
    // 축은 matrix.segments 하나이고, 저장 전 정합 점검(§6.4 (가))이 모든 축
    // 세그먼트의 셀이 모든 권역에 있음을 강제한다 — 그래서 코드 유효성은 권역과
    // 무관하다. 권역을 바꿔도 같은 코드가 받아들여진다.
    for (const region of ["china", "apac_ex_china"]) {
      const res = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
        regions: [region],
        segments: ["seg_b"],
      });
      expect(res.status).toBe(200);
    }
  });

  test("축을 읽을 수 없는 버전(축 없음)은 아무 코드도 거부하지 않는다 — 말할 수 없는 축으로 막지 않는다", async () => {
    const { oppId } = seedPinnedOpportunity({
      anchor: { total: 4, sources: [] },
      scope: { regions: ["kr"], segments: ["x"] },
    });
    const res = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["kr"],
      segments: ["anything"],
    });
    expect(res.status).toBe(200);
  });

  test("연결된 S1 버전이 없으면 축도 없다 — 세그먼트는 거부되지 않는다", async () => {
    const oppId = ulid();
    db.run(`INSERT INTO opportunity (id, name, created_by, created_at) VALUES (?,?,?,?)`, [
      oppId,
      "미연결 기회",
      "test",
      NOW,
    ]);
    const res = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["kr"],
      segments: ["free_text"],
    });
    expect(res.status).toBe(200);
  });

  test("segments 없는 레거시 매트릭스는 상수 축으로 판정한다", async () => {
    const { oppId } = seedPinnedOpportunity({
      matrix: {
        anchor: { total: 4, sources: [] },
        regions: [{ code: "china", label: "중국", weight: 100 }],
        baseline2026: { china: { construction: 4 } },
        cagrBase: { china: { construction: 0.05 } },
      },
    });
    const ok200 = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["china"],
      segments: ["construction"],
    });
    expect(ok200.status).toBe(200);
    const bad = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["china"],
      segments: ["seg_a"],
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { message: string } }).error.message).toContain(
      "construction, mining, other",
    );
  });

  test("진입시장 segment_tags 복사 경로도 같은 규칙을 물려받는다", async () => {
    const { oppId } = seedPinnedOpportunity(matrixPayload(AXIS));
    const steps = (tags: string[]) => [
      { base: "s1_anchor", factor: 0.5, source: "지역 비중", as_of: "2026-06" },
      { base: "step:0", factor: 0.4, source: "세그먼트 비중", as_of: "2026-06", segment_tags: tags },
    ];
    const bad = await call(`/api/opportunities/${oppId}/entry-market-derivation`, "PUT", {
      steps: steps(["legacy_seg"]),
    });
    expect(bad.status).toBe(400);
    const body = (await bad.json()) as { error: { code: string; message: string; details?: Record<string, unknown> } };
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.message).toContain("steps[1].segment_tags");
    expect(body.error.message).toContain('"legacy_seg"');
    expect(body.error.message).toContain("seg_a, seg_b");
    expect(body.error.details).toMatchObject({ segment_codes: "legacy_seg", step_index: 1 });
    // 거부된 요청은 체인을 쓰지 않았다.
    const after = (await (await call(`/api/opportunities/${oppId}/entry-market-derivation`, "GET")).json()) as {
      data: { derivation: unknown };
    };
    expect(after.data.derivation).toBeNull();

    const good = await call(`/api/opportunities/${oppId}/entry-market-derivation`, "PUT", { steps: steps(["seg_a"]) });
    expect(good.status).toBe(200);
  });
});

describe("읽기 — 게이트 이전에 저장된 행은 그대로 읽힌다 (§6.4 (나), 5-4)", () => {
  test("5-4 축 밖 코드를 담은 레거시 행은 읽히고, 낡은 참조로 보고된다", async () => {
    const { oppId } = seedVersionMove();
    // 게이트 이전에 저장된 행을 재현한다 — 저장소 직접 쓰기(라우트 검증 없음).
    // legacy_seg는 v1의 축에는 있었고, 자동 연결로 옮겨간 v2의 축에는 없다.
    writeTargetScope(
      db,
      oppId,
      { regions: ["china"], segments: ["legacy_seg"], unit_basis: "usd_b_year" },
      "legacy-analyst",
      NOW,
    );

    // 읽기는 그대로 동작한다 — 값은 변조되지 않고, 400도 아니다.
    const scopeRes = await call(`/api/opportunities/${oppId}/target-scope`, "GET");
    expect(scopeRes.status).toBe(200);
    const scopeBody = (await scopeRes.json()) as { data: { scope: { segments: string[] } | null } };
    expect(scopeBody.data.scope?.segments).toEqual(["legacy_seg"]);

    // 진입시장 GET은 같은 사실을 낡은 참조로 보고한다(화면의 "이전 버전(vN) 기준").
    const res = await call(`/api/opportunities/${oppId}/entry-market-derivation`, "GET");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        segment_references: {
          pinned_version_no: number | null;
          stale: string[];
          last_valid_version_no: number | null;
        } | null;
        matrix_segments: Array<{ code: string; label: string }>;
      };
    };
    expect(body.data.segment_references).not.toBeNull();
    expect(body.data.segment_references?.pinned_version_no).toBe(2);
    expect(body.data.segment_references?.stale).toEqual(["legacy_seg"]);
    // 자동 연결이 옮겨간 뒤 깨진 참조 — 마지막으로 유효했던 이전 버전.
    expect(body.data.segment_references?.last_valid_version_no).toBe(1);
    expect(body.data.matrix_segments.map((s) => s.code)).toEqual(["seg_a", "seg_b"]);

    // 그리고 같은 코드를 다시 쓰는 것은 이제 거부된다 — 읽기는 열려 있고 쓰기만 닫힌다.
    const rewrite = await call(`/api/opportunities/${oppId}/target-scope`, "PUT", {
      regions: ["china"],
      segments: ["legacy_seg"],
    });
    expect(rewrite.status).toBe(400);
    // 저장된 행은 그대로다(거부가 데이터를 지우지 않는다).
    expect(readTargetScope(db, oppId)?.segments).toEqual(["legacy_seg"]);
  });

  test("축 밖 코드를 담은 레거시 체인도 읽히고 stale로 보고된다", async () => {
    const { oppId } = seedVersionMove();
    const { writeChain } = await import("../../db/repositories/entry-market.repository.ts");
    writeChain(
      db,
      oppId,
      [
        { base: "s1_anchor", factor: 0.5, source: "지역 비중", as_of: "2026-06" },
        { base: "step:0", factor: 0.4, source: "세그먼트 비중", as_of: "2026-06", segment_tags: ["legacy_seg"] },
      ],
      "legacy-analyst",
      NOW,
    );
    const res = await call(`/api/opportunities/${oppId}/entry-market-derivation`, "GET");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        derivation: { steps: Array<{ segment_tags?: string[] }> } | null;
        segment_references: { stale: string[] } | null;
      };
    };
    expect(body.data.derivation?.steps[1].segment_tags).toEqual(["legacy_seg"]);
    expect(body.data.segment_references?.stale).toEqual(["legacy_seg"]);
  });
});
