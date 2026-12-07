/**
 * Country-scoped skill LIFECYCLE RECORD gating (T-20261207-020)
 * @version 1.0.0
 *
 * The skill directories of a registry-listed country-scoped skill are pruned for a
 * non-matching project country, but the per-skill lifecycle record
 * (docs/lifecycle/skills/<name>.md) rides a different delivery channel and used to
 * be ungated. This suite pins the shared decision (lib) and the scaffold-time
 * filesystem pass (helpers/prune-country-scoped-assets.ts):
 *
 *   (a) a region-neutral target receives no k-* record (six pruned, loud lines),
 *   (b) a KR target keeps all six,
 *   (c) a skill declared in variant.json skill_manifest.variant_specific keeps its
 *       record (and its skill) even without KR support,
 *   (d) a non-country-scoped record is unaffected in every case.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  countryScopedSkillRecordWithholding,
  loadCountryScopedSkills,
  skillLifecycleRecordRel,
  skillNameFromLifecycleRecordRel,
} from "../../scripts/lib/country-scoped-skill-records.ts";
import { PLATFORM_SKILL_BASES } from "../../scripts/lib/platforms.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const PRUNE_HELPER = join(workspaceRoot, "scripts", "helpers", "prune-country-scoped-assets.ts");
const REGISTRY = loadCountryScopedSkills();
const KR_SKILLS = Object.keys(REGISTRY);

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeTarget(): string {
  const dir = mkdtempSync(join(tmpdir(), "country-skill-records-"));
  tempDirs.push(dir);
  return dir;
}

/** Seed every KR skill (all mirrors) plus its lifecycle record, a neighbor record. */
function seed(target: string): void {
  for (const skill of KR_SKILLS) {
    for (const base of PLATFORM_SKILL_BASES) {
      mkdirSync(join(target, base, skill), { recursive: true });
      writeFileSync(join(target, base, skill, "SKILL.md"), `# ${skill}\n`, "utf-8");
    }
    mkdirSync(join(target, "docs", "lifecycle", "skills"), { recursive: true });
    writeFileSync(join(target, skillLifecycleRecordRel(skill)), `# ${skill} record\n`, "utf-8");
  }
  writeFileSync(join(target, "docs", "lifecycle", "skills", "sync.md"), "# sync record\n", "utf-8");
}

function runPrune(target: string, country: string): { status: number; out: string } {
  const result = spawnSync("bun", [PRUNE_HELPER, target, country], { encoding: "utf-8" });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

describe("countryScopedSkillRecordWithholding (shared decision)", () => {
  test("region-neutral withholds every KR record", () => {
    const withheld = countryScopedSkillRecordWithholding(REGISTRY, "none");
    expect(withheld.map((r) => r.skill).sort()).toEqual([...KR_SKILLS].sort());
    expect(withheld.every((r) => r.scopedCountry === "KR")).toBe(true);
    expect(withheld.map((r) => r.rel)).toEqual([...KR_SKILLS].map(skillLifecycleRecordRel));
  });

  test("matching country withholds nothing", () => {
    expect(countryScopedSkillRecordWithholding(REGISTRY, "KR")).toEqual([]);
  });

  test("a manifest-declared skill keeps its record even without support", () => {
    const withheld = countryScopedSkillRecordWithholding(REGISTRY, "none", new Set(["k-law"]));
    expect(withheld.some((r) => r.skill === "k-law")).toBe(false);
    expect(withheld.length).toBe(KR_SKILLS.length - 1);
  });

  test("record path parsing round-trips and rejects non-record paths", () => {
    expect(skillNameFromLifecycleRecordRel("docs/lifecycle/skills/k-law.md")).toBe("k-law");
    expect(skillNameFromLifecycleRecordRel("docs/lifecycle/skills/nested/k-law.md")).toBeNull();
    expect(skillNameFromLifecycleRecordRel("docs/lifecycle/agents/automation-engineer.md")).toBeNull();
    expect(skillNameFromLifecycleRecordRel("docs/lifecycle/skills/k-law.txt")).toBeNull();
    expect(skillLifecycleRecordRel("k-law")).toBe("docs/lifecycle/skills/k-law.md");
  });
});

describe("scaffold prune (prune-country-scoped-assets.ts v0.7.0)", () => {
  test("(a) region-neutral target receives no k-* lifecycle record", () => {
    const target = makeTarget();
    seed(target);
    const { status, out } = runPrune(target, "none");
    expect(status).toBe(0);
    for (const skill of KR_SKILLS) {
      expect(existsSync(join(target, skillLifecycleRecordRel(skill)))).toBe(false);
      // Loudness: one line per pruned record naming the skill.
      expect(out).toContain(`Pruned KR-scoped skill lifecycle record: ${skillLifecycleRecordRel(skill)} (skill '${skill}')`);
    }
    // (d) neighbor untouched.
    expect(existsSync(join(target, "docs", "lifecycle", "skills", "sync.md"))).toBe(true);
  });

  test("(b) KR target keeps all six records", () => {
    const target = makeTarget();
    seed(target);
    const { status, out } = runPrune(target, "KR");
    expect(status).toBe(0);
    for (const skill of KR_SKILLS) {
      expect(existsSync(join(target, skillLifecycleRecordRel(skill)))).toBe(true);
    }
    expect(out).not.toContain("skill lifecycle record");
    expect(existsSync(join(target, "docs", "lifecycle", "skills", "sync.md"))).toBe(true);
  });

  test("(c) manifest-declared k-law keeps its record and skill without KR support", () => {
    const target = makeTarget();
    seed(target);
    writeFileSync(
      join(target, "variant.json"),
      JSON.stringify({ name: "fixture", skill_manifest: { variant_specific: [{ name: "k-law" }] } }, null, 2),
      "utf-8",
    );
    const { status, out } = runPrune(target, "none");
    expect(status).toBe(0);
    expect(existsSync(join(target, skillLifecycleRecordRel("k-law")))).toBe(true);
    expect(existsSync(join(target, "skills", "k-law", "SKILL.md"))).toBe(true);
    expect(out).toContain("KEEP k-law/");
    // The other five still go.
    for (const skill of KR_SKILLS.filter((s) => s !== "k-law")) {
      expect(existsSync(join(target, skillLifecycleRecordRel(skill)))).toBe(false);
    }
    expect(existsSync(join(target, "docs", "lifecycle", "skills", "sync.md"))).toBe(true);
  });
});
