/**
 * Wave C-3 (pilot-009 re-run defects D-2, D-3, D-4, D-5, D-6, D-7).
 *  - D-4: GO on a gate is refused (409) until its stage prerequisites are
 *    complete; HOLD/KILL stay allowed; existing rows are grandfathered.
 *  - D-2: an offline/synthesized sizing is graded C, and the stored grade is
 *    what the API returns.
 *  - D-3: industry_id on opportunity create/update (validated against md_industry).
 *  - D-6: manual competitive-structure input lands where the S1 predicate reads.
 *  - D-5: a known-target deal pre-fills S6 but S1–S4 still gate it.
 *  - D-7: offline synthesis uses industry-agnostic segments.
 * The LLM is never configured and no external call is made.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-wave-c3-defects.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
// bun test runs every file in one process, so a module-level blank leaks into
// sibling files still in flight. Remember the originals; afterAll restores them.
const BLANKED_ENV_KEYS = [
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "TAVILY_API_KEY",
  "ECOS_API_KEY",
  "KRX_API_KEY",
  "DART_API_KEY",
  "CO_NEWBIZ_DART_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
] as const;
const BLANKED_ENV_ORIGINALS = BLANKED_ENV_KEYS.map((k) => [k, process.env[k]] as const);
for (const k of [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "TAVILY_API_KEY",
  "ECOS_API_KEY",
  "KRX_API_KEY",
  "DART_API_KEY",
  "CO_NEWBIZ_DART_API_KEY",
])
  process.env[k] = "";
process.env.WEB_SEARCH_DDG_ENABLED = "false";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { seedS1ToS12Demo } = await import("../../scripts/co-newbiz/seed-s1-s12-demo.ts");
const { deriveDataConfidence } = await import("../../db/lib/data-confidence.ts");
const { evaluateProcess, gateGoPrerequisiteGaps } = await import("../../app/web-next/lib/process-flow.ts");
const { runSizingPipeline } = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");

resetDb();
const demo = seedS1ToS12Demo(TEST_DB_PATH, { humanDecisions: false });
const db = getDb(TEST_DB_PATH);
const NOW = new Date().toISOString();
// ADR-0205: humanDecisions:false leaves every human gate act out, but a fresh brownfield S6 is complete only with a
// recorded pre_fs GO — record it (the human act the S6 screen ends with) so S7+ are evaluable for the prerequisite checks.
db.run(
  "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
  [ulid(), "opportunity", demo.opportunityId, "pre_fs", "go", "S6 Pre-FS GO fixture (ADR-0205)", "c3-analyst", NOW],
);
let cookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: "c3-analyst",
    role: "analyst",
    password: testPassword("c3-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "c3-analyst", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "c3-analyst", password: testPassword("c3-analyst-123") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
});
afterAll(() => {
  for (const [k, v] of BLANKED_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, method: string, body?: unknown) =>
  nextRequest(path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });

function bareOpportunity(): string {
  const id = ulid();
  db.run("INSERT INTO opportunity (id, name, status, created_by, created_at) VALUES (?,?,?,?,?)", [
    id,
    `bare-${id.slice(-5)}`,
    "identified",
    "test",
    NOW,
  ]);
  return id;
}
function bareProject(): string {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, `C3-${id.slice(-6)}`, NOW]);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [id, "c3-analyst", "lead", "test", NOW, "c3"],
  );
  return id;
}
const oppGate = (id: string, body: Record<string, unknown>) =>
  call(`/api/opportunities/${id}/gate-decisions`, "POST", { rationale: "r", ...body });
const projGate = (id: string, body: Record<string, unknown>) =>
  call(`/api/projects/${id}/gate-decisions`, "POST", { rationale: "r", ...body });

describe("D-4 gate GO requires stage prerequisites", () => {
  test("the S1–S12 demo satisfies every prerequisite", () => {
    for (const g of ["screening", "pre_fs", "target_screening"] as const)
      expect(gateGoPrerequisiteGaps({ type: "opportunity", id: demo.opportunityId }, g)).toEqual([]);
    for (const g of ["fs", "dd", "entity_ic", "group_ic"] as const)
      expect(gateGoPrerequisiteGaps({ type: "project", id: demo.projectId }, g)).toEqual([]);
  });

  test.each(["screening", "pre_fs", "target_screening"])(
    "opportunity gate %s: GO refused (409) with the missing prerequisites named",
    async (gate) => {
      const id = bareOpportunity();
      const res = await oppGate(id, { gate, decision: "go" });
      expect(res.status).toBe(409);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("gate_prerequisites_incomplete");
      expect(body.error.message).toMatch(gate === "screening" ? /S1/ : gate === "pre_fs" ? /S4/ : /S7/);
      expect(db.query("SELECT COUNT(*) c FROM gate_decision WHERE entity_id = ?").get(id)).toEqual({ c: 0 });
    },
  );

  test.each(["fs", "dd", "entity_ic", "group_ic"])("project gate %s: GO refused (409)", async (gate) => {
    const id = bareProject();
    const res = await projGate(id, { gate, decision: "go" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("gate_prerequisites_incomplete");
  });

  test("HOLD and KILL stay allowed anytime; KILL still needs learning capture", async () => {
    const id = bareOpportunity();
    expect((await oppGate(id, { gate: "screening", decision: "hold", missing_artifacts: ["S1"] })).status).toBe(201);
    expect((await oppGate(id, { gate: "screening", decision: "kill" })).status).toBe(422);
    expect((await oppGate(id, { gate: "screening", decision: "kill", learning_capture: "no demand" })).status).toBe(
      201,
    );
    const pid = bareProject();
    expect((await projGate(pid, { gate: "fs", decision: "hold", missing_artifacts: ["Business Case"] })).status).toBe(
      201,
    );
  });

  test("GO is allowed once the prerequisites are complete (every gate)", async () => {
    for (const gate of ["screening", "pre_fs", "target_screening"]) {
      expect((await oppGate(demo.opportunityId, { gate, decision: "go" })).status).toBe(201);
    }
    for (const gate of ["fs", "dd", "entity_ic", "group_ic"]) {
      const member = db
        .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = 'c3-analyst'")
        .get(demo.projectId);
      if (!member)
        db.run(
          "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
          [demo.projectId, "c3-analyst", "lead", "test", NOW, "c3"],
        );
      // R2-E: IC GO over open gaps carries the exception rationale (server-enforced).
      const gap =
        gate === "entity_ic" || gate === "group_ic" ? { gap_rationale: "c3: gaps accepted with this rationale" } : {};
      expect((await projGate(demo.projectId, { gate, decision: "go", ...gap })).status).toBe(201);
    }
  });

  test("an old premature GO row is grandfathered: still read and evaluated; only new writes are checked", async () => {
    const id = bareOpportunity();
    db.run(
      "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), "opportunity", id, "screening", "go", "legacy", "old", "2026-01-01T00:00:00.000Z"],
    );
    expect(evaluateProcess({ type: "opportunity", id }).gateStatus.screening).toBe("go");
    const list = await call(`/api/opportunities/${id}/gate-decisions`, "GET");
    expect(list.status).toBe(200);
    expect(
      ((await list.json()) as { data: { latest: Array<{ gate: string; decision: string }> } }).data.latest,
    ).toEqual([expect.objectContaining({ gate: "screening", decision: "go" })]);
    expect((await oppGate(id, { gate: "pre_fs", decision: "go" })).status).toBe(409);
  });
});

describe("D-2 data-confidence grade", () => {
  test("synthesized sizing is capped at C; an LLM estimate with no chain is U (ADR-0187 D1); frozen research is A", () => {
    const ind = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      ind,
      "c3-ind",
      "c3-ind",
      NOW,
    ]);
    expect(deriveDataConfidence(db, ind, "frozen-research").grade).toBe("A");
    expect(deriveDataConfidence(db, ind, "llm-estimate").grade).toBe("U");
    expect(deriveDataConfidence(db, ind, "llm-estimate", { synthesized: true }).grade).toBe("C");
    expect(deriveDataConfidence(db, ind, "frozen-research", { synthesized: true }).grade).toBe("C");
  });

  test("an offline pipeline run now REFUSES to run (design 2026-12-12-s1-consistency 결정 2, §3.6 flip): failed with 'LLM 미설정' naming step 1, no version stored", async () => {
    const ind = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      ind,
      "온라인 리테일(테스트)",
      "online retail test",
      NOW,
    ]);
    const aid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      aid,
      ind,
      "in_progress",
      "test",
      NOW,
    ]);
    await expect(runSizingPipeline(db, aid)).rejects.toThrow("LLM 미설정");
    const row = db.query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      error_message: string | null;
    };
    expect(row.status).toBe("failed");
    // 필요했던 단계는 1단계고, KSIC 미지정이면 KSIC 자동 분류 사실도 함께 적힌다(§3.6).
    expect(row.error_message).toContain("1단계(축·프록시 구조 정의)");
    expect(row.error_message).toContain("KSIC");
    expect(
      (db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { c: number }).c,
    ).toBe(0);
    // 합성 등급 상한(C 캡)은 위 순수 함수 단위 테스트가 이미 고정한다 — 오프라인
    // 실행이 만드는 'completed + synthesized' 매트릭스는 더 이상 존재하지 않는다.
  }, 60000);
});

describe("D-3 link a hand-registered opportunity to an industry", () => {
  test("create and update accept industry_id; unknown ids are rejected; the S1 predicate then finds the matrix", async () => {
    const created = await call("/api/opportunities", "POST", {
      name: "hand-registered",
      industry_id: "does-not-exist",
    });
    expect(created.status).toBe(400);
    const ok = await call("/api/opportunities", "POST", { name: "hand-registered" });
    const id = ((await ok.json()) as { data: { id: string } }).data.id;
    expect(db.query("SELECT industry_id FROM opportunity WHERE id = ?").get(id)).toEqual({ industry_id: null });
    expect((await call(`/api/opportunities/${id}`, "PUT", { industry_id: "nope" })).status).toBe(400);
    const demoIndustry = (
      db.query("SELECT industry_id FROM opportunity WHERE id = ?").get(demo.opportunityId) as { industry_id: string }
    ).industry_id;
    expect((await call(`/api/opportunities/${id}`, "PUT", { industry_id: demoIndustry })).status).toBe(200);
    expect(db.query("SELECT industry_id FROM opportunity WHERE id = ?").get(id)).toEqual({ industry_id: demoIndustry });
    const list = (await (await call("/api/opportunities", "GET")).json()) as {
      data: Array<{ id: string; industry_id: string | null }>;
    };
    expect(list.data.find((o) => o.id === id)?.industry_id).toBe(demoIndustry);
    // The S1 predicate keys on this column: the matrix/chain of the linked industry no longer reads as missing.
    const s1 = evaluateProcess({ type: "opportunity", id }).requiredArtifacts;
    expect(s1).not.toContain("가치사슬 구조");
  });
});

describe("D-6 S1 competitive structure input", () => {
  test("a manual entry is stored where the S1 predicate reads it", async () => {
    const ind = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      ind,
      "c3-comp-ind",
      "c3-comp-ind",
      NOW,
    ]);
    const aid = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      aid,
      ind,
      "in_progress",
      "test",
      NOW,
    ]);
    // 결정 2·3 (design 2026-12-12-s1-consistency) — 바탕 매트릭스를 오프라인 실행이
    // 만들지 못한다(미설정 실행은 LLM 미설정 실패로 끝난다). 설계 권고대로 seed
    // 경로로 정합 매트릭스(결정 3 점검 통과분)를 등록한다 — 이 테스트의 대상은
    // competitive 입력이지 파이프라인이 아니다.
    const seedMatrix = {
      industryLabel: "c3-comp-ind",
      provenance: "llm-estimate",
      primarySource: {
        label: "시드 소스",
        url: "https://example.com/seed-source",
        origin: "pool",
        raw: { sizeB: 4, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: 4, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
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
    };
    const seeded = await call(`/api/market-overview/analyses/${aid}/seed`, "POST", seedMatrix);
    expect(seeded.status).toBe(201);
    const before = JSON.parse(
      (
        db
          .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
          .get(aid) as { payload: string }
      ).payload,
    ) as { matrix: { competitive?: unknown } };
    expect(before.matrix.competitive).toBeUndefined(); // seed: nothing derived

    expect(
      (await call(`/api/market-overview/analyses/${aid}/competitive`, "PUT", { structure: "", players: [] })).status,
    ).toBe(400);
    const res = await call(`/api/market-overview/analyses/${aid}/competitive`, "PUT", {
      structure: "상위 4개사 합계 46% — 과점 경쟁",
      players: [
        { name: "Naver", share_pct: 18 },
        { name: "Coupang", share_pct: 13 },
      ],
    });
    expect(res.status).toBe(201);
    const latest = db
      .query(
        "SELECT payload, data_confidence_grade g, version_no FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1",
      )
      .get(aid) as { payload: string; g: string; version_no: number };
    const matrix = (
      JSON.parse(latest.payload) as { matrix: { competitive: { structure: string; players: Array<{ name: string }> } } }
    ).matrix;
    expect(matrix.competitive.players.map((p) => p.name)).toEqual(["Naver", "Coupang"]);
    expect(latest.version_no).toBe(2);
    expect(latest.g).toBe("U"); // seeded llm-estimate (unsynthesized): entering a structure does not upgrade the grade

    // The S1 predicate: link an opportunity to this industry; "경쟁 구조" is no longer missing.
    const o = ulid();
    db.run("INSERT INTO opportunity (id, name, status, created_by, created_at, industry_id) VALUES (?,?,?,?,?,?)", [
      o,
      "comp-opp",
      "identified",
      "test",
      NOW,
      ind,
    ]);
    expect(evaluateProcess({ type: "opportunity", id: o }).requiredArtifacts).not.toContain("경쟁 구조");
  }, 60000);
});

describe("D-5 known-target entry", () => {
  test("the named target is pre-filled into S6, but S1–S4 still gate the deal", async () => {
    const res = await call("/api/opportunities", "POST", {
      name: "Emart eBay Korea",
      known_target: { company_name: "이베이코리아" },
    });
    expect(res.status).toBe(201);
    const { id, known_target_id } = ((await res.json()) as { data: { id: string; known_target_id: string } }).data;
    expect(known_target_id).toBeTruthy();
    const t = db
      .query("SELECT company_name, universe_note FROM brownfield_target WHERE opportunity_id = ?")
      .all(id) as Array<{ company_name: string; universe_note: string }>;
    expect(t).toHaveLength(1);
    expect(t[0].company_name).toBe("이베이코리아");
    expect(t[0].universe_note.startsWith("[알려진 대상]")).toBe(true);
    const lc = db
      .query(
        "SELECT field_path, locale, is_source FROM localized_content WHERE entity_type = 'opportunity_target_universe' AND entity_id = ? AND superseded_at IS NULL",
      )
      .all(id) as Array<{ field_path: string; locale: string; is_source: number }>;
    expect(lc).toContainEqual({ field_path: "/definition", locale: "ko", is_source: 1 });
    // Request-only translation policy: a source write enqueues no automatic localization job.
    expect(
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = ?",
          )
          .get(id) as { n: number }
      ).n,
    ).toBe(0);
    const localized = db
      .query(
        "SELECT field_path, locale, is_source, content FROM localized_content WHERE entity_type = 'opportunity_target_universe' AND entity_id = ? AND field_path = '/definition' AND superseded_at IS NULL",
      )
      .all(id) as Array<{ field_path: string; locale: string; is_source: number; content: string }>;
    expect(localized).toHaveLength(1);
    expect(localized[0]!.locale).toBe("ko");
    expect(localized[0]!.is_source).toBe(1);
    expect(localized[0]!.content).toContain("기반 검토");
    const ev = evaluateProcess({ type: "opportunity", id });
    expect(ev.currentStage).toBe("S1"); // nothing skipped
    expect(ev.completedStages).toEqual([]);
    expect((await oppGate(id, { gate: "target_screening", decision: "go" })).status).toBe(409);
    expect((await call("/api/opportunities", "POST", { name: "x", known_target: { company_name: " " } })).status).toBe(
      400,
    );
  });
});
