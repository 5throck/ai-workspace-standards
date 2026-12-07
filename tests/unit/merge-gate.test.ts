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
  detectWall,
  evaluate,
  evaluateProtectedPaths,
  globToRegExp,
  isBillingAnnotation,
  loadProtectedPaths,
  matchesProtectedGlob,
  parseUnifiedDiff,
  resolveProtectedPathsConfig,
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 0, ledger: "/tmp/x.jsonl" },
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
      battery: { exit: 1, ledger: "/tmp/x.jsonl" },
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
  ) {
    return evaluate({
      ...base,
      pr: pr({ files: files.map((path) => ({ path })) }),
      checkRuns: [success],
      protected: { config, configError, diff: null, headRefName: "pr/test" },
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

  test("(c) a missing config refuses with the attempted path named", () => {
    const d = temp();
    const res = resolveProtectedPathsConfig(d);
    const attempted = join(d, "docs", "protected-paths.json");
    expect(res.config).toBeNull();
    expect(res.error).toStartWith("protected_paths_config_missing");
    expect(res.error).toContain(attempted);
    const r = evaluateWith(res.config, res.error, []);
    expect(r.verdict).toBe("REFUSED");
    expect(r.reasons).toContain("protected_path_config_unreadable");
    expect(r.reasons.join(" ")).toContain(attempted);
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
    const refused = evaluateWith(bad.config, bad.error, []);
    expect(refused.verdict).toBe("REFUSED");
    expect(refused.reasons.join(" ")).toContain(missing);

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

describe("CLI fixtures", () => {
  function writePolicy(dir: string, protectedPaths: string[] = []): void {
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths }));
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
    const d = temp();
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const r = cli(d);
    expect(r.code).toBe(1);
    expect(r.json.verdict).toBe("REFUSED");
    expect((r.json.reasons as string[]).join(" ")).toContain("protected_path_config_unreadable");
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
