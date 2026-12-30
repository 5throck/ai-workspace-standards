#!/usr/bin/env bun
/** Scheduled fleet snapshot generation. The caller retains state outside the checkout.
 * @version 1.0.0
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { acquireLock, releaseLock } from "./automation-lock.ts";
import { atomicWriteFile } from "./lib/atomic-file.ts";
import { gitCleanEnv } from "./lib/git-env.ts";
import { validSnapshotDate, validateFleetSnapshot } from "./lib/fleet-snapshot-validation.ts";

export interface Receipt {
  version: 1;
  runId: string;
  date: string;
  path: string;
  objectId: string;
  status: "pending" | "complete";
}
export interface PreflightOptions {
  repo: string;
  stateDir: string;
  date: string;
  runId: string;
  timeoutMs?: number;
  projectsDir?: string;
  fleetManifest?: string;
}
const relativePath = (date: string) => `memory/skill-graph-metrics/snapshot-${date}.json`;
const read = (path: string) => readFileSync(path);
const decode = (bytes: Buffer) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
function validate(bytes: Buffer, date: string): void {
  let value: unknown;
  try {
    value = JSON.parse(decode(bytes));
  } catch {
    throw new Error("snapshot is not valid JSON");
  }
  const error = validateFleetSnapshot(value, date, true);
  if (error) throw new Error(`invalid snapshot: ${error}`);
}
function oid(repo: string, bytes: Buffer): string {
  return execFileSync("git", ["hash-object", "--stdin"], {
    cwd: repo,
    input: bytes,
    encoding: "utf8",
    env: gitCleanEnv() as NodeJS.ProcessEnv,
  }).trim();
}
export function preflight(options: PreflightOptions, generate?: (staging: string) => void): Receipt {
  if (!validSnapshotDate(options.date)) throw new Error("a valid scheduled --date is required");
  if (!options.runId || !/^[A-Za-z0-9._-]+$/.test(options.runId)) throw new Error("a safe --run-id is required");
  if (!isAbsolute(options.stateDir)) throw new Error("--state-dir must be absolute");
  const repo = resolve(options.repo),
    state = resolve(options.stateDir);
  let ancestor = state;
  while (!existsSync(ancestor)) {
    const parent = resolve(ancestor, "..");
    if (parent === ancestor) break;
    ancestor = parent;
  }
  const actualState = resolve(realpathSync(ancestor), relative(ancestor, state));
  const rel = relative(realpathSync(repo), actualState);
  if (!rel || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel)))
    throw new Error("state must be outside the disposable checkout");
  const lock = acquireLock("fleet-snapshot-preflight", { stateDir: state });
  if (!lock.ok) throw new Error(lock.message);
  let staging: string | undefined;
  try {
    const folder = join(state, "fleet-snapshot", options.date);
    const receiptPath = join(folder, "receipt.json"),
      artifact = join(folder, "snapshot.json");
    const destination = join(repo, relativePath(options.date));
    mkdirSync(folder, { recursive: true });
    let receipt: Receipt;
    if (existsSync(receiptPath)) {
      receipt = JSON.parse(decode(read(receiptPath)));
      if (
        receipt.version !== 1 ||
        receipt.date !== options.date ||
        receipt.path !== relativePath(options.date) ||
        !["pending", "complete"].includes(receipt.status) ||
        !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(receipt.objectId) ||
        typeof receipt.runId !== "string"
      )
        throw new Error("invalid receipt");
      const saved = read(artifact);
      validate(saved, options.date);
      if (oid(repo, saved) !== receipt.objectId) throw new Error("durable artifact conflicts with receipt");
    } else {
      if (existsSync(destination)) throw new Error("existing destination has no producer receipt");
      staging = mkdtempSync(join(folder, "stage-"));
      const history = join(repo, "memory", "skill-graph-metrics");
      if (existsSync(history))
        for (const name of readdirSync(history)) {
          const match = /^snapshot-(\d{4}-\d{2}-\d{2})\.json$/.exec(name);
          if (match && match[1] < options.date) copyFileSync(join(history, name), join(staging, name));
        }
      if (generate) generate(staging);
      else
        execFileSync(
          process.execPath,
          [
            join(repo, "scripts/skill-graph-fleet-report.ts"),
            "--expected-date",
            options.date,
            "--snapshot-dir",
            staging,
            "--json",
            "--no-html",
            ...(options.projectsDir ? ["--projects-dir", options.projectsDir] : []),
            ...(options.fleetManifest ? ["--fleet-manifest", options.fleetManifest] : []),
          ],
          { cwd: repo, timeout: options.timeoutMs ?? 120000, stdio: ["ignore", "ignore", "inherit"] },
        );
      const bytes = read(join(staging, `snapshot-${options.date}.json`));
      validate(bytes, options.date);
      const objectId = oid(repo, bytes);
      atomicWriteFile(artifact, bytes);
      receipt = {
        version: 1,
        runId: options.runId,
        date: options.date,
        path: relativePath(options.date),
        objectId,
        status: "pending",
      };
      atomicWriteFile(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
    }
    const bytes = read(artifact);
    mkdirSync(join(repo, "memory", "skill-graph-metrics"), { recursive: true });
    if (existsSync(destination)) {
      if (oid(repo, read(destination)) !== receipt.objectId)
        throw new Error("destination conflicts with producer receipt");
    } else {
      const candidate = `${destination}.${randomUUID()}.install`;
      try {
        atomicWriteFile(candidate, bytes);
        try {
          linkSync(candidate, destination);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST" || oid(repo, read(destination)) !== receipt.objectId)
            throw error;
        }
      } finally {
        try {
          unlinkSync(candidate);
        } catch {
          /* absent after failed write */
        }
      }
    }
    if (oid(repo, read(destination)) !== receipt.objectId) throw new Error("installed snapshot conflicts with receipt");
    receipt.status = "complete";
    atomicWriteFile(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
    return receipt;
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
    releaseLock("fleet-snapshot-preflight", { stateDir: state });
  }
}
if (import.meta.main) {
  try {
    const args = process.argv.slice(2),
      values: Record<string, string> = {};
    for (let i = 0; i < args.length; i += 2) {
      if (
        !["--repo", "--state-dir", "--date", "--run-id", "--timeout-ms", "--projects-dir", "--fleet-manifest"].includes(
          args[i],
        ) ||
        !args[i + 1] ||
        args[i + 1].startsWith("--") ||
        values[args[i]]
      )
        throw new Error(
          "usage: bun scripts/fleet-snapshot-preflight.ts --repo DIR --state-dir ABSOLUTE_DIR --date YYYY-MM-DD --run-id ID [--timeout-ms MS]",
        );
      values[args[i]] = args[i + 1];
    }
    const timeout = values["--timeout-ms"] === undefined ? 120000 : Number(values["--timeout-ms"]);
    if (!Number.isSafeInteger(timeout) || timeout < 1) throw new Error("invalid timeout");
    console.log(
      JSON.stringify(
        preflight({
          repo: values["--repo"] ?? ".",
          stateDir: values["--state-dir"] ?? "",
          date: values["--date"] ?? "",
          runId: values["--run-id"] ?? "",
          timeoutMs: timeout,
          projectsDir: values["--projects-dir"],
          fleetManifest: values["--fleet-manifest"],
        }),
      ),
    );
  } catch (error) {
    console.error(`fleet snapshot preflight: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
