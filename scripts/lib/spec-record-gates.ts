// @version 1.0.0
/**
 * spec-record-gates.ts
 *
 * Pure detectors behind the three record-keeping gate blind spots closed by
 * T-20261207-006 (source: docs/reports/2026-12-07-governance-record-audit.md §6):
 *
 *  1. Spec status evidence — a non-final status (draft/proposed/planned/approved)
 *     older than the 14-day adjudication window with no `review_notes`
 *     adjudication is work that may already have shipped under a stale label.
 *     `findStaleUnadjudicatedSpecs()` is the detector; `hasEvidencePointer()`
 *     is the write-gate predicate that refuses an implemented/approved status
 *     advance without a commit / PR / ticket pointer.
 *  2. (ADR status lives in scripts/verify-adr-governance.ts — that script is
 *     L0-only and does not need a delivered mirror.)
 *  3. Design registration — every `docs/designs/2026-*.md` added in the change
 *     set must have a `docs/specs` entry whose `file` field resolves to it.
 *     Matching is on the entry `file` field, never the id slug: the audit's
 *     §3 false positives came from slug matching on ids without a `-design`
 *     suffix. `findUnregisteredDesigns()` is the detector.
 *
 * Pure — no fs, no clock, no git. One derivation, two callers: audit.ts
 * spec-check (Check 7/8) + spec-hygiene-sweep.ts, and the unit suite
 * (tests/unit/spec-record-gates.test.ts).
 */

/** Statuses that have not reached a terminal adjudication. */
export const NON_FINAL_SPEC_STATUSES = ["draft", "proposed", "planned", "approved"] as const;

/** Statuses that mean the work is settled (shipped, retired or replaced). */
export const FINAL_SPEC_STATUSES = ["implemented", "archived", "superseded"] as const;

/** The existing spec-hygiene adjudication window (14 days). */
export const SPEC_ADJUDICATION_WINDOW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SpecLike {
  id: string;
  title?: string;
  file: string;
  status: string;
  created: string;
  review_notes?: string;
}

export interface StaleSpecFinding {
  id: string;
  title: string;
  file: string;
  status: string;
  created: string;
  ageDays: number;
}

/**
 * True when the text carries a pointer a reviewer can follow: a PR number, a
 * commit sha, a ticket id (T-/U-), a decision record, or an ADR id. Used to
 * refuse a status advance into implemented/approved without evidence.
 */
export function hasEvidencePointer(text: string | null | undefined): boolean {
  if (!text) return false;
  const value = text.trim();
  if (!value) return false;
  if (/\bPR\s*#?\d+\b/i.test(value)) return true;
  if (/(?:^|[^A-Za-z0-9])#\d+\b/.test(value)) return true;
  if (/\b[TU]-\d{8}-\d{3}\b/.test(value)) return true;
  if (/\bDEC-\d{8}-\d{2}\b/.test(value)) return true;
  if (/\bADR-\d{4}\b/i.test(value)) return true;
  // Bare commit sha: 7-40 hex chars containing at least one digit (the digit
  // requirement keeps English words that happen to use only a-f letters out).
  for (const token of value.split(/[^0-9A-Za-z]+/)) {
    if (/^[0-9a-f]{7,40}$/i.test(token) && /\d/.test(token)) return true;
  }
  return false;
}

/**
 * Entries whose status is non-final, whose `created` date is older than the
 * adjudication window, and whose `review_notes` carry no adjudication. Dates
 * are compared as UTC calendar dates (created is YYYY-MM-DD), so the result is
 * timezone- and platform-independent.
 */
export function findStaleUnadjudicatedSpecs(
  entries: SpecLike[],
  today: Date,
  maxAgeDays: number = SPEC_ADJUDICATION_WINDOW_DAYS,
): StaleSpecFinding[] {
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const findings: StaleSpecFinding[] = [];
  for (const entry of entries) {
    if (!(NON_FINAL_SPEC_STATUSES as readonly string[]).includes(entry.status)) continue;
    if (typeof entry.review_notes === "string" && entry.review_notes.trim().length > 0) continue;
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
  return findings.sort((a, b) => b.ageDays - a.ageDays || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Repo-relative POSIX path — both sides of the registration match normalize here. */
export function normalizeRepoPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** `docs/designs/2026-*.md` is the date-prefixed design corpus the gate owns. */
export function isDatedDesignPath(value: string): boolean {
  return /^docs\/designs\/2026-[^/]+\.md$/.test(normalizeRepoPath(value));
}

/**
 * Added design docs that no registry row resolves to. Registration is matched
 * on the entry `file` field (never the id slug) because dated ids and file
 * names diverge for hand-registered rows.
 */
export function findUnregisteredDesigns(
  addedDesignPaths: readonly string[],
  registryEntries: readonly { file: string }[],
): string[] {
  const registered = new Set(registryEntries.map((entry) => normalizeRepoPath(entry.file)));
  const added = [...new Set(addedDesignPaths.map(normalizeRepoPath))];
  return added.filter((path) => isDatedDesignPath(path) && !registered.has(path)).sort();
}
