#!/usr/bin/env bun
/**
 * merge-gate.ts — CI-substitute merge gate for the billing-wall exception.
 *
 * @version 1.2.0
 * v1.2.0 (2026-12-07, T-20261207-011 — observed live on all 14 private fleet repos): `loadProtectedPaths()` hardcoded `<project>/docs/protected-paths.json`, but that file is L0-only by its own header and is never delivered to a fleet checkout, so `--project Projects/<p>` refused every member with `protected_paths_config_missing`. The config is now RESOLVED, not assumed: `detectWorkspaceRoot()` (the existing helper) walks up from `--project` to the workspace root; when the project is a `Projects/*` member the ROOT `docs/protected-paths.json` is the single source and wins over any project-local copy (a project can never supply a laxer floor), while a standalone checkout keeps its local file. A new explicit `--protected-paths <path>` override is honoured for both shapes and REFUSED when unreadable/unparseable. Every failure names the path it tried. No verdict arm changed; no environment-variable skip path was added.
 * v1.1.1 (2026-12-07, T-20261207-007 follow-up — live observation on open runner PRs #2443/#2445): `/sync` appends a branch's session block at EOF, but a `git merge origin/main` can place that block BETWEEN two pre-existing blocks. The v1.1.0 predicate demanded additions at the tail of the hunk and refused that purely additive shape. An interior block is now permitted when its last non-empty added line is its own `---` separator (it stays a separate segment); an unterminated interior block still refuses (`interior_insertion_unterminated`) because it fuses two session blocks into one segment — the memory union gate's [fused-heading] defect. No other rule changed.
 * v1.1.0 (2026-12-07, T-20261207-007 — ADR-0105 Decision 2 Amendment 2026-12-07, spec docs/designs/2026-12-07-protected-path-memory-carveout-design.md): the protected-path floor now has a mechanical implementation instead of prose. The gate reads `docs/protected-paths.json` from the project, matches the PR's changed files against `protectedPaths` (gitignore-style, root-relative globs), and REFUSES with `protected_path:<glob>` on any match — except a `memory/YYYY-MM-DD.md` diff that is PURELY ADDITIVE in the session block of the PR's own branch. That carve-out is what keeps `/sync`'s auto-appended session block mergeable; every other `memory/**` change (MEMORY.md, archive, skill-review, deletions, edits to a pre-existing block) still refuses. The arm is fail-closed: a missing/unreadable config refuses, and so does a memory-append candidate whose diff cannot be read. Pre-existing verdict arms are untouched; the protected-path arm runs after the author checks and before the check-rollup arms, so no protected PR can report GREEN.
 * v1.0.3 (2026-12-06, live billing wall on co-deck PR #289 — same shape on co-design #115, co-develop #240, co-deck #287, co-design #113, co-develop #238): the fleet `ci.yml` declares a needs-dependent `Unit Tests (os)` job, which GitHub reports as SKIPPED with `runner_id: null` and zero steps. The all-jobs predicate required `runner_id === 0`, so a single skipped job made `every()` false and the gate could NEVER return BILLING_WALL for any project that has a needs-dependent job. Fail-closed argument: a job that actually ran always carries at least one step, so a null/undefined runner_id on a zero-step job means "never assigned a runner" — null now reads as 0 instead of a sentinel that breaks `every()`. The zero-steps requirement is unchanged (a started-and-failed job still voids the wall and still refuses), and verdict logic is untouched.
 * v1.0.2 (2026-12-06, live gh CLI): `gh pr view` does not expose `baseRepository`; request only valid fields and derive the base owner from --repo, with the head owner from `headRepositoryOwner`. The first live gate run died on the invalid field.
 * v1.0.1 (2026-12-06, live billing wall on co-security PR #186): accept a `failure` workflow run whose jobs all carry runner_id 0 and zero steps as never-started wall evidence (GitHub does not always report `startup_failure`), and exempt those check-run names from the started-red arm. A check that actually ran still refuses.
 * @status active
 *
 * Verdict-only by design (owner ruling 2026-12-06): this script NEVER runs
 * `gh pr merge`. It classifies a PR's CI state, and when GitHub Actions is
 * blocked by the account-level billing wall it runs the local compensation
 * battery and returns a merge verdict with evidence. The caller (sync skill,
 * batch runner) performs the merge.
 *
 * Verdicts:
 *   GREEN         — >=1 completed check, zero failures. May merge.
 *   BILLING_WALL  — never-started billing evidence + compensation battery pass.
 *                   May merge with a `test-integrity: unverified` marker.
 *   RED           — a check started and failed. Never merge.
 *   PENDING       — a check is still running. Wait.
 *   EMPTY         — no checks and no billing evidence. Never merge.
 *   REFUSED       — policy refusal (draft, conflict, fork, author, cap,
 *                   protected path, unconfirmed account scope, secrets/battery
 *                   failure).
 *   UNKNOWN       — gh/API failure; fail-closed.
 *
 * Protected paths (ADR-0105 Decision 2, mechanical since v1.1.0): a PR touching
 * any glob in the resolved `docs/protected-paths.json` (workspace-root SSOT for
 * a `Projects/*` member, project-local for a standalone checkout, or the
 * explicit `--protected-paths` override) is REFUSED with
 * `protected_path:<glob>`. Exactly one carve-out exists, and it is narrow: a
 * `memory/YYYY-MM-DD.md` diff whose only change is one purely additive session
 * block — at end of file, or mid-file when the block ends with its own `---`
 * separator — consisting of the `<!-- dev-sync:session branch=<head-ref> -->`
 * marker for THIS PR's branch plus its `## Session Summary` block. Deletions, edits to a
 * pre-existing block or heading, `memory/MEMORY.md`, `memory/archive/**`,
 * `memory/skill-review/**`, `memory/.structure-baseline.json` and every other
 * protected path stay hold-for-human-merge. The arm fails closed: an unreadable
 * or missing config refuses, and a carve-out candidate whose diff is unavailable
 * refuses.
 *
 * Billing-wall conditions enforced here (ADR-0105 Decision 3, re-authorized
 * 2026-12-06): (i) never-started evidence attributed to the head SHA —
 * `startup_failure` run, `runner_id 0`, zero steps, and a billing annotation;
 * "no checks appeared" is NOT evidence; (ii) account-wide scope must be
 * confirmed by the caller (`--account-scope-confirmed`) because the account
 * diagnosis is tracked once per run (T-20261110-008), not re-diagnosed per PR;
 * (iii) compensation battery exit codes are the verdict; (vi) secrets scan on
 * the merge pathspec when `--secrets-scan` is passed; (iv) author allowlist and
 * fork refusal; (v) cap.
 *
 * Usage:
 *   bun scripts/merge-gate.ts --repo <owner/repo> --pr <n> [--project <dir>]
 *     [--protected-paths <path>] [--json] [--record <path>] [--no-battery]
 *     [--secrets-scan] [--cap 16] [--wall-count 0] [--allow-author <login>]...
 *     [--account-scope-confirmed]
 *   Fixture mode (tests / offline):
 *     [--pr-json <file>] [--check-runs-json <file>]
 *     [--workflow-runs-json <file>] [--jobs-json <file>]
 *     [--annotations-json <file>] [--diff-file <file>]
 *   Protected-path config resolution: `--project` is walked up to the workspace
 *   root (detectWorkspaceRoot); a `Projects/*` member reads the ROOT
 *   `docs/protected-paths.json`, which wins over any project-local copy, and a
 *   standalone checkout reads `<project>/docs/protected-paths.json`.
 *   `--protected-paths <path>` overrides both shapes explicitly; an unreadable
 *   or unparseable override refuses. `--diff-file` replaces the live
 *   `gh pr diff` call so the carve-out can be exercised offline.
 *
 * Exit codes: 0 = merge allowed (GREEN or BILLING_WALL with passing evidence)
 *             1 = merge refused (all other verdicts)
 *             2 = usage error
 *             3 = fixture/parse error
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { detectWorkspaceRoot } from "./helpers/security-validator.ts";

export type Verdict = "GREEN" | "BILLING_WALL" | "RED" | "PENDING" | "EMPTY" | "REFUSED" | "UNKNOWN";

export type CheckState = "green" | "red" | "pending" | "empty";

export type GhPr = {
  number: number;
  state: string;
  isDraft?: boolean;
  mergeable?: string;
  headRefOid: string;
  /** Needed by the memory carve-out: the block marker names this branch. */
  headRefName?: string;
  author?: { login?: string };
  baseRepository?: { owner?: { login?: string }; name?: string };
  headRepository?: { owner?: { login?: string }; name?: string } | null;
  /** gh pr view exposes the head owner as a separate field. */
  headRepositoryOwner?: { login?: string } | null;
  commits?: Array<{ authors?: Array<{ login?: string | null; name?: string | null }> }>;
  files?: Array<{ path: string }>;
};

export type CheckRun = {
  id: number;
  name?: string;
  status?: string;
  conclusion?: string | null;
};

export type WorkflowRun = {
  id: number;
  name?: string;
  status?: string | null;
  conclusion?: string | null;
};

export type Job = {
  id: number;
  name?: string;
  runner_id?: number;
  status?: string;
  conclusion?: string | null;
  steps?: Array<{ name?: string }>;
};

export type Annotation = { annotation_level?: string; message?: string };

export type WallEvidence = {
  billingAnnotations: string[];
  neverStartedRuns: Array<{ id: number; name: string; jobCount: number }>;
  /** Job names belonging to never-started runs (check-run names to exempt). */
  neverStartedJobNames: string[];
  realFailureChecks: string[];
};

export type GateResult = {
  verdict: Verdict;
  mergeAllowed: boolean;
  testIntegrity: "verified" | "unverified";
  reasons: string[];
  repo: string;
  pr: number;
  headSha: string;
  checks: { total: number; state: CheckState; failed: string[] };
  wall: WallEvidence | null;
  battery?: { exit: number; ledger: string };
  secretsScan?: { exit: number };
  externalDeps?: { exit: number };
  protectedPaths?: ProtectedDecision;
  /** Where the protected-path SSOT came from, and the exact file read. */
  protectedConfig?: { path: string; source: ProtectedPathsSource };
  at: string;
};

const BILLING_RE = /recent account payments have failed|spending limit needs to be increased/i;
const FAIL_CONCLUSIONS = new Set(["failure", "timed_out", "cancelled", "action_required", "stale"]);
const OK_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);

/** True when the annotation text is the account-level billing-wall message. */
export function isBillingAnnotation(message: string | undefined | null): boolean {
  return typeof message === "string" && BILLING_RE.test(message);
}

/** Classify a check-run set. `startup_failure` alone is not a real red. */
export function classifyCheckRuns(runs: CheckRun[]): {
  state: CheckState;
  failed: string[];
  startedFailures: string[];
} {
  const failed: string[] = [];
  const startedFailures: string[] = [];
  if (runs.length === 0) return { state: "empty", failed, startedFailures };
  if (runs.some((r) => (r.status ?? "completed") !== "completed")) {
    return { state: "pending", failed, startedFailures };
  }
  for (const r of runs) {
    const c = r.conclusion ?? "";
    if (FAIL_CONCLUSIONS.has(c)) {
      failed.push(r.name ?? String(r.id));
      startedFailures.push(r.name ?? String(r.id));
    } else if (c === "startup_failure") {
      // A never-started run is wall evidence, not a started-and-failed check.
      failed.push(r.name ?? String(r.id));
    } else if (!OK_CONCLUSIONS.has(c)) {
      // Unknown conclusion: fail closed.
      failed.push(r.name ?? String(r.id));
      startedFailures.push(r.name ?? String(r.id));
    }
  }
  if (startedFailures.length > 0) return { state: "red", failed, startedFailures };
  if (failed.length > 0) return { state: "empty", failed, startedFailures };
  return { state: "green", failed, startedFailures };
}

/** Wall evidence requires a billing annotation AND a never-started run. */
export function detectWall(
  runs: WorkflowRun[],
  jobsByRun: Record<string, Job[]>,
  annotations: Annotation[],
): WallEvidence | null {
  const billingAnnotations = annotations.map((a) => a.message ?? "").filter((m) => isBillingAnnotation(m));
  const neverStartedRuns: Array<{ id: number; name: string; jobCount: number }> = [];
  const neverStartedJobNames = new Set<string>();
  for (const run of runs) {
    // Real GitHub billing walls surface the run as `failure` as often as
    // `startup_failure`; the never-started shape is job-level (runner_id 0,
    // zero steps). Accept both conclusions and require the job shape.
    if (run.conclusion !== "startup_failure" && run.conclusion !== "failure") continue;
    const jobs = jobsByRun[String(run.id)] ?? [];
    if (jobs.length === 0) continue;
    // `runner_id` is 0 for a job queued and never assigned a runner, and null
    // for a job GitHub skipped (e.g. a needs-dependent job whose dependency
    // failed). Both are "never started". A job that actually ran always carries
    // at least one step, so the zero-steps requirement below is what keeps this
    // fail-closed — not the runner_id sentinel.
    const neverStarted = jobs.every((j) => (j.runner_id ?? 0) === 0 && (j.steps?.length ?? 0) === 0);
    if (neverStarted) {
      neverStartedRuns.push({ id: run.id, name: run.name ?? String(run.id), jobCount: jobs.length });
      for (const j of jobs) if (j.name) neverStartedJobNames.add(j.name);
    }
  }
  if (billingAnnotations.length === 0 || neverStartedRuns.length === 0) return null;
  return {
    billingAnnotations,
    neverStartedRuns,
    neverStartedJobNames: [...neverStartedJobNames],
    realFailureChecks: [],
  };
}

// ── Protected paths (ADR-0105 Decision 2, mechanical since v1.1.0) ───────────

export type ProtectedPathsConfig = { protectedPaths: string[] };

export type ProtectedEvaluation = {
  /** Parsed config, or null when it could not be read. */
  config: ProtectedPathsConfig | null;
  /** Why the config is null — surfaced as a refusal detail. */
  configError?: string;
  /** Unified diff for the PR, or null when unavailable. */
  diff: string | null;
  /** PR head branch — the only branch whose session block the carve-out accepts. */
  headRefName: string;
};

export type ProtectedDecision = {
  /** Typed refusal reason, e.g. `protected_path:memory/**`; null when allowed. */
  refusal: string | null;
  detail: string[];
  carveOuts: string[];
};

export type ProtectedPathsSource = "override" | "root" | "project";

export type ProtectedPathsResolution = {
  config: ProtectedPathsConfig | null;
  error?: string;
  /** The exact file the gate tried to read. Always names the attempted path. */
  path: string;
  source: ProtectedPathsSource;
};

/**
 * Read one protected-path config file. Fail-closed: a missing file, an
 * unreadable file, invalid JSON, a missing `protectedPaths` array, or a pattern
 * this matcher cannot honour (negation) all yield `config: null` plus a typed
 * reason that ends with the path it tried.
 */
export function loadProtectedPathsFile(file: string): {
  config: ProtectedPathsConfig | null;
  error?: string;
} {
  if (!existsSync(file)) return { config: null, error: `protected_paths_config_missing:${file}` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return {
      config: null,
      error: `protected_paths_config_unreadable:${file}:${(e as Error).message}`,
    };
  }
  const list = (parsed as { protectedPaths?: unknown } | null)?.protectedPaths;
  if (!Array.isArray(list) || list.some((p) => typeof p !== "string" || p.length === 0)) {
    return { config: null, error: `protected_paths_config_invalid:${file}:protectedPaths` };
  }
  // Negation is not part of the SSOT's vocabulary; honouring it silently would
  // let an entry carve exceptions into the floor, so refuse the config instead.
  if (list.some((p) => (p as string).startsWith("!"))) {
    return { config: null, error: `protected_paths_config_unsupported:${file}:negation` };
  }
  return { config: { protectedPaths: list as string[] } };
}

/**
 * Back-compat project-local loader (kept for callers/tests that point straight
 * at a checkout). Prefer resolveProtectedPathsConfig() for the CLI.
 */
export function loadProtectedPaths(projectDir: string): {
  config: ProtectedPathsConfig | null;
  error?: string;
} {
  return loadProtectedPathsFile(join(projectDir, "docs", "protected-paths.json"));
}

/** True when `dir` is the workspace root itself or a descendant `Projects/<name>` entry. */
function isProjectsMember(dir: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(dir));
  if (rel.length === 0 || rel.startsWith("..") || isAbsolute(rel)) return false;
  const parts = rel.split(/[\\/]/);
  return parts[0] === "Projects" && parts.length >= 2;
}

/**
 * Resolve the protected-path SSOT for a gate run. Single source, fail-closed:
 *
 * - `--protected-paths <path>` is an explicit override and replaces both shapes.
 * - A `Projects/*` fleet member reads the WORKSPACE ROOT
 *   (`<root>/docs/protected-paths.json`). The root file wins even when the
 *   project carries its own copy — a project must never supply a laxer floor
 *   for its own merge, and the root file is the only L0 SSOT (the local copy is
 *   not delivered by design). A missing/unreadable root file refuses; it never
 *   falls back to the project copy.
 * - Any other checkout (a standalone project, or the workspace root itself)
 *   keeps its project-local `docs/protected-paths.json`.
 *
 * The workspace root is found with the existing detectWorkspaceRoot() helper
 * (L0-only markers), walking up from the `--project` directory. When no marker
 * exists the helper fails closed to the project directory, so a standalone
 * checkout resolves to its own local file.
 */
export function resolveProtectedPathsConfig(
  projectDir: string,
  opts: { override?: string; workspaceRoot?: string } = {},
): ProtectedPathsResolution {
  if (opts.override !== undefined) {
    const path = resolve(opts.override);
    return { ...loadProtectedPathsFile(path), path, source: "override" };
  }
  const project = resolve(projectDir);
  const root = opts.workspaceRoot ?? detectWorkspaceRoot(project);
  if (isProjectsMember(project, root)) {
    const path = join(root, "docs", "protected-paths.json");
    return { ...loadProtectedPathsFile(path), path, source: "root" };
  }
  const path = join(project, "docs", "protected-paths.json");
  return { ...loadProtectedPathsFile(path), path, source: "project" };
}

/** Compile one gitignore-style, root-relative glob. `**` spans segments. */
export function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        // `**/` -> zero or more whole segments; bare `**` -> anything.
        if (glob[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (c === "?") {
      out += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(c)) {
      out += `\\${c}`;
    } else {
      out += c;
    }
  }
  return new RegExp(`^${out}$`);
}

/**
 * True when `path` matches `glob`. A pattern with no wildcard also covers the
 * path's descendants (gitignore's directory semantics for a bare entry).
 */
export function matchesProtectedGlob(glob: string, path: string): boolean {
  const re = globToRegExp(glob);
  if (re.test(path)) return true;
  if (!glob.includes("*") && !glob.includes("?")) return path.startsWith(`${glob}/`);
  return false;
}

/** The first protected glob matching `path`, in config order; null when none. */
export function protectedGlobFor(path: string, globs: string[]): string | null {
  for (const g of globs) if (matchesProtectedGlob(g, path)) return g;
  return null;
}

export type DiffHunk = {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  /** Hunk body lines, each keeping its ` `/`+`/`-`/`\` prefix. */
  lines: string[];
};

export type DiffFile = {
  path: string;
  isNew: boolean;
  isDeleted: boolean;
  isRenamed: boolean;
  hunks: DiffHunk[];
};

/** Parse a unified diff into per-file hunks. Unknown sections are skipped. */
export function parseUnifiedDiff(diff: string): Map<string, DiffFile> {
  const files = new Map<string, DiffFile>();
  let current: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  const finishFile = () => {
    if (current && current.path !== "") files.set(current.path, current);
  };
  for (const line of diff.split("\n")) {
    const fileHeader = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (fileHeader) {
      finishFile();
      current = { path: fileHeader[2]!, isNew: false, isDeleted: false, isRenamed: false, hunks: [] };
      hunk = null;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("new file mode")) {
      current.isNew = true;
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      current.isDeleted = true;
      continue;
    }
    if (line.startsWith("rename from ")) {
      current.isRenamed = true;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const target = line.slice(4).split("\t")[0] ?? "";
      if (target === "/dev/null") current.isDeleted = true;
      else current.path = target.replace(/^b\//, "");
      continue;
    }
    const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunkHeader) {
      hunk = {
        oldStart: Number(hunkHeader[1]),
        oldCount: hunkHeader[2] === undefined ? 1 : Number(hunkHeader[2]),
        newStart: Number(hunkHeader[3]),
        newCount: hunkHeader[4] === undefined ? 1 : Number(hunkHeader[4]),
        lines: [],
      };
      current.hunks.push(hunk);
      continue;
    }
    if (hunk && (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-") || line.startsWith("\\"))) {
      hunk.lines.push(line);
    } else if (!line.startsWith("index ") && !line.startsWith("---") && line !== "") {
      // Any other header line ends the current hunk body.
      hunk = null;
    }
  }
  finishFile();
  return files;
}

/** `memory/YYYY-MM-DD.md` — the dated session log, one path segment only. */
export function isMemorySessionDayFile(path: string): boolean {
  return /^memory\/\d{4}-\d{2}-\d{2}\.md$/.test(path);
}

/**
 * The carve-out predicate. A memory diff passes only when it is a single purely
 * additive session block whose first content line is this PR's own branch marker
 * (and, when the block is inserted mid-file, which ends with its own `---`
 * separator so it cannot fuse two pre-existing blocks into one segment).
 */
export function evaluateMemoryAppend(file: DiffFile, headRefName: string): { allowed: boolean; why: string } {
  if (file.isDeleted) return { allowed: false, why: "deleted" };
  if (file.isRenamed) return { allowed: false, why: "renamed" };
  if (file.hunks.length !== 1) return { allowed: false, why: "not_single_hunk" };
  const hunk = file.hunks[0]!;
  if (hunk.lines.some((l) => l.startsWith("-"))) return { allowed: false, why: "has_deletions" };
  const added = hunk.lines.filter((l) => l.startsWith("+")).map((l) => l.slice(1));
  if (added.length === 0) return { allowed: false, why: "no_added_lines" };
  // Append semantics: the first added line must be the tail of the hunk body OR
  // the insertion must be a complete, separator-terminated block. git emits up to
  // 3 trailing context lines, so context after an addition means the insertion is
  // interior; an interior insertion is safe only when the added block ends with
  // its own `---` separator (otherwise two session blocks fuse into one segment —
  // the memory union gate's [fused-heading] defect). Context BEFORE the additions
  // is expected (the tail of the pre-existing file) and proves the old side is
  // otherwise untouched, because a removal is a `-` line refused above.
  const firstAdd = hunk.lines.findIndex((l) => l.startsWith("+"));
  const tail = hunk.lines.slice(firstAdd);
  if (tail.some((l) => !l.startsWith("+"))) {
    const lastAdded = [...added].reverse().find((l) => l.trim() !== "");
    if (lastAdded?.trim() !== "---") return { allowed: false, why: "interior_insertion_unterminated" };
  }
  if (!file.isNew && hunk.oldCount !== hunk.newCount - added.length) return { allowed: false, why: "old_side_changed" };
  if (!headRefName) return { allowed: false, why: "head_ref_unknown" };
  const marker = `<!-- dev-sync:session branch=${headRefName} -->`;
  const content = [...added];
  // dev-sync prefixes its append with a `---` block separator on an existing file.
  while (content.length > 0 && (content[0]!.trim() === "" || content[0]!.trim() === "---")) content.shift();
  if (content[0] !== marker) return { allowed: false, why: "marker_mismatch" };
  if (!added.some((l) => l.trim() === "## Session Summary")) return { allowed: false, why: "missing_session_summary" };
  return { allowed: true, why: "memory_session_append" };
}

/**
 * Evaluate the protected-path floor over the PR's changed files.
 * Deterministic: violations are reported in sorted path order.
 */
export function evaluateProtectedPaths(evaluation: ProtectedEvaluation, changedPaths: string[]): ProtectedDecision {
  const detail: string[] = [];
  const carveOuts: string[] = [];
  if (!evaluation.config) {
    return {
      refusal: "protected_path_config_unreadable",
      detail: [evaluation.configError ?? "protected_paths_config_missing"],
      carveOuts,
    };
  }
  const globs = evaluation.config.protectedPaths;
  const memoryCandidates: string[] = [];
  const violations: Array<{ path: string; glob: string }> = [];
  for (const path of [...new Set(changedPaths)].sort()) {
    const glob = protectedGlobFor(path, globs);
    if (!glob) continue;
    // The carve-out is scoped to the memory section of the SSOT and to dated
    // session logs; any other protected path — including other memory content
    // that happens to sit under `memory/**` — is a violation.
    if (glob === "memory/**" && isMemorySessionDayFile(path)) memoryCandidates.push(path);
    else violations.push({ path, glob });
  }
  if (violations.length > 0) {
    const first = violations[0]!;
    return {
      refusal: `protected_path:${first.glob}`,
      detail: violations.map((v) => `protected_path_file:${v.path}`),
      carveOuts,
    };
  }
  if (memoryCandidates.length === 0) return { refusal: null, detail, carveOuts };
  if (evaluation.diff === null) {
    return {
      refusal: "protected_path_diff_unavailable",
      detail: memoryCandidates.map((p) => `protected_path_file:${p}`),
      carveOuts,
    };
  }
  const files = parseUnifiedDiff(evaluation.diff);
  for (const path of memoryCandidates) {
    const file = files.get(path);
    if (!file) {
      return {
        refusal: "protected_path:memory/**",
        detail: [...detail, `memory_append_refused:${path}:diff_section_missing`],
        carveOuts,
      };
    }
    const verdict = evaluateMemoryAppend(file, evaluation.headRefName);
    if (!verdict.allowed) {
      return {
        refusal: "protected_path:memory/**",
        detail: [...detail, `memory_append_refused:${path}:${verdict.why}`],
        carveOuts,
      };
    }
    carveOuts.push(`memory_session_append:${path}`);
  }
  detail.push(...carveOuts);
  return { refusal: null, detail, carveOuts };
}

export type EvaluateInput = {
  pr: GhPr;
  checkRuns: CheckRun[];
  wall: WallEvidence | null;
  allowedAuthors: string[];
  cap: number;
  wallCount: number;
  accountScopeConfirmed: boolean;
  battery?: { exit: number; ledger: string };
  secretsScan?: { exit: number };
  externalDeps?: { exit: number };
  /**
   * Protected-path state. Required by the CLI, which always supplies it; when
   * omitted the arm fails closed (`protected_paths_unverified`) rather than
   * silently skipping the floor.
   */
  protected?: ProtectedEvaluation;
};

/** Pure verdict evaluation. No I/O. */
export function evaluate(input: EvaluateInput): {
  verdict: Verdict;
  mergeAllowed: boolean;
  testIntegrity: "verified" | "unverified";
  reasons: string[];
  checks: GateResult["checks"];
} {
  const reasons: string[] = [];
  const classified = classifyCheckRuns(input.checkRuns);
  const checks = {
    total: input.checkRuns.length,
    state: classified.state,
    failed: classified.failed,
  };
  const refuse = (why: string) => {
    reasons.push(why);
    return {
      verdict: "REFUSED" as Verdict,
      mergeAllowed: false,
      testIntegrity: "unverified" as const,
      reasons,
      checks,
    };
  };

  if ((input.pr.state ?? "").toUpperCase() !== "OPEN") return refuse(`pr_state_${input.pr.state}`);
  if (input.pr.isDraft) return refuse("pr_is_draft");
  if ((input.pr.mergeable ?? "").toUpperCase() !== "MERGEABLE")
    return refuse(`mergeable_${input.pr.mergeable ?? "unknown"}`);

  const baseOwner = input.pr.baseRepository?.owner?.login?.toLowerCase() ?? "";
  const headOwner = (input.pr.headRepository?.owner?.login ?? input.pr.headRepositoryOwner?.login ?? "").toLowerCase();
  if (baseOwner && headOwner && baseOwner !== headOwner) return refuse("fork_pr");

  const author = input.pr.author?.login ?? "";
  const allow = new Set(input.allowedAuthors.map((a) => a.toLowerCase()));
  if (!author || !allow.has(author.toLowerCase())) return refuse(`author_not_allowlisted:${author || "unknown"}`);

  for (const commit of input.pr.commits ?? []) {
    for (const a of commit.authors ?? []) {
      const login = (a.login ?? "").toLowerCase();
      if (login && !allow.has(login)) return refuse(`foreign_ride_commit:${a.login}`);
    }
  }

  // Protected-path floor (ADR-0105 Decision 2). Placed before the check-rollup
  // arms so a protected PR can never report GREEN; the only way past it is the
  // narrow memory session-append carve-out.
  if (!input.protected) return refuse("protected_paths_unverified");
  const protectedDecision = evaluateProtectedPaths(
    input.protected,
    (input.pr.files ?? []).map((f) => f.path),
  );
  if (protectedDecision.refusal) {
    reasons.push(protectedDecision.refusal, ...protectedDecision.detail);
    return {
      verdict: "REFUSED" as Verdict,
      mergeAllowed: false,
      testIntegrity: "unverified" as const,
      reasons,
      checks,
    };
  }
  if (protectedDecision.carveOuts.length > 0) reasons.push(...protectedDecision.carveOuts);

  if (classified.state === "pending") return refuse("checks_pending");
  if (classified.state === "red") {
    // A `failure` check run whose job never started (runner_id 0, zero steps)
    // is billing-wall evidence, not a started-and-failed red. Only refuse when
    // at least one failed check actually ran.
    const neverStarted = new Set(input.wall?.neverStartedJobNames ?? []);
    const allNeverStarted =
      input.wall !== null &&
      classified.startedFailures.length > 0 &&
      classified.startedFailures.every((n) => neverStarted.has(n));
    if (!allNeverStarted) return refuse(`checks_red:${classified.startedFailures.join(",")}`);
  }

  if (classified.state === "green") {
    reasons.push("checks_green");
    return { verdict: "GREEN", mergeAllowed: true, testIntegrity: "verified", reasons, checks };
  }

  // Empty rollup: only the billing wall may authorize a merge.
  if (!input.wall) return refuse("no_checks_and_no_billing_evidence");
  if (!input.accountScopeConfirmed) return refuse("account_scope_unconfirmed");
  if (input.wallCount >= input.cap) return refuse(`wall_cap_reached:${input.wallCount}/${input.cap}`);
  if (!input.battery) return refuse("battery_not_run");
  if (input.battery.exit !== 0) return refuse(`battery_failed:${input.battery.exit}`);
  if (input.secretsScan && input.secretsScan.exit !== 0) return refuse(`secrets_scan_failed:${input.secretsScan.exit}`);
  if (input.externalDeps && input.externalDeps.exit !== 0)
    return refuse(`external_deps_verify_failed:${input.externalDeps.exit}`);

  reasons.push("billing_wall_evidence", "battery_passed");
  return {
    verdict: "BILLING_WALL",
    mergeAllowed: true,
    testIntegrity: "unverified",
    reasons,
    checks,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────

type Flags = Record<string, string[]>;

function parseFlags(argv: string[]): { repo?: string; pr?: string; flags: Flags } {
  const flags: Flags = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!flags[key]) flags[key] = [];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key].push(next);
        i++;
      } else {
        flags[key].push("true");
      }
    } else {
      positional.push(a);
    }
  }
  return { repo: flags.repo?.[0], pr: flags.pr?.[0], flags };
}

const has = (f: Flags, k: string): boolean => (f[k]?.[0] ?? "") === "true";

function readJson<T>(path: string): T {
  const abs = isAbsolute(path) ? path : resolve(process.cwd(), path);
  if (!existsSync(abs)) die(`fixture not found: ${path}`, 3);
  try {
    return JSON.parse(readFileSync(abs, "utf8")) as T;
  } catch (e) {
    die(`fixture parse error (${path}): ${(e as Error).message}`, 3);
  }
}

function ghJson<T>(args: string[]): T {
  const proc = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const out = proc.stdout?.toString() ?? "";
  const err = proc.stderr?.toString() ?? "";
  if ((proc.exitCode ?? 1) !== 0) die(`gh ${args.join(" ")} failed: ${err.trim() || `exit ${proc.exitCode}`}`, 3);
  try {
    return JSON.parse(out) as T;
  } catch (e) {
    die(`gh ${args.join(" ")} returned unparsable JSON: ${(e as Error).message}`, 3);
  }
}

function die(msg: string, code = 2): never {
  console.error(`✗ merge-gate: ${msg}`);
  process.exit(code);
}

function runProjectCommand(cmd: string[], cwd: string): number {
  const proc = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
  return proc.exitCode ?? 1;
}

function main(): void {
  const { repo, pr, flags } = parseFlags(process.argv.slice(2));
  if (!repo || !pr) die("requires --repo <owner/repo> and --pr <n>");
  const project = resolve(flags.project?.[0] ?? ".");
  const allowedAuthors = (flags["allow-author"] ?? []).filter((a) => a !== "true");
  if (allowedAuthors.length === 0) {
    try {
      const owner = ghJson<{ owner?: { login?: string } }>([
        "api",
        `repos/${repo}`,
        "--jq",
        "{owner:{login:.owner.login}}",
      ]);
      if (owner.owner?.login) allowedAuthors.push(owner.owner.login);
    } catch {
      /* fixture/offline mode — caller must pass --allow-author */
    }
    allowedAuthors.push("dependabot[bot]");
  }
  const cap = Number(flags.cap?.[0] ?? "16");
  const wallCount = Number(flags["wall-count"]?.[0] ?? "0");
  const accountScopeConfirmed = has(flags, "account-scope-confirmed");

  const prJson = flags["pr-json"]?.[0]
    ? readJson<GhPr>(flags["pr-json"][0])
    : ghJson<GhPr>([
        "pr",
        "view",
        pr,
        "--repo",
        repo,
        "--json",
        // `baseRepository` is NOT a `gh pr view` field; derive it from --repo.
        "number,state,isDraft,mergeable,headRefOid,headRefName,author,headRepositoryOwner,commits,files",
      ]);
  if (!prJson.baseRepository) {
    const [owner, name] = repo.split("/");
    prJson.baseRepository = { owner: { login: owner }, name };
  }
  if (!prJson.headRepository && prJson.headRepositoryOwner?.login) {
    prJson.headRepository = { owner: { login: prJson.headRepositoryOwner.login }, name: "" };
  }
  const sha = prJson.headRefOid;
  if (!sha) die("PR head SHA missing", 3);

  const checkRunsJson = flags["check-runs-json"]?.[0]
    ? readJson<{ check_runs?: CheckRun[] } | CheckRun[]>(flags["check-runs-json"][0])
    : ghJson<{ check_runs?: CheckRun[] }>(["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`]);
  const checkRuns = Array.isArray(checkRunsJson) ? checkRunsJson : (checkRunsJson.check_runs ?? []);

  const workflowRunsJson = flags["workflow-runs-json"]?.[0]
    ? readJson<{ workflow_runs?: WorkflowRun[] } | WorkflowRun[]>(flags["workflow-runs-json"][0])
    : ghJson<{ workflow_runs?: WorkflowRun[] }>(["api", `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`]);
  const workflowRuns = Array.isArray(workflowRunsJson) ? workflowRunsJson : (workflowRunsJson.workflow_runs ?? []);

  const jobsByRun: Record<string, Job[]> = flags["jobs-json"]?.[0]
    ? readJson<Record<string, Job[]>>(flags["jobs-json"][0])
    : {};
  if (!flags["jobs-json"]?.[0]) {
    for (const run of workflowRuns) {
      if (run.conclusion !== "startup_failure" && run.conclusion !== "failure") continue;
      const jobsJson = ghJson<{ jobs?: Job[] }>(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`]);
      jobsByRun[String(run.id)] = jobsJson.jobs ?? [];
    }
  }

  let annotations: Annotation[] = [];
  if (flags["annotations-json"]?.[0]) {
    annotations = readJson<Annotation[]>(flags["annotations-json"][0]);
  } else {
    for (const run of checkRuns) {
      if (run.conclusion !== "startup_failure" && run.conclusion !== "failure") continue;
      try {
        const arr = ghJson<Annotation[]>(["api", `repos/${repo}/check-runs/${run.id}/annotations`]);
        annotations.push(...arr);
      } catch {
        /* annotation endpoint may 404 on some apps — wall stays undetected (fail-closed) */
      }
    }
  }

  const wall = detectWall(workflowRuns, jobsByRun, annotations);

  // Protected paths (ADR-0105 Decision 2). Fail-closed at every step: the config
  // is resolved to the workspace-root SSOT for a Projects/* member (root wins
  // over any project-local copy) or the project-local file for a standalone
  // checkout, and the diff is only needed to grant the carve-out — any other
  // protected path refuses on the file list alone.
  const overrideFlag = flags["protected-paths"]?.[0];
  if (overrideFlag === "true") die("--protected-paths requires a path", 2);
  const loadedPolicy = resolveProtectedPathsConfig(project, {
    override: overrideFlag === undefined ? undefined : overrideFlag,
  });
  const changedPaths = (prJson.files ?? []).map((f) => f.path);
  const memoryCandidate =
    loadedPolicy.config !== null &&
    changedPaths.some(
      (p) => isMemorySessionDayFile(p) && protectedGlobFor(p, loadedPolicy.config!.protectedPaths) === "memory/**",
    );
  let prDiff: string | null = null;
  if (memoryCandidate) {
    const diffFile = flags["diff-file"]?.[0];
    if (diffFile) {
      const abs = resolve(diffFile);
      prDiff = existsSync(abs) ? readFileSync(abs, "utf8") : null;
    } else {
      const proc = Bun.spawnSync(["gh", "pr", "diff", pr, "--repo", repo], { stdout: "pipe", stderr: "pipe" });
      if ((proc.exitCode ?? 1) === 0) prDiff = proc.stdout?.toString() ?? "";
      else
        console.error(
          `⚠ merge-gate: gh pr diff failed — memory carve-out unavailable (${(proc.stderr?.toString() ?? "").trim()})`,
        );
    }
  }
  const protectedEvaluation: ProtectedEvaluation = {
    config: loadedPolicy.config,
    configError: loadedPolicy.error,
    diff: prDiff,
    headRefName: prJson.headRefName ?? "",
  };

  let battery: { exit: number; ledger: string } | undefined;
  if (wall && !has(flags, "no-battery")) {
    const ledger = resolve(
      project,
      flags["battery-record"]?.[0] ??
        join(".pipeline-state", `merge-gate-battery-${new Date().toISOString().slice(0, 10)}.jsonl`),
    );
    mkdirSync(dirname(ledger), { recursive: true });
    battery = {
      exit: runProjectCommand(["bun", "scripts/battery.ts", "--project", project, "--record", ledger], project),
      ledger,
    };
  }

  let secretsScan: { exit: number } | undefined;
  if (wall && has(flags, "secrets-scan")) {
    const config = join(project, ".github", "gitleaks-full.toml");
    if (!existsSync(config)) {
      secretsScan = { exit: 1 };
    } else {
      secretsScan = {
        exit: runProjectCommand(
          ["gitleaks", "git", "--no-banner", "--redact", "--config", config, "--log-opts", `origin/main..${sha}`],
          project,
        ),
      };
    }
  }

  let externalDeps: { exit: number } | undefined;
  const files = (prJson.files ?? []).map((f) => f.path);
  const touchesExternal = files.some((p) => p === "external-deps.json" || p.startsWith("external/"));
  if (wall && touchesExternal && existsSync(join(project, "scripts", "external-deps.ts"))) {
    externalDeps = { exit: runProjectCommand(["bun", "scripts/external-deps.ts", "verify"], project) };
  }

  const evaluation = evaluate({
    pr: prJson,
    checkRuns,
    wall,
    allowedAuthors,
    cap,
    wallCount,
    accountScopeConfirmed,
    battery,
    secretsScan,
    externalDeps,
    protected: protectedEvaluation,
  });

  const result: GateResult = {
    ...evaluation,
    repo,
    pr: Number(pr),
    headSha: sha,
    wall,
    battery,
    secretsScan,
    externalDeps,
    protectedPaths: evaluateProtectedPaths(protectedEvaluation, changedPaths),
    protectedConfig: { path: loadedPolicy.path, source: loadedPolicy.source },
    at: new Date().toISOString(),
  };

  const recordPath = flags.record?.[0];
  if (recordPath) {
    const abs = resolve(recordPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${JSON.stringify(result, null, 2)}\n`);
  }

  if (has(flags, "json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`merge-gate: ${result.verdict} (${repo}#${pr} @ ${sha.slice(0, 10)})`);
    console.log(`  checks: ${result.checks.state} (${result.checks.total} run(s))`);
    for (const r of result.reasons) console.log(`  - ${r}`);
    if (result.protectedPaths && result.protectedPaths.carveOuts.length > 0)
      console.log(`  protected-path carve-out: ${result.protectedPaths.carveOuts.join(", ")}`);
    if (result.battery) console.log(`  battery exit ${result.battery.exit} — ${result.battery.ledger}`);
    if (result.verdict === "BILLING_WALL") console.log("  test-integrity: unverified");
  }

  process.exit(result.mergeAllowed ? 0 : 1);
}

if (import.meta.main) main();
