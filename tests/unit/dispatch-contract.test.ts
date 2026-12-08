/**
 * @version 1.0.0
 * Contract tests for the dispatch CLIs (U-20261208-003):
 *  - a rejected `--pipeline` is named BEFORE any work, with the accepted shape
 *  - a valid invocation proceeds past validation
 *  - the serial executor limitation is a documented, named cause (not generic)
 * Design: docs/designs/2026-12-08-dispatch-cli-contract-design.md
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  EXECUTOR_LIMITATION,
  EXIT_NO_EXECUTOR,
  EXIT_USAGE,
  dispatchSerial,
} from "../../scripts/dispatch-serial.ts";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const DISPATCH = path.join(REPO_ROOT, "scripts/dispatch.ts");
const SERIAL = path.join(REPO_ROOT, "scripts/dispatch-serial.ts");
const FIXTURE_PIPELINE = "tests/fixtures/dispatch/sample-pipeline.ts";

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function run(script: string, args: string[], cwd = REPO_ROOT): RunResult {
  const res = spawnSync("bun", [script, ...args], { cwd, encoding: "utf-8" });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

describe("dispatch.ts — upfront --pipeline validation", () => {
  test("rejects an absolute path, naming the value and the accepted shape", () => {
    const res = run(DISPATCH, ["serial", "--pipeline", "/dev/null"]);
    expect(res.status).toBe(EXIT_USAGE);
    expect(res.stderr).toContain('"/dev/null"');
    expect(res.stderr).toContain("repository-relative");
    expect(res.stderr).toContain("Expected:");
    expect(res.stderr).toContain("--no-pipeline");
    expect(res.stderr).toContain("Exit code: 2");
    // No pipeline phase ran.
    expect(res.stdout).not.toContain("DRY RUN");
  });

  test("rejects a missing --pipeline value", () => {
    const res = run(DISPATCH, ["serial", "--pipeline"]);
    expect(res.status).toBe(EXIT_USAGE);
    expect(res.stderr).toContain("(missing value)");
    expect(res.stderr).toContain("--no-pipeline");
  });

  test("rejects a path that escapes the repository root", () => {
    const res = run(DISPATCH, ["serial", "--pipeline", "../outside.ts", "--dry-run"]);
    expect(res.status).toBe(EXIT_USAGE);
    expect(res.stderr).toContain('"../outside.ts"');
    expect(res.stderr).toContain("escapes the repository root");
  });

  test("rejects a missing file by name", () => {
    const res = run(DISPATCH, ["serial", "--pipeline", "scripts/no-such-pipeline.ts", "--dry-run"]);
    expect(res.status).toBe(EXIT_USAGE);
    expect(res.stderr).toContain('"scripts/no-such-pipeline.ts"');
    expect(res.stderr).toContain("file not found");
  });

  test("a valid invocation proceeds past validation (--no-pipeline)", () => {
    const res = run(DISPATCH, ["serial", "--dry-run", "--no-pipeline"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("DRY RUN");
    expect(res.stdout).toContain("Pipeline Results");
  });

  test("`--pipeline -` is the documented no-file form", () => {
    const res = run(DISPATCH, ["serial", "--dry-run", "--pipeline", "-"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("DRY RUN");
  });

  test("a valid pipeline file is loaded and its phases are planned", () => {
    const res = run(DISPATCH, ["serial", "--dry-run", "--pipeline", FIXTURE_PIPELINE]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("Fixture phase");
  });

  test("resolves the pipeline against the repository, not the caller's cwd", () => {
    const res = run(DISPATCH, ["serial", "--dry-run", "--pipeline", FIXTURE_PIPELINE], "/");
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("Fixture phase");
  });
});

describe("serial execution contract — documented, not a runtime surprise", () => {
  test("dispatch.ts serial without --dry-run exits 3 with the named cause", () => {
    const res = run(DISPATCH, ["serial", "--no-pipeline"]);
    expect(res.status).toBe(EXIT_NO_EXECUTOR);
    expect(res.stderr).toContain("cannot invoke the host Agent tool");
    expect(res.stderr).toContain("PM/orchestrator session");
    expect(res.stderr).toContain("Exit code: 3");
    // The generic caller-side message the ticket reported must never appear.
    expect(res.stderr).not.toContain("operator intervention required");
  });

  test("dispatch-serial.ts without --dry-run exits 3 with the same cause", () => {
    const res = run(SERIAL, []);
    expect(res.status).toBe(EXIT_NO_EXECUTOR);
    expect(res.stderr).toContain(EXECUTOR_LIMITATION);
    expect(res.stderr).toContain("PM/orchestrator session");
  });

  test("dispatch-serial.ts --help states the contract and the limitation", () => {
    const res = run(SERIAL, ["--help"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("EXECUTION CONTRACT");
    expect(res.stdout).toContain("CANNOT invoke the host");
    expect(res.stdout).toContain("no executor callback");
    expect(res.stdout).toContain("--no-pipeline");
    expect(res.stdout).toContain("EXIT CODES");
  });

  test("dispatch-serial.ts rejects a bad --pipeline with exit 2 and the shape", () => {
    const res = run(SERIAL, ["--pipeline", "/dev/null"]);
    expect(res.status).toBe(EXIT_USAGE);
    expect(res.stderr).toContain('"/dev/null"');
    expect(res.stderr).toContain("--no-pipeline");
  });

  test("dispatch-serial.ts --dry-run completes with the default pipeline", () => {
    const res = run(SERIAL, ["--dry-run", "--no-pipeline"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("DRY RUN");
  });

  test("programmatic dispatchSerial() returns the named cause per phase", async () => {
    const results = await dispatchSerial(
      [
        {
          description: "Programmatic probe",
          role: "automation-engineer",
          task: "Probe the executor contract",
        },
      ],
      {},
    );
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe("failed");
    expect(results[0].error).toBe(EXECUTOR_LIMITATION);
  });
});
