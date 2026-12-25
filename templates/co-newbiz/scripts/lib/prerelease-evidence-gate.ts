// @version 1.0.0
/**
 * prerelease-evidence-gate.ts - opt-in deploy gate for the pre-release DB check
 * evidence file (design: docs/designs/2026-12-09-prerelease-db-checks-design.md
 * D6 "Deploy path", decision U3).
 *
 * Pure and docker-free so scripts/deploy-web.ts (which has top-level side
 * effects) can be unit-tested through this module. It never opens a database
 * and never runs the check itself; it only validates an evidence file that a
 * human produced earlier with `bun run db:prerelease-check`. Validation logic
 * lives in verifyEvidence (scripts/co-newbiz/prerelease-db-check.ts).
 */

import { readFileSync } from "node:fs";
import { verifyEvidence } from "../co-newbiz/prerelease-db-check.ts";

export const EVIDENCE_FLAG = "--require-prerelease-evidence";
export const EVIDENCE_MAX_AGE_HOURS = 24;
export const EVIDENCE_HINT = "run `bun run db:prerelease-check` and pass the fresh evidence file it writes";
export const EVIDENCE_REMINDER =
  "reminder: pre-release DB check recorded? (see docs/runbooks/deployment.md section 1). " +
  `Use ${EVIDENCE_FLAG} <file> to enforce.`;

export type EvidenceFlag = { kind: "absent" } | { kind: "usage_error" } | { kind: "path"; path: string };

/** Parse the flag from argv: absent, present without a value (usage error), or with a path. */
export function parseEvidenceFlag(argv: string[]): EvidenceFlag {
  const i = argv.indexOf(EVIDENCE_FLAG);
  if (i < 0) return { kind: "absent" };
  const value = argv[i + 1];
  if (value === undefined || value === "" || value.startsWith("--")) return { kind: "usage_error" };
  return { kind: "path", path: value };
}

export interface EvidenceGateResult {
  ok: boolean;
  reason: string;
}

/** Validate an evidence file. Never throws; unreadable files map to evidence_unreadable. */
export function checkPrereleaseEvidence(
  path: string,
  now: Date = new Date(),
  readFile: (p: string) => string = (p) => readFileSync(p, "utf-8"),
): EvidenceGateResult {
  let raw: string;
  try {
    raw = readFile(path);
  } catch {
    return { ok: false, reason: "evidence_unreadable" };
  }
  const v = verifyEvidence(raw, EVIDENCE_MAX_AGE_HOURS, now);
  return { ok: v.code === 0, reason: v.reason };
}
