/**
 * Re-analysis job handler — per-industry lock, idempotent retry, 429 stop
 * (design 2026-12-12-s1-consistency §6.6 items 3–6, §6.8 delayed item ②).
 *
 * What this file pins:
 *  - **Lock**: entering re-analysis is a CONDITIONAL update
 *    (`WHERE id = ? AND status <> 'in_progress' AND rerun_in_progress = 0`). A second
 *    worker that finds the flag already set finishes the job as `already_running`
 *    (success, no retry) instead of running a second pipeline over the same analysis.
 *  - **Idempotent retry**: a job whose payload `expectedLatestVersionNo` is older than
 *    the stored latest version did its save on a previous attempt — it does not create
 *    a second version and does not re-run the pipeline.
 *  - **429**: an open provider breaker (`llm_call_log` 429 rows inside the 10-minute
 *    window) stops the job with `NonRetryableJobError`; a pipeline failure whose reason
 *    carries `LLM HTTP 429` does the same, and the notice keeps `rerun_started` with
 *    `last_error` (decision 2's stop path).
 *  - **Worker wiring**: `scripts/co-newbiz/job-worker.ts` confirms such a job as
 *    `failed` on attempt 1 (no requeue) — the retry surface, extended, not duplicated.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe, mock } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-execution-job-rerun-lock.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

// LLM seam — armed only in the tests that need a completed pipeline run; every other
// test leaves it disabled so the pipeline's start gate (LLM not configured) never runs.
const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const llmStub: { mode: "off" | "success" | "rate_limited"; json: Record<string, unknown> } = {
  mode: "off",
  json: {},
};
mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => llmStub.mode !== "off" || realLlmSnapshot.isLlmConfigured(),
  completeOrFallback: (messages: unknown, fallback: unknown, opts?: unknown) => {
    if (llmStub.mode === "success") {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify(llmStub.json) });
    }
    if (llmStub.mode === "rate_limited") {
      return Promise.resolve({
        source: "synthesis" as const,
        provider: "deterministic",
        text: "NOT_JSON",
        reason: "LLM HTTP 429: rate limited by the provider (retry-after 30)",
      });
    }
    return (
      realLlmSnapshot.completeOrFallback as unknown as (
        m: unknown,
        f: unknown,
        o?: unknown,
      ) => Promise<{ source: string; text: string }>
    )(messages, fallback, opts);
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { getExecutionJobHandler } = await import("../../app/web-next/lib/execution-job-handlers.ts");
const { submitJob, claimJobById, isNonRetryableJobError } = await import("../../app/web-next/lib/execution-jobs.ts");
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");

const NOW = new Date().toISOString();
const LLM_ENV = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
const LLM_ENV_ORIGINALS = LLM_ENV.map((k) => [k, process.env[k]] as const);
// Fixture values for the mocked provider — the LLM seam is stubbed, so nothing leaves the process.
const STUB_PROVIDER = "openai";
const STUB_API_KEY = ["test", "key"].join("-");
const STUB_MODEL = "test-model";
function enableStubProvider(): void {
  process.env.CO_NEWBIZ_LLM_PROVIDER = STUB_PROVIDER;
  process.env.CO_NEWBIZ_LLM_API_KEY = STUB_API_KEY;
  process.env.CO_NEWBIZ_LLM_MODEL = STUB_MODEL;
}
for (const k of ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"]) process.env[k] = "";

beforeAll(() => {
  setWebResearchOverrideForTests({ configured: false, sources: [] });
});

afterAll(() => {
  llmStub.mode = "off";
  setWebResearchOverrideForTests(null);
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function industry(name: string): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, name, name, NOW]);
  return id;
}

function analysis(status = "completed"): string {
  const aid = ulid();
  const indId = industry(`핸들러-${aid.slice(-6)}`);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, rerun_in_progress, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?,?)",
    [aid, indId, status, 0, "test", NOW, status === "completed" ? NOW : null],
  );
  // D-3: external grounding is required for a pipeline run to reach version save.
  db.run(
    `INSERT INTO market_external_reference
       (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b,
        captured_from, created_by, created_at, market_geography, base_year, base_size_b)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      indId,
      1,
      "Verified web source",
      "https://example.com/verified",
      2026,
      5,
      10.5,
      "user",
      "test",
      NOW,
      "global",
      2025,
      10,
    ],
  );
  return aid;
}

function version(analysisId: string, versionNo: number): void {
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [ulid(), analysisId, versionNo, JSON.stringify({ matrix: {}, stepSummaries: [] }), `v${versionNo}`, "test", NOW],
  );
}

const versionCount = (analysisId: string): number =>
  (
    db.query("SELECT COUNT(*) c FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
      c: number;
    }
  ).c;

const rerunState = (analysisId: string): { status: string; rerun_in_progress: number; error_message: string | null } =>
  db
    .query("SELECT status, rerun_in_progress, error_message FROM market_sizing_analysis WHERE id = ?")
    .get(analysisId) as { status: string; rerun_in_progress: number; error_message: string | null };

/** Handler context — the worker's shape, without spawning a process. */
function ctxOf(jobId: string) {
  const job = db.query("SELECT * FROM execution_job WHERE id = ?").get(jobId) as Record<string, unknown>;
  return { db, job } as unknown as Parameters<NonNullable<ReturnType<typeof getExecutionJobHandler>>["run"]>[1];
}

async function runHandler(payload: unknown): Promise<unknown> {
  const handler = getExecutionJobHandler("market-sizing.rerun");
  if (!handler) throw new Error("handler not registered");
  const job = submitJob(db, {
    kind: "market-sizing.rerun",
    payload,
    resourceClass: "llm",
    createdBy: "test",
    timeoutSec: 1800,
  });
  claimJobById(db, job.id, { worker: "test-worker" });
  return handler.run(payload, ctxOf(job.id));
}

const stubMatrix = () => {
  const regions = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
  const weights = [30, 20, 18, 14, 10, 8];
  return {
    position: "midstream",
    note: "스텁",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [{ label: "스텁 소스", estimate: 12, status: "consensus", methodology: "테스트 고정 앵커" }],
    regions: regions.map((code, i) => ({
      code,
      weight: weights[i],
      mix: { seg_a: 60 - i * 4, seg_b: 40 + i * 4 },
      adjustment: "스텁 배분",
    })),
    cagr: Object.fromEntries(regions.map((r) => [r, { seg_a: 0.05, seg_b: 0.05 }])),
    overrides: [],
  };
};

describe("산업별 잠금 (§6.6 item 3)", () => {
  test("이미 재분석 중인 분석(rerun_in_progress=1)은 파이프라인을 돌리지 않고 already_running", async () => {
    const aid = analysis();
    version(aid, 1);
    db.run("UPDATE market_sizing_analysis SET rerun_in_progress = 1 WHERE id = ?", [aid]);
    const result = (await runHandler({ analysisId: aid, expectedLatestVersionNo: 1 })) as { skipped?: string };
    expect(result.skipped).toBe("already_running");
    expect(versionCount(aid)).toBe(1);
    // 잠금 플래그는 다른 워커의 것이므로 이 작업이 풀지 않는다.
    expect(rerunState(aid).rerun_in_progress).toBe(1);
  });

  test("대기(pending)는 직렬 큐 소유 — already_queued로 비켜준다", async () => {
    const aid = analysis("pending");
    const result = (await runHandler({ analysisId: aid })) as { skipped?: string };
    expect(result.skipped).toBe("already_queued");
    expect(rerunState(aid).status).toBe("pending");
  });

  test("동시에 두 작업이 같은 분석을 잡으면 하나만 버전을 남긴다", async () => {
    const aid = analysis();
    version(aid, 1);
    llmStub.json = stubMatrix();
    llmStub.mode = "success";
    enableStubProvider();
    try {
      const results = (await Promise.all([
        runHandler({ analysisId: aid, expectedLatestVersionNo: 1 }),
        runHandler({ analysisId: aid, expectedLatestVersionNo: 1 }),
      ])) as Array<{ skipped?: string }>;
      const skipped = results.filter((r) => r.skipped !== undefined);
      expect(skipped.length).toBe(1);
      // 두 번 돌아도 버전은 하나만 늘어난다(조건부 잠금 + 멱등 재시도).
      expect(versionCount(aid)).toBe(2);
      expect(rerunState(aid).rerun_in_progress).toBe(0);
    } finally {
      llmStub.mode = "off";
    }
  });
});

describe("멱등 재시도 (§6.6 item 6)", () => {
  test("페이로드의 기준 버전보다 최신 버전이 이미 있으면 파이프라인을 다시 돌리지 않는다", async () => {
    const aid = analysis();
    version(aid, 1);
    version(aid, 2);
    // 이전 시도가 v2를 저장했다 — 같은 페이로드(기준 v1)의 재시도.
    const result = (await runHandler({ analysisId: aid, expectedLatestVersionNo: 1 })) as {
      skipped?: string;
      latestVersion?: number;
    };
    expect(result.skipped).toBe("already_saved");
    expect(result.latestVersion).toBe(2);
    expect(versionCount(aid)).toBe(2);
  });

  test("기준 버전이 최신이면 정상 실행한다(재시도와 새 실행을 구분한다)", async () => {
    const aid = analysis();
    version(aid, 1);
    llmStub.json = stubMatrix();
    llmStub.mode = "success";
    enableStubProvider();
    try {
      const result = (await runHandler({ analysisId: aid, expectedLatestVersionNo: 1 })) as {
        skipped?: string;
        latestVersion?: number;
      };
      expect(result.skipped).toBeUndefined();
      expect(result.latestVersion).toBe(2);
      expect(versionCount(aid)).toBe(2);
    } finally {
      llmStub.mode = "off";
    }
  });
});

describe("429 처리와 차단기 (§6.6 item 5)", () => {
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

  test("차단기가 열려 있으면 파이프라인을 기동하지 않고 재시도 불가로 실패한다", async () => {
    db.run("DELETE FROM llm_call_log");
    const now = Date.now();
    for (const offset of [0, 1000, 2000]) rateLimitRow(new Date(now - offset).toISOString());
    enableStubProvider();
    const aid = analysis();
    version(aid, 1);
    try {
      let thrown: unknown = null;
      try {
        await runHandler({ analysisId: aid, expectedLatestVersionNo: 1 });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).not.toBeNull();
      expect(isNonRetryableJobError(thrown)).toBe(true);
      expect((thrown as Error).message).toContain("rate limited");
      // 파이프라인은 잠금조차 잡지 않았다 — 버전도, 진행 플래그도 그대로다.
      expect(versionCount(aid)).toBe(1);
      expect(rerunState(aid).rerun_in_progress).toBe(0);
    } finally {
      db.run("DELETE FROM llm_call_log");
    }
  });

  test("파이프라인이 429로 멈추면 항목에 사유가 남고 작업은 재시도 불가로 확정된다", async () => {
    db.run("DELETE FROM llm_call_log");
    enableStubProvider();
    const aid = analysis();
    version(aid, 1);
    const rootId = industry("원점429");
    const itemId = ulid();
    db.run(
      `INSERT INTO market_sizing_propagation
         (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, created_at)
       VALUES (?,?,?,?,?,?,?,?,'rerun_started',?)`,
      [
        itemId,
        (db.query("SELECT industry_id FROM market_sizing_analysis WHERE id = ?").get(aid) as { industry_id: string })
          .industry_id,
        aid,
        "root-429",
        rootId,
        "전방",
        1,
        JSON.stringify({
          anchor: { from: 1, to: 1 },
          bottomUpCagr: { from: 1, to: 1 },
          weightedCagr: { from: 1, to: 1 },
        }),
        NOW,
      ],
    );
    llmStub.mode = "rate_limited";
    setWebResearchOverrideForTests({ configured: false, sources: [] });
    try {
      let thrown: unknown = null;
      try {
        await runHandler({ analysisId: aid, expectedLatestVersionNo: 1 });
      } catch (e) {
        thrown = e;
      }
      expect(isNonRetryableJobError(thrown)).toBe(true);
      expect(versionCount(aid)).toBe(1);
      // 결정 2의 정지 경로 — 항목은 rerun_started로 남고 사유가 실린다.
      const item = db.query("SELECT state, last_error FROM market_sizing_propagation WHERE id = ?").get(itemId) as {
        state: string;
        last_error: string | null;
      };
      expect(item.state).toBe("rerun_started");
      expect(item.last_error).toContain("429");
      // 보호 모드 — 완료 분석의 상태는 그대로이고 진행 플래그만 풀린다.
      expect(rerunState(aid).status).toBe("completed");
      expect(rerunState(aid).rerun_in_progress).toBe(0);
    } finally {
      llmStub.mode = "off";
      db.run("DELETE FROM llm_call_log");
    }
  });

  test("워커는 재시도 불가 실패를 첫 시도에서 failed로 확정한다", async () => {
    db.run("DELETE FROM llm_call_log");
    db.run("DELETE FROM execution_job");
    const now = Date.now();
    for (const offset of [0, 1000, 2000])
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
          new Date(now - offset).toISOString(),
        ],
      );
    const aid = analysis();
    const job = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: { analysisId: aid },
      resourceClass: "llm",
      createdBy: "test",
      timeoutSec: 1800,
    });
    const proc = Bun.spawn({
      cmd: [process.execPath, "scripts/co-newbiz/job-worker.ts", "--job", job.id],
      cwd: process.cwd(),
      env: { ...process.env, CO_NEWBIZ_DB_PATH: TEST_DB_PATH },
      stdout: "pipe",
      stderr: "pipe",
    });
    const exitCode = await proc.exited;
    expect(exitCode).toBe(1);
    const after = db.query("SELECT status, attempt, error FROM execution_job WHERE id = ?").get(job.id) as {
      status: string;
      attempt: number;
      error: string | null;
    };
    // 첫 시도에서 확정 — 재큐되지 않는다(max_retry 2는 남아 있지만 쓰이지 않았다).
    expect(after.status).toBe("failed");
    expect(after.attempt).toBe(1);
    expect(after.error).toContain("rate limited");
    db.run("DELETE FROM llm_call_log");
  }, 30_000);
});
