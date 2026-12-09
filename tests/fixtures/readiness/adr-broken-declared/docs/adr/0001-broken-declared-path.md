---
status: "Accepted"
implements: [src/impl.ts, src/missing.ts]
---

# ADR-0001: Fixture decision declaring one missing implementation path

**Status**: Accepted
**Date**: 2026-12-09

## Context

One declared path resolves and one does not — the "references present, some broken"
case that must WARN rather than FAIL.

## Decision

Implement in `src/impl.ts` and the retired `src/missing.ts`.

## Consequences

The retired path must be removed from the ADR.
