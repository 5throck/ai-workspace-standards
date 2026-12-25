#!/usr/bin/env bun
// @version 1.2.0 (2026-12-19: PR-3 localization drain — `--kind <kind>[,...]` (repeatable) filter,
// `--max-jobs <n>` (default 50) and `--max-seconds <n>` (default 480) bounds, exported
// `runJobWorker` for the in-process `localization.drain` scheduler handler, structured summary.
// Design 2026-12-19-multilingual-coverage §12.1 / ADR-0237.)
// 1.1.0 (2026-12-14: non-retryable failures — LLM 429 / open provider breaker — are
// confirmed on the first attempt (`failJob(..., { noRetry: true })`) instead of being requeued
// into the same rate limit; design 2026-12-12-s1-consistency-design §10.9.)
//
// job-worker — independent parallel execution layer child-process entry point (design
// 2026-09-19-sim-engine-runtime-separation §3). One process claims one queued job by default
// (drain with `--loop`), runs the adapter handler, records result/failure and exits.
//
// Usage:
//   bun scripts/co-newbiz/job-worker.ts [--class llm|web|numeric] [--kind <kind>[,...]]...
//        [--loop] [--max-jobs <n>] [--max-seconds <n>] [--job <id>]
//        [--handlers <module.ts>] [--stale-reclaim <sec>]
//
//   --class         resource class filter (concurrency-cap unit)
//   --kind          job kind filter (repeatable, comma-separated; e.g. localize_artifact)
//   --loop          keep claiming until the queue is empty or a bound stops the run
//   --max-jobs      max jobs claimed by a --loop run (default 50)
//   --max-seconds   stop claiming once elapsed runtime reaches this bound (default 480)
//   --job <id>      claim one specific job (debug/re-run)
//   --handlers      additional handler module (registers via registerExecutionJobHandler)
//   --stale-reclaim reclaim running jobs older than this (seconds, default 3600) on start
//
// Exit code: 0 = done/empty (or training-profile suppressed), 1 = job failure/error.
import { getDb } from "../../db/client.ts";
import {
  claimJobById,
  claimNextJob,
  completeJob,
  failJob,
  isNonRetryableJobError,
  reclaimStaleJobs,
  type ExecutionJobRow,
  type ResourceClass,
} from "../../app/web-next/lib/execution-jobs.ts";
import { getExecutionJobHandler } from "../../app/web-next/lib/execution-job-handlers.ts";
import { loadRootEnvPipelineKeys } from "../../app/web-next/lib/llm.ts";
import { isTrainingProfile } from "../../app/web-next/lib/training/profile.ts";
import { localizationBudgetExhausted } from "../../app/web-next/lib/localization/budget.ts";
import { LOCALIZATION_JOB_KIND } from "../../app/web-next/lib/localization/job.ts";

export const DEFAULT_MAX_JOBS = 50;
export const DEFAULT_MAX_SECONDS = 480;
export const DEFAULT_STALE_RECLAIM_SEC = 3600;

export type WorkerStoppedBy =
  | "empty"
  | "single"
  | "max_jobs"
  | "max_seconds"
  | "failed"
  | "aborted"
  | "budget_exhausted"
  | "training_profile_skipped";

export interface WorkerJobOutcome {
  id: string;
  kind: string;
  outcome: "succeeded" | "requeued" | "failed";
  error?: string;
}

export interface WorkerRunSummary {
  outcome: "completed" | "failed" | "training_profile_skipped" | "aborted";
  exitCode: number;
  claimed: number;
  succeeded: number;
  failed: number;
  requeued: number;
  tokens: number;
  remainingQueued: number;
  stoppedBy: WorkerStoppedBy;
  elapsedMs: number;
  staleReclaim: { requeued: number; failed: number };
  jobs: WorkerJobOutcome[];
}

export interface JobWorkerOptions {
  /** Existing DB handle (in-process handler). Defaults to getDb(). */
  db?: ReturnType<typeof getDb>;
  loop?: boolean;
  resourceClass?: ResourceClass;
  kinds?: readonly string[];
  jobId?: string;
  handlersModule?: string;
  staleReclaimSec?: number;
  maxJobs?: number;
  maxSeconds?: number;
  signal?: AbortSignal;
  nowMs?: () => number;
  workerId?: string;
  /** Load root .env pipeline keys (CLI default true; in-process handler false). */
  loadEnv?: boolean;
  /** Handler resolver override for tests. */
  getHandler?: (kind: string) => ReturnType<typeof getExecutionJobHandler>;
  /** Logger override for tests; defaults to console. */
  log?: (message: string, level?: "info" | "warn" | "error") => void;
}

export function normalizeKinds(kinds?: readonly string[] | null): string[] | undefined {
  if (!kinds) return undefined;
  const out: string[] = [];
  for (const raw of kinds) {
    for (const part of String(raw).split(",")) {
      const k = part.trim();
      if (k && !out.includes(k)) out.push(k);
    }
  }
  return out.length > 0 ? out : undefined;
}

function extractTokens(result: unknown): number {
  if (!result || typeof result !== "object") return 0;
  const r = result as Record<string, unknown>;
  if (typeof r.usageTokens === "number" && Number.isFinite(r.usageTokens)) return r.usageTokens;
  const detail = r.detail;
  if (detail && typeof detail === "object") {
    const d = detail as Record<string, unknown>;
    if (typeof d.usageTokens === "number" && Number.isFinite(d.usageTokens)) return d.usageTokens;
    if (typeof d.tokens === "number" && Number.isFinite(d.tokens)) return d.tokens;
  }
  return 0;
}

function countRemainingQueued(
  db: ReturnType<typeof getDb>,
  resourceClass: ResourceClass | undefined,
  kinds: string[] | undefined,
): number {
  try {
    const conditions = ["status = 'queued'"];
    const params: string[] = [];
    if (resourceClass) {
      conditions.push("resource_class = ?");
      params.push(resourceClass);
    }
    if (kinds) {
      conditions.push(`kind IN (${kinds.map(() => "?").join(",")})`);
      params.push(...kinds);
    }
    const row = db.query(`SELECT COUNT(*) AS n FROM execution_job WHERE ${conditions.join(" AND ")}`).get(...params) as
      | { n?: number }
      | undefined;
    return typeof row?.n === "number" ? row.n : 0;
  } catch {
    return 0;
  }
}

const defaultLog = (message: string, level: "info" | "warn" | "error" = "info"): void => {
  if (level === "error") console.error(message);
  else if (level === "warn") console.warn(message);
  else console.info(message);
};

/**
 * Bounded execution-job drain loop. Shared by the CLI entry point and the
 * `localization.drain` scheduler handler (in-process, same DB handle).
 * Training profile suppresses everything before env loading / DB open / claim.
 */
export async function runJobWorker(opts: JobWorkerOptions = {}): Promise<WorkerRunSummary> {
  const log = opts.log ?? defaultLog;
  const loop = opts.loop === true;
  const nowMs = opts.nowMs ?? (() => Date.now());
  const startedAt = nowMs();
  const staleReclaim = { requeued: 0, failed: 0 };
  const jobs: WorkerJobOutcome[] = [];

  if (isTrainingProfile()) {
    log(
      "[job-worker] training deployment profile active — execution job worker suppressed (training_profile_skipped)",
      "warn",
    );
    return {
      outcome: "training_profile_skipped",
      exitCode: 0,
      claimed: 0,
      succeeded: 0,
      failed: 0,
      requeued: 0,
      tokens: 0,
      remainingQueued: 0,
      stoppedBy: "training_profile_skipped",
      elapsedMs: nowMs() - startedAt,
      staleReclaim,
      jobs,
    };
  }

  const maxJobs = opts.maxJobs ?? DEFAULT_MAX_JOBS;
  if (!Number.isInteger(maxJobs) || maxJobs < 1) {
    throw new Error(`job-worker: invalid --max-jobs '${String(opts.maxJobs)}' (expected a positive integer)`);
  }
  const maxSeconds = opts.maxSeconds ?? DEFAULT_MAX_SECONDS;
  if (typeof maxSeconds !== "number" || !Number.isFinite(maxSeconds) || maxSeconds <= 0) {
    throw new Error(`job-worker: invalid --max-seconds '${String(opts.maxSeconds)}' (expected a positive number)`);
  }
  const staleSec = opts.staleReclaimSec ?? DEFAULT_STALE_RECLAIM_SEC;
  if (!Number.isFinite(staleSec) || staleSec < 0) {
    throw new Error(`job-worker: invalid --stale-reclaim '${String(opts.staleReclaimSec)}'`);
  }
  const kinds = normalizeKinds(opts.kinds);
  const resourceClass = opts.resourceClass;

  // Root .env pipeline keys (loader is idempotent; skipped for in-process handler).
  if (opts.loadEnv !== false) loadRootEnvPipelineKeys();
  // Dynamic module path is runtime-only; opt out of bundler analysis (Turbopack via the
  // admin schedule-jobs route imports this module transitively through jobs/localization-drain.ts).
  if (opts.handlersModule) await import(/* turbopackIgnore: true */ opts.handlersModule);

  const db = opts.db ?? getDb();
  const reclaimed = reclaimStaleJobs(db, { staleSec });
  staleReclaim.requeued = reclaimed.requeued;
  staleReclaim.failed = reclaimed.failed;

  const worker = opts.workerId ?? `job-worker-${process.pid}`;
  const resolveHandler = opts.getHandler ?? getExecutionJobHandler;
  const jobLimit = loop ? maxJobs : 1;

  let claimed = 0;
  let succeeded = 0;
  let failed = 0;
  let requeued = 0;
  let tokens = 0;
  let exitCode = 0;
  let stoppedBy: WorkerStoppedBy = "empty";

  for (;;) {
    if (opts.signal?.aborted) {
      stoppedBy = "aborted";
      exitCode = 1;
      break;
    }
    if (claimed >= jobLimit) {
      stoppedBy = loop ? "max_jobs" : "single";
      break;
    }
    if (nowMs() - startedAt >= maxSeconds * 1000) {
      stoppedBy = "max_seconds";
      break;
    }
    // Monthly localization budget cap (ADR-0237 decision 6): localize_artifact
    // jobs stay queued (no claim, no attempt increment, no LLM call). Other
    // queued kinds remain claimable even when the filter is unfiltered or mixed.
    let budgetSkippedLocalization = false;
    let excludeKinds: readonly string[] | undefined;
    if (localizationBudgetExhausted(db)) {
      if (opts.jobId) {
        const target = db.query("SELECT kind FROM execution_job WHERE id = ?").get(opts.jobId) as
          | { kind: string }
          | undefined;
        if (target?.kind === LOCALIZATION_JOB_KIND) {
          stoppedBy = "budget_exhausted";
          break;
        }
      } else if (!kinds || kinds.includes(LOCALIZATION_JOB_KIND)) {
        excludeKinds = [LOCALIZATION_JOB_KIND];
        budgetSkippedLocalization = true;
      }
    }

    const job: ExecutionJobRow | null = opts.jobId
      ? claimJobById(db, opts.jobId, { worker, kinds })
      : claimNextJob(db, { resourceClass, kinds, excludeKinds, worker });
    if (!job) {
      if (budgetSkippedLocalization) {
        const queuedLocalization = db
          .query("SELECT COUNT(*) AS n FROM execution_job WHERE kind = ? AND status = 'queued'")
          .get(LOCALIZATION_JOB_KIND) as { n: number } | undefined;
        if ((queuedLocalization?.n ?? 0) > 0) {
          stoppedBy = "budget_exhausted";
          break;
        }
      }
      stoppedBy = claimed === 0 ? "empty" : loop ? "empty" : "single";
      break;
    }
    claimed += 1;
    const handler = resolveHandler(job.kind);
    log(`[job-worker] claimed ${job.id} kind=${job.kind} attempt=${job.attempt}`);
    if (!handler) {
      const msg = `no registered handler for kind=${job.kind} (check --handlers module)`;
      failJob(db, job.id, msg, { noRetry: true });
      failed += 1;
      exitCode = 1;
      stoppedBy = "failed";
      jobs.push({ id: job.id, kind: job.kind, outcome: "failed", error: msg });
      log(`[job-worker] failed ${job.id}: no handler for kind=${job.kind}`, "error");
      break;
    }
    const timeoutSec = handler.timeoutSec ?? job.timeout_sec;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const payload = JSON.parse(job.payload_json) as unknown;
      const result = await Promise.race([
        handler.run(payload, { db, job }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error(`job timeout (${timeoutSec}s)`));
          }, timeoutSec * 1000);
        }),
      ]);
      completeJob(db, job.id, result);
      succeeded += 1;
      tokens += extractTokens(result);
      jobs.push({ id: job.id, kind: job.kind, outcome: "succeeded" });
      log(`[job-worker] succeeded ${job.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const message = timedOut ? `timeout: ${msg}` : msg;
      const out = failJob(db, job.id, message, { noRetry: isNonRetryableJobError(err) });
      log(
        `[job-worker] failed ${job.id} attempt=${job.attempt} (${out.requeued ? "requeued" : "final"}): ${message}`,
        "error",
      );
      if (out.requeued) {
        requeued += 1;
        exitCode = 1;
        jobs.push({ id: job.id, kind: job.kind, outcome: "requeued", error: message });
      } else {
        failed += 1;
        exitCode = 1;
        stoppedBy = "failed";
        jobs.push({ id: job.id, kind: job.kind, outcome: "failed", error: message });
        break;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!loop) {
      stoppedBy = "single";
      break;
    }
  }

  const outcome = stoppedBy === "aborted" ? "aborted" : exitCode !== 0 ? "failed" : "completed";
  return {
    outcome,
    exitCode,
    claimed,
    succeeded,
    failed,
    requeued,
    tokens,
    remainingQueued: countRemainingQueued(db, resourceClass, kinds),
    stoppedBy,
    elapsedMs: nowMs() - startedAt,
    staleReclaim,
    jobs,
  };
}

function argValues(args: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name && i + 1 < args.length) out.push(args[i + 1]);
  }
  return out;
}

function argValue(args: string[], name: string): string | undefined {
  const values = argValues(args, name);
  return values.length > 0 ? values[values.length - 1] : undefined;
}

export function parseWorkerArgs(args: string[]): JobWorkerOptions {
  const rawClass = argValue(args, "--class");
  const kindValues = argValues(args, "--kind");
  const rawMaxJobs = argValue(args, "--max-jobs");
  const rawMaxSeconds = argValue(args, "--max-seconds");
  const rawStale = argValue(args, "--stale-reclaim");
  const maxJobs = rawMaxJobs === undefined ? undefined : Number(rawMaxJobs);
  if (maxJobs !== undefined && (!Number.isInteger(maxJobs) || maxJobs < 1)) {
    throw new Error(`job-worker: invalid --max-jobs '${rawMaxJobs}' (expected a positive integer)`);
  }
  const maxSeconds = rawMaxSeconds === undefined ? undefined : Number(rawMaxSeconds);
  if (maxSeconds !== undefined && (!Number.isFinite(maxSeconds) || maxSeconds <= 0)) {
    throw new Error(`job-worker: invalid --max-seconds '${rawMaxSeconds}' (expected a positive number)`);
  }
  const staleReclaimSec = rawStale === undefined ? undefined : Number(rawStale);
  if (staleReclaimSec !== undefined && (!Number.isFinite(staleReclaimSec) || staleReclaimSec < 0)) {
    throw new Error(`job-worker: invalid --stale-reclaim '${rawStale}' (expected a non-negative number)`);
  }
  return {
    loop: args.includes("--loop"),
    resourceClass: rawClass as ResourceClass | undefined,
    kinds: kindValues.length > 0 ? normalizeKinds(kindValues) : undefined,
    jobId: argValue(args, "--job"),
    handlersModule: argValue(args, "--handlers"),
    staleReclaimSec,
    maxJobs,
    maxSeconds,
  };
}

if (import.meta.main) {
  let options: JobWorkerOptions;
  try {
    options = parseWorkerArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
  runJobWorker(options)
    .then((summary) => {
      if (summary.outcome === "training_profile_skipped") {
        console.log(JSON.stringify({ outcome: "training_profile_skipped" }));
      } else {
        console.log(JSON.stringify(summary));
      }
      process.exit(summary.exitCode);
    })
    .catch((err) => {
      console.error(`job-worker failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
