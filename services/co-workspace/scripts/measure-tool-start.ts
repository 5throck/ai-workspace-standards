#!/usr/bin/env bun
/**
 * Start time of one no-op tool call through the broker, under the terms of the architect's ruling
 * on spike S3: p95 at or below 1 second for each row, in at least three runs of 100 calls per row,
 * on the host that will serve users, with no unrelated load. It runs inside the workspace server's
 * container, so that each call takes the way a user's call takes:
 *
 *   docker exec <workspace container> bun scripts/measure-tool-start.ts
 *     [--runs 3] [--calls 100] [--parallel 1,4] [--json]
 *
 * Rows: `fs list`, `code bun` and `code python` at each --parallel value (1 to 32), with an empty
 * workspace and no team mount. Calls in parallel are spread over synthetic users, each with at
 * most WORKSPACE_USER_CONTAINERS of them. Their folders are removed at the end.
 *
 * PASS or FAIL is printed only for at least 3 runs of at least 100 calls; anything smaller is a
 * smoke run.
 *
 * Exit: 0 every row passes (or a clean smoke run), 1 a row is above the target or a call failed,
 * 2 usage, or the measurement cannot run.
 */
import { rmSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../src/workspace/config";
import { ensureWorkspace, type WorkspaceDirs } from "../src/workspace/paths";
import { runTool, type RunRequest } from "../src/workspace/runner";

export const TARGET_MS = 1000;
const RULING = { runs: 3, calls: 100 };
const MAX_PARALLEL = 32;
const USAGE = "usage: measure-tool-start.ts [--runs 3] [--calls 100] [--parallel 1,4] [--json]   (parallel values: 1 to 32)";

const NO_OPS: Array<{ name: string; req: Pick<RunRequest, "kind" | "argv" | "stdin" | "readOnly"> }> = [
  { name: "fs list", req: { kind: "fs", argv: ["list", ""], readOnly: true } },
  { name: "code bun", req: { kind: "code", argv: ["bun"], stdin: "// no-op\n" } },
  { name: "code python", req: { kind: "code", argv: ["python"], stdin: "pass\n" } },
];

export interface Sample {
  ms: number;
  /** Set when the call did not succeed. */
  failure?: string;
}

export interface Row {
  row: string;
  parallel: number;
  calls: number;
  failed: number;
  firstFailure?: string;
  median: number;
  p95: number;
  max: number;
}

export interface RunRecord {
  run: number;
  startedAt: string;
  cpus: number;
  docker: string;
  image: string;
  loadBefore: number[];
  loadAfter: number[];
  rows: Row[];
}

/** Nearest-rank percentile of values sorted in ascending order. */
export function percentile(sorted: number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function row(name: string, parallel: number, samples: Sample[]): Row {
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const failures = samples.filter((s) => s.failure !== undefined);
  return {
    row: name,
    parallel,
    calls: samples.length,
    failed: failures.length,
    ...(failures.length ? { firstFailure: failures[0].failure } : {}),
    median: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1],
  };
}

const rowFails = (r: Row) => r.failed > 0 || r.p95 > TARGET_MS;

/** Exit code of a measurement: each row of each run counts by itself. */
export function judge(runs: RunRecord[]): 0 | 1 {
  return runs.some((run) => run.rows.some(rowFails)) ? 1 : 0;
}

function parse(argv: string[]): { runs: number; calls: number; parallel: number[]; json: boolean } | undefined {
  const opts = { runs: RULING.runs, calls: RULING.calls, parallel: [1, 4], json: false };
  const count = (v: string | undefined) => (/^[1-9]\d{0,5}$/.test(v ?? "") ? Number(v) : 0);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") opts.json = true;
    else if ((argv[i] === "--runs" || argv[i] === "--calls") && count(argv[i + 1])) opts[argv[i] === "--runs" ? "runs" : "calls"] = count(argv[++i]);
    else if (argv[i] === "--parallel") {
      const values = (argv[++i] ?? "").split(",").map(count);
      if (!values.every((v) => v >= 1 && v <= MAX_PARALLEL)) return undefined;
      opts.parallel = values;
    } else return undefined;
  }
  return opts;
}

const hex = (bytes: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("hex");

async function measure(cfg: WorkspaceConfig, dirs: WorkspaceDirs[], name: string, req: (typeof NO_OPS)[number]["req"], parallel: number, calls: number, signal: AbortSignal): Promise<Row> {
  const samples: Sample[] = [];
  let next = 0;
  const lane = async (n: number) => {
    // At most the per-user cap of lanes share one user, so no call waits for a slot.
    const own = dirs[Math.floor(n / cfg.userContainers)];
    while (next < calls && !signal.aborted) {
      next++;
      const started = performance.now();
      let failure: string | undefined;
      try {
        const r = await runTool(cfg, { ...req, dirs: own, teamDir: "", timeoutMs: cfg.toolTimeoutMs, signal });
        failure = r.cancelled ? "cancelled" : r.timedOut ? "timed out" : r.exitCode !== 0 ? `exit code ${r.exitCode}` : r.quota;
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
      samples.push({ ms: Math.round(performance.now() - started), ...(failure ? { failure } : {}) });
    }
  };
  await Promise.all(Array.from({ length: parallel }, (_, n) => lane(n)));
  return row(name, parallel, samples.length ? samples : [{ ms: 0, failure: "cancelled" }]);
}

const load = (values: number[]) => values.map((v) => v.toFixed(2)).join(" ");
const line = (cells: Array<string | number>) =>
  cells.map((c, i) => (i === 0 ? String(c).padEnd(12) : String(c).padStart(10))).join("");

function report(run: RunRecord, total: number, ruling: boolean): string[] {
  return [
    `run ${run.run} of ${total}: ${run.startedAt}, ${run.cpus} CPUs, Docker ${run.docker}, image ${run.image}, load ${load(run.loadBefore)} before, ${load(run.loadAfter)} after`,
    line(["row", "parallel", "calls", "failed", "median ms", "p95 ms", "max ms", ...(ruling ? ["verdict"] : [])]),
    ...run.rows.map((r) => line([r.row, r.parallel, r.calls, r.failed, r.median, r.p95, r.max, ...(ruling ? [rowFails(r) ? "FAIL" : "PASS"] : [])])),
    ...run.rows.filter((r) => r.failed).map((r) => `  ${r.row} at ${r.parallel}: ${r.failed} failed call(s), the first: ${r.firstFailure}`),
  ];
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env, print: (line: string) => void = console.log): Promise<number> {
  const opts = parse(argv);
  if (!opts) {
    print(USAGE);
    return 2;
  }
  let cfg: WorkspaceConfig;
  let docker: string;
  try {
    cfg = loadWorkspaceConfig(env);
    const version = Bun.spawnSync([cfg.dockerBin, "version", "--format", "{{.Server.Version}}"], { env: cfg.dockerEnv, timeout: 10_000 });
    docker = version.stdout.toString().trim();
    if (version.exitCode !== 0 || !docker) throw new Error("the Docker server does not answer");
  } catch (e) {
    print(`cannot run: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }

  const ruling = opts.runs >= RULING.runs && opts.calls >= RULING.calls;
  const interrupted = new AbortController();
  const interrupt = () => interrupted.abort();
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const dirs: WorkspaceDirs[] = [];
  const runs: RunRecord[] = [];
  try {
    for (let i = 0; i < Math.ceil(Math.max(...opts.parallel) / cfg.userContainers); i++) {
      const u = hex(16);
      const conversationId = `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`;
      dirs.push(await ensureWorkspace(cfg, { userId: hex(12), conversationId, variant: cfg.variants[0] }));
    }
    for (let run = 1; run <= opts.runs && !interrupted.signal.aborted; run++) {
      const record: RunRecord = {
        run, startedAt: new Date().toISOString(), cpus: cpus().length, docker, image: cfg.toolImage,
        loadBefore: loadavg(), loadAfter: [], rows: [],
      };
      for (const parallel of opts.parallel) {
        for (const { name, req } of NO_OPS) {
          if (!interrupted.signal.aborted) record.rows.push(await measure(cfg, dirs, name, req, parallel, opts.calls, interrupted.signal));
        }
      }
      record.loadAfter = loadavg();
      runs.push(record);
      if (!opts.json) for (const l of report(record, opts.runs, ruling)) print(l);
    }
  } catch (e) {
    print(`cannot run: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    for (const d of dirs) rmSync(join(cfg.dataDir, "workspaces", d.key), { recursive: true, force: true });
  }

  const code = interrupted.signal.aborted ? 2 : judge(runs);
  const summary = interrupted.signal.aborted
    ? "interrupted: not a complete measurement"
    : !ruling
      ? `smoke run, not a ruling measurement${code ? " (a call failed or a p95 is above the target)" : ""}`
      : code
        ? `FAIL: a row is above ${TARGET_MS} ms at p95 or has a failed call`
        : `PASS: every row of every run is at or below ${TARGET_MS} ms at p95`;
  print(opts.json ? JSON.stringify({ ruling, targetMs: TARGET_MS, summary, runs }, null, 2) : summary);
  return code;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
