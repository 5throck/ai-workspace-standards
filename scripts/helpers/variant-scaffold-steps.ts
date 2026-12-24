// @version 1.0.0
// variant-scaffold-steps.ts — the steps a variant declares for a new project (VARIANT_SCAFFOLD_STEPS):
// install nested app dependencies, then rerun the generators whose inputs the scaffold changed.
// Design: docs/designs/2026-12-23-co-newbiz-variant-template-design.md §8.4.
//
// A failed step warns and continues. The post-scaffold audit is the gate.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { VARIANT_SCAFFOLD_STEPS, type VariantScaffoldSteps } from "../lib/variant-delivery.ts";

/** Runs `bun <args>` in `cwd` and reports success. */
export type BunRunner = (args: string[], cwd: string) => boolean;

const runBun: BunRunner = (args, cwd) => spawnSync(process.execPath, args, { stdio: "inherit", cwd }).status === 0;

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
  const { installDirs, generators } = table[variant];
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
