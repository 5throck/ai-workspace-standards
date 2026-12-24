// @version 1.0.1
// v1.0.1: compare printed paths with forward slashes (Windows prints backslashes).
// The English-only check accepts a variant template's listed Korean source material, and nothing else.
// Design: docs/designs/2026-12-23-co-newbiz-variant-template-design.md §8.3, §8.4.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { addProcedureKeys, runVariantScaffoldSteps } from "../../scripts/helpers/variant-scaffold-steps.ts";
import { scrubRelatesTo } from "../../scripts/lib/skill-relates-scrub.ts";
import { isVariantSourceMaterial } from "../../scripts/validate-md-language.ts";

const KOREAN = "name: 한국어 자료\n";
const ACCEPTED = [
  "templates/co-newbiz/checklists/a.yaml",
  "templates/co-newbiz/procedures/_shared/x/schema.yaml",
  "templates/co-newbiz/tests/fixtures/report-sample.ko.md",
];
const REJECTED = [
  "templates/co-newbiz/agents/pm.md",
  "templates/co-newbiz/skills/x/SKILL.md",
  "templates/co-newbiz/checklists/README.md",
  "templates/co-newbiz/docs/co-newbiz.context.md",
  "templates/co-newbiz/docs/guidelines/other.md",
  "templates/co-newbiz/scripts/co-newbiz/SCRIPTS.md",
  "templates/co-other/checklists/a.yaml",
  "templates/common/procedures/a.yaml",
  "docs/designs/a.md",
  "skills/x/SKILL.md",
];

describe("isVariantSourceMaterial", () => {
  test("accepts listed source material", () => {
    for (const file of ACCEPTED) expect([file, isVariantSourceMaterial(file)]).toEqual([file, true]);
  });
  test("rejects everything else", () => {
    for (const file of REJECTED) expect([file, isVariantSourceMaterial(file)]).toEqual([file, false]);
  });
});

describe("validate-md-language run", () => {
  let root = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "lang-source-material-"));
    for (const file of [
      "scripts/validate-md-language.ts",
      "scripts/lib/variant-delivery.ts",
      "scripts/lib/error-handling.ts",
      "docs/workspace-schema.json",
    ]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      copyFileSync(join(import.meta.dir, "..", "..", file), join(root, file));
    }
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const write = (file: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), KOREAN);
  };
  const check = () => spawnSync(process.execPath, ["scripts/validate-md-language.ts"], { cwd: root, encoding: "utf8" });

  test("passes on source material and fails on a Korean file outside it", () => {
    for (const file of ACCEPTED) write(file);
    expect(check().status).toBe(0);
    write("templates/co-newbiz/skills/x/SKILL.md");
    const result = check();
    expect(result.status).toBe(1);
    const printed = result.stdout.replaceAll("\\", "/");
    expect(printed).toContain("templates/co-newbiz/skills/x/SKILL.md");
    expect(printed).not.toContain("checklists/a.yaml");
  });
});

describe("runVariantScaffoldSteps", () => {
  const table = { "co-x": { installDirs: ["app"], generators: ["scripts/gen.ts", "scripts/absent.ts"], skillProcedureKeys: {} } };

  test("installs, then generates, and reports a missing script", () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-steps-"));
    try {
      mkdirSync(join(dir, "app"));
      mkdirSync(join(dir, "scripts"));
      writeFileSync(join(dir, "app", "package.json"), "{}");
      writeFileSync(join(dir, "scripts", "gen.ts"), "");
      const calls: string[] = [];
      const problems = runVariantScaffoldSteps(
        dir,
        "co-x",
        (args, cwd) => {
          calls.push(`${args.join(" ")} @ ${cwd === dir ? "." : "app"}`);
          return true;
        },
        table,
      );
      expect(calls).toEqual(["install --frozen-lockfile @ app", "scripts/gen.ts @ ."]);
      expect(problems).toEqual(["skipped, scripts/absent.ts is missing"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("does nothing for a variant without declared steps", () => {
    expect(runVariantScaffoldSteps("/nonexistent", "constructor", () => false, table)).toEqual([]);
  });
});

describe("addProcedureKeys", () => {
  const skill = "---\nname: s\nmetadata:\n  type: process\n---\n\nbody\n";

  test("adds the keys once", () => {
    const added = addProcedureKeys(skill, ["a-review", "b-review"]) ?? "";
    expect(added).toBe(
      "---\nname: s\nmetadata:\n  procedure_keys:\n    - a-review\n    - b-review\n  type: process\n---\n\nbody\n",
    );
    expect(addProcedureKeys(added, ["a-review", "b-review"])).toBe(added);
  });

  test("reports a skill without metadata", () => {
    expect(addProcedureKeys("---\nname: s\n---\n", ["a"])).toBeNull();
  });
});

describe("scrubRelatesTo", () => {
  test("removes entries for pruned skills only, and an emptied list", () => {
    const skill =
      "---\nrelates_to:\n  - skill: k-law\n    type: composes_with\n  - skill: kept\n    type: relates_to\n---\n- skill: k-law\n";
    expect(scrubRelatesTo(skill, ["k-law"])).toBe(
      "---\nrelates_to:\n  - skill: kept\n    type: relates_to\n---\n- skill: k-law\n",
    );
    expect(scrubRelatesTo(skill, ["k-law", "kept"])).toBe("---\n---\n- skill: k-law\n");
  });
});
