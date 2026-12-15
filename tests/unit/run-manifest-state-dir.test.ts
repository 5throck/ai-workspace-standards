import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// T-20261214 canary hardening (spec docs/designs/2026-12-15-runner-canary-shared-state-design.md):
// run-manifest.ts v1.5.0 accepts a global --state-dir <absolute> so a runner in an isolated
// per-run worktree writes and reads the shared ledger directory instead of the worktree's
// relative .pipeline-state.

const SCRIPT = join(import.meta.dir, "..", "..", "scripts", "run-manifest.ts");

function run(cwd: string, args: string[]) {
  const res = Bun.spawnSync(["bun", SCRIPT, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { exit: res.exitCode, stdout: res.stdout.toString(), stderr: res.stderr.toString() };
}

describe("run-manifest --state-dir", () => {
  test("init writes the ledger in the shared dir, not the per-run worktree cwd", () => {
    const worktree = mkdtempSync(join(tmpdir(), "rm-worktree-"));
    const shared = mkdtempSync(join(tmpdir(), "rm-shared-"));
    try {
      const res = run(worktree, [
        "init",
        "--run",
        "canary-2026-12-15",
        "--repo",
        worktree,
        "--date",
        "2026-12-15",
        "--state-dir",
        shared,
      ]);
      expect(res.exit).toBe(0);
      expect(existsSync(join(shared, "run-manifest-2026-12-15.json"))).toBe(true);
      expect(existsSync(join(worktree, ".pipeline-state"))).toBe(false);
    } finally {
      rmSync(worktree, { recursive: true, force: true });
      rmSync(shared, { recursive: true, force: true });
    }
  });

  test("--state-dir supports the equals form and is stripped before subcommand parsing", () => {
    const worktree = mkdtempSync(join(tmpdir(), "rm-worktree-"));
    const shared = mkdtempSync(join(tmpdir(), "rm-shared-"));
    try {
      const res = run(worktree, [
        "--state-dir=" + shared,
        "init",
        "--run",
        "canary-2026-12-15",
        "--repo",
        worktree,
        "--date",
        "2026-12-15",
      ]);
      expect(res.exit).toBe(0);
      expect(readdirSync(shared)).toContain("run-manifest-2026-12-15.json");
    } finally {
      rmSync(worktree, { recursive: true, force: true });
      rmSync(shared, { recursive: true, force: true });
    }
  });

  test("relative or missing --state-dir fails closed with exit 1", () => {
    const worktree = mkdtempSync(join(tmpdir(), "rm-worktree-"));
    try {
      const relative = run(worktree, ["init", "--state-dir", ".pipeline-state"]);
      expect(relative.exit).toBe(1);
      expect(relative.stderr).toContain("--state-dir requires an absolute path");
      const missing = run(worktree, ["init", "--state-dir"]);
      expect(missing.exit).toBe(1);
      expect(missing.stderr).toContain("--state-dir requires an absolute path");
    } finally {
      rmSync(worktree, { recursive: true, force: true });
    }
  });
});
