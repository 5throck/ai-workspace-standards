# Design: Ticket-store id allocation under pair lock + candidate existence guard (T-20261129-016)

## 0. Conclusion

Two hardening changes to `createTicket`'s id allocation in
`scripts/helpers/ticket-store.ts` (v1.18.0): (1) the allocation now runs under a
PAIR-scoped lock (`withTicketPairLock` — both live-store locks, canonical
service-then-governance order) instead of the historical per-target-directory
lock, and (2) the allocation loop skips (bumps past) a candidate id whose file
`existsSync` at write time. Ticket: T-20261129-016.

## 1. Problem (verified evidence)

2026-11-29 03:28 and 03:33: two sequential `ticket.ts create --manual`
invocations both minted `T-20261129-014`; the second file overwrote the first
(runner session, damage repaired in place — the store's yamls were re-filed
with correct ids at 07:17).

Code-path facts (scripts/helpers/ticket-store.ts @ 1.17.0):

- The id namespace is store-PAIR-wide: `nextSeqGuess` scans BOTH live stores
  AND both archives (`storeScanDirs`, v1.16.0); `ticketPath` resolution and
  move/list give governance precedence across the pair (v1.4.1 lineage).
- The lock, however, was PER-TARGET-DIRECTORY: a manual create takes
  `tickets/governance/.ticket-lock`, a service create `tickets/.ticket-lock` —
  two different locks guarding one namespace.
- The write is atomic (`linkSync`, fails EEXIST on an existing file, retry
  bumps the seq). Within one tree this makes an overwrite by a store-mediated
  writer impossible — so the incident's second write saw NO file: either the
  first file was removed between the two creates (non-create writer: restore,
  repair, out-of-band copy) or the two creates were in different checkouts
  whose files later collapsed onto one path (documented residual limit, spec
  2026-11-27-ticket-store-drift-and-nextid-design.md §2: another checkout's
  tree is invisible here).

Gap classes that remain in one tree after the EEXIST backstop:

- G-A (split lock): a service create and a governance create in flight
  together take different locks, can both guess the same seq, and — writing
  DIFFERENT paths (`tickets/T-…-N.yaml` vs `tickets/governance/T-…-N.yaml`) —
  BOTH succeed past EEXIST: a duplicate id across stores that resurfaces as
  `AmbiguousTicketError` / move shadowing.
- G-B (TOCTOU vs non-linkSync writers): between the readdir scan and the
  write, a non-create writer can materialize the candidate path; nothing
  re-checked existence before writing.

## 2. Goals and non-goals

Goals:

- G1: one create's scan-and-write is mutually exclusive against every other
  create, regardless of target store (closes G-A).
- G2: a candidate id whose file exists at write time is never written — the
  allocator bumps until free (closes G-B; also covers case-collision files on
  case-insensitive volumes, which the scan's `endsWith(".yaml")` filter cannot
  see).
- G3: the named repro stays pinned: two sequential creates mint N and N+1.

Non-goals:

- Cross-checkout collision prevention (different worktrees have independent
  stores; the documented residual limit stands — merges/copy tooling own that
  boundary).
- Changes to move/archive/restore locking or to the upstream (U-id) store.

## 3. Proposed change (file-level)

- `withSingleTicketLock(lockParent, holder, fn)`: the historical
  `withTicketLock` body, extracted verbatim (stale takeover, owner token
  release, poll deadline unchanged). `withTicketLock` re-exports it — all
  other callers (move, triage, upstream) keep single-directory semantics.
- `withTicketPairLock(dir, holder, fn)`: derives the same (service,
  governance) pair as `storeScanDirs` (both entry directions) and takes BOTH
  `.ticket-lock`s in canonical order — service first, governance second; every
  create goes through this one function, so the acquisition order is total and
  deadlock-free. Archives stay unlocked (their writers carry their own
  discipline; G2 is the last-mile backstop).
- `createTicket` runs under `withTicketPairLock`.
- `createTicketUnlocked`'s allocation loop: `if (existsSync(path)) continue;`
  before the temp-write/link attempt — bump until free (MAX_ATTEMPTS cap
  unchanged).

## 4. Tests (tests/unit/ticket-id-allocation-guard.test.ts)

- T1 (the named repro): create twice → ids N, N+1; both files exist.
- T2: service-then-governance creates share one namespace → +1.
- T3 (lock-scope discriminator): a governance-only lock holder BLOCKS a
  service create (TICKET_LOCK_TIMEOUT_MS=60, fail-closed throw). Verified to
  FAIL against the pre-fix code (the service create proceeded while the
  governance lock was held) and pass against the fix.
- T4: a scan-invisible uppercase-`.YAML` sibling is bumped on case-insensitive
  volumes (probe-gated — on case-sensitive volumes the names are distinct
  files and minting the candidate is correct).

## 5. Rollout and compatibility

Single-store behavior is unchanged for every non-create operation; create
gains lock scope (strictly more exclusion) and an existence skip (strictly
more conservative allocation). CLI surface, schema, and store file shapes are
untouched. The pair lock adds `tickets/.ticket-lock` alongside the existing
`tickets/governance/.ticket-lock` (both ephemeral, removed on release; the
service store is gitignored, and lock dirs are filtered out of every store
listing by the `.yaml`-suffix/prefix filters).
