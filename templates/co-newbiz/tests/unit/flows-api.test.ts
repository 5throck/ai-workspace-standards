// @version 1.1.0
/**
 * GET /api/flows + GET /api/flows/runs — 플로우 콘솔 API (design
 * 2026-09-15-runtime-pm-agent-orchestration §6.5 / screen design 2026-10-24).
 * admin-business-read-guard.test.ts 와 동일한 nextRequest + 실제 SQLite 패턴.
 * 검증 범위: ADR-0146 읽기 게이트(admin 403 role_forbidden, viewer/analyst 통과),
 * 블루프린트 응답 형태(생성 프러젝션 전용), 런 장부 3단 확장·필터·커서,
 * 프로젝트 가시성(멤버십), 요약 집합(synthesis 실패 제외), 0170 인덱스.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-flows-api.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

const PASSWORDS: Record<string, string> = {
  root: testPassword("root-12345"),
  alice: testPassword("alice-12345"),
  bob: testPassword("bob-123456"),
  carol: testPassword("carol-123456"),
};
let adminCookie: string;
let analystCookie: string;
let viewerCookie: string;
let outsiderCookie: string; // 프로젝트 비멤버 analyst — 가시성 검증용

// 픽스처: alice이 멤버인 프로젝트 1개 + 기회 1개, 각각 런 3단(activity→agent)과
// llm_call_log 행. 시간 순서: OLDER < MID < NEWER — 커서 검증용.
// 기준 시각은 now 기준 상대 오프셋으로 계산한다(고정 날짜는 window=30d 요약이
// 롤링 윈도우라 시간 경과 시 픽스처가 윈도우 밖으로 밀려나는 시한폭탄이 된다 —
// 2026-10-31 실측: OLDER가 30일 경계를 넘어 summary.calls 3→2로 열외).
const DAY_MS = 24 * 60 * 60 * 1000;
const OLDER = new Date(Date.now() - 20 * DAY_MS).toISOString();
const MID = new Date(Date.now() - 10 * DAY_MS).toISOString();
const NEWER = new Date(Date.now() - 5 * DAY_MS).toISOString();
let projectId: string;
let opportunityId: string;

function seedRun(
  entityType: "project" | "opportunity",
  entityId: string,
  runId: string,
  stage: string,
  startedAt: string,
  status = "done",
) {
  db.run(
    `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      runId,
      entityType,
      entityId,
      entityType === "project" ? entityId : null,
      "2.10.1",
      stage,
      status,
      "agent",
      "alice",
      startedAt,
      startedAt,
    ],
  );
  db.run(
    `INSERT INTO activity_run (id, process_run_id, activity_id, status, source, started_at, finished_at) VALUES (?,?,?,?,?,?,?)`,
    [ulid(), runId, "market-research", status, "agent", startedAt, startedAt],
  );
  db.run(
    `INSERT INTO agent_run (id, process_run_id, activity_id, agent_key, status, source, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), runId, "market-research", "market-intelligence-agent", status, "agent", startedAt, startedAt],
  );
}

function seedCall(opts: {
  agentKey: string;
  purpose: string;
  ok?: number;
  source?: "llm" | "synthesis";
  contextType?: string | null;
  contextId?: string | null;
  createdAt: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: number | null;
  error?: string | null;
}) {
  db.run(
    `INSERT INTO llm_call_log (id, agent_key, purpose, context_type, context_id, source, provider, model, ok, error,
                               latency_ms, created_by, created_at, input_tokens, output_tokens, cost_usd)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      opts.agentKey,
      opts.purpose,
      opts.contextType ?? null,
      opts.contextId ?? null,
      opts.source ?? "llm",
      "openai",
      "gpt-test",
      opts.ok ?? 1,
      opts.error ?? null,
      100,
      "system",
      opts.createdAt,
      opts.inputTokens ?? null,
      opts.outputTokens ?? null,
      opts.costUsd ?? null,
    ],
  );
}

beforeAll(async () => {
  for (const [userId, role] of [
    ["root", "admin"],
    ["alice", "analyst"],
    ["bob", "viewer"],
    ["carol", "analyst"],
  ] as const) {
    await createUser(db, { userId, role, password: PASSWORDS[userId], createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  adminCookie = await loginCookie("root", testPassword("root-12345"));
  analystCookie = await loginCookie("alice", testPassword("alice-12345"));
  viewerCookie = await loginCookie("bob", testPassword("bob-123456"));
  outsiderCookie = await loginCookie("carol", testPassword("carol-123456"));

  projectId = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [projectId, "NP-FLOWS", NOW]);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [projectId, "alice", "lead", "root", NOW, "flows api test"],
  );

  opportunityId = ulid();
  seedRun("project", projectId, ulid(), "S8", NEWER);
  seedRun("opportunity", opportunityId, ulid(), "S3", MID);
  seedRun("project", projectId, ulid(), "S1", OLDER, "failed");

  // 카탈로그 purpose(pm-catalog.generated.ts의 정확한 문자열)와 미매핑 purpose.
  seedCall({
    agentKey: "market-intelligence-agent",
    purpose: "S1 시장규모 산정 — 근거 기반 도출",
    contextType: "project",
    contextId: projectId,
    createdAt: NEWER,
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.01,
  });
  seedCall({
    agentKey: "market-intelligence-agent",
    purpose: "S1 시장규모 산정 — 근거 기반 도출",
    contextType: "project",
    contextId: projectId,
    createdAt: MID,
    ok: 0,
    error: "boom",
  });
  seedCall({
    agentKey: "market-intelligence-agent",
    purpose: "외부 단발 목적",
    source: "synthesis",
    createdAt: OLDER,
    ok: 0,
    error: "synth fail — 요약 집계에서 제외되어야 한다",
  });
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

async function errCode(res: Response): Promise<string | undefined> {
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { error?: { code?: string } } | null;
  return body?.error?.code;
}

describe("GET /api/flows — blueprint (generated projections only)", () => {
  test("auth matrix: admin 403 role_forbidden, analyst/viewer 200 (ADR-0146)", async () => {
    for (const [cookie, status, code] of [
      [adminCookie, 403, "role_forbidden"],
      [analystCookie, 200, undefined],
      [viewerCookie, 200, undefined],
    ] as const) {
      const res = await req("/api/flows", { headers: { cookie } });
      expect(res.status).toBe(status);
      expect(await errCode(res)).toBe(code);
    }
    const res = await req("/api/flows");
    expect(res.status).toBe(401);
  });

  test("envelope + provenance + llmConfigured", async () => {
    const res = await req("/api/flows", { headers: { cookie: analystCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.specVersion).toBeTypeOf("string");
    expect(body.data.catalogVersion).toBeTypeOf("string");
    expect(body.data.sources.flowSpecYaml).toBeTypeOf("string");
    expect(typeof body.data.llmConfigured).toBe("boolean");
    expect(body.meta.as_of).toBeTypeOf("string");
  });

  test("12 stages with names, direct track projection, activities, agents, skills and prompts", async () => {
    const body = await req("/api/flows", { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    const stages = body.data.stages as Array<Record<string, unknown>>;
    expect(stages.map((s) => s.id)).toEqual([
      "S1",
      "S2",
      "S3",
      "S4",
      "S5",
      "S6",
      "S7",
      "S8",
      "S9",
      "S10",
      "S11",
      "S12",
    ]);
    // design 2026-10-25 §6.1: name·applicableTracks는 SPEC_STAGES 직접 투영이다 —
    // PM_CATALOG trackScope 합집합 유도(임시 방편)는 제거되었다. 모든 단계가
    // 스펙 값과 정확히 일치하는지 단언한다.
    const spec = (await import("js-yaml")).load(
      await Bun.file(join(PROJECT_ROOT, "process", "flow.spec.yaml")).text(),
    ) as {
      stages: Array<{ id: string; name: string; applicableTracks: string[] }>;
    };
    for (const [i, stage] of stages.entries()) {
      expect(typeof stage.name).toBe("string");
      expect((stage.name as string).length).toBeGreaterThan(0);
      expect(stage.name).toBe(spec.stages[i]!.name);
      expect(stage.applicableTracks).toEqual(spec.stages[i]!.applicableTracks);
      expect(Array.isArray(stage.activities)).toBe(true);
      for (const activity of stage.activities as Array<Record<string, unknown>>) {
        expect(typeof activity.agent).toBe("string");
        expect(Array.isArray(activity.skills)).toBe(true);
        expect(Array.isArray(activity.procedure)).toBe(true);
        for (const prompt of activity.prompts as Array<Record<string, unknown>>) {
          expect(typeof prompt.key).toBe("string");
          expect(typeof prompt.purpose).toBe("string");
        }
      }
    }
    // S6/S7은 greenfield에서 스킵되는 단계 — 직접 투영이 스펙 값을 그대로 운반한다.
    const s6 = stages.find((s) => s.id === "S6");
    expect((s6!.applicableTracks as string[]).sort()).toEqual(["brownfield"]);
  });

  test("stage outputs / requiredArtifacts are the spec's direct projection (arrays, never undefined)", async () => {
    const body = await req("/api/flows", { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    const stages = body.data.stages as Array<Record<string, unknown>>;
    const spec = (await import("js-yaml")).load(
      await Bun.file(join(PROJECT_ROOT, "process", "flow.spec.yaml")).text(),
    ) as { stages: Array<{ id: string; outputs?: string[]; requiredArtifacts?: string[] }> };
    expect(stages.length).toBe(spec.stages.length);
    for (const [i, stage] of stages.entries()) {
      // 계약: 두 필드는 항상 배열이다(스펙에 없는 단계도 undefined가 아니라 []).
      expect(Array.isArray(stage.outputs)).toBe(true);
      expect(Array.isArray(stage.requiredArtifacts)).toBe(true);
      expect(stage.outputs).toEqual(spec.stages[i]!.outputs ?? []);
      expect(stage.requiredArtifacts).toEqual(spec.stages[i]!.requiredArtifacts ?? []);
    }
    // v2.22.1 S1 산출물 2건 + v2.23.0 데이터 출처 검색 산출물 1건이 콘솔 페이로드에 그대로 실린다.
    const s1 = stages.find((s) => s.id === "S1")!;
    const outputs = s1.outputs as string[];
    expect(outputs.some((o) => o.startsWith("사람 보정 이력"))).toBe(true);
    expect(outputs.some((o) => o.startsWith("연계 산업 전파 알림"))).toBe(true);
    expect(outputs.some((o) => o.startsWith("외부 데이터 출처 검색·확보 기록"))).toBe(true);
    // Blueprint auto-projects the new S1 activity and its three prompts.
    const s1Activities = s1.activities as Array<{ id: string; prompts: Array<{ key: string; purpose: string }> }>;
    const acquisition = s1Activities.find((a) => a.id === "data-source-acquisition");
    expect(acquisition).toBeDefined();
    expect(acquisition!.prompts.map((p) => p.key).sort()).toEqual([
      "s1.search_excerpt_extract",
      "s1.search_excerpt_extract.anchor_full_text",
      "s1.search_excerpt_extract.anchor_snippet",
      "s1.search_excerpt_extract.forecast_snippet",
      "s1.search_excerpt_extract.full_text",
      "s1.search_excerpt_extract.search_assist",
      "s1.search_excerpt_extract.snippet",
      "s1.search_query_expand",
      "s1.search_reference_verify",
    ]);
  });

  test("specialistMarkers come from SPECIALIST_TRACK_AFFINITY (kind + note, awareness-only)", async () => {
    const body = await req("/api/flows", { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    const markers = body.data.specialistMarkers as Array<Record<string, unknown>>;
    expect(markers.length).toBe(3); // deal-shape-to-S7: S4.deal-shape-evaluation left the both-track affinity set
    for (const m of markers) {
      expect(typeof m.stageId).toBe("string");
      expect(typeof m.activityId).toBe("string");
      expect(["affinity", "scoped", "override"]).toContain(m.kind as string);
      expect((m.note as string).length).toBeGreaterThan(0);
    }
    const override = markers.find((m) => `${m.stageId}.${m.activityId}` === "S11.investment-structuring");
    expect(override!.kind).toBe("override");
    const kinds = markers.map((m) => m.kind).sort();
    expect(kinds).toEqual(["affinity", "override", "scoped"]);
  });

  test("dynamic items (agentKey null) and prompt system text, agents roster", async () => {
    const body = await req("/api/flows", { headers: { cookie: viewerCookie } }).then((r: Response) => r.json());
    const dynamic = (body.data.prompts as Array<Record<string, unknown>>).filter((p) => p.agentKey === null);
    const keys = dynamic.map((p) => p.key).sort();
    expect(keys).toContain("s8.business_case_prose");
    expect(keys).toContain("committee.position");
    const prose = (body.data.prompts as Array<Record<string, unknown>>).find((p) => p.key === "s8.business_case_prose");
    expect(typeof prose!.system).toBe("string");
    expect((prose!.system as string).length).toBeGreaterThan(0);
    const agents = body.data.agents as Array<Record<string, unknown>>;
    expect(agents.some((a) => a.key === "market-intelligence-agent")).toBe(true);
    expect(agents[0]).toHaveProperty("domain");
  });

  test("GET does not appendAudit (read-only route convention)", async () => {
    const before = (db.query("SELECT COUNT(*) AS c FROM audit_log").get() as { c: number }).c;
    await req("/api/flows", { headers: { cookie: analystCookie } });
    await req("/api/flows/runs", { headers: { cookie: analystCookie } });
    const after = (db.query("SELECT COUNT(*) AS c FROM audit_log").get() as { c: number }).c;
    expect(after).toBe(before);
  });
});

describe("GET /api/flows/runs — run ledger", () => {
  test("auth matrix: admin 403 role_forbidden, analyst/viewer 200 (ADR-0146)", async () => {
    for (const [cookie, status, code] of [
      [adminCookie, 403, "role_forbidden"],
      [analystCookie, 200, undefined],
      [viewerCookie, 200, undefined],
    ] as const) {
      const res = await req("/api/flows/runs", { headers: { cookie } });
      expect(res.status).toBe(status);
      expect(await errCode(res)).toBe(code);
    }
  });

  test("three sections with the run→activity→agent expansion inlined", async () => {
    const body = await req("/api/flows/runs", { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    const data = body.data;
    expect(typeof data.llmConfigured).toBe("boolean");
    expect(data.processRuns.length).toBe(3);
    expect(data.llmCalls.length).toBe(3);
    const expanded = data.processRuns.find((r: Record<string, unknown>) => r.stage === "S8");
    expect(expanded.activities.length).toBe(1);
    expect(expanded.activities[0].activity_id).toBe("market-research");
    expect(expanded.activities[0].agentRuns.length).toBe(1);
    expect(expanded.activities[0].agentRuns[0].agent_key).toBe("market-intelligence-agent");
    // llm_call 행은 0130 사용량 열을 그대로 노출한다.
    const call = data.llmCalls.find((c: Record<string, unknown>) => c.cost_usd !== null);
    expect(call.input_tokens).toBe(100);
    expect(call.output_tokens).toBe(50);
    expect(call.cost_usd).toBeCloseTo(0.01);
    expect(typeof call.catalogMatched).toBe("boolean");
  });

  test("project visibility: non-member analyst sees only opportunity runs", async () => {
    const body = await req("/api/flows/runs", { headers: { cookie: outsiderCookie } }).then((r: Response) => r.json());
    expect(body.data.processRuns.length).toBe(1);
    expect(body.data.processRuns[0].entity_type).toBe("opportunity");
    // 프로젝트 컨텍스트 llm_call도 가려진다(무컨텍스트 synthesis 1행만).
    expect(body.data.llmCalls.length).toBe(1);
  });

  test("filter: agentKey, ok, source, entityType+entityId", async () => {
    const byAgent = await req(`/api/flows/runs?agentKey=market-intelligence-agent`, {
      headers: { cookie: analystCookie },
    }).then((r: Response) => r.json());
    expect(byAgent.data.processRuns.length).toBe(3);
    expect(byAgent.data.llmCalls.length).toBe(3);

    const failures = await req(`/api/flows/runs?ok=0`, { headers: { cookie: analystCookie } }).then((r: Response) =>
      r.json(),
    );
    // 런 사상: failed process_run 1건 + llm 실패 2건(synthesis 실패 포함 — ok 필터는 소스를 가리지 않는다).
    expect(failures.data.processRuns.length).toBe(1);
    expect(failures.data.llmCalls.length).toBe(2);
    expect(failures.data.llmCalls.every((c: Record<string, unknown>) => c.ok === 0)).toBe(true);

    const llmOnly = await req(`/api/flows/runs?source=llm`, { headers: { cookie: analystCookie } }).then(
      (r: Response) => r.json(),
    );
    expect(llmOnly.data.llmCalls.length).toBe(2);

    const byEntity = await req(`/api/flows/runs?entityType=project&entityId=${projectId}`, {
      headers: { cookie: analystCookie },
    }).then((r: Response) => r.json());
    expect(byEntity.data.processRuns.length).toBe(2);
    expect(byEntity.data.llmCalls.length).toBe(2);
  });

  test("cursor: before returns strictly older rows; nextBefore meta feeds the next page", async () => {
    const first = await req(`/api/flows/runs?limit=2`, { headers: { cookie: analystCookie } }).then((r: Response) =>
      r.json(),
    );
    expect(first.data.processRuns.map((r: Record<string, unknown>) => r.stage)).toEqual(["S8", "S3"]);
    expect(first.meta.nextBefore.processRuns).toBe(MID);
    const second = await req(`/api/flows/runs?limit=2&before=${first.meta.nextBefore.processRuns}`, {
      headers: { cookie: analystCookie },
    }).then((r: Response) => r.json());
    expect(second.data.processRuns.map((r: Record<string, unknown>) => r.stage)).toEqual(["S1"]);
  });

  test("summary window: errors exclude synthesis, catalog provenance, per-stage error counts", async () => {
    const body = await req(`/api/flows/runs?window=30d`, { headers: { cookie: analystCookie } }).then((r: Response) =>
      r.json(),
    );
    const summary = body.data.summary;
    expect(summary.window).toBe("30d");
    expect(summary.calls).toBe(3);
    expect(summary.llmCalls).toBe(2); // synthesis 제외
    expect(summary.errors).toBe(1); // synthesis 실패는 오류율 분모·분자 모두 제외
    expect(summary.errorRate).toBeCloseTo(0.5);
    expect(summary.inputTokens + summary.outputTokens).toBe(150);
    expect(summary.costUsd).toBeCloseTo(0.01);
    // 카탈로그 purpose 매칭 실패 1건이 S1으로 귀속, synthesis 실패는 집계에서 제외.
    expect(summary.errorsByStage["S1"]).toBe(1);
    expect(summary.unmappedErrors).toBe(0);
  });

  test("invalid filters are 400 bad_request", async () => {
    for (const qs of ["ok=2", "source=banana", "entityType=project", "window=forever"]) {
      const res = await req(`/api/flows/runs?${qs}`, { headers: { cookie: analystCookie } });
      expect(res.status).toBe(400);
      expect(await errCode(res)).toBe("invalid_filter");
    }
  });

  test("limit clamps to 1..500 (audit-log convention)", async () => {
    const res = await req(`/api/flows/runs?limit=9999`, { headers: { cookie: analystCookie } });
    const body = await res.json();
    expect(body.meta.limit).toBe(500);
    const resZero = await req(`/api/flows/runs?limit=0`, { headers: { cookie: analystCookie } });
    expect((await resZero.json()).meta.limit).toBe(1);
  });

  test("includeDryRun=1 includes dry-run rows; the note appears only when the filter is off (Row 5 wiring)", async () => {
    const on = await req(`/api/flows/runs?includeDryRun=1`, { headers: { cookie: analystCookie } }).then(
      (r: Response) => r.json(),
    );
    expect(on.meta.includeDryRun).toBe(true);
    expect(on.meta.includeDryRunNote).toBeUndefined();
    const off = await req(`/api/flows/runs`, { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    expect(off.meta.includeDryRun).toBe(false);
    expect(off.meta.includeDryRunNote).toBeTypeOf("string");
    expect(off.meta.includeDryRunNote).toContain("includeDryRun=1");
    const offEn = await req(`/api/flows/runs`, {
      headers: { cookie: analystCookie, "accept-language": "en-US,en;q=0.9" },
    }).then((r: Response) => r.json());
    expect(offEn.meta.includeDryRunNote).toContain("excluded by default");
  });
});

describe("migration 0170 — idx_agent_run_agent_key", () => {
  test("index exists on agent_run(agent_key, started_at DESC)", () => {
    const row = db
      .query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_agent_run_agent_key'")
      .get() as { sql: string } | undefined;
    expect(row).toBeDefined();
    expect(row!.sql).toContain("agent_key");
    expect(row!.sql).toContain("started_at");
  });
});

describe("D-18 ledger filters, attribution, summary and searchRuns", () => {
  test("activityId/purpose/stageId filters, row detail/attribution, usageByActivity/byPurpose", async () => {
    const purpose = "S1 데이터 출처 검색 — 웹 발췌 시장규모 추출";
    const callId = ulid();
    const createdAt = new Date().toISOString();
    db.run(
      `INSERT INTO llm_call_log (id, agent_key, purpose, context_type, context_id, source, provider, model, ok, error,
                                 latency_ms, created_by, created_at, input_tokens, output_tokens, cost_usd, detail_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        callId,
        "market-intelligence-agent",
        purpose,
        "market_sizing_analysis",
        "analysis-d18",
        "llm",
        "openai",
        "gpt-test",
        1,
        null,
        120,
        "system",
        createdAt,
        111,
        22,
        0.02,
        JSON.stringify({
          search_run_id: "01JLEDGER",
          analysis_id: "analysis-d18",
          stage: "S1",
          step: "anchor",
          round: 2,
          role: "excerpt_extract",
          purposeDetail: "S1 step 2 — 웹 발췌 시장규모 추정 추출",
        }),
      ],
    );
    try {
      const byActivity = await req("/api/flows/runs?activityId=S1.data-source-acquisition&window=30d", {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(byActivity.data.llmCalls.map((c: Record<string, unknown>) => c.id)).toEqual([callId]);
      expect(byActivity.data.processRuns.length).toBe(0);
      const call = byActivity.data.llmCalls[0];
      expect(call.catalogMatched).toBe(true);
      expect(call.stageId).toBe("S1");
      expect(call.activityId).toBe("S1.data-source-acquisition");
      expect(call.detail).toMatchObject({
        search_run_id: "01JLEDGER",
        step: "anchor",
        round: 2,
        role: "excerpt_extract",
      });
      expect(call.purposeDetail).toBe("S1 step 2 — 웹 발췌 시장규모 추정 추출");
      expect(byActivity.data.summary.usageByActivity["S1.data-source-acquisition"]).toEqual({
        calls: 1,
        errors: 0,
        inputTokens: 111,
        outputTokens: 22,
        costUsd: 0.02,
      });
      expect(byActivity.data.summary.byPurpose[purpose]).toEqual({
        calls: 1,
        errors: 0,
        catalogMatched: true,
        group: null,
        lastAt: expect.any(String),
      });

      const byPurpose = await req(`/api/flows/runs?purpose=${encodeURIComponent(purpose)}&window=30d`, {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(byPurpose.data.llmCalls.map((c: Record<string, unknown>) => c.id)).toEqual([callId]);
      // Purpose filter applies to llm calls; process runs stay unfiltered (like source).
      expect(byPurpose.data.processRuns.length).toBe(3);

      const byStage = await req("/api/flows/runs?stageId=S1&window=30d", {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(byStage.data.processRuns.length).toBe(1);
      expect(byStage.data.llmCalls.length).toBe(3);
      expect(byStage.data.llmCalls.every((c: Record<string, unknown>) => c.stageId === "S1")).toBe(true);
      expect(byStage.data.llmCalls.some((c: Record<string, unknown>) => c.id === callId)).toBe(true);
      expect(byStage.data.summary.usageByActivity["S1.market-research"]).toBeDefined();
      expect(byStage.data.summary.usageByActivity["S1.data-source-acquisition"]).toBeDefined();
    } finally {
      db.run("DELETE FROM llm_call_log WHERE id = ?", [callId]);
    }
  });

  test("searchRuns: visibility, scrubbing, entity/activity filters, and analyses search_diagnostics", async () => {
    const indId = ulid();
    const aid = ulid();
    const failId = ulid();
    const oppId = ulid();
    const indName = `검색진단산업-${indId.slice(-6)}`;
    const analysisNoFailure = ulid();
    const publicIndId = ulid();
    const publicAid = ulid();
    const publicFailId = ulid();
    const publicOppId = ulid();
    const publicIndName = `공개검색산업-${publicIndId.slice(-6)}`;
    const search = {
      search_run_id: "01JSEARCHRUN",
      analysis_id: aid,
      geography: "domestic",
      locale: { gl: "kr", hl: "ko", locale_fallback: false },
      failed_at: NEWER,
      rounds: [
        {
          round: 1,
          queries: [
            {
              query: "수소 연료전지 국내 시장 규모",
              origin: "template",
              providers: [{ name: "tavily", status: "ok", resultCount: 5 }],
              resultCount: 5,
            },
          ],
          groundedCount: 0,
          skipped: [
            {
              url: "https://example.com/report.pdf?utm_source=newsletter",
              reason: "scope_mismatch",
              detail: "global only",
            },
          ],
        },
      ],
      candidates: [
        {
          title: "수소연료전지 산업 전망",
          url: "https://example.com/report?utm_source=x&ok=1",
          publisher: "○○연구원",
          credibilityTier: 2,
          category: "research_institute",
          status: "skipped",
          reason: "quote_not_found",
          lineage: {
            kind: "cited_reference",
            depth: 1,
            citedFromUrl: "https://example.com/citing?utm_medium=y",
            resolution: "explicit_url",
            verification: "unverified",
          },
          prompt: "RAW CANDIDATE PROMPT",
        },
      ],
      totals: { queries: 1, candidates: 1, fetches: 0, groundedItems: 0, llmExpansionCalls: 0, durationMs: 1234 },
      failure_causes: ["Tavily 쿼터 초과(432)"],
      prompt: "RAW SEARCH PROMPT",
      body: "FETCHED BODY TEXT",
      api_key: "sk-THIS-MUST-NOT-LEAK-12345",
      extra: { secret: "nested" },
    };
    const detail = JSON.stringify({ geography: "domestic", reason: "no_external_source", search });
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      indId,
      null,
      indName,
      indName,
      NOW,
    ]);
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      publicIndId,
      null,
      publicIndName,
      publicIndName,
      NOW,
    ]);
    // Project-linked industry (visible only to projects members: alice).
    db.run(
      "INSERT INTO opportunity (id, project_id, name, market_scope, status, created_by, created_at, industry_id) VALUES (?,?,?,?,?,?,?,?)",
      [oppId, projectId, "프로젝트 기회", indName, "identified", "test", NOW, indId],
    );
    // Public opportunity (no project) -> visible to any business actor.
    db.run(
      "INSERT INTO opportunity (id, project_id, name, market_scope, status, created_by, created_at, industry_id) VALUES (?,?,?,?,?,?,?,?)",
      [publicOppId, null, "공개 기회", publicIndName, "identified", "test", NOW, publicIndId],
    );
    for (const [aId, industry] of [
      [aid, indId],
      [analysisNoFailure, indId],
      [publicAid, publicIndId],
    ] as const) {
      db.run(
        `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, market_geography)
         VALUES (?,?,?,?,?,?,?,?)`,
        [aId, industry, "data_source_required", 2, "1.1.0", "test", NOW, "domestic"],
      );
    }
    db.run(
      `INSERT INTO market_sizing_run_failure (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [failId, indId, aid, 1, "data_source_required", "pipeline", detail, NOW, NEWER],
    );
    db.run(
      `INSERT INTO market_sizing_run_failure (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        publicFailId,
        publicIndId,
        publicAid,
        1,
        "data_source_required",
        "pipeline",
        JSON.stringify({
          search: {
            search_run_id: "01JPUBLIC",
            analysis_id: publicAid,
            geography: "global",
            locale: { gl: "us", hl: "en" },
            rounds: [],
            candidates: [],
            totals: { queries: 0, candidates: 0, fetches: 0, groundedItems: 0, llmExpansionCalls: 0, durationMs: 10 },
            failure_causes: [],
          },
        }),
        NOW,
        NEWER,
      ],
    );
    const cleanup = () => {
      db.run("DELETE FROM market_sizing_run_failure WHERE id IN (?,?)", [failId, publicFailId]);
      db.run("DELETE FROM market_sizing_analysis WHERE id IN (?,?,?)", [aid, analysisNoFailure, publicAid]);
      db.run("DELETE FROM opportunity WHERE id IN (?,?)", [oppId, publicOppId]);
      db.run("DELETE FROM md_industry WHERE id IN (?,?)", [indId, publicIndId]);
    };
    try {
      const analyst = await req("/api/flows/runs?window=30d", { headers: { cookie: analystCookie } }).then(
        (r: Response) => r.json(),
      );
      expect(analyst.data.searchRuns.map((r: Record<string, unknown>) => r.search_run_id)).toEqual(
        expect.arrayContaining(["01JSEARCHRUN", "01JPUBLIC"]),
      );
      const run = analyst.data.searchRuns.find((r: Record<string, unknown>) => r.search_run_id === "01JSEARCHRUN");
      expect(run).toMatchObject({
        analysis_id: aid,
        industry_name: indName,
        geography: "domestic",
        failed_at: NEWER,
        origins: ["template"],
        candidate_count: 1,
        skipped_count: 1,
        has_lineage: true,
        failure_causes: ["Tavily 쿼터 초과(432)"],
        totals: { queries: 1, candidates: 1, fetches: 0, groundedItems: 0, llmExpansionCalls: 0, durationMs: 1234 },
      });
      const runJson = JSON.stringify(run);
      expect(runJson).not.toContain("RAW SEARCH PROMPT");
      expect(runJson).not.toContain("RAW CANDIDATE PROMPT");
      expect(runJson).not.toContain("FETCHED BODY TEXT");
      expect(runJson).not.toContain("sk-THIS-MUST-NOT-LEAK");
      expect(runJson).not.toContain("utm_source");
      expect(runJson).not.toContain("utm_medium");
      expect(runJson).not.toContain("nested");
      expect(run.candidates[0].url).toBe("https://example.com/report?ok=1");
      expect(run.candidates[0].lineage.citedFromUrl).toBe("https://example.com/citing");
      expect(run.rounds[0].skipped[0].url).toBe("https://example.com/report.pdf");

      // Outsider (not a project member) does not see the project-linked analysis diagnostic.
      const outsider = await req("/api/flows/runs?window=30d", { headers: { cookie: outsiderCookie } }).then(
        (r: Response) => r.json(),
      );
      expect(outsider.data.searchRuns.map((r: Record<string, unknown>) => r.search_run_id)).toEqual(["01JPUBLIC"]);

      const filtered = await req("/api/flows/runs?activityId=S1.data-source-acquisition&window=30d", {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(filtered.data.searchRuns.length).toBeGreaterThanOrEqual(2);
      const notSearch = await req("/api/flows/runs?activityId=S1.market-research&window=30d", {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(notSearch.data.searchRuns).toEqual([]);
      const byEntity = await req(`/api/flows/runs?entityType=project&entityId=${projectId}&window=30d`, {
        headers: { cookie: analystCookie },
      }).then((r: Response) => r.json());
      expect(byEntity.data.searchRuns.map((r: Record<string, unknown>) => r.search_run_id)).toEqual(["01JSEARCHRUN"]);

      // Analyses detail additive search_diagnostics (same scrubbed view).
      const analysisRes = await req(`/api/market-overview/analyses/${aid}`, {
        headers: { cookie: analystCookie },
      });
      expect(analysisRes.status).toBe(200);
      const analysisBody = await analysisRes.json();
      const diagnostics = analysisBody.data.search_diagnostics;
      expect(diagnostics).toMatchObject({
        search_run_id: "01JSEARCHRUN",
        analysis_id: aid,
        geography: "domestic",
        locale: { gl: "kr", hl: "ko", locale_fallback: false },
        failure_causes: ["Tavily 쿼터 초과(432)"],
        totals: { queries: 1, candidates: 1, fetches: 0, groundedItems: 0, llmExpansionCalls: 0, durationMs: 1234 },
      });
      expect(diagnostics.rounds[0].queries[0]).toMatchObject({
        query: "수소 연료전지 국내 시장 규모",
        origin: "template",
        resultCount: 5,
      });
      expect(diagnostics.candidates[0].url).toBe("https://example.com/report?ok=1");
      expect(JSON.stringify(diagnostics)).not.toContain("RAW SEARCH PROMPT");
      expect(JSON.stringify(diagnostics)).not.toContain("sk-THIS-MUST-NOT-LEAK");
      expect(JSON.stringify(diagnostics)).not.toContain("utm_source");

      const noFailureRes = await req(`/api/market-overview/analyses/${analysisNoFailure}`, {
        headers: { cookie: analystCookie },
      });
      expect(noFailureRes.status).toBe(200);
      expect((await noFailureRes.json()).data.search_diagnostics).toBeNull();
    } finally {
      cleanup();
    }
  });
});

// 1.1.0 — prompt coverage (design 2026-12-16-flow-console-prompt-coverage): registry prompts with
// no flow.spec activity surface as promptGroups in the blueprint and as group buckets in the ledger.
describe("prompt coverage — promptGroups + ledger group attribution", () => {
  test("GET /api/flows: every registry prompt is on an activity or in a promptGroup, with agent/tier/dry-run", async () => {
    const body = await req("/api/flows", { headers: { cookie: analystCookie } }).then((r: Response) => r.json());
    const onActivity = new Set<string>();
    for (const stage of body.data.stages as Array<{ activities: Array<{ prompts: Array<{ key: string }> }> }>) {
      for (const a of stage.activities) for (const p of a.prompts) onActivity.add(p.key);
    }
    const groups = body.data.promptGroups as Array<{
      id: string;
      prompts: Array<{
        key: string;
        agentKey: string | null;
        agentTier: string | null;
        purpose: string;
        purposeShared: boolean;
        dryRun: { eligible: boolean; reason: string | null };
      }>;
    }>;
    expect(groups.map((g) => g.id)).toEqual(["platform", "committee"]);
    const inGroup = new Map<string, string>();
    for (const g of groups) for (const p of g.prompts) inGroup.set(p.key, g.id);
    const registry = (
      JSON.parse(await Bun.file(join(PROJECT_ROOT, "app/web-next/prompts/prompts.json")).text()) as {
        prompts: Array<{ key: string; kind?: string }>;
      }
    ).prompts
      .filter((p) => (p.kind ?? "prompt") !== "fragment")
      .map((p) => p.key);
    for (const key of registry) {
      expect(onActivity.has(key) || inGroup.has(key)).toBe(true);
      expect(onActivity.has(key) && inGroup.has(key)).toBe(false); // exactly one home
    }
    // platform group: the previously unmapped non-committee prompts; committee group: committee.*.
    for (const key of [
      "opportunity.gate_brief",
      "project.gate_brief",
      "pm.query_classify",
      "pm.flow_suggest",
      "s10.site_regulatory_draft",
    ]) {
      expect(inGroup.get(key)).toBe("platform");
    }
    for (const [key, id] of inGroup) expect(key.startsWith("committee.")).toBe(id === "committee");
    // every committee prompt is dynamic -> excluded from dry runs with a reason; static ones are eligible with a tier.
    for (const g of groups) {
      for (const p of g.prompts) {
        if (p.agentKey === null) {
          expect(p.dryRun).toEqual({ eligible: false, reason: "dynamic_agent" });
          expect(p.agentTier).toBeNull();
        } else {
          expect(p.dryRun).toEqual({ eligible: true, reason: null });
          expect(["high", "medium", "low"]).toContain(p.agentTier as string);
        }
      }
    }
    // the two gate briefs share one purpose string -> flagged so ledger counts are not misread.
    const gate = groups.find((g) => g.id === "platform")!.prompts.filter((p) => p.key.endsWith(".gate_brief"));
    expect(gate.length).toBe(2);
    expect(gate.every((p) => p.purposeShared)).toBe(true);
    // the flat prompts list carries the group and the system body (text viewer works for these entries).
    const flat = body.data.prompts as Array<{ key: string; group: string; system: string | null }>;
    expect(flat.find((p) => p.key === "committee.agenda")).toMatchObject({ group: "committee" });
    expect(flat.find((p) => p.key === "committee.agenda")!.system).toBeTypeOf("string");
    expect(flat.find((p) => p.key === "s2.discover")!.group).toBe("activity");
  });

  test("ledger: no-activity prompt purposes land in group buckets, not 'unmapped'", async () => {
    const { PM_CATALOG } = await import("../../app/web-next/lib/pm-catalog.generated.ts");
    const platformPurpose = PM_CATALOG["pm.query_classify" as keyof typeof PM_CATALOG].purpose;
    const committeePurpose = PM_CATALOG["committee.agenda" as keyof typeof PM_CATALOG].purpose;
    const at = new Date(Date.now() - 1 * DAY_MS).toISOString();
    const later = new Date(Date.now() - 1000).toISOString();
    seedCall({ agentKey: "pm", purpose: platformPurpose, createdAt: at });
    seedCall({ agentKey: "pm", purpose: platformPurpose, createdAt: later, ok: 0, error: "boom" });
    seedCall({ agentKey: "process-governance-manager", purpose: committeePurpose, createdAt: at });
    seedCall({ agentKey: "pm", purpose: "completely unknown purpose", createdAt: at, ok: 0, error: "x" });

    const res = await req("/api/flows/runs?window=30d&limit=200", { headers: { cookie: analystCookie } });
    const { summary, llmCalls } = (await res.json()).data as {
      summary: Record<string, any>;
      llmCalls: Array<{
        purpose: string;
        promptGroup: string | null;
        catalogMatched: boolean;
        activityId: string | null;
      }>;
    };
    expect(summary.usageByActivity["group:platform"].calls).toBe(2);
    expect(summary.usageByActivity["group:committee"].calls).toBe(1);
    expect(summary.usageByActivity.unmapped.calls).toBe(2); // fixture's synthesis call + the unknown purpose; never a group purpose
    expect(summary.byPurpose[platformPurpose]).toMatchObject({
      calls: 2,
      errors: 1,
      group: "platform",
      catalogMatched: true,
    });
    expect(summary.byPurpose[platformPurpose].lastAt).toBe(later);
    expect(summary.byPurpose["completely unknown purpose"].group).toBeNull();
    expect(summary.errorsByGroup).toEqual({ platform: 1 });
    expect(summary.unmappedErrors).toBe(1); // the unknown-purpose failure, not the platform one
    const row = llmCalls.find((c) => c.purpose === committeePurpose)!;
    expect(row).toMatchObject({ promptGroup: "committee", catalogMatched: true, activityId: null });
    expect(llmCalls.find((c) => c.purpose === "completely unknown purpose")!.promptGroup).toBeNull();

    // the ledger filter accepts the group bucket and returns only that group's calls.
    const filtered = await req("/api/flows/runs?window=30d&limit=200&activityId=group:committee", {
      headers: { cookie: analystCookie },
    });
    const f = (await filtered.json()).data as { llmCalls: Array<{ purpose: string }>; processRuns: unknown[] };
    expect(f.llmCalls.length).toBe(1);
    expect(f.llmCalls[0]!.purpose).toBe(committeePurpose);
    expect(f.processRuns).toEqual([]);
  });
});
