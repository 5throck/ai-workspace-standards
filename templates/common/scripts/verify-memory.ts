#!/usr/bin/env bun
/**
 * verify-memory.ts — Memory Log Format Verifier
 * @version 1.5.0
 *
 * v1.5.0 (2026-12-09, U-20261209-001 — design
 *         docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md):
 *         `--fix-structure` now splits at the CANONICAL BLOCK BOUNDARY via
 *         helpers/memory-structure-fix.ts v1.1.0 — above a block's leading
 *         single-line session marker (the dev-sync
 *         `<!-- dev-sync:session branch=... -->` line) when one is present,
 *         else above the heading. v1.4.0 inserted the separator immediately
 *         before the second `## Session Summary` heading, which split the
 *         marker from its heading, orphaned the marker into the previous block
 *         and left the true boundary missing; the next dev-sync step-2 run then
 *         re-fused the pair (the co-security fix/re-fuse loop). Still
 *         mechanical, content-preserving (only `---` lines are inserted) and
 *         idempotent; only the insertion point moved. Every flag, exit code and
 *         the owner-acknowledge baseline are unchanged.
 *
 * v1.4.0 (T-20261202-018 — design
 *         docs/designs/2026-12-04-memory-union-fused-block-design.md §3.4):
 *         fused-block repair + the owner-acknowledge structure baseline, as
 *         thin CLI flags over the new helpers/memory-structure-fix.ts v1.0.0
 *         (the design's recommended shape: helper module + thin CLI here):
 *
 *   --fix-structure              split every fused block (>= 2
 *                                `## Session Summary` headings in one
 *                                `---`-delimited segment) at its block
 *                                boundaries — above a leading single-line
 *                                session marker when present, else above the
 *                                heading — inserting ONLY `---` separator
 *                                lines; prints the byte diff (before/after
 *                                sizes + per-split original line numbers);
 *                                exits NONZERO when any file needed repair so
 *                                the caller re-runs the gate to confirm.
 *                                Idempotent: a second run finds nothing to
 *                                split and exits 0.
 *   --acknowledge-structure <f>  owner action: record the named file's CURRENT
 *                                fused-signature hashes into
 *                                memory/.structure-baseline.json ({ file,
 *                                hash } pairs). A matching dev-sync step-3.88
 *                                Arm B fused-heading finding whose file+hash
 *                                pair is baselined downgrades FATAL to a LOUD
 *                                WARN (the escape hatch for pre-existing fused
 *                                history the owner declines to repair); any
 *                                content change re-arms FATAL. No env skip
 *                                path exists — this explicit command is the
 *                                only bypass.
 *   --prune-baseline             report stale baseline entries (file since
 *                                repaired — the hash no longer matches
 *                                anything) as INFO and REMOVE them; without
 *                                this flag stale entries are stale-harmless.
 *
 * v1.3.0 (U-20261112-007): whole-index link integrity check (Check 3c) — every flat
 *         .md link anywhere in MEMORY.md (Sessions, Meetings, ADRs) must resolve to a
 *         file in memory/; missing targets WARN with a count (Sessions dead rows stay
 *         ERRORS via Check 3b, and Check 3c findings are deduped against them). The
 *         prior reverse check only covered the Sessions section, so Meetings/ADRs rows
 *         could dangle forever — the co-safety defect class (56/63 dead index rows
 *         surviving audit-passing cycles). New exported findMissingIndexLinks() for
 *         unit tests.
 *
 * v1.2.0: Reverse dead-link check (T-20260909-002) — MEMORY.md Sessions rows whose
 *         session log no longer exists are now ERRORS (the forward/orphan check
 *         only caught files missing from the index, never dangling index rows).
 *         CLI dispatch is import-guarded so unit tests can import the module safely.
 *
 * Validates that memory/*.md session logs follow the mandatory 4-section format
 * and that MEMORY.md index is in sync with actual files on disk.
 *
 * Usage:
 *   bun scripts/verify-memory.ts --verify                   # CI / pre-commit: fail on violations
 *   bun scripts/verify-memory.ts --report                   # Human-readable status report
 *   bun scripts/verify-memory.ts --fix-structure            # mechanical fused-separator repair
 *   bun scripts/verify-memory.ts --acknowledge-structure <file>...
 *   bun scripts/verify-memory.ts --prune-baseline
 *
 * Exit codes:
 *   0 = all checks passed
 *   1 = format violations, orphaned files, or a file needed --fix-structure repair
 */

import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { die } from "./lib/error-handling.ts";
import {
  acknowledgeFusedSignatures,
  fixMemoryFileStructure,
  fusedSignatures,
  readStructureBaseline,
  type StructureBaseline,
} from "./helpers/memory-structure-fix.ts";
import { isExemptMemoryFile } from "./helpers/memory-union-verify.ts";

// ── Configuration ────────────────────────────────────────────────────────────

const REQUIRED_SECTIONS = ["## Session Summary", "## Changes", "## Decisions", "## Open Issues"];

// Files that are exempt from 4-section format (meetings, ADRs, index)
const EXEMPT_PATTERNS = [/^MEMORY\.md$/, /^meeting-/, /^adr-/, /^[0-9]{4}-[0-9]{2}-[0-9]{2}-.*-meeting/];

// ── Helpers ──────────────────────────────────────────────────────────────────

function isExempt(filename: string): boolean {
  return EXEMPT_PATTERNS.some((p) => p.test(filename));
}

function getMemoryDir(): string {
  // Resolve from script location upward to workspace root
  let dir = import.meta.dir;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, "memory");
    if (existsSync(candidate)) return candidate;
    dir = join(dir, "..");
  }
  // Fallback: cwd/memory
  return join(process.cwd(), "memory");
}

function parseMemoryIndex(content: string): Set<string> {
  const registered = new Set<string>();
  const lines = content.split("\n");
  for (const line of lines) {
    // Match markdown link patterns: [filename](filename) or [date](date.md)
    const match = line.match(/\[([^\]]+)\]\(([^)]+\.md)\)/g);
    if (match) {
      for (const m of match) {
        const inner = m.match(/\(([^)]+)\)/);
        if (inner) registered.add(inner[1]);
      }
    }
  }
  return registered;
}

// Extract .md links from the `## Sessions` section only — the index's canonical
// session-log registry. Meetings/ADRs sections, archive links, and prose links
// are out of scope for the session-log checks.
export function parseSessionsSection(content: string): string[] {
  const links: string[] = [];
  let inSessions = false;
  for (const line of content.split("\n")) {
    if (line.startsWith("## ")) {
      if (inSessions) break; // next section — Sessions block ended
      inSessions = line.trim() === "## Sessions";
      continue;
    }
    if (!inSessions) continue;
    for (const m of line.matchAll(/\]\(([^)]+\.md)\)/g)) {
      links.push(m[1]);
    }
  }
  return links;
}

// Whole-index link integrity (U-20261112-007, Check 3c): every flat .md link
// anywhere in MEMORY.md (Sessions, Meetings, ADRs) must resolve to a file in the
// memory/ dir. Fragment anchors (#section) are stripped; links that escape the
// flat memory dir (e.g. archive/…, ../docs/…) are out of scope — memory/archive/
// is deliberately git-ignored, so their existence is machine-local and would
// produce false positives on fresh clones. Returns the missing hrefs (deduped).
export function findMissingIndexLinks(content: string, memDir: string): string[] {
  const missing = new Set<string>();
  for (const line of content.split("\n")) {
    for (const m of line.matchAll(/\]\(([^)]+\.md)\)/g)) {
      const href = m[1].split("#")[0];
      if (href.includes("/")) continue;
      if (!existsSync(join(memDir, href))) missing.add(href);
    }
  }
  return [...missing];
}

interface SessionEntry {
  heading: string;
  startLine: number;
  missingSections: string[];
}

function validateSessionFile(filepath: string): SessionEntry[] {
  const content = readFileSync(filepath, "utf-8");
  const entries: SessionEntry[] = [];

  // Split by --- separator to get individual entries
  const blocks = content.split(/\n---\n/);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    // Find the first ## heading (session entry heading)
    const headingMatch = trimmed.match(/^## (.+)/m);
    if (!headingMatch) continue;
    const heading = headingMatch[1].trim();

    // Check for required sections
    const missing: string[] = [];
    for (const section of REQUIRED_SECTIONS) {
      if (!trimmed.includes(section)) {
        missing.push(section);
      }
    }

    if (missing.length > 0) {
      entries.push({ heading, startLine: 0, missingSections: missing });
    }
  }

  return entries;
}

// ── Verify Mode ──────────────────────────────────────────────────────────────

function verify(explicitFiles?: string[]): boolean {
  let passed = true;
  const errors: string[] = [];
  const warnings: string[] = [];

  const memDir = getMemoryDir();
  if (!existsSync(memDir)) {
    console.log("ℹ️  memory/ directory not found — nothing to verify");
    return true;
  }

  const memoryMdPath = join(memDir, "MEMORY.md");

  // If explicit files provided (e.g. from pre-commit staged list), check only those
  let allFiles: string[];
  if (explicitFiles && explicitFiles.length > 0) {
    allFiles = explicitFiles
      .map((f) => f.replace(/^memory\//, ""))
      .filter((f) => f.endsWith(".md") && existsSync(join(memDir, f)) && !f.includes("archive"));
  } else {
    allFiles = readdirSync(memDir).filter((f) => f.endsWith(".md") && !f.includes("archive"));
  }

  const sessionFiles = allFiles.filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f));
  const otherFiles = allFiles.filter((f) => !isExempt(f) && !/^\d{4}-\d{2}-\d{2}\.md$/.test(f));

  // Check 1: Format validation for session files
  // When explicit files are provided (pre-commit mode), only check the LAST entry
  // (new entries are appended; existing committed entries are not re-validated)
  const lastEntryOnly = explicitFiles !== undefined && explicitFiles.length > 0;

  for (const file of sessionFiles) {
    const filepath = join(memDir, file);
    if (lastEntryOnly) {
      // Only validate the last entry (most recently appended)
      const content = readFileSync(filepath, "utf-8");
      const blocks = content.split(/\n---\n/);
      const lastBlock = blocks[blocks.length - 1]?.trim();
      if (!lastBlock) continue;

      const headingMatch = lastBlock.match(/^## (.+)/m);
      if (!headingMatch) continue;
      const heading = headingMatch[1].trim();

      const missing = REQUIRED_SECTIONS.filter((s) => !lastBlock.includes(s));
      if (missing.length > 0) {
        errors.push(
          `Format violation in \`${file}\` — latest entry "${heading}" missing sections: ${missing.join(", ")}`,
        );
      }
    } else {
      const violations = validateSessionFile(filepath);
      for (const v of violations) {
        errors.push(
          `Format violation in \`${file}\` — entry "${v.heading}" missing sections: ${v.missingSections.join(", ")}`,
        );
      }
    }
  }

  // Check 2: Format validation for non-exempt non-session files
  for (const file of otherFiles) {
    const filepath = join(memDir, file);
    const violations = validateSessionFile(filepath);
    for (const v of violations) {
      warnings.push(
        `Format warning in \`${file}\` — entry "${v.heading}" missing sections: ${v.missingSections.join(", ")}`,
      );
    }
  }

  // Check 3: Orphaned files (on disk but not in MEMORY.md Sessions section)
  if (existsSync(memoryMdPath)) {
    const indexContent = readFileSync(memoryMdPath, "utf-8");
    const registered = parseMemoryIndex(indexContent);

    for (const file of sessionFiles) {
      if (!registered.has(file)) {
        warnings.push(`Orphaned session file: \`${file}\` — not registered in MEMORY.md Sessions section`);
      }
    }

    // Check 3b: Reverse dead-link (T-20260909-002) — Sessions rows whose session log
    // no longer exists. The forward (orphan) check above only catches the opposite
    // direction, so pruned session logs kept their dangling index rows forever.
    const deadSessionLinks = new Set<string>();
    for (const href of parseSessionsSection(indexContent)) {
      if (href.includes("/")) continue; // relative refs outside the flat memory dir are out of scope
      if (!existsSync(join(memDir, href))) {
        deadSessionLinks.add(href);
        errors.push(
          `Dead MEMORY.md Sessions row: \`${href}\` — indexed session log no longer exists; prune the row or restore the file`,
        );
      }
    }

    // Check 3c: Whole-index link integrity (U-20261112-007) — every flat .md link in
    // ANY index section (Sessions, Meetings, ADRs) must resolve. Check 3b only guarded
    // the Sessions section, so Meetings/ADRs rows could dangle forever — the co-safety
    // defect class (56/63 dead index rows surviving audit-passing cycles). WARN stage
    // with count: repoint or tombstone the rows; deduped against Check 3b's Sessions
    // ERRORs so a dead Sessions row is never double-reported.
    const missingLinks = findMissingIndexLinks(indexContent, memDir).filter((href) => !deadSessionLinks.has(href));
    if (missingLinks.length > 0) {
      for (const href of missingLinks) {
        warnings.push(
          `Missing MEMORY.md index link target: \`${href}\` — referenced from the index but not on disk; repoint or tombstone the row`,
        );
      }
      warnings.push(
        `${missingLinks.length} MEMORY.md index link target(s) missing from memory/ (Check 3c, WARN stage)`,
      );
    }
  } else {
    warnings.push("MEMORY.md not found — run `bash scripts/sync-md.sh` to initialize");
  }

  // Output
  console.log(`\n=== verify-memory.ts ===`);
  console.log(`Memory dir: ${memDir}`);
  console.log(`Session files: ${sessionFiles.length}\n`);

  if (warnings.length > 0) {
    for (const w of warnings) console.warn(`⚠️  ${w}`);
    console.log();
  }

  if (errors.length > 0) {
    for (const e of errors) console.error(`❌ ${e}`);
    console.log(`\n❌ ${errors.length} error(s) found — fix format violations before committing`);
    passed = false;
  } else {
    console.log(`✅ Memory format valid (${sessionFiles.length} session files, ${warnings.length} warning(s))`);
  }

  return passed;
}

// ── Report Mode ──────────────────────────────────────────────────────────────

function report(): void {
  const memDir = getMemoryDir();
  if (!existsSync(memDir)) {
    console.log("ℹ️  memory/ directory not found");
    return;
  }

  const allFiles = readdirSync(memDir).filter((f) => f.endsWith(".md"));
  const sessionFiles = allFiles.filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();
  const meetingFiles = allFiles.filter((f) => f.startsWith("meeting-")).sort();
  const adrFiles = allFiles.filter((f) => f.startsWith("adr-")).sort();

  console.log(`\n=== Memory Log Report ===`);
  console.log(`Date: ${new Date().toISOString().slice(0, 10)}`);
  console.log(`Dir:  ${memDir}\n`);

  console.log(`📅 Sessions (${sessionFiles.length})`);
  for (const f of sessionFiles) {
    const violations = validateSessionFile(join(memDir, f));
    const marker = violations.length > 0 ? "❌" : "✅";
    const note = violations.length > 0 ? ` — ${violations.length} format issue(s)` : "";
    console.log(`   ${marker} ${f}${note}`);
  }

  if (meetingFiles.length > 0) {
    console.log(`\n🗣️  Meetings (${meetingFiles.length})`);
    for (const f of meetingFiles) console.log(`   📋 ${f}`);
  }

  if (adrFiles.length > 0) {
    console.log(`\n📐 ADRs (${adrFiles.length})`);
    for (const f of adrFiles) console.log(`   📄 ${f}`);
  }

  console.log();
}

// ── Fix-Structure Mode (v1.4.0, design §3.4.1) ──────────────────────────────

/** Mechanical fused-separator repair over the flat, non-exempt memory logs.
 * Prints a byte diff (before/after sizes + per-split original line numbers)
 * per repaired file and returns whether ANY file needed repair — the caller
 * exits nonzero on true so the subsequent gate run confirms the fix. */
function fixStructure(): boolean {
  const memDir = getMemoryDir();
  if (!existsSync(memDir)) {
    console.log("ℹ️  memory/ directory not found — nothing to fix");
    return false;
  }
  let repairedAny = false;
  const files = readdirSync(memDir)
    .filter((f) => f.endsWith(".md"))
    .filter((f) => {
      const rel = `memory/${f}`;
      return !f.includes("archive") && !isExemptMemoryFile(rel);
    })
    .sort();
  for (const f of files) {
    const abs = join(memDir, f);
    const content = readFileSync(abs, "utf-8");
    if (fusedSignatures(content).length === 0) continue;
    const res = fixMemoryFileStructure(abs, `memory/${f}`);
    repairedAny = true;
    console.log(`🔧 ${res.file}: fused block(s) split — ${res.beforeBytes} → ${res.afterBytes} bytes`);
    for (const line of res.splits) {
      console.log(`   inserted '---' separator before original line ${line}`);
    }
    console.log(
      `   re-run the memory gate to confirm (bun scripts/dev-sync.ts or bun scripts/verify-memory.ts --verify)`,
    );
  }
  if (!repairedAny) {
    console.log("✅ No fused blocks found — nothing to repair");
  }
  return repairedAny;
}

// ── Acknowledge / Prune Baseline Modes (v1.4.0, design §3.4.2) ──────────────

function acknowledgeStructure(files: string[]): void {
  const memDir = getMemoryDir();
  if (!existsSync(memDir)) {
    console.log("ℹ️  memory/ directory not found — nothing to acknowledge");
    return;
  }
  let recorded = 0;
  for (const arg of files) {
    const rel = arg.replace(/^memory\//, "");
    const abs = join(memDir, rel);
    if (!existsSync(abs)) {
      console.warn(`⚠️  --acknowledge-structure: no such memory file: ${arg}`);
      continue;
    }
    const label = `memory/${rel}`;
    const added = acknowledgeFusedSignatures(memDir, label, readFileSync(abs, "utf-8"));
    if (added.length === 0) {
      console.log(`ℹ️  ${label}: no fused blocks present — nothing recorded (acknowledging a clean file is a no-op)`);
      continue;
    }
    recorded += added.length;
    console.log(`📝 ${label}: recorded ${added.length} fused-signature hash(es) into memory/.structure-baseline.json`);
    for (const sig of added) console.log(`   ${sig.slice(0, 16)}…`);
  }
  if (recorded === 0) {
    console.log("ℹ️  baseline unchanged");
  } else {
    console.log(
      `ℹ️  ${recorded} hash(es) recorded — matching step-3.88 Arm B findings now WARN instead of FATAL; any content change to the fused block re-arms FATAL`,
    );
  }
}

function pruneBaseline(): void {
  const memDir = getMemoryDir();
  const baselinePath = join(memDir, ".structure-baseline.json");
  if (!existsSync(baselinePath)) {
    console.log("ℹ️  no structure baseline found — nothing to prune");
    return;
  }
  const baseline: StructureBaseline = readStructureBaseline(memDir);
  let staleTotal = 0;
  const next: StructureBaseline = { version: 1, entries: {} };
  for (const [file, sigs] of Object.entries(baseline.entries)) {
    const abs = join(memDir, file.replace(/^memory\//, ""));
    const current = new Set(existsSync(abs) ? fusedSignatures(readFileSync(abs, "utf-8")) : []);
    const live = sigs.filter((s) => current.has(s));
    const stale = sigs.length - live.length;
    if (stale > 0) {
      console.log(`ℹ️  ${file}: ${stale} stale hash(es) (the fused block was repaired or edited)`);
    }
    staleTotal += stale;
    if (live.length > 0) next.entries[file] = live;
  }
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
  console.log(`✅ Baseline pruned: ${staleTotal} stale hash(es) removed`);
}

// ── Entry Point ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
// Any non-flag arguments are treated as explicit file paths to check
const fileArgs = args.filter((a) => !a.startsWith("--"));

// Dispatch is import-guarded so unit tests can import the parser helpers without
// triggering a full verification run.
if (import.meta.main) {
  if (args.includes("--fix-structure")) {
    const repaired = fixStructure();
    process.exit(repaired ? 1 : 0);
  } else if (args.includes("--acknowledge-structure")) {
    acknowledgeStructure(fileArgs);
  } else if (args.includes("--prune-baseline")) {
    pruneBaseline();
  } else if (args.includes("--report")) {
    report();
  } else if (args.includes("--verify") || args.length === 0 || fileArgs.length > 0) {
    const ok = verify(fileArgs.length > 0 ? fileArgs : undefined);
    process.exit(ok ? 0 : 1);
  } else {
    die(
      `Usage: bun scripts/verify-memory.ts [--verify | --report | --fix-structure | --acknowledge-structure <file>... | --prune-baseline] [file...]`,
      1,
    );
  }
}
