#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-27, design docs/designs/2026-11-08-trail-fleet-standard-design.md):
//          after `trail upgrade` + root `trail init`, sync the tool-owned
//          `<!-- trail:start -->…<!-- trail:end -->` block from root AGENTS.md into
//          every template instruction file that carries one, and mirror the
//          `.trail/{hook.cjs,README.md,.gitignore}` skeleton into templates/common/.trail/.
//          Fleet receives the template blocks/hooks through upgrade-project v1.153.3
//          at the next upgrade wave (refreshDeliveredTrailBlock + unmodified skeleton refresh).
//
// Usage: bun scripts/sync-trail-blocks.ts [--check]
// Exit:  0 in sync (or written); 1 drift with --check; 2 setup error.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compareTrailBlock, extractTrailBlock } from "./lib/trail-block-parity.ts";

const ROOT = resolve(import.meta.dir, "..");
const CHECK = process.argv.includes("--check");
const INSTRUCTION_NAMES = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "CODEX.md",
  "HERMES.md",
  "copilot-instructions.md",
]);
const TRAIL_FILES = [".trail/hook.cjs", ".trail/README.md", ".trail/.gitignore"] as const;

function fail(msg: string): never {
  console.error(`sync-trail-blocks: ${msg}`);
  process.exit(2);
}

const rootAgents = join(ROOT, "AGENTS.md");
const rootContent = existsSync(rootAgents) ? readFileSync(rootAgents, "utf8") : "";
const rootBlockRaw = extractTrailBlock(rootContent);
if (rootBlockRaw === null) fail("root AGENTS.md carries no trail marker block — run trail init first");
const rootBlock: string = rootBlockRaw;

const changed: string[] = [];

function walkTemplates(dir: string, depth = 0): void {
  if (depth > 6) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTemplates(abs, depth + 1);
      continue;
    }
    if (!INSTRUCTION_NAMES.has(entry.name)) continue;
    const content = readFileSync(abs, "utf8");
    if (!content.includes("<!-- trail:start -->")) continue;
    const comparison = compareTrailBlock(rootBlock, content);
    if (comparison === "missing") continue;
    if (comparison === "duplicate") fail(`${abs} carries multiple trail blocks`);
    if (comparison === "mismatch") {
      const projectBlock = extractTrailBlock(content);
      if (!projectBlock) continue;
      const updated = content.split(projectBlock).join(rootBlock);
      changed.push(`${abs.slice(ROOT.length + 1)} (trail block)`);
      if (!CHECK) writeFileSync(abs, updated, "utf8");
    }
  }
}

walkTemplates(join(ROOT, "templates"));

const templateTrailDir = join(ROOT, "templates", "common", ".trail");
for (const rel of TRAIL_FILES) {
  const src = join(ROOT, rel);
  const dst = join(templateTrailDir, rel.slice(".trail/".length));
  if (!existsSync(src)) fail(`root ${rel} is missing`);
  const srcText = readFileSync(src, "utf8");
  const dstText = existsSync(dst) ? readFileSync(dst, "utf8") : null;
  if (dstText !== srcText) {
    changed.push(`templates/common/${rel}`);
    if (!CHECK) writeFileSync(dst, srcText, "utf8");
  }
}

if (changed.length === 0) {
  console.log("sync-trail-blocks: templates are in sync with the root trail block and skeleton");
  process.exit(0);
}
for (const file of changed) console.log(`${CHECK ? "DRIFT" : "UPDATED"} ${file}`);
if (CHECK) {
  console.error(`sync-trail-blocks: ${changed.length} drift item(s) — run bun scripts/sync-trail-blocks.ts`);
  process.exit(1);
}
console.log(`sync-trail-blocks: updated ${changed.length} template file(s)`);
