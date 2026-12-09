#!/usr/bin/env bun
// @version 1.1.1
// memory-structure-fix.ts — mechanical fused-block separator repair and the
// owner-acknowledge structure baseline (v1.0.0, T-20261202-018 — design
// docs/designs/2026-12-04-memory-union-fused-block-design.md §3.4).
//
// v1.1.1 (2026-12-09, CodeQL js/bad-tag-filter): `isSingleLineHtmlComment`
//         stops using the `^<!--.*-->$` regex — CodeQL flags an HTML-comment
//         filter whose `.` never matches a newline, but here a multi-line
//         comment MUST NOT match (the marker is single-line by contract), so
//         the rule's remedy would change the semantics. Rewritten as an
//         explicit length/`startsWith`/`endsWith` string test with identical
//         behaviour (the platform-skeleton-merge isCommentLine precedent).
//         No behavioural change; the fixpoint and repair suites stay green.
//
// v1.1.0 (2026-12-09, U-20261209-001 — design
//         docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md):
//         CANONICAL-BOUNDARY FIX. v1.0.0 inserted the repair separator
//         immediately before the second `## Session Summary` HEADING. When the
//         fused half is a dev-sync block its first line is the
//         `<!-- dev-sync:session branch=... -->` marker, so the separator
//         landed BETWEEN the marker and its heading: the marker was orphaned
//         into the previous block (block identity lost) and the two blocks
//         still had no boundary above the marker. The next dev-sync step-2 run
//         then saw the marker-only remainder as a whole segment, replaced it
//         in place, and re-fused the two blocks — the infinite
//         fix/re-fuse loop reported from co-security. The repair now splits at
//         dev-sync's own block start: above the contiguous run of single-line
//         HTML-comment lines (the marker) that precedes the heading, so both
//         writers agree on one canonical boundary. Content-preserving and
//         idempotent as before; only the separator's insertion point moved.
//
// Two capabilities, both mechanical and content-preserving:
//
//   1. `fixMemoryFileStructure()` / `fixFusedSeparatorsInContent()` — the
//      `--fix-structure` engine: split every fused block (>= 2
//      `## Session Summary` headings in one `/\n---\n/` segment) at its block
//      boundaries — above the leading single-line HTML-comment lines (the
//      dev-sync session marker), else above the heading — inserting ONLY `---`
//      separator lines. No content synthesis — the bytes between boundaries
//      are carried verbatim; the diff is exactly the inserted separators.
//      Idempotent: a repaired file carries no fused block, so a second run is
//      a no-op.
//
//   2. The owner-acknowledge baseline `memory/.structure-baseline.json` —
//      `{ file, fused-signature-hash }` pairs recorded by an explicit owner
//      action (`verify-memory.ts --acknowledge-structure <file>`). A matching
//      Arm B fused-heading finding whose file+hash pair is in the baseline
//      downgrades FATAL to a LOUD WARN (the escape hatch for pre-existing
//      fused history the owner declines to repair). Any content change to the
//      fused block changes the hash and re-arms the FATAL; a repaired (split)
//      file no longer matches and its baseline entry is stale-harmless. NO
//      environment-variable skip path — the only bypass is a file the owner
//      wrote (design §3.4.2).
//
// L0/L1 delivery note: dev-sync.ts (L0+L1) consumes readStructureBaseline /
// unacknowledgedFusedSignatures for Arm B's downgrade, so this helper ships to
// templates/common/scripts/helpers (same posture as memory-union-verify.ts —
// node:fs + node:crypto only, no L0-only dependency).

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseBlocks } from "./memory-union-verify.ts";

/** Fuse signature: number of `## Session Summary` heading lines in one raw
 * segment (the established fuse signature; mirrored from
 * memory-union-verify.ts's private counter so the repair engine and the gate
 * agree on what counts as fused). */
function sessionSummaryCount(blockText: string): number {
  return (blockText.match(/^## Session Summary/gm) ?? []).length;
}

/** The exact-heading line test — a split boundary is a line-start
 * `## Session Summary` with nothing else on the line (design §3.1: "line
 * start, exact heading text"). */
function isSessionSummaryHeadingLine(line: string): boolean {
  return /^## Session Summary$/.test(line);
}

/** A single-line HTML comment (`<!-- ... -->`), trimmed — the shape dev-sync
 * emits as a block's leading marker line. Mirrors the block-start tolerance in
 * memory-union-verify's verifyWellFormed, so the repair and the gate agree on
 * what may precede a `## ` heading inside a block.
 *
 * Deliberately a string test, not a regex: a `^<!--.*-->$` filter is flagged by
 * CodeQL js/bad-tag-filter (`.` never matches a newline), but here a multi-line
 * comment MUST NOT match — the marker is a single line by contract — so the
 * filter shape the rule asks for would change the semantics. */
function isSingleLineHtmlComment(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length >= 7 && trimmed.startsWith("<!--") && trimmed.endsWith("-->");
}

/** One mechanical repair result for a single file. */
export interface StructureFixResult {
  /** Repo-relative file label (e.g. memory/2026-12-02.md). */
  file: string;
  /** True when at least one separator was inserted. */
  changed: boolean;
  /** Byte sizes before and after (Buffer.byteLength, utf-8). */
  beforeBytes: number;
  afterBytes: number;
  /** 1-based line number in the ORIGINAL content of each inserted `---`
   * separator (the line the second half's heading now follows). */
  splits: number[];
}

/** Pure core: split every fused raw segment at its embedded
 * `^## Session Summary` boundaries, joining the halves with `\n---\n`. Works
 * on RAW content (no trim/normalize) so the output differs from the input by
 * exactly the inserted separator lines.
 *
 * The boundary is the BLOCK start, not the heading line: any contiguous
 * single-line HTML-comment lines immediately above the heading (dev-sync's
 * `<!-- dev-sync:session branch=... -->` marker) travel with the half they
 * belong to, so the separator is inserted ABOVE the marker. Splitting between
 * a marker and its heading orphans the marker into the previous block and
 * leaves the true boundary missing — the next dev-sync step-2 replace then
 * re-fuses the pair (U-20261209-001). */
export function fixFusedSeparatorsInContent(content: string): { text: string; splits: number[] } {
  const splits: number[] = [];
  // Raw split points (byte-offset style): walk the raw segments keeping their
  // exact bytes, tracking each segment's start line for the diff report.
  const rawParts = content.split(/\n---\n/);
  const repairedParts: string[] = [];
  let lineCursor = 1; // 1-based line of the current position in the original
  for (let i = 0; i < rawParts.length; i++) {
    const raw = rawParts[i];
    if (i > 0) lineCursor++; // the consumed '\n---\n' separator line
    if (sessionSummaryCount(raw) >= 2) {
      const lines = raw.split("\n");
      const segments: string[][] = [];
      let current: string[] = [];
      let seenFirstHeading = false;
      for (const line of lines) {
        if (isSessionSummaryHeadingLine(line)) {
          if (!seenFirstHeading) {
            seenFirstHeading = true; // the first heading stays with its half
          } else {
            // Canonical boundary: move the block's leading marker comment
            // line(s) down into the new half so the separator lands above
            // them (never between a marker and its heading).
            const markerLines: string[] = [];
            while (current.length > 0 && isSingleLineHtmlComment(current[current.length - 1] ?? "")) {
              markerLines.unshift(current.pop()!);
            }
            segments.push(current);
            current = markerLines;
            // The inserted `---` lands immediately before this half's first
            // line (the marker when present, else the heading); report its
            // 1-based ORIGINAL line number.
            splits.push(lineCursor + segments.reduce((n, s) => n + s.length, 0));
          }
        }
        current.push(line);
      }
      segments.push(current);
      repairedParts.push(segments.map((s) => s.join("\n")).join("\n---\n"));
      lineCursor += lines.length;
    } else {
      repairedParts.push(raw);
      lineCursor += raw.split("\n").length;
    }
  }
  return { text: repairedParts.join("\n---\n"), splits };
}

/** File-level repair: read, split fused blocks, write back only when changed,
 * and report the byte diff (before/after sizes + per-split original line
 * numbers). Caller prints the diff and decides the exit code. */
export function fixMemoryFileStructure(absPath: string, file: string): StructureFixResult {
  const before = readFileSync(absPath, "utf-8");
  const beforeBytes = Buffer.byteLength(before, "utf-8");
  const { text, splits } = fixFusedSeparatorsInContent(before);
  const afterBytes = Buffer.byteLength(text, "utf-8");
  const changed = text !== before;
  if (changed) writeFileSync(absPath, text, "utf-8");
  return { file, changed, beforeBytes, afterBytes, splits };
}

/** The baseline store shape: file → set of acknowledged fused-signature
 * hashes. */
export interface StructureBaseline {
  version: 1;
  entries: Record<string, string[]>;
}

/** The baseline lives beside the logs it acknowledges (untracked workspace
 * state, .gitignored alongside the other memory-local state). */
export function structureBaselinePath(memoryDir: string): string {
  return join(memoryDir, ".structure-baseline.json");
}

/** sha256 hex of one fused block's trimmed text — the fused-signature hash.
 * Any content change to the fused block changes the hash and re-arms FATAL. */
export function fusedSignatureHash(blockText: string): string {
  return createHash("sha256").update(blockText.trim(), "utf-8").digest("hex");
}

/** Read the baseline. Absent file → empty baseline. CORRUPT file → empty
 * baseline + one stderr WARN: the downgrade must fail toward FATAL (an
 * unreadable baseline must never silently disable the gate), so the caller
 * re-arms by construction. */
export function readStructureBaseline(memoryDir: string): StructureBaseline {
  const p = structureBaselinePath(memoryDir);
  if (!existsSync(p)) return { version: 1, entries: {} };
  try {
    const raw = JSON.parse(readFileSync(p, "utf-8")) as StructureBaseline;
    if (raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object") {
      return { version: 1, entries: raw.entries };
    }
    console.warn(`⚠️  memory-structure-fix: malformed baseline at ${p} — treating as empty (FATAL stays armed)`);
    return { version: 1, entries: {} };
  } catch (err) {
    console.warn(
      `⚠️  memory-structure-fix: unreadable baseline at ${p} (${String(err)}) — treating as empty (FATAL stays armed)`,
    );
    return { version: 1, entries: {} };
  }
}

/** Fused-signature hashes of every fused block in the content, in block order. */
export function fusedSignatures(content: string): string[] {
  return parseBlocks(content)
    .filter((b) => sessionSummaryCount(b.text) >= 2)
    .map((b) => fusedSignatureHash(b.text));
}

/** Owner action: record the file's CURRENT fused-signature hashes into the
 * baseline (merging with any existing entries). Returns the hashes recorded
 * this call. An empty set (nothing fused) records nothing — acknowledging a
 * clean file is a no-op, not a license. */
export function acknowledgeFusedSignatures(memoryDir: string, file: string, content: string): string[] {
  const signatures = fusedSignatures(content);
  if (signatures.length === 0) return [];
  const baseline = readStructureBaseline(memoryDir);
  const existing = new Set(baseline.entries[file] ?? []);
  const added: string[] = [];
  for (const sig of signatures) {
    if (!existing.has(sig)) {
      existing.add(sig);
      added.push(sig);
    }
  }
  if (added.length > 0) {
    baseline.entries[file] = [...existing].sort();
    writeFileSync(structureBaselinePath(memoryDir), `${JSON.stringify(baseline, null, 2)}\n`, "utf-8");
  }
  return added;
}

/** Signatures of the file's fused blocks NOT covered by the baseline — the
 * FATAL remainder. Empty = every fused block in the file is acknowledged and
 * the Arm B finding downgrades to a loud WARN; stale entries (file since
 * repaired) simply never match and are harmless. */
export function unacknowledgedFusedSignatures(memoryDir: string, file: string, content: string): string[] {
  const baseline = readStructureBaseline(memoryDir);
  const acknowledged = new Set(baseline.entries[file] ?? []);
  return fusedSignatures(content).filter((sig) => !acknowledged.has(sig));
}
