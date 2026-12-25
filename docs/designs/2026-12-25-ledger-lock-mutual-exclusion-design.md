# Ledger Lock Mutual Exclusion

- **Status**: proposed
- **Date**: 2026-12-25
- **Scope**: `scripts/lib/skill-graph-weekly-ledger.ts` lock publication.

## Context

The multi-process stress test failed intermittently on Ubuntu and macOS with a chain link
mismatch: two writers had appended with the same `prev`, so both were inside the lock.

`publishLockDir` checked that generation `N` was unused and then renamed its staging
directory onto `ledger.lock.N`. A publisher delayed between the two could find that another
process had acquired and released `N` and that a third now held `N+1`. The rename still
succeeded, because no `ledger.lock.N` existed any more. A trace of a failing run under CPU
load showed generation 1 granted again while generation 2 was held.

The window predates the Windows race change of the same day
(`2026-12-25-ledger-lock-windows-race-design`).

## Decisions

1. A successful rename is verified before it counts as ownership. The publisher backs off
   if a generation greater than or equal to its own is already recorded, or if any other
   live lock directory exists. An unreadable state directory also means back off.
2. Publishing first and looking second makes exclusivity independent of timing: of two
   publishers, the later one sees the earlier one unless it has already released.
3. A publisher that backs off records its generation, removes only its own directory and
   retries after a jittered wait, within the acquisition deadline.
4. `acquireLedgerLock` takes an optional `onBeforeRename` hook, used only by tests to force
   the interleaving.

## Rejected

Longer timeouts or retries would leave two holders possible. A single fixed lock name would
bring back the stale-takeover race that generation names were introduced to remove.

## Not Covered

The lock is a lease: a holder stalled longer than `staleMs` (30 seconds by default) can
still be taken over. This change does not alter that.

## Verification

Two tests in `tests/unit/skill-graph-weekly-ledger.test.ts` force the delayed-publisher
interleaving; both fail without the post-rename check.
