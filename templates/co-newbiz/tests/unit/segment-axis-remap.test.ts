/**
 * 세그먼트 축 재매핑 — 사람이 옛→새 사상을 입력하는 도구
 * (design 2026-12-12-s1-consistency §6.4 "세그먼트 변경의 종류별 대응" 분할·병합
 * 행, §6.8 지연 조각 ⑥; 쓰기 게이트는 §9.2 항목 1 / PR #1149).
 *
 * 이 파일이 고정하는 것:
 *  - 입력 거부 전부: 두 축에 비추어 유도되지 않는 사상(옛 코드가 from 축에 없음,
 *    새 코드가 to 축에 없음, 한 옛 코드를 두 번(분할), 빈/잘못된 모양, 같은 버전,
 *    없는 버전, 축을 읽을 수 없음, 잘못된 unmapped_policy).
 *  - 미리보기는 부작용이 없다 — 참조도, 기록도, 감사도 쓰지 않는다.
 *  - 적용은 트랜잭션 하나다 — 중간 실패는 아무것도 남기지 않는다.
 *  - 매핑 없는 옛 코드는 조용히 버려지지 않는다(400), `unmapped_policy: "drop"`일
 *    때만 버려지고 그 사실이 기록된다.
 *  - 이미 새 축 위에 있는 코드는 손대지 않는다.
 *  - 적용 결과는 #1149 쓰기 게이트를 통과한다(축 밖 코드가 남지 않는다).
 *  - 저장 매트릭스는 바이트 그대로다 — 셀 키·믹스·CAGR을 다시 유도하지 않는다.
 *  - 기회별 감사 행과 재매핑 기록이 남는다.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-segment-axis-remap.sqlite");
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
const { runAsPrincipal } = await import("../../app/web-next/lib/mcp/principal-context.ts");
const { readTargetScope, writeTargetScope, writeChain, readChain } = await import(
  "../../db/repositories/entry-market.repository.ts"
);
const { validateSegmentRemapMapping, planSegmentRemap } = await import("../../app/web-next/lib/segment-remap.ts");
const { readAnalysisVersion, readLatestSegmentRemap } = await import(
  "../../db/repositories/segment-axis-remap.repository.ts"
);

const NOW = new Date().toISOString();
const ANALYST = "remap-analyst";
let cookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: ANALYST,
    role: "analyst",
    password: testPassword("remap-analyst-12"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: ANALYST, password: testPassword("remap-analyst-12") }),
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

type Axis = Array<{ code: string; label: string }>;

/** v1 축: legacy_seg·seg_a·seg_b (사람이 고른 참조가 이 축에서 유효했다).
 *  v2 축: seg_a·seg_b·seg_c (재분석이 축을 다시 도출했다) — legacy_seg가 낡는다. */
const V1_AXIS: Axis = [
  { code: "legacy_seg", label: "옛 세그먼트" },
  { code: "seg_a", label: "세그먼트A" },
  { code: "seg_b", label: "세그먼트B" },
];
const V2_AXIS: Axis = [
  { code: "seg_a", label: "세그먼트A" },
  { code: "seg_b", label: "세그먼트B" },
  { code: "seg_c", label: "세그먼트C" },
];

function matrixPayload(segments: Axis): unknown {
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
    scope: { regions: ["china", "apac_ex_china"], segments: segments.map((s) => s.code), unit_basis: "usd_b_year" },
  };
}

function seedAnalysis(payloads: Array<{ no: number; payload: unknown }>): {
  analysisId: string;
  versions: Record<number, string>;
} {
  const industryId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    "재매핑산업",
    "remap-industry",
    NOW,
  ]);
  const analysisId = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [analysisId, industryId, "completed", "test", NOW, NOW],
  );
  const versions: Record<number, string> = {};
  for (const v of payloads) {
    const id = ulid();
    versions[v.no] = id;
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
      [id, analysisId, v.no, JSON.stringify(v.payload), `v${v.no}`, "test", NOW],
    );
  }
  return { analysisId, versions };
}

/** One opportunity PINNED to `versionId`. */
function seedOpportunity(analysisId: string, versionId: string, name: string): string {
  const id = ulid();
  db.run(
    `INSERT INTO opportunity (id, name, created_by, created_at, sizing_analysis_id, sizing_version_id)
     VALUES (?,?,?,?,?,?)`,
    [id, name, "test", NOW, analysisId, versionId],
  );
  return id;
}

function scopeCodes(oppId: string): string[] {
  return (
    db
      .query(
        "SELECT code FROM target_scope_segment WHERE scope_id = (SELECT id FROM opportunity_target_scope WHERE opportunity_id = ?) ORDER BY position",
      )
      .all(oppId) as Array<{ code: string }>
  ).map((r) => r.code);
}

function stepTags(oppId: string): Array<string[] | null> {
  return (
    db
      .query(
        "SELECT segment_tags_json AS j FROM entry_market_step WHERE entry_market_id = (SELECT id FROM entry_market WHERE opportunity_id = ?) ORDER BY seq",
      )
      .all(oppId) as Array<{ j: string | null }>
  ).map((r) => (r.j == null ? null : (JSON.parse(r.j) as string[])));
}

const remap = (analysisId: string, body: unknown, headers: Record<string, string> = { cookie }) =>
  nextRequest(`/api/market-overview/analyses/${analysisId}/segment-remap`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

const preview = (analysisId: string, body: unknown, headers: Record<string, string> = { cookie }) =>
  nextRequest(`/api/market-overview/analyses/${analysisId}/segment-remap/preview`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

/** The version id of `no`, or a failure — the tests must not assert through a
 *  non-null assertion (`!`) on a value the fixture creates. */
function versionIdOf(analysisId: string, no: number): string {
  const version = readAnalysisVersion(db, analysisId, no);
  if (!version) throw new Error(`fixture: version v${no} missing for analysis ${analysisId}`);
  return version.id;
}

const countAudit = (action: string): number =>
  (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(action) as { n: number }).n;

const countRemaps = (analysisId?: string): number =>
  analysisId === undefined
    ? (db.query("SELECT COUNT(*) AS n FROM segment_axis_remap").get() as { n: number }).n
    : (
        db.query("SELECT COUNT(*) AS n FROM segment_axis_remap WHERE analysis_id = ?").get(analysisId) as {
          n: number;
        }
      ).n;

/** A fresh analysis + four opportunities: A (scope + two-tag chain), B (scope only),
 *  C (already on the new axis), D (nothing stale). All pinned to v2. */
function seedWorld(): { analysisId: string; a: string; b: string; c: string; d: string } {
  const { analysisId, versions } = seedAnalysis([
    { no: 1, payload: matrixPayload(V1_AXIS) },
    { no: 2, payload: matrixPayload(V2_AXIS) },
  ]);
  const v2 = versions[2];
  const a = seedOpportunity(analysisId, v2, "기회 A");
  const b = seedOpportunity(analysisId, v2, "기회 B");
  const c = seedOpportunity(analysisId, v2, "기회 C");
  const d = seedOpportunity(analysisId, v2, "기회 D");
  writeTargetScope(
    db,
    a,
    { regions: ["china"], segments: ["legacy_seg", "seg_a"], unit_basis: "usd_b_year" },
    ANALYST,
    NOW,
  );
  writeTargetScope(db, b, { regions: ["china"], segments: ["legacy_seg"], unit_basis: "usd_b_year" }, ANALYST, NOW);
  writeTargetScope(db, c, { regions: ["china"], segments: ["seg_a"], unit_basis: "usd_b_year" }, ANALYST, NOW);
  writeTargetScope(db, d, { regions: ["china"], segments: [], unit_basis: "usd_b_year" }, ANALYST, NOW);
  writeChain(
    db,
    a,
    [
      { base: "s1_anchor", factor: 0.8, source: "t", as_of: NOW, segment_tags: ["legacy_seg"] },
      { base: "step:1", factor: 0.9, source: "t", as_of: NOW, segment_tags: ["seg_b"] },
    ],
    ANALYST,
    NOW,
  );
  return { analysisId, a, b, c, d };
}

describe("validateSegmentRemapMapping — 두 축에 비추어 유도되지 않는 입력은 거부한다", () => {
  const FROM: Axis = [
    { code: "legacy_seg", label: "옛" },
    { code: "seg_a", label: "A" },
  ];
  const TO: Axis = [
    { code: "seg_a", label: "A" },
    { code: "seg_c", label: "C" },
  ];

  test("정상 사상은 통과하고 trim된다", () => {
    const r = validateSegmentRemapMapping([{ from: " legacy_seg ", to: " seg_c " }], FROM, TO);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.mapping).toEqual([{ from: "legacy_seg", to: "seg_c" }]);
  });

  test("배열이 아니면 400 invalid_mapping", () => {
    const r = validateSegmentRemapMapping({ legacy_seg: "seg_c" }, FROM, TO);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rejection.reason).toBe("invalid_mapping");
  });

  test("빈 from/to는 invalid_mapping", () => {
    for (const input of [[{ from: "", to: "seg_c" }], [{ from: "legacy_seg", to: "" }], [{ from: 1, to: "seg_c" }]]) {
      const r = validateSegmentRemapMapping(input, FROM, TO);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.rejection.reason).toBe("invalid_mapping");
    }
  });

  test("옛 코드가 from 축에 없으면 400 unknown_from_code", () => {
    const r = validateSegmentRemapMapping([{ from: "nope", to: "seg_c" }], FROM, TO);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.rejection.reason).toBe("unknown_from_code");
      expect(r.rejection.details.from_axis).toEqual(["legacy_seg", "seg_a"]);
    }
  });

  test("새 코드가 to 축에 없으면 400 unknown_to_code", () => {
    const r = validateSegmentRemapMapping([{ from: "legacy_seg", to: "nope" }], FROM, TO);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.rejection.reason).toBe("unknown_to_code");
      expect(r.rejection.details.to_axis).toEqual(["seg_a", "seg_c"]);
    }
  });

  test("한 옛 코드를 두 번 사상하면 400 duplicate_from_code — 분할은 코드→코드 사상으로 표현되지 않는다", () => {
    const r = validateSegmentRemapMapping(
      [
        { from: "legacy_seg", to: "seg_a" },
        { from: "legacy_seg", to: "seg_c" },
      ],
      FROM,
      TO,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.rejection.reason).toBe("duplicate_from_code");
      expect(r.rejection.message).toContain("split");
    }
  });

  test("병합(두 옛 코드 → 한 새 코드)은 정당하다", () => {
    const r = validateSegmentRemapMapping(
      [
        { from: "legacy_seg", to: "seg_c" },
        { from: "seg_a", to: "seg_c" },
      ],
      FROM,
      TO,
    );
    expect(r.ok).toBe(true);
  });

  test("빈 사상 배열은 invalid_mapping", () => {
    const r = validateSegmentRemapMapping([], FROM, TO);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rejection.reason).toBe("invalid_mapping");
  });
});

describe("planSegmentRemap — 미리보기와 적용이 같은 계산을 쓴다", () => {
  const TO = [...V2_AXIS];
  const targets = [
    {
      opportunity_id: "o1",
      opportunity_name: "기회 1",
      scope_codes: ["legacy_seg", "seg_a"],
      steps: [{ step_index: 0, codes: ["legacy_seg", "seg_b"] }],
      legacy: [],
    },
  ];

  test("옮겨지는 행만 rows에 실리고, 새 축 위 코드는 unchanged다", () => {
    const plan = planSegmentRemap(targets, [{ from: "legacy_seg", to: "seg_c" }], TO, { dropUnmapped: false });
    expect(plan.rows).toHaveLength(2);
    expect(plan.rows.map((r) => `${r.field}:${r.from}->${r.to}`)).toEqual([
      "target_scope_segment.code:legacy_seg->seg_c",
      "entry_market_step.segment_tags_json:legacy_seg->seg_c",
    ]);
    expect(plan.unchanged).toBe(2); // seg_a, seg_b
    expect(plan.can_apply).toBe(true);
    expect(plan.after).toEqual([
      {
        opportunity_id: "o1",
        scope_codes: ["seg_c", "seg_a"],
        steps: [{ step_index: 0, codes: ["seg_c", "seg_b"] }],
      },
    ]);
  });

  test("매핑 없는 옛 코드: 정책이 없으면 unmapped로 남고 can_apply=false", () => {
    const plan = planSegmentRemap(targets, [], TO, { dropUnmapped: false });
    expect(plan.unmapped_codes).toEqual(["legacy_seg"]);
    expect(plan.unmapped.length).toBeGreaterThan(0);
    expect(plan.can_apply).toBe(false);
    expect(plan.violations.map((v) => v.code)).toEqual(["legacy_seg"]);
  });

  test("정책 drop: 그 코드는 rows의 drop이 되고 결과 목록에서 빠진다", () => {
    const plan = planSegmentRemap(targets, [], TO, { dropUnmapped: true });
    expect(plan.unmapped).toEqual([]);
    expect(plan.dropped_codes).toEqual(["legacy_seg"]);
    expect(plan.rows.every((r) => r.action === "drop")).toBe(true);
    expect(plan.after[0].scope_codes).toEqual(["seg_a"]);
    expect(plan.can_apply).toBe(true);
  });

  test("병합은 결과 목록에서 중복을 만들지 않는다", () => {
    const plan = planSegmentRemap(
      [
        {
          opportunity_id: "o1",
          opportunity_name: "기회 1",
          scope_codes: ["legacy_seg", "seg_a"],
          steps: [],
          legacy: [],
        },
      ],
      [
        { from: "legacy_seg", to: "seg_c" },
        { from: "seg_a", to: "seg_c" },
      ],
      TO,
      { dropUnmapped: false },
    );
    expect(plan.after[0].scope_codes).toEqual(["seg_c"]);
    expect(plan.rows).toHaveLength(2);
  });
});

describe("POST …/segment-remap — 사람의 사상만, 두 축에 비추어 검증", () => {
  test("에이전트 주체는 403 human_only", async () => {
    const world = seedWorld();
    const principal = {
      userId: ANALYST,
      role: "analyst",
      scopes: ["read", "write", "propose"],
      mustChangePassword: false,
      tokenId: "t",
      clientId: "c",
    };
    const res = await runAsPrincipal(principal, () =>
      remap(
        world.analysisId,
        { from_version_no: 1, to_version_no: 2, mapping: [{ from: "legacy_seg", to: "seg_c" }] },
        {},
      ),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "human_only" } });
    expect(countRemaps()).toBe(0);
  });

  test("없는 분석은 404", async () => {
    const res = await remap("no-such-analysis", {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(404);
  });

  test("버전 번호 거부: 정수 아님·같음·이 분석에 없음", async () => {
    const world = seedWorld();
    const base = { from_version_no: 1, to_version_no: 2, mapping: [{ from: "legacy_seg", to: "seg_c" }] };
    for (const body of [
      { ...base, from_version_no: "1" },
      { ...base, to_version_no: 2.5 },
      { ...base, from_version_no: 2, to_version_no: 2 },
      { ...base, from_version_no: 9 },
      { ...base, to_version_no: 9 },
    ]) {
      const res = await remap(world.analysisId, body);
      expect(res.status).toBe(400);
    }
    const unknown = await remap(world.analysisId, { ...base, to_version_no: 9 });
    expect(await unknown.json()).toMatchObject({
      error: { code: "invalid_request", details: { reason: "unknown_version", version_no: 9, which: "to" } },
    });
    expect(countRemaps()).toBe(0);
  });

  test("축을 읽을 수 없는 버전은 400 invalid_request (reason segment_axis_unreadable)", async () => {
    const { analysisId } = seedAnalysis([
      { no: 1, payload: matrixPayload(V1_AXIS) },
      { no: 2, payload: { methodology: "none" } },
    ]);
    const res = await remap(analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "invalid_request", details: { reason: "segment_axis_unreadable", which: "to" } },
    });
  });

  test("사상 거부는 라우트에서도 그대로 400이다(코드가 본문에 실린다)", async () => {
    const world = seedWorld();
    const cases: Array<[unknown, string]> = [
      [{ from_version_no: 1, to_version_no: 2, mapping: "nope" }, "invalid_mapping"],
      [{ from_version_no: 1, to_version_no: 2, mapping: [{ from: "nope", to: "seg_c" }] }, "unknown_from_code"],
      [{ from_version_no: 1, to_version_no: 2, mapping: [{ from: "legacy_seg", to: "nope" }] }, "unknown_to_code"],
      [
        {
          from_version_no: 1,
          to_version_no: 2,
          mapping: [
            { from: "legacy_seg", to: "seg_a" },
            { from: "legacy_seg", to: "seg_c" },
          ],
        },
        "duplicate_from_code",
      ],
      [
        {
          from_version_no: 1,
          to_version_no: 2,
          mapping: [{ from: "legacy_seg", to: "seg_c" }],
          unmapped_policy: "ignore",
        },
        "invalid_unmapped_policy",
      ],
    ];
    for (const [body, reason] of cases) {
      const res = await remap(world.analysisId, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_request", details: { reason } } });
    }
    expect(countRemaps(world.analysisId)).toBe(0);
    expect(scopeCodes(world.a)).toEqual(["legacy_seg", "seg_a"]);
  });
});

describe("미리보기 — 부작용 없음", () => {
  test("행·미해결·영향 목록을 돌려주고 아무것도 쓰지 않는다", async () => {
    const world = seedWorld();
    const before = {
      scopeA: scopeCodes(world.a),
      tagsA: stepTags(world.a),
      audit: countAudit("opportunity_segment_reference.remap"),
      remaps: countRemaps(),
    };
    const res = await preview(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        rows: Array<{ opportunity_name: string; field: string; from: string; to: string | null }>;
        affected: Array<{ opportunity_id: string }>;
        unchanged: number;
        unmapped: unknown[];
        legacy: unknown[];
        can_apply: boolean;
      };
      meta: { preview: boolean };
    };
    expect(body.meta.preview).toBe(true);
    expect(body.data.can_apply).toBe(true);
    expect(body.data.rows).toHaveLength(3); // A scope, A step 0, B scope
    expect(body.data.affected.map((a) => a.opportunity_id).sort()).toEqual([world.a, world.b].sort());
    expect(body.data.unchanged).toBe(3); // A: seg_a + seg_b, C: seg_a
    expect(body.data.unmapped).toEqual([]);
    expect(body.data.legacy).toEqual([]);

    expect(scopeCodes(world.a)).toEqual(before.scopeA);
    expect(stepTags(world.a)).toEqual(before.tagsA);
    expect(countAudit("opportunity_segment_reference.remap")).toBe(before.audit);
    expect(countRemaps()).toBe(before.remaps);
  });

  test("매핑 없는 옛 코드는 미리보기에서 미해결로 보이고 can_apply=false", async () => {
    const world = seedWorld();
    const res = await preview(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "seg_b", to: "seg_b" }],
    });
    const body = (await res.json()) as {
      data: { unmapped_codes: string[]; unmapped: unknown[]; can_apply: boolean };
    };
    expect(body.data.unmapped_codes).toEqual(["legacy_seg"]);
    expect(body.data.can_apply).toBe(false);
  });
});

describe("적용 — 트랜잭션 하나, 기회별 감사, 기록", () => {
  test("참조만 옮기고, 이미 새 축 위인 행은 손대지 않으며, 매트릭스는 바이트 그대로다", async () => {
    const world = seedWorld();
    const payloadBefore = (
      db
        .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no")
        .all(world.analysisId) as Array<{
        payload: string;
      }>
    ).map((r) => r.payload);
    const cBefore = scopeCodes(world.c);

    const res = await remap(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        remap_id: string;
        applied: { affected_opportunities: number; rows: number; opportunity_ids: string[] };
        dropped_codes: string[];
      };
    };
    expect(body.data.applied).toEqual({ affected_opportunities: 2, rows: 3, opportunity_ids: expect.any(Array) });
    expect(body.data.dropped_codes).toEqual([]);

    // 옮겨진 참조 — 순서 보존, 이미 축 위인 코드 자리 그대로.
    expect(scopeCodes(world.a)).toEqual(["seg_c", "seg_a"]);
    expect(scopeCodes(world.b)).toEqual(["seg_c"]);
    expect(stepTags(world.a)).toEqual([["seg_c"], ["seg_b"]]);
    // 손대지 않은 기회와 낡지 않은 코드.
    expect(scopeCodes(world.c)).toEqual(cBefore);
    expect(scopeCodes(world.d)).toEqual([]);

    // 매트릭스는 그 버전의 것이다 — 다시 유도하지 않는다(§6.4).
    const payloadAfter = (
      db
        .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no")
        .all(world.analysisId) as Array<{
        payload: string;
      }>
    ).map((r) => r.payload);
    expect(payloadAfter).toEqual(payloadBefore);

    // 감사: 기회마다 한 행 + 분석 한 행.
    const perOpp = countAudit("opportunity_segment_reference.remap");
    expect(perOpp).toBe(2);
    for (const oppId of [world.a, world.b]) {
      const row = db
        .query("SELECT target FROM audit_log WHERE action = 'opportunity_segment_reference.remap' AND target LIKE ?")
        .get(`${oppId}#segment-axis-remap:%`) as { target: string } | undefined;
      expect(row?.target).toBeTruthy();
    }
    expect(countAudit("market_sizing_analysis.segment_remap")).toBe(1);

    // 기록 — 누가 어떤 사상을 언제 적용했는지.
    const record = readLatestSegmentRemap(db, world.analysisId, versionIdOf(world.analysisId, 2));
    expect(record).toMatchObject({
      from_version_no: 1,
      to_version_no: 2,
      unmapped_policy: "none",
      affected_opportunities: 2,
      applied_by: ANALYST,
    });
    expect(record?.mapping).toEqual([{ from: "legacy_seg", to: "seg_c" }]);
    expect(record?.changes).toHaveLength(3);
  });

  test("적용 결과는 #1149 쓰기 게이트를 통과한다 — 축 밖 코드가 남지 않는다", async () => {
    const world = seedWorld();
    // 적용 전: 낡은 코드를 그대로 다시 쓰는 것은 이미 거부된다(게이트가 살아 있다).
    const before = await nextRequest(`/api/opportunities/${world.a}/target-scope`, {
      method: "PUT",
      headers: { cookie },
      body: JSON.stringify({
        regions: ["cn"],
        segments: ["legacy_seg"],
        // 레거시 파서(target-scope.ts)는 알려진 enum 단위만 받는다 — 규모 표기
        // (usd_b_year)를 쓰면 동결 열이 파싱되지 않아 legacy로도 보고되지 않는다.
        unit_basis: "usd_m_year",
        set_by: "test",
        set_at: NOW,
      }),
    });
    expect(before.status).toBe(400);

    await remap(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    const after = await nextRequest(`/api/opportunities/${world.a}/target-scope`, {
      method: "PUT",
      headers: { cookie },
      body: JSON.stringify({ regions: ["china"], segments: scopeCodes(world.a), unit_basis: "usd_b_year" }),
    });
    expect(after.status).toBe(200);
  });

  test("매핑 없는 옛 코드는 400으로 막고 아무것도 쓰지 않는다", async () => {
    const world = seedWorld();
    const res = await remap(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "seg_b", to: "seg_b" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: {
        code: "invalid_request",
        details: { reason: "unmapped_segment_codes", unmapped_codes: ["legacy_seg"] },
      },
    });
    expect(scopeCodes(world.a)).toEqual(["legacy_seg", "seg_a"]);
    expect(countRemaps(world.analysisId)).toBe(0);
  });

  test("unmapped_policy drop: 사람이 명시한 버리기만 일어나고 기록에 남는다", async () => {
    const world = seedWorld();
    const res = await remap(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "seg_b", to: "seg_b" }],
      unmapped_policy: "drop",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { dropped_codes: string[]; rows: Array<{ action: string }> } };
    expect(body.data.dropped_codes).toEqual(["legacy_seg"]);
    expect(scopeCodes(world.a)).toEqual(["seg_a"]);
    expect(scopeCodes(world.b)).toEqual([]);
    expect(stepTags(world.a)).toEqual([null, ["seg_b"]]);
    const record = readLatestSegmentRemap(db, world.analysisId, versionIdOf(world.analysisId, 2));
    expect(record).toMatchObject({ unmapped_policy: "drop", unmapped_codes: ["legacy_seg"] });
  });

  test("옮길 것이 없으면 400 nothing_to_remap (쓰기 없음)", async () => {
    const { analysisId } = seedAnalysis([
      { no: 1, payload: matrixPayload(V1_AXIS) },
      { no: 2, payload: matrixPayload(V2_AXIS) },
    ]);
    const opp = seedOpportunity(analysisId, versionIdOf(analysisId, 2), "이미 새 축");
    writeTargetScope(db, opp, { regions: ["china"], segments: ["seg_a"], unit_basis: "usd_b_year" }, ANALYST, NOW);
    const res = await remap(analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "invalid_request", details: { reason: "nothing_to_remap" } },
    });
    expect(countRemaps(analysisId)).toBe(0);
  });

  test("중간 실패는 아무것도 남기지 않는다(트랜잭션 하나)", async () => {
    const world = seedWorld();
    const auditBefore = countAudit("opportunity_segment_reference.remap");
    const remapsBefore = countRemaps();
    db.run(
      "CREATE TRIGGER test_block_remap BEFORE INSERT ON segment_axis_remap BEGIN SELECT RAISE(ABORT, 'blocked by test'); END",
    );
    let failed = false;
    try {
      const res = await remap(world.analysisId, {
        from_version_no: 1,
        to_version_no: 2,
        mapping: [{ from: "legacy_seg", to: "seg_c" }],
      });
      // A Route Handler throw becomes a 500 in Next; either way the write fails.
      failed = !res.ok || res.status >= 500;
    } catch {
      failed = true;
    } finally {
      db.run("DROP TRIGGER IF EXISTS test_block_remap");
    }
    expect(failed).toBe(true); // 감사·기록이 실패하면 참조도 남지 않는다
    expect(scopeCodes(world.a)).toEqual(["legacy_seg", "seg_a"]);
    expect(stepTags(world.a)).toEqual([["legacy_seg"], ["seg_b"]]);
    expect(countAudit("opportunity_segment_reference.remap")).toBe(auditBefore);
    expect(countRemaps()).toBe(remapsBefore);
  });

  test("동결 JSON 열에서만 읽히는 낡은 참조는 422 — 다시 쓰지 않는다", async () => {
    const { analysisId, versions } = seedAnalysis([
      { no: 1, payload: matrixPayload(V1_AXIS) },
      { no: 2, payload: matrixPayload(V2_AXIS) },
    ]);
    const legacyOpp = ulid();
    db.run(
      `INSERT INTO opportunity (id, name, created_by, created_at, sizing_analysis_id, sizing_version_id, target_scope_json)
       VALUES (?,?,?,?,?,?,?)`,
      [
        legacyOpp,
        "동결 참조 기회",
        "test",
        NOW,
        analysisId,
        versions[2],
        JSON.stringify({
          regions: ["cn"],
          segments: ["legacy_seg"],
          // 레거시 파서(target-scope.ts)는 알려진 enum 단위만 받는다 — 규모 표기
          // (usd_b_year)를 쓰면 동결 열이 파싱되지 않아 legacy로도 보고되지 않는다.
          unit_basis: "usd_m_year",
          set_by: "test",
          set_at: NOW,
        }),
      ],
    );
    const res = await remap(analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; details: { reason: string; legacy: unknown[] } } };
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.details.reason).toBe("legacy_reference_not_rewritable");
    expect(body.error.details.legacy).toHaveLength(1);
    // 동결 열은 그대로다.
    const frozen = db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = ?").get(legacyOpp) as {
      j: string;
    };
    expect(JSON.parse(frozen.j).segments).toEqual(["legacy_seg"]);
    expect(countRemaps(analysisId)).toBe(0);
  });
});

describe("읽기 — 재매핑이 남긴 기록으로 참조의 이동을 설명할 수 있다", () => {
  test("같은 to 버전에 대한 마지막 기록을 읽는다", async () => {
    const world = seedWorld();
    await remap(world.analysisId, {
      from_version_no: 1,
      to_version_no: 2,
      mapping: [{ from: "legacy_seg", to: "seg_c" }],
    });
    const toVersionId = versionIdOf(world.analysisId, 2);
    const record = readLatestSegmentRemap(db, world.analysisId, toVersionId);
    expect(record?.changes.map((c) => `${c.field}:${c.from}->${c.to}`)).toEqual([
      "target_scope_segment.code:legacy_seg->seg_c",
      "entry_market_step.segment_tags_json:legacy_seg->seg_c",
      "target_scope_segment.code:legacy_seg->seg_c",
    ]);
    // 다른 버전에 대해서는 기록이 없다(지어내지 않는다).
    expect(readLatestSegmentRemap(db, world.analysisId, versionIdOf(world.analysisId, 1))).toBeNull();
    // 체인도 정상적으로 읽힌다(구조가 깨지지 않았다).
    expect(readChain(db, world.a)?.steps.map((s) => s.segment_tags)).toEqual([["seg_c"], ["seg_b"]]);
    expect(readTargetScope(db, world.a)?.segments).toEqual(["seg_c", "seg_a"]);
  });
});
