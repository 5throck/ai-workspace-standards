#!/usr/bin/env bun
// @version 1.30.1
// v1.30.1 (2026-12-12, T-20261209-016): release an acquired reservation on any pre-write exception, including receipt validation.
// v1.30.0 (2026-12-07, T-20261207-014 — spec
//          docs/designs/2026-12-07-ticket-id-reservation-design.md): the candidate id is
//          RESERVED on origin before it is written. T-20261207-013 closed the
//          lagging-checkout class but left its accepted residual open: two PRs that are
//          both OPEN see neither ticket, so both minted the same `max + 1` and the
//          collision surfaced at merge (four renumbers on 2026-12-07). createTicketUnlocked
//          now pushes a content-free root commit to `refs/ticket-reservations/<ID>`
//          (helpers/ticket-id-reservation.ts v1.0.0) BEFORE the write: creating an absent
//          ref succeeds, a second push of different content is rejected — that rejection
//          is an atomic CAS, and the loser advances one sequence and retries. Never a
//          force push. Fail-closed: a repository WITH an `origin` remote whose push fails
//          refuses to mint (RESERVATION_UNAVAILABLE, zero writes) because a
//          minted-but-unreserved id is the defect being removed; TICKET_ID_ALLOCATION_MODE=
//          local remains the explicit, logged opt-out and skips reservation along with the
//          remote view. A store with no origin never reserves (no peer to race). A
//          reservation acquired for an id this invocation then fails to write is released
//          best-effort; a failed release leaves an abandoned reservation for
//          `reservation-prune --id <ID> --apply`.
// v1.29.0 (2026-12-07, T-20261207-013 — spec
//          docs/designs/2026-12-07-ticket-id-allocation-design.md): id allocation is
//          read against the tracked store on the already-fetched `origin/main` ref.
//          createTicketUnlocked folds `max(local scan, remote scan) + 1` into the
//          candidate (helpers/ticket-remote-store.ts v1.0.0) instead of trusting this
//          checkout — the four 2026-12-07 collisions were checkout lag (an id that
//          already landed on main was reissued) plus a number freed by adopting a
//          ticket into a PR. Fail-closed: a repository WITH an `origin` remote whose
//          `origin/main` ref cannot be read REFUSES (REMOTE_ID_VIEW_UNAVAILABLE, zero
//          writes) — that shape IS the lagging checkout; no git repo / no origin keeps
//          the legacy local-only path. The ref is re-read per attempt (a fetch in any
//          worktree moves the shared ref) and again after the write: a candidate the
//          remote holds is reported (REMOTE_ID_TAKEN naming the id and its origin path)
//          and re-allocated, and a lost race unlinks only the file THIS invocation
//          wrote. The historical `+ attempt` bump is replaced by a base-advance-aware
//          skip counter (it burned one id per retry even when the store had moved).
//          Unchanged: the local four-directory scan, duplicate-title refusal, the
//          fingerprint, the content gate, the pair lock and the linkSync EEXIST
//          backstop.
// v1.28.0 (2026-12-07, T-20261206-003): a supplied `result` persists on ANY
//          transition, not only `done`. The CLI grammar has always accepted
//          `--result` regardless of the target status, so discarding it here lost
//          an operator-supplied artifact silently — the same loss shape the
//          completion-evidence gate refuses. The motivating case is a deferral
//          record on a `waiting` transition. `move <id> done` keeps its
//          non-empty `--result` requirement at the CLI gate, unchanged.
// v1.27.0 (2026-12-06, merge of three deliveries): the delegation change-request
//          lifecycle, the ticket identity fingerprint/reconcile surface, and the
//          library closeout's derived completion evidence now share one store.
//          Delivery note blocks follow.
// v1.26.0 (2026-12-06): the delegation change-request lifecycle and the ticket
//          identity fingerprint/reconcile surface coexist in one store.
// v1.25.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-completion-evidence-design.md
//          §3.3/amendment §13): `setUpstreamResolution` records completion evidence
//          itself — the library closeout bypasses the CLI gate, so it now derives its
//          own `evidence[]` entries from what it already writes: the resolution
//          outcome, and the PR URL when present. No new caller obligation, no second
//          write (the evidence lands in the same locked atomic write as the
//          resolution), and existing evidence from a forced reopen is preserved
//          (appended, capped at the schema's 20 entries, oldest dropped first).
// v1.25.0 (2026-12-06, QA H-1 / M-1 / L-2 / L-3): review verdicts now prove the
//          cited co-security DEC exists (securityDecisionsDir; DEC_MISSING);
//          securityHubEffective is a fail-closed tri-state (UNAVAILABLE/null
//          refuse an auth-surface review; DEGRADED requires
//          --degraded-capabilities for a non-auth one); parent tickets must be
//          open and of the same hub; every DEC id is shape-checked before a
//          filesystem join; verifyApproval re-proves the security DEC and
//          compares --sha against the recomputed payload.
// v1.24.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §6.1 / ADR-0103 Amendment 1 A1.2): the Path-two hop's write surface.
//          CreateTicketInput.parentTicket is written as delegation.parent_ticket;
//          createTicketUnlocked enforces the referential contract before any id
//          allocation (ParentTicketRefusedError: PARENT_TICKET_INVALID when the
//          parent does not resolve, carries no delegation block, has no hub, or
//          is itself Path-two; PARENT_TICKET_REQUIRED when a registry hub files
//          to co-security without naming the open Path-one delegation). Both
//          checks are write-time only — validateTicket stays lookup-free.
// v1.24.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md
//          §3.3-§3.6/§3.9): ticket identity — fingerprint write + cross-checkout
//          reconcile, file-based only (no database, index or cache of any kind).
//          (1) createTicketUnlocked mints the immutable `fingerprint` (ticket-schema
//          v1.16.0) for `kind: manual` only; service tickets are gitignored instance
//          records that never cross a machine boundary.
//          (2) scanTicketIdentity(dir) reads all four store directories the way
//          nextSeqGuess/findDuplicateByTitle already do (readdirSync + loadYamlCapped
//          + per-file validateTicket inside try/catch, `.tmp-` residue skipped), so
//          one corrupt file is reported rather than thrown.
//          (3) planTicketReconcile(dir) derives the verdict set — duplicate /
//          id-collision / duplicate-file / title-similar / unfingerprinted /
//          unparseable / reallocation-incomplete — with a deterministic, documented
//          tie-break (earlier created_at via Date.parse, then earlier origin `at`,
//          then live over archive, then lexical id/path).
//          (4) applyTicketReconcile(dir, { backfill }) runs inside the EXISTING
//          withTicketLock(governanceDir, …) — no second locking mechanism — and
//          reallocation keeps the family and date, takes the next free seq across all
//          four directories, writes the new file with the linkSync EEXIST retry loop
//          in the SAME directory, appends an `id-reallocated` action entry, and only
//          then unlinks the old path. An interrupted reallocation (both files + an
//          exact marker) is completed; a mismatched marker is reported
//          `reallocation-incomplete` and nothing is touched.
//          (5) the backfill primitive inserts ONE `fingerprint:` line per file (never a
//          re-dump — the writers render YAML differently), re-parses, requires every
//          field except `fingerprint` to deep-equal the pre-edit parse, and refuses
//          (`backfill-refused`) on any mismatch. Opt-in, live governance store only.
//          Amendment §12 (2026-12-06, QA F1/F2/F3/F4): (a) an `id-reallocated` marker is
//          no longer an exemption from duplicate detection — renumbering never separates
//          the fingerprint, so the settled pair is written a mutual
//          `duplicate-acknowledged` entry and reported as acknowledged (advisory) rather
//          than vanishing; only the crash-window residue (marker whose source record is
//          still present) is consumed silently. (b) id-collision identity falls back to
//          `kind|title|service` when no fingerprint exists, so legacy-store collisions
//          stay blocking. (c) `unparseable` severity follows the location: live blocks,
//          archive is advisory. (d) the dead `backfillFingerprints` export is deleted and
//          its unreadable-store guard now guards the single `--apply --backfill` path
//          (`backfillRefusal`).
//          Amendment §12.6/§12.7 (post-QA G1/G2): provenance prose carries the abbreviated
//          fingerprint only (`shortFingerprint`, shared with the CLI), so a settlement no
//          longer trips the ADR-0110 `P:long-hex` class under enforce mode, and BOTH sides
//          of a settlement go through `guardTicketWrite` (the raw linkSync path was
//          unguarded). Keeper selection is a stable total order — created_at, then the
//          ORIGINAL sequence embedded in the id — anchored on the settled family first, so
//          a back-dated newcomer is the only record a re-run renumbers and a settled
//          record never moves again.
// v1.23.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §4.2-§4.8): the delegation change-request lifecycle beside the ticket
//          status chain. fileChangeRequest / reviewChangeRequest /
//          approveChangeRequest (hub path) / approveChangeRequestEscalated
//          (root path, §4.9) / rejectChangeRequest / supersedeChangeRequest /
//          verifyApproval — every mutation runs under the shared per-store lock
//          (existing-ticket mutations never take the pair lock) and every
//          transition appends one action entry with the six §4.6 action names.
//          The payload hash is recomputed from the stored CR at approval and
//          verify time (§4.4 snapshot discipline); an approve of an approved CR
//          with the same hash is a no-op success, a different one refuses
//          SUPERSEDED_REFUSED (§4.5); DEC linkage is resolved against the
//          deciding project's docs/decisions/ (§4.7).
// v1.23.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-completion-evidence-design.md
//          §3.1/§3.3): `MoveOptions.evidence?: string[]` — declared checks behind a
//          `done` closure, persisted to the ticket's `evidence` field (ticket-schema
//          v1.15.0) on the done transition only. Entries are stored verbatim with outer
//          whitespace trimmed, order preserved. The store stays enforcement-free: the
//          shadow|enforce switch lives at the CLI transition alongside the `--result`
//          gate (design §3.3 ruling 4), so direct library callers behave exactly as
//          before and `setUpstreamResolution`'s own closeout is untouched.
// v1.22.0 (2026-12-04, T-20261202-024 — design
//          docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md
//          §3.2): `tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot,
//          opts?)` — the bounded try-lock entry point the dev-sync
//          fresh-worktree bootstrap step consumes. Same absent-only apply as
//          `mirrorTicketStore(..., { apply: true, absentOnly: true })` through
//          the SAME canonical pair lock, but the lock acquisition runs under a
//          SHORT deadline (default 1500ms) instead of the 5s fail-closed
//          default: on lock occupation the call reports
//          `{ ok:false, lockOccupied:true }` with the underlying error text and
//          the caller prints guidance and skips (never wedges, never waits
//          indefinitely). No new lock implementation — the entry point
//          temporarily bounds TICKET_LOCK_TIMEOUT_MS around the one synchronous
//          apply and restores it in a finally, so acquisition/backoff/stale
//          semantics stay byte-identical to the canonical path. Any NON-lock
//          failure (source store missing, overlap guard, copy error) is
//          reported as `{ ok:false, lockOccupied:false }` — the caller treats
//          it as the step's own failure, distinct from a skip.
// v1.21.0 (2026-12-02): classify writes and record content receipts per ADR-0110.
// v1.20.0 (2026-11-29, T-20261129-028 — spec
//          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
//          mirrorTicketStore(sourceRoot, targetRoot, opts) + planTicketStoreMirror
//          — the sanctioned store-resolution companion to §3-C's
//          restoreTicketFile. Fresh detached git worktrees share .git but NOT
//          the store's untracked/ignored halves (service tickets + archive are
//          gitignored; governance yamls created post-branch-point are
//          untracked), so dev-sync 3.87 FATALed on every fresh-worktree train
//          (7+ on 2026-11-29 alone) and agents fell back to unsanctioned raw
//          `cp`. mirrorTicketStore copies the four store subtrees (service
//          live + service archive + governance live + governance archive)
//          byte-identically into the invoking tree — lock objects
//          (.ticket-lock*) and atomic-write residue (*.tmp-*) excluded — under
//          the SOURCE pair lock (withTicketPairLock, canonical service→
//          governance order) with the plan re-computed inside the lock,
//          skipping byte-identical targets and refusing ALL-OR-NOTHING (zero
//          partial writes) when any target exists with differing bytes. A
//          transport, not a repair: mirrored bytes are never re-dumped or
//          re-validated, and nothing is staged. Option (a) — root-anchored
//          store resolution — was rejected in the spec: root discovery inside
//          a worktree resolves to that worktree's own empty tickets/, and
//          aliasing the shared checkout's store across trees would put two
//          trees' writers on one lock scope (the lost-update class §3-B
//          closed). dev-sync 3.87/3.88 auto-mirror ruled OFF — gates stay
//          read-only/lock-free; their fix strings name
//          `ticket.ts mirror-store --from <main-checkout-root>` instead.
// v1.19.0 (2026-11-29, T-20261129-021, spec
//          docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md,
//          DEC-20261129-005 — the four approved defaults: auto mode,
//          mkdir-mode test setup, doctor-only observability, intake-lock async
//          deferred): (A) flock-primary locking. withSingleTicketLock is
//          MODE-DISPATCHED by resolveTicketLockMode() (TICKET_LOCK_MODE env
//          auto|flock|mkdir, default auto = flock when the bun:ffi libc load
//          succeeds, mkdir otherwise; invalid values throw). flock mode
//          (scripts/helpers/flock.ts) takes `.ticket-lock.flock` via kernel
//          LOCK_EX|LOCK_NB — NO EEXIST, NO mtime check, NO stale takeover:
//          the kernel holds the lock until the fd closes, so a >30s
//          synchronous operation can never lose mutual exclusion mid-flight
//          (the mkdir takeover residual of v1.8.0), and a kill -9 holder's
//          lock is kernel-released for the next waiter (two-process probe
//          pinned by tests/unit/ticket-flock-lock.test.ts). The mkdir
//          semaphore survives as the fallback (Windows / FFI-unavailable /
//          explicit mkdir) with its stale-takeover residual documented as the
//          accepted fallback-path behavior. flock mode best-effort writes
//          `<storeDir>/.ticket-lock.owner` ({pid, token, holder, at, mode})
//          for observability only (D) — it never gates exclusion; release
//          removes it when the token still matches ours. NOT re-entrant in
//          both modes (flock is per open-file-description; a nested
//          acquisition blocks on itself). Mode-mixing residual (flock holders
//          and mkdir holders do not exclude each other) is accepted and made
//          detectable via the owner file's mode field (design §4).
//          (B) async acquisition: withTicketLockAsync /
//          withTicketPairLockAsync — same acquisition/release semantics,
//          `await Bun.sleep` wait loops, fn may be sync or async (awaited
//          before release). The MCP server's merge path switches to the async
//          pair lock so a contended ticket lock no longer blocks the event
//          loop; the CLI keeps the sync path (short-lived process).
//          (C) restoreTicketFile(targetStoreDir, sourcePath) — the sanctioned
//          LOCKED byte-identical restore (pair-locked): id-pattern guard
//          (^(T|U)-\d{8}-\d{3,4}\.yaml$), live-target existence refusal
//          (restoreTicket's error text), write-to-temp + renameSync copy, and
//          a parse/validate pass that WARNS on stderr instead of refusing
//          (repairs legitimately re-materialize historical bytes predating a
//          schema bump). Consumed by `ticket.ts restore-file` and the dev-sync
//          3.88 repair guidance. The v1.18.0 existsSync bump guard stays
//          unchanged (defense in depth).
//          (D) inspectTicketLocks(storeDir): LockReport[] — flock probe
//          (LOCK_EX|LOCK_NB, held iff it fails; a successful probe lock is
//          released immediately), mkdir existsSync + mtime age vs
//          TICKET_LOCK_STALE_MS, owner-file holder/pid/at/mode surfaced; an
//          unheld flock object with a leftover owner file reports free + stale
//          owner (crashed-holder footprint — no takeover heuristic exists on
//          this path). Surfaced in `ticket.ts doctor` as a Locks section
//          (doctor-only ruling). Both modes record acquisition wait and emit
//          a stderr warning when the wait exceeds 1000ms — warning only,
//          never gating; pair-lock acquisitions report separately.
//          (E) backoff with jitter in ALL wait loops (sync flock, sync mkdir,
//          async both): delay = min(20ms * 2^attempt, 200ms ceiling) *
//          (0.5 + rand()*0.5) — decorrelates the thundering herd (six
//          concurrent agents polled one 20ms cadence on 2026-11-29);
//          worst-case per-waiter latency is bounded by the ceiling. The
//          fail-closed deadline and its error text are unchanged.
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
  type Dirent,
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
  payloadSha256,
  type Catalog,
  type ChangeRequestBlock,
  type ChangeRequestState,
  type KanbanAliases,
  type SecurityVerdict,
  type HistoryEntry,
  type Kind,
  type Priority,
  type Status,
  type Ticket,
  type UpstreamBlock,
  isActionEntry,
  computeFingerprint,
  shortFingerprint,
} from "./ticket-schema.ts";
import {
  readState,
  effectiveOperationalState,
  HubStateError,
  type HubStateFile,
  type OperationalState,
} from "./hub-state.ts";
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
import { flockAvailable, tryLockExclusive, unlockExclusive } from "./flock.ts";
import { appendContentReceipts, guardTicketWrite, type ContentReceipts } from "../lib/ticket-content-runtime.ts";
import {
  RemoteIdTakenError,
  findRemoteTicket,
  readRemoteRefCommit,
  remoteMaxSeq,
  remoteViewRefusal,
  resolveIdAllocationMode,
  resolveRemoteTicketStoreView,
  storeWorkspaceRoot,
  warnLocalAllocationModeOnce,
  type RemoteTicketStoreView,
} from "./ticket-remote-store.ts";
import {
  releaseFailureMessage,
  releaseTicketId,
  reservationRefusal,
  reservationTakenMessage,
  reserveTicketId,
  type ReservationResult,
} from "./ticket-id-reservation.ts";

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
  guardTicketWrite(ticket as unknown as Record<string, unknown>);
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
// existing-ticket mutation now runs under ONE per-directory lock, shared
// with the server by import. Fail-CLOSED on timeout: ticket mutations are
// sub-second, and a silent fail-open is exactly the lost-update class this closes.
// v1.19.0 (spec 2026-11-29-ticket-lock-semaphore-v2 §3-A): the lock primitive is
// MODE-DISPATCHED — flock (kernel LOCK_EX|LOCK_NB on `.ticket-lock.flock`,
// death-safe, no takeover heuristic) when available, the historical mkdir
// semaphore (`.ticket-lock` dir, stale takeover retained) as the documented
// fallback. TICKET_LOCK_MODE=auto|flock|mkdir selects (default auto).
const TICKET_LOCK_STALE_MS = 30_000;
const TICKET_LOCK_POLL_MS = 20;
const TICKET_LOCK_BACKOFF_CEILING_MS = 200;
const TICKET_LOCK_CONTENTION_WARN_MS = 1000;

function ticketLockTimeoutMs(): number {
  const raw = process.env.TICKET_LOCK_TIMEOUT_MS;
  if (raw === undefined || raw === "") return 5000;
  if (/^\d{1,6}$/.test(raw.trim())) return parseInt(raw, 10);
  return 5000;
}

/** v1.19.0 §3-E: backoff base, env-overridable under the historical name. */
function ticketLockPollMs(): number {
  const raw = process.env.TICKET_LOCK_POLL_MS;
  if (raw === undefined || raw === "") return TICKET_LOCK_POLL_MS;
  if (/^\d{1,4}$/.test(raw.trim())) return parseInt(raw, 10);
  return TICKET_LOCK_POLL_MS;
}

/** v1.19.0 §3-E: jittered exponential backoff for EVERY wait loop — sync
 * flock retries, sync mkdir retries, and the async variants (same schedule).
 * delay = min(base * 2^attempt, 200ms) * (0.5 + rand()*0.5): decorrelates the
 * thundering herd (six concurrent agents polled the same 20ms cadence), and
 * the ceiling bounds worst-case per-waiter latency. Exported as a pinned
 * test seam (tests/unit/ticket-flock-lock.test.ts pins the loose bounds). */
export function ticketLockBackoffMs(attempt: number): number {
  const raw = Math.min(ticketLockPollMs() * 2 ** attempt, TICKET_LOCK_BACKOFF_CEILING_MS);
  return raw * (0.5 + Math.random() * 0.5);
}

export type TicketLockMode = "flock" | "mkdir";

/** v1.19.0 §3-A: lock-mode resolution, computed once per process (sticky).
 * `auto` = flock when the bun:ffi libc load succeeds, mkdir otherwise
 * (Windows / no-FFI builds). `mkdir` forces the legacy path (tests / ops);
 * `flock` forces the kernel path. Any other value throws — a typo'd env must
 * not silently pick a mode. */
export function resolveTicketLockMode(): TicketLockMode {
  if (resolvedTicketLockMode !== undefined) return resolvedTicketLockMode;
  const raw = (process.env.TICKET_LOCK_MODE ?? "auto").trim().toLowerCase();
  let mode: TicketLockMode;
  if (raw === "flock") mode = "flock";
  else if (raw === "mkdir") mode = "mkdir";
  else if (raw === "auto" || raw === "") mode = flockAvailable() ? "flock" : "mkdir";
  else {
    throw new Error(
      `[ticket-store] invalid TICKET_LOCK_MODE ${JSON.stringify(process.env.TICKET_LOCK_MODE)} — expected auto|flock|mkdir`,
    );
  }
  resolvedTicketLockMode = mode;
  return mode;
}

let resolvedTicketLockMode: TicketLockMode | undefined;

/** Test seam: re-arms mode resolution so a test can flip
 * TICKET_LOCK_MODE between cases without process pollution. */
export function resetTicketLockModeForTest(): void {
  resolvedTicketLockMode = undefined;
}

/** Owner-file path for flock mode (a FILE cannot hold JSON inside, so the
 * owner record lives beside `.ticket-lock.flock`). Never gates exclusion —
 * observability only (design §3-A / §3-D). */
function flockOwnerPath(lockParent: string): string {
  return join(lockParent, ".ticket-lock.owner");
}

interface LockOwnerRecord {
  pid?: number;
  token?: string;
  holder?: string;
  at?: string;
  mode?: string;
}

function readOwnerRecord(lockParent: string, flockMode: boolean): LockOwnerRecord | null {
  try {
    const path = flockMode ? flockOwnerPath(lockParent) : join(lockParent, ".ticket-lock", "owner");
    return JSON.parse(readFileSync(path, "utf-8")) as LockOwnerRecord;
  } catch {
    return null;
  }
}

function ownerDescription(lockParent: string, flockMode: boolean): string {
  const owner = readOwnerRecord(lockParent, flockMode);
  return owner ? `pid ${owner.pid ?? "?"} (${owner.holder ?? "unknown"})` : "unknown holder";
}

function writeOwnerRecord(lockParent: string, token: string, holder: string, mode: TicketLockMode): void {
  const path = mode === "flock" ? flockOwnerPath(lockParent) : join(lockParent, ".ticket-lock", "owner");
  try {
    writeFileSync(path, JSON.stringify({ pid: process.pid, token, holder, at: kstIso(), mode }), "utf-8");
  } catch {
    /* best-effort observability — never gates exclusion or release correctness */
  }
}

/** Removes the owner record when the token still matches ours (same release
 * discipline as the mkdir lock's owner-token guard — protects the D reader
 * from reporting a dead owner after a takeover-by-death). */
function releaseOwnerRecord(lockParent: string, token: string, flockMode: boolean): void {
  try {
    const owner = readOwnerRecord(lockParent, flockMode);
    if (owner?.token === token) {
      const path = flockMode ? flockOwnerPath(lockParent) : join(lockParent, ".ticket-lock", "owner");
      rmSync(path, { force: true });
    }
  } catch {
    /* already gone */
  }
}

/** v1.19.0 §3-D: contention is visible. Warning only — never throws, never
 * gates; pair lock reports each acquisition's wait separately (design §3-D).
 * `heldBy` must be captured BEFORE this holder's owner record overwrites the
 * previous holder's — the warning names who BLOCKED us, never ourselves. */
function warnLockContention(lockParent: string, waitedMs: number, heldBy: string): void {
  if (waitedMs > TICKET_LOCK_CONTENTION_WARN_MS) {
    console.error(`[ticket-store] lock contention: waited ${waitedMs}ms for ${lockParent} (held by ${heldBy})`);
  }
}

/** Runs `fn` while holding the per-directory ticket lock. Stale mkdir locks
 * (>30s, crashed holder) are taken over by ATOMIC RENAME — exactly one
 * waiter wins the rename, so two waiters can never both "remove" the same
 * lock. Release only removes a lock whose owner token still matches ours, so
 * a holder whose lock was stolen after a pathological >30s operation cannot
 * delete the new holder's lock. NOT re-entrant: nested calls deadlock on the
 * timeout. v1.19.0: mode-dispatched (flock-primary; the mkdir body is the
 * historical semantics with the §3-E backoff in its wait loop). */
export function withTicketLock<T>(dir: string, holder: string, fn: () => T): T {
  return withSingleTicketLock(dir, holder, fn);
}

/** v1.18.0 (T-20261129-016): single-directory lock body extracted from
 * withTicketLock so the pair lock can compose two acquisitions.
 * v1.19.0: dispatches on the resolved lock mode. */
function withSingleTicketLock<T>(lockParent: string, holder: string, fn: () => T): T {
  if (resolveTicketLockMode() === "flock") return withSingleTicketLockFlock(lockParent, holder, fn);
  return withSingleTicketLockMkdir(lockParent, holder, fn);
}

/** v1.19.0 §3-A flock mode. Acquire loop: tryLockExclusive → on a held lock,
 * back off (§3-E) and retry until the fail-closed deadline. NO EEXIST, NO
 * mtime check, NO stale takeover — the kernel holds the lock until the fd
 * closes, so a >30s synchronous operation cannot lose mutual exclusion
 * mid-flight and a kill -9 holder's lock is kernel-released (probe step 4).
 * A crashed holder leaves only a stale `.ticket-lock.owner` file, reported by
 * inspectTicketLocks as `free (stale owner)`. */
function withSingleTicketLockFlock<T>(lockParent: string, holder: string, fn: () => T): T {
  mkdirSync(lockParent, { recursive: true });
  const lockPath = join(lockParent, ".ticket-lock.flock");
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + ticketLockTimeoutMs();
  const startedAt = Date.now();
  let attempt = 0;
  let seenHolder = "unknown holder";
  let fd: number;
  for (;;) {
    const probed = tryLockExclusive(lockPath);
    if (probed !== null) {
      fd = probed;
      break;
    }
    seenHolder = ownerDescription(lockParent, true);
    if (Date.now() >= deadline) {
      throw new Error(
        `[ticket-store] could not acquire the ticket lock at ${lockPath} within ${ticketLockTimeoutMs()}ms ` +
          `(held by ${seenHolder}) — retry, and check for a stuck server process`,
      );
    }
    Bun.sleepSync(ticketLockBackoffMs(attempt++));
  }
  writeOwnerRecord(lockParent, token, holder, "flock");
  warnLockContention(lockParent, Date.now() - startedAt, seenHolder);
  try {
    return fn();
  } finally {
    releaseOwnerRecord(lockParent, token, true);
    try {
      unlockExclusive(fd);
    } catch {
      /* fd already closed — the kernel released the lock with it */
    }
  }
}

/** v1.19.0 §3-A mkdir fallback: byte-identical to the v1.18.0 body (stale
 * takeover, owner-token release, fail-closed deadline) with ONE designed
 * change — the §3-E jittered backoff replaces the fixed 20ms poll. The
 * stale-takeover mid-flight-mutex break for >30s operations REMAINS on this
 * path and is the documented fallback-mode residual (it is the status quo). */
function withSingleTicketLockMkdir<T>(lockParent: string, holder: string, fn: () => T): T {
  mkdirSync(lockParent, { recursive: true });
  const lockDir = join(lockParent, ".ticket-lock");
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + ticketLockTimeoutMs();
  const startedAt = Date.now();
  let attempt = 0;
  let seenHolder = "unknown holder";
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
      seenHolder = ownerDescription(lockParent, false);
      if (Date.now() >= deadline) {
        throw new Error(
          `[ticket-store] could not acquire the ticket lock at ${lockDir} within ${ticketLockTimeoutMs()}ms ` +
            `(held by ${seenHolder}) — retry, and check for a stuck server process`,
        );
      }
      Bun.sleepSync(ticketLockBackoffMs(attempt++));
    }
  }
  writeOwnerRecord(lockParent, token, holder, "mkdir");
  warnLockContention(lockParent, Date.now() - startedAt, seenHolder);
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

/** v1.19.0 §3-B: async twin of withTicketLock — same acquisition/release
 * semantics per mode, but the wait loop `await Bun.sleep`s (the event loop
 * keeps serving while contended) and `fn` may be sync or async (the result is
 * awaited before release). NOT re-entrant, unchanged. */
export function withTicketLockAsync<T>(dir: string, holder: string, fn: () => T | Promise<T>): Promise<T> {
  return withSingleTicketLockAsync(dir, holder, fn);
}

function withSingleTicketLockAsync<T>(lockParent: string, holder: string, fn: () => T | Promise<T>): Promise<T> {
  if (resolveTicketLockMode() === "flock") return withSingleTicketLockFlockAsync(lockParent, holder, fn);
  return withSingleTicketLockMkdirAsync(lockParent, holder, fn);
}

async function withSingleTicketLockFlockAsync<T>(
  lockParent: string,
  holder: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  mkdirSync(lockParent, { recursive: true });
  const lockPath = join(lockParent, ".ticket-lock.flock");
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + ticketLockTimeoutMs();
  const startedAt = Date.now();
  let attempt = 0;
  let seenHolder = "unknown holder";
  let fd: number;
  for (;;) {
    const probed = tryLockExclusive(lockPath);
    if (probed !== null) {
      fd = probed;
      break;
    }
    seenHolder = ownerDescription(lockParent, true);
    if (Date.now() >= deadline) {
      throw new Error(
        `[ticket-store] could not acquire the ticket lock at ${lockPath} within ${ticketLockTimeoutMs()}ms ` +
          `(held by ${seenHolder}) — retry, and check for a stuck server process`,
      );
    }
    await Bun.sleep(ticketLockBackoffMs(attempt++));
  }
  writeOwnerRecord(lockParent, token, holder, "flock");
  warnLockContention(lockParent, Date.now() - startedAt, seenHolder);
  try {
    return await fn();
  } finally {
    releaseOwnerRecord(lockParent, token, true);
    try {
      unlockExclusive(fd);
    } catch {
      /* fd already closed — the kernel released the lock with it */
    }
  }
}

async function withSingleTicketLockMkdirAsync<T>(
  lockParent: string,
  holder: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  mkdirSync(lockParent, { recursive: true });
  const lockDir = join(lockParent, ".ticket-lock");
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + ticketLockTimeoutMs();
  const startedAt = Date.now();
  let attempt = 0;
  let seenHolder = "unknown holder";
  for (;;) {
    try {
      mkdirSync(lockDir);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      let stale = false;
      try {
        stale = Date.now() - statSync(lockDir).mtimeMs > TICKET_LOCK_STALE_MS;
      } catch {
        /* vanished between EEXIST and stat — loop and retry mkdir */
      }
      if (stale) {
        try {
          const stalePath = `${lockDir}.stale-${process.pid}-${Date.now()}`;
          renameSync(lockDir, stalePath);
          rmSync(stalePath, { recursive: true, force: true });
          continue;
        } catch {
          /* another waiter won the rename, or already removed it — wait */
        }
      }
      seenHolder = ownerDescription(lockParent, false);
      if (Date.now() >= deadline) {
        throw new Error(
          `[ticket-store] could not acquire the ticket lock at ${lockDir} within ${ticketLockTimeoutMs()}ms ` +
            `(held by ${seenHolder}) — retry, and check for a stuck server process`,
        );
      }
      await Bun.sleep(ticketLockBackoffMs(attempt++));
    }
  }
  writeOwnerRecord(lockParent, token, holder, "mkdir");
  warnLockContention(lockParent, Date.now() - startedAt, seenHolder);
  try {
    return await fn();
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

/** v1.19.0 §3-B: async twin of withTicketPairLock — same canonical order
 * (service first, governance second, released reverse), async wait loops, fn
 * may be sync or async. */
export function withTicketPairLockAsync<T>(dir: string, holder: string, fn: () => T | Promise<T>): Promise<T> {
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  const serviceDir = basename(dir) === "governance" ? dirname(dir) : dir;
  return withSingleTicketLockAsync(serviceDir, holder, () => withSingleTicketLockAsync(governanceDir, holder, fn));
}

// ——— v1.19.0 §3-D: lock observability ———

/** One lock object's state as of the inspect call. kind "free" covers both the
 * no-lock-objects-at-all case and an unheld-but-present flock object (the
 * `.ticket-lock.flock` file persists after release by design — flock state
 * lives in the kernel, not the filesystem). */
export interface LockReport {
  /** The store dir the lock object belongs to. */
  dir: string;
  /** Absolute path of the probed lock object (the flock file when a free
   * report is synthesized for an empty store). */
  object: string;
  kind: "flock" | "mkdir" | "free";
  held: boolean;
  holder?: string;
  pid?: number;
  at?: string;
  /** mkdir mode: mtime age of the lock dir. */
  ageMs?: number;
  /** mkdir: mtime age > TICKET_LOCK_STALE_MS. flock: an unheld lock with a
   * leftover owner file (crashed-holder footprint). */
  stale: boolean;
  /** Owner-file `mode` field — the mode-mixing detector (design §4). */
  mode?: string;
}

/** v1.19.0 §3-D: report the lock state of one store dir. flock objects are
 * probed with LOCK_EX|LOCK_NB (held iff the probe fails; a successful probe
 * lock is released immediately), plus the owner record's holder/pid/at/mode;
 * mkdir objects are reported by existence + mtime age vs TICKET_LOCK_STALE_MS.
 * An unheld flock object with a leftover owner file reports `free` with
 * `stale: true` — no takeover heuristic exists on the flock path, so this is
 * purely informational. */
export function inspectTicketLocks(storeDir: string): LockReport[] {
  const reports: LockReport[] = [];
  const flockPath = join(storeDir, ".ticket-lock.flock");
  const mkdirPath = join(storeDir, ".ticket-lock");
  if (existsSync(flockPath)) {
    let held = true;
    let probeFd: number | null = null;
    try {
      probeFd = tryLockExclusive(flockPath);
      held = probeFd === null;
    } finally {
      if (probeFd !== null) {
        try {
          unlockExclusive(probeFd);
        } catch {
          /* already closed */
        }
      }
    }
    const owner = readOwnerRecord(storeDir, true);
    if (held) {
      reports.push({
        dir: storeDir,
        object: flockPath,
        kind: "flock",
        held: true,
        stale: false,
        ...(owner?.holder !== undefined ? { holder: owner.holder } : {}),
        ...(owner?.pid !== undefined ? { pid: owner.pid } : {}),
        ...(owner?.at !== undefined ? { at: owner.at } : {}),
        ...(owner?.mode !== undefined ? { mode: owner.mode } : {}),
      });
    } else {
      // Unheld — a leftover owner file is a crashed holder's footprint.
      reports.push({
        dir: storeDir,
        object: flockPath,
        kind: "free",
        held: false,
        stale: owner !== null,
        ...(owner?.holder !== undefined ? { holder: owner.holder } : {}),
        ...(owner?.pid !== undefined ? { pid: owner.pid } : {}),
        ...(owner?.at !== undefined ? { at: owner.at } : {}),
        ...(owner?.mode !== undefined ? { mode: owner.mode } : {}),
      });
    }
  }
  if (existsSync(mkdirPath)) {
    let ageMs: number | undefined;
    try {
      ageMs = Date.now() - statSync(mkdirPath).mtimeMs;
    } catch {
      /* vanished between existsSync and stat */
    }
    const owner = readOwnerRecord(storeDir, false);
    reports.push({
      dir: storeDir,
      object: mkdirPath,
      kind: "mkdir",
      held: true,
      stale: ageMs !== undefined && ageMs > TICKET_LOCK_STALE_MS,
      ...(ageMs !== undefined ? { ageMs } : {}),
      ...(owner?.holder !== undefined ? { holder: owner.holder } : {}),
      ...(owner?.pid !== undefined ? { pid: owner.pid } : {}),
      ...(owner?.at !== undefined ? { at: owner.at } : {}),
      ...(owner?.mode !== undefined ? { mode: owner.mode } : {}),
    });
  }
  if (reports.length === 0) {
    reports.push({ dir: storeDir, object: flockPath, kind: "free", held: false, stale: false });
  }
  return reports;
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
   * (`--description "<text>"`); optional, validated (non-empty, ≤3500 chars)
   * by the ticket schema when present. Written only by the manual CLI path. */
  description?: string;
  /** v1.23.0 (spec 2026-12-06-spoke-delegation-improvement-gate-design §2.4):
   * the filing spoke, stamped by `delegate.ts` from its own filesystem location
   * (`--requester`). Written as delegation.requesting_project; requires `hub`
   * (the ticket schema enforces the pairing). */
  requester?: string;
  /** v1.24.0 (spec §6.1 / ADR-0103 Amendment 1 A1.2): Path-two review tickets
   * link the open Path-one delegation (`--parent-ticket`). Written as
   * delegation.parent_ticket; the write-time referential check lives in
   * createTicketUnlocked (never in validateTicket). */
  parentTicket?: string;
}

export interface CreateTicketOptions {
  /** v1.15.0 (DEC-20261104-02 ruling 5): bypass the duplicate-title refusal.
   * Deliberately NOT a store-level flag by default — refusal is the default at
   * the shared store so the MCP create path inherits it, and the override
   * belongs to the human-facing CLI surface only (ticket.ts --allow-duplicate)
   * for the legitimate re-file-after-archive case. */
  allowDuplicate?: boolean;
  contentReceipts?: ContentReceipts;
  /** v1.24.0 (§6.1): hub_topology.hubs[] names, supplied by the CLI. Used only
   * to require a parent_ticket for the Path-two shape (a registry hub filing to
   * co-security); omitted callers keep the pre-v1.24.0 behavior. */
  registryHubs?: string[];
}

/** v1.24.0 (§6.1 / ADR-0103 Amendment 1 A1.2) — typed parent-ticket refusal.
 * Both checks run before any id allocation or write (zero-write contract). */
export class ParentTicketRefusedError extends Error {
  readonly code: "PARENT_TICKET_INVALID" | "PARENT_TICKET_REQUIRED";
  constructor(code: "PARENT_TICKET_INVALID" | "PARENT_TICKET_REQUIRED", message: string) {
    super(`[ticket-store] ${code}: ${message}`);
    this.name = "ParentTicketRefusedError";
    this.code = code;
  }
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

/** v1.24.0 (§6.1 / ADR-0103 Amendment 1 A1.2): a parent_ticket must resolve and
 * be an OPEN Path-one delegation — present, carrying a delegation block with a
 * hub, and not itself a Path-two ticket (no chainable second hop). Write-time
 * only: validateTicket stays lookup-free so read paths never touch other files. */
function assertValidParentTicket(dir: string, parentId: string, hub: string | undefined): void {
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  const serviceDir = basename(dir) === "governance" ? dirname(dir) : dir;
  let parent: Ticket;
  try {
    const loc = resolveTicketLocation(serviceDir, governanceDir, parentId);
    parent = readTicket(loc.dir, loc.id);
  } catch (err) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} does not resolve to a readable ticket (${(err as Error).message})`,
    );
  }
  if (!parent.delegation) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} carries no delegation block — it is not a Path-one delegation`,
    );
  }
  if (!parent.hub) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} has no hub — it is not a Path-one delegation`,
    );
  }
  if (parent.delegation.parent_ticket !== undefined) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} is itself a Path-two ticket (it carries delegation.parent_ticket) — the second hop is not chainable`,
    );
  }
  // QA L-2: the link must point at an OPEN delegation of the SAME hub.
  if (parent.status === "done") {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} is done — a review request links an open delegation`,
    );
  }
  if (parent.hub !== hub) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_INVALID",
      `parent ticket ${parentId} targets hub '${parent.hub}', not '${hub}' — a review ticket links a delegation of its own hub`,
    );
  }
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

/** T-20261207-013 (spec docs/designs/2026-12-07-ticket-id-allocation-design.md §D3):
 * the ids the LOCAL scan would have reissued — every same-prefix id at or above the
 * local guess that already exists on `origin/main`. Today's four collisions were
 * exactly this shape (a lagging checkout, or a number freed by adopting a ticket
 * into a PR). Report-only: the union max below skips them; the typed line records
 * WHICH ids the remote view outranked and at what path, so the incident class is
 * auditable instead of silent. */
function reportRemoteBlocked(dir: string, prefix: string, view: RemoteTicketStoreView): void {
  const localGuess = nextSeqGuess(dir, prefix);
  const blocked = [...view.tickets.values()]
    .filter((r) => r.id.startsWith(`${prefix}-`))
    .filter((r) => {
      const m = /^T-\d{8}-(\d+)$/.exec(r.id);
      return m !== null && Number.parseInt(m[1], 10) >= localGuess;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const r of blocked) console.error(new RemoteIdTakenError(r.id, r.path, view.ref).message);
  if (blocked.length > 0) {
    console.error(
      `[ticket-store] ${blocked.length} id(s) the local checkout scan would have reissued — allocating above the ` +
        `${view.ref} maximum instead (T-20261207-013)`,
    );
  }
}

/** Post-write race verification (design §Ordering step 6). Returns the refreshed
 * view and whether OUR just-minted id turned out to be claimed on the ref while we
 * were writing. `lost` means: unlink our own file and re-allocate — the file was
 * created by this invocation under the pair lock, so removing it cannot destroy a
 * peer's work. Never throws: an unreadable ref after a successful write keeps the
 * ticket (a write already observed by the caller must not be undone on a read
 * failure) and simply skips the check. */
function verifyMintedIdStillFree(
  view: RemoteTicketStoreView,
  storeRoot: string,
  id: string,
): { lost: boolean; view: RemoteTicketStoreView } {
  const current = readRemoteRefCommit(view.repoRoot);
  if (current === null || current === view.commit) return { lost: false, view };
  const refreshed = resolveRemoteTicketStoreView(storeRoot);
  if (refreshed.status !== "available") return { lost: false, view };
  return { lost: findRemoteTicket(refreshed, id) !== null, view: refreshed };
}

/** Releases a reservation this invocation acquired but did not use (T-20261207-014).
 * Best-effort by contract: the caller is either about to refuse (validation) or has just
 * failed to write (EEXIST) — neither may be masked by a cleanup failure. A failed
 * release prints the manual `reservation-prune --id` command; it never throws. */
function releaseReservation(repoRoot: string | null, reservation: ReservationResult | null): void {
  if (reservation === null || reservation.status !== "acquired" || repoRoot === null) return;
  const released = releaseTicketId(repoRoot, reservation.id, reservation.commit);
  if (!released.released) {
    console.error(
      releaseFailureMessage({
        id: reservation.id,
        ref: reservation.ref,
        detail: released.detail ?? "no detail",
      }),
    );
  }
}

/** Core create — caller MUST already hold the ticket lock (see withTicketLock). */
function createTicketUnlocked(dir: string, input: CreateTicketInput, opts: CreateTicketOptions): Ticket {
  mkdirSync(dir, { recursive: true });
  // v1.24.0 (§6.1 / ADR-0103 A1.2): the Path-two shape — a registry hub filing
  // a review ticket to co-security — must name the open Path-one delegation.
  if (
    input.parentTicket === undefined &&
    input.requester !== undefined &&
    input.hub === "co-security" &&
    opts.registryHubs !== undefined &&
    opts.registryHubs.includes(input.requester)
  ) {
    throw new ParentTicketRefusedError(
      "PARENT_TICKET_REQUIRED",
      `'${input.requester}' is a hub filing a review ticket to co-security — pass --parent-ticket <id> naming the open Path-one delegation (ADR-0103 Amendment 1 A1.2)`,
    );
  }
  if (input.parentTicket !== undefined) assertValidParentTicket(dir, input.parentTicket, input.hub);
  // v1.15.0: duplicate refusal BEFORE any id is allocated — the 2026-11-03
  // rollback duplicated T-20261103-008/-009 by silently re-filing tickets whose
  // originals had survived. Refusal is store-level (DEC-20261104-02 ruling 5).
  if (!opts.allowDuplicate) {
    const dup = findDuplicateByTitle(dir, input);
    if (dup !== null) throw new DuplicateTicketError(dup.id, dup.title ?? "");
  }
  const prefix = todayPrefix();
  // T-20261207-013 (design §D1/§D2): fold the ORIGIN/MAIN view into the candidate.
  // An id must be proven free on both sides before the write: the local store alone
  // is what reissued T-20261207-008 (allocated in a lagging checkout, adopted and
  // closed on main, then minted again from an older tree). Fail-closed: a repository
  // with an `origin` remote whose `origin/main` ref cannot be read REFUSES (that
  // shape IS the lagging checkout); a store with no git repo / no origin keeps the
  // legacy local-only path — there is no peer checkout to race.
  const storeRoot = storeWorkspaceRoot(dir);
  const allocationMode = resolveIdAllocationMode();
  let view: RemoteTicketStoreView | null = null;
  if (allocationMode === "local") {
    warnLocalAllocationModeOnce();
  } else {
    const resolved = resolveRemoteTicketStoreView(storeRoot);
    if (resolved.status === "unreadable") throw remoteViewRefusal(resolved);
    view = resolved.status === "available" ? resolved : null;
    if (view !== null) reportRemoteBlocked(dir, prefix, view);
  }
  /** Highest id BOTH views agree is free (local max + 1, and above the ref's max). */
  const candidateBase = (): number =>
    Math.max(nextSeqGuess(dir, prefix), view === null ? 0 : remoteMaxSeq(view, prefix) + 1);
  // Skip counter for ids the SCAN cannot see but the filesystem refuses (a
  // case-collision `.YAML` sibling on a case-insensitive volume, or a file landing
  // between the readdir and the write). Reset whenever the base itself advances —
  // a stale skip would otherwise burn ids (T-20261207-013 fixed that shape: the
  // historical `+ attempt` skipped one id per retry even when the store had moved).
  let skip = 0;
  let previousBase = 0;
  const MAX_ATTEMPTS = 50;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    // (5a) Cheap advancement probe: one `git rev-parse`, no tree walk. ANY fetch in
    // this repository moves origin/main for every worktree at once, so a changed ref
    // invalidates the snapshot and the candidate is re-derived from the new one.
    if (view !== null) {
      const current = readRemoteRefCommit(view.repoRoot);
      if (current === null) throw remoteViewRefusal(view);
      if (current !== view.commit) {
        const refreshed = resolveRemoteTicketStoreView(storeRoot);
        if (refreshed.status === "unreadable") throw remoteViewRefusal(refreshed);
        if (refreshed.status === "available") view = refreshed;
      }
    }
    const base = candidateBase();
    if (base > previousBase) skip = 0;
    previousBase = base;
    const seq = base + skip;
    const id = `${prefix}-${String(seq).padStart(3, "0")}`;
    const path = ticketPath(dir, id);
    // v1.18.0 (T-20261129-016): candidate existence guard — bump until free.
    // The scan (nextSeqGuess) and the write are not atomic against writers
    // that materialize files without going through this loop's linkSync
    // (restoreTicket, repair tooling, an out-of-band copy landing between the
    // readdir and the write): a candidate whose path existsSync at write time
    // is skipped, never overwritten. The linkSync EEXIST below remains the
    // concurrency backstop; this guard catches the missed-scan shapes.
    if (existsSync(path)) {
      skip += 1;
      continue;
    }
    // (5c) The remote guard. The union max above normally guarantees this is free,
    // so a hit means the ref advanced mid-attempt (a peer fetched): report the id and
    // its path, refresh, and re-allocate deterministically. Never write it.
    if (view !== null) {
      const remote = findRemoteTicket(view, id);
      if (remote !== null) {
        console.error(new RemoteIdTakenError(id, remote.path, view.ref).message);
        const refreshed = resolveRemoteTicketStoreView(storeRoot);
        if (refreshed.status === "unreadable") throw remoteViewRefusal(refreshed);
        if (refreshed.status === "available") view = refreshed;
        skip += 1;
        continue;
      }
    }
    // (5d) Publish the claim BEFORE writing (T-20261207-014). Everything above proves the
    // id is free as of a READ; only the remote can decide which of two OPEN PRs gets it.
    // The push of a content-free root commit to refs/ticket-reservations/<id> is the
    // atomic CAS: the loser's push is rejected (taken) and it advances one sequence.
    // Skipped when there is no remote view (no git repo / no origin) or when the operator
    // chose TICKET_ID_ALLOCATION_MODE=local — both mean "no peer to coordinate with".
    let reservation: ReservationResult | null = null;
    const reservationRepoRoot = view === null ? null : (view.repoRoot ?? storeRoot);
    if (view !== null && reservationRepoRoot !== null) {
      const reservationFingerprint =
        input.kind === "manual" ? computeFingerprint({ kind: "manual", title: input.title }) : null;
      const claimed = reserveTicketId({
        repoRoot: reservationRepoRoot,
        id,
        fingerprint: reservationFingerprint,
      });
      if (claimed.status === "unavailable") throw reservationRefusal(id, claimed);
      if (claimed.status === "taken") {
        console.error(reservationTakenMessage(id, claimed.ref, claimed.commit));
        skip += 1;
        continue;
      }
      reservation = claimed;
    }
    let ticket: Ticket;
    try {
      ticket = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        id,
        kind: input.kind,
        service: input.kind === "service" ? input.service : undefined,
        title: input.title,
        inputs: input.inputs,
        priority: input.priority,
        not_before: input.not_before,
        hub: input.hub,
        delegation:
          input.requester !== undefined
            ? {
                requesting_project: input.requester,
                ...(input.parentTicket !== undefined ? { parent_ticket: input.parentTicket } : {}),
              }
            : undefined,
        description: input.description,
        status: "backlog",
        attempts: 0,
        created_at: kstIso(),
        history: [{ at: kstIso(), from: null, to: "backlog" }],
        result: null,
        error: null,
      };
      // v1.24.0 (spec 2026-12-06-ticket-identity-reconcile §3.3): mint the immutable
      // identity fingerprint at create time — manual tickets only (a service ticket is a
      // gitignored instance record that never crosses a machine boundary, and two
      // service tickets for the same inputs on the same day are legitimate separate
      // work items). A manual create has no upstream block, so the subject is the
      // normalized title; an unusable (absent/empty) title stays unfingerprinted.
      if (input.kind === "manual") {
        const fingerprint = computeFingerprint({ kind: "manual", title: input.title });
        if (fingerprint !== null) ticket.fingerprint = fingerprint;
      }
      appendContentReceipts(ticket as unknown as Record<string, unknown>, opts.contentReceipts);
      validateTicket(ticket);
      guardTicketWrite(ticket as unknown as Record<string, unknown>);
      if (!writeTicketCandidate(dir, path, ticket, attempt)) {
        // The id was taken on disk (EEXIST / wx fallback): this invocation's claim is
        // unused, so release it before advancing.
        releaseReservation(reservationRepoRoot, reservation);
        skip += 1;
        continue;
      }
    } catch (err) {
      // A refused write must never leave a claim behind: the id would stay blocked for
      // every checkout until a prune. Best-effort; a failed release is reported.
      releaseReservation(reservationRepoRoot, reservation);
      throw err;
    }
    // (6) Post-write race verification: the ref may have advanced while we wrote
    // (a peer's fetch, or a peer's create landing on main). If OUR id is now on the
    // ref, we lost the race → remove the file we just created and re-allocate. The
    // file belongs to this invocation, under the pair lock, so the unlink cannot
    // destroy a peer's work.
    if (view !== null) {
      const post = verifyMintedIdStillFree(view, storeRoot, id);
      view = post.view;
      if (post.lost) {
        try {
          unlinkSync(path);
        } catch {
          /* vanished */
        }
        // The id landed on origin/main, so this reservation is redundant: release it
        // rather than leaving a ref that only prune would collect.
        releaseReservation(reservationRepoRoot, reservation);
        console.error(
          `[ticket-store] ${id} was claimed on ${view.ref} while this create was writing — re-allocating ` +
            `deterministically (T-20261207-013, reservation T-20261207-014)`,
        );
        continue;
      }
    }
    return ticket;
  }
  throw new Error(`[ticket-store] could not allocate a ticket id after ${MAX_ATTEMPTS} attempts`);
}

/** Atomic create-with-content, factored out of the allocation loop (unchanged
 * mechanics). `true` = the fully-formed file is in place; `false` = the id was taken
 * concurrently (EEXIST from linkSync, or from the wx fallback) and the caller must
 * bump. v1.15.0: linkSync atomically materializes the FULLY-FORMED file at the final
 * path and fails with EEXIST when the id was taken concurrently — replacing both the
 * wx probe and the content rename, so the empty-file crash window (a crash between
 * wx-create and rename left a zero-byte .yaml that wedged listTickets and consumed
 * the id) is closed. Documented fallback (design §5.3 / §9): a platform that rejects
 * link() falls back to the historical wx + atomic-rename dance; the empty-file window
 * re-opens only on those platforms and only on a crash between the two calls —
 * recorded as an accepted residual risk, one code path. */
function writeTicketCandidate(dir: string, path: string, ticket: Ticket, attempt: number): boolean {
  const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}-${attempt}`;
  writeFileSync(tmpPath, dump(ticket), "utf-8");
  try {
    linkSync(tmpPath, path);
    try {
      unlinkSync(tmpPath);
    } catch {
      /* best-effort temp cleanup */
    }
    return true;
  } catch (err: unknown) {
    try {
      unlinkSync(tmpPath);
    } catch {
      /* already unlinked or vanished */
    }
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    let fd: number;
    try {
      fd = openSync(path, "wx");
    } catch (fallbackErr: unknown) {
      if ((fallbackErr as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw fallbackErr;
    }
    closeSync(fd);
    writeTicketAtomic(dir, ticket); // overwrite the empty wx-created file with real content
    return true;
  }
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
  /** Outcome summary written to the ticket's `result` field on any transition.
   * The CLI requires a non-empty value for `move <id> done` (T-20260912-023);
   * other statuses accept it too and persist it verbatim (v1.28.0,
   * T-20261206-003 — a `waiting` deferral record is the motivating case). */
  result?: string;
  /** v1.23.0 (spec 2026-12-06-ticket-completion-evidence §3.2): declared completion
   * checks, written to the ticket's `evidence` field on a `done` transition only.
   * Entries persist verbatim with outer whitespace trimmed; order preserved. The
   * shadow|enforce gate is the CLI's (design §3.3), not the store's. */
  evidence?: string[];
  contentReceipts?: ContentReceipts;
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
  // v1.28.0 (T-20261206-003): a supplied result persists on every transition.
  // The CLI has always accepted --result for any target status, so a done-only
  // write discarded an explicitly supplied record with no error; a `waiting`
  // deferral record is the motivating case. `done` keeps its non-empty
  // requirement at the CLI gate above.
  if (opts.result !== undefined) ticket.result = opts.result;
  // v1.23.0: completion evidence lands on the done transition only — a non-done
  // caller's values are ignored (store-level forward compatibility, design §7.16).
  if (to === "done" && opts.evidence !== undefined) ticket.evidence = opts.evidence.map((e) => e.trim());
  appendContentReceipts(ticket as unknown as Record<string, unknown>, opts.contentReceipts);
  // v1.11.0 (U-20261006 runner batch): validate the mutated ticket BEFORE the
  // write. The schema invariants are read-path-only otherwise, so a move could
  // write a state (e.g. upstream inbox+waiting) that NO ticket.ts command could
  // then read or transition — the file wedged until a hand repair.
  validateTicket(ticket);
  writeTicketAtomic(dir, ticket);
  return ticket;
}

export function addTicketContentReceipts(dir: string, id: string, receipts: ContentReceipts): Ticket {
  return withTicketLock(dir, `content-ack:${id}`, () => {
    const ticket = readTicket(dir, id);
    appendContentReceipts(ticket as unknown as Record<string, unknown>, receipts);
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return ticket;
  });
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
 * "never re-resolved". v1.25.0: also records completion evidence derived from the
 * resolution itself (outcome, plus pr_url when present) — the library closeout
 * bypasses the CLI `move done` gate. */
export function setUpstreamResolution(
  dir: string,
  id: string,
  resolution: NonNullable<UpstreamBlock["resolution"]>,
  summary: string,
  contentReceipts?: ContentReceipts,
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
    // v1.25.0 (spec 2026-12-06-ticket-completion-evidence-design §3.3/§13): this
    // closeout reaches `done` through the library, not `ticket.ts move`, so the CLI
    // evidence gate never sees it. Record the proof the resolution already carries —
    // the outcome, and the PR URL when one was supplied — inside this same locked
    // atomic write. Callers gain no new obligation and no second write surface.
    const derivedEvidence = [
      `upstream resolution --outcome ${resolution.outcome} → resolution recorded`,
      ...(resolution.pr_url ? [`upstream resolution pr_url → ${resolution.pr_url}`] : []),
    ];
    ticket.evidence = [...(ticket.evidence ?? []), ...derivedEvidence].slice(-20);
    appendContentReceipts(ticket as unknown as Record<string, unknown>, contentReceipts);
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

/** v1.19.0 §3-C (T-20261129-021, spec
 * docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md): the sanctioned
 * LOCKED byte-identical restore. Gate-repair flows (dev-sync 3.88's
 * verbatim-restore guidance, ticket-file repair) previously landed bytes with
 * raw `cp` — writers that materialize WITHOUT linkSync, exactly the class the
 * v1.18.0 bump guard absorbs only after the fact. This helper runs under the
 * PAIR lock, so a concurrent create can no longer allocate or scan-past the
 * restored id between the existence check and the rename.
 *
 * 1. `basename(sourcePath)` must match ^(T|U)-\d{8}-\d{3,4}\.yaml$ — the same
 *    path-escape guard class as ticketPath.
 * 2. Refuse when the live target exists (restoreTicket's idempotence guard,
 *    same error text).
 * 3. Byte-identical copy: readFileSync → write to `<target>.tmp-<pid>-<ts>` →
 *    renameSync (atomic; the content is never re-dumped, so byte-identity
 *    holds by construction).
 * 4. Parse + validateTicket the copy as a WARNING to stderr only (not a
 *    refusal) — repair restores legitimately re-materialize historical bytes
 *    that may predate a schema bump; refusing them would block sanctioned
 *    repairs.
 *
 * The v1.18.0 existsSync bump guard stays unchanged — defense in depth
 * against writers this helper cannot reach (unknown external tools). */
const RESTORE_FILE_ID_PATTERN = /^(T|U)-\d{8}-\d{3,4}\.yaml$/;

export function restoreTicketFile(targetStoreDir: string, sourcePath: string): Ticket {
  const base = basename(sourcePath);
  if (!RESTORE_FILE_ID_PATTERN.test(base)) {
    throw new Error(
      `[ticket-store] restore-file: source basename ${JSON.stringify(base)} does not match ` +
        `^(T|U)-\\d{8}-\\d{3,4}\\.yaml$ — refusing (path-escape guard, same class as ticketPath)`,
    );
  }
  const id = base.replace(/\.yaml$/, "");
  withTicketPairLock(targetStoreDir, "restore-file", () => {
    const dst = ticketPath(targetStoreDir, id);
    if (existsSync(dst)) {
      throw new Error(`[ticket-store] a live ticket ${id} already exists — nothing to restore`);
    }
    mkdirSync(targetStoreDir, { recursive: true });
    const bytes = readFileSync(sourcePath);
    const tmpPath = `${dst}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmpPath, bytes);
    renameSync(tmpPath, dst);
  });
  // Parse + validate as WARNING only — never a refusal (§3-C step 4).
  const dstPath = ticketPath(targetStoreDir, id);
  try {
    validateTicket(loadYamlCapped<unknown>(dstPath));
  } catch (err) {
    console.error(
      `[ticket-store] restore-file warning: restored ${id} does not validate against the current schema: ` +
        `${(err as Error).message} — kept verbatim per the repair contract`,
    );
  }
  return readTicketRaw(targetStoreDir, id);
}

// ── v1.20.0 (T-20261129-028): sanctioned store mirror for fresh worktrees ─────
// Spec docs/designs/2026-11-29-ticket-store-root-resolution-design.md. A fresh
// detached git worktree shares .git but NOT untracked/ignored files, so the
// live store's gitignored halves (tickets/*.yaml, tickets/archive/) and the
// not-yet-committed governance yamls physically exist only in the checkout
// they were created in. dev-sync 3.87 resolves its stores cwd-relative, so
// every fresh-worktree landing train FATALed until the store was hand-copied.
// This helper is the sanctioned form of that copy — see the header changelog
// for the option-(a) rejection and the auto-mirror ruling.

/** One file in a mirror plan. */
export interface MirrorEntry {
  /** Path relative to the workspace root (e.g. tickets/T-20261129-001.yaml). */
  relPath: string;
  /** copy = target absent; skip-identical = target bytes equal; conflict =
   * target exists with differing bytes (blocks an apply, all-or-nothing). */
  action: "copy" | "skip-identical" | "conflict";
  source: string;
  target: string;
  /** Byte sizes, when both sides exist (conflict and skip-identical rows). */
  sourceBytes?: number;
  targetBytes?: number;
}

export interface MirrorPlan {
  entries: MirrorEntry[];
  copyCount: number;
  skipCount: number;
  conflicts: MirrorEntry[];
  /** Non-regular entries (symlinks etc.) observed and skipped, never followed. */
  skippedIrregular: string[];
}

/** The four mirrored subtrees, relative to the workspace root, in canonical
 * order (service first, governance second — mirrors the pair-lock order).
 * The two LIVE store roots are non-recursive by design: a live store is a
 * flat directory of <id>.yaml files plus lock artifacts, and recursing would
 * drag in arbitrary sibling content (an agent's scratch dir under tickets/
 * must not travel). The two ARCHIVE roots recurse (archive layouts may nest). */
const MIRROR_REL_DIRS: Array<{ rel: string; recursive: boolean }> = [
  { rel: join("tickets"), recursive: false },
  { rel: join("tickets", "archive"), recursive: true },
  { rel: join("tickets", "governance"), recursive: false },
  { rel: join("tickets", "governance", "archive"), recursive: true },
];

/** Lock objects (.ticket-lock dir, .ticket-lock.flock, .ticket-lock.owner) and
 * atomic-write residue (${final}.tmp-${pid}-${ts}) never mirror — transient
 * state of the SOURCE tree, and stale lock artifacts must not resurrect as
 * fresh ones. */
function isMirrorExcluded(name: string): boolean {
  return name.startsWith(".ticket-lock") || name.includes(".tmp-");
}

function walkMirrorDir(absDir: string, relDir: string, targetRoot: string, plan: MirrorPlan, recursive: boolean): void {
  let dirents: Dirent[];
  try {
    dirents = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return; // absent subtree contributes nothing (fresh worktree archives)
  }
  for (const entry of dirents) {
    if (isMirrorExcluded(entry.name)) continue;
    const abs = join(absDir, entry.name);
    const rel = join(relDir, entry.name);
    if (!entry.isFile()) {
      if (entry.isDirectory() && recursive) walkMirrorDir(abs, rel, targetRoot, plan, recursive);
      else if (!entry.isDirectory()) plan.skippedIrregular.push(rel);
      continue;
    }
    const target = join(targetRoot, rel);
    // A ticket store contains ticket yaml files — nothing else travels.
    // Non-yaml entries (.DS_Store, editor scratch) are local noise of the
    // source tree (dogfood finding, T-20261129-028 apply train).
    if (!entry.name.endsWith(".yaml")) continue;
    let sourceBytes: Buffer;
    try {
      sourceBytes = readFileSync(abs);
    } catch {
      continue; // vanished mid-walk — the re-plan inside the lock is authoritative
    }
    if (!existsSync(target)) {
      plan.entries.push({ relPath: rel, action: "copy", source: abs, target });
      plan.copyCount++;
      continue;
    }
    const targetBytes = readFileSync(target);
    if (sourceBytes.equals(targetBytes)) {
      plan.entries.push({
        relPath: rel,
        action: "skip-identical",
        source: abs,
        target,
        sourceBytes: sourceBytes.length,
        targetBytes: targetBytes.length,
      });
      plan.skipCount++;
    } else {
      plan.entries.push({
        relPath: rel,
        action: "conflict",
        source: abs,
        target,
        sourceBytes: sourceBytes.length,
        targetBytes: targetBytes.length,
      });
      plan.conflicts.push(plan.entries[plan.entries.length - 1]);
    }
  }
}

/** Module-level context for the walker (the walk signature stays two-arg so
 * tests can call planTicketStoreMirror without plumbing). Set per call. */
let MIRROR_PLAN_CONTEXT = { targetRoot: "" };

/** Read-only plan of what mirrorTicketStore would do. Lock-free (best-effort
 * view, consistent with the dry-run convention); an APPLY always re-plans
 * inside the source pair lock — a plan computed outside is stale by
 * definition. */
export function planTicketStoreMirror(sourceRoot: string, targetRoot: string): MirrorPlan {
  const sourceTickets = join(resolve(sourceRoot), "tickets");
  const targetTickets = join(resolve(targetRoot), "tickets");
  assertMirrorRoots(sourceTickets, targetTickets);
  const plan: MirrorPlan = { entries: [], copyCount: 0, skipCount: 0, conflicts: [], skippedIrregular: [] };
  const resolvedTargetRoot = resolve(targetRoot);
  for (const { rel, recursive } of MIRROR_REL_DIRS) {
    walkMirrorDir(join(resolve(sourceRoot), rel), rel, resolvedTargetRoot, plan, recursive);
  }
  return plan;
}

/** Shared pre-lock validation for both plan and apply: the source store must
 * exist, and the two resolved stores must neither coincide nor contain one
 * another (cross-tree aliasing / self-mirror guard). */
function assertMirrorRoots(sourceTickets: string, targetTickets: string): void {
  if (!existsSync(sourceTickets)) {
    throw new Error(`[ticket-store] mirror-store: source store not found at ${sourceTickets}`);
  }
  if (
    sourceTickets === targetTickets ||
    isInside(sourceTickets, targetTickets) ||
    isInside(targetTickets, sourceTickets)
  ) {
    throw new Error(
      `[ticket-store] mirror-store: source and target stores overlap (${sourceTickets} vs ${targetTickets}) — refusing (self/overlap guard)`,
    );
  }
}

/** Containment probe without symlink resolution (path-shape only — the walk
 * above never follows symlinks). */
function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/** v1.20.0 (T-20261129-028, spec
 * docs/designs/2026-11-29-ticket-store-root-resolution-design.md): the
 * sanctioned byte-identical store mirror from a source workspace (usually the
 * shared checkout) into the invoking tree (usually a fresh detached worktree)
 * — the store-resolution companion to §3-C's restoreTicketFile.
 *
 * Contract:
 * 1. Scope is exactly the four store subtrees (service live, service archive,
 *    governance live, governance archive); lock objects (.ticket-lock*) and
 *    atomic-write residue (*.tmp-*) are excluded at every level.
 * 2. The SOURCE pair lock is held for the whole apply (withTicketPairLock,
 *    canonical service→governance order, holder "mirror-store") and the plan
 *    is re-computed INSIDE it — a concurrent create/move cannot tear the
 *    copy. The TARGET store is not locked: it is the invoking train's own
 *    fresh tree (documented; no cross-tree lock scope).
 * 3. All-or-nothing by default: any conflict (target exists, differing bytes)
 *    throws listing every conflict with both byte sizes and writes NOTHING —
 *    the mirrored tree must not silently diverge from the live store.
 *    opts.absentOnly (CLI --absent-only) is the ONE explicit exception, added
 *    on the apply train's own dogfood (T-20261129-028, design §3.1 amendment):
 *    against a foreign-occupied main checkout the conflicts are the SOURCE
 *    side's in-flight tracked-ticket edits the target legitimately does not
 *    take, and refusing wholesale also withholds the conflict-free payload
 *    (the gitignored service store + untracked governance yamls — exactly
 *    what a fresh worktree lacks). absentOnly copies only target-absent
 *    files, never overwrites, and the caller reports the skipped conflicts
 *    loudly; default mode is unchanged.
 * 4. Byte identity by construction: readFileSync → `<target>.tmp-…` →
 *    renameSync; content is never re-dumped or schema-validated (a transport,
 *    not a repair — restoreTicketFile owns the repair semantics).
 * 5. Nothing is staged — no git invocation anywhere in this path; residency
 *    is governed by the existing .gitignore rules, and the sync pipeline owns
 *    staging. */
export function mirrorTicketStore(
  sourceRoot: string,
  targetRoot: string,
  opts: { apply?: boolean; absentOnly?: boolean } = {},
): MirrorPlan {
  const apply = opts.apply !== false;
  const absentOnly = opts.absentOnly === true;
  if (!apply) return planTicketStoreMirror(sourceRoot, targetRoot);
  // Validate BEFORE the lock: lock acquisition mkdirs its lock dir, which
  // would otherwise materialize <source>/tickets/ out of thin air and let a
  // missing source store slip past validation.
  const sourceTickets = join(resolve(sourceRoot), "tickets");
  const targetTickets = join(resolve(targetRoot), "tickets");
  assertMirrorRoots(sourceTickets, targetTickets);
  const plan = withTicketPairLock(sourceTickets, "mirror-store", () => {
    // Re-plan INSIDE the lock: the authoritative snapshot.
    const fresh = planTicketStoreMirror(sourceRoot, targetRoot);
    if (fresh.conflicts.length > 0 && !absentOnly) {
      const lines = fresh.conflicts
        .map((c) => `   ${c.relPath}: source ${c.sourceBytes} bytes vs target ${c.targetBytes} bytes`)
        .join("\n");
      throw new Error(
        `[ticket-store] mirror-store: ${fresh.conflicts.length} conflicting file(s) — refusing (all-or-nothing, nothing written):\n${lines}\n` +
          `   Inspect each divergence: the mirrored tree must not silently diverge from the live store. ` +
          `Resolve consciously (align or remove the target file), pass --dry-run to survey first, ` +
          `or pass --absent-only when the conflicts are the SOURCE side's in-flight tracked edits ` +
          `the target tree legitimately does not take (e.g. a foreign-occupied main checkout) — ` +
          `absent-only copies only the files the target tree lacks and never overwrites.`,
      );
    }
    for (const entry of fresh.entries) {
      if (entry.action !== "copy") continue;
      mkdirSync(dirname(entry.target), { recursive: true });
      const bytes = readFileSync(entry.source);
      const tmpPath = `${entry.target}.tmp-${process.pid}-${Date.now()}`;
      writeFileSync(tmpPath, bytes);
      renameSync(tmpPath, entry.target);
    }
    return fresh;
  });
  return plan;
}

/** Outcome of the bounded try-lock mirror. `lockOccupied` distinguishes "the
 * source store's pair lock was held by someone else within the short deadline"
 * (caller prints guidance and SKIPS — never wedges) from any other failure
 * (caller treats it as its own step failure). */
export type TryMirrorResult = { ok: true; plan: MirrorPlan } | { ok: false; lockOccupied: boolean; reason: string };

/** v1.22.0 (T-20261202-024, design §3.2): `mirrorTicketStore(sourceRoot,
 * targetRoot, { apply: true, absentOnly: true })` under a SHORT try-lock —
 * the bounded remediation entry point for the dev-sync fresh-worktree
 * bootstrap step, which must never wedge on a foreign lock holder.
 *
 * Mechanics: the canonical apply path is reused whole (same pair lock, same
 * re-plan-inside-the-lock, same never-overwrite absent-only semantics); only
 * the acquisition deadline differs — TICKET_LOCK_TIMEOUT_MS is temporarily
 * set to `opts.timeoutMs` (default 1500ms) for the duration of the one
 * synchronous apply and restored in a finally. The timeout error's stable
 * message fragment ("could not acquire the ticket lock") classifies
 * occupation; every other throw (source store missing, overlap guard, copy
 * error) surfaces as `{ ok: false, lockOccupied: false }`. */
export function tryMirrorTicketStoreAbsentOnly(
  sourceRoot: string,
  targetRoot: string,
  opts: { timeoutMs?: number } = {},
): TryMirrorResult {
  const timeoutMs = opts.timeoutMs ?? 1500;
  const prev = process.env.TICKET_LOCK_TIMEOUT_MS;
  process.env.TICKET_LOCK_TIMEOUT_MS = String(timeoutMs);
  try {
    const plan = mirrorTicketStore(sourceRoot, targetRoot, { apply: true, absentOnly: true });
    return { ok: true, plan };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const lockOccupied = reason.includes("could not acquire the ticket lock");
    return { ok: false, lockOccupied, reason };
  } finally {
    if (prev === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
    else process.env.TICKET_LOCK_TIMEOUT_MS = prev;
  }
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

// ── v1.23.0: delegation change requests (design 2026-12-06 §4) ────────────────
// The approval state machine rides BESIDE the ticket status chain (§4.2): a
// `done` ticket has no outgoing edge, so "approved, then the scope changes
// again" needs its own lifecycle. One writer per ticket (§5.2): the spoke files,
// the hub PM reviews/approves/rejects/supersedes, the root PM escalates.

export type ChangeRequestRefusalCode =
  | "NO_DELEGATION"
  | "NO_CHANGE_REQUEST"
  | "STATE_REFUSED"
  | "SELF_APPROVAL_REFUSED"
  | "HUB_MISMATCH"
  | "SECURITY_REVIEW_MISSING"
  | "SECURITY_REVIEW_REFUSED"
  | "SNAPSHOT_STALE"
  | "HUB_NOT_ATTESTED"
  | "DEC_MISSING"
  | "ESCALATION_TOO_EARLY"
  | "ESCALATION_HUB_ATTESTED"
  | "ESCALATION_AUTH_SURFACE_DEGRADED"
  | "SUPERSEDED_REFUSED";

/** Typed change-request refusal (§4.3). `code` is the stable token the CLI
 * prints; every refusal is thrown BEFORE any write — zero-write is the contract. */
export class ChangeRequestRefusedError extends Error {
  readonly code: ChangeRequestRefusalCode;
  constructor(code: ChangeRequestRefusalCode, message: string) {
    super(`[ticket-store] ${code}: ${message}`);
    this.name = "ChangeRequestRefusedError";
    this.code = code;
  }
}

/** The three-day escalation window (§4.9 item 1), measured from the derived
 * `awaiting_since` — the `at` of the last `change-request-reviewed` entry. */
export const ESCALATION_WAITING_MS = 3 * 24 * 3_600_000;

export type ChangeRequestActorKind = "hub-pm" | "root-pm" | "spoke-pm" | "spoke-tenant";

export interface ChangeRequestActor {
  kind: ChangeRequestActorKind;
  /** The project the actor attests (hub name for a hub-pm suffix, spoke/tenant id). */
  project?: string;
  raw: string;
}

/** Approval-actor grammar for this subcommand (§4.3): `hub-pm[:<hub>]`,
 * `root-pm`, `spoke-pm:<project>`, `spoke-tenant:<tenant>`. The optional hub
 * suffix is the project attestation the HUB_MISMATCH check consumes; a bare
 * `hub-pm` is accepted as the ticket's own hub PM. Deliberately separate from
 * reprioritize.ts's grammar, which stays untouched. */
export function parseChangeRequestActor(raw: string): ChangeRequestActor | null {
  if (raw === "hub-pm") return { kind: "hub-pm", raw };
  if (raw === "root-pm") return { kind: "root-pm", raw };
  const hub = /^hub-pm:(co-[a-z0-9-]{1,40})$/.exec(raw);
  if (hub) return { kind: "hub-pm", project: hub[1], raw };
  const spoke = /^spoke-pm:(co-[a-z0-9-]{1,40})$/.exec(raw);
  if (spoke) return { kind: "spoke-pm", project: spoke[1], raw };
  const tenant = /^spoke-tenant:(gw-[0-9a-f]{12})$/.exec(raw);
  if (tenant) return { kind: "spoke-tenant", project: tenant[1], raw };
  return null;
}

function isoAt(nowMs: number | undefined): string {
  // KST to match every other ticket timestamp (v1.12.0 ticket KST unification):
  // validateTicket compares history[].at LEXICALLY for monotonicity, so a UTC
  // "Z" stamp written after a KST "+09:00" one reads as predating it.
  return kstIso(new Date(nowMs ?? Date.now()));
}

function requireDelegation(ticket: Ticket, id: string): NonNullable<Ticket["delegation"]> {
  if (!ticket.delegation || !ticket.hub) {
    throw new ChangeRequestRefusedError(
      "NO_DELEGATION",
      `${id} carries no delegation block — only a ticket filed through delegate.ts has an approval gate (run: bun scripts/delegate.ts create … --hub <hub>)`,
    );
  }
  return ticket.delegation;
}

function requireChangeRequest(ticket: Ticket, id: string): ChangeRequestBlock {
  const delegation = requireDelegation(ticket, id);
  if (!delegation.change_request) {
    throw new ChangeRequestRefusedError("NO_CHANGE_REQUEST", `${id} carries no change request`);
  }
  return delegation.change_request;
}

/** The recomputed payload hash of the CR as it sits in the ticket now (§4.4).
 * QA M-2: requesting_project is part of the hashed payload, so re-pointing the
 * requester after review/approval changes the hash and forces a new review. */
export function changeRequestPayloadHash(cr: ChangeRequestBlock, requestingProject: string): string {
  return payloadSha256({ ...cr, requesting_project: requestingProject });
}

/** `at` of the last `change-request-reviewed` history entry — the derived
 * `awaiting_since` (§4.1). Nothing else can start the escalation clock. */
export function changeRequestAwaitingSince(ticket: Ticket): string | null {
  for (let i = ticket.history.length - 1; i >= 0; i--) {
    const e = ticket.history[i];
    if (isActionEntry(e) && e.action === "change-request-reviewed") return e.at;
  }
  return null;
}

function decideActor(
  actor: ChangeRequestActor,
  ticket: Ticket,
  delegation: NonNullable<Ticket["delegation"]>,
  escalated: boolean,
): void {
  if (actor.kind === "spoke-pm" || actor.kind === "spoke-tenant") {
    throw new ChangeRequestRefusedError(
      "SELF_APPROVAL_REFUSED",
      `a spoke actor (${actor.raw}) never decides its own change request — the hub PM decides`,
    );
  }
  if (actor.project !== undefined && actor.project === delegation.requesting_project) {
    throw new ChangeRequestRefusedError(
      "SELF_APPROVAL_REFUSED",
      `actor ${actor.raw} is the requesting project — self-approval is refused`,
    );
  }
  if (escalated && actor.kind !== "root-pm") {
    throw new ChangeRequestRefusedError("HUB_MISMATCH", `the escalation path needs --actor root-pm (got ${actor.raw})`);
  }
  if (!escalated) {
    if (actor.kind !== "hub-pm") {
      throw new ChangeRequestRefusedError(
        "HUB_MISMATCH",
        `the hub path needs a hub-pm actor (got ${actor.raw}); the workspace-root PM approves only through the 3-day escalation`,
      );
    }
    if ((actor.project ?? ticket.hub) !== ticket.hub) {
      throw new ChangeRequestRefusedError("HUB_MISMATCH", `hub-pm actor ${actor.raw} does not own hub '${ticket.hub}'`);
    }
  }
}

/** Read a hub's effective operational state from its project dir; an absent
 * file is NOT-ATTESTED (null), an unreadable file fails closed. */
function hubEffectiveState(hubProjectDir: string, hub: string, nowMs: number): OperationalState | null {
  let state: HubStateFile | null;
  try {
    state = readState(hubProjectDir, hub);
  } catch (err) {
    if (err instanceof HubStateError) {
      throw new ChangeRequestRefusedError("HUB_NOT_ATTESTED", `hub '${hub}' state is unreadable: ${err.message}`);
    }
    throw err;
  }
  if (state === null) return null;
  return effectiveOperationalState(state, nowMs);
}

/** QA L-3: a DEC id is shape-checked BEFORE any filesystem join — a
 * caller-supplied id can otherwise escape the decisions directory. */
const DEC_ID_SHAPE = /^DEC-\d{8}-\d{2}$/;

function requireDecIdShape(decId: string, label: string): void {
  if (!DEC_ID_SHAPE.test(decId)) {
    throw new ChangeRequestRefusedError(
      "DEC_MISSING",
      `${label} ${JSON.stringify(decId)} is not a DEC-YYYYMMDD-NN id — refusing the filesystem lookup`,
    );
  }
}

function decFileExists(decisionsDir: string, decId: string): boolean {
  return DEC_ID_SHAPE.test(decId) && existsSync(join(decisionsDir, `${decId}.md`));
}

export interface FileChangeRequestInput {
  scopeSummary: string;
  affectedPaths: string[];
  touchesAuthSurface: boolean;
  privateRef?: string;
  /** Defaults to `spoke-pm:<delegation.requesting_project>` — the spoke files. */
  actor?: string;
  nowMs?: number;
}

/** §4.11: a newer CR supersedes the current one. When the older block is not
 * already `superseded`, one audit entry records the edge (the new id goes into
 * `reason`, since from/to stay the CR state pair per §4.6). */
export function fileChangeRequest(dir: string, id: string, input: FileChangeRequestInput): Ticket {
  return withTicketLock(dir, `change-request-file:${id}`, () => {
    const ticket = readTicket(dir, id);
    const delegation = requireDelegation(ticket, id);
    const now = isoAt(input.nowMs);
    const actor = input.actor ?? `spoke-pm:${delegation.requesting_project}`;

    const previous = delegation.change_request;
    const filedCount = ticket.history.filter((e) => isActionEntry(e) && e.action === "change-request-filed").length;
    let seq = filedCount + 1;
    const candidate = () => `CR-${ticket.id}-${String(seq).padStart(2, "0")}`;
    if (previous !== undefined && previous.id === candidate()) seq++;
    const crId = candidate();

    if (previous !== undefined && previous.state !== "superseded") {
      ticket.history.push({
        at: now,
        action: "change-request-superseded",
        actor: `spoke-pm:${delegation.requesting_project}`,
        from: previous.state,
        to: "superseded",
        field: "change_request",
        reason: `superseded by ${crId}`,
      });
    }

    const cr: ChangeRequestBlock = {
      id: crId,
      state: "requested",
      requested_at: now,
      requested_by: delegation.requesting_project,
      scope_summary: input.scopeSummary,
      ...(input.privateRef !== undefined ? { private_ref: input.privateRef } : {}),
      affected_paths: [...input.affectedPaths],
      touches_auth_surface: input.touchesAuthSurface,
      payload_sha256: payloadSha256({
        id: crId,
        requesting_project: delegation.requesting_project,
        scope_summary: input.scopeSummary,
        affected_paths: input.affectedPaths,
        touches_auth_surface: input.touchesAuthSurface,
      }),
    };
    ticket.delegation = { ...delegation, change_request: cr };
    ticket.history.push({
      at: now,
      action: "change-request-filed",
      actor,
      from: previous?.state ?? "none",
      to: "requested",
      field: "change_request",
    });
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

export interface ReviewChangeRequestInput {
  /** `hub-pm[:<hub>]` — the hub PM files the co-security review and transcribes its verdict. */
  actor: string;
  /** Omitted: the requested -> security_review dispatch step (§5.2 step 2). */
  verdict?: SecurityVerdict;
  /** security_review.ref — the co-security DEC id. Required with a verdict. */
  decRef?: string;
  /** The hash the reviewer saw; defaults to the current payload hash. */
  reviewedSha?: string;
  conditions?: string;
  degradedCapabilities?: string[];
  /** verdict=fail only: the hub PM's ruling that turns the fail into `rejected` (§4.2). */
  rejectionReason?: string;
  rejectionDecId?: string;
  /** QA M-1 (§5.4): co-security's effective state, tri-state and FAIL CLOSED —
   * `null` means NOT-ATTESTED (absent/unreadable state file). */
  securityHubEffective?: SecurityHubEffective;
  /** QA H-1 (§4.7): <root>/Projects/co-security/docs/decisions — required with
   * a verdict so the cited co-security DEC is proven to exist. */
  securityDecisionsDir?: string;
  nowMs?: number;
}

/** QA M-1: only an attested AVAILABLE/DEGRADED hub may clear an auth-surface
 * review; null/UNAVAILABLE refuse. RECOVERY is mapped here by the CLI. */
export type SecurityHubEffective = "AVAILABLE" | "DEGRADED" | "UNAVAILABLE" | null;

/** §5.2/§4.2: the hub PM dispatches the review (requested -> security_review)
 * and later transcribes co-security's verdict (security_review ->
 * awaiting_approval | rejected). A fail verdict does not reject on its own —
 * the transcription carries the hub PM's rejection ruling and DEC. */
export function reviewChangeRequest(dir: string, id: string, input: ReviewChangeRequestInput): Ticket {
  return withTicketLock(dir, `change-request-review:${id}`, () => {
    const ticket = readTicket(dir, id);
    const delegation = requireDelegation(ticket, id);
    const actor = parseChangeRequestActor(input.actor);
    if (actor === null || actor.kind !== "hub-pm" || (actor.project ?? ticket.hub) !== ticket.hub) {
      throw new ChangeRequestRefusedError(
        "HUB_MISMATCH",
        `review is a hub-pm action on hub '${ticket.hub}' (got actor ${input.actor})`,
      );
    }
    const cr = requireChangeRequest(ticket, id);
    const now = isoAt(input.nowMs);

    if (input.verdict === undefined) {
      if (cr.state !== "requested") {
        throw new ChangeRequestRefusedError(
          "STATE_REFUSED",
          `change request ${cr.id} is ${cr.state} — the review dispatch needs state requested`,
        );
      }
      ticket.delegation = { ...delegation, change_request: { ...cr, state: "security_review" } };
      ticket.history.push({
        at: now,
        action: "change-request-reviewed",
        actor: "hub-pm",
        from: "requested",
        to: "security_review",
        field: "change_request",
      });
      validateTicket(ticket);
      writeTicketAtomic(dir, ticket);
      return readTicket(dir, id);
    }

    if (cr.state !== "security_review") {
      throw new ChangeRequestRefusedError(
        "STATE_REFUSED",
        `change request ${cr.id} is ${cr.state} — a verdict needs state security_review`,
      );
    }
    // QA M-1 (§5.4): the auth-surface floor fails CLOSED. A DEGRADED hub, an
    // UNAVAILABLE hub, and a NOT-ATTESTED hub (null — absent or unreadable
    // state file) all refuse an authentication-surface review. Only an
    // attested AVAILABLE hub may clear it.
    if (cr.touches_auth_surface) {
      if (input.securityHubEffective === "DEGRADED") {
        throw new ChangeRequestRefusedError(
          "SECURITY_REVIEW_REFUSED",
          `change request ${cr.id} touches an authentication surface while co-security is DEGRADED — the never-in-DEGRADED floor forbids the review (design 2026-12-06 §5.4)`,
        );
      }
      if (input.securityHubEffective === "UNAVAILABLE" || input.securityHubEffective === null) {
        throw new ChangeRequestRefusedError(
          "SECURITY_REVIEW_REFUSED",
          `change request ${cr.id} touches an authentication surface while co-security is ${input.securityHubEffective ?? "NOT-ATTESTED"} — an unreviewable auth-surface change is refused, not waved through (design 2026-12-06 §5.4)`,
        );
      }
    }
    // QA M-1: a DEGRADED review of a non-auth change records the reduced
    // surface it was issued from; an omitted record is refused.
    if (
      input.securityHubEffective === "DEGRADED" &&
      (input.degradedCapabilities === undefined || input.degradedCapabilities.length === 0)
    ) {
      throw new ChangeRequestRefusedError(
        "SECURITY_REVIEW_REFUSED",
        `change request ${cr.id} was reviewed from a DEGRADED co-security — --degraded-capabilities is required to record the reduced surface`,
      );
    }
    if (typeof input.decRef !== "string" || input.decRef.trim() === "") {
      throw new Error("[ticket-store] review --verdict requires a co-security DEC reference (decRef)");
    }
    // QA H-1 (§4.7) + L-3: prove the cited co-security DEC exists, after a
    // shape check, before any write. An unverifiable verdict is a refusal.
    requireDecIdShape(input.decRef, "security_review.ref");
    if (input.securityDecisionsDir === undefined) {
      throw new ChangeRequestRefusedError(
        "DEC_MISSING",
        "review --verdict needs the co-security decisions directory (securityDecisionsDir) — refusing an unverifiable DEC reference",
      );
    }
    if (!decFileExists(input.securityDecisionsDir, input.decRef)) {
      throw new ChangeRequestRefusedError(
        "DEC_MISSING",
        `no co-security DEC record ${input.decRef} in ${input.securityDecisionsDir} — the verdict must cite a decision that exists (design §4.7)`,
      );
    }
    const reviewedSha = input.reviewedSha ?? cr.payload_sha256;
    const next: ChangeRequestBlock = {
      ...cr,
      security_review: {
        verdict: input.verdict,
        reviewer: "co-security",
        ref: input.decRef,
        at: now,
        reviewed_sha256: reviewedSha,
        ...(input.conditions !== undefined ? { conditions: input.conditions } : {}),
        ...(input.degradedCapabilities !== undefined ? { degraded_capabilities: [...input.degradedCapabilities] } : {}),
      },
    };
    if (input.verdict === "fail") {
      if (typeof input.rejectionReason !== "string" || typeof input.rejectionDecId !== "string") {
        throw new Error(
          "[ticket-store] a fail verdict requires the hub PM's rejection ruling (rejectionReason + rejectionDecId)",
        );
      }
      requireDecIdShape(input.rejectionDecId, "rejection.dec_id");
      next.state = "rejected";
      next.rejection = {
        by: "hub-pm",
        at: now,
        reason: input.rejectionReason,
        dec_id: input.rejectionDecId,
      };
      ticket.history.push({
        at: now,
        action: "change-request-rejected",
        actor: "hub-pm",
        from: "security_review",
        to: "rejected",
        field: "change_request",
        decision: input.rejectionDecId,
      });
    } else {
      next.state = "awaiting_approval";
      ticket.history.push({
        at: now,
        action: "change-request-reviewed",
        actor: "hub-pm",
        from: "security_review",
        to: "awaiting_approval",
        field: "change_request",
        decision: input.decRef,
      });
    }
    ticket.delegation = { ...delegation, change_request: next };
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

export interface ApproveChangeRequestInput {
  actor: string;
  /** DEC-YYYYMMDD-NN in the deciding project's docs/decisions/. */
  decId: string;
  /** <root>/Projects/<hub> — the hub state file and its docs/decisions live here. */
  hubProjectDir: string;
  /** <root>/docs/decisions — the root-pm escalation's DEC location. */
  rootDecisionsDir: string;
  escalationReason?: string;
  nowMs?: number;
}

export interface ChangeRequestApprovalResult {
  ticket: Ticket;
  /** true when the CR was already approved with the same hash (§4.5 no-op success). */
  noop: boolean;
  /** `ESCALATION_ALLOWED` only on the root-pm path (§4.3 allow code). */
  code: "ESCALATION_ALLOWED" | null;
}

function approveUnlocked(
  dir: string,
  id: string,
  input: ApproveChangeRequestInput,
  escalated: boolean,
): ChangeRequestApprovalResult {
  const ticket = readTicket(dir, id);
  const delegation = requireDelegation(ticket, id);
  const cr = requireChangeRequest(ticket, id);
  const actor = parseChangeRequestActor(input.actor);
  if (actor === null) {
    throw new ChangeRequestRefusedError(
      "SELF_APPROVAL_REFUSED",
      `unrecognized approval actor ${JSON.stringify(input.actor)} — use hub-pm[:<hub>] or root-pm`,
    );
  }
  decideActor(actor, ticket, delegation, escalated);

  const current = changeRequestPayloadHash(cr, delegation.requesting_project);
  if (cr.state === "approved") {
    if (cr.approval !== undefined && cr.approval.approved_sha256 === current) {
      return { ticket, noop: true, code: escalated ? "ESCALATION_ALLOWED" : null }; // §4.5 idempotent re-approval
    }
    throw new ChangeRequestRefusedError(
      "SUPERSEDED_REFUSED",
      `${cr.id} is already approved with a different payload hash — the spoke must file a new change request`,
    );
  }
  // Terminal states refuse first: there is nothing to approve and no state path
  // back (a rejected CR is never reopened, §4.10; a superseded one is replaced).
  if (cr.state === "rejected" || cr.state === "superseded") {
    throw new ChangeRequestRefusedError(
      "STATE_REFUSED",
      `${cr.id} is ${cr.state} — a ${cr.state} change request is terminal; the spoke files a new one`,
    );
  }
  // Then the fail-closed core (§4.3): no approval lands on an unreviewed or
  // post-review-mutated scope, on either path. This runs before the lifecycle
  // gate so an unreviewed CR reports SECURITY_REVIEW_MISSING, not STATE_REFUSED.
  const review = cr.security_review;
  if (review === undefined || review.verdict === "fail") {
    throw new ChangeRequestRefusedError(
      "SECURITY_REVIEW_MISSING",
      `${cr.id} has no passing co-security verdict — no approval lands on an unreviewed scope`,
    );
  }
  if (review.reviewed_sha256 !== current || cr.payload_sha256 !== current) {
    throw new ChangeRequestRefusedError(
      "SNAPSHOT_STALE",
      `${cr.id} scope changed after the co-security review (reviewed ${review.reviewed_sha256.slice(0, 12)}…, now ${current.slice(0, 12)}…) — file a new change request`,
    );
  }
  if (cr.state !== "awaiting_approval") {
    throw new ChangeRequestRefusedError(
      "STATE_REFUSED",
      `${cr.id} is ${cr.state} — approval needs state awaiting_approval`,
    );
  }

  const nowMs = input.nowMs ?? Date.now();
  const effective = hubEffectiveState(input.hubProjectDir, ticket.hub!, nowMs);
  const attested = effective === "AVAILABLE" || effective === "DEGRADED";
  if (!escalated) {
    if (!attested) {
      throw new ChangeRequestRefusedError(
        "HUB_NOT_ATTESTED",
        `hub '${ticket.hub}' reads ${effective ?? "NOT-ATTESTED"} — approval is a decision made BY the hub and needs an attested session (design 2026-12-06 §3.4)`,
      );
    }
  } else {
    // §4.9 item 4 names the floor before the general attested refusal: a DEGRADED
    // hub plus an auth-surface change is the never-in-DEGRADED case specifically.
    if (effective === "DEGRADED" && cr.touches_auth_surface) {
      throw new ChangeRequestRefusedError(
        "ESCALATION_AUTH_SURFACE_DEGRADED",
        `hub '${ticket.hub}' is DEGRADED and ${cr.id} touches an authentication surface — the floor is not bypassed by moving the decider one level up`,
      );
    }
    if (attested) {
      throw new ChangeRequestRefusedError(
        "ESCALATION_HUB_ATTESTED",
        `hub '${ticket.hub}' reads ${effective} — the hub PM must decide first; the root PM is a deadlock breaker, not a fast path`,
      );
    }
    const awaitingSince = changeRequestAwaitingSince(ticket);
    if (awaitingSince === null || nowMs - Date.parse(awaitingSince) < ESCALATION_WAITING_MS) {
      throw new ChangeRequestRefusedError(
        "ESCALATION_TOO_EARLY",
        awaitingSince === null
          ? `${cr.id} has no change-request-reviewed history entry — no derivable awaiting_since, so the 3-day clock has not started`
          : `${cr.id} entered awaiting_approval at ${awaitingSince} — less than 3 x 24h ago (design 2026-12-06 §4.9)`,
      );
    }
  }

  const decDir = escalated ? input.rootDecisionsDir : join(input.hubProjectDir, "docs", "decisions");
  requireDecIdShape(input.decId, "approval.dec_id");
  if (!decFileExists(decDir, input.decId)) {
    throw new ChangeRequestRefusedError(
      "DEC_MISSING",
      `no DEC record ${input.decId} in ${decDir} — the ruling must be a named decision (ADR-0061 §4)`,
    );
  }
  if (escalated) {
    const reason = input.escalationReason;
    if (typeof reason !== "string" || reason.trim().length < 20 || reason.length > 500) {
      throw new Error("[ticket-store] an escalated approval requires escalationReason of 20-500 chars");
    }
  }

  const now = isoAt(input.nowMs);
  const next: ChangeRequestBlock = {
    ...cr,
    state: "approved",
    approval: {
      by: escalated ? "root-pm" : "hub-pm",
      at: now,
      approved_sha256: current,
      dec_id: input.decId,
      ...(escalated ? { escalated: true, escalation_reason: input.escalationReason! } : {}),
    },
  };
  ticket.delegation = { ...delegation, change_request: next };
  ticket.history.push({
    at: now,
    action: escalated ? "change-request-approved-escalated" : "change-request-approved",
    actor: escalated ? "root-pm" : "hub-pm",
    from: "awaiting_approval",
    to: "approved",
    field: "change_request",
    decision: input.decId,
  });
  validateTicket(ticket);
  writeTicketAtomic(dir, ticket);
  return { ticket: readTicket(dir, id), noop: false, code: escalated ? "ESCALATION_ALLOWED" : null };
}

/** §4.3 hub path: the hub PM approves after the co-security verdict. */
export function approveChangeRequest(
  dir: string,
  id: string,
  input: ApproveChangeRequestInput,
): ChangeRequestApprovalResult {
  return withTicketLock(dir, `change-request-approve:${id}`, () => approveUnlocked(dir, id, input, false));
}

/** §4.9 root path: the workspace-root PM breaks a 3-day deadlock. */
export function approveChangeRequestEscalated(
  dir: string,
  id: string,
  input: ApproveChangeRequestInput,
): ChangeRequestApprovalResult {
  return withTicketLock(dir, `change-request-approve-escalated:${id}`, () => approveUnlocked(dir, id, input, true));
}

export interface RejectChangeRequestInput {
  actor: string;
  reason: string;
  decId: string;
  hubProjectDir: string;
  nowMs?: number;
}

/** §4.10: rejection is a hub-PM decision on a deemed change request. A rejected
 * CR is terminal — `awaiting_approval` is unreachable from it; the spoke files
 * a revised CR instead. */
export function rejectChangeRequest(dir: string, id: string, input: RejectChangeRequestInput): Ticket {
  return withTicketLock(dir, `change-request-reject:${id}`, () => {
    const ticket = readTicket(dir, id);
    const delegation = requireDelegation(ticket, id);
    const cr = requireChangeRequest(ticket, id);
    const actor = parseChangeRequestActor(input.actor);
    if (actor === null || actor.kind !== "hub-pm" || (actor.project ?? ticket.hub) !== ticket.hub) {
      throw new ChangeRequestRefusedError(
        "HUB_MISMATCH",
        `rejection is a hub-pm decision on hub '${ticket.hub}' (got actor ${input.actor})`,
      );
    }
    if (cr.state !== "awaiting_approval") {
      throw new ChangeRequestRefusedError(
        "STATE_REFUSED",
        `${cr.id} is ${cr.state} — rejection needs state awaiting_approval`,
      );
    }
    const decDir = join(input.hubProjectDir, "docs", "decisions");
    requireDecIdShape(input.decId, "rejection.dec_id");
    if (!decFileExists(decDir, input.decId)) {
      throw new ChangeRequestRefusedError(
        "DEC_MISSING",
        `no DEC record ${input.decId} in ${decDir} — every rejection carries a named decision`,
      );
    }
    const now = isoAt(input.nowMs);
    ticket.delegation = {
      ...delegation,
      change_request: {
        ...cr,
        state: "rejected",
        rejection: { by: "hub-pm", at: now, reason: input.reason, dec_id: input.decId },
      },
    };
    ticket.history.push({
      at: now,
      action: "change-request-rejected",
      actor: "hub-pm",
      from: "awaiting_approval",
      to: "rejected",
      field: "change_request",
      decision: input.decId,
    });
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

export interface SupersedeChangeRequestInput {
  by: string;
  actor?: string;
  nowMs?: number;
}

/** §4.11 manual edge: record that `by` replaces the current CR. A newer
 * `fileChangeRequest` performs the same edge implicitly. */
export function supersedeChangeRequest(dir: string, id: string, input: SupersedeChangeRequestInput): Ticket {
  return withTicketLock(dir, `change-request-supersede:${id}`, () => {
    const ticket = readTicket(dir, id);
    const delegation = requireDelegation(ticket, id);
    const cr = requireChangeRequest(ticket, id);
    if (!/^CR-[TU]-\d{8}-\d{3,4}-\d{2,}$/.test(input.by) || input.by === cr.id) {
      throw new ChangeRequestRefusedError(
        "STATE_REFUSED",
        `--by must name a different CR id (got ${JSON.stringify(input.by)})`,
      );
    }
    if (cr.state === "superseded") {
      throw new ChangeRequestRefusedError("STATE_REFUSED", `${cr.id} is already superseded`);
    }
    const now = isoAt(input.nowMs);
    ticket.delegation = {
      ...delegation,
      change_request: { ...cr, state: "superseded", superseded_by: input.by },
    };
    ticket.history.push({
      at: now,
      action: "change-request-superseded",
      actor: input.actor ?? `spoke-pm:${delegation.requesting_project}`,
      from: cr.state,
      to: "superseded",
      field: "change_request",
      reason: `superseded by ${input.by}`,
    });
    validateTicket(ticket);
    writeTicketAtomic(dir, ticket);
    return readTicket(dir, id);
  });
}

export type ApprovalVerifyCode = "NOT_APPROVED" | "SHA_MISMATCH" | "NO_DELEGATION" | "DEC_MISSING" | "PAYLOAD_EDITED";

export type ApprovalVerifyResult = { ok: true } | { ok: false; code: ApprovalVerifyCode; detail: string };

export interface VerifyApprovalInput {
  /** The spoke asserting approval — must equal delegation.requesting_project. */
  project: string;
  /** Optional caller-supplied hash that must equal the approved payload hash. */
  sha?: string;
  hubProjectDir: string;
  rootDecisionsDir: string;
  /** QA H-1 (§4.7): <root>/Projects/co-security/docs/decisions — the cited
   * security_review.ref must still exist there. */
  securityDecisionsDir: string;
  /** hub_topology.hubs[] names — the ticket's hub must be a registry hub. */
  registryHubs: string[];
}

/** §4.8 read-only proof: exit 0 only when every condition holds. An escalated
 * approval verifies identically — the spoke cannot tell which path approved it. */
export function verifyApproval(dir: string, id: string, input: VerifyApprovalInput): ApprovalVerifyResult {
  const ticket = readTicket(dir, id);
  if (!ticket.delegation) {
    return { ok: false, code: "NO_DELEGATION", detail: `${id} carries no delegation block` };
  }
  if (ticket.delegation.requesting_project !== input.project) {
    return {
      ok: false,
      code: "NOT_APPROVED",
      detail: `${id} was filed by ${ticket.delegation.requesting_project}, not ${input.project}`,
    };
  }
  if (!ticket.hub || !input.registryHubs.includes(ticket.hub)) {
    return {
      ok: false,
      code: "NOT_APPROVED",
      detail: `${id} targets ${JSON.stringify(ticket.hub)}, which is not a hub_topology.hubs[] hub`,
    };
  }
  const cr = ticket.delegation.change_request;
  if (!cr || cr.state !== "approved" || !cr.approval) {
    return { ok: false, code: "NOT_APPROVED", detail: `${id} carries no approved change request` };
  }
  const current = changeRequestPayloadHash(cr, ticket.delegation.requesting_project);
  // QA M-2: a caller-supplied --sha is compared against the RECOMPUTED payload
  // first, so a re-pointed requester or edited scope surfaces as SHA_MISMATCH
  // when the caller names the hash it expects.
  if (input.sha !== undefined && input.sha !== current) {
    return { ok: false, code: "SHA_MISMATCH", detail: `--sha ${input.sha} does not match the approved payload hash` };
  }
  if (current !== cr.approval.approved_sha256) {
    return {
      ok: false,
      code: "PAYLOAD_EDITED",
      detail: `approved ${cr.approval.approved_sha256.slice(0, 12)}… but the payload now hashes to ${current.slice(0, 12)}… — the scope was edited after approval`,
    };
  }
  // QA L-3: shape before join; a malformed id can never become a path.
  if (!DEC_ID_SHAPE.test(cr.approval.dec_id)) {
    return {
      ok: false,
      code: "DEC_MISSING",
      detail: `approval cites a malformed DEC id ${JSON.stringify(cr.approval.dec_id)}`,
    };
  }
  const decDir = cr.approval.by === "root-pm" ? input.rootDecisionsDir : join(input.hubProjectDir, "docs", "decisions");
  if (!existsSync(join(decDir, `${cr.approval.dec_id}.md`))) {
    return {
      ok: false,
      code: "DEC_MISSING",
      detail: `approval cites ${cr.approval.dec_id}, which is absent from ${decDir}`,
    };
  }
  // QA H-1 (§4.7): the co-security verdict must still be backed by its DEC.
  const reviewRef = cr.security_review?.ref;
  if (reviewRef === undefined || !DEC_ID_SHAPE.test(reviewRef)) {
    return {
      ok: false,
      code: "DEC_MISSING",
      detail: `security_review.ref ${JSON.stringify(reviewRef)} is missing or malformed`,
    };
  }
  if (!existsSync(join(input.securityDecisionsDir, `${reviewRef}.md`))) {
    return {
      ok: false,
      code: "DEC_MISSING",
      detail: `security review cites ${reviewRef}, which is absent from ${input.securityDecisionsDir}`,
    };
  }
  return { ok: true };
}

// ── v1.24.0: ticket identity fingerprint + cross-checkout reconcile ────────────
// Spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md §3.4-§3.6.
// The ticket id is allocated from a scan of THIS filesystem and guarded by THIS
// filesystem's lock, so two checkouts can mint the same T-YYYYMMDD-NNN for
// different tickets (a same-path git conflict whose hand-resolution silently keeps
// one side) or two ids for the same logical ticket (a clean, silent merge). The
// stored fingerprint makes the second shape detectable after the fact; reconcile
// reallocates colliding ids without ever merging, deleting or overwriting a record.
// Everything below reads the YAML files themselves — no database, index file,
// cache or daemon (design §3.10/§4.1).

/** Verdict vocabulary of one reconcile scan (design §3.4 table + §3.5/§3.7). */
export type ReconcileVerdict =
  | "duplicate"
  | "duplicate-acknowledged"
  | "id-collision"
  | "duplicate-file"
  | "title-similar"
  | "unfingerprinted"
  | "unmerged"
  | "unparseable"
  | "reallocation-incomplete";

/** The blocking/advisory split (design §3.7): every blocking class has either a
 * lossless mechanical remedy (`--apply` reallocates; both records survive) or must
 * be fixed before any ticket write can be trusted. Advisory classes have no safe
 * mechanical remedy. */
const BLOCKING_VERDICTS: readonly ReconcileVerdict[] = [
  "duplicate",
  "id-collision",
  "unparseable",
  "unmerged",
  "reallocation-incomplete",
];

export function isBlockingVerdict(verdict: ReconcileVerdict): boolean {
  return BLOCKING_VERDICTS.includes(verdict);
}

/** One parsed ticket file inside the reconcile scope (all four store dirs). */
export interface ScannedTicketFile {
  path: string;
  dir: string;
  /** `tickets/` | `tickets/governance` (the two live stores). */
  store: "service" | "governance";
  archived: boolean;
  id: string;
  kind: Kind;
  ticket: Ticket;
  /** `ticket.fingerprint ?? null` — absence is the `unfingerprinted` signal. */
  fingerprint: string | null;
  /** Origin signature: the oldest surviving non-action history entry (`history[0]`
   * on a live ticket; on a done ticket with a trimmed history, the oldest entry that
   * remains). Two records with one id, one fingerprint and different origins are two
   * distinct creation events — a real id collision, not a stray copy. */
  originAt: string;
  originTo: string;
}

export interface UnparseableTicketFile {
  path: string;
  error: string;
  /** Where the broken file lives. The verdict's severity follows it (amendment §12.3):
   * a live-store record blocks (every write to that store is untrustworthy until it is
   * repaired); an archived record is advisory (archive is immutable history — demanding
   * a repair would force rewriting a governance record, a worse outcome than reporting). */
  archived: boolean;
}

export interface IdentityScan {
  entries: ScannedTicketFile[];
  unparseable: UnparseableTicketFile[];
  /** Every `*.yaml` file read, including the corrupt ones. */
  scannedFiles: number;
}

export interface ReconcileFinding {
  verdict: ReconcileVerdict;
  blocking: boolean;
  ids: string[];
  paths: string[];
  fingerprint?: string;
  /** One-line human detail (already escaped/truncated by the caller where needed). */
  detail: string;
}

export interface ReallocationAction {
  fromId: string;
  toId: string;
  /** The file the record occupies NOW — an archived record is reallocated inside its
   * archive directory and never promoted or moved between stores. */
  path: string;
  fingerprint: string;
  reason: string;
  /** Set for a `duplicate` settlement (amendment §12.1): the kept record and the shared
   * fingerprint. `--apply` writes a mutual `duplicate-acknowledged` pair so the settled
   * pair is reported explicitly instead of vanishing from detection. */
  acknowledge?: { id: string; path: string; fingerprint: string };
}

export interface BackfillAction {
  path: string;
  id: string;
  fingerprint: string;
}

/** An interrupted reallocation (new file written, source not yet removed) whose
 * `id-reallocated` marker matches exactly: the apply completes step 5 by removing
 * the source. Provenance-checked completion, never a deletion heuristic. */
export interface ReconcileCompletion {
  removePath: string;
  keepPath: string;
  fromId: string;
  toId: string;
  fingerprint: string;
}

export interface ReconcilePlan {
  scannedFiles: number;
  findings: ReconcileFinding[];
  reallocations: ReallocationAction[];
  backfills: BackfillAction[];
  completions: ReconcileCompletion[];
  blocking: number;
}

/** Origin signature of a ticket (see ScannedTicketFile.originAt). */
function originOf(ticket: Ticket): { at: string; to: string } {
  for (const entry of ticket.history) {
    if (isActionEntry(entry)) continue;
    return { at: entry.at, to: String(entry.to) };
  }
  return { at: ticket.created_at, to: "" };
}

/** Reconcile scan — the store's existing idiom (nextSeqGuess's readdir filter,
 * findDuplicateByTitle's per-file try/catch, `loadYamlCapped`), NOT listTickets:
 * listTickets validates strictly and throws on the first bad file, and a single
 * corrupt file must not wedge the scan (it is reported as `unparseable`). Scope is
 * all four directories: fingerprints are compared for manual tickets, while service
 * and archived tickets still participate as id occupants for collision detection
 * and allocation — the allocator's own namespace (storeScanDirs). */
export function scanTicketIdentity(dir: string): IdentityScan {
  const scan: IdentityScan = { entries: [], unparseable: [], scannedFiles: 0 };
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  for (const d of storeScanDirs(dir)) {
    if (!existsSync(d)) continue;
    const isArchive = basename(d) === "archive";
    const store: "service" | "governance" = isArchive
      ? basename(dirname(d)) === "governance"
        ? "governance"
        : "service"
      : d === governanceDir
        ? "governance"
        : "service";
    for (const f of readdirSync(d)) {
      if (!f.endsWith(".yaml") || f.includes(".tmp-")) continue;
      scan.scannedFiles++;
      const path = join(d, f);
      let ticket: Ticket;
      try {
        const obj = loadYamlCapped<unknown>(path);
        validateTicket(obj);
        ticket = obj;
      } catch (err) {
        scan.unparseable.push({ path, error: (err as Error).message, archived: isArchive });
        continue;
      }
      const origin = originOf(ticket);
      scan.entries.push({
        path,
        dir: d,
        store,
        archived: isArchive,
        id: ticket.id,
        kind: ticket.kind,
        ticket,
        fingerprint: ticket.fingerprint ?? null,
        originAt: origin.at,
        originTo: origin.to,
      });
    }
  }
  // Deterministic order — readdir order is filesystem-dependent.
  scan.entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  scan.unparseable.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return scan;
}

/** Clock-tolerant timestamp compare (the store learned this from mixed `Z` /
 * `+09:00` stamps): Date.parse when both sides parse, lexical when they do not. */
function compareTicketTimestamps(a: string, b: string): number {
  const na = Date.parse(a);
  const nb = Date.parse(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The documented tie-break for "which record keeps the id" (design §3.4):
 * 1. earlier created_at; 2. earlier origin `.at`; 3. live over archive; 4. lexically
 * smaller id; 5. lexically smaller path. Clock skew may change WHICH id survives,
 * never WHETHER both records survive. */
function compareRecordOrder(a: ScannedTicketFile, b: ScannedTicketFile): number {
  const created = compareTicketTimestamps(a.ticket.created_at, b.ticket.created_at);
  if (created !== 0) return created;
  const origin = compareTicketTimestamps(a.originAt, b.originAt);
  if (origin !== 0) return origin;
  if (a.archived !== b.archived) return a.archived ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** Amendment §12.1: the action entry `--apply` writes when it settles a `duplicate`.
 * Renumbering cannot separate the fingerprints (R7 keeps the field byte-identical), so
 * the pair stays one identity; the acknowledgement is the explicit record that the two
 * are distinct tickets. Both sides name each other, so the pair reads as acknowledged
 * from either record and survives one side being archived. */
export const DUPLICATE_ACK_ACTION = "duplicate-acknowledged";

/** One `duplicate-acknowledged` entry as the detector reads it: the counterpart id and
 * the fingerprint it was acknowledging. `fingerprint` holds the ABBREVIATED display form
 * (`shortFingerprint`) because provenance prose never carries the full hash (amendment
 * §12.6) — it is compared through the same formatter, so the match stays exact. */
export interface DuplicateAck {
  counterpart: string;
  fingerprint: string;
}

function duplicateAcksOf(ticket: Ticket): DuplicateAck[] {
  const acks: DuplicateAck[] = [];
  for (const entry of ticket.history) {
    if (!isActionEntry(entry) || entry.action !== DUPLICATE_ACK_ACTION) continue;
    const reason = typeof entry.reason === "string" ? entry.reason : "";
    const fingerprint = /sha256:[0-9a-f]+…[0-9a-f]+/.exec(reason)?.[0];
    if (fingerprint === undefined) continue;
    acks.push({ counterpart: String(entry.to), fingerprint });
  }
  return acks;
}

/** The sequence embedded in a record's ORIGINAL id: for a renumbered record that is the
 * marker's `from` id, so renumbering never changes the keeper order (amendment §12.7). */
function originalSeqOf(record: ScannedTicketFile): number {
  const marker = reallocatedMarkerOf(record.ticket);
  const match = /^[TU]-\d{8}-(\d+)$/.exec(marker !== null ? marker.from : record.id);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}

/** Stable total order for the duplicate keeper: `created_at`, then the original
 * sequence, then the path (a deterministic last resort). Inserting a record cannot
 * reorder the existing ones, which is what keeps a settled family anchored. */
function compareDuplicateOrder(a: ScannedTicketFile, b: ScannedTicketFile): number {
  const created = compareTicketTimestamps(a.ticket.created_at, b.ticket.created_at);
  if (created !== 0) return created;
  const seq = originalSeqOf(a) - originalSeqOf(b);
  if (seq !== 0) return seq;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** The `id-reallocated` marker a record carries, if any (the last one wins). */
function reallocatedMarkerOf(ticket: Ticket): { from: string; to: string } | null {
  let found: { from: string; to: string } | null = null;
  for (const entry of ticket.history) {
    if (!isActionEntry(entry) || entry.action !== "id-reallocated") continue;
    found = { from: String(entry.from), to: String(entry.to) };
  }
  return found;
}

/** Generalizes nextSeqGuess's T-only extraction to both families (design §3.5):
 * `nextSeqGuess` would read every U- file as NaN, and a reallocated id keeps the
 * record's own date prefix (the creation date is part of the audit trail — never
 * rewritten to "today"). Returns max(seq for that family+date across all four
 * directories, plus ids reserved earlier in this same run) + 1. */
function allocateReconcileId(id: string, dirs: string[], reserved: Set<string>): string {
  const match = /^([TU])-(\d{8})-\d+$/.exec(id);
  if (!match) return id; // validated ids always match; a hand-made id keeps its shape
  const [, family, date] = match;
  let max = 0;
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      const m = /^([TU])-(\d{8})-(\d+)\.yaml$/.exec(f);
      if (!m || m[1] !== family || m[2] !== date) continue;
      const n = parseInt(m[3], 10);
      if (n > max) max = n;
    }
  }
  for (const taken of reserved) {
    const m = /^([TU])-(\d{8})-(\d+)$/.exec(taken);
    if (!m || m[1] !== family || m[2] !== date) continue;
    max = Math.max(max, parseInt(m[3], 10));
  }
  const next = `${family}-${date}-${String(max + 1).padStart(3, "0")}`;
  reserved.add(next);
  return next;
}

function finding(
  verdict: ReconcileVerdict,
  ids: string[],
  paths: string[],
  detail: string,
  fingerprint?: string,
): ReconcileFinding {
  return {
    verdict,
    blocking: isBlockingVerdict(verdict),
    ids,
    paths,
    detail,
    ...(fingerprint !== undefined ? { fingerprint } : {}),
  };
}

/** Read-only reconcile plan (design §3.4). Never writes, never locks. `opts.backfill`
 * adds the backfill plan (`--backfill` is an explicit modifier: the plain run reports
 * 0 backfills). */
export function planTicketReconcile(dir: string, opts: { backfill?: boolean } = {}): ReconcilePlan {
  const scan = scanTicketIdentity(dir);
  const dirs = storeScanDirs(dir);
  const findings: ReconcileFinding[] = [];
  const reallocations: ReallocationAction[] = [];
  const completions: ReconcileCompletion[] = [];
  const reserved = new Set<string>();

  for (const u of scan.unparseable) {
    // Amendment §12.3: severity follows the file's location. A live record blocks (a
    // store containing a record no command can read is not trustworthy); an archived
    // record is advisory — the archive is immutable history.
    const base = finding("unparseable", [], [u.path], `${u.path} — ${u.error}`);
    findings.push({ ...base, blocking: !u.archived });
  }

  // ── Row 2/3: one id in two or more locations ──────────────────────────────
  const byId = new Map<string, ScannedTicketFile[]>();
  for (const entry of scan.entries) {
    const group = byId.get(entry.id);
    if (group === undefined) byId.set(entry.id, [entry]);
    else group.push(entry);
  }
  /** The single record that resolves for an id — the earlier one under the documented
   * tie-break (live preferred within an equal-timestamp pair). Used by the
   * fingerprint-level passes below so one id contributes one identity. */
  const primaryById = new Map<string, ScannedTicketFile>();

  for (const [, locations] of byId) {
    const sorted = [...locations].sort(compareRecordOrder);
    primaryById.set(sorted[0].id, sorted[0]);
    if (sorted.length < 2) continue;
    // Amendment §12.2: the identity signature must not DEPEND on a fingerprint. A
    // pre-fingerprint store can hold two genuinely different tickets under one id with
    // identical created_at and status; comparing "<none>|origin" declared them a stray
    // copy (advisory) instead of a collision (blocking). Without a fingerprint the
    // discriminator falls back to the stored content, so the collision stays blocking.
    const identityOf = (e: ScannedTicketFile): string => {
      if (e.fingerprint !== null) return `fp:${e.fingerprint}|${e.originAt}|${e.originTo}`;
      const t = e.ticket;
      return `content:${t.kind}|${t.title ?? ""}|${t.service ?? ""}|${e.originAt}|${e.originTo}`;
    };
    const keep = sorted[0];
    const divergent = sorted.slice(1).filter((e) => identityOf(e) !== identityOf(keep));
    if (divergent.length === 0) {
      // Row 3: byte-different copies of ONE record. Removal is a human decision — the
      // store never deletes a ticket — so this is an advisory report.
      findings.push(
        finding(
          "duplicate-file",
          [keep.id],
          sorted.map((e) => e.path),
          `${keep.id} exists in ${sorted.length} locations with identical identity: ${sorted.map((e) => e.path).join(", ")} — removal is a human decision`,
          keep.fingerprint ?? undefined,
        ),
      );
      continue;
    }
    // Row 2: divergent identity under ONE id. Keep the earlier record; reallocate the
    // rest inside the directory each currently occupies. Never overwrite.
    findings.push(
      finding(
        "id-collision",
        [keep.id],
        sorted.map((e) => e.path),
        `${keep.id} in ${sorted.map((e) => e.path).join(" and ")} differ (identity or origin) — keep ${keep.path}; reallocate ${divergent.length} later record(s)`,
        keep.fingerprint ?? undefined,
      ),
    );
    for (const loser of divergent) {
      const reason =
        `id collision on ${keep.id}: kept the earlier record (${keep.ticket.created_at})` +
        `${keep.fingerprint !== undefined && keep.fingerprint !== null ? ` fingerprint ${shortFingerprint(keep.fingerprint)}` : ""}`;
      reallocations.push({
        fromId: loser.id,
        toId: allocateReconcileId(loser.id, dirs, reserved),
        path: loser.path,
        fingerprint: loser.fingerprint ?? "",
        reason,
      });
    }
  }

  // ── Row 1/5: fingerprint-level passes over manual tickets ─────────────────
  const manualLive = new Map<string, ScannedTicketFile[]>(); // fingerprint → records
  for (const entry of primaryById.values()) {
    if (entry.kind !== "manual" || entry.fingerprint === null) continue;
    const group = manualLive.get(entry.fingerprint);
    if (group === undefined) manualLive.set(entry.fingerprint, [entry]);
    else group.push(entry);
  }

  for (const [fingerprint, group] of manualLive) {
    if (group.length < 2) continue;
    const consumed = new Set<string>();
    // §3.5 crash window ONLY: a record whose `id-reallocated` marker names another
    // record with the SAME fingerprint is an interrupted reallocation — complete it.
    // A marker that does not match exactly is a human problem: nothing is touched.
    //
    // Amendment §12.1: the marker itself is NOT an exemption. Renumbering changes the
    // id, never the fingerprint (R7), so a settled pair still shares one identity — and
    // a marked record must stay visible to detection, or a new cross-checkout report
    // with the same identity would be invisible forever. Only the still-present source
    // record (interrupted-apply residue) is consumed here; everything else is decided by
    // the explicit `duplicate-acknowledged` acknowledgement written at settlement.
    for (const record of group) {
      const marker = reallocatedMarkerOf(record.ticket);
      if (marker === null) continue;
      const source = primaryById.get(marker.from);
      const markerNamesThisRecord = marker.to === record.id && marker.to !== marker.from;
      if (!markerNamesThisRecord) {
        findings.push(
          finding(
            "reallocation-incomplete",
            [record.id],
            [record.path],
            `${record.id} carries an id-reallocated marker (${marker.from} → ${marker.to}) that does not name this record — inspect by hand; nothing was touched`,
            fingerprint,
          ),
        );
        consumed.add(record.path);
        continue;
      }
      if (source === undefined) {
        // Settled reallocation: the source file is gone, so there is no residue to
        // complete. The record still participates in the duplicate decision below —
        // acknowledged or not.
        continue;
      }
      if (source.fingerprint === fingerprint && source.kind === record.kind) {
        completions.push({
          removePath: source.path,
          keepPath: record.path,
          fromId: source.id,
          toId: record.id,
          fingerprint,
        });
        // Consume only the SOURCE (the residue to remove). The surviving record stays in
        // the duplicate decision below: if a third report with the same identity has
        // since arrived, the completion must not hide it (amendment §12.1).
        consumed.add(source.path);
        continue;
      }
      findings.push(
        finding(
          "reallocation-incomplete",
          [record.id, source.id],
          [record.path, source.path],
          `${record.id} carries an id-reallocated marker (${marker.from} → ${marker.to}) whose source record has a different identity — inspect by hand; nothing was touched`,
          fingerprint,
        ),
      );
      consumed.add(record.path);
    }
    const live = group.filter((e) => !consumed.has(e.path));
    if (live.length < 2) continue;
    const liveIds = new Set(live.map((e) => e.id));
    // Amendment §12.7: SETTLED = this record and another live record name each other
    // for this fingerprint (the mutual acknowledgement a completed apply writes). A
    // settled record is never renumbered again — ids are cited in memory logs and
    // tickets, so a later arrival must not churn them.
    const settledIds = new Set<string>();
    for (const record of live) {
      for (const ack of duplicateAcksOf(record.ticket)) {
        if (ack.fingerprint !== shortFingerprint(fingerprint)) continue;
        if (ack.counterpart === record.id || !liveIds.has(ack.counterpart)) continue;
        settledIds.add(record.id);
        settledIds.add(ack.counterpart);
      }
    }
    // Keeper: the earliest SETTLED member when a family exists (a back-dated newcomer
    // must not steal the anchor), otherwise the earliest under the stable order
    // (created_at, then the ORIGINAL sequence embedded in the id — not the current one,
    // which a renumbering changed). The order is total, so inserting a record never
    // reorders the existing ones.
    const stable = [...live].sort(compareDuplicateOrder);
    const settledRecords = stable.filter((e) => settledIds.has(e.id));
    const keep = settledRecords[0] ?? stable[0];
    const movable = stable.filter((e) => e.id !== keep.id && !settledIds.has(e.id));
    if (movable.length === 0) {
      findings.push(
        finding(
          "duplicate-acknowledged",
          stable.map((e) => e.id),
          stable.map((e) => e.path),
          `${stable.map((e) => e.id).join(" and ")} share fingerprint ${shortFingerprint(fingerprint)}` +
            ` — acknowledged as distinct tickets by a previous reconcile (advisory; kept ${keep.id})`,
          fingerprint,
        ),
      );
      continue;
    }
    // Row 1: one identity under distinct ids. The keeper stays; every unacknowledged
    // non-keeper is reallocated (settled records are never moved), and the pair is
    // acknowledged so the next run reports it instead of renumbering it.
    const settledNote = settledIds.size > 0 ? `; ${settledIds.size} already settled` : "";
    findings.push(
      finding(
        "duplicate",
        live.map((e) => e.id),
        live.map((e) => e.path),
        `${stable.map((e) => e.id).join(" and ")} share fingerprint ${shortFingerprint(fingerprint)}` +
          ` — keep ${keep.id} (created ${keep.ticket.created_at}); reallocate ${movable.length} other id(s)${settledNote}`,
        fingerprint,
      ),
    );
    for (const loser of movable) {
      reallocations.push({
        fromId: loser.id,
        toId: allocateReconcileId(loser.id, dirs, reserved),
        path: loser.path,
        fingerprint,
        reason: `duplicate fingerprint ${shortFingerprint(fingerprint)} (kept ${keep.id})`,
        acknowledge: { id: keep.id, path: keep.path, fingerprint },
      });
    }
  }

  // ── Row 4: same normalized title, different identities (advisory) ─────────
  // Compared on the raw normalized TITLE across manual tickets, deliberately not on
  // the fingerprint subject: upstream tickets carry generated boilerplate titles, so
  // this heuristic is noisy by design and stays advisory (design §3.7).
  const byTitle = new Map<string, ScannedTicketFile[]>();
  for (const entry of primaryById.values()) {
    if (entry.kind !== "manual" || entry.ticket.title === undefined) continue;
    const normalized = normalizeTitleForDuplicateCheck(entry.ticket.title);
    if (normalized === "") continue;
    const group = byTitle.get(normalized);
    if (group === undefined) byTitle.set(normalized, [entry]);
    else group.push(entry);
  }
  for (const [normalized, group] of byTitle) {
    if (group.length < 2) continue;
    const fingerprints = new Set(group.map((e) => e.fingerprint ?? "<none>"));
    if (fingerprints.size < 2) continue; // one identity is the `duplicate` row
    findings.push(
      finding(
        "title-similar",
        group.map((e) => e.id),
        group.map((e) => e.path),
        `"${normalized.slice(0, 60)}" — ${group.map((e) => e.id).join(", ")} (advisory)`,
      ),
    );
  }

  // ── Row 5: live governance manual tickets with no fingerprint (advisory) ──
  const unfingerprinted = [...primaryById.values()].filter(
    (e) => e.store === "governance" && !e.archived && e.kind === "manual" && e.fingerprint === null,
  );
  if (unfingerprinted.length > 0) {
    findings.push(
      finding(
        "unfingerprinted",
        unfingerprinted.map((e) => e.id),
        unfingerprinted.map((e) => e.path),
        `${unfingerprinted.length} live governance ticket(s) carry no fingerprint — run 'reconcile --apply --backfill' (its own change)`,
      ),
    );
  }

  const backfills: BackfillAction[] = [];
  if (opts.backfill) {
    for (const entry of unfingerprinted) {
      const fingerprint = computeFingerprint(entry.ticket);
      if (fingerprint === null) continue; // unfingerprintable — no usable subject
      backfills.push({ path: entry.path, id: entry.id, fingerprint });
    }
  }

  return {
    scannedFiles: scan.scannedFiles,
    findings,
    reallocations,
    backfills,
    completions,
    blocking: findings.filter((f) => f.blocking).length,
  };
}

/** One reallocated record: the id it left, the id it took, and both paths. */
export interface ReallocationResult {
  fromId: string;
  toId: string;
  fromPath: string;
  toPath: string;
}

export interface BackfillResult {
  id: string;
  path: string;
  status: "written" | "skipped" | "refused";
  reason?: string;
  /** The fingerprint written for a `written` result. */
  fingerprint?: string;
}

export interface ReconcileApplyResult {
  plan: ReconcilePlan;
  reallocated: ReallocationResult[];
  completed: ReconcileCompletion[];
  backfilled: BackfillResult[];
  /** Set when `--backfill` was requested but the live governance store contains an
   * unparseable record: a partially unreadable store is not a safe whole-corpus
   * mutation scope, so nothing was backfilled (amendment §12.4). */
  backfillRefusal?: string;
  /** Blocking findings the apply could not resolve (`unparseable` in a LIVE store,
   * `reallocation-incomplete`) — the caller exits 1 on these. */
  refused: ReconcileFinding[];
}

/** Rewrites one record's id under the caller-held governance lock. Same write idiom
 * as createTicketUnlocked — no new primitive: validate BEFORE the write, candidate
 * existence guard + linkSync EEXIST retry loop in the SAME directory the record
 * occupies now, and the old path is unlinked only AFTER the new file exists. A taken
 * candidate is bumped, never overwritten. */
function reallocateTicketFile(action: ReallocationAction, dirs: string[]): ReallocationResult {
  const ticket = readTicketRaw(dirname(action.path), ticketIdFromPath(action.path));
  const fromId = ticket.id;
  const targetDir = dirname(action.path);
  const match = /^([TU])-(\d{8})-\d+$/.exec(fromId);
  if (!match) throw new Error(`[ticket-store] reconcile: ${fromId} is not a T-/U- id — cannot reallocate`);

  // Candidate existence guard: a taken candidate is bumped to the next free seq for
  // the record's own family+date, never overwritten.
  const reserved = new Set<string>();
  let candidate = action.toId;
  for (let attempt = 0; attempt < 1000 && existsSync(ticketPath(targetDir, candidate)); attempt++) {
    candidate = allocateReconcileId(fromId, dirs, reserved);
  }
  if (existsSync(ticketPath(targetDir, candidate))) {
    throw new Error(`[ticket-store] reconcile: no free id for ${fromId} near ${action.toId}`);
  }
  const finalPath = ticketPath(targetDir, candidate);

  const at = kstIso();
  ticket.id = candidate;
  ticket.history.push({
    at,
    action: "id-reallocated",
    actor: "reconcile",
    from: fromId,
    to: candidate,
    reason: action.reason,
  });
  if (action.acknowledge !== undefined) {
    // Amendment §12.1: the moved record names the kept counterpart. The kept record
    // gets the mirror entry after the move (see applyTicketReconcile), so either side
    // alone reports the pair as acknowledged even if a crash interrupts the pair.
    ticket.history.push({
      at,
      action: DUPLICATE_ACK_ACTION,
      actor: "reconcile",
      from: candidate,
      to: action.acknowledge.id,
      reason: `fingerprint ${shortFingerprint(action.acknowledge.fingerprint)} — acknowledged as a distinct ticket (kept ${action.acknowledge.id})`,
    });
  }
  // Fingerprint untouched by design — it is the identity, and the renumbering did not
  // change it.
  validateTicket(ticket);
  // Amendment §12.6: both sides of a settlement are guarded identically. The keeper's
  // acknowledgement goes through writeTicketAtomic (which guards); the moved record is
  // written by the linkSync path here, so it must be guarded explicitly — the earlier
  // asymmetry let a denylisted token ride the loser's write through unclassified.
  guardTicketWrite(ticket as unknown as Record<string, unknown>);

  const tmpPath = `${finalPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, dump(ticket), "utf-8");
  try {
    linkSync(tmpPath, finalPath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      /* already unlinked or vanished */
    }
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error(`[ticket-store] reconcile: ${finalPath} appeared during the write — re-run reconcile`);
    }
    throw err;
  }
  try {
    unlinkSync(tmpPath);
  } catch {
    /* best-effort temp cleanup */
  }
  // Step 5 of §3.5: only after the new file exists.
  unlinkSync(action.path);
  return { fromId, toId: ticket.id, fromPath: action.path, toPath: finalPath };
}

function ticketIdFromPath(path: string): string {
  return basename(path).replace(/\.yaml$/, "");
}

function deepEqualIdentity(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, index) => deepEqualIdentity(value, b[index]));
  }
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as Record<string, unknown>).sort();
    const kb = Object.keys(b as Record<string, unknown>).sort();
    if (ka.join("\u0000") !== kb.join("\u0000")) return false;
    return ka.every((k) => deepEqualIdentity((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

/** Backfill primitive (§3.6) — the caller MUST already hold the governance store
 * lock (`withTicketLock` is not re-entrant). Inserts ONE line after the top-level
 * `id:` line; the document is never re-dumped (the store renders with `dump(ticket)`
 * and the intake with `dump(ticket, { lineWidth: -1 })`, so a re-dump would reformat
 * long titles and folded prose across the corpus and hide the one meaningful change).
 * Each file is re-parsed and must deep-equal its pre-edit document apart from the new
 * field, with the recomputed fingerprint equal to the written one; anything else is
 * `backfill-refused` and the file is left untouched. An existing fingerprint is never
 * rewritten. */
export function backfillFingerprintsUnlocked(entries: ScannedTicketFile[]): BackfillResult[] {
  const results: BackfillResult[] = [];
  for (const entry of entries) {
    const fingerprint = computeFingerprint(entry.ticket);
    if (fingerprint === null) {
      results.push({
        id: entry.id,
        path: entry.path,
        status: "refused",
        reason: "unfingerprintable — no usable subject",
      });
      continue;
    }
    if (entry.ticket.fingerprint !== undefined) {
      results.push({ id: entry.id, path: entry.path, status: "skipped", reason: "fingerprint already present" });
      continue;
    }
    let text: string;
    try {
      text = readFileSync(entry.path, "utf-8");
    } catch (err) {
      results.push({ id: entry.id, path: entry.path, status: "refused", reason: (err as Error).message });
      continue;
    }
    // Preserve the file's own line endings: split on "\n" and keep any trailing "\r".
    const lines = text.split("\n");
    const idIndex = lines.findIndex((line) => line.startsWith("id: "));
    if (idIndex < 0) {
      results.push({ id: entry.id, path: entry.path, status: "refused", reason: "no top-level 'id:' line" });
      continue;
    }
    const eol = lines[idIndex].endsWith("\r") ? "\r" : "";
    const next = [...lines.slice(0, idIndex + 1), `fingerprint: ${fingerprint}${eol}`, ...lines.slice(idIndex + 1)];
    const nextText = next.join("\n");
    let parsed: unknown;
    try {
      parsed = load(nextText, { schema: JSON_SCHEMA });
      validateTicket(parsed);
    } catch (err) {
      results.push({ id: entry.id, path: entry.path, status: "refused", reason: (err as Error).message });
      continue;
    }
    const record = parsed as unknown as Record<string, unknown>;
    if (record.fingerprint !== fingerprint) {
      results.push({ id: entry.id, path: entry.path, status: "refused", reason: "recomputed fingerprint mismatch" });
      continue;
    }
    const without = { ...record };
    delete without.fingerprint;
    if (!deepEqualIdentity(without, entry.ticket as unknown as Record<string, unknown>)) {
      results.push({
        id: entry.id,
        path: entry.path,
        status: "refused",
        reason: "document changed beyond the fingerprint line",
      });
      continue;
    }
    const tmpPath = `${entry.path}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmpPath, nextText, "utf-8");
    renameSync(tmpPath, entry.path);
    results.push({ id: entry.id, path: entry.path, status: "written", fingerprint });
  }
  return results;
}

/** Execute a reconcile run under the EXISTING governance store lock (design §3.5) —
 * the same lock object `archiveTickets` / `restoreTicket` take, so archive and live
 * governance writes by every sanctioned writer stay mutually excluded. No pair lock
 * is needed: reconcile never writes the service store. `withTicketLock` is not
 * re-entrant, so this routine calls no other locking helper inside the locked
 * section — it drives the store's private write path directly. */
export function applyTicketReconcile(dir: string, opts: { backfill?: boolean } = {}): ReconcileApplyResult {
  const governanceDir = basename(dir) === "governance" ? dir : join(dir, "governance");
  return withTicketLock(governanceDir, "reconcile", () => {
    // Re-plan INSIDE the lock: the authoritative snapshot.
    const plan = planTicketReconcile(governanceDir, { backfill: opts.backfill === true });
    const dirs = storeScanDirs(governanceDir);
    const completed: ReconcileCompletion[] = [];
    const reallocated: ReallocationResult[] = [];
    const backfilled: BackfillResult[] = [];

    // Interrupted reallocations first (provenance-checked completion, §3.5).
    for (const completion of plan.completions) {
      const keep = readTicketRaw(dirname(completion.keepPath), completion.toId);
      const source = readTicketRaw(dirname(completion.removePath), completion.fromId);
      const marker = reallocatedMarkerOf(keep);
      if (
        marker === null ||
        marker.from !== completion.fromId ||
        marker.to !== completion.toId ||
        keep.fingerprint !== completion.fingerprint ||
        source.fingerprint !== completion.fingerprint
      ) {
        continue; // provenance moved underneath us — report, never delete
      }
      unlinkSync(completion.removePath);
      completed.push(completion);
    }

    // Reallocations: re-read every action's file inside the lock and skip actions the
    // first pass already resolved (e.g. a duplicate whose id another action left).
    const seenPaths = new Set<string>();
    const settled: Array<{ action: ReallocationAction; result: ReallocationResult }> = [];
    for (const action of plan.reallocations) {
      if (seenPaths.has(action.path) || !existsSync(action.path)) continue;
      seenPaths.add(action.path);
      const result = reallocateTicketFile(action, dirs);
      reallocated.push(result);
      if (action.acknowledge !== undefined) settled.push({ action, result });
    }

    // Amendment §12.1: the kept record of a settled duplicate gets the mirror
    // acknowledgement. One write per kept record; an entry naming a counterpart that
    // already appears is never duplicated (a re-run is a no-op here).
    const ackTargets = new Map<string, { id: string; fingerprint: string; counterparts: string[] }>();
    for (const { action, result } of settled) {
      const target = action.acknowledge!;
      const entry = ackTargets.get(target.path);
      if (entry === undefined) {
        ackTargets.set(target.path, { id: target.id, fingerprint: target.fingerprint, counterparts: [result.toId] });
      } else {
        entry.counterparts.push(result.toId);
      }
    }
    for (const [path, target] of ackTargets) {
      if (!existsSync(path)) continue;
      // An ARCHIVED kept record is frozen history: the moved (live) record already names
      // it, and detection reads either side of the pair, so the acknowledgement is never
      // a reason to rewrite the archive (amendment §12.1/§12.3).
      if (basename(dirname(path)) === "archive") continue;
      const ticket = loadYamlCapped<unknown>(path);
      validateTicket(ticket);
      const already = new Set(
        duplicateAcksOf(ticket)
          .filter((a) => a.fingerprint === target.fingerprint)
          .map((a) => a.counterpart),
      );
      let changed = false;
      for (const counterpart of target.counterparts) {
        if (already.has(counterpart)) continue;
        ticket.history.push({
          at: kstIso(),
          action: DUPLICATE_ACK_ACTION,
          actor: "reconcile",
          from: target.id,
          to: counterpart,
          reason: `fingerprint ${shortFingerprint(target.fingerprint)} — acknowledged as a distinct ticket (counterpart ${counterpart})`,
        });
        changed = true;
      }
      if (!changed) continue;
      validateTicket(ticket);
      writeTicketAtomic(dirname(path), ticket);
    }

    let backfillRefusal: string | undefined;
    if (opts.backfill === true) {
      const scan = scanTicketIdentity(governanceDir);
      // Amendment §12.4: a whole-corpus mutation needs a fully readable store. The
      // scope is the LIVE governance store, so an archived record's schema age does not
      // withhold the backfill (its severity is advisory, §12.3).
      const liveUnparseable = scan.unparseable.filter((u) => !u.archived);
      if (liveUnparseable.length > 0) {
        backfillRefusal =
          `${liveUnparseable.length} unparseable live governance file(s) — repair them first ` +
          `(reconcile --check names each path); nothing was backfilled`;
      } else {
        const targets = scan.entries.filter(
          (entry) =>
            entry.store === "governance" && !entry.archived && entry.kind === "manual" && entry.fingerprint === null,
        );
        backfilled.push(...backfillFingerprintsUnlocked(targets));
      }
    }

    // Blocking findings still standing after the writes. `unmerged` never reaches the
    // plan (the CLI's git precondition); a LIVE `unparseable` (an archived one is
    // advisory, §12.3) and `reallocation-incomplete` are the classes the apply
    // cannot fix.
    const refused = plan.findings.filter(
      (f) => f.verdict === "reallocation-incomplete" || (f.verdict === "unparseable" && f.blocking),
    );

    return { plan, reallocated, completed, backfilled, backfillRefusal, refused };
  });
}
