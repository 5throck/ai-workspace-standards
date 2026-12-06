/**
 * merge-gate.ts v1.0.2 unit pins (design 2026-12-06-billing-fallback-merge-gate,
 * ADR-0105 Decision 3 re-authorization 2026-12-06; §Amendment 2026-12-06b pins
 * the needs-dependent skipped job shape and the gh 2.106.1 PR fetch contract).
 *
 * Pure classifiers are imported directly; the CLI is exercised through fixture
 * JSON so no network/gh access is required.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  applyRepositoryRefs,
  classifyCheckRuns,
  detectWall,
  evaluate,
  isBillingAnnotation,
  PR_VIEW_FIELDS,
  type Annotation,
  type CheckRun,
  type GhPr,
  type Job,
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
    author: { login: "5throck" },
    baseRepository: { owner: { login: "5throck" }, name: "repo" },
    headRepository: { owner: { login: "5throck" }, name: "repo" },
    commits: [],
    files: [],
    ...overrides,
  };
}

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

  test("v1.0.2: the live fleet shape — a skipped needs-dependent job (runner_id null, zero steps) does not hide the wall", () => {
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

  test("v1.0.2: an undefined runner_id on a zero-step job is also treated as never started", () => {
    const jobs: Record<string, Job[]> = {
      "10": [{ id: 100, name: "Unit Tests (os)", status: "skipped", steps: [] }],
    };
    expect(detectWall(wallRuns, jobs, [billingAnnotation])).not.toBeNull();
  });

  test("v1.0.2: a job with steps still voids the wall even when runner_id is null (fail-closed)", () => {
    const jobs: Record<string, Job[]> = {
      "11": [
        { id: 111, name: "Dependency Audit", runner_id: 0, status: "completed", conclusion: "failure", steps: [] },
        { id: 116, name: "Lint", runner_id: null as unknown as number, status: "completed", conclusion: "failure", steps: [{ name: "Set up job" }] },
      ],
    };
    const runs: WorkflowRun[] = [{ id: 11, name: "CI", status: "completed", conclusion: "failure" }];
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

  test("v1.0.2: the live 5-check fleet shape reaches BILLING_WALL (not checks_red)", () => {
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

  test("v1.0.2: a started-and-failed job inside the live shape still refuses", () => {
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

describe("PR object fetch (gh 2.106.1 contract)", () => {
  test("the gh pr view field list does not ask for repository refs it cannot return", () => {
    const fields = PR_VIEW_FIELDS.split(",");
    expect(fields).toContain("headRefOid");
    expect(fields).toContain("files");
    // gh 2.106.1: `baseRepository` → "Unknown JSON field" (exit 3); the
    // `headRepository` it returns has no `owner` block, so it is useless here too.
    expect(fields).not.toContain("baseRepository");
    expect(fields).not.toContain("headRepository");
  });

  test("applyRepositoryRefs fills both refs from the REST pull object", () => {
    const fromView: GhPr = {
      number: 289,
      state: "OPEN",
      isDraft: false,
      mergeable: "MERGEABLE",
      headRefOid: "b934440",
      author: { login: "5throck" },
      // exactly what `gh pr view --json headRepository` returns: no owner block
      headRepository: { name: "co-deck" } as unknown as GhPr["headRepository"],
    };
    const merged = applyRepositoryRefs(fromView, {
      base: { owner: { login: "5throck" }, name: "co-deck" },
      head: { owner: { login: "5throck" }, name: "co-deck" },
    });
    expect(merged.baseRepository?.owner?.login).toBe("5throck");
    expect(merged.headRepository?.owner?.login).toBe("5throck");
    // everything else on the PR object is preserved
    expect(merged.headRefOid).toBe("b934440");
    expect(merged.author?.login).toBe("5throck");
  });

  test("a fork PR is refused once the REST refs are merged in", () => {
    const fromView: GhPr = {
      number: 7,
      state: "OPEN",
      isDraft: false,
      mergeable: "MERGEABLE",
      headRefOid: "deadbee",
      author: { login: "5throck" },
    };
    const merged = applyRepositoryRefs(fromView, {
      base: { owner: { login: "5throck" }, name: "co-deck" },
      head: { owner: { login: "someone-else" }, name: "co-deck" },
    });
    const r = evaluate({
      pr: merged,
      wall: null,
      allowedAuthors: ["5throck"],
      cap: 16,
      wallCount: 0,
      accountScopeConfirmed: false,
      checkRuns: [{ id: 1, name: "t", status: "completed", conclusion: "success" }],
    });
    expect(r.reasons).toContain("fork_pr");
  });

  test("a deleted head repository (null) leaves the ref absent instead of throwing", () => {
    const merged = applyRepositoryRefs(
      { number: 8, state: "OPEN", headRefOid: "x", author: { login: "5throck" } },
      { base: { owner: { login: "5throck" }, name: "co-deck" }, head: null },
    );
    expect(merged.headRepository).toBeUndefined();
    expect(merged.baseRepository?.name).toBe("co-deck");
  });
});

describe("CLI fixtures", () => {
  function fixtureDir(batteryExit: number): string {
    const d = temp();
    const policy = d;
    mkdirSync(join(policy, "scripts"), { recursive: true });
    writeFileSync(join(policy, "scripts", "battery.ts"), `process.exit(${batteryExit});\n`);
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
    writeFileSync(join(d, "pr.json"), JSON.stringify(pr()));
    writeFileSync(join(d, "checks.json"), JSON.stringify({ check_runs: [{ id: 1, name: "t", status: "completed", conclusion: "success" }] }));
    writeFileSync(join(d, "runs.json"), JSON.stringify({ workflow_runs: [] }));
    writeFileSync(join(d, "jobs.json"), "{}");
    writeFileSync(join(d, "annotations.json"), "[]");
    const r = cli(d);
    expect(r.code).toBe(0);
    expect(r.json.verdict).toBe("GREEN");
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
