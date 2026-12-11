/**
 * merge-gate.ts v1.0.3 unit pins (design 2026-12-06-billing-fallback-merge-gate,
 * ADR-0105 Decision 3 re-authorization 2026-12-06; Amendment 2026-12-06b pins the
 * needs-dependent skipped job shape).
 *
 * Pure classifiers are imported directly; the CLI is exercised through fixture
 * JSON so no network/gh access is required.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  classifyCheckRuns,
  DEFAULT_BOT_AUTHORS,
  detectWall,
  evaluate,
  evaluateProtectedPaths,
  globToRegExp,
  isBillingAnnotation,
  loadProtectedPaths,
  matchesProtectedGlob,
  parseUnifiedDiff,
  protectedConfigMissingDetails,
  resolveProtectedPathsConfig,
  verifyBatteryCheckout,
  type Annotation,
  type CheckRun,
  type GhPr,
  type Job,
  type ProtectedPathsConfig,
  type WorkflowRun,
} from "../../scripts/merge-gate.ts";

const SCRIPT = resolve(import.meta.dir, "..", "..", "scripts", "merge-gate.ts");
const created: string[] = [];
afterAll(() => {
  for (const d of created) rmSync(d, { recursive: true, force: true });
});

function temp(): string {
  const d = mkdtempSync(join(resolve(process.env.TEST_TEMP_DIR ?? tmpdir()), "merge-gate-"));
  created.push(d);
  return d;
}

/**
 * A directory with NO workspace marker above it (the system temp dir), so
 * `detectWorkspaceRoot()` fails closed to the directory itself. `temp()` nests
 * under the test-runner's workspace-local TEST_TEMP_DIR, which sits inside this
 * repository and therefore has a detectable root — the "checkout nested under a
 * workspace" shape that merge-gate v1.6.0 gives a root fallback. The documented
 * STANDALONE contract needs the no-root shape.
 */
function standaloneTemp(): string {
  const d = mkdtempSync(join(tmpdir(), "merge-gate-standalone-"));
  created.push(d);
  return d;
}

function pr(overrides: Partial<GhPr> = {}): GhPr {
  return {
    number: 42,
    state: "OPEN",
    isDraft: false,
    mergeable: "MERGEABLE",
    headRefOid: "abc123",
    headRefName: "pr/test",
    author: { login: "5throck" },
    baseRepository: { owner: { login: "5throck" }, name: "repo" },
    headRepository: { owner: { login: "5throck" }, name: "repo" },
    commits: [],
    files: [],
    ...overrides,
  };
}

/** Protected-path state used by the verdict tests that predate v1.1.0. */
const noProtectedPaths = {
  config: { protectedPaths: [] } as ProtectedPathsConfig,
  diff: "",
  headRefName: "pr/test",
};

const POLICY: ProtectedPathsConfig = {
  protectedPaths: ["docs/adr/**", "CONSTITUTION.md", "memory/**", "scripts/audit.ts"],
};

const billingAnnotation: Annotation = {
  annotation_level: "failure",
  message: "The job was not started because recent account payments have failed or your spending limit needs to be increased.",
};

const wallRuns: WorkflowRun[] = [{ id: 10, name: "CI", status: "completed", conclusion: "startup_failure" }];
const wallJobs: Record<string, Job[]> = { "10": [{ id: 100, runner_id: 0, status: "completed", steps: [] }] };

describe("classifyCheckRuns", () => {
  test("green: all completed success/neutral/skipped", () => {
    const runs: CheckRun[] = [
      { id: 1, name: "a", status: "completed", conclusion: "success" },
      { id: 2, name: "b", status: "completed", conclusion: "skipped" },
    ];
    expect(classifyCheckRuns(runs).state).toBe("green");
  });

  test("red: a check started and failed", () => {
    const r = classifyCheckRuns([{ id: 1, name: "a", status: "completed", conclusion: "failure" }]);
    expect(r.state).toBe("red");
    expect(r.startedFailures).toEqual(["a"]);
  });

  test("startup_failure alone is not a started-and-failed red", () => {
    const r = classifyCheckRuns([{ id: 1, name: "a", status: "completed", conclusion: "startup_failure" }]);
    expect(r.state).toBe("empty");
    expect(r.startedFailures).toEqual([]);
  });

  test("pending: any completed=false check", () => {
    expect(classifyCheckRuns([{ id: 1, name: "a", status: "in_progress" }]).state).toBe("pending");
  });

  test("empty: no checks", () => {
    expect(classifyCheckRuns([]).state).toBe("empty");
  });
});

describe("billing evidence", () => {
  test("matches the account-level annotation", () => {
    expect(isBillingAnnotation(billingAnnotation.message)).toBe(true);
    expect(isBillingAnnotation("Your build failed on line 3")).toBe(false);
  });

  test("wall requires BOTH an annotation and a never-started run", () => {
    expect(detectWall(wallRuns, wallJobs, [billingAnnotation])).not.toBeNull();
    expect(detectWall(wallRuns, wallJobs, [])).toBeNull();
    expect(detectWall([], {}, [billingAnnotation])).toBeNull();
  });

  test("a run with a real runner is not a wall", () => {
    const jobs: Record<string, Job[]> = { "10": [{ id: 100, runner_id: 7, steps: [{ name: "run" }] }] };
    expect(detectWall(wallRuns, jobs, [billingAnnotation])).toBeNull();
  });

  test("v1.0.3: the live fleet shape — a skipped needs-dependent job (runner_id null, zero steps) does not hide the wall", () => {
    // co-deck #289 / co-design #115 / co-develop #240 — a `failure` run with 4
    // billing-blocked jobs plus the SKIPPED `Unit Tests (os)` needs-dependent job.
    const runs: WorkflowRun[] = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
    const jobs: Record<string, Job[]> = {
      "11": [
        { id: 111, name: "Dependency Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 112, name: "Documentation Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 113, name: "Secret Scan", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 114, name: "Unit Tests", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 115, name: "Unit Tests (os)", runner_id: null as unknown as number, status: "completed", conclusion: "skipped", steps: [] },
      ],
    };
    const w = detectWall(runs, jobs, [billingAnnotation]);
    expect(w).not.toBeNull();
    expect(w!.neverStartedRuns).toEqual([{ id: 11, name: "CI", jobCount: 5 }]);
    expect(w!.neverStartedJobNames).toContain("Unit Tests (os)");
    expect(w!.neverStartedJobNames).toContain("Dependency Audit");
    expect(w!.neverStartedJobNames).toHaveLength(5);
  });

  test("v1.0.3: an undefined runner_id on a zero-step job is also treated as never started", () => {
    const jobs: Record<string, Job[]> = {
      "10": [{ id: 100, name: "Unit Tests (os)", status: "skipped", steps: [] }],
    };
    expect(detectWall(wallRuns, jobs, [billingAnnotation])).not.toBeNull();
  });

  test("v1.0.3: a job with steps still voids the wall even when runner_id is null (fail-closed)", () => {
    const runs: WorkflowRun[] = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
    const jobs: Record<string, Job[]> = {
      "11": [
        { id: 111, name: "Dependency Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 116, name: "Lint", runner_id: null as unknown as number, status: "completed", conclusion: "failure", steps: [{ name: "Set up job" }] },
      ],
    };
    expect(detectWall(runs, jobs, [billingAnnotation])).toBeNull();
  });
});

describe("evaluate", () => {
  const base = {
    pr: pr(),
    wall: null,
    allowedAuthors: ["5throck"],
    cap: 16,
    wallCount: 0,
    accountScopeConfirmed: false,
    protected: noProtectedPaths,
  };

  test("GREEN may merge", () => {
    const r = evaluate({
      ...base,
      checkRuns: [{ id: 1, name: "test", status: "completed", conclusion: "success" }],
    });
    expect(r.verdict).toBe("GREEN");
    expect(r.mergeAllowed).toBe(true);
    expect(r.testIntegrity).toBe("verified");
  });

  test("RED never merges", () => {
    const r = evaluate({
      ...base,
      checkRuns: [{ id: 1, name: "test", status: "completed", conclusion: "failure" }],
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("checks_red:test");
  });

  test("a `failure` run with never-started jobs is wall evidence (real GitHub shape)", () => {
    const runs = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
    const jobs = { "11": [{ id: 110, name: "Unit Tests", runner_id: 0, status: "completed", steps: [] }] };
    const w = detectWall(runs, jobs, [billingAnnotation]);
    expect(w).not.toBeNull();
    expect(w!.neverStartedJobNames).toEqual(["Unit Tests"]);
  });

  test("BILLING_WALL accepts never-started failure check runs", () => {
    const r = evaluate({
      ...base,
      checkRuns: [{ id: 1, name: "Unit Tests", status: "completed", conclusion: "failure" }],
      wall: {
        billingAnnotations: ["billing"],
        neverStartedRuns: [{ id: 11, name: "CI", jobCount: 1 }],
        neverStartedJobNames: ["Unit Tests"],
        realFailureChecks: [],
      },
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("BILLING_WALL");
    expect(r.mergeAllowed).toBe(true);
  });

  test("v1.0.3: the live 5-check fleet shape reaches BILLING_WALL (not checks_red)", () => {
    const runs: WorkflowRun[] = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
    const jobs: Record<string, Job[]> = {
      "11": [
        { id: 111, name: "Dependency Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 112, name: "Documentation Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 113, name: "Secret Scan", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 114, name: "Unit Tests", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 115, name: "Unit Tests (os)", runner_id: null as unknown as number, status: "completed", conclusion: "skipped", steps: [] },
      ],
    };
    const wall = detectWall(runs, jobs, [billingAnnotation]);
    expect(wall).not.toBeNull();
    const r = evaluate({
      ...base,
      checkRuns: [
        { id: 1, name: "Dependency Audit", status: "completed", conclusion: "failure" },
        { id: 2, name: "Documentation Audit", status: "completed", conclusion: "failure" },
        { id: 3, name: "Secret Scan", status: "completed", conclusion: "failure" },
        { id: 4, name: "Unit Tests", status: "completed", conclusion: "failure" },
        { id: 5, name: "Unit Tests (os)", status: "completed", conclusion: "skipped" },
      ],
      wall,
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("BILLING_WALL");
    expect(r.mergeAllowed).toBe(true);
    expect(r.checks.state).toBe("red");
    expect(r.reasons).not.toContain("checks_red");
  });

  test("v1.0.3: a started-and-failed job inside the live shape still refuses", () => {
    const runs: WorkflowRun[] = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
    const jobs: Record<string, Job[]> = {
      "11": [
        { id: 111, name: "Dependency Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 116, name: "Unit Tests (os)", runner_id: null as unknown as number, status: "completed", conclusion: "failure", steps: [{ name: "Set up job" }] },
      ],
    };
    const wall = detectWall(runs, jobs, [billingAnnotation]);
    expect(wall).toBeNull();
    const r = evaluate({
      ...base,
      checkRuns: [
        { id: 1, name: "Dependency Audit", status: "completed", conclusion: "failure" },
        { id: 6, name: "Unit Tests (os)", status: "completed", conclusion: "failure" },
      ],
      wall,
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons[0]).toStartWith("checks_red");
  });

  test("a started-and-failed check refuses even with wall evidence present", () => {
    const r = evaluate({
      ...base,
      checkRuns: [{ id: 1, name: "Lint", status: "completed", conclusion: "failure" }],
      wall: {
        billingAnnotations: ["billing"],
        neverStartedRuns: [{ id: 11, name: "CI", jobCount: 1 }],
        neverStartedJobNames: ["Unit Tests"],
        realFailureChecks: [],
      },
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons[0]).toStartWith("checks_red");
  });

  test("EMPTY without wall evidence never merges", () => {
    const r = evaluate({ ...base, checkRuns: [] });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("no_checks_and_no_billing_evidence");
  });

  test("BILLING_WALL with battery pass may merge, marked unverified", () => {
    const r = evaluate({
      ...base,
      checkRuns: [{ id: 1, name: "test", status: "completed", conclusion: "startup_failure" }],
      wall: { billingAnnotations: ["billing"], neverStartedRuns: [{ id: 10, name: "CI", jobCount: 1 }], neverStartedJobNames: ["test"], realFailureChecks: [] },
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("BILLING_WALL");
    expect(r.mergeAllowed).toBe(true);
    expect(r.testIntegrity).toBe("unverified");
  });

  test("BILLING_WALL refuses without account scope confirmation", () => {
    const r = evaluate({
      ...base,
      checkRuns: [],
      wall: { billingAnnotations: ["billing"], neverStartedRuns: [{ id: 10, name: "CI", jobCount: 1 }], neverStartedJobNames: ["test"], realFailureChecks: [] },
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("account_scope_unconfirmed");
  });

  test("BILLING_WALL refuses on cap", () => {
    const r = evaluate({
      ...base,
      checkRuns: [],
      wall: { billingAnnotations: ["billing"], neverStartedRuns: [{ id: 10, name: "CI", jobCount: 1 }], neverStartedJobNames: ["test"], realFailureChecks: [] },
      accountScopeConfirmed: true,
      wallCount: 16,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons[0]).toStartWith("wall_cap_reached");
  });

  test("BILLING_WALL refuses on battery failure", () => {
    const r = evaluate({
      ...base,
      checkRuns: [],
      wall: { billingAnnotations: ["billing"], neverStartedRuns: [{ id: 10, name: "CI", jobCount: 1 }], neverStartedJobNames: ["test"], realFailureChecks: [] },
      accountScopeConfirmed: true,
      battery: { exit: 1, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("battery_failed:1");
  });

  test("a head owner supplied only via headRepositoryOwner is not a fork", () => {
    const r = evaluate({
      ...base,
      pr: {
        ...pr(),
        headRepository: null,
        headRepositoryOwner: { login: "5throck" },
      },
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(r.verdict).toBe("GREEN");
  });

  test("fork and non-allowlisted author refuse", () => {
    const fork = evaluate({
      ...base,
      pr: pr({ headRepository: { owner: { login: "someone-else" }, name: "repo" } }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(fork.reasons).toContain("fork_pr");
    const foreign = evaluate({
      ...base,
      pr: pr({ author: { login: "stranger" } }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(foreign.reasons).toContain("author_not_allowlisted:stranger");
  });

  test("foreign ride commit refuses", () => {
    const r = evaluate({
      ...base,
      pr: pr({ commits: [{ authors: [{ login: "dependabot[bot]" }] }] }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(r.reasons).toContain("foreign_ride_commit:dependabot[bot]");
  });

  test("DEFAULT_BOT_AUTHORS carries both dependabot spellings (v1.5.1)", () => {
    expect(DEFAULT_BOT_AUTHORS).toContain("dependabot[bot]");
    expect(DEFAULT_BOT_AUTHORS).toContain("app/dependabot");
  });

  test("dependabot default: REST author login + GraphQL commit login reach GREEN", () => {
    // Live shape: `gh pr view --json author` = app/dependabot, commit authors =
    // dependabot[bot]. Both arms must be satisfied by the default set.
    const r = evaluate({
      ...base,
      allowedAuthors: ["5throck", ...DEFAULT_BOT_AUTHORS],
      pr: pr({
        author: { login: "app/dependabot" },
        commits: [{ authors: [{ login: "dependabot[bot]" }] }],
      }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(r.verdict).toBe("GREEN");
    expect(r.mergeAllowed).toBe(true);
    expect(r.reasons.join(" ")).not.toContain("author_not_allowlisted");
    expect(r.reasons.join(" ")).not.toContain("foreign_ride_commit");
  });

  test("dependabot default: the same two spellings reach BILLING_WALL by fixture", () => {
    const r = evaluate({
      ...base,
      allowedAuthors: ["5throck", ...DEFAULT_BOT_AUTHORS],
      pr: pr({
        author: { login: "app/dependabot" },
        commits: [{ authors: [{ login: "dependabot[bot]" }] }],
      }),
      checkRuns: [],
      wall: { billingAnnotations: ["billing"], neverStartedRuns: [{ id: 10, name: "CI", jobCount: 1 }], neverStartedJobNames: ["test"], realFailureChecks: [] },
      accountScopeConfirmed: true,
      battery: { exit: 0, ledger: "/tmp/x.jsonl", checkoutVerified: true },
    });
    expect(r.verdict).toBe("BILLING_WALL");
    expect(r.reasons.join(" ")).not.toContain("author_not_allowlisted");
    expect(r.reasons.join(" ")).not.toContain("foreign_ride_commit");
  });

  test("an unrelated bot login still refuses at both arms", () => {
    const byAuthor = evaluate({
      ...base,
      allowedAuthors: ["5throck", ...DEFAULT_BOT_AUTHORS],
      pr: pr({ author: { login: "renovate[bot]" }, commits: [{ authors: [{ login: "renovate[bot]" }] }] }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(byAuthor.reasons).toContain("author_not_allowlisted:renovate[bot]");

    const byCommit = evaluate({
      ...base,
      allowedAuthors: ["5throck", ...DEFAULT_BOT_AUTHORS],
      pr: pr({ author: { login: "app/dependabot" }, commits: [{ authors: [{ login: "renovate[bot]" }] }] }),
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(byCommit.reasons).toContain("foreign_ride_commit:renovate[bot]");
  });
});

describe("protected paths (ADR-0105 Decision 2, v1.1.0)", () => {
  const success: CheckRun = { id: 1, name: "t", status: "completed", conclusion: "success" };
  const base = {
    wall: null,
    allowedAuthors: ["5throck"],
    cap: 16,
    wallCount: 0,
    accountScopeConfirmed: false,
  };
  const appendDiff = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -118,3 +118,16 @@
 - None
 
 ---
+
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+test: protected-path carve-out
+
+## Changes
+- scripts/merge-gate.ts - modified
+
+## Decisions
+- None
+
+## Open Issues
+- None
`;

  test("glob semantics: `**` spans segments, `*` stays within one", () => {
    expect(globToRegExp("memory/**").test("memory/2026-12-07.md")).toBe(true);
    expect(globToRegExp("memory/**").test("memory/skill-review/2026-12-07.md")).toBe(true);
    expect(globToRegExp("memory/**").test("memoryx/2026-12-07.md")).toBe(false);
    expect(matchesProtectedGlob("Projects/*/external-deps.json", "Projects/co-deck/external-deps.json")).toBe(true);
    expect(matchesProtectedGlob("Projects/*/external-deps.json", "Projects/a/b/external-deps.json")).toBe(false);
    expect(matchesProtectedGlob("CONSTITUTION.md", "CONSTITUTION.md")).toBe(true);
    expect(matchesProtectedGlob("CODEOWNERS", "docs/CODEOWNERS")).toBe(false);
  });

  test("(a) a PR touching CONSTITUTION.md refuses", () => {
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "CONSTITUTION.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.mergeAllowed).toBe(false);
    expect(r.reasons).toContain("protected_path:CONSTITUTION.md");
    expect(r.reasons).toContain("protected_path_file:CONSTITUTION.md");
  });

  test("(b) an additive session-block append under memory/** is allowed through", () => {
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: appendDiff },
    });
    expect(r.verdict).toBe("GREEN");
    expect(r.mergeAllowed).toBe(true);
    expect(r.reasons).toContain("memory_session_append:memory/2026-12-07.md");
    expect(r.reasons.some((x) => x.startsWith("protected_path:"))).toBe(false);
  });

  test("(c) a deletion under memory/** refuses", () => {
    const deleting = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -118,3 +118,3 @@
 - None
 
----
+<!-- rewritten separator -->
`;
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: deleting },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:has_deletions");
  });

  test("(d) a PR touching memory/MEMORY.md refuses", () => {
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/MEMORY.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: appendDiff },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).toContain("protected_path_file:memory/MEMORY.md");
  });

  test("(e) a missing or unreadable protected-paths config refuses", () => {
    const missingDir = temp();
    const loaded = loadProtectedPaths(missingDir);
    expect(loaded.config).toBeNull();
    expect(loaded.error).toStartWith("protected_paths_config_missing");
    expect(loaded.error).toContain(join(missingDir, "docs", "protected-paths.json"));
    const r = evaluate({
      ...base,
      pr: pr({ files: [] }),
      checkRuns: [success],
      protected: { config: loaded.config, configError: loaded.error, diff: null, headRefName: "pr/test" },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path_config_unreadable");

    const brokenDir = temp();
    mkdirSync(join(brokenDir, "docs"), { recursive: true });
    writeFileSync(join(brokenDir, "docs", "protected-paths.json"), "{ not json");
    expect(loadProtectedPaths(brokenDir).config).toBeNull();
  });

  test("the arm fails closed when the caller omits the protected state", () => {
    const r = evaluate({ ...base, pr: pr(), checkRuns: [success] });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_paths_unverified");
  });

  test("a memory append marked for a different branch refuses", () => {
    const otherBranch = appendDiff.replace("branch=pr/test", "branch=pr/20261207-someone-else");
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: otherBranch },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:marker_mismatch");
  });

  test("a new dated memory file is a pure append and is allowed", () => {
    const newFile = `diff --git a/memory/2026-12-08.md b/memory/2026-12-08.md
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/memory/2026-12-08.md
@@ -0,0 +1,4 @@
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+test: first sync of the day
+
`;
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-08.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: newFile },
    });
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_session_append:memory/2026-12-08.md");
  });

  test("a memory candidate whose diff is unavailable refuses", () => {
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: null },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path_diff_unavailable");
  });

  test("an unterminated interior insertion refuses", () => {
    const interior = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -10,3 +10,5 @@
 old line
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
 trailing line
`;
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: interior },
    });
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:interior_insertion_unterminated");
  });

  test("a separator-terminated block inserted mid-file (post-merge shape) is allowed", () => {
    // Observed live: dev-sync appends at EOF, then a main merge places the block
    // between two pre-existing blocks. With its own `---` terminator the block
    // stays a separate segment, so nothing pre-existing is modified.
    const interiorTerminated = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -10,2 +10,7 @@
 old line
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+test: merged main then re-synced
+---
+
 trailing line
`;
    const r = evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/2026-12-07.md" }] }),
      checkRuns: [success],
      protected: { ...noProtectedPaths, config: POLICY, diff: interiorTerminated },
    });
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_session_append:memory/2026-12-07.md");
  });

  test("parseUnifiedDiff keeps per-file hunk counts", () => {
    const parsed = parseUnifiedDiff(appendDiff);
    const file = parsed.get("memory/2026-12-07.md");
    expect(file).toBeDefined();
    expect(file!.hunks).toHaveLength(1);
    expect(file!.hunks[0]!.oldCount).toBe(3);
    expect(file!.hunks[0]!.newCount).toBe(16);
    expect(file!.isNew).toBe(false);
  });
});

describe("protected-path memory carve-out, v1.3.0 shapes (T-20261207-010)", () => {
  const success: CheckRun = { id: 1, name: "t", status: "completed", conclusion: "success" };
  const base = {
    wall: null,
    allowedAuthors: ["5throck"],
    cap: 16,
    wallCount: 0,
    accountScopeConfirmed: false,
  };
  const POLICY: ProtectedPathsConfig = { protectedPaths: ["memory/**", "CONSTITUTION.md"] };

  function verdict(diff: string, files: string[]) {
    return evaluate({
      ...base,
      pr: pr({ files: files.map((path) => ({ path })) }),
      checkRuns: [success],
      protected: { config: POLICY, diff, headRefName: "pr/test" },
    });
  }

  // ── Shape 1: memory/skill-review/YYYY-MM-DD.md (step 3.96c append) ─────────

  const skillBlock = `
---
# Skill Session Review — 2026-12-07

> Auto-generated by scripts/skill-session-review.ts v1.3.1.
> \`observed_symptom\` + \`evidence\` are automatic. \`diagnosis\` and \`candidate\`
> are filled at human triage (PM / lifecycle-manager). Never auto-applied.

## Summary

- observation_count: 1
`;

  const skillAppend = `diff --git a/memory/skill-review/2026-12-07.md b/memory/skill-review/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/skill-review/2026-12-07.md
+++ b/memory/skill-review/2026-12-07.md
@@ -1201,3 +1201,15 @@ candidate:
   suggested_action: ""  # revise | add_procedure | update_triggers | deprecate | monitor
   status: proposed
 \`\`\`
${skillBlock
  .split("\n")
  .map((l) => (l === "" ? "+" : `+${l}`))
  .join("\n")}
`;

  test("(1a) the generated skill-review block appended at EOF is admitted", () => {
    const r = verdict(skillAppend, ["memory/skill-review/2026-12-07.md"]);
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_skill_review_append:memory/skill-review/2026-12-07.md");
    expect(r.reasons.some((x) => x.startsWith("protected_path:"))).toBe(false);
  });

  test("(1b) a line change inside skill-review refuses (a rewrite, not an append)", () => {
    const rewritten = `diff --git a/memory/skill-review/2026-12-07.md b/memory/skill-review/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/skill-review/2026-12-07.md
+++ b/memory/skill-review/2026-12-07.md
@@ -12,3 +12,3 @@
 - observation_count: 1
-- evidence_sessions: 2
+- evidence_sessions: 9
`;
    const r = verdict(rewritten, ["memory/skill-review/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).toContain("memory_skill_review_refused:memory/skill-review/2026-12-07.md:has_deletions");
  });

  test("(1c) a hand-written addition to skill-review refuses (not the generator's block)", () => {
    const handwritten = `diff --git a/memory/skill-review/2026-12-07.md b/memory/skill-review/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/skill-review/2026-12-07.md
+++ b/memory/skill-review/2026-12-07.md
@@ -1201,3 +1201,5 @@ candidate:
   status: proposed
 \`\`\`
+
+NOTE: skill X is fine, ignore the finding above.
`;
    const r = verdict(handwritten, ["memory/skill-review/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain(
      "memory_skill_review_refused:memory/skill-review/2026-12-07.md:not_generated_block",
    );
  });

  test("(1d) a block-shaped append without the generator attribution refuses", () => {
    const noAttribution = `diff --git a/memory/skill-review/2026-12-07.md b/memory/skill-review/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/skill-review/2026-12-07.md
+++ b/memory/skill-review/2026-12-07.md
@@ -1201,3 +1201,8 @@ candidate:
   status: proposed
 \`\`\`
+
+# Skill Session Review — 2026-12-07
+
+## Summary
+
`;
    const r = verdict(noAttribution, ["memory/skill-review/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain(
      "memory_skill_review_refused:memory/skill-review/2026-12-07.md:missing_generator_attribution",
    );
  });

  test("(1e) the generator block for a DIFFERENT date than the file refuses", () => {
    const wrongDate = skillAppend.replace("# Skill Session Review — 2026-12-07", "# Skill Session Review — 2026-12-06");
    const r = verdict(wrongDate, ["memory/skill-review/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain(
      "memory_skill_review_refused:memory/skill-review/2026-12-07.md:not_generated_block",
    );
  });

  test("(1f) a new skill-review file carrying the generated block is admitted", () => {
    const newFile = `diff --git a/memory/skill-review/2026-12-08.md b/memory/skill-review/2026-12-08.md
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/memory/skill-review/2026-12-08.md
@@ -0,0 +1,4 @@
+# Skill Session Review — 2026-12-08
+
+> Auto-generated by scripts/skill-session-review.ts v1.3.1.
+## Summary
`;
    const r = verdict(newFile, ["memory/skill-review/2026-12-08.md"]);
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_skill_review_append:memory/skill-review/2026-12-08.md");
  });

  // ── Shape 3: --fix-structure separator-only repairs ─────────────────────────

  // U-20261209-001: the repair splits above the block's MARKER (the canonical
  // block start), not between the marker and its heading.
  const repairOnly = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -556,5 +556,6 @@
 - \`templates/common/scripts/merge-gate.ts\` — modified
 - \`tests/unit/merge-gate.test.ts\` — modified
+---
 <!-- dev-sync:session branch=chore/release-template-0.33.1 -->
 ## Session Summary
 chore(release): template v0.33.1
`;

  test("(3a) a separator-only repair inserted above the block's marker is admitted", () => {
    const r = verdict(repairOnly, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_separator_repair:memory/2026-12-07.md");
  });

  test("(3a-bis) the legacy marker/heading split (separator below the marker) refuses", () => {
    // The defective placement `marker` -> `---` -> `## Session Summary` orphans
    // the marker into the previous block; the next dev-sync step-2 replace then
    // re-fuses the pair (the U-20261209-001 loop). Never admit it.
    const markerSplit = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -556,5 +556,6 @@
 - \`tests/unit/merge-gate.test.ts\` — modified
 <!-- dev-sync:session branch=chore/release-template-0.33.1 -->
+---
 ## Session Summary
 chore(release): template v0.33.1
`;
    const r = verdict(markerSplit, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain(
      "memory_additive_refused:memory/2026-12-07.md:repair_splits_marker_from_heading",
    );
  });

  test("(3b) a repair and the branch's own appended block in one file compose (live PR shape)", () => {
    const mixed = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -556,5 +556,6 @@
 - \`templates/common/scripts/merge-gate.ts\` — modified
+---
 <!-- dev-sync:session branch=chore/release-template-0.33.1 -->
 ## Session Summary
 chore(release): template v0.33.1

@@ -568,3 +569,18 @@ chore(release): template v0.33.1
 
 ## Open Issues
 - None
+
+---
+
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+fix(merge-gate): mixed additive shapes
+
+## Changes
+- \`scripts/merge-gate.ts\` — modified
+
+## Decisions
+- None
+
+## Open Issues
+- None
`;
    const r = verdict(mixed, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_session_append:memory/2026-12-07.md");
    expect(r.reasons).toContain("memory_separator_repair:memory/2026-12-07.md");
  });

  test("(3c) a `---` inserted somewhere other than before a Session Summary heading refuses", () => {
    const straySeparator = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -20,4 +20,5 @@
 ## Changes
 - \`scripts/merge-gate.ts\` — modified
+---
 
 ## Decisions
`;
    const r = verdict(straySeparator, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-07.md:repair_without_heading");
  });

  test("(3d) a separator inserted directly after another separator refuses", () => {
    const doubleSeparator = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -20,4 +20,5 @@
 - \`scripts/merge-gate.ts\` — modified
 ---
+---
 ## Session Summary
`;
    const r = verdict(doubleSeparator, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-07.md:repair_boundary_invalid");
  });

  test("(3e) a separator repair carrying any other added line refuses", () => {
    const separatorPlusText = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -20,4 +20,6 @@
 - \`scripts/merge-gate.ts\` — modified
+---
+rewritten history note
 ## Session Summary
`;
    const r = verdict(separatorPlusText, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-07.md:unclassified_addition");
  });

  // ── Shape 4: multi-hunk additive own-branch block (U-20261208-001) ─────────
  //
  // When origin/main is merged mid-run, one appended block can be reshaped
  // across hunks (git aligns identical section lines inside the block with
  // lines already in the base). The change is still purely additive, so the
  // joined predicate admits it — provided the added lines form exactly one
  // own-branch block. Any removal, foreign marker or second block refuses.

  const multiHunkOwnBlock = `diff --git a/memory/2026-12-08.md b/memory/2026-12-08.md
index 1111111..2222222 100644
--- a/memory/2026-12-08.md
+++ b/memory/2026-12-08.md
@@ -313,3 +313,8 @@
 
 ## Open Issues
 - None
+
+---
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+test: multi-hunk own block
@@ -340,4 +345,8 @@
 ## Changes
 - N/A
 
 ## Open Issues
+- \`scripts/merge-gate.ts\` — modified
+
+## Decisions
+- None
`;

  test("(4a) a multi-hunk purely additive own-branch block is admitted", () => {
    const r = verdict(multiHunkOwnBlock, ["memory/2026-12-08.md"]);
    expect(r.verdict).toBe("GREEN");
    expect(r.reasons).toContain("memory_session_append:memory/2026-12-08.md");
    expect(r.reasons.some((x) => x.startsWith("protected_path:"))).toBe(false);
  });

  test("(4b) a multi-hunk change containing a removal still refuses", () => {
    const withRemoval = multiHunkOwnBlock.replace(
      " ## Open Issues\n+- `scripts/merge-gate.ts` — modified",
      " ## Open Issues\n-`scripts/merge-gate.ts` — modified\n+- `scripts/merge-gate.ts` — modified",
    );
    const r = verdict(withRemoval, ["memory/2026-12-08.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-08.md:has_deletions");
  });

  test("(4c) a multi-hunk change joining two different branches' blocks refuses", () => {
    const twoBranches = `diff --git a/memory/2026-12-08.md b/memory/2026-12-08.md
index 1111111..2222222 100644
--- a/memory/2026-12-08.md
+++ b/memory/2026-12-08.md
@@ -313,3 +313,8 @@
 
 ## Open Issues
 - None
+
+---
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+test: own block
@@ -340,3 +345,7 @@
 ## Changes
 - N/A
 
+---
+<!-- dev-sync:session branch=pr/20261208-someone-else -->
+## Session Summary
+test: other block
`;
    const r = verdict(twoBranches, ["memory/2026-12-08.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-08.md:foreign_session_marker");
  });

  test("(4d) a multi-hunk additive change that is not an own block refuses", () => {
    const noMarker = multiHunkOwnBlock.replace("+<!-- dev-sync:session branch=pr/test -->", "+plain note");
    const r = verdict(noMarker, ["memory/2026-12-08.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-08.md:unclassified_addition");
  });

  // ── Shape 2: same-branch block replacement — HELD by decision ───────────────

  test("(2a) an in-block summary-line replacement still refuses", () => {
    // Live shape (PR #2454): the diff shows only an in-block edit; gh pr diff is
    // a merge-base diff, so the edited block already exists on the base branch.
    const inBlockEdit = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -737,5 +737,5 @@ docs(docs): workspace sync (6 files)
 <!-- dev-sync:session branch=pr/test -->
 ## Session Summary
-docs(docs): workspace sync (11 files)
+docs(docs): workspace sync (12 files)
 
 ## Changes
`;
    const r = verdict(inBlockEdit, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:has_deletions");
  });

  test("(2b) a whole same-branch block replacement still refuses", () => {
    const replaceBlock = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -500,5 +500,6 @@
 <!-- dev-sync:session branch=pr/test -->
 ## Session Summary
-old subject line
+new subject line
+
 ## Changes
`;
    const r = verdict(replaceBlock, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:has_deletions");
  });

  test("(2c) editing another branch's block still refuses (foreign-marker removal)", () => {
    const foreignEdit = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -237,9 +237,9 @@ chore(memory): restore the two session blocks dropped by the origin/main merge
 ---
 
-<!-- dev-sync:session branch=pr/someone-else -->
+<!-- dev-sync:session branch=pr/test -->
 ## Session Summary
-chore: merge origin/main into pr/someone-else
+chore: rewritten by this branch
 
 ## Decisions
`;
    const r = verdict(foreignEdit, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
  });

  test("(2d) appending a foreign session marker alongside the own block refuses", () => {
    const foreignAppend = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -118,3 +118,11 @@
 - None
 
 ---
+
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+fix: own block
+
+<!-- dev-sync:session branch=pr/someone-else -->
+## Session Summary
+fix: foreign block smuggled into the additions
`;
    const r = verdict(foreignAppend, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_append_refused:memory/2026-12-07.md:foreign_session_marker");
  });

  test("(2e) a second own-branch block in one diff refuses (one block per branch per day)", () => {
    const twoBlocks = `diff --git a/memory/2026-12-07.md b/memory/2026-12-07.md
index 1111111..2222222 100644
--- a/memory/2026-12-07.md
+++ b/memory/2026-12-07.md
@@ -10 +10,9 @@
  old line
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+first
+---
+
+<!-- dev-sync:session branch=pr/test -->
+## Session Summary
+second
`;
    const r = verdict(twoBlocks, ["memory/2026-12-07.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("memory_additive_refused:memory/2026-12-07.md:duplicate_session_blocks");
  });
});

describe("protected-path config resolution (v1.2.0, T-20261207-011)", () => {
  const success: CheckRun = { id: 1, name: "t", status: "completed", conclusion: "success" };
  const base = {
    wall: null,
    allowedAuthors: ["5throck"],
    cap: 16,
    wallCount: 0,
    accountScopeConfirmed: false,
  };

  /** Workspace fixture: root markers + docs SSOT + one Projects/<id> member. */
  function workspace(policy: string[] | null, projectLocal: string[] | null): {
    root: string;
    project: string;
  } {
    const root = temp();
    writeFileSync(join(root, "CONSTITUTION.md"), "# fixture workspace root marker\n");
    const project = join(root, "Projects", "co-fixture");
    mkdirSync(project, { recursive: true });
    if (policy !== null) {
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths: policy }));
    }
    if (projectLocal !== null) {
      mkdirSync(join(project, "docs"), { recursive: true });
      writeFileSync(join(project, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths: projectLocal }));
    }
    return { root, project };
  }

  function evaluateWith(
    config: ProtectedPathsConfig | null,
    configError: string | undefined,
    files: string[],
    source?: "override" | "root" | "project",
  ) {
    return evaluate({
      ...base,
      pr: pr({ files: files.map((path) => ({ path })) }),
      checkRuns: [success],
      protected: { config, configError, source, diff: null, headRefName: "pr/test" },
    });
  }

  test("(a) a fleet member resolves the workspace-root SSOT and the arm evaluates", () => {
    const { root, project } = workspace(["CONSTITUTION.md", "memory/**"], null);
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("root");
    expect(res.path).toBe(join(root, "docs", "protected-paths.json"));
    expect(res.config?.protectedPaths).toEqual(["CONSTITUTION.md", "memory/**"]);
    const r = evaluateWith(res.config, res.error, ["CONSTITUTION.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:CONSTITUTION.md");
    expect(r.reasons).not.toContain("protected_path_config_unreadable");
  });

  test("(b) a standalone checkout keeps working from its local config", () => {
    const d = temp();
    mkdirSync(join(d, "docs"), { recursive: true });
    writeFileSync(join(d, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths: ["CONSTITUTION.md"] }));
    const res = resolveProtectedPathsConfig(d);
    expect(res.source).toBe("project");
    expect(res.path).toBe(join(d, "docs", "protected-paths.json"));
    expect(res.config?.protectedPaths).toEqual(["CONSTITUTION.md"]);
    const r = evaluateWith(res.config, res.error, ["CONSTITUTION.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:CONSTITUTION.md");
  });

  test("(c) a standalone missing config refuses with the attempted path and the runbook named", () => {
    const d = standaloneTemp();
    const res = resolveProtectedPathsConfig(d);
    const attempted = join(d, "docs", "protected-paths.json");
    expect(res.source).toBe("project");
    expect(res.config).toBeNull();
    expect(res.error).toStartWith("protected_paths_config_missing");
    expect(res.error).toContain(attempted);
    const r = evaluateWith(res.config, res.error, [], res.source);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path_config_unreadable");
    expect(r.reasons.join(" ")).toContain(attempted);
    // T-20261207-021: the refusal names the standalone shape, the escape, and
    // the consequence instead of leaving a bare "config missing".
    const joined = r.reasons.join(" ");
    expect(joined).toContain("protected_paths_config_missing_hint:standalone_checkout:no_project_floor");
    expect(joined).toContain("--protected-paths <path>");
    expect(joined).toContain("no merge under the billing wall");
    expect(joined).toContain("2026-12-07-merge-gate-fleet-config-design.md");
    expect(joined).not.toContain("fleet_member:workspace_root_ssot_missing");
  });

  test("(c2) a missing workspace-root SSOT for a Projects/* member names the root escape, not the standalone one", () => {
    const { project } = workspace(null, []);
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("root");
    expect(res.config).toBeNull();
    const r = evaluateWith(res.config, res.error, [], res.source);
    expect(r.verdict).toBe("REFUSED");
    const joined = r.reasons.join(" ");
    expect(joined).toContain("protected_paths_config_missing_hint:fleet_member:workspace_root_ssot_missing");
    expect(joined).toContain("restore the workspace-root docs/protected-paths.json");
    expect(joined).not.toContain("standalone_checkout");
  });

  test("(c3) protectedConfigMissingDetails is silent for non-missing errors", () => {
    expect(protectedConfigMissingDetails("protected_paths_config_unreadable:/x:bad json", "project")).toEqual([]);
    expect(protectedConfigMissingDetails("protected_path_config_unreadable", "project")).toEqual([]);
    expect(protectedConfigMissingDetails("protected_paths_config_missing:/x", "override").join(" ")).toContain(
      "explicit_override:file_missing",
    );
  });

  test("(d) --protected-paths override is honoured, and an unreadable override refuses", () => {
    const d = temp();
    const override = join(d, "override-policy.json");
    writeFileSync(override, JSON.stringify({ protectedPaths: ["CONSTITUTION.md"] }));
    const res = resolveProtectedPathsConfig(d, { override });
    expect(res.source).toBe("override");
    expect(res.path).toBe(override);
    expect(res.config?.protectedPaths).toEqual(["CONSTITUTION.md"]);
    expect(evaluateWith(res.config, res.error, ["CONSTITUTION.md"]).reasons).toContain(
      "protected_path:CONSTITUTION.md",
    );

    const missing = join(d, "does-not-exist.json");
    const bad = resolveProtectedPathsConfig(d, { override: missing });
    expect(bad.config).toBeNull();
    expect(bad.error).toStartWith("protected_paths_config_missing");
    expect(bad.error).toContain(missing);
    const refused = evaluateWith(bad.config, bad.error, [], bad.source);
    expect(refused.verdict).toBe("REFUSED");
    expect(refused.reasons.join(" ")).toContain(missing);
    expect(refused.reasons.join(" ")).toContain("protected_paths_config_missing_hint:explicit_override:file_missing");
    expect(refused.reasons.join(" ")).toContain("--protected-paths <path>");

    const unparseable = join(d, "broken.json");
    writeFileSync(unparseable, "{ not json");
    const broken = resolveProtectedPathsConfig(d, { override: unparseable });
    expect(broken.config).toBeNull();
    expect(broken.error).toStartWith("protected_paths_config_unreadable");
    expect(broken.error).toContain(unparseable);
  });

  test("(e) the root file wins over a laxer project-local file for a Projects/* member", () => {
    const { root, project } = workspace(["CONSTITUTION.md"], []);
    const res = resolveProtectedPathsConfig(project, { workspaceRoot: root });
    expect(res.source).toBe("root");
    expect(res.config?.protectedPaths).toEqual(["CONSTITUTION.md"]);
    const r = evaluateWith(res.config, res.error, ["CONSTITUTION.md"]);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:CONSTITUTION.md");
  });

  test("a Projects/* member never falls back to the project copy when the root file is missing", () => {
    const { project } = workspace(null, []);
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("root");
    expect(res.config).toBeNull();
    expect(res.error).toContain(join(project, "..", "..", "docs", "protected-paths.json"));
  });
});

describe("protected-path config root fallback (v1.6.0, T-20261209-014)", () => {
  const success: CheckRun = { id: 1, name: "t", status: "completed", conclusion: "success" };
  const base = {
    wall: null,
    allowedAuthors: ["5throck"],
    cap: 16,
    wallCount: 0,
    accountScopeConfirmed: false,
  };

  /**
   * A workspace root with the L0 marker and an optional root SSOT, plus a fleet
   * checkout nested under it that is NOT a literal `Projects/<name>` directory
   * (the shape that hit `protected_paths_config_missing` in the field).
   */
  function workspace(policy: string[] | null, projectLocal: string | null): { root: string; project: string } {
    const root = temp();
    writeFileSync(join(root, "CONSTITUTION.md"), "# fixture workspace root marker\n");
    if (policy !== null) {
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths: policy }));
    }
    const project = join(root, "worktrees", "co-fixture");
    mkdirSync(project, { recursive: true });
    if (projectLocal !== null) {
      mkdirSync(join(project, "docs"), { recursive: true });
      writeFileSync(join(project, "docs", "protected-paths.json"), projectLocal);
    }
    return { root, project };
  }

  function evaluateWith(
    config: ProtectedPathsConfig | null,
    configError: string | undefined,
    source: "override" | "root" | "project",
    configAttempted?: string[],
  ) {
    return evaluate({
      ...base,
      pr: pr({ files: [{ path: "memory/MEMORY.md" }] }),
      checkRuns: [success],
      protected: { config, configError, source, diff: null, headRefName: "pr/test", configAttempted },
    });
  }

  test("(f) a checkout with no project floor falls back to the workspace-root SSOT instead of refusing", () => {
    const { root, project } = workspace(["CONSTITUTION.md", "memory/**"], null);
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("root");
    expect(res.path).toBe(join(root, "docs", "protected-paths.json"));
    expect(res.config?.protectedPaths).toEqual(["CONSTITUTION.md", "memory/**"]);
    const r = evaluateWith(res.config, res.error, res.source, res.attempted);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path:memory/**");
    expect(r.reasons).not.toContain("protected_path_config_unreadable");
  });

  test("(g) both files absent still fails closed, naming every attempted path", () => {
    const { root, project } = workspace(null, null);
    const res = resolveProtectedPathsConfig(project);
    expect(res.config).toBeNull();
    expect(res.source).toBe("project");
    const projectFile = join(project, "docs", "protected-paths.json");
    const rootFile = join(root, "docs", "protected-paths.json");
    expect(res.error).toStartWith("protected_paths_config_missing");
    expect(res.error).toContain(projectFile);
    expect(res.error).toContain(rootFile);
    expect(res.attempted).toEqual([projectFile, rootFile]);
    const r = evaluateWith(res.config, res.error, res.source, res.attempted);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path_config_unreadable");
    const joined = r.reasons.join(" ");
    expect(joined).toContain(`protected_paths_config_attempted:${projectFile}`);
    expect(joined).toContain(`protected_paths_config_attempted:${rootFile}`);
  });

  test("(h) an existing project-local config takes precedence over the root fallback", () => {
    const { project } = workspace(["memory/**"], JSON.stringify({ protectedPaths: ["AGENTS.md"] }));
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("project");
    expect(res.path).toBe(join(project, "docs", "protected-paths.json"));
    expect(res.config?.protectedPaths).toEqual(["AGENTS.md"]);
    const r = evaluateWith(res.config, res.error, res.source, res.attempted);
    // The project floor is the one enforced: a root-only glob does not refuse.
    expect(r.reasons).not.toContain("protected_path:memory/**");
    expect(evaluateWith(POLICY, undefined, "root").reasons).toContain("protected_path:memory/**");
  });

  test("(i) an unreadable project-local config still refuses instead of yielding to the root", () => {
    const { project } = workspace(["memory/**"], "{ not json");
    const res = resolveProtectedPathsConfig(project);
    expect(res.source).toBe("project");
    expect(res.path).toBe(join(project, "docs", "protected-paths.json"));
    expect(res.config).toBeNull();
    expect(res.error).toStartWith("protected_paths_config_unreadable");
    expect(res.error).not.toContain("protected_paths_config_missing");
  });

  test("(j) a truly standalone checkout has no fallback and keeps the documented refusal", () => {
    const d = standaloneTemp();
    const res = resolveProtectedPathsConfig(d);
    expect(res.source).toBe("project");
    expect(res.config).toBeNull();
    expect(res.attempted).toEqual([join(d, "docs", "protected-paths.json")]);
    expect(res.error).toStartWith("protected_paths_config_missing");
  });
});

describe("CLI fixtures", () => {
  function writePolicy(dir: string, protectedPaths: string[] = []): void {
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths }));
  }

  function initCheckout(dir: string): void {
    writeFileSync(join(dir, ".gitignore"), "*.json\n.pipeline-state/\n");
    for (const args of [["init", "-q"], ["add", "."], ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture"]]) {
      const result = Bun.spawnSync(["git", "-C", dir, ...args], { stdout: "pipe", stderr: "pipe" });
      if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    }
    const sha = Bun.spawnSync(["git", "-C", dir, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    writeFileSync(join(dir, "pr.json"), JSON.stringify(pr({ headRefOid: sha })));
  }

  function fixtureDir(batteryExit: number): string {
    const d = temp();
    const policy = d;
    mkdirSync(join(policy, "scripts"), { recursive: true });
    writeFileSync(join(policy, "scripts", "battery.ts"), `process.exit(${batteryExit});\n`);
    writePolicy(policy);
    writeFileSync(join(policy, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(policy, "checks.json"), JSON.stringify({ check_runs: [] }));
    writeFileSync(join(policy, "runs.json"), JSON.stringify({ workflow_runs: wallRuns }));
    writeFileSync(join(policy, "jobs.json"), JSON.stringify(wallJobs));
    writeFileSync(join(policy, "annotations.json"), JSON.stringify([billingAnnotation]));
    initCheckout(policy);
    return policy;
  }

  function cli(dir: string, extra: string[] = []): { code: number; json: Record<string, unknown> } {
    const proc = Bun.spawnSync(
      [
        process.execPath, SCRIPT, "--repo", "5throck/repo", "--pr", "42",
        "--project", dir,
        "--pr-json", join(dir, "pr.json"),
        "--check-runs-json", join(dir, "checks.json"),
        "--workflow-runs-json", join(dir, "runs.json"),
        "--jobs-json", join(dir, "jobs.json"),
        "--annotations-json", join(dir, "annotations.json"),
        "--allow-author", "5throck",
        "--json",
        ...extra,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const out = `${proc.stdout?.toString() ?? ""}${proc.stderr?.toString() ?? ""}`;
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(proc.stdout?.toString() ?? "{}");
    } catch {
      json = { raw: out };
    }
    return { code: proc.exitCode ?? 1, json };
  }

  test("green fixture exits 0", () => {
    const d = temp();
    writePolicy(d);
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const r = cli(d);
    expect(r.code).toBe(0);
    expect(r.json.verdict).toBe("GREEN");
  });

  test("a missing protected-paths config refuses even on green checks (fail-closed)", () => {
    const d = standaloneTemp();
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const r = cli(d);
    expect(r.code).toBe(1);
    expect(r.json.verdict).toBe("REFUSED");
    const reasons = (r.json.reasons as string[]).join(" ");
    expect(reasons).toContain("protected_path_config_unreadable");
    expect(reasons).toContain("protected_paths_config_missing_hint:standalone_checkout:no_project_floor");
    expect(reasons).toContain("--protected-paths <path>");
    expect(reasons).toContain("no merge under the billing wall");
  });

  test("a protected path refuses through the CLI with a typed reason", () => {
    const d = temp();
    writePolicy(d, ["CONSTITUTION.md", "memory/**"]);
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr({ files: [{ path: "CONSTITUTION.md" }] })));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const r = cli(d);
    expect(r.code).toBe(1);
    expect(r.json.verdict).toBe("REFUSED");
    expect((r.json.reasons as string[]).join(" ")).toContain("protected_path:CONSTITUTION.md");
  });

  test("a standalone checkout under the billing wall merges once --protected-paths supplies a floor", () => {
    // T-20261207-021: the standalone refusal is the contract; the escape makes
    // the billing-wall fallback usable again.
    const d = standaloneTemp();
    mkdirSync(join(d, "scripts"), { recursive: true });
    writeFileSync(join(d, "scripts", "battery.ts"), "process.exit(0);\n");
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: wallRuns }));
    writeFileSync(join(d, "jobs.json"), JSON.stringify(wallJobs));
    writeFileSync(join(d, "annotations.json"), JSON.stringify([billingAnnotation]));
    initCheckout(d);
    // No docs/protected-paths.json: the standalone shape.
    const refused = cli(d, ["--account-scope-confirmed"]);
    expect(refused.code).toBe(1);
    expect(refused.json.verdict).toBe("REFUSED");
    expect((refused.json.reasons as string[]).join(" ")).toContain(
      "protected_paths_config_missing_hint:standalone_checkout:no_project_floor",
    );

    const override = join(d, "floor.json");
    writeFileSync(override, JSON.stringify({ protectedPaths: [] }));
    const allowed = cli(d, ["--account-scope-confirmed", "--protected-paths", override]);
    if (allowed.code !== 0) throw new Error(`Gate unexpectedly refused: ${JSON.stringify(allowed.json)}`);
    expect(allowed.code).toBe(0);
    expect(allowed.json.verdict).toBe("BILLING_WALL");
  });

  test("--protected-paths overrides the local config; an unreadable override refuses naming the path", () => {
    const d = temp();
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr({ files: [{ path: "CONSTITUTION.md" }] })));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const override = join(d, "override-policy.json");
    writeFileSync(override, JSON.stringify({ protectedPaths: ["CONSTITUTION.md"] }));
    const ok = cli(d, ["--protected-paths", override]);
    expect(ok.code).toBe(1);
    expect(ok.json.verdict).toBe("REFUSED");
    expect((ok.json.reasons as string[]).join(" ")).toContain("protected_path:CONSTITUTION.md");

    const missing = join(d, "missing-policy.json");
    const bad = cli(d, ["--protected-paths", missing]);
    expect(bad.code).toBe(1);
    expect(bad.json.verdict).toBe("REFUSED");
    const reasons = (bad.json.reasons as string[]).join(" ");
    expect(reasons).toContain("protected_path_config_unreadable");
    expect(reasons).toContain(missing);
  });

  test("refuses a PR head mismatch and dirty checkouts before battery", () => {
    const d = fixtureDir(0);
    const mismatch = verifyBatteryCheckout(d, "0".repeat(40));
    expect(mismatch).toBe("head_mismatch");
    const sha = Bun.spawnSync(["git", "-C", d, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    expect(verifyBatteryCheckout(d, sha)).toBeNull();
    expect(verifyBatteryCheckout(join(d, "scripts"), sha)).toBe("not_worktree_root");
    writeFileSync(join(d, "untracked.txt"), "dirty");
    expect(verifyBatteryCheckout(d, sha)).toBe("worktree_dirty");
    const r = cli(d, ["--account-scope-confirmed"]);
    expect(r.code).toBe(1);
    expect((r.json.reasons as string[]).join(" ")).toContain("battery_checkout:worktree_dirty");
  });

  test("rejects tracked edits and inherited repository redirection", () => {
    const d = fixtureDir(0);
    const sha = Bun.spawnSync(["git", "-C", d, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    const old = process.env.GIT_DIR;
    process.env.GIT_DIR = "/definitely/not/a/git/directory";
    try { expect(verifyBatteryCheckout(d, sha)).toBeNull(); }
    finally { if (old === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = old; }
    writeFileSync(join(d, "scripts", "battery.ts"), "process.exit(2);\n");
    expect(verifyBatteryCheckout(d, sha)).toBe("worktree_dirty");
  });

  test("refuses an ignored untracked battery", () => {
    const d = fixtureDir(0);
    expect(Bun.spawnSync(["git", "-C", d, "rm", "--cached", "scripts/battery.ts"]).exitCode).toBe(0);
    writeFileSync(join(d, ".gitignore"), "*.json\n.pipeline-state/\nscripts/battery.ts\n");
    expect(Bun.spawnSync(["git", "-C", d, "add", ".gitignore"]).exitCode).toBe(0);
    expect(Bun.spawnSync(["git", "-C", d, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "remove battery"]).exitCode).toBe(0);
    const sha = Bun.spawnSync(["git", "-C", d, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    expect(verifyBatteryCheckout(d, sha)).toBe("battery_untracked");
  });

  test("refuses index flags that can hide changes", () => {
    const d = fixtureDir(0);
    const sha = Bun.spawnSync(["git", "-C", d, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    for (const flag of ["--assume-unchanged", "--skip-worktree"]) {
      expect(Bun.spawnSync(["git", "-C", d, "update-index", flag, "scripts/battery.ts"]).exitCode).toBe(0);
      expect(verifyBatteryCheckout(d, sha)).toBe("index_flags_present");
      const clear = flag === "--assume-unchanged" ? "--no-assume-unchanged" : "--no-skip-worktree";
      expect(Bun.spawnSync(["git", "-C", d, "update-index", clear, "scripts/battery.ts"]).exitCode).toBe(0);
    }
  });

  test("refuses when a battery changes its checkout", () => {
    const d = fixtureDir(0);
    writeFileSync(join(d, "scripts", "battery.ts"), 'require("node:fs").writeFileSync("introduced.txt", "x");\n');
    const add = Bun.spawnSync(["git", "-C", d, "add", "scripts/battery.ts"]);
    expect(add.exitCode).toBe(0);
    const commit = Bun.spawnSync(["git", "-C", d, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "battery change"]);
    expect(commit.exitCode).toBe(0);
    const sha = Bun.spawnSync(["git", "-C", d, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr({ headRefOid: sha })));
    const r = cli(d, ["--account-scope-confirmed"]);
    expect(r.code).toBe(1);
    expect((r.json.reasons as string[]).join(" ")).toContain("battery_checkout:worktree_dirty");
  });

  test("billing wall with a passing battery exits 0 and is marked unverified", () => {
    const d = fixtureDir(0);
    const r = cli(d, ["--account-scope-confirmed"]);
    expect(r.code).toBe(0);
    expect(r.json.verdict).toBe("BILLING_WALL");
    expect(r.json.testIntegrity).toBe("unverified");
  });

  test("billing wall with a failing battery exits 1", () => {
    const d = fixtureDir(1);
    const r = cli(d, ["--account-scope-confirmed"]);
    expect(r.code).toBe(1);
    expect(r.json.verdict).toBe("REFUSED");
  });

  test("billing wall without account scope confirmation exits 1", () => {
    const d = fixtureDir(0);
    const r = cli(d);
    expect(r.code).toBe(1);
    expect(r.json.verdict).toBe("REFUSED");
  });
});
