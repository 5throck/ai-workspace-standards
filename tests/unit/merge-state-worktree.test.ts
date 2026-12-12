import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessMergeConclusion, getMergeHeadState } from "../../scripts/helpers/merge-state.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const scratch: string[] = [];
afterEach(() => {
  for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true });
});
function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { env: gitCleanEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function fixture(): { repo: string; linked: string } {
  const tmp = mkdtempSync(join(tmpdir(), "merge state fixture "));
  scratch.push(tmp);
  const repo = join(tmp, "repo");
  const linked = join(tmp, "linked checkout");
  mkdirSync(repo);
  assertCallerEnvSafeForGitFixtures(repo);
  git(repo, "init", "-q", "-b", "main");
  assertFixtureGitIdentity(repo);
  git(repo, "config", "user.name", "Fixture");
  git(repo, "config", "user.email", "fixture@example.invalid");
  writeFileSync(join(repo, "file.txt"), "base\n");
  git(repo, "add", "file.txt");
  git(repo, "commit", "-qm", "base");
  git(repo, "worktree", "add", "-qb", "feature", linked);
  writeFileSync(join(linked, "file.txt"), "feature\n");
  git(linked, "add", "file.txt");
  git(linked, "commit", "-qm", "feature");
  writeFileSync(join(repo, "file.txt"), "main\n");
  git(repo, "add", "file.txt");
  git(repo, "commit", "-qm", "main");
  return { repo, linked };
}

describe("Git merge state across checkout shapes", () => {
  test("detects an active merge in a linked worktree, before and after resolution", () => {
    const { repo, linked } = fixture();
    expect(getMergeHeadState(repo).state).toBe("none");
    expect(getMergeHeadState(linked).state).toBe("none");
    try { git(linked, "merge", "main"); } catch { /* expected conflict */ }
    const head = getMergeHeadState(linked);
    expect(head.state).toBe("active");
    expect(assessMergeConclusion(head, false)).toEqual({ allowed: false, reason: "flag_required" });
    expect(assessMergeConclusion(head, true, { exitCode: 1, output: "" })).toEqual({ allowed: false, reason: "probe_failed" });
    const conflicts = git(linked, "diff", "--name-only", "--diff-filter=U");
    expect(assessMergeConclusion(head, true, { exitCode: 0, output: conflicts })).toEqual({ allowed: false, reason: "unresolved", paths: ["file.txt"] });
    writeFileSync(join(linked, "file.txt"), "resolved\n");
    git(linked, "add", "file.txt");
    expect(getMergeHeadState(linked).state).toBe("active");
    const resolved = git(linked, "diff", "--name-only", "--diff-filter=U");
    expect(assessMergeConclusion(head, true, { exitCode: 0, output: resolved })).toEqual({ allowed: true, active: true });
    git(linked, "merge", "--abort");
    expect(getMergeHeadState(linked).state).toBe("none");
  });
  test("detects an active merge in a regular checkout", () => {
    const { repo } = fixture();
    try { git(repo, "merge", "feature"); } catch { /* expected conflict */ }
    expect(getMergeHeadState(repo).state).toBe("active");
    git(repo, "merge", "--abort");
    expect(getMergeHeadState(repo).state).toBe("none");
  });
  test("does not inherit repository redirection and rejects a nonrepository", () => {
    const { linked } = fixture();
    const previous = process.env.GIT_DIR;
    process.env.GIT_DIR = join(linked, "not-a-repo");
    try { expect(getMergeHeadState(linked).state).toBe("none"); }
    finally { if (previous === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = previous; }
    expect(getMergeHeadState(tmpdir()).state).toBe("unknown");
    expect(assessMergeConclusion({ state: "unknown" }, true)).toEqual({ allowed: false, reason: "unknown" });
    const bare = join(linked, "bare.git");
    git(linked, "init", "--bare", bare);
    expect(getMergeHeadState(bare).state).toBe("unknown");
  });
});
