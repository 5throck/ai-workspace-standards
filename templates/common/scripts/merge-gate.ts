#!/usr/bin/env bun
/**
 * merge-gate.ts — CI-substitute merge gate for the billing-wall exception.
 *
 * @version 1.0.2
 * v1.0.2 (2026-12-06, live billing wall on co-deck PR #289 — same shape on co-design #115, co-develop #240, co-deck #287, co-design #113, co-develop #238): the fleet `ci.yml` declares a needs-dependent `Unit Tests (os)` job, which GitHub reports as SKIPPED with `runner_id: null` and zero steps. The v1.0.1 all-jobs predicate required `runner_id === 0`, so a single skipped job made `every()` false and the gate could NEVER return BILLING_WALL for any project with a needs-dependent job. Fail-closed argument: a job that actually ran always carries at least one step, so a null/undefined runner_id on a zero-step job means "never assigned a runner" — null is now read as 0 instead of a sentinel that breaks `every()`. The zero-steps requirement is unchanged, so a started-and-failed check still refuses. Also fixes the live PR fetch on gh 2.106.1: `baseRepository` is not a `gh pr view --json` field (unknown field → exit 3) and `headRepository` carries no `owner` block, so the fork refusal never fired; base/head repository refs now come from `gh api repos/<repo>/pulls/<n>`. Verdict logic is unchanged.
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
 *                   unconfirmed account scope, secrets/battery failure).
 *   UNKNOWN       — gh/API failure; fail-closed.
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
 *     [--json] [--record <path>] [--no-battery] [--secrets-scan]
 *     [--cap 16] [--wall-count 0] [--allow-author <login>]...
 *     [--account-scope-confirmed]
 *   Fixture mode (tests / offline):
 *     [--pr-json <file>] [--check-runs-json <file>]
 *     [--workflow-runs-json <file>] [--jobs-json <file>]
 *     [--annotations-json <file>]
 *
 * Exit codes: 0 = merge allowed (GREEN or BILLING_WALL with passing evidence)
 *             1 = merge refused (all other verdicts)
 *             2 = usage error
 *             3 = fixture/parse error
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export type Verdict = "GREEN" | "BILLING_WALL" | "RED" | "PENDING" | "EMPTY" | "REFUSED" | "UNKNOWN";

export type CheckState = "green" | "red" | "pending" | "empty";

export type GhPr = {
  number: number;
  state: string;
  isDraft?: boolean;
  mergeable?: string;
  headRefOid: string;
  author?: { login?: string };
  baseRepository?: { owner?: { login?: string }; name?: string };
  headRepository?: { owner?: { login?: string }; name?: string } | null;
  commits?: Array<{ authors?: Array<{ login?: string | null; name?: string | null }> }>;
  files?: Array<{ path: string }>;
};

/** Repository ref shape returned inside `gh api repos/<repo>/pulls/<n>` `base.repo` / `head.repo`. */
export type PullRepoRef = { owner?: { login?: string }; name?: string } | null;

/**
 * Fields this gate asks `gh pr view --json` for.
 *
 * Deliberately excludes `baseRepository`: gh 2.106.1 rejects it as an unknown
 * field (exit 3) and its `headRepository` carries no `owner` block, so the fork
 * refusal could never fire from this path. Both refs are supplied instead by
 * `applyRepositoryRefs()` from the REST pull object.
 */
export const PR_VIEW_FIELDS = "number,state,isDraft,mergeable,headRefOid,author,commits,files" as const;

/**
 * Merge base/head repository refs from `gh api repos/<repo>/pulls/<n>` into a
 * PR object fetched with {@link PR_VIEW_FIELDS}.
 *
 * Values already present on the PR object win field-by-field. `gh pr view`
 * returns `headRepository` with no `owner` block, so a ref that exists but
 * carries no owner login still takes the REST owner — otherwise the fork
 * refusal would silently fail open.
 */
export function applyRepositoryRefs(pr: GhPr, pull: { base?: PullRepoRef; head?: PullRepoRef }): GhPr {
  const fill = (current: PullRepoRef | undefined, rest: PullRepoRef | undefined): PullRepoRef | undefined => {
    const owner = current?.owner?.login ?? rest?.owner?.login;
    const name = current?.name ?? rest?.name;
    if (!owner && !name) return undefined;
    return { owner: owner ? { login: owner } : undefined, name };
  };
  return {
    ...pr,
    baseRepository: fill(pr.baseRepository, pull.base) ?? undefined,
    headRepository: fill(pr.headRepository, pull.head) ?? undefined,
  };
}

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
    // `runner_id` is 0 for a job that was queued and never assigned a runner,
    // and null for a job GitHub skipped (e.g. a needs-dependent job whose
    // dependency failed). Both are "never started". A job that actually ran
    // always carries at least one step, so the zero-steps requirement below is
    // what keeps this fail-closed — not the runner_id sentinel.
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
  const headOwner = input.pr.headRepository?.owner?.login?.toLowerCase() ?? "";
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
    : ghJson<GhPr>(["pr", "view", pr, "--repo", repo, "--json", PR_VIEW_FIELDS]);
  // `gh pr view` cannot report the PR's base/head repositories (gh 2.106.1:
  // `baseRepository` is an unknown field; `headRepository` has no `owner`), and
  // the fork refusal needs both owners. Fixture mode stays hermetic.
  if (!flags["pr-json"]?.[0] && (!prJson.baseRepository || !prJson.headRepository)) {
    const pull = ghJson<{ base?: PullRepoRef; head?: PullRepoRef }>(["api", `repos/${repo}/pulls/${pr}`]);
    Object.assign(prJson, applyRepositoryRefs(prJson, pull));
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
    if (result.battery) console.log(`  battery exit ${result.battery.exit} — ${result.battery.ledger}`);
    if (result.verdict === "BILLING_WALL") console.log("  test-integrity: unverified");
  }

  process.exit(result.mergeAllowed ? 0 : 1);
}

if (import.meta.main) main();
