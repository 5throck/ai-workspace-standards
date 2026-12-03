import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { syncSkills } from "../../scripts/sync-skills.ts";
import { variantSpecificSkillRequiresMirror } from "../../scripts/validate-templates.ts";

const root = resolve(import.meta.dir, "../../templates/co-safety");
const platforms = [".claude", ".gemini", ".agents", ".codex", ".hermes"];

describe("co-safety platform exclusion", () => {
  test("WS-03 exempts only canonical skills with explicit valid exclusion flags", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws03-flags-"));
    try {
      const file = join(dir, "SKILL.md");
      expect(variantSpecificSkillRequiresMirror(file)).toBe(true);
      for (const [content, expected] of [
        ["---\nmirror: false\n---\n", false],
        ["---\nsecurity-gate: true\n---\n", false],
        ["---\nmirror: true\n---\nmirror: false\n", true],
        ["---\nname: ordinary\n---\nmirror: false\n", true],
        ["---\nmirror: 'false'\n---\n", true],
      ] as const) {
        writeFileSync(file, content);
        expect(variantSpecificSkillRequiresMirror(file)).toBe(expected);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("flagged canonical skills are retained but excluded from platform discovery", () => {
    const names = readdirSync(join(root, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => {
        const file = join(root, "skills", name, "SKILL.md");
        return existsSync(file) && /^(?:mirror:\s*false|security-gate:\s*true)\b/m.test(readFileSync(file, "utf8"));
      });
    for (const name of ["compliance-gap", "risk-assessment", "evidence-collection-hot-work-permit", "permit-to-work", "emergency-response"]) {
      expect(names).toContain(name);
    }
    for (const name of names) {
      for (const platform of platforms) expect(existsSync(join(root, platform, "skills", name))).toBe(false);
    }
  });

  test("sync does not recreate a flagged skill in fresh mirrors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "co-safety-mirrors-"));
    try {
      const ssotSkills = join(dir, "skills");
      const skill = join(ssotSkills, "permit-to-work");
      mkdirSync(skill, { recursive: true });
      writeFileSync(join(skill, "SKILL.md"), readFileSync(join(root, "skills/permit-to-work/SKILL.md")));
      const dirs = { ssotSkills, claudeSkills: join(dir, ".claude/skills"), geminiSkills: join(dir, ".gemini/skills"), agentsSkills: join(dir, ".agents/skills"), codexSkills: join(dir, ".codex/skills"), hermesSkills: join(dir, ".hermes/skills") };
      for (const mirror of Object.values(dirs)) mkdirSync(mirror, { recursive: true });
      expect((await syncSkills(dirs)).errors).toEqual([]);
      for (const platform of platforms) expect(existsSync(join(dir, platform, "skills/permit-to-work"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
