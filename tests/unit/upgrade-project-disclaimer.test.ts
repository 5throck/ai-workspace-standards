/**
 * upgrade-project's DISCLAIMER pass on a real project tree
 * (design docs/designs/2026-12-26-project-disclaimer-delivery-design.md).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { computeContentHash } from "../../scripts/verify-readme-sync.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
  spawnSync("git", ["-C", dir, ...args], { env: gitCleanEnv(), encoding: "utf8" });
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), "utf8");
const commit = (dir: string) => {
  // A delivery installs the template hooks in the fixture; they reject direct fixture commits.
  git(dir, "config", "--unset", "core.hooksPath");
  git(dir, "add", "-A");
  const r = git(dir, "commit", "-qm", "step");
  expect(r.status, `${r.stdout}\n${r.stderr}`.slice(-3000)).toBe(0);
};

const EN = "# Fixture\n\nProject text.\n";
const KO = "# 픽스처\n\n프로젝트 본문.\n";

/** A committed project whose README pair carries a valid hash pair. */
function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "upgrade-disclaimer-"));
  tmpDirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  git(dir, "init", "-q");
  assertFixtureGitIdentity(dir);
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  const files: Record<string, string> = {
    ".claude/template-version.txt": "variant=co-develop\nversion=0.0.0\ncountry=none\n",
    "README.md": `---\ncontent_hash: x\n---\n${EN}`,
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  const hash = computeContentHash(join(dir, "README.md"));
  writeFileSync(join(dir, "README.md"), `---\ncontent_hash: ${hash}\n---\n${EN}`);
  writeFileSync(join(dir, "README_ko.md"), `---\ntranslated_from_hash: ${hash}\n---\n${KO}`);
  commit(dir);
  return dir;
}

function upgrade(dir: string, ...flags: string[]): string {
  const r = spawnSync("bun", [upgradeScript, dir, "--variant", "co-develop", "--yes", ...flags], {
    encoding: "utf-8",
    timeout: 300000,
    env: { ...process.env, LC_ALL: "C", LANG: "C", LANGUAGE: "en" },
  });
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  expect(r.status, out.slice(-4000)).toBe(0);
  return out;
}

describe("upgrade-project DISCLAIMER pass", () => {
  test("dry run writes nothing; apply inserts and keeps the pair valid; rollback restores; a second run is silent", () => {
    const dir = makeProject();
    const before = [read(dir, "README.md"), read(dir, "README_ko.md")];

    expect(upgrade(dir, "--dry-run")).toContain("NEW    README.md  (inserted");
    expect([read(dir, "README.md"), read(dir, "README_ko.md")]).toEqual(before);

    upgrade(dir);
    expect(read(dir, "README.md")).toContain(EN);
    expect(read(dir, "README_ko.md")).toContain(KO);
    for (const rel of ["README.md", "README_ko.md"]) {
      expect(read(dir, rel).match(/COMMON-DISCLAIMER:START/g)).toHaveLength(1);
    }
    const hash = computeContentHash(join(dir, "README.md"));
    expect(read(dir, "README.md")).toContain(`content_hash: ${hash}`);
    expect(read(dir, "README_ko.md")).toContain(`translated_from_hash: ${hash}`);

    upgrade(dir, "--rollback");
    expect([read(dir, "README.md"), read(dir, "README_ko.md")]).toEqual(before);

    upgrade(dir);
    // The README check the commit hook runs accepts the delivered, staged pair.
    git(dir, "add", "README.md", "README_ko.md");
    const check = spawnSync("bun", [join(workspaceRoot, "scripts", "verify-readme-sync.ts"), "--pre-commit"], {
      cwd: dir,
      encoding: "utf-8",
      env: gitCleanEnv(),
    });
    expect(check.status, `${check.stdout}\n${check.stderr}`).toBe(0);
    expect(check.stdout).toContain("Staged READMEs are synchronized");
    commit(dir);
    const delivered = [read(dir, "README.md"), read(dir, "README_ko.md")];
    expect(upgrade(dir)).toContain("SKIP   README.md  (current");
    expect([read(dir, "README.md"), read(dir, "README_ko.md")]).toEqual(delivered);
  }, 600000);
});
