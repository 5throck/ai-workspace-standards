#!/usr/bin/env bun
// @version 1.0.2
// v1.0.2 (2026-12-25): mutual exclusion fix — a publisher delayed between the
//          "generation already used" check and the rename could re-create a
//          released generation while another process held a newer one, so two
//          writers appended to the ledger at once. Publication is now verified
//          after the rename (design
//          docs/designs/2026-12-25-ledger-lock-mutual-exclusion-design.md).
// v1.0.1 (2026-12-25): Windows lock publication race — a losing rename can report EPERM
//          after the winner already released, so the target is gone; retry within the
//          acquisition deadline instead of failing.
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): opt-in weekly
//          aggregate preview/report LEDGER for the dashboard (design
//          docs/designs/2026-12-19-skill-graph-dashboard-design.md §"External
//          project measurement" + §"Collection and privacy contract" — LOCAL-ONLY
//          subset for phases the task authorized: consent, allowlisted weekly
//          preview, small-cell suppression, revision/digest idempotency).
//
// Hard boundary (binding): there is NO upload path. `submit` appends to the
// local ledger file only; the library rejects any destination other than the
// local ledger (fail closed), performs no network I/O, and revocation clears
// queued payloads. Identities are random, service-scoped, and excluded from
// version control (state dir is caller-provided; the CLI default is the
// gitignored .pipeline-state).
//
// Suppression (design: "Suppress externally visible cells below a proposed
// threshold of five distinct contributing projects"): a cell backed by fewer
// than SUPPRESSION_THRESHOLD distinct projects renders as an explicit
// "suppressed" state with NO count, and complementary suppression applies to
// totals that would expose a small cell by subtraction.

import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import type { MetricRow } from "./skill-graph-dashboard-models.ts";

export const CONSENT_VERSION = 1;
export const SUPPRESSION_THRESHOLD = 5;
export const PAYLOAD_SCHEMA_VERSION = 1;
export const LEDGER_SCHEMA = "skill-graph-weekly-ledger/v1";

export type CoverageState = "complete-zero" | "observed" | "unknown";

export interface ConsentRecord {
  schema: "consent/v1";
  consentVersion: number;
  installationId: string;
  projectId: string;
  cohort: "fleet" | "external-opt-in";
  templateFamily: string;
  /** Original workspace weekday (0-6, 0=Sunday) and IANA zone, persisted at enrollment. */
  weekday: number;
  timeZone: string;
  grantedScope: Array<"collect" | "submit" | "preview">;
  revoked: boolean;
  revokedAt: string | null;
  enrolledAt: string;
}

export interface SuppressedCell {
  state: "suppressed";
  reason: string;
}
export interface ObservedCell {
  state: "observed";
  observedCount: number;
  coverage: CoverageState;
  distinctProjects: number;
  eligibleProjects: number | null;
  /** What backs the distinct count (identity-level vs fleet-level attribution). */
  basis?: string;
}
export type AggregateCell = SuppressedCell | ObservedCell;

export interface WeeklyPreview {
  schema: typeof PAYLOAD_SCHEMA_VERSION;
  ledgerSchema: typeof LEDGER_SCHEMA;
  projectId: string;
  installationId: string;
  isoWeek: string; // e.g. 2026-W50 (UTC)
  weekStartUtc: string;
  weekEndUtc: string;
  provenance: {
    cohort: string;
    templateFamily: string;
    measurementSchema: typeof PAYLOAD_SCHEMA_VERSION;
    sourceKind: "local-fleet-snapshots";
  };
  capabilities: Record<string, AggregateCell>;
  totals: { distinctProjects: AggregateCell; weeksCovered: number; unknownWeeks: number };
  unavailable: string[];
  collectedAtUtc: string;
}

export interface LedgerEntry {
  kind: "weekly-report";
  revision: number;
  /** Payload content digest (collectedAtUtc excluded). */
  digest: string;
  isoWeek: string;
  payload: WeeklyPreview;
  recordedAtUtc: string;
  /** Previous line's chain digest (null on the first line) — QA round 5 item 3. */
  prev: string | null;
  /** Chain digest covering prev + isoWeek + revision + digest + recordedAtUtc. */
  chain: string;
}

export interface SubmitResult {
  outcome:
    | "accepted"
    | "duplicate-accepted"
    | "rejected-conflict"
    | "rejected-stale-revision"
    | "rejected-not-enrolled"
    | "rejected-revoked"
    | "rejected-corrupt";
  detail: string;
  entry?: LedgerEntry;
}

// ── ISO week helpers (UTC, design: "ISO week in UTC") ────────────────────────

export function isoWeekOf(dateUtc: Date): { isoWeek: string; startUtc: string; endUtc: string } {
  const d = new Date(Date.UTC(dateUtc.getUTCFullYear(), dateUtc.getUTCMonth(), dateUtc.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3); // this week's Thursday
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  const start = new Date(d.getTime());
  start.setUTCDate(start.getUTCDate() - 3);
  const end = new Date(d.getTime());
  end.setUTCDate(end.getUTCDate() + 3);
  end.setUTCHours(23, 59, 59, 999);
  return {
    isoWeek: `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

/** Content digest of a weekly payload. `collectedAtUtc` is collection
 * metadata, NOT report content (QA round 2 a): a week's preview rebuilt later
 * must digest equal so retries stay idempotent and never append a second
 * revision for identical content. */
function contentDigestOf(payload: WeeklyPreview): string {
  const { collectedAtUtc: _ignored, ...content } = payload;
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

// ── Enrollment / consent ─────────────────────────────────────────────────────

export function enroll(
  stateDir: string,
  opts: {
    cohort?: "fleet" | "external-opt-in";
    templateFamily?: string;
    weekday?: number;
    timeZone?: string;
    now?: Date;
  } = {},
): ConsentRecord {
  mkdirSync(stateDir, { recursive: true });
  const consentPath = join(stateDir, "consent.json");
  if (existsSync(consentPath)) {
    const existing = JSON.parse(readFileSync(consentPath, "utf-8")) as ConsentRecord;
    if (!existing.revoked) {
      throw new Error(`already enrolled (project ${existing.projectId}); revoke first to re-enroll`);
    }
  }
  const now = opts.now ?? new Date();
  const record: ConsentRecord = {
    schema: "consent/v1",
    consentVersion: CONSENT_VERSION,
    installationId: crypto.randomUUID(),
    projectId: crypto.randomUUID(),
    cohort: opts.cohort ?? "external-opt-in",
    templateFamily: opts.templateFamily ?? "unknown",
    weekday: opts.weekday ?? now.getDay(),
    timeZone: opts.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    grantedScope: ["collect", "submit", "preview"],
    revoked: false,
    revokedAt: null,
    enrolledAt: now.toISOString(),
  };
  writeFileSync(consentPath, JSON.stringify(record, null, 2));
  return record;
}

export function loadConsent(stateDir: string): ConsentRecord | null {
  const p = join(stateDir, "consent.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf-8")) as ConsentRecord;
  } catch {
    return null;
  }
}

export function revoke(stateDir: string, opts: { now?: Date } = {}): { revoked: boolean; clearedQueue: number } {
  const consent = loadConsent(stateDir);
  if (!consent) return { revoked: false, clearedQueue: 0 };
  const now = opts.now ?? new Date();
  const updated: ConsentRecord = { ...consent, revoked: true, revokedAt: now.toISOString(), grantedScope: [] };
  writeFileSync(join(stateDir, "consent.json"), JSON.stringify(updated, null, 2));
  // Withdrawal stops collection and clears queued payloads (design contract).
  let cleared = 0;
  const queuePath = join(stateDir, "queue.jsonl");
  if (existsSync(queuePath)) {
    cleared = readFileSync(queuePath, "utf-8")
      .split("\n")
      .filter((l) => l.trim()).length;
    rmSyncLocal(queuePath);
  }
  return { revoked: true, clearedQueue: cleared };
}

function rmSyncLocal(p: string): void {
  // Local helper to avoid importing node:fs rmSync under a different name.
  const { rmSync } = require("node:fs") as typeof import("node:fs");
  rmSync(p, { force: true });
}

// ── Weekly preview (allowlisted fields only) ─────────────────────────────────

const ALLOWED_TOP_FIELDS = new Set([
  "schema",
  "ledgerSchema",
  "projectId",
  "installationId",
  "isoWeek",
  "weekStartUtc",
  "weekEndUtc",
  "provenance",
  "capabilities",
  "totals",
  "unavailable",
  "collectedAtUtc",
]);

/** Build the weekly aggregate preview from local fleet snapshots for the
 * PREVIOUS COMPLETED UTC ISO week (design: "Each scheduled wake processes the
 * previous completed UTC ISO week"). Cells below the suppression threshold
 * render as explicit suppressed states; capability identifiers pass through
 * the public catalog (capability keys), never paths, URLs or timestamps finer
 * than the week bucket.
 *
 * Distinct-contributor arithmetic (QA blocker 3): `fleetPresence[cap]` is the
 * fleet report's per-capability DISTINCT project presence count and is used
 * as-is (latest snapshot inside the bucket wins); `newSkills` carries no
 * project identities, so it contributes a single fleet-level attribution that
 * is never mixed with a presence count — it can never satisfy the threshold,
 * which is the honest outcome rather than an invented denominator. */
export function buildWeeklyPreview(
  stateDir: string,
  rows: MetricRow[],
  opts: { now?: Date; capabilityLimit?: number } = {},
): WeeklyPreview {
  const consent = requireActiveConsent(stateDir);
  const now = opts.now ?? new Date();
  // Previous completed week: subtracting 7 days always lands in the previous
  // ISO week (Mon–Sun), regardless of which day of the week `now` falls on.
  const { isoWeek, startUtc, endUtc } = isoWeekOf(new Date(now.getTime() - 7 * 86_400_000));
  const capabilities: Record<string, AggregateCell> = {};
  const unavailable: string[] = [];

  const bucketStart = startUtc.slice(0, 10);
  const bucketEnd = endUtc.slice(0, 10);
  const inWeek = rows
    .filter((r) => !r.parseError && r.date >= bucketStart && r.date <= bucketEnd)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // Eligible denominator: identity-level distinct projects reporting in the bucket.
  const eligible = new Set<string>();
  for (const r of inWeek) {
    if (r.projects) for (const p of Object.keys(r.projects)) eligible.add(p);
  }

  // Distinct-project presence per capability: daily snapshots of one week cannot
  // be unioned without project identities, so the MAXIMUM daily distinct count
  // inside the bucket is the defensible lower bound of the weekly distinct —
  // summing would inflate, latest-only would understate.
  const presenceByCap = new Map<string, number>();
  for (const r of inWeek) {
    if (!r.fleetPresence) continue;
    for (const [cap, n] of Object.entries(r.fleetPresence)) {
      const prev = presenceByCap.get(cap) ?? 0;
      presenceByCap.set(cap, Math.max(prev, n));
    }
  }
  // Fleet-level attributions (newSkills) for capabilities with NO presence count.
  const fleetLevelCaps = new Set<string>();
  const presenceCaps = new Set(presenceByCap.keys());
  for (const r of inWeek) {
    if (!r.newSkills) continue;
    for (const s of r.newSkills) {
      const cap = s.split("/")[1] ?? s;
      if (!presenceCaps.has(cap)) fleetLevelCaps.add(cap);
    }
  }

  if (inWeek.length === 0) {
    unavailable.push(
      `no dated fleet snapshots inside ${isoWeek} (${bucketStart}..${bucketEnd}) — observed counts are unknown, never zero-filled`,
    );
  }
  const limit = opts.capabilityLimit ?? 200;
  const totalSuppressed = eligible.size < SUPPRESSION_THRESHOLD;
  let emitted = 0;
  const emitCell = (cap: string, distinct: number, basis: string): void => {
    if (emitted >= limit) {
      unavailable.push(`capability list truncated at ${limit}`);
      return;
    }
    emitted++;
    if (distinct < SUPPRESSION_THRESHOLD) {
      capabilities[cap] = {
        state: "suppressed",
        reason: `below the ${SUPPRESSION_THRESHOLD}-project disclosure threshold (distinct projects withheld)`,
      };
      return;
    }
    capabilities[cap] = {
      state: "observed",
      observedCount: distinct,
      coverage: "observed",
      distinctProjects: distinct,
      // Complementary suppression: while the totals cell is suppressed, the
      // eligible denominator must not leak through per-cell fields.
      eligibleProjects: totalSuppressed ? null : eligible.size || null,
      basis,
    };
  };
  for (const [cap, n] of presenceByCap) {
    emitCell(
      cap,
      n,
      "highest daily distinct-project presence inside the week bucket (lower bound of the weekly distinct)",
    );
  }
  for (const cap of fleetLevelCaps) {
    // Single fleet-level attribution: distinct projects = 1 → always suppressed.
    emitCell(cap, 1, "fleet-level attribution without project identities (newSkills)");
  }

  const preview: WeeklyPreview = {
    schema: PAYLOAD_SCHEMA_VERSION,
    ledgerSchema: LEDGER_SCHEMA,
    projectId: consent.projectId,
    installationId: consent.installationId,
    isoWeek,
    weekStartUtc: startUtc,
    weekEndUtc: endUtc,
    provenance: {
      cohort: consent.cohort,
      templateFamily: consent.templateFamily,
      measurementSchema: PAYLOAD_SCHEMA_VERSION,
      sourceKind: "local-fleet-snapshots",
    },
    capabilities,
    totals: {
      distinctProjects:
        eligible.size >= SUPPRESSION_THRESHOLD
          ? {
              state: "observed",
              observedCount: eligible.size,
              coverage: "observed",
              distinctProjects: eligible.size,
              eligibleProjects: eligible.size,
            }
          : {
              state: "suppressed",
              reason: `total below the ${SUPPRESSION_THRESHOLD}-project threshold (complementary suppression)`,
            },
      weeksCovered: inWeek.length > 0 ? 1 : 0,
      unknownWeeks: inWeek.length === 0 ? 1 : 0,
    },
    unavailable,
    collectedAtUtc: now.toISOString(),
  };
  // Allowlist enforcement: strip anything that is not a declared top-level field.
  const allowlisted = Object.fromEntries(
    Object.entries(preview).filter(([k]) => ALLOWED_TOP_FIELDS.has(k)),
  ) as WeeklyPreview;
  return allowlisted;
}

function requireActiveConsent(stateDir: string): ConsentRecord {
  const consent = loadConsent(stateDir);
  if (!consent) throw new Error("not enrolled — preview/submit requires an explicit local enrollment (opt-in)");
  if (consent.revoked) throw new Error("consent revoked — collection and submission are stopped");
  return consent;
}

// ── Ledger submission (local JSONL, revision/digest idempotency, hash chain) ─

export function ledgerPath(stateDir: string): string {
  return join(stateDir, "ledger.jsonl");
}

/** Chain digest binding a line's identity (week, revision, payload digest,
 * recordedAtUtc) to the previous line's chain (QA round 5 item 3). */
export function lineChainOf(
  prev: string | null,
  core: { isoWeek: string; revision: number; digest: string; recordedAtUtc: string },
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        prev,
        isoWeek: core.isoWeek,
        revision: core.revision,
        digest: core.digest,
        recordedAtUtc: core.recordedAtUtc,
      }),
    )
    .digest("hex");
}

export interface VerifyLinesResult {
  /** Entries in the longest valid chain prefix (file order). */
  entries: LedgerEntry[];
  /** Length of the longest valid chain prefix. */
  prefixLen: number;
  problems: string[];
}

/** Pure verification of ledger lines in file order (QA round 5 item 3):
 *  - each line parses and carries the chained fields;
 *  - payload content digest matches `digest`;
 *  - `prev` equals the previous line's `chain` (null for the first line) —
 *    detects reordering, middle deletion and foreign lines;
 *  - `chain` recomputes from prev + week + revision + digest + recordedAtUtc;
 *  - within a week, revisions and payload digests are unique (a same-content
 *    line at another revision is the double-count signature);
 *  - the valid prefix ends at the first offending line.
 * Lines without chain fields (pre-chain format) are reported as corrupt; no
 * legacy ledger data exists in this workspace and `repair` can quarantine them. */
export function verifyLedgerLines(lines: string[]): VerifyLinesResult {
  const problems: string[] = [];
  const entries: LedgerEntry[] = [];
  let prefixLen = 0;
  let prefixOpen = true;
  let expectedPrev: string | null = null;
  const seenRevisions = new Map<string, Set<number>>();
  const seenDigests = new Map<string, Set<string>>();
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    let e: LedgerEntry;
    try {
      e = JSON.parse(lines[idx]!) as LedgerEntry;
    } catch {
      problems.push(`line ${lineNo}: unparseable (truncated or corrupt)`);
      prefixOpen = false;
      continue;
    }
    if (
      !e ||
      e.kind !== "weekly-report" ||
      typeof e.revision !== "number" ||
      typeof e.digest !== "string" ||
      !e.payload ||
      typeof e.isoWeek !== "string" ||
      typeof e.recordedAtUtc !== "string" ||
      !("prev" in e) ||
      typeof e.chain !== "string" ||
      (e.prev !== null && typeof e.prev !== "string")
    ) {
      problems.push(`line ${lineNo}: malformed entry (missing chain fields or legacy format)`);
      prefixOpen = false;
      continue;
    }
    if (contentDigestOf(e.payload) !== e.digest) {
      problems.push(`line ${lineNo}: digest mismatch — payload does not match its recorded digest`);
      prefixOpen = false;
      continue;
    }
    const expectedChain = lineChainOf(e.prev, {
      isoWeek: e.isoWeek,
      revision: e.revision,
      digest: e.digest,
      recordedAtUtc: e.recordedAtUtc,
    });
    if (e.chain !== expectedChain) {
      problems.push(`line ${lineNo}: chain mismatch — line content does not match its chain digest`);
      prefixOpen = false;
      continue;
    }
    if (!prefixOpen) continue; // after a break: structural checks only, never part of the prefix
    if (e.prev !== expectedPrev) {
      problems.push(
        `line ${lineNo}: chain link mismatch — prev does not match the previous line's chain (reordered, deleted or foreign line)`,
      );
      prefixOpen = false;
      continue;
    }
    const revs = seenRevisions.get(e.isoWeek) ?? new Set<number>();
    if (revs.has(e.revision)) {
      problems.push(`week ${e.isoWeek}: duplicate revision ${e.revision} (line ${lineNo})`);
      prefixOpen = false;
      continue;
    }
    const digests = seenDigests.get(e.isoWeek) ?? new Set<string>();
    if (digests.has(e.digest)) {
      problems.push(
        `week ${e.isoWeek}: duplicate content — identical payload digest recorded at another revision (line ${lineNo})`,
      );
      prefixOpen = false;
      continue;
    }
    revs.add(e.revision);
    seenRevisions.set(e.isoWeek, revs);
    digests.add(e.digest);
    seenDigests.set(e.isoWeek, digests);
    entries.push(e);
    expectedPrev = e.chain;
    prefixLen = idx + 1;
  }
  return { entries, prefixLen, problems };
}

export interface LedgerReadResult {
  entries: LedgerEntry[];
  /** Integrity problems found on read. The ledger is NEVER rewritten by the
   * reader — corruption is reported and submission fails closed. */
  problems: string[];
}

function readLedger(stateDir: string): LedgerReadResult {
  const p = ledgerPath(stateDir);
  if (!existsSync(p)) return { entries: [], problems: [] };
  const lines = readFileSync(p, "utf-8")
    .split("\n")
    .filter((l) => l.trim());
  const verified = verifyLedgerLines(lines);
  return { entries: verified.entries, problems: verified.problems };
}

// ── Ledger lock: atomic generation directories (QA round 5 item 1) ───────────
//
// Mutual exclusion comes from mkdir being atomic plus generation numbers in
// the directory NAME that are never reused (a monotonic ledger.gen counter and
// the scan of live + graveyard names). A stale lock is taken over by renaming
// the EXACT generation directory the waiter inspected to a unique graveyard
// name and then creating a fresh generation — a waiter can never move or
// restore a different (fresh) holder's lock. Nothing checked BEFORE the rename
// can prove exclusivity (the lock state may change in between), so a publisher
// also verifies AFTER it: it holds the lock only if its generation was never
// recorded and no other live lock directory exists, and backs off otherwise.
// Of two publishers, the one that renames later always sees the earlier one
// unless that one has already released. Holders verify their own owner token
// before the critical section and at release; release removes only its own
// generation and ignores ENOENT.

const LOCK_SPIN_MS = 20;
const LOCK_DIR_RE = /^ledger\.lock\.(\d+)$/;
const GRAVEYARD_RE = /^ledger\.lock\.(\d+)\.graveyard-/;
/** Staging directory used to publish a lock atomically via rename. It does not
 * match LOCK_DIR_RE/GRAVEYARD_RE, so a crash-leftover temp dir can never block
 * acquisition or be mistaken for a live lock. */
const LOCK_TMP_RE = /^ledger\.lock-tmp\./;

export interface LedgerLock {
  stateDir: string;
  gen: number;
  dir: string;
  token: string;
}

interface LockOwner {
  token: string;
  pid: number;
  createdAt: number;
}

function genFilePath(stateDir: string): string {
  return join(stateDir, "ledger.gen");
}

/** `ledger.gen` is APPEND-ONLY: every generation ever used is recorded as a
 * line and the floor is the maximum. Appends cannot regress the floor (no
 * read-modify-write race), so a generation can never be reused — which is what
 * makes "rename the exact generation inspected" safe. */
function readGenFileMax(stateDir: string): number {
  try {
    let max = 0;
    for (const part of readFileSync(genFilePath(stateDir), "utf-8").split(/\s+/)) {
      const n = Number(part);
      if (Number.isInteger(n) && n > max) max = n;
    }
    return max;
  } catch {
    return 0;
  }
}

function recordGen(stateDir: string, gen: number): void {
  try {
    const fd = openSync(genFilePath(stateDir), "a");
    try {
      writeSync(fd, `${gen}\n`);
    } finally {
      closeSync(fd);
    }
  } catch {
    // best-effort: the live/graveyard dirs still carry the generation until cleaned
  }
}

function scanLockState(stateDir: string): { live: Array<{ gen: number; dir: string }>; maxGen: number } {
  let maxGen = readGenFileMax(stateDir);
  const live: Array<{ gen: number; dir: string }> = [];
  let names: string[] = [];
  try {
    names = readdirSync(stateDir);
  } catch {
    return { live, maxGen };
  }
  for (const name of names) {
    const m = LOCK_DIR_RE.exec(name);
    if (m) {
      const gen = Number(m[1]);
      live.push({ gen, dir: join(stateDir, name) });
      if (gen > maxGen) maxGen = gen;
      continue;
    }
    const g = GRAVEYARD_RE.exec(name);
    if (g) {
      const gen = Number(g[1]);
      if (gen > maxGen) maxGen = gen;
    }
  }
  live.sort((a, b) => a.gen - b.gen);
  return { live, maxGen };
}

function readLockOwner(dir: string): LockOwner | null {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, "owner.json"), "utf-8")) as LockOwner;
    if (parsed && typeof parsed.token === "string" && typeof parsed.createdAt === "number") return parsed;
  } catch {
    // missing / unreadable
  }
  return null;
}

function lockIsStale(dir: string, staleMs: number, now = Date.now()): boolean {
  let mtime = 0;
  try {
    mtime = statSync(dir).mtimeMs;
  } catch {
    return false; // vanished
  }
  const owner = readLockOwner(dir);
  const basis = Math.max(mtime, owner?.createdAt ?? 0);
  return now - basis > staleMs;
}

function cleanupGraveyards(stateDir: string): void {
  try {
    for (const name of readdirSync(stateDir)) {
      if (GRAVEYARD_RE.test(name)) {
        try {
          rmSync(join(stateDir, name), { recursive: true, force: true });
        } catch {}
      } else if (LOCK_TMP_RE.test(name)) {
        // Reap only old crash-leftover staging dirs — never another contender's
        // in-flight temp dir (which is seconds fresh at most).
        try {
          const p = join(stateDir, name);
          if (Date.now() - statSync(p).mtimeMs > 60_000) rmSync(p, { recursive: true, force: true });
        } catch {}
      }
    }
  } catch {}
}

export function ledgerLockHeld(stateDir: string): boolean {
  return scanLockState(stateDir).live.length > 0;
}

export function ledgerLockIsHeldBy(lock: LedgerLock): boolean {
  const owner = readLockOwner(lock.dir);
  return owner !== null && owner.token === lock.token;
}

/** Publish a fresh generation lock atomically: build a staging directory that
 * already contains owner.json, then rename it onto ledger.lock.<gen>. Rename is
 * atomic on the same filesystem, so a waiter never observes a live lock dir
 * without its owner (the old mkdir-then-write-owner order could leave an empty
 * lock dir on a crash, forcing waiters to wait out the full stale timeout). If
 * another contender wins the same generation, rename fails (target is a
 * non-empty directory) and we retry after rescanning. On Windows the failed
 * rename onto an existing directory reports EPERM/EACCES (or EBUSY) rather
 * than EEXIST/ENOTEMPTY, so those codes also count as a lost race: when the
 * target directory exists, and on Windows also when it is already gone (the
 * winner released it in between). The caller bounds retries by its deadline;
 * any other failure still propagates (fail closed).
 * A successful rename is not yet ownership: see `publicationIsExclusive`.
 * Returns false when this attempt lost a race. */
function publishLockDir(stateDir: string, gen: number, token: string, onBeforeRename?: (gen: number) => void): boolean {
  const dir = join(stateDir, `ledger.lock.${gen}`);
  const tmp = join(stateDir, `ledger.lock-tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(tmp);
  try {
    const owner: LockOwner = { token, pid: process.pid, createdAt: Date.now() };
    writeFileSync(join(tmp, "owner.json"), JSON.stringify(owner));
    // If a concurrent contender already recorded this generation (and maybe
    // acquired and released it), abandon the stale scan and let the caller
    // rescan — never republish an already-recorded generation.
    if (readGenFileMax(stateDir) >= gen) return false;
    onBeforeRename?.(gen);
    try {
      renameSync(tmp, dir);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "EEXIST" || code === "ENOTEMPTY" || code === "ENOTDIR" || code === "ENOENT") return false;
      // Windows reports a rename onto an existing directory as EPERM/EACCES/EBUSY
      // instead of EEXIST, and the target may be released before it can be checked.
      // Elsewhere a permission error with no target stays a genuine (fail-closed) failure.
      if (
        (code === "EPERM" || code === "EACCES" || code === "EBUSY") &&
        (process.platform === "win32" || existsSync(dir))
      )
        return false;
      throw err;
    }
    if (publicationIsExclusive(stateDir, gen)) return true;
    // Record before removing, so the generation stays spent.
    recordGen(stateDir, gen);
    releaseLedgerLock({ stateDir, gen, dir, token });
    return false;
  } finally {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {}
  }
}

/** Post-rename check (flag first, then look): true only when nobody used this
 * generation before and no other live lock directory exists. The caller has not
 * recorded `gen` yet, so a recorded value >= gen belongs to someone else. An
 * unreadable state directory counts as not exclusive (fail closed). */
function publicationIsExclusive(stateDir: string, gen: number): boolean {
  if (readGenFileMax(stateDir) >= gen) return false;
  try {
    return readdirSync(stateDir).every((name) => {
      const m = LOCK_DIR_RE.exec(name);
      return !m || Number(m[1]) === gen;
    });
  } catch {
    return false;
  }
}

export function acquireLedgerLock(
  stateDir: string,
  opts: {
    timeoutMs?: number;
    staleMs?: number;
    /** Test seam: runs between the used-generation check and the rename. */
    onBeforeRename?: (gen: number) => void;
  } = {},
): LedgerLock {
  const timeoutMs = opts.timeoutMs ?? 5_000;
  const staleMs = opts.staleMs ?? 30_000;
  mkdirSync(stateDir, { recursive: true });
  const deadline = Date.now() + timeoutMs;
  const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
  for (;;) {
    const { live, maxGen } = scanLockState(stateDir);
    if (live.length === 0) {
      // publish the next generation atomically; exactly one winner can rename
      // its staging directory onto ledger.lock.<gen>
      const gen = maxGen + 1;
      if (!publishLockDir(stateDir, gen, token, opts.onBeforeRename)) {
        // A rename that keeps failing for a real permission problem must not spin forever.
        if (Date.now() > deadline) {
          throw new Error(`ledger lock could not be published in ${stateDir} — failing closed without writing`);
        }
        // Jitter: two publishers that backed off from each other must not stay in step.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_SPIN_MS * (1 + Math.random()));
        continue;
      }
      recordGen(stateDir, gen);
      cleanupGraveyards(stateDir);
      return { stateDir, gen, dir: join(stateDir, `ledger.lock.${gen}`), token };
    }
    const current = live[live.length - 1]!;
    if (!lockIsStale(current.dir, staleMs)) {
      if (Date.now() > deadline) {
        throw new Error(`ledger lock held by another process (${current.dir}) — failing closed without writing`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_SPIN_MS);
      continue;
    }
    // stale takeover: rename the EXACT generation directory inspected; rename is
    // atomic and fails if the source is gone. Generations are never reused, so a
    // successful rename can only ever move the stale directory we inspected.
    const grave = `${current.dir}.graveyard-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      renameSync(current.dir, grave);
    } catch {
      continue; // released or moved by another waiter — rescan
    }
    // Record the taken-over generation durably BEFORE removing the graveyard,
    // so the next acquisition can never reuse it (QA round 5 item 1).
    recordGen(stateDir, current.gen);
    try {
      rmSync(grave, { recursive: true, force: true });
    } catch {}
    continue; // rescan and create the fresh generation
  }
}

export function releaseLedgerLock(lock: LedgerLock): void {
  const owner = readLockOwner(lock.dir);
  if (!owner || owner.token !== lock.token) return; // taken over or already gone
  const grave = `${lock.dir}.graveyard-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    renameSync(lock.dir, grave);
  } catch {
    return; // ENOENT — nothing to release
  }
  try {
    rmSync(grave, { recursive: true, force: true });
  } catch {}
}

function withLedgerLock<T>(
  stateDir: string,
  fn: (lock: LedgerLock) => T,
  opts: { timeoutMs: number; staleMs: number },
): T {
  const lock = acquireLedgerLock(stateDir, opts);
  try {
    if (!ledgerLockIsHeldBy(lock)) {
      throw new Error("ledger lock was taken over before the write — failing closed");
    }
    return fn(lock);
  } finally {
    releaseLedgerLock(lock);
  }
}

function appendLineOAppend(path: string, line: string): void {
  // Single O_APPEND write of one complete JSONL line.
  const fd = openSync(path, "a");
  try {
    writeSync(fd, line + "\n");
  } finally {
    closeSync(fd);
  }
}

/** Upsert one authoritative project/week/schema record (design contract),
 * with idempotent retries and a hash-chained ledger (QA rounds 3-5):
 *  - identical content is duplicate-accepted at ANY requested revision;
 *  - only a genuinely different payload advances the revision (auto = latest+1);
 *  - equal revision with a different digest is rejected, lower revisions stale;
 *  - the writer re-reads the ledger tail under the lock and refuses to append a
 *    (week, revision) that already exists (safety net beneath the lock). */
export function submitWeeklyReport(
  stateDir: string,
  payload: WeeklyPreview,
  opts: { revision?: number; now?: Date; lockTimeoutMs?: number; lockStaleMs?: number } = {},
): SubmitResult {
  const consent = loadConsent(stateDir);
  if (!consent)
    return {
      outcome: "rejected-not-enrolled",
      detail: "no local enrollment — the ledger never accepts unsolicited reports",
    };
  if (consent.revoked)
    return { outcome: "rejected-revoked", detail: "consent revoked — submission refused and no credential is valid" };
  // Project/installation binding (design: "Bind each report to its authorized installation and project").
  if (payload.projectId !== consent.projectId || payload.installationId !== consent.installationId) {
    return {
      outcome: "rejected-conflict",
      detail: "payload identity does not match the enrolled project/installation binding",
    };
  }
  return withLedgerLock(stateDir, (lock) => submitLocked(stateDir, payload, opts, lock), {
    timeoutMs: opts.lockTimeoutMs ?? 5_000,
    staleMs: opts.lockStaleMs ?? 30_000,
  });
}

function submitLocked(
  stateDir: string,
  payload: WeeklyPreview,
  opts: { revision?: number; now?: Date },
  lock: LedgerLock,
): SubmitResult {
  // Tail re-check under the lock: the full ledger is re-read and re-verified
  // immediately before any append (safety net beneath the lock).
  const read = readLedger(stateDir);
  if (read.problems.length > 0) {
    return {
      outcome: "rejected-corrupt",
      detail: `ledger integrity check failed: ${read.problems[0]}${read.problems.length > 1 ? ` (+${read.problems.length - 1} more)` : ""} — submission refused; history not modified`,
    };
  }
  const entries = read.entries;
  const existing = entries.filter((e) => e.isoWeek === payload.isoWeek);
  const prior = existing[existing.length - 1] ?? null;
  const digest = contentDigestOf(payload);

  // Idempotent retry: identical content already recorded for this week (at the
  // latest revision or any prior one) is duplicate-accepted, never re-appended.
  const sameDigest = existing.find((e) => e.digest === digest);
  if (sameDigest) {
    return {
      outcome: "duplicate-accepted",
      detail: `identical digest already authoritative at revision ${sameDigest.revision} — no new ledger line`,
      entry: sameDigest,
    };
  }

  const revision = opts.revision ?? (prior ? prior.revision + 1 : 1);
  if (prior) {
    if (revision < prior.revision) {
      return {
        outcome: "rejected-stale-revision",
        detail: `revision ${revision} cannot replace newer data (latest ${prior.revision})`,
      };
    }
    if (revision === prior.revision) {
      return { outcome: "rejected-conflict", detail: `revision ${revision} already recorded with a different digest` };
    }
  }
  // Safety net: refuse to append a (week, revision) that already exists.
  if (existing.some((e) => e.revision === revision)) {
    return {
      outcome: "rejected-conflict",
      detail: `revision ${revision} for week ${payload.isoWeek} already exists — refusing duplicate append`,
    };
  }
  // Token re-verification right before the append.
  if (!ledgerLockIsHeldBy(lock)) {
    throw new Error("ledger lock lost before append — failing closed");
  }

  const recordedAtUtc = (opts.now ?? new Date()).toISOString();
  const prev = entries.length ? entries[entries.length - 1]!.chain : null;
  const chain = lineChainOf(prev, { isoWeek: payload.isoWeek, revision, digest, recordedAtUtc });
  const entry: LedgerEntry = {
    kind: "weekly-report",
    revision,
    digest,
    isoWeek: payload.isoWeek,
    payload,
    recordedAtUtc,
    prev,
    chain,
  };
  mkdirSync(stateDir, { recursive: true });
  appendLineOAppend(ledgerPath(stateDir), JSON.stringify(entry));
  return { outcome: "accepted", detail: `revision ${revision} recorded to the local ledger`, entry };
}

// ── Audited repair (QA round 5 item 4) ───────────────────────────────────────

export interface RepairReport {
  action: "noop-clean" | "repaired" | "refused-lock";
  message: string;
  backupPath: string | null;
  quarantinePath: string | null;
  keptLines: number;
  quarantinedLines: number;
}

/** Explicit, audited repair path. Never runs automatically. Writes a backup
 * copy first, quarantines offending lines into a sidecar file, and rewrites
 * the ledger ONLY from the longest valid chain prefix. Refuses while a lock
 * is held. */
export function repairLedger(stateDir: string, opts: { now?: Date } = {}): RepairReport {
  const refused = (): RepairReport => ({
    action: "refused-lock",
    message: "a ledger lock is held — repair refused (stop the writer first)",
    backupPath: null,
    quarantinePath: null,
    keptLines: 0,
    quarantinedLines: 0,
  });
  if (ledgerLockHeld(stateDir)) return refused();
  if (!existsSync(ledgerPath(stateDir))) {
    return {
      action: "noop-clean",
      message: "no ledger file — nothing to repair",
      backupPath: null,
      quarantinePath: null,
      keptLines: 0,
      quarantinedLines: 0,
    };
  }
  // Hold the ledger lock for the ENTIRE read-backup-quarantine-rewrite sequence:
  // a pre-check alone leaves a check-then-act race in which a writer acquires
  // the lock after the check and appends a line that the rewrite then loses.
  // The short timeout keeps repair prompt (refused-lock, no deadlock) when a
  // writer holds the lock.
  let lock: LedgerLock;
  try {
    lock = acquireLedgerLock(stateDir, { timeoutMs: 100, staleMs: 30_000 });
  } catch {
    return refused();
  }
  try {
    if (!ledgerLockIsHeldBy(lock)) return refused();
    return repairLocked(stateDir, opts);
  } finally {
    releaseLedgerLock(lock);
  }
}

function repairLocked(stateDir: string, opts: { now?: Date }): RepairReport {
  const p = ledgerPath(stateDir);
  if (!existsSync(p)) {
    return {
      action: "noop-clean",
      message: "no ledger file — nothing to repair",
      backupPath: null,
      quarantinePath: null,
      keptLines: 0,
      quarantinedLines: 0,
    };
  }
  const raw = readFileSync(p, "utf-8");
  const lines = raw.split("\n").filter((l) => l.trim());
  const verified = verifyLedgerLines(lines);
  if (verified.problems.length === 0) {
    return {
      action: "noop-clean",
      message: "ledger is clean — nothing to repair",
      backupPath: null,
      quarantinePath: null,
      keptLines: lines.length,
      quarantinedLines: 0,
    };
  }
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[:.]/g, "-");
  const backupPath = join(stateDir, `ledger.jsonl.bak-${stamp}`);
  const quarantinePath = join(stateDir, `ledger.jsonl.quarantine-${stamp}.jsonl`);
  writeFileSync(backupPath, raw);
  const kept = lines.slice(0, verified.prefixLen);
  const bad = lines.slice(verified.prefixLen);
  writeFileSync(quarantinePath, bad.join("\n") + (bad.length ? "\n" : ""));
  // Write the kept prefix to a temp file in the same directory and rename it
  // over ledger.jsonl so readers never observe a partially written ledger.
  const tmp = join(stateDir, `.ledger.jsonl.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    writeFileSync(tmp, kept.join("\n") + (kept.length ? "\n" : ""));
    renameSync(tmp, p);
  } finally {
    try {
      rmSync(tmp, { force: true });
    } catch {}
  }
  return {
    action: "repaired",
    message: `kept ${kept.length} valid line(s); quarantined ${bad.length} line(s)`,
    backupPath,
    quarantinePath,
    keptLines: kept.length,
    quarantinedLines: bad.length,
  };
}

export function ledgerStatus(stateDir: string): {
  enrolled: boolean;
  consent: "active" | "revoked" | "absent";
  projectId: string | null;
  entries: number;
  weeks: string[];
  latestRevision: number | null;
  weekday: number | null;
  timeZone: string | null;
  corruption: string[];
} {
  const consent = loadConsent(stateDir);
  const read = readLedger(stateDir);
  return {
    enrolled: consent !== null && !consent.revoked,
    consent: !consent ? "absent" : consent.revoked ? "revoked" : "active",
    projectId: consent?.projectId ?? null,
    entries: read.entries.length,
    weeks: [...new Set(read.entries.map((e) => e.isoWeek))].sort(),
    latestRevision: read.entries.length ? Math.max(...read.entries.map((e) => e.revision)) : null,
    weekday: consent?.weekday ?? null,
    timeZone: consent?.timeZone ?? null,
    corruption: read.problems,
  };
}
