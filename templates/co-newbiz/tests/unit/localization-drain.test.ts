// Localization drain (ADR-0237, design 2026-12-19-multilingual-coverage §12.1, §13.1.8):
// - localization.drain is registered and seeded disabled (D3)
// - the handler drains localize_artifact jobs via the bounded job-worker loop
// - --kind filter leaves non-localization jobs queued/untouched
// - --max-jobs / --max-seconds bounds stop cleanly with remaining jobs queued
// - stale locked_at rows are reclaimed; training profile suppresses all side effects
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = join(import.meta.dirname, "../..");
const TMP = mkdtempSync(join(tmpdir(), "localization-drain-"));
const TEST_DB_PATH = join(TMP, "drain.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { submitJob } = await import("../../app/web-next/lib/execution-jobs.ts");
const { registerExecutionJobHandler, getExecutionJobHandler } = await import(
  "../../app/web-next/lib/execution-job-handlers.ts"
);
const {
  localizationDrain,
  LOCALIZATION_DRAIN_JOB_KEY,
  LOCALIZATION_DRAIN_DEFAULT_CRON,
  LOCALIZATION_DRAIN_MAX_JOBS,
  LOCALIZATION_DRAIN_MAX_SECONDS,
} = await import("../../scripts/co-newbiz/jobs/localization-drain.ts");
const { getJobHandler, listJobHandlers } = await import("../../scripts/co-newbiz/jobs/index.ts");
const { seedScheduleJobs } = await import("../../scripts/co-newbiz/schedule-seed.ts");
const { runJob } = await import("../../scripts/co-newbiz/run-job.ts");
const { runJobWorker, parseWorkerArgs, DEFAULT_MAX_JOBS, DEFAULT_MAX_SECONDS } = await import(
  "../../scripts/co-newbiz/job-worker.ts"
);

const originalLocalize = getExecutionJobHandler("localize_artifact");
const originalRerun = getExecutionJobHandler("market-sizing.rerun");
const called: string[] = [];

function installFakeHandlers(opts: { sleepMs?: number; onCall?: (kind: string, jobId: string) => void } = {}) {
  called.length = 0;
  registerExecutionJobHandler("localize_artifact", {
    resourceClass: "llm",
    timeoutSec: 30,
    async run(payload, { job }) {
      called.push(`${job.kind}:${job.id}`);
      if (opts.sleepMs) await Bun.sleep(opts.sleepMs);
      opts.onCall?.(job.kind, job.id);
      return { ok: true, jobId: job.id, usageTokens: 7 };
    },
  });
  registerExecutionJobHandler("market-sizing.rerun", {
    resourceClass: "llm",
    timeoutSec: 30,
    async run(_payload, { job }) {
      called.push(`${job.kind}:${job.id}`);
      return { ok: true, jobId: job.id };
    },
  });
}

beforeAll(() => {
  installFakeHandlers();
});

afterAll(() => {
  if (originalLocalize) registerExecutionJobHandler("localize_artifact", originalLocalize);
  if (originalRerun) registerExecutionJobHandler("market-sizing.rerun", originalRerun);
  delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
  resetDb();
  rmSync(TMP, { recursive: true, force: true });
});

function clearJobs() {
  db.run("DELETE FROM execution_job");
  called.length = 0;
}

function resetScheduleTables() {
  db.run("DELETE FROM schedule_job");
  db.run("DELETE FROM job_run");
  db.run("DELETE FROM schedule_job_lock");
  db.run("DELETE FROM schedule_job_request");
}

function queuedJobs(kind?: string) {
  return db
    .query(
      `SELECT id, kind, status, attempt, locked_by, locked_at FROM execution_job ${kind ? "WHERE kind = ?" : ""} ORDER BY created_at, id`,
    )
    .all(...(kind ? [kind] : [])) as Array<{
    id: string;
    kind: string;
    status: string;
    attempt: number;
    locked_by: string | null;
    locked_at: string | null;
  }>;
}

describe("localization.drain registration and seeding", () => {
  test("handler is registered with the design metadata and seeded disabled (D3)", () => {
    const registered = listJobHandlers().find((h) => h.key === LOCALIZATION_DRAIN_JOB_KEY);
    expect(registered).toBeDefined();
    expect(getJobHandler(LOCALIZATION_DRAIN_JOB_KEY)).toBe(registered);
    expect(registered?.defaultCron).toBe(LOCALIZATION_DRAIN_DEFAULT_CRON);
    expect(LOCALIZATION_DRAIN_DEFAULT_CRON).toBe("*/10 * * * *");
    expect(registered?.timeoutSec).toBe(900);
    expect(registered?.maxRetries).toBe(1);
    expect(LOCALIZATION_DRAIN_MAX_JOBS).toBe(50);
    expect(LOCALIZATION_DRAIN_MAX_SECONDS).toBe(480);

    resetScheduleTables();
    const seeded = seedScheduleJobs(db, new Date());
    expect(seeded.inserted).toContain(LOCALIZATION_DRAIN_JOB_KEY);
    const row = db
      .query("SELECT job_key, cron_expr, enabled, timeout_sec, max_retries FROM schedule_job WHERE job_key = ?")
      .get(LOCALIZATION_DRAIN_JOB_KEY) as {
      job_key: string;
      cron_expr: string;
      enabled: number;
      timeout_sec: number;
      max_retries: number;
    };
    expect(row).toEqual({
      job_key: LOCALIZATION_DRAIN_JOB_KEY,
      cron_expr: "*/10 * * * *",
      enabled: 0,
      timeout_sec: 900,
      max_retries: 1,
    });
  });

  test("worker CLI defaults are compatible (--kind repeatable/comma, max-jobs 50, max-seconds 480)", () => {
    expect(DEFAULT_MAX_JOBS).toBe(50);
    expect(DEFAULT_MAX_SECONDS).toBe(480);
    const parsed = parseWorkerArgs([
      "--loop",
      "--class",
      "llm",
      "--kind",
      "localize_artifact,other.kind",
      "--kind",
      "third",
      "--max-jobs",
      "3",
      "--max-seconds",
      "12",
    ]);
    expect(parsed.loop).toBe(true);
    expect(parsed.resourceClass).toBe("llm");
    expect(parsed.kinds).toEqual(["localize_artifact", "other.kind", "third"]);
    expect(parsed.maxJobs).toBe(3);
    expect(parsed.maxSeconds).toBe(12);
    expect(() => parseWorkerArgs(["--max-jobs", "0"])).toThrow(/invalid --max-jobs/);
    expect(() => parseWorkerArgs(["--max-seconds", "-1"])).toThrow(/invalid --max-seconds/);
  });
});

describe("localization.drain handler execution", () => {
  test("drains localize_artifact jobs, leaves other kinds queued, records structured job_run detail", async () => {
    resetScheduleTables();
    seedScheduleJobs(db, new Date());
    clearJobs();
    const other = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: { analysisId: "a1" },
      resourceClass: "llm",
      createdBy: "test",
    });
    const l1 = submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" });
    const l2 = submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" });

    const res = await runJob(db, {
      jobKey: LOCALIZATION_DRAIN_JOB_KEY,
      env: "dev",
      trigger: "manual",
      retryDelayMs: 0,
    });
    expect(res.outcome).toBe("success");
    expect(res.attempts).toBe(1);

    const rows = queuedJobs();
    expect(rows.find((r) => r.id === l1.id)?.status).toBe("succeeded");
    expect(rows.find((r) => r.id === l2.id)?.status).toBe("succeeded");
    expect(rows.find((r) => r.id === other.id)).toMatchObject({ status: "queued", attempt: 0, locked_by: null });
    expect(called.sort()).toEqual([`localize_artifact:${l1.id}`, `localize_artifact:${l2.id}`].sort());

    const run = db.query("SELECT * FROM job_run WHERE job_key = ?").get(LOCALIZATION_DRAIN_JOB_KEY) as {
      status: string;
      rows_read: number;
      rows_changed: number;
      detail_json: string;
    };
    expect(run.status).toBe("success");
    expect(run.rows_read).toBe(2);
    expect(run.rows_changed).toBe(2);
    const detail = JSON.parse(run.detail_json) as Record<string, unknown>;
    expect(detail.claimed).toBe(2);
    expect(detail.succeeded).toBe(2);
    expect(detail.failed).toBe(0);
    expect(detail.deferred).toBe(0);
    expect(detail.tokens).toBe(14);
    expect(detail.stoppedBy).toBe("empty");
    // The seeded scheduler row stays disabled after a manual run.
    expect(
      (
        db.query("SELECT enabled FROM schedule_job WHERE job_key = ?").get(LOCALIZATION_DRAIN_JOB_KEY) as {
          enabled: number;
        }
      ).enabled,
    ).toBe(0);
  });

  test("handler is a no-op when no localization jobs are queued", async () => {
    clearJobs();
    const out = (await localizationDrain.run({
      db,
      now: new Date(),
      env: "dev",
      signal: new AbortController().signal,
      reportDir: TMP,
    })) as { rowsRead?: number; detail?: Record<string, unknown> };
    expect(out.rowsRead).toBe(0);
    expect(out.detail?.stoppedBy).toBe("empty");
    expect(called).toEqual([]);
  });
});

describe("job-worker bounds and filters", () => {
  test("max-jobs stops the loop with remaining matching jobs queued", async () => {
    clearJobs();
    installFakeHandlers();
    const jobs = Array.from({ length: 4 }, () =>
      submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" }),
    );
    const summary = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      kinds: ["localize_artifact"],
      maxJobs: 2,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "test-bounded",
    });
    expect(summary.exitCode).toBe(0);
    expect(summary.claimed).toBe(2);
    expect(summary.succeeded).toBe(2);
    expect(summary.stoppedBy).toBe("max_jobs");
    expect(summary.remainingQueued).toBe(2);
    expect(summary.tokens).toBe(14);
    const byId = new Map(queuedJobs().map((r) => [r.id, r]));
    expect(jobs.filter((j) => byId.get(j.id)?.status === "succeeded")).toHaveLength(2);
    expect(jobs.filter((j) => byId.get(j.id)?.status === "queued")).toHaveLength(2);
  });

  test("max-seconds stops claiming once elapsed runtime reaches the bound", async () => {
    clearJobs();
    let clock = 0;
    installFakeHandlers({
      onCall: () => {
        clock = 2_000;
      },
    });
    const j1 = submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" });
    const j2 = submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" });
    const summary = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      kinds: ["localize_artifact"],
      maxJobs: 50,
      maxSeconds: 1, // 1000 ms cap; the fake handler advances the clock by 2000 ms
      staleReclaimSec: 3600,
      nowMs: () => clock,
      loadEnv: false,
      workerId: "test-seconds",
    });
    expect(summary.claimed).toBe(1);
    expect(summary.stoppedBy).toBe("max_seconds");
    expect(summary.remainingQueued).toBe(1);
    const byId = new Map(queuedJobs().map((r) => [r.id, r]));
    expect(byId.get(j1.id)?.status).toBe("succeeded");
    expect(byId.get(j2.id)?.status).toBe("queued");
  });

  test("--kind filter skips queued non-localization jobs entirely", async () => {
    clearJobs();
    installFakeHandlers();
    const other = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const localize = submitJob(db, {
      kind: "localize_artifact",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const summary = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      kinds: ["localize_artifact"],
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "test-kind",
    });
    expect(summary.claimed).toBe(1);
    expect(summary.succeeded).toBe(1);
    expect(summary.jobs.map((j) => j.id)).toEqual([localize.id]);
    expect(called).toEqual([`localize_artifact:${localize.id}`]);
    const rows = queuedJobs();
    expect(rows.find((r) => r.id === other.id)).toMatchObject({ status: "queued", attempt: 0, locked_by: null });
    expect(rows.find((r) => r.id === localize.id)?.status).toBe("succeeded");
  });

  test("stale running locks are reclaimed on locked_at age before claiming", async () => {
    clearJobs();
    installFakeHandlers();
    const stale = submitJob(db, {
      kind: "localize_artifact",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
      maxRetry: 2,
    });
    // Simulate a dead worker's stale running lock (no lease/heartbeat columns).
    db.run("UPDATE execution_job SET status='running', attempt=1, locked_by='dead-worker', locked_at=? WHERE id=?", [
      new Date(Date.now() - 7_200_000).toISOString(),
      stale.id,
    ]);
    const summary = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      kinds: ["localize_artifact"],
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "test-reclaim",
    });
    expect(summary.staleReclaim.requeued).toBe(1);
    expect(summary.claimed).toBe(1);
    expect(summary.succeeded).toBe(1);
    const row = queuedJobs().find((r) => r.id === stale.id);
    expect(row?.status).toBe("succeeded");
    expect(row?.locked_by).toBeNull();
    expect(row?.locked_at).toBeNull();
  });
});

describe("training profile suppression", () => {
  test("runJobWorker performs no claims, reclaims or status writes under training profile", async () => {
    clearJobs();
    installFakeHandlers();
    const job = submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" });
    process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "training";
    try {
      const summary = await runJobWorker({
        db,
        loop: true,
        resourceClass: "llm",
        kinds: ["localize_artifact"],
        loadEnv: false,
        log: () => {},
      });
      expect(summary.outcome).toBe("training_profile_skipped");
      expect(summary.exitCode).toBe(0);
      expect(summary.claimed).toBe(0);
      expect(queuedJobs().find((r) => r.id === job.id)).toMatchObject({ status: "queued", attempt: 0 });
      // The handler also reports skipped when invoked directly.
      const out = (await localizationDrain.run({
        db,
        now: new Date(),
        env: "dev",
        signal: new AbortController().signal,
        reportDir: TMP,
      })) as { skipped?: string };
      expect(out.skipped).toBe("training_profile_skipped");
      expect(called).toEqual([]);
    } finally {
      delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
    }
  });
});

describe("job-worker CLI bounded drain", () => {
  test("CLI with --kind and --max-jobs processes only matching kinds up to the bound", () => {
    clearJobs();
    const handlerModule = join(TMP, "fake-handler.ts");
    const handlersUrl = pathToFileURL(join(ROOT, "app/web-next/lib/execution-job-handlers.ts")).href;
    writeFileSync(
      handlerModule,
      `import { registerExecutionJobHandler } from ${JSON.stringify(handlersUrl)};\n` +
        `registerExecutionJobHandler("localize_artifact", {\n` +
        `  resourceClass: "llm", timeoutSec: 30,\n` +
        `  async run(payload, { job }) { return { ok: true, jobId: job.id, usageTokens: 3 }; },\n` +
        `});\n`,
    );
    const other = submitJob(db, { kind: "market-sizing.rerun", payload: {}, resourceClass: "llm", createdBy: "test" });
    const local = Array.from({ length: 3 }, () =>
      submitJob(db, { kind: "localize_artifact", payload: {}, resourceClass: "llm", createdBy: "test" }),
    );
    const proc = Bun.spawnSync(
      [
        "bun",
        join(ROOT, "scripts/co-newbiz/job-worker.ts"),
        "--loop",
        "--class",
        "llm",
        "--kind",
        "localize_artifact",
        "--max-jobs",
        "2",
        "--max-seconds",
        "30",
        "--handlers",
        pathToFileURL(handlerModule).href,
      ],
      {
        cwd: ROOT,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          CO_NEWBIZ_DB_PATH: TEST_DB_PATH,
          CO_NEWBIZ_LLM_PROVIDER: "none",
        },
      },
    );
    expect(proc.exitCode).toBe(0);
    const lines = proc.stdout.toString().trim().split("\n");
    const summary = JSON.parse(lines[lines.length - 1]!) as {
      claimed: number;
      succeeded: number;
      stoppedBy: string;
      remainingQueued: number;
    };
    expect(summary.claimed).toBe(2);
    expect(summary.succeeded).toBe(2);
    expect(summary.stoppedBy).toBe("max_jobs");
    expect(summary.remainingQueued).toBe(1);
    const rows = queuedJobs();
    expect(rows.find((r) => r.id === other.id)?.status).toBe("queued");
    expect(local.filter((j) => rows.find((r) => r.id === j.id)?.status === "succeeded")).toHaveLength(2);
    expect(local.filter((j) => rows.find((r) => r.id === j.id)?.status === "queued")).toHaveLength(1);
  });
});
