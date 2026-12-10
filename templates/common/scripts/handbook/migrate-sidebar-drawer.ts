#!/usr/bin/env bun
// @version 1.0.0
// scripts/handbook/migrate-sidebar-drawer.ts
// Idempotent codemod for the mobile sidebar drawer (SIDEBAR-DRAWER v1).
//
// Every sidebar page (an HTML file containing `<div class="layout">`) must load
//   <script src="<prefix>assets/sidebar-toggle.js"></script>
// in <head>, directly after the handbook-components.css <link>, WITHOUT defer, so
// the `sidebar-js` marker class is set before first paint. This script inserts that
// line where it is missing. The prefix is depth-relative and posix-joined
// (`assets/` at the docs root, `../assets/` one level down, ...), computed the same
// way as extract-copycode.ts. Line endings (LF / CRLF) are preserved. Pages that
// already reference sidebar-toggle.js are left untouched; index pages (no
// `.layout`) are never touched. A second run changes 0 pages.
//
// Usage:
//   bun run scripts/handbook/migrate-sidebar-drawer.ts --docs-dir docs           # apply
//   bun run scripts/handbook/migrate-sidebar-drawer.ts --docs-dir docs --check   # report only, exit 1 if any page is missing the script
//
// Exit codes: 0 = clean / migrated, 1 = pages missing (--check) or pages that could not be migrated.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";

const SCRIPT_NAME = "sidebar-toggle.js";
// A sidebar page: a <div> whose class list contains the `layout` token (escaped
// markup inside code samples starts with &lt; and is never matched).
const LAYOUT_RE = /<div\b[^>]*\bclass="(?:[^"]*\s)?layout(?:\s[^"]*)?"/;
// The components CSS link line (any attribute order, single line).
const CSS_LINK_RE = /^([ \t]*)<link\b[^>\n]*handbook-components\.css[^>\n]*>/m;

export interface MigrationResult {
  /** Pages that gained the script line (or would, in check mode). */
  changed: string[];
  /** Sidebar pages that already reference the script. */
  alreadyOk: string[];
  /** Sidebar pages that need the line but have no components CSS <link> to anchor on. */
  unplaceable: string[];
}

function findHtmlFiles(dir: string): string[] {
  const out: string[] = [];
  function walk(d: string) {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".html")) out.push(full);
    }
  }
  walk(dir);
  return out.sort();
}

/** Depth-relative asset prefix for a file, e.g. `../assets/sidebar-toggle.js`. */
export function assetPathFor(docsRoot: string, file: string): string {
  const dirPath = dirname(relative(docsRoot, file));
  return dirPath === "."
    ? posix.join("assets", SCRIPT_NAME)
    : posix.join(...dirPath.split(/[\\/]/).map(() => ".."), "assets", SCRIPT_NAME);
}

export function migrateSidebarDrawer(docsDir: string, opts: { check: boolean }): MigrationResult {
  const root = resolve(docsDir);
  const result: MigrationResult = { changed: [], alreadyOk: [], unplaceable: [] };

  for (const file of findHtmlFiles(root)) {
    const content = readFileSync(file, "utf-8");
    if (!LAYOUT_RE.test(content)) continue;
    const rel = relative(root, file).replace(/\\/g, "/");
    if (content.includes(SCRIPT_NAME)) {
      result.alreadyOk.push(rel);
      continue;
    }
    const m = content.match(CSS_LINK_RE);
    if (!m || m.index === undefined) {
      result.unplaceable.push(rel);
      continue;
    }
    result.changed.push(rel);
    if (opts.check) continue;
    const eol = content.includes("\r\n") ? "\r\n" : "\n";
    const insertAt = m.index + m[0].length;
    const line = `${m[1]}<script src="${assetPathFor(root, file)}"></script>`;
    writeFileSync(file, content.slice(0, insertAt) + eol + line + content.slice(insertAt), "utf-8");
  }
  return result;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const idx = args.indexOf("--docs-dir");
  const positional = args.find((a) => !a.startsWith("--"));
  const docsDir = idx !== -1 && args[idx + 1] ? args[idx + 1] : positional || "docs";

  if (!existsSync(docsDir)) {
    console.error(`migrate-sidebar-drawer: docs directory not found: ${docsDir}`);
    process.exit(1);
  }

  const r = migrateSidebarDrawer(docsDir, { check });

  if (!existsSync(join(resolve(docsDir), "assets", SCRIPT_NAME))) {
    console.warn(
      `migrate-sidebar-drawer: WARN — ${join(docsDir, "assets", SCRIPT_NAME)} not found; vendor it from the handbook skill (assets/js/${SCRIPT_NAME}).`,
    );
  }
  for (const f of r.unplaceable) {
    console.error(`  cannot place script (no handbook-components.css <link> in <head>): ${f}`);
  }

  if (check) {
    if (r.changed.length === 0 && r.unplaceable.length === 0) {
      console.log(
        `migrate-sidebar-drawer --check: OK — ${r.alreadyOk.length} sidebar page(s) reference ${SCRIPT_NAME}.`,
      );
      process.exit(0);
    }
    console.error(`migrate-sidebar-drawer --check: ${r.changed.length} sidebar page(s) missing ${SCRIPT_NAME}:`);
    for (const f of r.changed) console.error(`  ${f}`);
    process.exit(1);
  }

  console.log(`migrate-sidebar-drawer: ${r.changed.length} page(s) changed, ${r.alreadyOk.length} already up to date.`);
  process.exit(r.unplaceable.length > 0 ? 1 : 0);
}
