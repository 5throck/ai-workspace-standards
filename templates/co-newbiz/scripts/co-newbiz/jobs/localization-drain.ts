// @version 1.0.0
/**
 * localization.drain — bounded localization worker drain under the single
 * ADR-0019/ADR-0189 scheduler tick (ADR-0237, design
 * 2026-12-19-multilingual-coverage §12.1). Registered in jobs/index.ts and
 * seeded disabled (D3) by schedule-seed.ts; production enables it only after
 * the queue inspection / dry-run matrix / owner approval.
 *
 * Runs in-process against the scheduler's DB handle (the production tick runs
 * inside the co-newbiz-web container), invoking the job-worker loop with
 * `--loop --class llm --kind localize_artifact --max-jobs 50 --max-seconds 480`.
 * The kind filter guarantees queued non-localization execution jobs
 * (market-sizing.rerun, calibration, etc.) are never claimed, executed or
 * billed by this handler.
 */
import { isTrainingProfile } from "../../../app/web-next/lib/training/profile.ts";
import { runJobWorker } from "../job-worker.ts";
import type { JobHandler } from "./types.ts";

export const LOCALIZATION_DRAIN_JOB_KEY = "localization.drain";
export const LOCALIZATION_DRAIN_DEFAULT_CRON = "*/10 * * * *";
export const LOCALIZATION_DRAIN_TIMEOUT_SEC = 900;
export const LOCALIZATION_DRAIN_MAX_JOBS = 50;
export const LOCALIZATION_DRAIN_MAX_SECONDS = 480;
export const LOCALIZATION_DRAIN_STALE_RECLAIM_SEC = 3600;
export const LOCALIZATION_JOB_KINDS = ["localize_artifact"] as const;

export const localizationDrain: JobHandler = {
  key: LOCALIZATION_DRAIN_JOB_KEY,
  displayName: "Localization worker drain",
  description:
    "Drains queued localize_artifact execution jobs through the bounded job-worker loop (class llm, kind localize_artifact, max 50 jobs / 480 s per run); stale running locks are reclaimed on locked_at age. Seeded disabled; enable only after the pre-enable queue inspection, dry-run matrix and owner approval.",
  defaultCron: LOCALIZATION_DRAIN_DEFAULT_CRON,
  timeoutSec: LOCALIZATION_DRAIN_TIMEOUT_SEC,
  maxRetries: 1,
  // Missed fires are consumed; the next 10-minute slot drains the queue.
  catchup: { mode: "skip" },
  async run(ctx) {
    if (isTrainingProfile()) {
      return {
        skipped: "training_profile_skipped",
        detail: { outcome: "training_profile_skipped" },
      };
    }
    if (ctx.signal.aborted) throw new Error("aborted before drain start");
    const summary = await runJobWorker({
      db: ctx.db,
      loop: true,
      resourceClass: "llm",
      kinds: [...LOCALIZATION_JOB_KINDS],
      maxJobs: LOCALIZATION_DRAIN_MAX_JOBS,
      maxSeconds: LOCALIZATION_DRAIN_MAX_SECONDS,
      staleReclaimSec: LOCALIZATION_DRAIN_STALE_RECLAIM_SEC,
      signal: ctx.signal,
      loadEnv: false,
      workerId: `localization-drain-${process.pid}`,
    });
    return {
      rowsRead: summary.claimed,
      rowsWritten: summary.requeued,
      rowsChanged: summary.succeeded,
      detail: {
        outcome: summary.outcome,
        claimed: summary.claimed,
        succeeded: summary.succeeded,
        failed: summary.failed,
        requeued: summary.requeued,
        tokens: summary.tokens,
        deferred: summary.remainingQueued,
        remainingQueued: summary.remainingQueued,
        stoppedBy: summary.stoppedBy,
        elapsedMs: summary.elapsedMs,
        staleReclaim: summary.staleReclaim,
        jobs: summary.jobs,
      },
    };
  },
};
