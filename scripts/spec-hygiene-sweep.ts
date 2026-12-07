// @version 1.1.0
/**
 * spec-hygiene-sweep.ts
 *
 * Weekly spec-hygiene sweep (T-20261001-011; extended by T-20261207-006) —
 * detects docs/specs/registry.json entries that are still in a non-final status
 * (draft/proposed/planned/approved) after the adjudication window, and that
 * carry no `review_notes` adjudication. The original v1.0.0 scope was
 * `approved` only; the 2026-12-07 record audit found 13 shipped specs sitting
 * at draft/proposed/planned/approved, so the sweep now reports the whole class
 * (the same detector audit.ts Check 7 runs).
 *
 * Detection only: adjudication (implement / supersede / re-confirm) is human/PM
 * work, so --fix is deliberately unsupported and this script never writes.
 *
 * Usage:
 *   bun scripts/spec-hygiene-sweep.ts            # human-readable report
 *   bun scripts/spec-hygiene-sweep.ts --json     # machine-readable report
 *
 * Exit codes:
 *   0 — no stale unadjudicated specs (nothing to adjudicate)
 *   1 — at least one stale unadjudicated spec found (gate for a weekly job/CI)
 *
 * Output per finding: id, status, age-in-days, title, doc path.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  findStaleUnadjudicatedSpecs,
  SPEC_ADJUDICATION_WINDOW_DAYS,
  type SpecLike,
  type StaleSpecFinding,
} from "./lib/spec-record-gates.ts";

export const REGISTRY_PATH = resolve(import.meta.dir, "..", "docs", "specs", "registry.json");
export const MAX_AGE_DAYS = SPEC_ADJUDICATION_WINDOW_DAYS;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Registry {
  version: string;
  specs: SpecEntry[];
}

export interface SpecEntry extends SpecLike {
  [key: string]: unknown;
}

export type StaleFinding = StaleSpecFinding;

/**
 * Legacy v1.0.0 selector, kept for backward compatibility and its existing
 * test suite: entries with status "approved" only. New callers should use
 * `findStaleUnadjudicatedSpecs` (all four non-final statuses).
 */
export function findStaleApprovedSpecs(
  entries: SpecEntry[],
  today: Date,
  maxAgeDays: number = MAX_AGE_DAYS,
): StaleFinding[] {
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const findings: StaleFinding[] = [];
  for (const entry of entries) {
    if (entry.status !== "approved") continue;
    const createdMs = Date.parse(`${entry.created}T00:00:00Z`);
    if (Number.isNaN(createdMs)) continue;
    const ageDays = Math.floor((todayUtc - createdMs) / DAY_MS);
    if (ageDays > maxAgeDays) {
      findings.push({
        id: entry.id,
        title: entry.title ?? "",
        file: entry.file,
        status: entry.status,
        created: entry.created,
        ageDays,
      });
    }
  }
  return findings.sort((a, b) => b.ageDays - a.ageDays);
}

function loadRegistry(): Registry {
  return JSON.parse(readFileSync(REGISTRY_PATH, "utf-8")) as Registry;
}

function main(): number {
  const json = process.argv.includes("--json");
  const registry = loadRegistry();
  const findings = findStaleUnadjudicatedSpecs(registry.specs, new Date());

  if (json) {
    console.log(
      JSON.stringify(
        {
          registryVersion: registry.version,
          maxAgeDays: MAX_AGE_DAYS,
          staleCount: findings.length,
          findings,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`spec-hygiene-sweep: docs/specs/registry.json (window: ${MAX_AGE_DAYS} days)`);
    if (findings.length === 0) {
      console.log("OK — no non-final specs older than the adjudication window without review_notes.");
      return 0;
    }
    console.log(`STALE — ${findings.length} non-final spec(s) beyond the adjudication window, unadjudicated:`);
    for (const f of findings) {
      console.log(`  - ${f.id}  [${f.status}]  (${f.ageDays} days, created ${f.created})`);
      console.log(`      title: ${f.title}`);
      console.log(`      doc:   ${f.file}`);
    }
    console.log(
      "Adjudication is human/PM work: implement, supersede, or re-confirm each via " +
        'bun scripts/spec-register.ts --update <id> --status <status> --review-notes "<evidence>".',
    );
  }
  return findings.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exit(main());
}
