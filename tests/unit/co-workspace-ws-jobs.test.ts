import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAudit } from "../../services/co-workspace/src/workspace/audit";
import { loadWorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { JobStore, type JobRequest } from "../../services/co-workspace/src/workspace/jobs";
import { ensureWorkspace } from "../../services/co-workspace/src/workspace/paths";
import type { RunRequest, RunResult } from "../../services/co-workspace/src/workspace/runner";
import { createTools } from "../../services/co-workspace/src/workspace/tools";

// The server runs in a Linux container and refuses a data path with ':', so a Windows drive path.
const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-jobs-")));
const cfg = posix ? loadWorkspaceConfig({
  WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
  WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult,co-work",
}) : undefined!;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
const done = (over: Partial<RunResult> = {}): RunResult => ({ exitCode: 0, stdout: "ok\n", stderr: "", truncated: false, timedOut: false, cancelled: false, ...over });

/** A runner whose script and code runs finish only when the test releases them. */
function fakeRun() {
  const waiting: Array<{ req: RunRequest; finish: (r?: Partial<RunResult>) => void }> = [];
  const run = async (_cfg: unknown, r: RunRequest): Promise<RunResult> => {
    if (r.kind === "fs") return done({ stdout: JSON.stringify({ ok: true, entries: ["output/report.docx", "output/.env"], truncated: false }) });
    return new Promise((resolve) => {
      const finish = (over?: Partial<RunResult>) => resolve(done(over));
      r.signal.addEventListener("abort", () => finish({ cancelled: true, exitCode: 137 }));
      waiting.push({ req: r, finish });
    });
  };
  return { run, waiting };
}
let n = 0;
const store = (run: ReturnType<typeof fakeRun>["run"], opts: ConstructorParameters<typeof JobStore>[3] = {}) =>
  new JobStore(join(dir, `jobs-${n++}.db`), run as never, cfg, opts);
const request = async (c = caller): Promise<JobRequest> => ({ kind: "code", argv: ["bun"], stdin: "UNIQUE-JOB-CODE", dirs: await ensureWorkspace(cfg, c), teamDir: "" });
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(5);
  expect(ok()).toBe(true);
};

describe.skipIf(!posix)("jobs", () => {
  test("a job runs, keeps a bounded output tail and lists result files", async () => {
    const f = fakeRun();
    const jobs = store(f.run);
    const { jobId } = jobs.start(caller, await request());
    await until(() => f.waiting.length === 1);
    expect(jobs.get(caller, jobId)!.state).toBe("running");
    expect(f.waiting[0].req.timeoutMs).toBe(30 * 60_000);
    f.waiting[0].finish({ stdout: "x".repeat(50_000) + "END" });
    await until(() => jobs.get(caller, jobId)!.state === "succeeded");
    const view = jobs.get(caller, jobId)!;
    expect(view.outputTail.endsWith("END")).toBe(true);
    expect(view.outputTail.length).toBeLessThanOrEqual(8 * 1024 + 100);
    expect(view.files).toEqual(["output/report.docx"]);
  });

  test("another user, team or conversation gets not found, and cannot cancel", async () => {
    const f = fakeRun();
    const jobs = store(f.run);
    const { jobId } = jobs.start(caller, await request());
    for (const other of [
      { ...caller, userId: "f".repeat(24) },
      { ...caller, variant: "co-work" },
      { ...caller, conversationId: "22222222-2222-4333-8444-555555555555" },
    ]) {
      expect(jobs.get(other, jobId)).toBeNull();
      expect(jobs.cancel(other, jobId)).toBe(false);
    }
    expect(jobs.get(caller, jobId)!.state).toBe("running");
    jobs.cancel(caller, jobId);
  });

  test("the third job of a user waits, the queue is bounded, another user is not blocked", async () => {
    const f = fakeRun();
    const jobs = store(f.run, { maxQueued: 2 });
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(jobs.start(caller, await request()).jobId);
    await until(() => f.waiting.length === 2);
    expect(ids.map((id) => jobs.get(caller, id)!.state)).toEqual(["running", "running", "queued", "queued"]);
    const full = await request();
    expect(() => jobs.start(caller, full)).toThrow("queue");
    const other = { ...caller, userId: "a".repeat(24) };
    const o = jobs.start(other, await request(other));
    await until(() => f.waiting.length === 3);
    expect(jobs.get(other, o.jobId)!.state).toBe("running");
    f.waiting[0].finish();
    await until(() => jobs.get(caller, ids[2])!.state === "running");
    expect(jobs.get(caller, ids[3])!.state).toBe("queued");
    for (const id of ids) jobs.cancel(caller, id);
    jobs.cancel(other, o.jobId);
  });

  test("a cancelled job never becomes succeeded", async () => {
    const f = fakeRun();
    // A runner that ignores the abort and reports success later.
    const stubborn = async (c: unknown, r: RunRequest) => f.run(c, { ...r, signal: new AbortController().signal });
    const jobs = store(stubborn);
    const a = jobs.start(caller, await request()).jobId;
    await until(() => f.waiting.length === 1);
    expect(jobs.cancel(caller, a)).toBe(true);
    expect(jobs.get(caller, a)!.state).toBe("cancelled");
    f.waiting[0].finish();
    await Bun.sleep(30);
    expect(jobs.get(caller, a)!.state).toBe("cancelled");
    expect(jobs.cancel(caller, a)).toBe(false);
  });

  test("the time limit and a non-zero exit give failed with a reason", async () => {
    const f = fakeRun();
    const jobs = store(f.run, { timeoutMs: 120_000 });
    const a = jobs.start(caller, await request()).jobId;
    const b = jobs.start(caller, await request()).jobId;
    await until(() => f.waiting.length === 2);
    f.waiting[0].finish({ timedOut: true, exitCode: 137 });
    f.waiting[1].finish({ exitCode: 3 });
    await until(() => jobs.get(caller, b)!.state === "failed" && jobs.get(caller, a)!.state === "failed");
    expect(jobs.get(caller, a)!.reason).toContain("120 seconds");
    expect(jobs.get(caller, b)!.reason).toContain("exit code 3");
  });

  test("after a restart, running and queued jobs read interrupted and containers are removed; no code is stored", async () => {
    const f = fakeRun();
    const path = join(dir, "restart.db");
    const first = new JobStore(path, f.run as never, cfg, {});
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(first.start(caller, await request()).jobId);
    await until(() => f.waiting.length === 2);
    const names = f.waiting.map((w) => w.req.name!);
    for (const name of names) expect(name).toMatch(/^co-workspace-tool-[0-9a-f]{16}-[0-9a-f]{8}$/);
    expect(Buffer.from(await Bun.file(path).arrayBuffer()).includes("UNIQUE-JOB-CODE")).toBe(false);
    const removed: string[] = [];
    const second = new JobStore(path, f.run as never, cfg, { remove: (name) => removed.push(name) });
    expect(second.recover()).toBe(3);
    expect(ids.map((id) => second.get(caller, id)!.state)).toEqual(["interrupted", "interrupted", "interrupted"]);
    expect(removed.sort()).toEqual(names.sort());
    // The old process finishing late must not overwrite the verdict.
    f.waiting[0].finish();
    await Bun.sleep(20);
    expect(second.get(caller, ids[0])!.state).toBe("interrupted");
  });

  test("a job end writes an audit row without code", async () => {
    const f = fakeRun();
    const audit = openAudit(join(dir, "audit.db"));
    const jobs = store(f.run, { audit });
    const { jobId } = jobs.start(caller, { ...(await request()), hash: "h".repeat(64) });
    await until(() => f.waiting.length === 1);
    f.waiting[0].finish({ exitCode: 2 });
    await until(() => jobs.get(caller, jobId)!.state === "failed");
    expect(audit.rows()).toEqual([expect.objectContaining({ tool: "job", exit_code: 2, hash: "h".repeat(64) })]);
    expect(JSON.stringify(audit.rows())).not.toContain("UNIQUE-JOB-CODE");
  });

  test("the job tools: start, get, cancel", async () => {
    const f = fakeRun();
    const jobs = store(f.run);
    const tools = createTools(cfg, { run: f.run as never, jobs });
    const call = (name: string, args: unknown, c = caller) => tools.find((t) => t.name === name)!.run(args, { caller: c, signal: new AbortController().signal });
    const started = await call("start_code_job", { language: "python", code: "print(1)" });
    expect(started.isError).toBeFalsy();
    expect(started.audit?.hash).toMatch(/^[0-9a-f]{64}$/);
    const jobId = started.text.match(/[0-9a-f-]{36}/)![0];
    expect((await call("get_job", { jobId })).text).toContain("running");
    expect((await call("get_job", { jobId }, { ...caller, userId: "b".repeat(24) })).text).toContain("not found");
    expect((await call("cancel_job", { jobId })).text).toContain("cancelled");
    expect((await call("start_code_job", { language: "bun", file: "output/a.ts" })).isError).toBe(true);
    // A script that is not in the team bundle does not become a job.
    expect((await call("start_script_job", { script: "output/a.ts" })).isError).toBe(true);
  });
});
