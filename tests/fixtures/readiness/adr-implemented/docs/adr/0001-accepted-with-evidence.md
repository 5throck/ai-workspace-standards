---
status: Accepted
implements:
  - src/impl.ts
verified_by:
  - tests/impl.ts
---

# ADR-0001: Fixture decision with declared implementation

**Status**: Accepted
**Date**: 2026-12-09
**Deciders**: pm

## Context

The R12 fixture needs one accepted ADR whose implementation evidence resolves.

## Decision

Keep the implementation pointer in frontmatter so the readiness gate can verify it.

## Consequences

`src/impl.ts` exists and `tests/impl.ts` verifies it.
