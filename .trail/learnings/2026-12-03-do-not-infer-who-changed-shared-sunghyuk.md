---
title: Do not infer who changed shared Git configuration
author: SungHyuk
date: 2026-12-03
branch: 5throck/config-gate-attribution
id: l-5cd0638c
scope: repo
status: active
src: agent
touches:
  - docs/lifecycle/scripts/dev-sync.md
  - docs/specs/registry.json
  - scripts/SCRIPTS.md
  - scripts/dev-sync.ts
  - templates/common/scripts/SCRIPTS.md
  - templates/common/scripts/dev-sync.ts
  - tests/unit/dev-sync-hunk-staging.test.ts
  - tests/unit/repo-integrity.test.ts
---

## Decided
Treat all repository configuration deltas as blocking, but describe the writer as unknown unless independently evidenced.

## Tried and ruled out
Exempting sibling-branch keys would let a child change those same keys without detection. Snapshot comparisons carry no process identity.

## Watch out
Worktrees share Git configuration, and another legitimate session may change it during a long test battery. Ticket-store auto-mirroring was separately ruled out because it mutates and locks state during a read-only gate.

In the code:
- scripts/dev-sync.ts step 4.88
- docs/designs/2026-11-29-ticket-store-root-resolution-design.md
- T-20261202-024
