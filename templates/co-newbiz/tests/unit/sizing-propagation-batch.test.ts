/**
 * Batch reflection of propagation notices (design 2026-12-12-s1-consistency §6.6
 * "병렬 처리", §6.8 delayed items ①②③④; tests §8.5).
 *
 * What this file pins:
 *  - the work unit: ONE industry (analysis) = ONE `execution_job`, so several notices
 *    of one analysis travel in one job and several industries travel as several jobs;
 *  - the batch is a first-class record and the per-industry status is read from
 *    `execution_job.status` (never a second copy of the state);
 *  - the caps and where their numbers come from (5 industries = the linked-industry
 *    queue's existing selection cap; 375 LLM calls = 5 × 3 attempts × 25 calls/run);
 *  - explicit rejection codes: batch_empty / batch_too_large / batch_item_not_open /
 *    batch_item_not_actionable / not_found;
 *  - the 429 breaker: three rate-limit failures inside the 10-minute window refuse the
 *    SUBMISSION (429 + retry_after_sec) and create nothing; rows older than the window
 *    do not count (the reset condition).
 * The pipeline is never run here (no LLM in the environment) — the worker/handler side
 * is `execution-job-rerun-lock.test.ts`.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-sizing-propagation-batch.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const k of ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"]) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { submitJob, completeJob, failJob, DEFAULT_JOB_MAX_RETRY } = await import(
  "../../app/web-next/lib/execution-jobs.ts"
);
const {
  PROPAGATION_BATCH_MAX_INDUSTRIES,
  PROPAGATION_BATCH_MAX_ATTEMPTS,
  PROPAGATION_BATCH_COST_CAP_LLM_CALLS,
  SIZING_RUN_LLM_CALLS,
  planPropagationBatch,
} = await import("../../app/web-next/lib/sizing-propagation-batch.ts");
const { llmBreakerState, LLM_BREAKER_WINDOW_MS } = await import("../../app/web-next/lib/llm-breaker.ts");

const NOW = new Date().toISOString();
let cookie = "";
let viewerCookie = "";

beforeAll(async () => {
  await createUser(db, {
    userId: "batch-analyst",
    role: "analyst",
    password: testPassword("batch-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "batch-analyst", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "batch-viewer",
    role: "viewer",
    password: testPassword("batch-viewer-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "batch-viewer", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "batch-analyst", password: testPassword("batch-analyst-123") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
  const viewer = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "batch-viewer", password: testPassword("batch-viewer-123") }),
  });
  viewerCookie = (viewer.headers.getSetCookie()[0] ?? "").split(";")[0];
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, method: string, body?: unknown, as: "analyst" | "viewer" = "analyst") =>
  nextRequest(path, {
    method,
    headers: { cookie: as === "analyst" ? cookie : viewerCookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const err = async (res: Response): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await res.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

function industry(name: string): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, name, name, NOW]);
  return id;
}

/** 완료 분석 + 버전 1건 — 배치가 붙는 최소 형태. */
function completedAnalysis(industryId: string, opts: { geography?: string | null } = {}): string {
  const aid = ulid();
  const geography = opts.geography === undefined ? "global" : opts.geography;
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at, market_geography) VALUES (?,?,?,?,?,?,?)",
    [aid, industryId, "completed", "test", NOW, NOW, geography],
  );
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [ulid(), aid, 1, JSON.stringify({ matrix: {}, stepSummaries: [] }), "v1", "test", NOW],
  );
  return aid;
}

/** 전파 항목 1건 직접 삽입 — 라우트 계약만 보는 테스트라 보정 경로를 돌리지 않는다. */
function item(
  industryId: string,
  analysisId: string,
  opts: { relation?: string; state?: string; root?: string; lastError?: string } = {},
): string {
  const id = ulid();
  const relation = opts.relation ?? "전방";
  const depth = relation === "전방" || relation === "후방" ? 1 : 2;
  const rootIndustry = opts.root ?? industry(`원점-${id.slice(-6)}`);
  const state = opts.state ?? "open";
  db.run(
    `INSERT INTO market_sizing_propagation
       (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, last_error, created_at, settled_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      industryId,
      analysisId,
      `root-${id.slice(-6)}`,
      rootIndustry,
      relation,
      depth,
      JSON.stringify({
        anchor: { from: 1, to: 2 },
        bottomUpCagr: { from: 1, to: 2 },
        weightedCagr: { from: 1, to: 2 },
      }),
      state,
      opts.lastError ?? null,
      NOW,
      state === "done" || state === "dismissed" ? NOW : null,
    ],
  );
  return id;
}

/** 분석 하나 + 항목 하나(반영 필요) — 배치 행 하나를 만드는 최소 단위. */
function industryWithItem(name: string, relation = "전방"): { industryId: string; analysisId: string; itemId: string } {
  const industryId = industry(name);
  const analysisId = completedAnalysis(industryId);
  return { industryId, analysisId, itemId: item(industryId, analysisId, { relation }) };
}

/** Non-null row pick — a missing row is a broken fixture, not a finding to assert away. */
function pick<T>(rows: T[], match: (row: T) => boolean, what: string): T {
  const hit = rows.find(match);
  if (!hit) throw new Error(`fixture row not found: ${what}`);
  return hit;
}

const count = (sql: string, ...params: string[]): number => (db.query(sql).get(...params) as { c: number }).c;

const jobCount = (): number => count("SELECT COUNT(*) c FROM execution_job");
const batchCount = (): number => count("SELECT COUNT(*) c FROM market_sizing_propagation_batch");
const stateOf = (itemId: string): string =>
  (db.query("SELECT state FROM market_sizing_propagation WHERE id = ?").get(itemId) as { state: string }).state;

describe("상한의 숫자와 출처 (§6.8 ③)", () => {
  test("산업 5 · 시도 15 · 비용 상한 375는 저장소의 기존 수에서 나온다", () => {
    // 5 = 연계 산업 대기 큐의 선택 상한(LinkCandidatesModal / upTo5ItemsCan).
    expect(PROPAGATION_BATCH_MAX_INDUSTRIES).toBe(5);
    // 2 = execution_jobs.ts의 DEFAULT_JOB_MAX_RETRY(첫 실행 + 재시도 2 = 시도 3회).
    expect(DEFAULT_JOB_MAX_RETRY).toBe(2);
    // 25 = 설계 §6.6 item 5의 산업당 호출 수(JSON 15 + 단계 요약 10).
    expect(SIZING_RUN_LLM_CALLS).toBe(25);
    expect(PROPAGATION_BATCH_MAX_ATTEMPTS).toBe(PROPAGATION_BATCH_MAX_INDUSTRIES * (1 + DEFAULT_JOB_MAX_RETRY));
    expect(PROPAGATION_BATCH_COST_CAP_LLM_CALLS).toBe(PROPAGATION_BATCH_MAX_ATTEMPTS * SIZING_RUN_LLM_CALLS);
    expect(PROPAGATION_BATCH_COST_CAP_LLM_CALLS).toBe(375);
  });

  test("계획은 산업 수와 최악 호출 수를 함께 낸다", () => {
    const a = industryWithItem("계획A");
    const b = industryWithItem("계획B");
    const plan = planPropagationBatch(db, [a.itemId, b.itemId]);
    expect(plan.rows.length).toBe(2);
    expect(plan.itemCount).toBe(2);
    expect(plan.estimatedLlmCalls).toBe(2 * 3 * SIZING_RUN_LLM_CALLS);
    expect(plan.costCapLlmCalls).toBe(PROPAGATION_BATCH_COST_CAP_LLM_CALLS);
  });
});

describe("제출 — 작업 단위는 산업 하나 (§6.6)", () => {
  test("분석별로 작업 1건, 항목은 그 작업으로 묶이고 rerun_started로 전이한다", async () => {
    const b = industryWithItem("제출B");
    // 같은 분석의 두 번째 항목 — 원점이 다르면 둘 다 정당하다(§6.3). 깊이 2 = 전전방(반영 필요).
    const second = item(b.industryId, b.analysisId, { relation: "전전방" });
    const c = industryWithItem("제출C");

    const jobsBefore = jobCount();
    const res = await call("/api/market-overview/propagation-batches", "POST", {
      item_ids: [b.itemId, second, c.itemId],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { batch_id: string; jobs: Array<{ analysis_id: string; job_id: string; reused_job: boolean }> };
      meta: { maxIndustries: number; maxLlmCalls: number; jobs: number };
    };
    // 산업 2개 → 작업 2건(항목 3건이 아니라).
    expect(body.data.jobs.length).toBe(2);
    expect(body.meta.jobs).toBe(2);
    expect(body.meta.maxIndustries).toBe(5);
    expect(body.meta.maxLlmCalls).toBe(375);
    expect(jobCount()).toBe(jobsBefore + 2);
    // 항목 전이는 같은 트랜잭션 — 셋 다 rerun_started.
    expect(stateOf(b.itemId)).toBe("rerun_started");
    expect(stateOf(second)).toBe("rerun_started");
    expect(stateOf(c.itemId)).toBe("rerun_started");
    // 한 작업이 두 항목을 함께 싣는다(항목마다 작업을 만들지 않는다).
    const job = db
      .query("SELECT payload_json FROM execution_job WHERE id = ?")
      .get(pick(body.data.jobs, (j) => j.analysis_id === b.analysisId, "job b").job_id) as { payload_json: string };
    const payload = JSON.parse(job.payload_json) as { propagationItemIds: string[]; expectedLatestVersionNo: number };
    expect(payload.propagationItemIds.sort()).toEqual([b.itemId, second].sort());
    expect(payload.expectedLatestVersionNo).toBe(1);
    // 감사 — 항목마다 전이 1건 + 배치 1건.
    expect(
      count(
        "SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_propagation.batch_submitted' AND target = ?",
        body.data.batch_id,
      ),
    ).toBe(1);
    expect(
      count(
        "SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_propagation.rerun_started' AND target = ?",
        b.itemId,
      ),
    ).toBe(1);
    expect(batchCount()).toBe(1);
  });

  test("같은 분석의 대기 작업이 있으면 새 작업을 만들지 않고 항목을 덧붙인다", async () => {
    const d = industryWithItem("제출D");
    const existing = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: { analysisId: d.analysisId, propagationItemIds: [], expectedLatestVersionNo: 1 },
      resourceClass: "llm",
      createdBy: "test",
      timeoutSec: 1800,
    });
    const jobsBefore = jobCount();
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [d.itemId] });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { jobs: Array<{ job_id: string; reused_job: boolean }> } };
    expect(jobCount()).toBe(jobsBefore);
    expect(body.data.jobs[0].job_id).toBe(existing.id);
    expect(body.data.jobs[0].reused_job).toBe(true);
    const payload = JSON.parse(
      (db.query("SELECT payload_json FROM execution_job WHERE id = ?").get(existing.id) as { payload_json: string })
        .payload_json,
    ) as { propagationItemIds: string[] };
    expect(payload.propagationItemIds).toContain(d.itemId);
  });

  test("거부 코드 — 빈 선택·참고 방향·닫힌 항목·없는 항목·상한 초과·역할", async () => {
    const empty = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [] });
    expect(empty.status).toBe(400);
    expect((await err(empty)).code).toBe("batch_empty");

    const missing = await call("/api/market-overview/propagation-batches", "POST", { item_ids: ["nope"] });
    expect(missing.status).toBe(404);

    const reference = industryWithItem("참고E", "후방");
    const notActionable = await call("/api/market-overview/propagation-batches", "POST", {
      item_ids: [reference.itemId],
    });
    expect(notActionable.status).toBe(400);
    expect((await err(notActionable)).code).toBe("batch_item_not_actionable");

    const closed = industryWithItem("닫힘F");
    db.run(
      "UPDATE market_sizing_propagation SET state = 'dismissed', dismissed_by = 'test', dismissed_reason = 'test', settled_at = ? WHERE id = ?",
      [NOW, closed.itemId],
    );
    const notOpen = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [closed.itemId] });
    expect(notOpen.status).toBe(409);
    expect((await err(notOpen)).code).toBe("batch_item_not_open");

    // 산업 6개 — 상한 5를 넘으면 아무것도 만들지 않는다.
    const six = Array.from({ length: 6 }, (_, i) => industryWithItem(`상한${i}`));
    const jobsBefore = jobCount();
    const batchesBefore = batchCount();
    const tooLarge = await call("/api/market-overview/propagation-batches", "POST", {
      item_ids: six.map((s) => s.itemId),
    });
    expect(tooLarge.status).toBe(400);
    const tooLargeErr = await err(tooLarge);
    expect(tooLargeErr.code).toBe("batch_too_large");
    expect(tooLargeErr.details?.max).toBe(5);
    expect(jobCount()).toBe(jobsBefore);
    expect(batchCount()).toBe(batchesBefore);
    expect(stateOf(six[0].itemId)).toBe("open");

    const viewer = await call(
      "/api/market-overview/propagation-batches",
      "POST",
      { item_ids: [six[0].itemId] },
      "viewer",
    );
    expect(viewer.status).toBe(403);
  });

  test("본문 모양이 틀리면 item_ids_required", async () => {
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [1, 2] });
    expect(res.status).toBe(400);
    expect((await err(res)).code).toBe("item_ids_required");
  });

  test("legacy target analysis (market_geography IS NULL) → 409 geography_confirmation_required with analysis_ids", async () => {
    const legacyIndustry = industry("레거시 대상 산업");
    const legacyAnalysis = completedAnalysis(legacyIndustry, { geography: null });
    const legacyItem = item(legacyIndustry, legacyAnalysis, { relation: "전방" });
    const stored = industryWithItem("저장 범위 대상 산업");

    const jobsBefore = jobCount();
    const batchesBefore = batchCount();
    const res = await call("/api/market-overview/propagation-batches", "POST", {
      item_ids: [legacyItem, stored.itemId],
    });
    expect(res.status).toBe(409);
    const body = await err(res);
    expect(body.code).toBe("geography_confirmation_required");
    expect(body.details?.analysis_ids).toEqual([legacyAnalysis]);
    expect(jobCount()).toBe(jobsBefore);
    expect(batchCount()).toBe(batchesBefore);
    expect(stateOf(legacyItem)).toBe("open");
    expect(stateOf(stored.itemId)).toBe("open");

    // Once the geography is declared, the same batch goes through.
    db.run("UPDATE market_sizing_analysis SET market_geography = 'domestic' WHERE id = ?", [legacyAnalysis]);
    const retry = await call("/api/market-overview/propagation-batches", "POST", {
      item_ids: [legacyItem, stored.itemId],
    });
    expect(retry.status).toBe(201);
  });

  test("calibration-cycle guard: legacy completed analysis → 409 geography_confirmation_required", async () => {
    const ind = industry("보정 사이클 대상 산업");
    const legacyAid = completedAnalysis(ind, { geography: null });
    const jobsBefore = jobCount();
    const legacy = await call(`/api/market-overview/industry/${ind}/calibration-cycle`, "POST", {});
    expect(legacy.status).toBe(409);
    const body = await err(legacy);
    expect(body.code).toBe("geography_confirmation_required");
    expect(body.details?.analysis_ids).toEqual([legacyAid]);
    expect(jobCount()).toBe(jobsBefore);

    db.run("UPDATE market_sizing_analysis SET market_geography = 'global' WHERE id = ?", [legacyAid]);
    const okRes = await call(`/api/market-overview/industry/${ind}/calibration-cycle`, "POST", {});
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { data: { jobs: Array<{ id: string; status: string }> } };
    expect(okBody.data.jobs.length).toBe(1);
  });
});

describe("상태 화면 — 작업 상태를 읽는다 (§6.6 item 9)", () => {
  test("대기·진행·완료·실패가 작업 큐 상태에서 유도되고 실패 사유가 실린다", async () => {
    const b = industryWithItem("상태B");
    const c = industryWithItem("상태C");
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [b.itemId, c.itemId] });
    const body = (await res.json()) as {
      data: { batch_id: string; jobs: Array<{ analysis_id: string; job_id: string }> };
    };
    const batchId = body.data.batch_id;
    const jobB = pick(body.data.jobs, (j) => j.analysis_id === b.analysisId, "job b").job_id;
    const jobC = pick(body.data.jobs, (j) => j.analysis_id === c.analysisId, "job c").job_id;

    const waiting = (await (await call(`/api/market-overview/propagation-batches/${batchId}`, "GET")).json()) as {
      data: {
        states: Record<string, number>;
        rows: Array<{
          analysis_id: string;
          state: string;
          items: Array<{ id: string; state: string }>;
          last_error: string | null;
        }>;
      };
    };
    expect(waiting.data.states.waiting).toBe(2);
    expect(pick(waiting.data.rows, (r) => r.analysis_id === b.analysisId, "waiting row b").state).toBe("waiting");
    expect(
      pick(waiting.data.rows, (r) => r.analysis_id === b.analysisId, "waiting row b").items.map((i) => i.id),
    ).toContain(b.itemId);

    db.run("UPDATE execution_job SET status = 'running' WHERE id = ?", [jobB]);
    completeJob(db, jobC, { analysisId: c.analysisId });
    const mixed = (await (await call(`/api/market-overview/propagation-batches/${batchId}`, "GET")).json()) as {
      data: { states: Record<string, number>; rows: Array<{ analysis_id: string; state: string }> };
    };
    expect(pick(mixed.data.rows, (r) => r.analysis_id === b.analysisId, "running row b").state).toBe("running");
    expect(pick(mixed.data.rows, (r) => r.analysis_id === c.analysisId, "done row c").state).toBe("done");

    failJob(db, jobB, "LLM HTTP 429: rate limited by the provider (retry-after 30)", { noRetry: true });
    const failed = (await (await call(`/api/market-overview/propagation-batches/${batchId}`, "GET")).json()) as {
      data: {
        states: Record<string, number>;
        rows: Array<{ analysis_id: string; state: string; last_error: string | null }>;
      };
    };
    expect(failed.data.states.failed).toBe(1);
    const failedRow = pick(failed.data.rows, (r) => r.analysis_id === b.analysisId, "failed row b");
    expect(failedRow.state).toBe("failed");
    expect(failedRow.last_error).toContain("429");
    // 항목은 rerun_started로 남는다(결정 2의 정지 경로) — 화면이 그 사실을 읽을 수 있다.
    expect(stateOf(b.itemId)).toBe("rerun_started");
  });

  test("항목의 last_error도 실패 사유로 읽힌다(작업 오류가 비었을 때)", async () => {
    const b = industryWithItem("사유B");
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [b.itemId] });
    const body = (await res.json()) as { data: { batch_id: string; jobs: Array<{ job_id: string }> } };
    db.run("UPDATE market_sizing_propagation SET last_error = ? WHERE id = ?", [
      "결정 2 정지 — 3단계 호출 실패",
      b.itemId,
    ]);
    completeJob(db, body.data.jobs[0].job_id, { analysisId: b.analysisId });
    const view = (await (
      await call(`/api/market-overview/propagation-batches/${body.data.batch_id}`, "GET")
    ).json()) as {
      data: { rows: Array<{ last_error: string | null }> };
    };
    expect(view.data.rows[0].last_error).toContain("결정 2 정지");
  });

  test("알 수 없는 배치와 분석 상세의 propagation_batch", async () => {
    const unknown = await call("/api/market-overview/propagation-batches/nope", "GET");
    expect(unknown.status).toBe(404);

    const b = industryWithItem("상세B");
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [b.itemId] });
    const body = (await res.json()) as { data: { batch_id: string } };
    const detail = (await (await call(`/api/market-overview/analyses/${b.analysisId}`, "GET")).json()) as {
      data: { propagation_batch: { id: string; rows: Array<{ analysis_id: string }> } | null };
    };
    expect(detail.data.propagation_batch?.id).toBe(body.data.batch_id);
    expect(detail.data.propagation_batch?.rows.map((r) => r.analysis_id)).toContain(b.analysisId);
  });
});

describe("429 차단기 — 제출에서 막는다 (§6.6 item 5)", () => {
  const rateLimitRow = (createdAt: string) => {
    db.run(
      `INSERT INTO llm_call_log (id, agent_key, purpose, source, provider, model, ok, error, latency_ms, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        "market-intelligence-agent",
        "429 test",
        "synthesis",
        "test",
        "test",
        0,
        "LLM HTTP 429: rate limited by the provider",
        5,
        "system",
        createdAt,
      ],
    );
  };

  test("10분 안의 429 3건이면 제출을 429 llm_rate_limited로 거절하고 아무것도 만들지 않는다", async () => {
    db.run("DELETE FROM llm_call_log");
    const b = industryWithItem("차단B");
    const now = Date.now();
    for (const offset of [0, 1000, 2000]) rateLimitRow(new Date(now - offset).toISOString());

    const breaker = llmBreakerState(db, new Date(now));
    expect(breaker.open).toBe(true);
    expect(breaker.rate_limit_failures).toBe(3);
    expect(breaker.retry_after_sec).toBeGreaterThan(590);
    expect(breaker.retry_after_sec).toBeLessThanOrEqual(600);

    const jobsBefore = jobCount();
    const res = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [b.itemId] });
    expect(res.status).toBe(429);
    const body = (await err(res)) as { code: string; details?: { retry_after_sec?: number } };
    expect(body.code).toBe("llm_rate_limited");
    expect(body.details?.retry_after_sec).toBeGreaterThan(0);
    expect(jobCount()).toBe(jobsBefore);
    expect(stateOf(b.itemId)).toBe("open");

    // 리셋 조건 — 창(10분) 밖으로 나간 실패는 세지 않는다.
    db.run("DELETE FROM llm_call_log");
    rateLimitRow(new Date(now - LLM_BREAKER_WINDOW_MS - 60_000).toISOString());
    rateLimitRow(new Date(now - 1000).toISOString());
    rateLimitRow(new Date(now - 2000).toISOString());
    const after = llmBreakerState(db, new Date(now));
    expect(after.rate_limit_failures).toBe(2);
    expect(after.open).toBe(false);
    const retry = await call("/api/market-overview/propagation-batches", "POST", { item_ids: [b.itemId] });
    expect(retry.status).toBe(201);
  });
});
