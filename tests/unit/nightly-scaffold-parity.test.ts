import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { renderGeminiToml } from "../../scripts/render-commands.ts";

const repo = resolve(import.meta.dir, "../..");

describe("variant Gemini commands", () => {
  test("variant commands have canonical rendered Gemini counterparts after template overlay", () => {
    let variantOnly = 0;
    for (const variant of readdirSync(join(repo, "templates")).filter((v) => v.startsWith("co-"))) {
      const base = join(repo, "templates", variant);
      const source = join(base, ".claude/commands");
      if (!existsSync(source)) continue;
      for (const name of readdirSync(source).filter((n) => n.endsWith(".md"))) {
        const content = readFileSync(join(source, name), "utf8");
        if (/^gemini-parity:\s*skip/m.test(content)) continue;
        const stem = name.slice(0, -3);
        const variantToml = join(base, ".gemini/commands", `${stem}.toml`);
        const commonToml = join(repo, "templates/common/.gemini/commands", `${stem}.toml`);
        expect(existsSync(variantToml) || existsSync(commonToml)).toBe(true);
        if (existsSync(variantToml) && !existsSync(commonToml)) {
          expect(readFileSync(variantToml, "utf8")).toBe(renderGeminiToml(stem, content));
          variantOnly++;
        }
      }
    }
    expect(variantOnly).toBeGreaterThan(0);
  });
});

describe("skill version hooks", () => {
  test("pre-commit hook accepts quoted version on a staged platform skill", () => {
    const root = mkdtempSync(join(tmpdir(), "pre-commit-skill-version-"));
    try {
      expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
      const folder = join(root, ".claude/skills/example");
      mkdirSync(folder, { recursive: true });
      mkdirSync(join(root, "scripts"), { recursive: true });
      writeFileSync(join(root, "scripts/audit.ts"), 'console.log("fixture audit passed");\n');
      writeFileSync(join(folder, "SKILL.md"), '---\nname: example\nversion: "1.2.0"\n---\n');
      expect(spawnSync("git", ["add", "--", ".claude/skills/example/SKILL.md"], { cwd: root }).status).toBe(0);
      const tokenPath = join(root, "sync-test-context");
      writeFileSync(tokenPath, "fixture");
      const env = { ...process.env, SYNC_ACTIVE: "1", DEV_SYNC_CONTEXT: "fixture", DEV_SYNC_CONTEXT_FILE: tokenPath };
      for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
      const result = spawnSync(process.execPath, [join(repo, "scripts/hooks/pre-commit.ts")], { cwd: root, encoding: "utf8", env, timeout: 30000 });
      if (result.status !== 0) console.error(result.stdout, result.stderr);
      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).not.toContain("missing 'version:");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("post-write hook accepts quoted and unquoted versions but warns on missing versions", () => {
    const root = mkdtempSync(join(tmpdir(), "skill-version-hook-"));
    try {
      const folder = join(root, ".gemini/skills/example");
      mkdirSync(folder, { recursive: true });
      const path = join(folder, "SKILL.md");
      for (const [line, shouldWarn] of [["version: 1.2.0", false], ['version: "1.2.0"', false], ["version: '1.2.0'", false], ["name: example", true]] as const) {
        writeFileSync(path, `---\n${line}\n---\n`);
        const result = spawnSync(process.execPath, [join(repo, "scripts/hooks/post-write-lifecycle-check.ts"), "--platform", "gemini"], {
          cwd: root, encoding: "utf8", input: JSON.stringify({ tool_input: { file_path: ".gemini/skills/example/SKILL.md" } }),
        });
        expect(result.status).toBe(0);
        expect(result.stdout.includes("missing 'version:")).toBe(shouldWarn);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
