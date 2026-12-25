# Ledger Lock Windows Race

- **Status**: proposed
- **Date**: 2026-12-25
- **Scope**: `scripts/lib/skill-graph-weekly-ledger.ts` lock publication.

## Context

The multi-process stress test failed on Windows CI: a worker exited with contention and
`EPERM ... rename ledger.lock-tmp.* -> ledger.lock.N`. A losing rename reports `EPERM`
there. The library counted it as a lost race only while the target still existed, and the
winner can release the lock before that check runs.

## Decisions

1. On Windows, `EPERM`, `EACCES` and `EBUSY` from the publishing rename are a lost race.
2. The retry is bounded by the acquisition deadline, so a real permission problem still
   fails closed without writing.
3. Other platforms keep the previous rule.

## Verification

The existing ledger tests, including the multi-process stress cases, on all CI platforms.
