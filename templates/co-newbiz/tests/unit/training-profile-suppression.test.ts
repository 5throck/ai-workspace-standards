// @version 1.0.0
// Training deployment profile runtime suppression (design §9.2 / PR-6):
// - profile helper fail-closed error code
// - schedule-tick / run-job / job-worker no-op suppression with zero side effects
// - standard profile behavior unchanged
// - integration clients fail closed with training_blocked before any network call
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "../..");
const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-suppression-"));
const DB_PATH = join(DIR, "suppression.sqlite");
process.env.CO_NEWBIZ_DB_PATH = DB_PATH;

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(DB_PATH);
const db = getDb(DB_PATH);

const {
  assertIntegrationAllowed,
  deploymentProfile,
  isTrainingProfile,
  trainingProfileConfiguredIntegrationKeys,
  TrainingBlockedError,
} = await import("../../app/web-next/lib/training/profile.ts");
const { runTick } = await import("../../scripts/co-newbiz/schedule-tick.ts");
const { runJob } = await import("../../scripts/co-newbiz/run-job.ts");
const { enqueueRequest } = await import("../../scripts/co-newbiz/scheduler-core.ts");
const jobs = await import("../../scripts/co-newbiz/jobs/index.ts");
const { completeDetailed, completeOrFallback, completeStructured, stream } = await import(
  "../../app/web-next/lib/llm.ts"
);
const { researchSourcesDetailed, setWebResearchOverrideForTests, tavilySearch } = await import(
  "../../app/web-next/lib/web-research.ts"
);
const { EmailError, sendEmail } = await import("../../db/lib/notify/email.ts");
const { sendWebhook, WebhookError } = await import("../../db/lib/notify/webhook.ts");
const { dartFetch } = await import("../../app/web-next/lib/dart-client.ts");
const { fetchSource } = await import("../../app/web-next/lib/source-fetch.ts");
const { fetchUserSourceText } = await import("../../app/web-next/lib/safe-fetch-text.ts");
const { safeFetch } = await import("../../db/lib/guarded-fetch.ts");
const { fetchSource: collectFetchSource } = await import("../../scripts/co-newbiz/jobs/collect/fetch-source.ts");
const { fetchBondEvidence } = await import("../../app/web-next/lib/fsc-bond-client.ts");
const { collectKofiaGradeYields } = await import("../../app/web-next/lib/kofia-collector.ts");
const { emitGenAiSpan } = await import("../../app/web-next/lib/llm-otel.ts");
const { playwrightSearchDetailed } = await import("../../app/web-next/lib/playwright-search.ts");

const ENV_KEYS = [
  "CO_NEWBIZ_DEPLOYMENT_PROFILE",
  "CO_NEWBIZ_SCHEDULER_ENV",
  "CO_NEWBIZ_DB_PATH",
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "CO_NEWBIZ_LLM_BASE_URL",
  "CO_NEWBIZ_LLM_CAPS",
  "CO_NEWBIZ_LLM_TIMEOUT_MS",
  "DART_API_KEY",
  "ECOS_API_KEY",
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "NOTIFY_SMTP_HOST",
  "NOTIFY_SMTP_FROM",
  "NOTIFY_SMTP_PORT",
  "NOTIFY_WEBHOOK_URL_DEALS",
  "NOTIFY_WEBHOOK_URL_OPS",
  "DATA_GO_KR_API_KEY",
  "CO_NEWBIZ_KOFIA_COLLECT",
  "OTEL_EXPORTER_OTLP_ENDPOINT",
] as const;

let savedEnv: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  globalThis.fetch = realFetch;
  setWebResearchOverrideForTests(null);
});

afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

function setProfile(profile: "standard" | "training" | undefined): void {
  if (profile === undefined) delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
  else process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = profile;
}

function clearSchedulerTables(): void {
  db.run("DELETE FROM schedule_job_request");
  db.run("DELETE FROM schedule_job_lock");
  db.run("DELETE FROM job_run");
  db.run("DELETE FROM schedule_job");
  db.run("DELETE FROM schedule_heartbeat");
}

function addJob(key: string, cronExpr: string, enabled = 1): void {
  db.run(
    "INSERT OR REPLACE INTO schedule_job (id, job_key, cron_expr, enabled, created_at, timeout_sec, max_retries, last_fire_minute) VALUES (?,?,?,?,?,?,?,?)",
    [`id-${key}`, key, cronExpr, enabled, "2026-12-19T00:00:00Z", 600, 0, null],
  );
}

async function rejectCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (err) {
    return (err as { code?: string })?.code;
  }
}

const TRAINING_ENV = { CO_NEWBIZ_DEPLOYMENT_PROFILE: "training" };

describe("training profile guard helper", () => {
  test("standard/default profile allows integrations; training throws training_blocked", () => {
    expect(deploymentProfile({})).toBe("standard");
    expect(isTrainingProfile({})).toBe(false);
    expect(deploymentProfile({ CO_NEWBIZ_DEPLOYMENT_PROFILE: "standard" })).toBe("standard");
    expect(() => assertIntegrationAllowed({})).not.toThrow();

    expect(deploymentProfile(TRAINING_ENV)).toBe("training");
    expect(isTrainingProfile(TRAINING_ENV)).toBe(true);
    let caught: unknown;
    try {
      assertIntegrationAllowed(TRAINING_ENV);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(TrainingBlockedError);
    expect((caught as { code: string; status: number }).code).toBe("training_blocked");
    expect((caught as { code: string; status: number }).status).toBe(403);
    expect((caught as Error).message).toContain("training_blocked");
  });

  test("startup warning helper lists configured integration env NAMES only in training", () => {
    expect(trainingProfileConfiguredIntegrationKeys({ DART_API_KEY: "secret-x" })).toEqual([]);
    const keys = trainingProfileConfiguredIntegrationKeys({
      CO_NEWBIZ_DEPLOYMENT_PROFILE: "training",
      DART_API_KEY: "secret-x",
      TAVILY_API_KEY: "tav",
      NOTIFY_SMTP_HOST: "smtp.example",
      CO_NEWBIZ_LLM_PROVIDER: "none",
      CO_NEWBIZ_LLM_API_KEY: "llm-secret",
      ECOS_API_KEY: "",
      CO_NEWBIZ_KOFIA_COLLECT: "off",
    });
    expect(keys).toEqual(["CO_NEWBIZ_LLM_API_KEY", "DART_API_KEY", "NOTIFY_SMTP_HOST", "TAVILY_API_KEY"]);
    expect(keys.join(",")).not.toContain("secret-x");
    expect(keys.join(",")).not.toContain("tav");
  });
});

describe("scheduler and job execution suppression", () => {
  test("runTick in training profile returns training_profile_skipped and touches nothing", () => {
    clearSchedulerTables();
    setProfile("training");
    addJob("t.training.tick", "* * * * *");
    const reqId = enqueueRequest(db, "t.training.tick", "admin", new Date("2026-12-19T10:00:00Z"));
    const spawned: string[] = [];
    const summary = runTick(db, {
      env: "dev",
      now: new Date("2026-12-19T10:05:20Z"),
      spawn: (req) => void spawned.push(req.jobKey),
    });
    expect(summary.outcome).toBe("training_profile_skipped");
    expect(summary.dispatched).toEqual([]);
    expect(summary.reclaimed).toBe(0);
    expect(spawned).toEqual([]);
    expect(db.query("SELECT COUNT(*) AS n FROM schedule_heartbeat").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM job_run").get()).toEqual({ n: 0 });
    expect(
      (
        db.query("SELECT last_fire_minute FROM schedule_job WHERE job_key = ?").get("t.training.tick") as {
          last_fire_minute: string | null;
        }
      ).last_fire_minute,
    ).toBeNull();
    expect(
      (db.query("SELECT status FROM schedule_job_request WHERE id = ?").get(reqId) as { status: string }).status,
    ).toBe("queued");
  });

  test("runTick standard profile still dispatches and writes heartbeat", () => {
    clearSchedulerTables();
    setProfile("standard");
    addJob("t.standard.tick", "* * * * *");
    const spawned: string[] = [];
    const summary = runTick(db, {
      env: "dev",
      now: new Date("2026-12-19T10:05:20Z"),
      spawn: (req) => void spawned.push(req.jobKey),
    });
    expect(summary.outcome).toBeUndefined();
    expect(summary.dispatched.map((d) => d.jobKey)).toEqual(["t.standard.tick"]);
    expect(spawned).toEqual(["t.standard.tick"]);
    expect(db.query("SELECT COUNT(*) AS n FROM schedule_heartbeat").get()).toEqual({ n: 1 });
  });

  test("runJob in training profile returns training_profile_skipped without handler/DB side effects", async () => {
    clearSchedulerTables();
    setProfile("training");
    let calls = 0;
    jobs.registerJobHandler({
      key: "t.training.run",
      displayName: "t",
      description: "t",
      defaultCron: "* * * * *",
      timeoutSec: 5,
      maxRetries: 0,
      catchup: { mode: "skip" },
      run: () => {
        calls++;
        return { rowsRead: 1 };
      },
    });
    addJob("t.training.run", "* * * * *");
    const requeued = await runJob(db, {
      jobKey: "t.training.run",
      env: "dev",
      trigger: "manual",
      actor: "u",
      requestId: "not-a-valid-ulid",
    });
    expect(requeued).toEqual({ outcome: "training_profile_skipped", jobRunId: null, attempts: 0 });
    expect(calls).toBe(0);
    expect(db.query("SELECT COUNT(*) AS n FROM job_run").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM schedule_job_lock").get()).toEqual({ n: 0 });
    jobs.unregisterJobHandler("t.training.run");
  });

  test("runJob standard profile executes the handler and records success", async () => {
    clearSchedulerTables();
    setProfile("standard");
    let calls = 0;
    jobs.registerJobHandler({
      key: "t.standard.run",
      displayName: "t",
      description: "t",
      defaultCron: "* * * * *",
      timeoutSec: 5,
      maxRetries: 0,
      catchup: { mode: "skip" },
      run: () => {
        calls++;
        return { rowsRead: 1 };
      },
    });
    addJob("t.standard.run", "* * * * *");
    const res = await runJob(db, { jobKey: "t.standard.run", env: "dev", trigger: "schedule" });
    expect(res.outcome).toBe("success");
    expect(calls).toBe(1);
    expect(db.query("SELECT COUNT(*) AS n FROM job_run WHERE status = 'success'").get()).toEqual({ n: 1 });
    jobs.unregisterJobHandler("t.standard.run");
  });

  test("CLI entrypoints schedule-tick / run-job / job-worker exit 0 with skipped result and never touch the DB", () => {
    const missingDb = join(DIR, "never-created.sqlite");
    if (existsSync(missingDb)) rmSync(missingDb);
    const env: Record<string, string | undefined> = {
      ...process.env,
      CO_NEWBIZ_DEPLOYMENT_PROFILE: "training",
      CO_NEWBIZ_DB_PATH: missingDb,
    };
    delete env.CO_NEWBIZ_SCHEDULER_ENV;

    const run = (script: string, args: string[] = []) =>
      Bun.spawnSync([process.execPath, join(ROOT, "scripts/co-newbiz", script), ...args], {
        cwd: ROOT,
        env: env as Record<string, string>,
      });

    const tick = run("schedule-tick.ts");
    expect(tick.exitCode).toBe(0);
    const tickOut = JSON.parse(tick.stdout.toString()) as { outcome: string; dispatched: unknown[] };
    expect(tickOut.outcome).toBe("training_profile_skipped");
    expect(tickOut.dispatched).toEqual([]);
    expect(tick.stderr.toString()).toContain("training");

    const job = run("run-job.ts", ["--job", "watch.evaluate"]);
    expect(job.exitCode).toBe(0);
    expect(JSON.parse(job.stdout.toString())).toEqual({
      outcome: "training_profile_skipped",
      jobRunId: null,
      attempts: 0,
    });
    expect(job.stderr.toString()).toContain("training_profile_skipped");

    const worker = run("job-worker.ts", ["--loop"]);
    expect(worker.exitCode).toBe(0);
    expect(JSON.parse(worker.stdout.toString())).toEqual({ outcome: "training_profile_skipped" });
    expect(worker.stderr.toString()).toContain("training_profile_skipped");

    expect(existsSync(missingDb)).toBe(false);
  });
});

describe("external integration guards fail closed in training profile", () => {
  test("LLM entry points reject with training_blocked before fetch", async () => {
    setProfile("training");
    process.env.CO_NEWBIZ_LLM_PROVIDER = "openai";
    process.env.CO_NEWBIZ_LLM_API_KEY = "tk-fake";
    process.env.CO_NEWBIZ_LLM_MODEL = "test-model";
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    const agent = { key: "pm", purpose: "test" } as const;
    const messages = [{ role: "user" as const, content: "hi" }];
    expect(await rejectCode(completeDetailed(messages, { agent }))).toBe("training_blocked");
    expect(
      await rejectCode(completeStructured({ messages, schema: z.object({ ok: z.boolean() }), schemaName: "v", agent })),
    ).toBe("training_blocked");
    expect(await rejectCode(completeOrFallback(messages, () => "fallback", { agent }))).toBe("training_blocked");
    expect(await rejectCode(stream({ messages, agent }).next())).toBe("training_blocked");
    expect(fetchCalls).toBe(0);
  });

  test("web search, DART, source fetch, public-data clients and notifier transports fail closed", async () => {
    setProfile("training");
    process.env.DART_API_KEY = "t-key";
    process.env.DATA_GO_KR_API_KEY = "t-key";
    process.env.CO_NEWBIZ_KOFIA_COLLECT = "on";
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "https://otel.example.test";
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error("fetch must not be called in training profile");
    }) as unknown as typeof fetch;

    setWebResearchOverrideForTests({ configured: true, sources: [] });
    expect(await rejectCode(researchSourcesDetailed(["q"]))).toBe("training_blocked");
    expect(await rejectCode(tavilySearch("q"))).toBe("training_blocked");
    expect(await rejectCode(playwrightSearchDetailed(["q"]))).toBe("training_blocked");
    emitGenAiSpan({ system: "test", requestModel: "test-model" }, Date.now(), Date.now(), true);

    expect(await rejectCode(dartFetch("https://opendart.fss.or.kr/api/corpCode.xml"))).toBe("training_blocked");
    expect(await rejectCode(safeFetch("https://example.com/"))).toBe("training_blocked");

    const src = await fetchSource("https://example.com/");
    expect(src.status).toBe("failed");
    expect(src.reason).toBe("training_blocked");
    const userSrc = await fetchUserSourceText("https://example.com/");
    expect(userSrc.status).toBe("failed");
    expect(userSrc.reason).toBe("training_blocked");

    expect(await rejectCode(collectFetchSource(db, "ecos"))).toBe("training_blocked");
    expect(
      await rejectCode(fetchBondEvidence("Example Corp", new Date(), { get: async () => ({ status: 200, text: "" }) })),
    ).toBe("training_blocked");
    expect(
      await rejectCode(
        collectKofiaGradeYields(
          db,
          new Date("2026-12-19T00:00:00Z"),
          { post: async () => "" },
          { skipStoredDays: true },
        ),
      ),
    ).toBe("training_blocked");

    const emailErr = await sendEmail({
      to: "a@b.c",
      subject: "s",
      text: "t",
      signal: new AbortController().signal,
    }).catch((e) => e);
    expect(emailErr).toBeInstanceOf(EmailError);
    expect((emailErr as { code: string }).code).toBe("training_blocked");
    const webhookErr = await sendWebhook(
      "https://hooks.slack.com/services/T0/B0/XYZ",
      { text: "x" },
      { signal: new AbortController().signal },
    ).catch((e) => e);
    expect(webhookErr).toBeInstanceOf(WebhookError);
    expect((webhookErr as { code: string }).code).toBe("training_blocked");

    expect(fetchCalls).toBe(0);
  });
});
