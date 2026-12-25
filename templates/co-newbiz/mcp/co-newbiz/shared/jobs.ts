// @version 1.0.0
/**
 * In-memory async job manager for MCP meta-tools (start_job / get_job /
 * cancel_job). Jobs are scoped to the MCP server instance (one per stdio
 * process / HTTP session), so no cross-user visibility exists. Results are
 * raw tool results (normally the REST envelope) and are retained for a short
 * TTL; no job ever writes business state itself.
 */
import { randomUUID } from "node:crypto";

export type JobStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface JobProgress {
  progress: number;
  total?: number;
  message?: string;
}

export interface JobError {
  code: string;
  message: string;
}

export interface JobSnapshot {
  job_id: string;
  tool: string;
  status: JobStatus;
  progress: number;
  total?: number;
  message?: string;
  created_at: string;
  started_at: string;
  finished_at?: string;
  result?: unknown;
  error?: JobError;
}

interface JobRecord extends JobSnapshot {
  owner: string;
  controller: AbortController;
  onProgress?: (update: JobProgress) => void;
}

export interface StartJobOptions {
  owner: string;
  tool: string;
  runner: (signal: AbortSignal, report: (update: JobProgress) => void) => Promise<unknown>;
  onProgress?: (update: JobProgress) => void;
}

const JOB_TTL_MS = 60 * 60 * 1000;
const MAX_JOBS_PER_OWNER = 100;

function errorFromResult(result: unknown): JobError | null {
  if (!result || typeof result !== "object") return null;
  const err = (result as { error?: unknown }).error;
  if (!err || typeof err !== "object") return null;
  const e = err as { code?: unknown; message?: unknown };
  if (typeof e.code !== "string") return null;
  return { code: e.code, message: typeof e.message === "string" ? e.message : e.code };
}

function snapshot(record: JobRecord): JobSnapshot {
  const { owner: _owner, controller: _controller, onProgress: _onProgress, ...copy } = record;
  return { ...copy };
}

export class JobManager {
  private readonly jobs = new Map<string, JobRecord>();

  private prune(nowMs: number, owner: string): void {
    for (const [id, rec] of this.jobs) {
      const terminal = rec.status !== "running";
      if (terminal && rec.finished_at && nowMs - Date.parse(rec.finished_at) > JOB_TTL_MS) {
        this.jobs.delete(id);
      }
    }
    const owned = [...this.jobs.values()].filter((j) => j.owner === owner);
    if (owned.length < MAX_JOBS_PER_OWNER) return;
    const terminal = owned
      .filter((j) => j.status !== "running")
      .sort((a, b) => Date.parse(a.finished_at ?? a.created_at) - Date.parse(b.finished_at ?? b.created_at));
    let overflow = owned.length - MAX_JOBS_PER_OWNER + 1;
    for (const rec of terminal) {
      if (overflow <= 0) break;
      this.jobs.delete(rec.job_id);
      overflow--;
    }
  }

  start(opts: StartJobOptions): JobSnapshot {
    const now = new Date();
    this.prune(now.getTime(), opts.owner);
    const controller = new AbortController();
    const record: JobRecord = {
      job_id: `job_${randomUUID()}`,
      tool: opts.tool,
      status: "running",
      progress: 0,
      total: 1,
      message: "started",
      created_at: now.toISOString(),
      started_at: now.toISOString(),
      owner: opts.owner,
      controller,
      onProgress: opts.onProgress,
    };
    this.jobs.set(record.job_id, record);
    this.report(record, { progress: 0, total: 1, message: "started" });

    void Promise.resolve()
      .then(() => opts.runner(controller.signal, (update) => this.report(record, update)))
      .then((result) => {
        if (record.status !== "running") return;
        const err = errorFromResult(result);
        record.result = result;
        if (err) this.finish(record, "failed", err);
        else this.finish(record, "succeeded", undefined);
      })
      .catch((err: unknown) => {
        if (record.status !== "running") return;
        const e = err as { code?: unknown; message?: unknown };
        this.finish(record, "failed", {
          code: typeof e?.code === "string" ? e.code : "tool_error",
          message: err instanceof Error ? err.message : String(err),
        });
      });
    return snapshot(record);
  }

  private report(record: JobRecord, update: JobProgress): void {
    if (record.status !== "running") return;
    if (Number.isFinite(update.progress)) record.progress = update.progress;
    if (update.total !== undefined) record.total = update.total;
    if (update.message !== undefined) record.message = update.message;
    try {
      record.onProgress?.({ ...update });
    } catch {
      /* notification failure never affects the job */
    }
  }

  private finish(record: JobRecord, status: "succeeded" | "failed" | "cancelled", error?: JobError): void {
    record.status = status;
    record.finished_at = new Date().toISOString();
    if (error) record.error = error;
    if (status === "succeeded") {
      record.progress = record.total ?? 1;
      record.message = "completed";
    } else {
      record.message = error ? `${error.code}: ${error.message}` : "cancelled";
    }
    try {
      record.onProgress?.({
        progress: record.progress,
        ...(record.total !== undefined ? { total: record.total } : {}),
        message: record.message,
      });
    } catch {
      /* notification failure never affects the job */
    }
  }

  get(owner: string, jobId: string): JobSnapshot | undefined {
    const rec = this.jobs.get(jobId);
    if (!rec || rec.owner !== owner) return undefined;
    return snapshot(rec);
  }

  cancel(owner: string, jobId: string): JobSnapshot | undefined {
    const rec = this.jobs.get(jobId);
    if (!rec || rec.owner !== owner) return undefined;
    if (rec.status === "running") {
      rec.controller.abort();
      this.finish(rec, "cancelled");
    }
    return snapshot(rec);
  }
}
