/** Long work: a job runs one tool container in the background. State lives in SQLite; code and
 * standard input stay in memory only, so a job that waits or runs during a restart is reported
 * as interrupted and never runs again. */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isDeniedName } from "../tenant-files";
import type { Audit } from "./audit";
import type { WorkspaceConfig } from "./config";
import type { Caller } from "./identity";
import { ToolError } from "./paths";
import { toolContainerName, type runTool, type RunRequest, type RunResult } from "./runner";

export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
export interface JobView {
  id: string;
  state: JobState;
  outputTail: string;
  files: string[];
  reason?: string;
}
export type JobRequest = Omit<RunRequest, "signal" | "timeoutMs"> & {
  /** SHA-256 of the script or code, for the audit row. */
  hash?: string;
  /** Runs again when the job leaves the queue (the bundle check). */
  verify?: () => Promise<unknown>;
};

export const MAX_RUNNING_JOBS = 2;
export const MAX_QUEUED_JOBS = 20;
const TAIL_CHARS = 8 * 1024;

interface Pending {
  id: string;
  caller: Caller;
  request: JobRequest;
}

export class JobStore {
  private db: Database;
  private queued = new Map<string, Pending[]>();
  private running = new Map<string, number>();
  private controllers = new Map<string, AbortController>();

  constructor(
    dbPath: string,
    private readonly run: typeof runTool,
    private readonly cfg: WorkspaceConfig,
    private readonly opts: { remove?: (container: string) => void; timeoutMs?: number; maxQueued?: number; audit?: Audit } = {},
  ) {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec("PRAGMA user_version = 1");
    this.db.exec(`CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, user TEXT NOT NULL, team TEXT NOT NULL, conversation TEXT NOT NULL,
      state TEXT NOT NULL, output_tail TEXT NOT NULL DEFAULT '', files TEXT NOT NULL DEFAULT '[]',
      reason TEXT, container TEXT NOT NULL, created_at TEXT NOT NULL, finished_at TEXT)`);
  }

  start(c: Caller, r: JobRequest): { jobId: string } {
    const user = c.userId;
    const queue = this.queued.get(user) ?? [];
    const busy = (this.running.get(user) ?? 0) >= MAX_RUNNING_JOBS;
    if (busy && queue.length >= (this.opts.maxQueued ?? MAX_QUEUED_JOBS)) {
      throw new ToolError("the job queue of this user is full; wait for a job to finish or cancel one");
    }
    const id = crypto.randomUUID();
    this.db
      .query("INSERT INTO jobs (id, user, team, conversation, state, container, created_at) VALUES (?, ?, ?, ?, 'queued', ?, ?)")
      .run(id, c.userId, c.variant, c.conversationId, toolContainerName(r.dirs.key), new Date().toISOString());
    queue.push({ id, caller: { ...c }, request: r });
    this.queued.set(user, queue);
    this.next(user);
    return { jobId: id };
  }

  /** null for an unknown job and for a job of another user, team or conversation. */
  get(c: Caller, id: string): JobView | null {
    const row = this.db
      .query("SELECT id, state, output_tail, files, reason FROM jobs WHERE id = ? AND user = ? AND team = ? AND conversation = ?")
      .get(id, c.userId, c.variant, c.conversationId) as
      | { id: string; state: JobState; output_tail: string; files: string; reason: string | null }
      | null;
    if (!row) return null;
    return { id: row.id, state: row.state, outputTail: row.output_tail, files: JSON.parse(row.files), ...(row.reason ? { reason: row.reason } : {}) };
  }

  cancel(c: Caller, id: string): boolean {
    const state = this.get(c, id)?.state;
    if (state !== "queued" && state !== "running") return false;
    this.db.query("UPDATE jobs SET state = 'cancelled', finished_at = ? WHERE id = ?").run(new Date().toISOString(), id);
    const queue = this.queued.get(c.userId);
    if (queue) this.queued.set(c.userId, queue.filter((p) => p.id !== id));
    this.controllers.get(id)?.abort();
    return true;
  }

  /** At boot: whatever was waiting or running belonged to the old process. */
  recover(): number {
    const rows = this.db.query("SELECT id, state, container FROM jobs WHERE state IN ('queued', 'running')").all() as Array<{
      id: string;
      state: JobState;
      container: string;
    }>;
    const update = this.db.query("UPDATE jobs SET state = 'interrupted', reason = ?, finished_at = ? WHERE id = ?");
    for (const row of rows) {
      update.run("the workspace server restarted", new Date().toISOString(), row.id);
      if (row.state === "running") (this.opts.remove ?? this.removeContainer)(row.container);
    }
    return rows.length;
  }

  close(): void {
    this.db.close();
  }

  private removeContainer = (name: string): void => {
    Bun.spawnSync([this.cfg.dockerBin, "rm", "-f", name], { env: this.cfg.dockerEnv, stdout: "ignore", stderr: "ignore", timeout: 10_000 });
  };

  private next(user: string): void {
    const queue = this.queued.get(user);
    while (queue?.length && (this.running.get(user) ?? 0) < MAX_RUNNING_JOBS) {
      const job = queue.shift()!;
      this.running.set(user, (this.running.get(user) ?? 0) + 1);
      void this.execute(job)
        .catch((e) => console.error(`[workspace] job ${job.id} failed: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => {
          this.controllers.delete(job.id);
          this.running.set(user, this.running.get(user)! - 1);
          this.next(this.queued.has(user) ? user : "");
        });
    }
  }

  private async execute({ id, caller, request }: Pending): Promise<void> {
    const started = Date.now();
    const controller = new AbortController();
    this.controllers.set(id, controller);
    const claimed = this.db.query("UPDATE jobs SET state = 'running' WHERE id = ? AND state = 'queued'").run(id);
    if (claimed.changes === 0) return;
    const { container } = this.db.query("SELECT container FROM jobs WHERE id = ?").get(id) as { container: string };
    const timeoutMs = this.opts.timeoutMs ?? this.cfg.jobTimeoutMs;
    const { hash, verify, ...run } = request;

    let result: RunResult | undefined;
    let reason: string | undefined;
    let files: string[] = [];
    try {
      await verify?.();
      result = await this.run(this.cfg, { ...run, name: container, timeoutMs, slotWaitMs: timeoutMs, signal: controller.signal });
      if (result.quota) reason = result.quota;
      else if (result.timedOut) reason = `stopped after ${timeoutMs / 1000} seconds`;
      else if (result.exitCode !== 0) reason = `exit code ${result.exitCode}`;
      files = await this.resultFiles(run);
    } catch (e) {
      reason = e instanceof ToolError ? e.message : "the job could not run. The error was logged.";
      if (!(e instanceof ToolError)) console.error(`[workspace] job ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const output = result ? [result.stdout, result.stderr].filter(Boolean).join("\n--- stderr ---\n") : "";
    // A cancelled or interrupted job keeps that state, whatever the container reported.
    this.db.query("UPDATE jobs SET state = ?, reason = ?, finished_at = ? WHERE id = ? AND state = 'running'")
      .run(reason ? "failed" : "succeeded", reason ?? null, new Date().toISOString(), id);
    this.db.query("UPDATE jobs SET output_tail = ?, files = ? WHERE id = ? AND state != 'interrupted'")
      .run(output.slice(-TAIL_CHARS), JSON.stringify(files), id);
    this.opts.audit?.record({
      user: caller.userId,
      team: caller.variant,
      conversation: caller.conversationId,
      tool: "job",
      hash,
      exitCode: result?.exitCode,
      durationMs: Date.now() - started,
      outputBytes: Buffer.byteLength(output),
    });
  }

  /** What is in output/ after the job, listed inside a container like every file operation. */
  private async resultFiles(run: Omit<RunRequest, "signal" | "timeoutMs">): Promise<string[]> {
    try {
      const r = await this.run(this.cfg, {
        kind: "fs",
        argv: ["list", "output"],
        dirs: run.dirs,
        teamDir: "",
        readOnly: true,
        timeoutMs: 30_000,
        signal: new AbortController().signal,
        maxOutputBytes: 1024 * 1024,
      });
      // The same names that list_files hides.
      return (JSON.parse(r.stdout).entries as string[]).filter((e) => !e.split("/").some((s) => isDeniedName(s.toLowerCase()))).slice(0, 200);
    } catch (e) {
      console.warn(`[workspace] could not list job results: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }
}
