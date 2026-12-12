#!/usr/bin/env bun
/**
 * merge-gate.ts — CI-substitute merge gate for the billing-wall exception.
 *
 * @version 1.8.1
 * v1.8.1 (2026-12-11): recognize Windows short-path aliases when checking the worktree root.
 * v1.8.0 (2026-12-11): require a clean exact PR-head checkout before and after billing-wall compensation; recheck the remote head and fail closed on mismatch.
 * v1.7.0 (2026-12-09, merge of #2517 + #2518 — both branches independently claimed 1.6.0): combines the two 1.6.0 behaviours under one version. (a) FLEET-PROJECT FALLBACK — a checkout that is not a literal `<root>/Projects/<name>` directory (a separate clone or worktree under the workspace, or a `Projects` path reached through a symlink, so `isProjectsMember()` is false) resolves the project-local `<project>/docs/protected-paths.json` first and falls back to the workspace-root `docs/protected-paths.json` when that file is ABSENT and a root is detectable above the checkout, refusing only when BOTH are absent (the refusal names both attempted paths via `attempted` and a `protected_paths_config_attempted:<path>` detail line); `Projects/*` members keep the v1.2.0 root-wins rule and an unreadable/invalid/negation-carrying project file still refuses. (b) REPAIR-ARM CANONICAL BOUNDARY — the `--fix-structure` separator-repair carve-out follows memory-structure-fix.ts v1.1.0: a repair separator is admitted when it is followed by `## Session Summary` (legacy placement) OR by exactly one session-marker line and then `## Session Summary` (canonical placement), and the NEW refusal `repair_splits_marker_from_heading` rejects a separator inserted directly below a marker. The repair still adds only `---` lines and needs no removal; every verdict arm, carve-out rule and exit-code contract is unchanged from the respective 1.6.0 sources.
 * v1.6.0 (2026-12-09, T-20261209-014 — observed on fleet-project PRs that were refused `protected_paths_config_missing` although the workspace-root SSOT was present): a checkout that is not a literal `<root>/Projects/<name>` directory — a separate clone or worktree under the workspace, or a `Projects` path reached through a symlink, so `isProjectsMember()` is false — resolved ONLY `<project>/docs/protected-paths.json`, which is L0-only and never delivered, and refused every PR on that arm. The resolver now falls back to the workspace-root `docs/protected-paths.json` when the project-local file is ABSENT and the root is detectable above the checkout, and refuses only when BOTH are absent (the refusal names both attempted paths via the new `attempted` field and a `protected_paths_config_attempted:<path>` detail line). An existing, readable project-local floor still takes precedence in this shape, `Projects/*` members keep the v1.2.0 root-wins rule, and an unreadable/invalid/negation-carrying project file still refuses instead of yielding to the root (a broken local floor is a defect, not an absence). No verdict arm, carve-out rule, or exit-code contract changed.
 * v1.6.0 (2026-12-09, U-20261209-001 — upstream co-security): the `--fix-structure` separator-repair arm follows the repair engine's CANONICAL BOUNDARY change (memory-structure-fix.ts v1.1.0). v1.3.0 required the line after an inserted `---` to be `## Session Summary`; the repair now splits ABOVE the block's pre-existing single-line session marker (the dev-sync `<!-- dev-sync:session branch=... -->` line), because inserting the separator between a marker and its heading orphaned the marker and the next dev-sync step-2 replace re-fused the pair. A repair separator is now admitted when it is followed by `## Session Summary` (legacy placement) OR by exactly one session-marker line and then `## Session Summary` (canonical placement). A NEW refusal, `repair_splits_marker_from_heading`, rejects the defective placement explicitly (a separator inserted directly below a marker). Nothing else changes: the repair still adds only `---` lines, needs no removal, and the empty-segment refusal stays. Every other verdict arm, the same-branch-replacement hold and the exit-code contract are untouched.
 * v1.5.1 (2026-12-08, U-20261208-001 follow-up — observed live on dependabot PRs across the fleet): the default author allowlist carried only the GraphQL spelling `dependabot[bot]`, but `gh pr view --json author` reports the REST login `app/dependabot`, so every dependabot PR was refused `author_not_allowlisted:app/dependabot`; adding only that spelling then moved the refusal to the commit-author arm as `foreign_ride_commit:dependabot[bot]` (commit logins keep the GraphQL spelling). The default bot set (`DEFAULT_BOT_AUTHORS`) now carries BOTH spellings and the CLI pushes them into the same lower-cased allowlist that both arms already compare, so a dependabot PR reaches the normal verdict arms (GREEN / BILLING_WALL) with no `--allow-author`. An unrelated bot login still refuses at both arms. No verdict arm, resolution rule, or exit-code contract changed.
 * v1.5.0 (2026-12-08, U-20261208-001 — upstream co-security #240/#247/#248/#249): the `memory/YYYY-MM-DD.md` carve-out admits a purely additive own-branch block spread across MULTIPLE hunks. When `origin/main` is merged mid-run, git reshapes one appended block across hunks (it aligns identical section lines inside the block with lines already on the base), so the v1.1.x one-contiguous-hunk assumption refused the pipeline's own artifact with `not_single_hunk` even though the whole diff was additive EOF content. The new joined predicate runs only after the per-run classification fails and only for a multi-hunk file: every hunk must be purely additive (no `-` line, old side untouched — a removal or a modified line still refuses) and the added lines, read in file order, must form exactly ONE own-branch block (own marker first after leading blanks/one `---`, exactly one session marker, exactly one `## Session Summary`, no `---` closing the block early, and an added `---` terminator when the block is interior). A foreign marker, a second block, any removal, or an unparseable shape still refuses with the unchanged vocabulary; single-hunk behaviour and every other verdict arm are untouched. Root cause of the markerless variant is fixed in dev-sync 1.65.0 (the rich-block skip path now emits the marker).
 * v1.4.0 (2026-12-08, T-20261207-021 — spec docs/designs/2026-12-07-merge-gate-fleet-config-design.md §Standalone ruling): the missing-config refusal now names the shape it failed on and the exact escape. A standalone scaffolded checkout ships no protected-path floor by design (the SSOT is L0-only and protects workspace authority files, not project files), so `protected_paths_config_missing` is the intended contract, not a bug: the refusal now says `standalone_checkout:no_project_floor`, points at `--protected-paths <path>` (or authoring `<project>/docs/protected-paths.json`), and states the consequence — no merge under the billing wall until a readable floor is supplied. A `Projects/*` member whose workspace-root SSOT is missing, and an unreadable explicit override, get shape-specific escapes too. No verdict, resolution, or env-skip change.
 * v1.3.0 (2026-12-07, T-20261207-010 — ADR-0105 Decision 2 Amendment 2026-12-07 §5, spec docs/designs/2026-12-07-protected-path-memory-carveout-design.md §Amendment 2026-12-07b): the carve-out admits the two remaining MACHINE-WRITTEN additive shapes and refuses the one that rewrites landed history. (a) `memory/skill-review/YYYY-MM-DD.md` is admitted when the diff is purely additive and the added block is the generator's own block — heading `# Skill Session Review — <file date>` plus the `scripts/skill-session-review.ts vX.Y.Z` attribution line and a `## Summary` section (step 3.96c writes this file append-only). (b) `--fix-structure` separator repairs are admitted when the diff adds nothing but `---` lines, each immediately before a `## Session Summary` heading, with no other line changed. A file may carry both shapes at once (the live PR shape: a repair in an early hunk and the branch's own appended block at EOF). The same-branch BLOCK REPLACEMENT stays held, on evidence: `gh pr diff` is a merge-base diff, so a removal inside a dated log can only touch content that already exists on the base branch — a landed block (last 200 first-parent merges: 0 PRs removed their own marker, 21 removed a foreign one). Admitting it would let an agent rewrite landed session history in a PR it merges itself. Fail-closed throughout: a foreign session marker inside the additions refuses, an unclassifiable added run refuses, and every rule from v1.2.0 is unchanged.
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
 *   Compensation requires a clean isolated checkout of the exact PR head; ignored
 *   files and installed dependencies are not attested. Merge using gh pr merge
 *   --match-head-commit <headSha> to protect against a subsequent head update.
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
 * `protected_path:<glob>`. Three carve-outs exist, all purely additive and all
 * scoped to machine-written memory content:
 *
 *   1. a `memory/YYYY-MM-DD.md` session block — at end of file, or mid-file when
 *      the block ends with its own `---` separator — consisting of the
 *      `<!-- dev-sync:session branch=<head-ref> -->` marker for THIS PR's branch
 *      plus its `## Session Summary` block;
 *   2. `memory/skill-review/YYYY-MM-DD.md` appended with the
 *      `scripts/skill-session-review.ts` block for that file's date (step 3.96c
 *      writes it append-only);
 *   3. `--fix-structure` separator repairs — nothing added but `---` lines, each
 *      immediately before a `## Session Summary` heading or, since the repair's
 *      canonical-boundary fix (memory-structure-fix v1.1.0, U-20261209-001),
 *      before the block's single session-marker line that precedes the heading.
 *
 * The three compose inside one dated log (a repair hunk plus the branch's own
 * appended block). A same-branch BLOCK REPLACEMENT stays hold-for-human-merge:
 * the diff is a merge-base diff, so a removal reaches content that is already on
 * the base branch. Deletions, edits to a pre-existing block or heading,
 * `memory/MEMORY.md`, `memory/archive/**`, `memory/.structure-baseline.json` and
 * every other protected path stay hold-for-human-merge. The arm fails closed: an
 * unreadable or missing config refuses, a carve-out candidate whose diff is
 * unavailable refuses, and an added run it cannot classify refuses.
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
 *   standalone checkout reads `<project>/docs/protected-paths.json`. The SSOT is
 *   L0-only and is NOT delivered to scaffolds, so a checkout that is not a
 *   literal `Projects/*` member (a clone/worktree under the workspace) uses its
 *   project-local floor when present and otherwise FALLS BACK to the
 *   workspace-root file; it refuses only when both are absent. A truly
 *   standalone checkout with no detectable root has no fallback and refuses
 *   every merge (documented contract, T-20261207-021): supply
 *   `--protected-paths <path>` or author the project file.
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
import { spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { gitCleanEnv, gitCleanEnvForShell } from "./lib/git-env.ts";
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
  battery?: { exit: number; ledger: string; checkoutVerified?: boolean; checkoutError?: string };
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

/**
 * Bot accounts whose REST and GraphQL spellings differ. `gh pr view --json author`
 * reports the REST login (`app/dependabot`), while commit author logins carry the
 * GraphQL spelling (`dependabot[bot]`). The allowlist is compared lower-cased on
 * both the author arm and the commit-author arm, so BOTH spellings must be present
 * or the default refuses one arm or the other.
 */
export const DEFAULT_BOT_AUTHORS: readonly string[] = ["dependabot[bot]", "app/dependabot"];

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
  /** Which shape resolved the config; lets a missing-config refusal name the escape. */
  source?: ProtectedPathsSource;
  /** Unified diff for the PR, or null when unavailable. */
  diff: string | null;
  /** PR head branch — the only branch whose session block the carve-out accepts. */
  headRefName: string;
  /** Config files the resolver tried, when a missing-config refusal must name them. */
  configAttempted?: string[];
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
  /**
   * Every file the resolver tried, in order. Carries the fallback candidate so
   * a both-absent refusal names both paths (v1.6.0).
   */
  attempted?: string[];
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
 *   keeps its project-local `docs/protected-paths.json`. When that file is
 *   ABSENT and a workspace root is still detectable above the checkout (a fleet
 *   checkout cloned or worktreed under the workspace, or addressed through a
 *   symlinked path, so it is not a literal `Projects/<name>` directory), the
 *   WORKSPACE ROOT file is used as the fallback floor (v1.6.0). The gate then
 *   refuses only when BOTH files are absent. An unreadable, invalid or
 *   negation-carrying project file still refuses rather than silently
 *   yielding to the root file: a broken local floor is a defect, not an
 *   absence.
 *
 * The workspace root is found with the existing detectWorkspaceRoot() helper
 * (L0-only markers), walking up from the `--project` directory. When no marker
 * exists the helper fails closed to the project directory, so a truly
 * standalone checkout resolves to its own local file and has no fallback.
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
  const projectFile = join(project, "docs", "protected-paths.json");
  const local = loadProtectedPathsFile(projectFile);
  if (local.config) return { ...local, path: projectFile, source: "project" };
  // Fall back to the workspace-root SSOT only when the project file is ABSENT.
  // `detectWorkspaceRoot()` returns the project itself when no marker exists, so
  // this branch is reachable only for a checkout nested under the workspace.
  if (!local.error?.startsWith("protected_paths_config_missing")) {
    return { ...local, path: projectFile, source: "project" };
  }
  const rootFile = join(resolve(root), "docs", "protected-paths.json");
  if (resolve(root) === project) {
    return { ...local, path: projectFile, source: "project", attempted: [projectFile] };
  }
  const fromRoot = loadProtectedPathsFile(rootFile);
  if (fromRoot.config) return { ...fromRoot, path: rootFile, source: "root", attempted: [projectFile, rootFile] };
  return {
    config: null,
    error: `${local.error}|${fromRoot.error}`,
    path: projectFile,
    source: "project",
    attempted: [projectFile, rootFile],
  };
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

/** `memory/skill-review/YYYY-MM-DD.md` — the step 3.96c auto-generated report. */
export function isMemorySkillReviewFile(path: string): boolean {
  return /^memory\/skill-review\/\d{4}-\d{2}-\d{2}\.md$/.test(path);
}

const SESSION_MARKER_PREFIX = "<!-- dev-sync:session branch=";

/**
 * The branch a dev-sync session marker line names, or null when the line is not
 * a marker. Exact match — an indented or otherwise decorated line is not a
 * marker the pipeline writes.
 */
export function sessionMarkerBranch(line: string): string | null {
  if (!line.startsWith(SESSION_MARKER_PREFIX) || !line.endsWith(" -->")) return null;
  const branch = line.slice(SESSION_MARKER_PREFIX.length, -" -->".length);
  return branch.length > 0 && !branch.includes(" ") ? branch : null;
}

/** A `---` block separator, as both dev-sync and --fix-structure write it. */
function isSeparatorLine(line: string): boolean {
  return line.trim() === "---";
}

/** One contiguous run of added lines inside a hunk, with its post-image offset. */
export type AdditiveRun = {
  /** Added line bodies, in order (the `+` prefix removed). */
  texts: string[];
  /** Index of the run's first line in the hunk's post-image. */
  postStart: number;
};

/** The post-image (context + added lines) of one hunk, `\ No newline` removed. */
function hunkPostLines(hunk: DiffHunk): string[] {
  return hunk.lines.filter((l) => !l.startsWith("-") && !l.startsWith("\\")).map((l) => l.slice(1));
}

/** Split a hunk's additions into maximal contiguous runs. */
function additiveRuns(hunk: DiffHunk): AdditiveRun[] {
  const runs: AdditiveRun[] = [];
  let post = 0;
  let current: AdditiveRun | null = null;
  for (const line of hunk.lines) {
    if (line.startsWith("\\")) continue;
    if (line.startsWith("-")) {
      current = null;
      continue;
    }
    if (line.startsWith("+")) {
      if (!current) {
        current = { texts: [], postStart: post };
        runs.push(current);
      }
      current.texts.push(line.slice(1));
    } else {
      current = null;
    }
    post++;
  }
  return runs;
}

/** Drop leading blank lines and at most one leading `---` separator. */
function stripLeadingSeparator(texts: string[]): { rest: string[]; separators: number } {
  const rest = [...texts];
  while (rest.length > 0 && rest[0]!.trim() === "") rest.shift();
  let separators = 0;
  if (rest.length > 0 && isSeparatorLine(rest[0]!)) {
    rest.shift();
    separators = 1;
    while (rest.length > 0 && rest[0]!.trim() === "") rest.shift();
  }
  return { rest, separators };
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

/** The result of the mixed-shape predicate: what the additions consist of. */
export type AdditiveShapeResult = {
  allowed: boolean;
  why: string;
  /** 1 when the PR's own session block is present; 0 otherwise. */
  sessionBlocks: number;
  /** Number of `--fix-structure` separator insertions. */
  separatorInserts: number;
};

function rejectAdditive(why: string): AdditiveShapeResult {
  return { allowed: false, why, sessionBlocks: 0, separatorInserts: 0 };
}

/**
 * The additive-shape predicate (v1.3.0). Admits a `memory/YYYY-MM-DD.md` diff
 * that adds content but deletes nothing, when every contiguous added run is one
 * of exactly two machine-written shapes:
 *
 *   - the PR's OWN session block: after leading blanks and at most one `---`
 *     separator, the first line is `<!-- dev-sync:session branch=<head> -->`;
 *     an interior block must end with its own `---` so it cannot fuse two
 *     segments; and
 *   - a `--fix-structure` separator repair: every line is `---`, and the next
 *     content is either `## Session Summary` or exactly one session-marker line
 *     followed by `## Session Summary` (the repair splits above the block's
 *     marker — the canonical block start), and the previous one is not another
 *     separator (that would create an empty segment) nor a session marker (that
 *     would orphan the marker from its heading).
 *
 * Anything else refuses. A foreign session marker anywhere in the additions
 * refuses, and so does a second own-branch block (one block per branch per day).
 */
/**
 * The per-run classification (v1.3.0): every contiguous added run must be the
 * PR's own session block or a `--fix-structure` separator repair. This is the
 * primary predicate; a single-hunk diff always takes it.
 */
function evaluateAdditiveRuns(file: DiffFile, headRefName: string): AdditiveShapeResult {
  const marker = `<!-- dev-sync:session branch=${headRefName} -->`;
  let addedTotal = 0;
  let sessionBlocks = 0;
  let separatorInserts = 0;
  for (const hunk of file.hunks) {
    const addedInHunk = hunk.lines.filter((l) => l.startsWith("+")).length;
    if (hunk.lines.some((l) => l.startsWith("-"))) return rejectAdditive("has_deletions");
    if (!file.isNew && hunk.oldCount !== hunk.newCount - addedInHunk) return rejectAdditive("old_side_changed");
    const post = hunkPostLines(hunk);
    for (const run of additiveRuns(hunk)) {
      addedTotal += run.texts.length;
      const separatorOnly = run.texts.every((t) => isSeparatorLine(t));
      if (separatorOnly) {
        for (let i = 0; i < run.texts.length; i++) {
          const at = run.postStart + i;
          // The repair target is the SECOND block of a fused segment. Since
          // fix-structure v1.1.0 (U-20261209-001) the boundary is the BLOCK
          // start, so the line after the inserted `---` may be the block's
          // pre-existing single-line session marker, followed by the heading.
          // Both placements are admitted; a marker-then-`---`-then-heading
          // placement (`---` inserted BETWEEN a marker and its heading) is the
          // defect itself and refuses below.
          const nextLine = post[at + 1] ?? "";
          const nextNextLine = post[at + 2] ?? "";
          const beforeHeading =
            nextLine === "## Session Summary" ||
            (sessionMarkerBranch(nextLine) !== null && nextNextLine === "## Session Summary");
          if (!beforeHeading) return rejectAdditive("repair_without_heading");
          // The repair target is the second `## Session Summary` of a fused
          // segment, so the inserted separator always sits before a block. A
          // separator directly after another separator would create an empty
          // segment, and one inserted directly BELOW a marker orphans that
          // marker from its heading (the U-20261209-001 loop) — neither is a
          // repair, so both refuse.
          if (at > 0 && isSeparatorLine(post[at - 1]!)) return rejectAdditive("repair_boundary_invalid");
          if (at > 0 && sessionMarkerBranch(post[at - 1]!) !== null)
            return rejectAdditive("repair_splits_marker_from_heading");
          separatorInserts++;
        }
        continue;
      }
      const { rest, separators } = stripLeadingSeparator(run.texts);
      if (rest[0] !== marker) {
        const foreign = run.texts.some((t) => {
          const branch = sessionMarkerBranch(t);
          return branch !== null && branch !== headRefName;
        });
        return rejectAdditive(foreign ? "foreign_session_marker" : "unclassified_addition");
      }
      if (separators > 1) return rejectAdditive("unclassified_addition");
      if (run.texts.filter((t) => t === marker).length > 1) return rejectAdditive("duplicate_session_blocks");
      if (run.texts.some((t) => sessionMarkerBranch(t) !== null && t !== marker))
        return rejectAdditive("foreign_session_marker");
      if (!run.texts.some((t) => t.trim() === "## Session Summary")) return rejectAdditive("missing_session_summary");
      // Interior insertion: git emits trailing context only when the block is
      // placed between pre-existing content, which is safe only when the block
      // ends with its own separator (otherwise it fuses two blocks).
      const atEndOfHunk = run.postStart + run.texts.length >= post.length;
      if (!atEndOfHunk) {
        const lastAdded = [...run.texts].reverse().find((l) => l.trim() !== "");
        if (lastAdded?.trim() !== "---") return rejectAdditive("session_block_unterminated");
      }
      sessionBlocks++;
      if (sessionBlocks > 1) return rejectAdditive("duplicate_session_blocks");
    }
  }
  if (addedTotal === 0) return rejectAdditive("no_added_lines");
  if (sessionBlocks === 0 && separatorInserts === 0) return rejectAdditive("unclassified_addition");
  return { allowed: true, why: "memory_additive_shapes", sessionBlocks, separatorInserts };
}

/**
 * The multi-hunk joined predicate (v1.4.0, U-20261208-001). When `origin/main`
 * is merged mid-run, one appended session block can be reshaped across several
 * hunks (git aligns identical section lines inside the block with lines already
 * in the base), so the per-hunk run classification refuses `not_single_hunk`
 * even though the change is purely additive. The changed file is still admitted
 * only when EVERY hunk is purely additive (no `-` line, old side untouched) and
 * the added lines, read in file order, are exactly one own-branch block:
 *
 *   - after leading blanks and at most one `---`, the first line is
 *     `<!-- dev-sync:session branch=<head> -->`;
 *   - exactly one session marker (own) and exactly one `## Session Summary`;
 *   - no `---` closes the block before its end, and an interior block (trailing
 *     context after the last addition) ends with its own `---`.
 *
 * A foreign marker, a second block, a removal, or any unparseable shape refuses.
 */
function evaluateJoinedAdditiveBlock(file: DiffFile, headRefName: string): AdditiveShapeResult {
  const marker = `<!-- dev-sync:session branch=${headRefName} -->`;
  const joined: string[] = [];
  for (const hunk of file.hunks) {
    const addedInHunk = hunk.lines.filter((l) => l.startsWith("+")).length;
    if (hunk.lines.some((l) => l.startsWith("-"))) return rejectAdditive("has_deletions");
    if (!file.isNew && hunk.oldCount !== hunk.newCount - addedInHunk) return rejectAdditive("old_side_changed");
    for (const line of hunk.lines) if (line.startsWith("+")) joined.push(line.slice(1));
  }
  if (joined.length === 0) return rejectAdditive("no_added_lines");
  // EOF test: the last real (non-`\ No newline`) line of the final hunk must be
  // an addition; trailing context means the block is interior.
  const lastHunk = file.hunks[file.hunks.length - 1]!;
  const body = lastHunk.lines.filter((l) => !l.startsWith("\\"));
  const atEnd = body.length > 0 && body[body.length - 1]!.startsWith("+");
  const { rest, separators } = stripLeadingSeparator(joined);
  if (separators > 1) return rejectAdditive("unclassified_addition");
  if (rest.length === 0) return rejectAdditive("no_added_lines");
  if (rest[0] !== marker) {
    const foreign = joined.some((t) => {
      const branch = sessionMarkerBranch(t);
      return branch !== null && branch !== headRefName;
    });
    return rejectAdditive(foreign ? "foreign_session_marker" : "unclassified_addition");
  }
  const markerCount = joined.filter((t) => sessionMarkerBranch(t) !== null).length;
  if (markerCount !== 1) return rejectAdditive("foreign_session_marker");
  const summaries = joined.filter((t) => t.trim() === "## Session Summary").length;
  if (summaries === 0) return rejectAdditive("missing_session_summary");
  if (summaries > 1) return rejectAdditive("duplicate_session_blocks");
  // A separator after the marker ends the block. Trailing blanks are its
  // terminator (safe mid-file); any further added line means a second block.
  const markerAt = joined.indexOf(marker);
  const afterMarker = joined.slice(markerAt + 1);
  const sepAt = afterMarker.findIndex((t) => isSeparatorLine(t));
  if (sepAt !== -1 && afterMarker.slice(sepAt + 1).some((t) => t.trim() !== ""))
    return rejectAdditive("unclassified_addition");
  if (!atEnd) {
    const lastAdded = [...joined].reverse().find((l) => l.trim() !== "");
    if (lastAdded?.trim() !== "---") return rejectAdditive("session_block_unterminated");
  }
  return { allowed: true, why: "memory_additive_shapes", sessionBlocks: 1, separatorInserts: 0 };
}

export function evaluateMemoryAdditiveShapes(file: DiffFile, headRefName: string): AdditiveShapeResult {
  if (file.isDeleted) return rejectAdditive("deleted");
  if (file.isRenamed) return rejectAdditive("renamed");
  if (!headRefName) return rejectAdditive("head_ref_unknown");
  const perRun = evaluateAdditiveRuns(file, headRefName);
  if (perRun.allowed) return perRun;
  // Multi-hunk fallback (U-20261208-001): a single reshaped additive block.
  if (file.hunks.length > 1) return evaluateJoinedAdditiveBlock(file, headRefName);
  return perRun;
}

/**
 * The step 3.96c shape (v1.3.0): `memory/skill-review/YYYY-MM-DD.md` is written
 * APPEND-ONLY by `scripts/skill-session-review.ts`. A diff is admitted only when
 * it adds one generated block and changes nothing else: the block's first
 * content line is `# Skill Session Review — <file date>`, it carries the
 * generator attribution for that same script, and it carries its `## Summary`
 * section. A line change (removal) or a hand-written addition refuses.
 */
export function evaluateSkillReviewAppend(file: DiffFile, path: string): { allowed: boolean; why: string } {
  const date = /^memory\/skill-review\/(\d{4}-\d{2}-\d{2})\.md$/.exec(path)?.[1];
  if (!date) return { allowed: false, why: "not_skill_review_file" };
  if (file.isDeleted) return { allowed: false, why: "deleted" };
  if (file.isRenamed) return { allowed: false, why: "renamed" };
  if (file.hunks.length !== 1) return { allowed: false, why: "not_single_hunk" };
  const hunk = file.hunks[0]!;
  if (hunk.lines.some((l) => l.startsWith("-"))) return { allowed: false, why: "has_deletions" };
  const added = hunk.lines.filter((l) => l.startsWith("+")).map((l) => l.slice(1));
  if (added.length === 0) return { allowed: false, why: "no_added_lines" };
  const firstAdd = hunk.lines.findIndex((l) => l.startsWith("+"));
  if (hunk.lines.slice(firstAdd).some((l) => !l.startsWith("+"))) {
    const lastAdded = [...added].reverse().find((l) => l.trim() !== "");
    if (lastAdded?.trim() !== "---") return { allowed: false, why: "interior_insertion_unterminated" };
  }
  if (!file.isNew && hunk.oldCount !== hunk.newCount - added.length) return { allowed: false, why: "old_side_changed" };
  const { rest } = stripLeadingSeparator(added);
  if (rest[0] !== `# Skill Session Review — ${date}`) return { allowed: false, why: "not_generated_block" };
  if (!rest.some((l) => /^> Auto-generated by scripts\/skill-session-review\.ts v\d+\.\d+\.\d+\.$/.test(l)))
    return { allowed: false, why: "missing_generator_attribution" };
  if (!rest.some((l) => l === "## Summary")) return { allowed: false, why: "missing_summary_section" };
  return { allowed: true, why: "memory_skill_review_append" };
}

/**
 * Actionable refusal detail for a missing protected-path config. The arm is
 * fail-closed: with no readable floor the gate never merges. The refusal must
 * therefore say which shape failed and how to supply a floor. A standalone
 * scaffolded checkout is the documented contract (design
 * `2026-12-07-merge-gate-fleet-config-design.md` §Standalone ruling,
 * T-20261207-021): the SSOT is L0-only and is not delivered, so the operator
 * supplies a project floor or points the gate at one.
 */
export function protectedConfigMissingDetails(error: string, source?: ProtectedPathsSource): string[] {
  if (!error.startsWith("protected_paths_config_missing")) return [];
  const shape =
    source === "project"
      ? "standalone_checkout:no_project_floor"
      : source === "root"
        ? "fleet_member:workspace_root_ssot_missing"
        : source === "override"
          ? "explicit_override:file_missing"
          : "protected_paths:no_readable_config";
  const escape =
    source === "root"
      ? "restore the workspace-root docs/protected-paths.json or pass --protected-paths <path>"
      : source === "override"
        ? "pass a readable --protected-paths <path> JSON file carrying a protectedPaths array"
        : "pass --protected-paths <path> or author <project>/docs/protected-paths.json";
  return [
    `protected_paths_config_missing_hint:${shape}`,
    `protected_paths_config_missing_escape:${escape}`,
    "protected_paths_config_missing_consequence:no merge under the billing wall until a readable protected-path floor is supplied",
    "protected_paths_config_missing_runbook:docs/context.md merge-gate paragraph; docs/designs/2026-12-07-merge-gate-fleet-config-design.md",
  ];
}

/**
 * Evaluate the protected-path floor over the PR's changed files.
 * Deterministic: violations are reported in sorted path order.
 */
export function evaluateProtectedPaths(evaluation: ProtectedEvaluation, changedPaths: string[]): ProtectedDecision {
  const detail: string[] = [];
  const carveOuts: string[] = [];
  if (!evaluation.config) {
    const error = evaluation.configError ?? "protected_paths_config_missing";
    return {
      refusal: "protected_path_config_unreadable",
      detail: [
        error,
        ...(evaluation.configAttempted ?? []).map((p) => `protected_paths_config_attempted:${p}`),
        ...protectedConfigMissingDetails(error, evaluation.source),
      ],
      carveOuts,
    };
  }
  const globs = evaluation.config.protectedPaths;
  const datedLogs: string[] = [];
  const skillReviews: string[] = [];
  const violations: Array<{ path: string; glob: string }> = [];
  for (const path of [...new Set(changedPaths)].sort()) {
    const glob = protectedGlobFor(path, globs);
    if (!glob) continue;
    // The carve-outs are scoped to the memory section of the SSOT and to the two
    // machine-written memory shapes; any other protected path — including other
    // memory content that happens to sit under `memory/**` — is a violation.
    if (glob === "memory/**" && isMemorySessionDayFile(path)) datedLogs.push(path);
    else if (glob === "memory/**" && isMemorySkillReviewFile(path)) skillReviews.push(path);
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
  const candidates = [...datedLogs, ...skillReviews].sort();
  if (candidates.length === 0) return { refusal: null, detail, carveOuts };
  if (evaluation.diff === null) {
    return {
      refusal: "protected_path_diff_unavailable",
      detail: candidates.map((p) => `protected_path_file:${p}`),
      carveOuts,
    };
  }
  const files = parseUnifiedDiff(evaluation.diff);
  for (const path of candidates) {
    const file = files.get(path);
    if (!file) {
      return {
        refusal: "protected_path:memory/**",
        detail: [...detail, `memory_append_refused:${path}:diff_section_missing`],
        carveOuts,
      };
    }
    if (isMemorySkillReviewFile(path)) {
      const review = evaluateSkillReviewAppend(file, path);
      if (!review.allowed) {
        return {
          refusal: "protected_path:memory/**",
          detail: [...detail, `memory_skill_review_refused:${path}:${review.why}`],
          carveOuts,
        };
      }
      carveOuts.push(`memory_skill_review_append:${path}`);
      continue;
    }
    const verdict = evaluateMemoryAppend(file, evaluation.headRefName);
    // v1.3.0: the additive shapes compose — a dated log may carry the branch's
    // own appended block AND `--fix-structure` separator repairs in one diff. The
    // mixed predicate is the authoritative one (it also refuses a second
    // own-branch block or a foreign marker inside the additions); the v1.1.x arm
    // still supplies the refusal vocabulary for the shapes it already refused.
    const shapes = evaluateMemoryAdditiveShapes(file, evaluation.headRefName);
    if (shapes.allowed) {
      if (shapes.sessionBlocks > 0) carveOuts.push(`memory_session_append:${path}`);
      if (shapes.separatorInserts > 0) carveOuts.push(`memory_separator_repair:${path}`);
      detail.push(
        `memory_additive_shapes:${path}:session_blocks=${shapes.sessionBlocks},separator_inserts=${shapes.separatorInserts}`,
      );
      continue;
    }
    return {
      refusal: "protected_path:memory/**",
      detail: [
        ...detail,
        `memory_append_refused:${path}:${verdict.allowed ? shapes.why : verdict.why}`,
        `memory_additive_refused:${path}:${shapes.why}`,
      ],
      carveOuts,
    };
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
  battery?: { exit: number; ledger: string; checkoutVerified?: boolean; checkoutError?: string };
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
  if (input.battery.checkoutError) return refuse(`battery_checkout:${input.battery.checkoutError}`);
  if (!input.battery.checkoutVerified) return refuse("battery_checkout:unverified");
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

/** Fail closed unless compensation runs against a clean PR-head worktree. */
export function verifyBatteryCheckout(project: string, expected: string): string | null {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(expected)) return "invalid_head_sha";
  const git = (...args: string[]) =>
    spawnSync("git", ["-C", project, ...args], {
      encoding: "utf8",
      env: gitCleanEnv() as NodeJS.ProcessEnv,
    });
  // Git resolves worktree roots itself, including Windows 8.3 path aliases.
  // A string comparison of real paths may falsely reject the same directory.
  const inside = git("rev-parse", "--is-inside-work-tree");
  if (inside.status !== 0 || inside.stdout.trim() !== "true") return "not_a_worktree";
  const prefix = git("rev-parse", "--show-prefix");
  if (prefix.status !== 0) return "not_a_worktree";
  if (prefix.stdout.trim() !== "") return "not_worktree_root";
  const head = git("rev-parse", "--verify", "HEAD");
  if (head.status !== 0 || head.stdout.trim().toLowerCase() !== expected.toLowerCase()) return "head_mismatch";
  const battery = git("ls-files", "--error-unmatch", "--", "scripts/battery.ts");
  if (battery.status !== 0) return "battery_untracked";
  try {
    if (!lstatSync(join(project, "scripts", "battery.ts")).isFile()) return "battery_not_regular_file";
  } catch {
    return "battery_missing";
  }
  // Index flags can make status hide modified tracked files. Reject them.
  const indexed = git("ls-files", "-v", "-z");
  if (indexed.status !== 0) return "index_unavailable";
  if (indexed.stdout.split("\0").some((entry) => entry && !entry.startsWith("H "))) return "index_flags_present";
  const status = git("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none");
  if (status.status !== 0) return "status_unavailable";
  if (status.stdout.length > 0) return "worktree_dirty";
  return null;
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
  const proc = Bun.spawnSync(cmd, { cwd, env: gitCleanEnvForShell(), stdout: "inherit", stderr: "inherit" });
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
    allowedAuthors.push(...DEFAULT_BOT_AUTHORS);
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
      (p) =>
        (isMemorySessionDayFile(p) || isMemorySkillReviewFile(p)) &&
        protectedGlobFor(p, loadedPolicy.config!.protectedPaths) === "memory/**",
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
    source: loadedPolicy.source,
    diff: prDiff,
    headRefName: prJson.headRefName ?? "",
    configAttempted: loadedPolicy.attempted,
  };

  let battery: { exit: number; ledger: string; checkoutVerified?: boolean; checkoutError?: string } | undefined;
  if (wall && !has(flags, "no-battery")) {
    const ledger = resolve(
      project,
      flags["battery-record"]?.[0] ??
        join(".pipeline-state", `merge-gate-battery-${new Date().toISOString().slice(0, 10)}.jsonl`),
    );
    const before = verifyBatteryCheckout(project, sha);
    if (before) {
      battery = { exit: 1, ledger, checkoutError: before };
    } else {
      mkdirSync(dirname(ledger), { recursive: true });
      const exit = runProjectCommand(["bun", "scripts/battery.ts", "--project", project, "--record", ledger], project);
      const after = verifyBatteryCheckout(project, sha);
      battery = { exit, ledger, checkoutVerified: !after, ...(after ? { checkoutError: after } : {}) };
    }
  }

  let secretsScan: { exit: number } | undefined;
  if (wall && battery && !battery.checkoutError && has(flags, "secrets-scan")) {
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
  if (
    wall &&
    battery &&
    !battery.checkoutError &&
    touchesExternal &&
    existsSync(join(project, "scripts", "external-deps.ts"))
  ) {
    externalDeps = { exit: runProjectCommand(["bun", "scripts/external-deps.ts", "verify"], project) };
  }

  if (wall && battery && !battery.checkoutError) {
    const after = verifyBatteryCheckout(project, sha);
    if (after) battery.checkoutError = after;
    if (!battery.checkoutError && !flags["pr-json"]?.[0]) {
      try {
        const proc = Bun.spawnSync(["gh", "pr", "view", pr, "--repo", repo, "--json", "headRefOid"], {
          stdout: "pipe",
          stderr: "pipe",
        });
        if (proc.exitCode !== 0) battery.checkoutError = "pr_head_unavailable";
        else {
          const current = JSON.parse(proc.stdout.toString()) as { headRefOid?: string };
          if (current.headRefOid?.toLowerCase() !== sha.toLowerCase()) battery.checkoutError = "pr_head_changed";
        }
      } catch {
        battery.checkoutError = "pr_head_unavailable";
      }
    }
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
