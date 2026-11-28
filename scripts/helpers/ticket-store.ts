#!/usr/bin/env bun
// @version 1.18.0
// v1.18.0 (2026-11-29, T-20261129-016 — ticket-store id allocator race):
//          two hardening changes to create's id allocation. (1) PAIR-SCOPED
//          LOCK: createTicket held only the lock of its target directory
//          (`tickets/governance/.ticket-lock` for manual creates,
//          `tickets/.ticket-lock` for service creates) while nextSeqGuess
//          allocates from ONE namespace scanned across BOTH stores + BOTH
//          archives (v1.4.1/v1.16.0) — a service create and a governance
//          create in flight together took different locks, could both guess
//          the same seq, and (writing DIFFERENT paths) both succeeded past
//          the linkSync EEXIST backstop: a duplicate id across stores that
//          resurfaces as AmbiguousTicketError / move shadowing. create now
//          runs under withTicketPairLock — both live-store locks, canonical
//          service-then-governance order, so the scan's subject is covered by
//          the mutual exclusion (2026-11-29 03:28/03:33 incident: two
//          sequential manual creates both minted T-20261129-014; within one
//          tree the EEXIST retry makes an overwrite impossible, so the first
//          file must have been removed/never-materialized between the two
//          writes — the existence guard below is the last-mile backstop for
//          exactly that class). (2) CANDIDATE EXISTENCE GUARD: the allocation
//          loop now skips (bumps past) a candidate id whose file existsSync
//          at write time — closing the TOCTOU window between the readdir
//          scan and the write for writers that do not go through linkSync
//          (restoreTicket, repair tooling, out-of-band copies). The
//          documented residual limit (spec §2, T-20261127-001b) is
//          unchanged: a DIFFERENT checkout's tree is invisible here.
// v1.17.0 (2026-11-29, T-20261129-013 — spec
//          docs/designs/2026-11-29-ticket-manual-description-design.md, DEC-20261129-002):
//          `description?: string` joins CreateTicketInput and is written by the
//          createTicket object literal (`description: input.description`) — without
//          the literal write the field can never persist regardless of typing
//          (createTicketUnlocked builds an explicit field-by-field literal; the yaml
//          dump skips undefined keys, so absent stays absent on every legacy ticket).
//          Shape validation lives in the schema (validateTicket v1.13.0); the store
//          adds no rule of its own.
// v1.16.0 (2026-11-27, spec docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md,
//          T-20261127-001): (a) typed AmbiguousTicketError — resolveTicketLocation's two
//          ambiguous throws (BOTH stores / BOTH archives) now carry structured
//          { id, locations, scope } fields so consumers (driftCheck, doctor) can
//          distinguish cross-store AMBIGUITY from NOT-FOUND without parsing message
//          text; the message text itself is unchanged (pinned by tests). (b) nextSeqGuess
//          widens its max-seq scan from the two live stores to BOTH stores AND BOTH
//          archive directories via the new exported storeScanDirs() — a same-day id that
//          left a live store through archiveTickets (--days 0) or sits pending restore
//          no longer lets create mint a colliding id (the U-20261126-003 double-assignment
//          shape). EEXIST retry loops unchanged as the concurrency backstop.
// v1.15.0 (2026-11-05, spec docs/designs/2026-11-04-project-loss-hardening-design.md
//          §5.3, T-20261104-004 item 3 — ticket-store durability): createTicket
//          closes the empty-file crash window and learns duplicate refusal.
//          (1) Atomic create-with-content: the wx-created EMPTY file + rename
//          dance (a crash between the two left a zero-byte .yaml that wedged
//          listTickets and silently consumed the id) is replaced by
//          write-to-temp + linkSync(tmp, final) — link is atomic and fails
//          EEXIST on an id collision, so the id probe and the content write are
//          ONE step; the temp file is unlinked on both paths. Platforms that
//          reject link() fall back to the historical wx+rename dance behind a
//          documented try/catch (design §9 Windows divergence row).
//          (2) The allocation loop now runs under withTicketLock, so the seq
//          guess and the create serialize against archive/move (design §5.3).
//          (3) Duplicate-content refusal (DEC-20261104-02 ruling 5): an exact
//          normalized-title match (lowercase, whitespace-collapsed) across BOTH
//          stores throws DuplicateTicketError naming the existing id — the
//          2026-11-03 rollback duplicated T-20261103-008/-009 because re-filing
//          a ticket whose original survived was silent. The override belongs to
//          the CLI surface only (--allow-duplicate in scripts/ticket.ts); the
//          store-level refusal is the default so the MCP create path inherits
//          it. v1.14.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §4.5, Phase 3.5): createTicket gains the optional `hub` delegation-
//          target metadata field (ticket-schema v1.11.0) — written verbatim from
//          `ticket.ts create --hub <name>`; the UNAVAILABLE refusal itself lives
//          in the CLI create path (scripts/ticket.ts), not the store.
// v1.13.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md §5,
//          Phase 3a kanban core): reprioritizeTicket — priority-only mutation under
//          the shared ticket lock, governed by helpers/reprioritize.ts (actor caps,
//          P0 user-only, 3-strike ledger in .pipeline-state/hub-reprioritize-strikes.json)
//          with an opts.ownerProject ownership check for the MCP gateway path; every
//          change appends a history[] action entry {action: reprioritize, actor, from, to}.
//          autoReadySev1Ticket — the SEV1 bypass-triage: an SEV1 upstream ticket is
//          auto-readied (triage=ready, backlog moves to waiting) with a history[]
//          marker; SEV2/SEV3/no-sev tickets are refused (negative-tested). Also
//          loadKanbanAliases (docs/templates/hub-kanban-aliases.json loader with the
//          schema-validated shape) and repair-history action-entry transparency.
// v1.12.0 (2026-10-08, ticket KST unification): ids, created_at, history.at and
//          not_before read as Korea Standard Time via helpers/kst-time.ts; existing
//          UTC 'Z' timestamps stay valid. The --next sort compares Date.parse values
//          (lexical comparison mis-ordered mixed Z and +09:00 strings).
// v1.11.0 (2026-10-07, U-20261006 runner batch): moveTicketUnlocked validates
//          the mutated ticket before the atomic write — the schema invariants
//          were read-path-only, so a move could write a state (upstream
//          inbox+waiting) that no ticket.ts command could then read or
//          transition (the file wedged until a hand repair).
// v1.10.1 (2026-10-04): provenance comment path updated — docs/superpowers/specs moved under docs/archive/superpowers (docs consolidation).
// v1.10.0 (2026-10-04, spec docs/designs/2026-10-04-ticket-archive-design.md): archive — a done
//           ticket dwells >= DEFAULT_ARCHIVE_DAYS (7) days, then archiveTickets renames it into
//           <store>/archive (tickets/archive for the ephemeral service store,
//           tickets/governance/archive for the tracked governance store) as a pure move with no
//           content change; doneAtOf derives completion from history (never file mtime);
//           restoreTicket reverses one move; resolveTicketLocation falls back to the archive
//           directories so show/move keep finding archived ids.
// v1.9.0 (2026-10-02, T-20261002-010 M10): the upstream resolution walk for kind manual skips the service-runner running hop — backlog -> waiting -> review -> done (design §5.1).
// v1.8.0 (2026-10-02, T-20261002-003/-005): withTicketLock — shared per-directory ticket
//           lock (owner token, fail-closed, atomic stale takeover) wrapping every
//           existing-ticket mutation, closing the H4 lost-update class against the server
//           merge path; setUpstreamTriage/setUpstreamResolution validate the whole
//           operation BEFORE any write and the resolution walk is resumable (H2).
// v1.7.0 (2026-10-01, T-20261001-017): readTicketRaw — parse WITHOUT validateTicket so a
//           corrupt/hand-edited ticket can be rendered for repair (ticket.ts show fallback).
// v1.6.0 (2026-10-01, T-20261001-016): setUpstreamTriage / setUpstreamResolution — PM triage
//           and reply-back for upstream request tickets (design §12); requester-controlled
//           upstream fields are never touched by either function.
// v1.5.0 (2026-10-01): widen ID pattern to accept U-YYYYMMDD-NNN upstream
//           request tickets (design 2026-10-01-upstream-request-mcp-design.md).
// @l2-propagate: false
// ticket-store.ts — Atomic file I/O for the Phase A ticket queue. Every function
// takes an explicit directory/path so callers (CLI, skill, tests) never assume a
// fixed workspace location.
// Design: docs/archive/superpowers/specs/2026-07-16-service-ticket-kanban-design.md,
//         docs/designs/2026-10-02-upstream-review-backlog-remediations-design.md (§A)

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  openSync,
  closeSync,
  statSync,
  rmSync,
  linkSync,
  unlinkSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { join, dirname, basename, relative, resolve, isAbsolute } from "node:path";
import { load, dump, JSON_SCHEMA } from "js-yaml";
import {
  CURRENT_SCHEMA_VERSION,
  canTransition,
  validateCatalog,
  validateKanbanAliases,
  validateTicket,
  DEFAULT_KANBAN_ALIASES,
  type Catalog,
  type KanbanAliases,
  type HistoryEntry,
  type Kind,
  type Priority,
  type Status,
  type Ticket,
  type UpstreamBlock,
  isActionEntry,
} from "./ticket-schema.ts";
import {
  checkReprioritize,
  isFrozen,
  loadStrikes,
  recordStrike,
  strikeKeyFor,
  ReprioritizeRefusedError,
  FROZEN_THRESHOLD,
  PRIORITY_LEVEL,
  type ReprioritizeActor,
} from "./reprioritize.ts";
import { kstDate, kstIso } from "./kst-time.ts";

const MAX_YAML_BYTES = 64 * 1024;
const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

function loadYamlCapped<T>(path: string): T {
  const stat = statSync(path);
  if (stat.size > MAX_YAML_BYTES)
    throw new Error(`[ticket-store] refusing to parse oversized YAML (${stat.size} bytes): ${path}`);
  return load(readFileSync(path, "utf-8"), { schema: JSON_SCHEMA }) as T;
}

/** Ticket id shape enforced at the store boundary (T-20260926-026c): ids reach
 * `join(dir, `${id}.yaml`)`, so an unvalidated id is a path-escape class — the
 * MCP governance server already enforces this pattern (mcp-governance-server.ts),
 * the store must not be weaker than its own tool wrapper. Widened in v1.5.0 to
 * accept upstream request IDs (U-YYYYMMDD-NNN; design 2026-10-01). */
const TICKET_ID_PATTERN = /^[TU]-\d{8}-\d{3,4}$/;

function ticketPath(dir: string, id: string): string {
  if (!TICKET_ID_PATTERN.test(id)) {
    throw new Error(
      `[ticket-store] invalid ticket id: ${JSON.stringify(id)} — expected T-YYYYMMDD-NNN or U-YYYYMMDD-NNN`,
    );
  }
  return join(dir, `${id}.yaml`);
}

function writeTicketAtomic(dir: string, ticket: Ticket): void {
  mkdirSync(dir, { recursive: true });
  const finalPath = ticketPath(dir, ticket.id);
  const tmpPath = `${finalPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, dump(ticket), "utf-8");
  renameSync(tmpPath, finalPath);
}

// ——— T-20261002-005 (H4): shared ticket lock ———
// The server's merge path and this store's read-modify-write mutations previously
// used different (or no) locks, so concurrent processes could silently drop each
// other's writes (lost triage, lost duplicates entry, lost resolution). Every
// existing-ticket mutation now runs under ONE per-directory mkdir lock, shared
// with the server by import. Fail-CLOSED on timeout: ticket mutations are
// sub-second, and a silent fail-open is exactly the lost-update class this closes.
const TICKET_LOCK_STALE_MS = 30_000;
const TICKET_LOCK_POLL_MS = 20;

function ticketLockTimeoutMs(): number {
  const raw = process.env.TICKET_LOCK_TIMEOUT_MS;
  if (raw === undefined || raw === "") return 5000;
  if (/^\d{1,6}$/.test(raw.trim())) return parseInt(raw, 10);
  return 5000;
}

function readLockOwner(lockDir: string): string {
  try {
    const owner = JSON.parse(readFileSync(join(lockDir, "owner"), "utf-8")) as { pid?: number; holder?: string };
    return `pid ${owner.pid ?? "?"} (${owner.holder ?? "unknown"})`;
  } catch {
    return "unknown holder";
  }
}

/** Runs `fn` while holding the per-directory ticket lock (`<dir>/.ticket-lock`).
 * Stale locks (>30s, crashed holder) are taken over by ATOMIC RENAME — exactly one
 * waiter wins the rename, so two waiters can never both "remove" the same lock.
 * Release only removes a lock whose owner token still matches ours, so a holder
 * whose lock was stolen after a pathological >30s operation cannot delete the
 * new holder's lock. NOT re-entrant: nested calls deadlock on the timeout. */
export function withTicketLock<T>(dir: string, holder: string, fn: () => T): T {
  return withSingleTicketLock(dir, holder, fn);
}

/** v1.18.0 (T-20261129-016): single-directory lock body extracted from
 * withTicketLock so the pair lock can compose two acquisitions. Semantics
 * byte-identical to the historical withTicketLock (stale takeover, owner
 * token release, poll deadline). */
function withSingleTicketLock<T>(lockParent: string, holder: string, fn: () => T): T {
  mkdirSync(lockParent, { recursive: true });
  const lockDir = join(lockParent, ".ticket-lock");
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + ticketLockTimeoutMs();
  for (;;) {
    try {
      mkdirSync(lockDir);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      // Stale takeover ONLY for a lock older than TICKET_LOCK_STALE_MS — a fresh
      // lock belongs to an active holder, and renaming it away would break the
      // mutual exclusion this lock exists to provide.
      let stale = false;
      try {
        stale = Date.now() - statSync(lockDir).mtimeMs > TICKET_LOCK_STALE_MS;
      } catch {
        /* vanished between EEXIST and stat — loop and retry mkdir */
      }
      if (stale) {
        try {
          // Atomic takeover: the rename succeeds for exactly one waiter.
          const stalePath = `${lockDir}.stale-${process.pid}-${Date.now()}`;
          renameSync(lockDir, stalePath);
          rmSync(stalePath, { recursive: true, force: true });
          continue;
        } catch {
          /* another waiter won the rename, or already removed it — wait */
        }
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `[ticket-store] could not acquire the ticket lock at ${lockDir} within ${ticketLockTimeoutMs()}ms ` +
            `(held by ${readLockOwner(lockDir)}) — retry, and check for a stuck server process`,
        );
      }
      Bun.sleepSync(TICKET_LOCK_POLL_MS);
    }
  }
  try {
    writeFileSync(join(lockDir, "owner"), JSON.stringify({ pid: process.pid, token, holder, at: kstIso() }), "utf-8");
  } catch {
    /* the lock was stolen between mkdir and owner write — release below is a no-op */
  }
  try {
    return fn();
  } finally {
    try {
      const owner = JSON.parse(readFileSync(join(lockDir, "owner"), "utf-8")) as { token?: string };
      if (owner.token === token) rmSync(lockDir, { recursive: true, force: true });
    } catch {
      /* lock already gone (stale-taken) — nothing to release */
    }
  }
}

/** v1.18.0 (T-20261129-016): pair-scoped lock for store operations that read or
 * allocate across BOTH live stores — the same pair `storeScanDirs` derives.
 * The id namespace is store-pair-wide (v1.4.1/v1.16.0 scans) but the historical
 * per-directory lock let a service create (tickets/.ticket-lock) and a
 * governance create (tickets/governance/.ticket-lock) run concurrently against
 * one namespace: both could guess the same seq and both succeed past the
 * linkSync EEXIST backstop (different target paths never collide) — a
 * duplicate id across stores. Both live-store locks are taken in CANONICAL
 * order (service first, governance second — every caller goes through this one
 * function, so the acquisition order is total and deadlock-free) and released
 * in reverse. Archives stay unlocked: their writers (archive/restore) carry
 * their own discipline, and the candidate-existence guard in
 * createTicketUnlocked is the last-mile backstop. */
export function withTicketPairLock<T>(dir: string, holder: string, fn: () => T): T {
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  const serviceDir = basename(dir) === "governance" ? dirname(dir) : dir;
  return withSingleTicketLock(serviceDir, holder, () => withSingleTicketLock(governanceDir, holder, fn));
}

/** T-20261001-017 — raw parse WITHOUT validateTicket. The repair path for a corrupt or
 * hand-edited ticket: `ticket.ts show` falls back to this when validation fails, so the PM
 * can see (and hand-fix) the file instead of hitting a schema error. Returns the parsed
 * object as-is; the caller owns the untrusted-rendering duty. */
export function readTicketRaw(dir: string, id: string): Ticket {
  const path = ticketPath(dir, id);
  if (!existsSync(path)) throw new Error(`[ticket-store] ticket not found: ${id}`);
  return loadYamlCapped<Ticket>(path);
}

export function readTicket(dir: string, id: string): Ticket {
  const path = ticketPath(dir, id);
  if (!existsSync(path)) throw new Error(`[ticket-store] ticket not found: ${id}`);
  const obj = loadYamlCapped<unknown>(path);
  validateTicket(obj);
  return obj;
}

export function listTickets(dir: string, filter?: { status?: Status; kind?: Kind; ready?: boolean }): Ticket[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith(".yaml") && !f.includes(".tmp-"));
  const tickets = files.map((f) => {
    const obj = loadYamlCapped<unknown>(join(dir, f));
    validateTicket(obj);
    return obj;
  });
  const READY_STATUSES: Status[] = ["backlog", "waiting"];
  return tickets.filter(
    (t) =>
      (filter?.status === undefined || t.status === filter.status) &&
      (filter?.kind === undefined || t.kind === filter.kind) &&
      (filter?.ready !== true ||
        (READY_STATUSES.includes(t.status) && (t.not_before === undefined || t.not_before <= kstDate()))),
  );
}

/** KST-normalized (supersedes the UTC choice of T-20261004-015, design
 * docs/designs/2026-10-08-ticket-kst-timezone-design.md): ticket ids, created_at,
 * history.at and the --ready not_before filter all read as KST dates. Existing UTC
 * 'Z' timestamps and ids remain valid; comparisons use Date.parse, not strings. */
function todayPrefix(): string {
  return `T-${kstDate().replace(/-/g, "")}`;
}

/** Store-pair scan set for id allocation (v1.16.0, T-20261127-001b / spec §4):
 * BOTH live stores AND BOTH archive directories, derived from either store
 * ("in both directions" — `dir` may be the governance store or the service
 * store). Scanning the archives closes the allocation blind spot where a
 * same-day id that left a live store through archiveTickets (--days 0) or sits
 * pending restoreTicket let create mint a colliding id — the collision then
 * resurfaces as cross-store ambiguity when the archived twin is restored.
 * Nonexistent directories are skipped by the callers' existsSync guard.
 * Residual documented limit (spec §2): a DIFFERENT checkout on another branch
 * cannot see this tree's files — the EEXIST retry loops remain the backstop. */
export function storeScanDirs(dir: string): string[] {
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  const serviceDir = basename(dir) === "governance" ? dirname(dir) : dir;
  return [serviceDir, governanceDir, archiveDirFor(serviceDir), archiveDirFor(governanceDir)];
}

function nextSeqGuess(dir: string, prefix: string): number {
  // T-20260912-025: ids live in ONE namespace across both ticket directories —
  // move/list resolve an id with governance/ precedence, so a seq guessed from
  // the target directory alone can mint an id that shadows (or is shadowed by)
  // a same-day ticket in the other directory. Always scan both.
  // v1.16.0 (T-20261127-001b): also scan BOTH archive directories (storeScanDirs).
  const dirs = storeScanDirs(dir);
  let max = 0;
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      if (!f.startsWith(prefix) || !f.endsWith(".yaml")) continue;
      // v1.4.1 (2026-10-01 review M1): read to the end of the digit run — the
      // fixed 3-char slice truncated 4-digit ids (e.g. T-20260912-1000.yaml)
      // to their first 3 digits, so max-seq guesses started over low and
      // burned collision retries. (Collisions still self-corrected via the
      // `wx` retry; this just stops wasting scans.)
      const seqMatch = /^T-\d{8}-(\d+)\.yaml$/.exec(f);
      const n = seqMatch ? parseInt(seqMatch[1], 10) : NaN;
      if (!Number.isNaN(n) && n > max) max = n;
    }
  }
  return max + 1;
}

export interface CreateTicketInput {
  kind: Kind;
  service?: string;
  title?: string;
  inputs?: Record<string, string>;
  priority: Priority;
  not_before?: string;
  /** v1.14.0 (hub-consolidation §4.5): delegation target hub metadata
   * (`--hub <name>`); optional, validated co-<slug> by the ticket schema. */
  hub?: string;
  /** v1.17.0 (T-20261129-013): multi-paragraph manual-ticket context
   * (`--description "<text>"`); optional, validated (non-empty, ≤2000 chars)
   * by the ticket schema when present. Written only by the manual CLI path. */
  description?: string;
}

export interface CreateTicketOptions {
  /** v1.15.0 (DEC-20261104-02 ruling 5): bypass the duplicate-title refusal.
   * Deliberately NOT a store-level flag by default — refusal is the default at
   * the shared store so the MCP create path inherits it, and the override
   * belongs to the human-facing CLI surface only (ticket.ts --allow-duplicate)
   * for the legitimate re-file-after-archive case. */
  allowDuplicate?: boolean;
}

/** v1.15.0 (project-loss-hardening design §5.3c, DEC-20261104-02 ruling 5) —
 * typed duplicate-content refusal. Carries the id of the existing ticket so
 * the CLI can point the operator at it directly. */
export class DuplicateTicketError extends Error {
  readonly existingId: string;
  constructor(existingId: string, candidateTitle: string) {
    super(
      `[ticket-store] duplicate ticket refused: a ticket with the same normalized title already exists — ` +
        `${existingId} ("${candidateTitle}"). Re-filing an existing ticket is the 2026-11-03 rollback ` +
        `duplication shape; if this is the legitimate re-file-after-archive case, re-run with --allow-duplicate`,
    );
    this.name = "DuplicateTicketError";
    this.existingId = existingId;
  }
}

/** Duplicate-title normalization (design §5.3c): lowercase + collapse whitespace.
 * Exact normalized match only — similarity thresholds were rejected for v1 to
 * keep false positives at zero. */
function normalizeTitleForDuplicateCheck(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Scans BOTH stores (same sibling layout as nextSeqGuess) for an existing
 * ticket whose normalized title equals the candidate's. Refusal condition per
 * design §5.3c: exact normalized-title match, and when both sides carry
 * `inputs`, the inputs must be equal too. Manual tickets carry no inputs, and
 * service tickets carry no title, so in practice the title match is the
 * deciding signal; the inputs clause only tightens the service-shaped edge.
 * The scan is deliberately TOLERANT of store noise (per-file try/catch instead
 * of listTickets' strict validate-all): a corrupt or invalid ticket file is a
 * known store state with its own repair path (readTicketRaw), and one bad file
 * must not wedge every subsequent create with an unrelated schema error — a
 * file that does not validate carries no trustworthy title, so skipping it
 * cannot mask a real duplicate. */
function findDuplicateByTitle(dir: string, input: CreateTicketInput): Ticket | null {
  if (input.title === undefined) return null;
  const dirs = basename(dir) === "governance" ? [dir, dirname(dir)] : [dir, join(dir, "governance")];
  const candidate = normalizeTitleForDuplicateCheck(input.title);
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      if (!f.endsWith(".yaml") || f.includes(".tmp-")) continue;
      let t: Ticket;
      try {
        const obj = loadYamlCapped<unknown>(join(d, f));
        validateTicket(obj);
        t = obj;
      } catch {
        continue; // corrupt/invalid store noise — not a duplicate signal
      }
      if (t.title === undefined) continue;
      if (normalizeTitleForDuplicateCheck(t.title) !== candidate) continue;
      if (input.inputs !== undefined && t.inputs !== undefined) {
        const a = JSON.stringify(input.inputs);
        const b = JSON.stringify(t.inputs);
        if (a !== b) continue;
      }
      return t;
    }
  }
  return null;
}

/** Creates a ticket file with a collision-safe ID: computes a candidate seq from a
 * directory scan, then attempts an atomic create-with-content via `linkSync`
 * (fails EEXIST on an id collision — no empty-file window), retrying on EEXIST.
 * v1.15.0: the whole operation runs under the shared ticket lock, and an exact
 * normalized-title duplicate across both stores is refused (DuplicateTicketError)
 * unless opts.allowDuplicate is set.
 * v1.18.0 (T-20261129-016): the lock is PAIR-scoped (withTicketPairLock) — the
 * allocation scan reads both live stores, so the mutual exclusion must cover
 * both; the historical per-target-directory lock let service and governance
 * creates race one namespace under different locks. */
export function createTicket(dir: string, input: CreateTicketInput, opts: CreateTicketOptions = {}): Ticket {
  return withTicketPairLock(dir, "create", () => createTicketUnlocked(dir, input, opts));
}

/** Core create — caller MUST already hold the ticket lock (see withTicketLock). */
function createTicketUnlocked(dir: string, input: CreateTicketInput, opts: CreateTicketOptions): Ticket {
  mkdirSync(dir, { recursive: true });
  // v1.15.0: duplicate refusal BEFORE any id is allocated — the 2026-11-03
  // rollback duplicated T-20261103-008/-009 by silently re-filing tickets whose
  // originals had survived. Refusal is store-level (DEC-20261104-02 ruling 5).
  if (!opts.allowDuplicate) {
    const dup = findDuplicateByTitle(dir, input);
    if (dup !== null) throw new DuplicateTicketError(dup.id, dup.title ?? "");
  }
  const prefix = todayPrefix();
  const MAX_ATTEMPTS = 50;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seq = nextSeqGuess(dir, prefix) + attempt;
    const id = `${prefix}-${String(seq).padStart(3, "0")}`;
    const path = ticketPath(dir, id);
    // v1.18.0 (T-20261129-016): candidate existence guard — bump until free.
    // The scan (nextSeqGuess) and the write are not atomic against writers
    // that materialize files without going through this loop's linkSync
    // (restoreTicket, repair tooling, an out-of-band copy landing between the
    // readdir and the write): a candidate whose path existsSync at write time
    // is skipped, never overwritten. The linkSync EEXIST below remains the
    // concurrency backstop; this guard catches the missed-scan shapes.
    if (existsSync(path)) continue;
    const ticket: Ticket = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id,
      kind: input.kind,
      service: input.kind === "service" ? input.service : undefined,
      title: input.title,
      inputs: input.inputs,
      priority: input.priority,
      not_before: input.not_before,
      hub: input.hub,
      description: input.description,
      status: "backlog",
      attempts: 0,
      created_at: kstIso(),
      history: [{ at: kstIso(), from: null, to: "backlog" }],
      result: null,
      error: null,
    };
    validateTicket(ticket);
    // v1.15.0: atomic create-with-content. linkSync atomically materializes the
    // FULLY-FORMED file at the final path and fails with EEXIST when the id was
    // taken concurrently — replacing both the wx probe and the content rename,
    // so the empty-file crash window (a crash between wx-create and rename left
    // a zero-byte .yaml that wedged listTickets and consumed the id) is closed.
    const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}-${attempt}`;
    writeFileSync(tmpPath, dump(ticket), "utf-8");
    try {
      linkSync(tmpPath, path);
      try {
        unlinkSync(tmpPath);
      } catch {
        /* best-effort temp cleanup */
      }
      return ticket;
    } catch (err: unknown) {
      try {
        unlinkSync(tmpPath);
      } catch {
        /* already unlinked or vanished */
      }
      if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
      // Documented fallback (design §5.3 / §9): a platform that rejects link()
      // falls back to the historical wx + atomic-rename dance. The empty-file
      // window re-opens only on those platforms and only on a crash between the
      // two calls — recorded as an accepted residual risk, one code path.
      let fd: number;
      try {
        fd = openSync(path, "wx");
      } catch (fallbackErr: unknown) {
        if ((fallbackErr as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw fallbackErr;
      }
      closeSync(fd);
      writeTicketAtomic(dir, ticket); // overwrite the empty wx-created file with real content
      return ticket;
    }
  }
  throw new Error(`[ticket-store] could not allocate a ticket id after ${MAX_ATTEMPTS} attempts`);
}

/** Typed cross-store ambiguity (v1.16.0, T-20261127-001a / spec §3.1): thrown by
 * resolveTicketLocation when a bare id exists in BOTH live stores or BOTH archive
 * directories. Carries the conflicting paths so drift-style consumers can report
 * AMBIGUITY as a provenance problem (naming both locations) instead of mistaking
 * it for a loss. The message text is unchanged from the historical plain-Error form
 * (ticket-id-namespacing tests pin its content). */
export class AmbiguousTicketError extends Error {
  readonly id: string;
  /** Both conflicting file paths (governance path first, matching the message). */
  readonly locations: string[];
  /** Whether the id is double-resident in the live stores or in the archives. */
  readonly scope: "stores" | "archives";
  constructor(id: string, locations: string[], scope: "stores" | "archives", message: string) {
    super(message);
    this.name = "AmbiguousTicketError";
    this.id = id;
    this.locations = locations;
    this.scope = scope;
  }
}

/** Maps a CLI-level id to the store that owns it (T-20261001-009). Service and
 * governance tickets share the `T-YYYYMMDD-NNN` id format but live in different
 * directories, so a bare id can be ambiguous. Accepts the explicit forms
 * `service/<id>` and `governance/<id>`; a bare id resolves only when it exists
 * in exactly one store, and throws naming both paths otherwise.
 * v1.10.0: when the live stores miss, the two archive directories
 * (`<store>/archive`) are searched — an archived ticket resolves to its owning
 * store with `archived: true`, so `show`/`move` keep working after archiving. */
export interface TicketLocation {
  dir: string;
  kind: Kind;
  id: string;
  archived: boolean;
}

export function resolveTicketLocation(serviceDir: string, governanceDir: string, id: string): TicketLocation {
  const explicit = /^(service|governance)\/([TU]-\d{8}-\d{3,4})$/.exec(id);
  if (explicit) {
    // T-20261001-016: upstream request tickets (U-) are kind: manual by schema —
    // an explicit service/ prefix on a U- id is a caller error, not a lookup miss.
    if (explicit[1] === "service" && explicit[2].startsWith("U-")) {
      throw new Error(
        `[ticket-store] upstream request tickets (${explicit[2]}) are kind: manual — use 'governance/${explicit[2]}' or the bare id`,
      );
    }
    const dir = explicit[1] === "governance" ? governanceDir : serviceDir;
    const kind: Kind = explicit[1] === "governance" ? "manual" : "service";
    if (existsSync(join(dir, `${explicit[2]}.yaml`))) {
      return { dir, kind, id: explicit[2], archived: false };
    }
    if (existsSync(join(archiveDirFor(dir), `${explicit[2]}.yaml`))) {
      return { dir: archiveDirFor(dir), kind, id: explicit[2], archived: true };
    }
    throw new Error(
      `[ticket-store] ticket not found: ${explicit[2]} (looked in ${join(dir, explicit[2] + ".yaml")} and ${join(archiveDirFor(dir), explicit[2] + ".yaml")})`,
    );
  }
  if (!TICKET_ID_PATTERN.test(id)) {
    throw new Error(
      `[ticket-store] invalid ticket id: ${JSON.stringify(id)} — expected T-YYYYMMDD-NNN (optionally prefixed service/<id> or governance/<id>)`,
    );
  }
  const servicePath = join(serviceDir, `${id}.yaml`);
  const governancePath = join(governanceDir, `${id}.yaml`);
  const serviceArchivePath = join(archiveDirFor(serviceDir), `${id}.yaml`);
  const governanceArchivePath = join(archiveDirFor(governanceDir), `${id}.yaml`);
  const inService = existsSync(servicePath);
  const inGovernance = existsSync(governancePath);
  if (inService && inGovernance) {
    throw new AmbiguousTicketError(
      id,
      [governancePath, servicePath],
      "stores",
      `[ticket-store] ambiguous ticket id ${id}: it exists in BOTH stores — ` +
        `${governancePath} and ${servicePath}. ` +
        `Re-run with 'governance/${id}' or 'service/${id}' to pick one.`,
    );
  }
  if (inGovernance) return { dir: governanceDir, kind: "manual", id, archived: false };
  if (inService) return { dir: serviceDir, kind: "service", id, archived: false };
  const inServiceArchive = existsSync(serviceArchivePath);
  const inGovernanceArchive = existsSync(governanceArchivePath);
  if (inServiceArchive && inGovernanceArchive) {
    throw new AmbiguousTicketError(
      id,
      [governanceArchivePath, serviceArchivePath],
      "archives",
      `[ticket-store] ambiguous ticket id ${id}: it exists in BOTH archives — ` +
        `${governanceArchivePath} and ${serviceArchivePath}. ` +
        `Re-run with 'governance/${id}' or 'service/${id}' to pick one.`,
    );
  }
  // Archived ids resolve to the ARCHIVE directory as the containing dir, so
  // readTicket/moveTicket operate on the real file (review C1, 2026-10-04).
  if (inGovernanceArchive) return { dir: archiveDirFor(governanceDir), kind: "manual", id, archived: true };
  if (inServiceArchive) return { dir: archiveDirFor(serviceDir), kind: "service", id, archived: true };
  throw new Error(
    `[ticket-store] ticket not found: ${id} (looked in ${servicePath}, ${governancePath}, ${serviceArchivePath} and ${governanceArchivePath})`,
  );
}

export interface MoveOptions {
  force?: boolean;
  error?: string;
  /** Outcome summary written to the ticket's `result` field on a `done` transition.
   * The CLI requires a non-empty value for `move <id> done` (T-20260912-023). */
  result?: string;
}

/**
 * Retry budget: a failed ticket may be re-queued (`failed -> waiting`) at most
 * this many times before the store refuses and demands escalation
 * (T-20260926-021, design docs/designs/2026-09-26-runner-lock-retry-enforcement-design.md D2).
 * Previously attempts incremented forever and the "one retry, then escalate"
 * rule lived only in runner-prompt prose. `--force` remains the documented
 * escape; `ticket.ts doctor` surfaces tickets at/over the cap.
 */
export const DEFAULT_ATTEMPTS_CAP = 2;

export function moveTicket(dir: string, id: string, to: Status, opts: MoveOptions = {}): Ticket {
  return withTicketLock(dir, `move:${id}`, () => moveTicketUnlocked(dir, id, to, opts));
}

/** Core transition — caller MUST already hold the ticket lock (see withTicketLock). */
function moveTicketUnlocked(dir: string, id: string, to: Status, opts: MoveOptions = {}): Ticket {
  const ticket = readTicket(dir, id);
  const from = ticket.status;
  if (!opts.force && !canTransition(from, to)) {
    throw new Error(`[ticket-store] transition ${from} -> ${to} is not allowed for ${id} (use --force to override)`);
  }
  const isRetry = from === "failed" && to === "waiting";
  const nextAttempts = isRetry ? ticket.attempts + 1 : ticket.attempts;
  if (isRetry && nextAttempts > DEFAULT_ATTEMPTS_CAP && !opts.force) {
    throw new Error(
      `[ticket-store] ${id} has exhausted its retry budget (this would be attempt ${nextAttempts}, cap ${DEFAULT_ATTEMPTS_CAP}) — escalate to a human instead of re-queuing (use --force to override)`,
    );
  }
  ticket.status = to;
  ticket.history.push({ at: kstIso(), from, to });
  if (isRetry) ticket.attempts = nextAttempts;
  if (to === "failed" && opts.error !== undefined) ticket.error = opts.error;
  if (to === "done" && opts.result !== undefined) ticket.result = opts.result;
  // v1.11.0 (U-20261006 runner batch): validate the mutated ticket BEFORE the
  // write. The schema invariants are read-path-only otherwise, so a move could
  // write a state (e.g. upstream inbox+waiting) that NO ticket.ts command could
  // then read or transition — the file wedged until a hand repair.
  validateTicket(ticket);
  writeTicketAtomic(dir, ticket);
  return ticket;
}

/** T-20261001-016 — PM triage of an upstream request (pm-gateway-workflow §3.12).
 * Sets `upstream.triage` and moves the status in step: inbox -> backlog, ready -> waiting.
 * Human-in-the-loop: a `flagged: true` ticket is never promoted to ready without
 * `confirmReviewed` (the CLI surfaces this as --confirm-reviewed). Only the triage
 * field and the status change — every requester-controlled upstream field is immutable.
 * T-20261002-003 (H2): the whole operation is validated BEFORE anything is written —
 * a done ticket refuses both triage values, and a ready promotion from a status
 * without a forward edge to waiting (e.g. review) throws with nothing mutated.
 * T-20261002-007 (M2): triage + status + history hop land in ONE atomic write so the
 * file never rests in a state the schema invariants reject (e.g. ready+backlog). */
export function setUpstreamTriage(
  dir: string,
  id: string,
  triage: "inbox" | "ready",
  opts: { confirmReviewed?: boolean } = {},
): Ticket {
  return withTicketLock(dir, `triage:${id}`, () => {
    const ticket = readTicket(dir, id);
    if (!ticket.upstream) throw new Error(`[ticket-store] ${id} is not an upstream ticket (no upstream block)`);
    if (ticket.status === "done") {
      throw new Error(`[ticket-store] ${id} is done — a closed request is never re-triaged`);
    }
    if (triage === "ready" && ticket.upstream.flagged && !opts.confirmReviewed) {
      throw new Error(
        `[ticket-store] ${id} is flagged for human review — promote to ready only with confirmReviewed (--confirm-reviewed)`,
      );
    }
    const target: Status = triage === "ready" ? "waiting" : "backlog";
    if (ticket.status !== target && triage === "ready" && !canTransition(ticket.status, target)) {
      throw new Error(
        `[ticket-store] transition ${ticket.status} -> ${target} is not allowed for ${id} (ready promotion refused, nothing written)`,
      );
    }
    ticket.upstream.triage = triage;
    if (ticket.status !== target) {
      // The adjacency map has no backward edge, so an inbox demotion from a
      // waiting/review ticket needs --force. This is a demotion (never skips a
      // forward gate) and the triage field + this history entry carry the audit trail.
      ticket.history.push({ at: kstIso(), from: ticket.status, to: target });
      ticket.status = target;
    }
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

/** T-20261001-016 — record the PM's resolution on an upstream request and close the
 * ticket (pm-gateway-workflow §3.12 step 8). Walks the LEGAL adjacency path to done
 * (backlog -> waiting -> running -> review -> done; failed re-enters at waiting) —
 * never a --force jump, so every hop lands in the history. Writes the outcome into
 * `upstream.resolution` AND the ticket `result` field (the done-transition summary
 * the CLI requires). Requester-controlled upstream fields stay untouched.
 * T-20261002-003 (H2): the full hop chain is validated with canTransition BEFORE
 * anything is written, and the whole walk lands in ONE atomic write — a crash can no
 * longer strand a resolution on a not-done ticket. A ticket that ALREADY carries a
 * resolution but is not yet done (legacy hand-edit or pre-1.8.0 crash) resumes the
 * walk instead of being refused; only status done + existing resolution is
 * "never re-resolved". */
export function setUpstreamResolution(
  dir: string,
  id: string,
  resolution: NonNullable<UpstreamBlock["resolution"]>,
  summary: string,
): Ticket {
  return withTicketLock(dir, `resolve:${id}`, () => {
    const ticket = readTicket(dir, id);
    if (!ticket.upstream) throw new Error(`[ticket-store] ${id} is not an upstream ticket (no upstream block)`);
    if (ticket.status === "done") {
      if (ticket.upstream.resolution) {
        throw new Error(`[ticket-store] ${id} already carries a resolution — a closed request is never re-resolved`);
      }
      throw new Error(`[ticket-store] ${id} is already done`);
    }
    // M10 (T-20261002-010): kind manual never enters the service-runner 'running' hop —
    // design §5.1 maps investigation to review, reached directly from waiting.
    const order: Status[] =
      ticket.kind === "manual"
        ? ["backlog", "waiting", "review", "done"]
        : ["backlog", "waiting", "running", "review", "done"];
    let hop: Status = ticket.status;
    const chain: Status[] = [];
    while (hop !== "done") {
      const next: Status = hop === "failed" ? "waiting" : order[order.indexOf(hop) + 1];
      if (!next || !canTransition(hop, next)) {
        throw new Error(`[ticket-store] ${id}: no legal hop from ${hop} toward done (nothing written)`);
      }
      chain.push(next);
      hop = next;
    }
    // Preserve moveTicket's retry-budget rule for the failed -> waiting hop.
    if (ticket.status === "failed" && ticket.attempts + 1 > DEFAULT_ATTEMPTS_CAP) {
      throw new Error(
        `[ticket-store] ${id} has exhausted its retry budget (attempts ${ticket.attempts}, cap ${DEFAULT_ATTEMPTS_CAP}) — escalate to a human instead of re-queuing (use --force to override)`,
      );
    }
    if (!ticket.upstream.resolution) {
      ticket.upstream.resolution = resolution;
    }
    let from: Status = ticket.status;
    for (const to of chain) {
      ticket.history.push({ at: kstIso(), from, to });
      from = to;
    }
    ticket.status = "done";
    ticket.result = summary;
    // Keep attempts equal to its definition (failed → waiting hop count) — a failed
    // ticket re-entering through waiting adds one hop, same as moveTicket does.
    ticket.attempts = ticket.history.filter((h) => h.from === "failed" && h.to === "waiting").length;
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

// ── v1.13.0: delegation kanban alias layer (hub-consolidation design §5) ──────

/** Relative path of the machine-readable alias table (design §5.1). */
export const KANBAN_ALIASES_RELATIVE_PATH = join("docs", "templates", "hub-kanban-aliases.json");

/** Loads and shape-validates the delegation kanban alias table. A missing file (unit-test
 * temp workspaces) falls back to DEFAULT_KANBAN_ALIASES; a PRESENT file that fails
 * validation throws — production drift must fail loudly, not silently. */
export function loadKanbanAliases(workspaceRoot: string): KanbanAliases {
  const path = join(workspaceRoot, KANBAN_ALIASES_RELATIVE_PATH);
  if (!existsSync(path)) return DEFAULT_KANBAN_ALIASES;
  const raw: unknown = JSON.parse(readFileSync(path, "utf-8"));
  validateKanbanAliases(raw);
  return raw;
}

/** `at` of the most recent reprioritize action entry on the ticket, if any — the
 * anchor for the spoke +1-level-per-24h window. Only upward moves count as raises. */
function lastRaiseAtOf(ticket: Ticket): string | undefined {
  for (let i = ticket.history.length - 1; i >= 0; i--) {
    const e = ticket.history[i];
    if (!isActionEntry(e) || e.action !== "reprioritize") continue;
    const from = PRIORITY_LEVEL[e.from as Priority];
    const to = PRIORITY_LEVEL[e.to as Priority];
    if (from !== undefined && to !== undefined && to > from) return e.at;
  }
  return undefined;
}

export interface ReprioritizeOptions {
  /** Strike-ledger directory (the gitignored .pipeline-state). Omitting it skips
   * strike recording/freeze checks — pure-cap unit tests; production callers pass
   * `<workspaceRoot>/.pipeline-state`. */
  stateDir?: string;
  /** Ownership check for the MCP gateway path: when set, the ticket's upstream.project
   * must equal it, otherwise the call is refused as not-found (a caller can never
   * read or reprioritize another project's ticket). */
  ownerProject?: string;
  /** Test seam for the 24h window (Date.now() otherwise). */
  nowMs?: number;
}

/** v1.13.0 — priority-only mutation (design §5.2/§5.3). NEVER touches status, content
 * or triage; every change appends a history[] action entry {action: 'reprioritize',
 * actor, from, to} (the existing audit trail). Governance lives in
 * helpers/reprioritize.ts: user unrestricted; hub-pm unrestricted except urgent/P0;
 * spoke-pm +1 level per ticket per 24h, never urgent/P0; violations feed the 3-strike
 * ledger; a frozen project's raises are refused with a typed error. */
export function reprioritizeTicket(
  dir: string,
  id: string,
  to: Priority,
  actor: ReprioritizeActor,
  opts: ReprioritizeOptions = {},
): Ticket {
  return withTicketLock(dir, `reprioritize:${id}`, () => {
    const ticket = readTicket(dir, id);
    if (opts.ownerProject !== undefined) {
      if (!ticket.upstream || ticket.upstream.project !== opts.ownerProject) {
        throw new ReprioritizeRefusedError("not found", "no-op", false);
      }
    }
    const from = ticket.priority;
    const key = strikeKeyFor(actor);
    const raise = PRIORITY_LEVEL[to] - PRIORITY_LEVEL[from];
    // Frozen gate first: a project at 3 violations is refused before any further
    // cap evaluation (and the refused call does not deepen the ledger).
    if (opts.stateDir !== undefined && key !== null && raise > 0) {
      const state = loadStrikes(opts.stateDir);
      if (isFrozen(state, key)) {
        throw new ReprioritizeRefusedError(
          `priority raises from '${key}' are frozen after ${FROZEN_THRESHOLD} cap violations — pending user review (P0 requires user action via ticket.ts; user review lifts the freeze)`,
          "frozen",
          false,
        );
      }
    }
    const verdict = checkReprioritize(actor, from, to, { nowMs: opts.nowMs, lastRaiseAt: lastRaiseAtOf(ticket) });
    if (!verdict.allowed) {
      if (verdict.violation && key !== null && opts.stateDir !== undefined) {
        recordStrike(opts.stateDir, key, {
          at: kstIso(),
          actor,
          attempted: `${from} -> ${to}`,
          reason: verdict.reason,
        });
      }
      throw new ReprioritizeRefusedError(verdict.reason, verdict.code, verdict.violation);
    }
    ticket.priority = to;
    ticket.history.push({ at: kstIso(), action: "reprioritize", actor, from, to });
    // Validate the mutated ticket BEFORE the atomic write (v1.11.0 precedent).
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

/** v1.13.0 — SEV1 bypass-triage (design §5.1): an SEV1 upstream ticket is auto-ready —
 * triage jumps to ready without the human inbox step, backlog moves to waiting in the
 * same atomic write, and a history[] action marker records the bypass. Negative-tested:
 * SEV2/SEV3/no-sev tickets are refused. Guarded like setUpstreamTriage: done tickets are
 * never re-triaged, and a failed ticket must re-enter through the retry budget (move).
 * Idempotent: an already-ready SEV1 ticket is returned unchanged. */
export function autoReadySev1Ticket(dir: string, id: string): Ticket {
  return withTicketLock(dir, `sev1-auto-ready:${id}`, () => {
    const ticket = readTicket(dir, id);
    if (ticket.sev !== "SEV1") {
      throw new Error(
        `[ticket-store] ${id} is not SEV1 — only sev=SEV1 tickets bypass triage (negative rule, design 2026-11-01 §5.1)`,
      );
    }
    if (!ticket.upstream) throw new Error(`[ticket-store] ${id} is not an upstream ticket (no upstream block)`);
    if (ticket.status === "done") {
      throw new Error(`[ticket-store] ${id} is done — a closed request is never re-triaged`);
    }
    if (ticket.status === "failed") {
      throw new Error(
        `[ticket-store] ${id} is failed — re-enter through the retry budget (ticket.ts move) before the SEV1 bypass applies`,
      );
    }
    if (ticket.upstream.triage === "ready") return ticket;
    const now = kstIso();
    ticket.history.push({
      at: now,
      action: "sev1-auto-ready",
      actor: "sev-policy",
      from: ticket.upstream.triage,
      to: "ready",
    });
    ticket.upstream.triage = "ready";
    if (ticket.status === "backlog") {
      // triage↔status invariant: ready ⇒ waiting|running|review|done.
      ticket.history.push({ at: now, from: "backlog", to: "waiting" });
      ticket.status = "waiting";
    }
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

/** Pulls the highest-priority waiting service ticket (urgent > high > normal > low,
 * then creation order) and atomically moves it to `running`. Never returns a manual ticket. */
export function nextServiceTicket(dir: string): Ticket | null {
  const candidates = listTickets(dir, { status: "waiting", kind: "service" }).sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || Date.parse(a.created_at) - Date.parse(b.created_at),
  );
  if (candidates.length === 0) return null;
  return moveTicket(dir, candidates[0].id, "running", { force: false });
}

export function staleRunningTickets(dir: string, thresholdMinutes: number): Ticket[] {
  const now = Date.now();
  return listTickets(dir, { status: "running" }).filter((t) => {
    const runningSince = [...t.history].reverse().find((h) => h.to === "running")?.at ?? t.created_at;
    const ageMinutes = (now - new Date(runningSince).getTime()) / 60000;
    return ageMinutes > thresholdMinutes;
  });
}

// ─── v1.10.0 archive (spec docs/designs/2026-10-04-ticket-archive-design.md) ───

/** renameSync with a bounded retry for transient Windows locks (Defender/indexer
 * holding the yaml — review M6; same lesson as 6725f7bb's EBUSY close-before-delete).
 * POSIX EXDEV is impossible here: the archive dir is a child of the store dir. */
function renameWithRetry(src: string, dst: string, attempts = 3): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(src, dst);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= attempts || !["EBUSY", "EPERM", "EACCES"].includes(code ?? "")) throw err;
      Bun.sleepSync(100 * attempt);
    }
  }
}

// ——— v1.10.0 archive (spec docs/designs/2026-10-04-ticket-archive-design.md) ———

/** Dwell time before a done ticket becomes archivable. Requirement: done for at
 * least one week. `--days` overrides per invocation; 0 archives every done ticket. */
export const DEFAULT_ARCHIVE_DAYS = 7;

/** Archive directory of a store: the service store `tickets/` archives into
 * `tickets/archive/` (gitignored — service tickets are ephemeral), the governance
 * store `tickets/governance/` into `tickets/governance/archive/` (git-tracked —
 * the audit trail survives). */
export function archiveDirFor(dir: string): string {
  return join(dir, "archive");
}

/** Resolves when a done ticket became done: the `at` of the last history entry
 * with `to: 'done'`. Fallbacks for a hand-edited legacy ticket whose history
 * lacks the done entry: the newest history entry's `at`, then `created_at`.
 * File mtime is deliberately never used — it resets on every clone and would
 * mis-age candidates on a fresh checkout. */
export function doneAtOf(ticket: Ticket): string {
  const doneEntry = [...ticket.history].reverse().find((h) => h.to === "done");
  if (doneEntry) return doneEntry.at;
  const last = ticket.history[ticket.history.length - 1];
  return last?.at ?? ticket.created_at;
}

export interface ArchiveCandidate {
  ticket: Ticket;
  doneAt: string;
  ageDays: number;
}

/** Done tickets of one store whose done-dwell reached `days`. Non-done tickets
 * never qualify, regardless of age. Sorted by id for stable output. */
export function archiveCandidates(dir: string, days: number, now: number = Date.now()): ArchiveCandidate[] {
  const dwellMs = days * 86_400_000;
  return listTickets(dir, { status: "done" })
    .map((ticket) => {
      const doneAt = doneAtOf(ticket);
      return { ticket, doneAt, ageDays: (now - new Date(doneAt).getTime()) / 86_400_000 };
    })
    .filter((c) => now - new Date(c.doneAt).getTime() >= dwellMs)
    .sort((a, b) => a.ticket.id.localeCompare(b.ticket.id));
}

/** Moves every eligible done ticket of one store into its archive directory.
 * Each move is a rename under the store's ticket lock — the file content is
 * never modified (the archive state lives in the path, not in the YAML). A
 * ticket that vanishes between scan and lock is skipped; an existing archive
 * file with the same id is never overwritten. */
export function archiveTickets(
  dir: string,
  days: number,
  opts: { now?: number; candidates?: ArchiveCandidate[] } = {},
): Ticket[] {
  const moved: Ticket[] = [];
  // Single-scan contract (review M3): callers that already ran archiveCandidates
  // (the CLI plan) pass them here, so the summary reports exactly what was scanned.
  const candidates = opts.candidates ?? archiveCandidates(dir, days, opts.now);
  for (const c of candidates) {
    withTicketLock(dir, `archive:${c.ticket.id}`, () => {
      const src = ticketPath(dir, c.ticket.id);
      if (!existsSync(src)) return; // moved concurrently between scan and lock
      const archiveDir = archiveDirFor(dir);
      const dst = ticketPath(archiveDir, c.ticket.id);
      if (existsSync(dst)) {
        throw new Error(`[ticket-store] refusing to overwrite an existing archived ticket: ${dst}`);
      }
      mkdirSync(archiveDir, { recursive: true });
      renameWithRetry(src, dst);
      moved.push(c.ticket);
    });
  }
  return moved;
}

/** Moves one archived ticket back into its live store. Idempotence guard: a
 * live file with the same id refuses the restore. */
export function restoreTicket(dir: string, id: string): Ticket {
  withTicketLock(dir, `restore:${id}`, () => {
    const src = ticketPath(archiveDirFor(dir), id);
    if (!existsSync(src)) {
      throw new Error(`[ticket-store] no archived ticket ${id} in ${archiveDirFor(dir)}`);
    }
    const dst = ticketPath(dir, id);
    if (existsSync(dst)) {
      throw new Error(`[ticket-store] a live ticket ${id} already exists — nothing to restore`);
    }
    renameWithRetry(src, dst);
  });
  return readTicket(dir, id);
}

export function loadCatalog(catalogPath: string): Catalog {
  const obj = loadYamlCapped<unknown>(catalogPath);
  validateCatalog(obj);
  return obj;
}

export interface ResolvedService {
  type: "skill" | "script";
  ref: string;
  absPath: string;
}

/** Looks up a service by id in an already-loaded, already-validated catalog and
 * re-asserts the resolved path stays under `workspaceRoot` (defense in depth —
 * validateCatalog already enforced the ref pattern at load time). */
export function resolveServiceRef(catalog: Catalog, serviceId: string, workspaceRoot: string): ResolvedService {
  const svc = catalog.services.find((s) => s.id === serviceId);
  if (!svc) throw new Error(`[ticket-store] unknown service id: ${serviceId}`);
  const base = svc.run.type === "script" ? svc.run.ref : join("skills", svc.run.ref);
  const root = resolve(workspaceRoot);
  const absPath = resolve(root, base);
  const rel = relative(root, absPath);
  if (rel === "" ? false : rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`[ticket-store] resolved service ref escapes workspace root: ${absPath}`);
  }
  return { type: svc.run.type, ref: svc.run.ref, absPath };
}

// ── T-20261007-004: legacy history repair ─────────────────────────────────────
// The 2026-10-06 upstream import wrote histories the store could never have
// produced: doubled backlog→waiting edges (the second `from` contradicts the
// previous `to`) and retroactive created_at stamps (history timestamps earlier
// than created_at). validateTicket now fails those shapes loudly; this helper
// rewrites them into the schema-clean form — drop non-chaining duplicate edges,
// sort by timestamp, reconcile created_at to the earliest recorded event.
// Dry-run by default; --apply writes (validated before the atomic write).

export interface HistoryRepairPlan {
  dropped: Array<{ at: string; from: string | null; to: string }>;
  createdAtFrom: string | null;
  createdAtTo: string | null;
}

export function repairTicketHistory(
  dir: string,
  id: string,
  opts: { apply?: boolean } = {},
): { plan: HistoryRepairPlan; changed: boolean } {
  return withTicketLock(dir, `repair-history:${id}`, () => {
    const ticket = readTicketRaw(dir, id);

    const sorted = [...ticket.history].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    // The creation edge (from: null) is always kept — re-anchored to the
    // earliest subsequent event when its own stamp postdates real activity
    // (the retroactive-import shape). Everything else must chain.
    const creationIdx = sorted.findIndex((e) => e.from === null);
    // The creation edge is by definition a status entry (from: null — action entries
    // carry a string `from`), so the cast is sound (v1.13.0 action-entry support).
    let creation = creationIdx >= 0 ? ({ ...sorted[creationIdx] } as HistoryEntry) : null;
    const rest = sorted.filter((e, i) => i !== creationIdx);
    const kept: Ticket["history"] = [];
    const dropped: HistoryRepairPlan["dropped"] = [];
    for (const e of rest) {
      // v1.13.0: action entries are transparent to the chain — sorted and kept as-is;
      // chaining is evaluated against the last STATUS entry only.
      if (isActionEntry(e)) {
        kept.push(e);
        continue;
      }
      let prevTo: Status | null = creation?.to ?? null;
      for (let i = kept.length - 1; i >= 0; i--) {
        const k = kept[i];
        if (isActionEntry(k)) continue;
        prevTo = k.to;
        break;
      }
      if (prevTo !== null && e.from !== prevTo) {
        dropped.push({ at: e.at, from: e.from, to: e.to });
        continue;
      }
      kept.push(e);
    }
    if (creation && kept.length > 0 && kept[0].at < creation.at) {
      creation.at = kept[0].at; // re-anchor creation to the earliest real event
    }
    ticket.history = creation ? [creation, ...kept] : kept;

    const createdAtFrom = ticket.created_at;
    let createdAtTo = createdAtFrom;
    if (ticket.history.length > 0 && createdAtFrom > ticket.history[0].at) {
      createdAtTo = ticket.history[0].at;
      ticket.created_at = createdAtTo;
    }

    const plan: HistoryRepairPlan = { dropped, createdAtFrom, createdAtTo };
    const changed = dropped.length > 0 || createdAtTo !== createdAtFrom;
    if (opts.apply && changed) {
      validateTicket(ticket);
      writeTicketAtomic(dir, ticket);
    }
    return { plan, changed };
  });
}
