// @version 1.0.0
/**
 * upgrade-project delivers template text rendered the way new-project wrote it
 * (design docs/designs/2026-12-25-upgrade-delivery-placeholder-render-design.md):
 * no `<variant>` tokens come back into a project.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { applySubstitutions } from "../../scripts/helpers/substitute-placeholders.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");
const VARIANT = "co-develop";
const RELS = ["agents/pm.md", "docs/procedure-schema-spec.md"];
const TOKEN = /<variant-name>|`[^`\n]*<variant>[^`\n]*`/;

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
  spawnSync("git", ["-C", dir, ...args], { env: gitCleanEnv(), encoding: "utf8" });

/** A new project directory holding `files` (rel → text), committed in its own new repository. */
function makeProject(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "upgrade-placeholders-"));
  tmpDirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  git(dir, "init", "-q");
  assertFixtureGitIdentity(dir);
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  git(dir, "add", "-A");
  expect(git(dir, "commit", "-qm", "fixture").status).toBe(0);
  return dir;
}

const VERSION_FILE = ".claude/template-version.txt";
const versionText = `variant=${VARIANT}\nversion=0.0.0\ncountry=none\n`;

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

const read = (dir: string, rel: string) => readFileSync(join(dir, rel), "utf8");

describe("upgrade delivery renders scaffold placeholders", () => {
  test("delivered files carry the variant name, and a second upgrade leaves them as they are", () => {
    // The templates must still carry the tokens, or this test proves nothing.
    for (const rel of RELS) {
      const raw = readFileSync(join(workspaceRoot, "templates", "common", rel), "utf8");
      const rendered = applySubstitutions(raw, {
        projectName: "x",
        description: "",
        characteristics: "",
        variantName: VARIANT,
        countryDisplayName: "",
      });
      expect(rendered).toContain(VARIANT);
    }

    const dir = makeProject({ [VERSION_FILE]: versionText });
    upgrade(dir);
    const first = RELS.map((rel) => read(dir, rel));
    for (const text of first) expect(text).not.toMatch(TOKEN);
    expect(read(dir, "docs/procedure-schema-spec.md")).toContain(`templates/${VARIANT}/procedures/`);
    expect(read(dir, "agents/pm.md")).not.toContain("[Project Name]");

    // A second project that already holds the delivered text: no token comes back.
    const again = makeProject({
      [VERSION_FILE]: versionText,
      ...Object.fromEntries(RELS.map((rel, i) => [rel, first[i]])),
    });
    upgrade(again);
    for (const rel of RELS) expect(read(again, rel)).not.toMatch(TOKEN);
    // pm.md is not compared byte for byte: a project without one first receives the stub only.
    expect(read(again, RELS[1])).toBe(first[1]);
  }, 600000);
});
