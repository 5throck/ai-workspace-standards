#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-09, U-20261209-006 a — design
//          docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md
//          §A): block-level LOCAL-PATCH coverage. A LOCAL-PATCH(upstream-request: …)
//          marker is the workspace's positive proof of intentional local content;
//          the marker was previously counted per file, so one marker "covered" a
//          file with many evolved blocks and the upgrade report could not say how
//          much intentional divergence carried no registration. This helper names
//          it: each divergent out-of-zone block (censusDivergentBlocks, the same
//          LCS analysis the instruction-region census uses) is MARKED only when a
//          marker sits inside its project line range or on the two lines
//          immediately above it. TEMPLATE_AHEAD_REGION blocks are a SEPARATE
//          class — template content the project never received is never counted
//          against marker compliance. Pure: reads strings, writes nothing.

import { censusDivergentBlocks, LOCAL_PATCH_MARKER_RE } from "../lib/upgrade-policy.ts";

export interface LocalPatchCoverage {
  /** Project-authored (EVOLVED) blocks a LOCAL-PATCH marker covers. */
  markedBlocks: number;
  /** Project-authored (EVOLVED) blocks in total. */
  evolvedBlocks: number;
  /** Project-authored lines inside EVOLVED blocks. */
  evolvedLines: number;
  /** Lines inside MARKED EVOLVED blocks. */
  markedLines: number;
  /** EVOLVED blocks with no marker — intentional divergence with no registration. */
  unregisteredBlocks: number;
  /** Lines inside unregistered EVOLVED blocks. */
  unregisteredLines: number;
  /** Template-ahead blocks — reported separately, never a compliance failure. */
  templateAheadBlocks: number;
}

/** True when a LOCAL-PATCH marker sits in `[start,end)` or on the two lines
 *  immediately above `start` (the range above a block is where a registration
 *  comment is normally written). */
function markerNear(lines: readonly string[], start: number, end: number): boolean {
  for (let i = Math.max(0, start - 2); i < Math.min(end, lines.length); i++) {
    if (LOCAL_PATCH_MARKER_RE.test(lines[i] ?? "")) return true;
  }
  return false;
}

/**
 * Measure LOCAL-PATCH coverage for one file. `rel` only selects the marker-scan
 * grammar (identical for every instruction file) and is otherwise unused.
 */
export function measureLocalPatchCoverage(projectText: string, templateText: string, rel: string): LocalPatchCoverage {
  const blocks = censusDivergentBlocks(projectText, templateText, rel);
  const lines = projectText.split("\n");
  let markedBlocks = 0;
  let evolvedBlocks = 0;
  let evolvedLines = 0;
  let markedLines = 0;
  let templateAheadBlocks = 0;
  for (const block of blocks) {
    if (block.kind === "removed") {
      templateAheadBlocks++;
      continue;
    }
    evolvedBlocks++;
    evolvedLines += block.lines.length;
    if (markerNear(lines, block.start, block.end)) {
      markedBlocks++;
      markedLines += block.lines.length;
    }
  }
  return {
    markedBlocks,
    evolvedBlocks,
    evolvedLines,
    markedLines,
    unregisteredBlocks: evolvedBlocks - markedBlocks,
    unregisteredLines: evolvedLines - markedLines,
    templateAheadBlocks,
  };
}
