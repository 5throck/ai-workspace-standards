#!/usr/bin/env bun
/**
 * prune-merged-branches.ts — fleet-wide LOCAL merged-branch pruner
 * (design docs/designs/2026-11-29-prune-merged-branches-design.md, ticket
 * T-20261129-022). For each fleet member repo (enumerated via the membership
 * SSOT wrapper `scripts/fleet-list.ts --json` — never a hardcoded set, never a
 * raw Projects/co-* glob), delete LOCAL branches that are fully merged into
 * the repo's default branch (main).
 * @version 1.0.0
 *
 * v1.0.0 (2026-11-29, spec
 *          docs/designs/2026-11-29-prune-merged-branches-design.md,
 *          T-20261129-022): initial — DRY RUN by default; `--apply` performs
 *          the deletions.
 *
 * Purpose:
 *   Feature branches accumulate across the Projects/co-* fleet after their
 *   PRs merge. This tool reports (dry run) and deletes (--apply) local
 *   branches that `git branch --merged <default>` lists.
 *
 * Usage:
 *   bun scripts/prune-merged-branches.ts [--apply] [--json]
 *                                        [--repo Projects/co-x]
 *                                        [--root <path>]
 *
 *   --apply             perform the deletions (default: dry run, nothing is
 *                       deleted)
 *   --json              machine-readable report (same facts as the human
 *                       report, plus mode/root/summary)
 *   --repo Projects/co-x  single-repo override for spot checks; must be a
 *                       fleet member per fleet-list output, else usage error
 *   --root <path>       workspace root override (fixtures / read-only
 *                       inspection of another checkout — same affordance as
 *                       fleet-list.ts --root)
 *
 * Exit codes: 0 success (including zero candidates); 1 operational failure
 * (fleet-list failed); 2 usage error.
 *
 * Safety notes (design §3 — all mandatory):
 *   1. Deletion is ONLY `git branch -d -- <name>` (the safe flag — git
 *      refuses unmerged branches). The force spelling appears nowhere here.
 *   2. The default branch (main) and the CURRENTLY CHECKED OUT branch of any
 *      repo are never candidates.
 *   3. Branches checked out in ANY worktree (`git worktree list
 *      --porcelain`) are protected.
 *   4. `git fetch --prune` runs first per repo (remote-tracking hygiene;
 *      failure is a warning — candidate math reads local refs only), then
 *      `git branch --merged <default>` defines the candidate set.
 *   5. A dirty tracked tree or non-default checkout is still safe to prune
 *      (branch deletion does not touch the working tree) — but a repo with
 *      an in-progress REBASE_HEAD/MERGE_HEAD is skipped entirely.
 *   6. Full per-repo reporting: candidates, deleted, skipped (with reasons).
 */

import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { die } from "./lib/error-handling.ts";

// ── Types ──────────────────────────────────────────────────────────────────

interface RepoSkip {
  branch: string;
  reason: string;
}

interface RepoReport {
  repo: string;
  default_branch: string | null;
  current_branch: string | null;
  candidates: string[];
  deleted: string[];
  failed: Array<{ branch: string; detail: string }>;
  skipped: RepoSkip[];
  warnings: string[];
  /** Repo-level skip reason (repo produced no candidate computation). */
  skip_reason: "not-a-git-repo" | "no-default-branch" | "rebase-or-merge-in-progress" | null;
}

interface FleetReport {
  mode: "dry-run" | "apply";
  root: string;
  repos: RepoReport[];
  summary: { repos: number; candidates: number; deleted: number; skipped: number; failed: number };
}

// ── Environment hygiene ────────────────────────────────────────────────────

// Hooks (pre-push) run `bun test` with GIT_DIR exported, and every git spawn
// honors GIT_DIR over cwd/-C-based discovery — strip the ambient git-context
// variables so every spawn here resolves the repo from its explicit -C path
// (the git-aware-scan.test.ts discipline, applied on the script side too).
const GIT_ENV_KEYS = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY"] as const;

function sanitizedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of GIT_ENV_KEYS) delete env[key];
  return env;
}

/** Run a git command inside `repo`; never throws — callers read the status. */
function git(repo: string, args: string[]): { status: number; stdout: string; stderr: string } {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf-8", env: sanitizedEnv() });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// ── Fleet enumeration (membership SSOT — design §2) ────────────────────────

/** Fleet member paths via scripts/fleet-list.ts --json (the SSOT wrapper CLI).
 * One derivation source, zero hardcoded member names. Exits 1 when the
 * wrapper fails (fail-closed, mirroring fleet-list's own contract). */
function fleetMembers(root: string): string[] {
  const cli = resolve(import.meta.dir, "fleet-list.ts");
  const r = spawnSync(process.execPath, [cli, "--json", "--root", root], {
    encoding: "utf-8",
    env: sanitizedEnv(),
  });
  if (r.status !== 0) {
    die(`fleet-list.ts failed (exit ${r.status}): ${(r.stderr ?? "").trim()}`, 1);
  }
  try {
    const parsed = JSON.parse(r.stdout ?? "") as { projects?: unknown };
    if (!Array.isArray(parsed.projects) || parsed.projects.some((p) => typeof p !== "string")) {
      die(`fleet-list.ts --json returned an unexpected shape (missing projects[] strings)`, 1);
    }
    return parsed.projects as string[];
  } catch {
    die(`fleet-list.ts --json produced non-JSON output: ${(r.stdout ?? "").slice(0, 200)}`, 1);
  }
}

// ── Candidate selection (pure — exported for tests) ────────────────────────

/** Rail 2/3 filter over the merged list: drop the default branch, the current
 * branch, and every worktree-checked-out branch, recording each exclusion as
 * a typed skip so the report explains itself. Sorted for deterministic
 * output. */
export function selectPruneCandidates(
  merged: string[],
  opts: { defaultBranch: string; currentBranch: string | null; protectedBranches: ReadonlySet<string> },
): { candidates: string[]; skipped: RepoSkip[] } {
  const candidates: string[] = [];
  const skipped: RepoSkip[] = [];
  for (const name of [...merged].sort()) {
    if (name === opts.defaultBranch) {
      skipped.push({ branch: name, reason: "default-branch" });
    } else if (opts.currentBranch !== null && name === opts.currentBranch) {
      skipped.push({ branch: name, reason: "currently-checked-out" });
    } else if (opts.protectedBranches.has(name)) {
      skipped.push({ branch: name, reason: "checked-out-in-worktree" });
    } else {
      candidates.push(name);
    }
  }
  return { candidates, skipped };
}

// ── Per-repo inspection ────────────────────────────────────────────────────

function isGitRepo(repo: string): boolean {
  const r = git(repo, ["rev-parse", "--is-inside-work-tree"]);
  return r.status === 0 && r.stdout.trim() === "true";
}

/** Rail 5: an in-progress rebase/merge skips the repo entirely. Resolved via
 * `git rev-parse --git-path` so linked-worktree layouts resolve correctly. */
function rebaseOrMergeInProgress(repo: string): boolean {
  for (const guard of ["REBASE_HEAD", "MERGE_HEAD"]) {
    const r = git(repo, ["rev-parse", "--git-path", guard]);
    if (r.status === 0) {
      const p = resolve(repo, r.stdout.trim());
      if (existsSync(p)) return true;
    }
  }
  return false;
}

/** Rail 4's anchor: local `main` first, then the origin/HEAD basename.
 * null → the repo is skipped (no-default-branch). */
function resolveDefaultBranch(repo: string): string | null {
  if (git(repo, ["show-ref", "--verify", "--quiet", "refs/heads/main"]).status === 0) return "main";
  const r = git(repo, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (r.status === 0 && r.stdout.trim().length > 0) {
    return basename(r.stdout.trim());
  }
  return null;
}

function currentBranch(repo: string): string | null {
  const r = git(repo, ["branch", "--show-current"]);
  if (r.status !== 0) return null;
  const name = r.stdout.trim();
  return name.length > 0 ? name : null; // detached HEAD → null
}

/** Rail 3: every branch checked out in ANY worktree (the main checkout is
 * itself a worktree in this listing). */
function worktreeBranches(repo: string): Set<string> {
  const out = new Set<string>();
  const r = git(repo, ["worktree", "list", "--porcelain"]);
  if (r.status !== 0) return out;
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("branch refs/heads/")) out.add(line.slice("branch refs/heads/".length));
  }
  return out;
}

/** Rail 4: merged-only candidates, after a fetch --prune whose failure is a
 * recorded warning (candidate math reads LOCAL refs only). */
function mergedBranches(repo: string, defaultBranch: string, warnings: string[]): string[] {
  const fetch = git(repo, ["fetch", "--prune"]);
  if (fetch.status !== 0) {
    warnings.push(
      `fetch --prune failed (continuing — candidate math reads local refs): ${fetch.stderr.trim().split("\n")[0]}`,
    );
  }
  const r = git(repo, ["branch", "--merged", defaultBranch, "--format", "%(refname:short)"]);
  if (r.status !== 0) {
    warnings.push(`git branch --merged failed: ${r.stderr.trim().split("\n")[0]}`);
    return [];
  }
  return r.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

// ── Deletion (rail 1: `-d --` only) ────────────────────────────────────────

function deleteBranch(repo: string, branch: string): { ok: true } | { ok: false; detail: string } {
  const r = git(repo, ["branch", "-d", "--", branch]);
  if (r.status !== 0) {
    return { ok: false, detail: r.stderr.trim() || `git branch -d exited ${r.status}` };
  }
  return { ok: true };
}

// ── Per-repo driver ────────────────────────────────────────────────────────

function pruneRepo(repoPath: string, repo: string, apply: boolean): RepoReport {
  const report: RepoReport = {
    repo: repoPath,
    default_branch: null,
    current_branch: null,
    candidates: [],
    deleted: [],
    failed: [],
    skipped: [],
    warnings: [],
    skip_reason: null,
  };
  if (!isGitRepo(repo)) {
    report.skip_reason = "not-a-git-repo";
    return report;
  }
  if (rebaseOrMergeInProgress(repo)) {
    report.skip_reason = "rebase-or-merge-in-progress";
    return report;
  }
  const def = resolveDefaultBranch(repo);
  if (def === null) {
    report.skip_reason = "no-default-branch";
    return report;
  }
  report.default_branch = def;
  report.current_branch = currentBranch(repo);
  const merged = mergedBranches(repo, def, report.warnings);
  const protectedBranches = worktreeBranches(repo);
  const selection = selectPruneCandidates(merged, {
    defaultBranch: def,
    currentBranch: report.current_branch,
    protectedBranches,
  });
  report.candidates = selection.candidates;
  report.skipped = selection.skipped;
  if (apply) {
    for (const branch of selection.candidates) {
      const result = deleteBranch(repo, branch);
      if (result.ok) report.deleted.push(branch);
      else report.failed.push({ branch, detail: result.detail });
    }
  }
  return report;
}

// ── Reporting ──────────────────────────────────────────────────────────────

function summarize(repos: RepoReport[]): FleetReport["summary"] {
  const summary = { repos: repos.length, candidates: 0, deleted: 0, skipped: 0, failed: 0 };
  for (const r of repos) {
    summary.candidates += r.candidates.length;
    summary.deleted += r.deleted.length;
    summary.skipped += r.skipped.length;
    summary.failed += r.failed.length;
  }
  return summary;
}

function printHuman(report: FleetReport): void {
  console.log(`prune-merged-branches — mode: ${report.mode}`);
  for (const r of report.repos) {
    if (r.skip_reason !== null) {
      console.log(`${r.repo}  [skipped: ${r.skip_reason}]`);
      continue;
    }
    console.log(`${r.repo}  [default: ${r.default_branch}${r.current_branch ? `, current: ${r.current_branch}` : ""}]`);
    if (r.candidates.length > 0) {
      console.log(`  candidates (${r.candidates.length}): ${r.candidates.join(", ")}`);
    } else {
      console.log(`  candidates (0)`);
    }
    if (r.deleted.length > 0) console.log(`  deleted (${r.deleted.length}): ${r.deleted.join(", ")}`);
    if (r.failed.length > 0) {
      for (const f of r.failed) console.log(`  FAILED to delete ${f.branch}: ${f.detail}`);
    }
    if (r.skipped.length > 0) {
      for (const s of r.skipped) console.log(`  skipped ${s.branch}: ${s.reason}`);
    }
    for (const w of r.warnings) console.log(`  warning: ${w}`);
  }
  const s = report.summary;
  console.log(
    `summary: ${s.repos} repos scanned, ${s.candidates} candidate(s), ${s.deleted} deleted, ${s.skipped} skipped, ${s.failed} failed`,
  );
  if (report.mode === "dry-run") {
    console.log(`dry run — no branches were deleted; re-run with --apply to delete`);
  }
}

// ── CLI ────────────────────────────────────────────────────────────────────

function parseArgs(argv: string[]): { apply: boolean; json: boolean; repo?: string; root?: string; help: boolean } {
  const out: { apply: boolean; json: boolean; repo?: string; root?: string; help: boolean } = {
    apply: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") out.apply = true;
    else if (argv[i] === "--json") out.json = true;
    else if (argv[i] === "--repo") out.repo = argv[++i];
    else if (argv[i] === "--root") out.root = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") out.help = true;
    else {
      die(
        `prune-merged-branches.ts: unknown argument '${argv[i]}' (accepted: --apply, --json, --repo <path>, --root <path>, --help)`,
        2,
      );
    }
  }
  if (out.repo !== undefined && out.repo.length === 0) {
    die("prune-merged-branches.ts: --repo requires a value (Projects/co-x)", 2);
  }
  if (out.root !== undefined && out.root.length === 0) {
    die("prune-merged-branches.ts: --root requires a value", 2);
  }
  return out;
}

function main(): void {
  const { apply, json, repo: repoArg, root: rootArg, help } = parseArgs(process.argv.slice(2));
  const root = resolve(rootArg ?? resolve(import.meta.dir, ".."));
  if (help) {
    console.log(`prune-merged-branches.ts — fleet-wide LOCAL merged-branch pruner (dry run by default)

Usage: bun scripts/prune-merged-branches.ts [--apply] [--json] [--repo Projects/co-x] [--root <path>]

Deletes LOCAL branches fully merged into each fleet repo's default branch
(main) with 'git branch -d' ONLY — the safe flag (git refuses unmerged).
Never touches the default branch, the current branch, or any branch checked
out in a worktree; repos mid-rebase/mid-merge are skipped entirely.
Default is a DRY RUN: pass --apply to actually delete.`);
    return;
  }
  const members = fleetMembers(root);
  const repos = repoArg !== undefined ? members.filter((m) => m === repoArg) : members;
  if (repoArg !== undefined && repos.length === 0) {
    die(`--repo ${repoArg} is not a fleet member (per fleet-list output at root ${root})`, 2);
  }
  const report: FleetReport = {
    mode: apply ? "apply" : "dry-run",
    root,
    repos: repos.map((m) => pruneRepo(m, resolve(root, m), apply)),
    summary: { repos: 0, candidates: 0, deleted: 0, skipped: 0, failed: 0 },
  };
  report.summary = summarize(report.repos);
  if (json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
}

if (import.meta.main) main();
