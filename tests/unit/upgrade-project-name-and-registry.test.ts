// @version 1.1.0
/**
 * upgrade-project keeps one project name in a linked worktree
 * (design docs/designs/2026-12-25-upgrade-project-name-and-script-registry-design.md).
 * The registry-row cases of the same design live in
 * upgrade-project-registry-rows.test.ts: every case here runs the full engine,
 * and one file exceeded the per-file CI budget on windows-latest.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");
const VARIANT = "co-consult";
const NAME = "acme-demo";
const TITLE = `# ${NAME} — Project Context`;
const REGISTRY = "scripts/SCRIPTS.md";

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
  spawnSync("git", ["-C", dir, ...args], { env: gitCleanEnv(), encoding: "utf8" });

const read = (dir: string, rel: string) => readFileSync(join(dir, rel), "utf8");

function commit(dir: string): void {
  // A delivery installs the template hooks (core.hooksPath); they reject direct fixture commits.
  git(dir, "config", "--unset", "core.hooksPath");
  git(dir, "add", "-A");
  const r = git(dir, "commit", "-qm", "fixture", "--allow-empty");
  expect(r.status, r.stderr).toBe(0);
}

/** A committed project repository in a folder named `folder`, with an empty main script registry. */
function makeProject(folder: string): string {
  const parent = mkdtempSync(join(tmpdir(), "upgrade-name-"));
  tmpDirs.push(parent);
  const dir = join(parent, folder);
  mkdirSync(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  git(dir, "init", "-q");
  assertFixtureGitIdentity(dir);
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  const files = {
    ".claude/template-version.txt": `variant=${VARIANT}\nversion=0.0.0\ncountry=none\n`,
    [REGISTRY]: [
      "# Script Registry",
      "",
      "## Registry",
      "",
      "| Script | Source | Version | Status | Description | Depends | Layer | Notes |",
      "|--------|--------|---------|--------|-------------|---------|-------|-------|",
      "",
    ].join("\n"),
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  commit(dir);
  return dir;
}

function upgrade(dir: string): string {
  const r = spawnSync("bun", [upgradeScript, dir, "--variant", VARIANT, "--yes"], {
    encoding: "utf-8",
    timeout: 300000,
    env: { ...process.env, LC_ALL: "C", LANG: "C", LANGUAGE: "en" },
  });
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  expect(r.status, out.slice(-4000)).toBe(0);
  return out;
}

const title = (dir: string) => read(dir, "docs/context.md").split("\n").find((l) => l.startsWith("# "));
const manifestProject = (dir: string) => JSON.parse(read(dir, ".claude/last-upgrade-delivery.json")).project;

describe("upgrade project name", () => {
  test("a linked worktree with another folder name keeps the main checkout's name", () => {
    const dir = makeProject(NAME);
    upgrade(dir);
    expect(title(dir)).toBe(TITLE);
    commit(dir);

    const worktree = join(dirname(dir), "some-other-folder");
    const added = git(dir, "worktree", "add", "-q", "-b", "upgrade", worktree);
    expect(added.status, added.stderr).toBe(0);
    upgrade(worktree);
    expect(title(worktree)).toBe(TITLE);
    expect(manifestProject(worktree)).toBe(NAME);
  }, 900000);

  test("a wrong title that equals its delivered baseline is restored", () => {
    const wrong = makeProject("wrong-name");
    upgrade(wrong);
    expect(title(wrong)).toBe("# wrong-name — Project Context");
    commit(wrong);

    const dir = join(dirname(wrong), NAME);
    renameSync(wrong, dir);
    upgrade(dir);
    expect(title(dir)).toBe(TITLE);
  }, 900000);
});
