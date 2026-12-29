/** Read-only verification of a dated fleet snapshot against a freshly checked integration ref.
 * @version 1.0.0
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gitCleanEnv } from "./lib/git-env.ts";
import { validSnapshotDate, validateFleetSnapshot } from "./lib/fleet-snapshot-validation.ts";

export type Verdict = "pass" | "unverifiable" | "missing" | "invalid" | "mismatch";
export interface Evidence {
  date: string;
  ref: string;
  commit: string | null;
  path: string;
  expectedObjectId: string | null;
  observedObjectId: string | null;
  verdict: Verdict;
  condition: string;
}
export interface Options {
  repo: string;
  date: string;
  ref: string;
  allowRefs: string[];
  expectedObjectId?: string;
  fetchTimeoutMs?: number;
}
const git = (cwd: string, args: string[], timeout = 30000): Buffer =>
  execFileSync("git", args, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
    timeout,
    env: gitCleanEnv({
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GCM_INTERACTIVE: "Never",
      GIT_SSH_COMMAND: "ssh -oBatchMode=yes -oConnectTimeout=10",
    }) as NodeJS.ProcessEnv,
  });
const str = (cwd: string, args: string[]) => git(cwd, args).toString("utf8").trim();

export function verifySnapshot(o: Options): Evidence {
  const result: Evidence = {
    date: o.date,
    ref: o.ref,
    commit: null,
    path: `memory/skill-graph-metrics/snapshot-${o.date}.json`,
    expectedObjectId: o.expectedObjectId ?? null,
    observedObjectId: null,
    verdict: "unverifiable",
    condition: "",
  };
  const fail = (verdict: Verdict, condition: string) => Object.assign(result, { verdict, condition });
  if (!validSnapshotDate(o.date)) return fail("unverifiable", "invalid expected date");
  if (!o.allowRefs.includes(o.ref) || !/^refs\/remotes\/origin\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(o.ref))
    return fail("unverifiable", "integration ref is not allowlisted");
  let temp: string | undefined;
  try {
    const repo = resolve(o.repo);
    const format = str(repo, ["rev-parse", "--show-object-format"]);
    const oidPattern = format === "sha256" ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/;
    if (o.expectedObjectId && !oidPattern.test(o.expectedObjectId))
      return fail("unverifiable", "invalid producer object ID");
    const commit = str(repo, ["rev-parse", "--verify", `${o.ref}^{commit}`]);
    result.commit = commit;
    const remote = str(repo, ["remote", "get-url", "origin"]);
    const url = remote.startsWith(".") ? resolve(repo, remote) : remote;
    temp = mkdtempSync(join(tmpdir(), "fleet-verify-"));
    git(temp, ["init", "--bare", `--object-format=${format}`, "."]);
    const branch = o.ref.slice("refs/remotes/origin/".length);
    git(
      temp,
      ["fetch", "--no-tags", "--depth=1", "--", url, `refs/heads/${branch}`],
      Math.min(30000, Math.max(1, o.fetchTimeoutMs ?? 30000)),
    );
    const fetched = str(temp, ["rev-parse", "--verify", "FETCH_HEAD^{commit}"]);
    if (commit !== fetched) return fail("unverifiable", "integration ref is stale or differs from refreshed target");
    const listing = git(repo, ["ls-tree", "-z", commit, "--", result.path]);
    if (!listing.length) return fail("missing", "dated path is absent from integration commit");
    const entry =
      listing.toString("utf8").match(/^100644 blob ([0-9a-f]+)\t([^\0]+)\0$/) ??
      listing.toString("utf8").match(/^100755 blob ([0-9a-f]+)\t([^\0]+)\0$/);
    if (!entry || entry[2] !== result.path) return fail("invalid", "dated path is not a regular Git blob");
    result.observedObjectId = entry[1];
    const bytes = git(repo, ["cat-file", "blob", entry[1]]);
    let payload: unknown;
    try {
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return fail("invalid", "blob is not valid UTF-8 JSON");
    }
    const error = validateFleetSnapshot(payload, o.date, true);
    if (error) return fail("invalid", error);
    if (!o.expectedObjectId) return fail("unverifiable", "producer evidence is absent");
    if (entry[1] !== o.expectedObjectId) return fail("mismatch", "integrated blob differs from producer evidence");
    return fail("pass", "exact validated producer blob is integrated");
  } catch {
    return fail("unverifiable", "refresh or ref failure");
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    if (
      !["--repo", "--date", "--ref", "--allow-ref", "--expected-blob"].includes(args[i]) ||
      !args[i + 1] ||
      args[i + 1].startsWith("--")
    ) {
      console.error(
        "usage: bun scripts/verify-fleet-snapshot.ts --date YYYY-MM-DD --ref REF --allow-ref REF [--expected-blob OID] [--repo DIR]",
      );
      process.exit(2);
    }
    values[args[i]] = args[i + 1];
  }
  const evidence = verifySnapshot({
    repo: values["--repo"] ?? ".",
    date: values["--date"] ?? "",
    ref: values["--ref"] ?? "",
    allowRefs: values["--allow-ref"] ? [values["--allow-ref"]] : [],
    expectedObjectId: values["--expected-blob"],
  });
  console.log(JSON.stringify(evidence));
  console.error(`${evidence.date}: ${evidence.verdict}: ${evidence.condition}`);
  if (evidence.verdict !== "pass") process.exitCode = 1;
}
