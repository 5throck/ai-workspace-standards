// @version 1.0.0
// variant-scaffold-steps.ts — the steps a variant declares for a new project (VARIANT_SCAFFOLD_STEPS):
// add the variant's procedure keys to common skills, install nested app dependencies, then rerun the
// generators whose inputs the scaffold changed.
// Design: docs/designs/2026-12-23-co-newbiz-variant-template-design.md §8.4.
//
// A failed step warns and continues. The post-scaffold audit is the gate.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLATFORM_SKILL_BASES } from "../lib/platforms.ts";
import { VARIANT_SCAFFOLD_STEPS, type VariantScaffoldSteps } from "../lib/variant-delivery.ts";

/** Runs `bun <args>` in `cwd` and reports success. */
export type BunRunner = (args: string[], cwd: string) => boolean;

const runBun: BunRunner = (args, cwd) => spawnSync(process.execPath, args, { stdio: "inherit", cwd }).status === 0;

/**
 * Adds `keys` to the frontmatter's metadata.procedure_keys. Returns the content unchanged when every
 * key is there, and null when the frontmatter has no `metadata:` block to add to.
 */
export function addProcedureKeys(content: string, keys: readonly string[]): string | null {
  const frontmatter = content.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0];
  if (!frontmatter) return null;
  const eol = frontmatter.includes("\r\n") ? "\r\n" : "\n";
  const lines = frontmatter.split(eol);
  const metadata = lines.findIndex((line) => /^metadata:\s*$/.test(line));
  if (metadata === -1) return null;
  const missing = keys.filter((key) => !lines.some((line) => line.trim() === `- ${key}`));
  if (missing.length === 0) return content;
  const existing = lines.findIndex((line, i) => i > metadata && /^ {2}procedure_keys:\s*$/.test(line));
  const items = missing.map((key) => `    - ${key}`);
  if (existing === -1) lines.splice(metadata + 1, 0, "  procedure_keys:", ...items);
  else lines.splice(existing + 1, 0, ...items);
  return lines.join(eol) + content.slice(frontmatter.length);
}

/** Returns one line per step that was skipped or failed. */
export function runVariantScaffoldSteps(
  projectDir: string,
  variant: string,
  run: BunRunner = runBun,
  table: Readonly<Record<string, VariantScaffoldSteps>> = VARIANT_SCAFFOLD_STEPS,
): string[] {
  if (!Object.hasOwn(table, variant)) return [];
  const problems: string[] = [];
  const step = (required: string, args: string[], cwd: string, retry: string): void => {
    if (!existsSync(join(projectDir, required))) problems.push(`skipped, ${required} is missing`);
    else if (!run(args, cwd)) problems.push(`failed, retry from the project root: ${retry}`);
  };
  const { installDirs, generators, skillProcedureKeys } = table[variant];
  for (const [skill, keys] of Object.entries(skillProcedureKeys)) {
    // A pruned skill (another country) is absent everywhere; that is not a problem.
    for (const base of PLATFORM_SKILL_BASES) {
      const file = join(projectDir, base, skill, "SKILL.md");
      if (!existsSync(file)) continue;
      const content = readFileSync(file, "utf8");
      const updated = addProcedureKeys(content, keys);
      if (updated === null) problems.push(`skipped, ${base}/${skill}/SKILL.md has no metadata block`);
      else if (updated !== content) writeFileSync(file, updated, "utf8");
    }
  }
  for (const dir of installDirs) {
    console.log(`\n📦 Installing ${dir} dependencies…`);
    step(`${dir}/package.json`, ["install", "--frozen-lockfile"], join(projectDir, dir), `cd ${dir} && bun install`);
  }
  for (const script of generators) {
    console.log(`\n🔁 Regenerating: bun ${script}`);
    step(script, [script], projectDir, `bun ${script}`);
  }
  for (const problem of problems) console.log(`  ⚠️  Variant scaffold step ${problem}`);
  return problems;
}
