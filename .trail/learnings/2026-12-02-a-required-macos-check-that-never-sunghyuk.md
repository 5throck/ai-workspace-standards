---
title: "A required macOS check that never got a runner is retried with spacing, not bypassed with an admin merge"
author: SungHyuk
date: 2026-12-02
branch: feat/root-dockerfile-pin-strict
id: l-bd127b66
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/test.yml"
  - docs/VERSION_MANIFEST.md
  - docs/adr/0109-toolchain-version-ssot.md
  - memory/2026-12-03.md
  - scripts/SCRIPTS.md
  - scripts/toolchain-check.ts
  - services/co-workspace/docker/Dockerfile
  - templates/common/scripts/SCRIPTS.md
  - templates/common/scripts/toolchain-check.ts
  - tests/unit/toolchain-check-surfaces.test.ts
---

## Decided
- When the macOS leg is cancelled with "job was not acquired by Runner" (capacity, zero tests ran), rerun only that job with gaps between tries and merge normally once it passes. It passed on the sixth attempt.
- The owner chose retrying over an admin merge, even though the full unit suite had already passed locally on macOS.

## Tried and ruled out
- Admin merge past the required checks: needs the owner's explicit say-so, and waiting was cheap.
- Treating the cancellation as a code failure: the job annotation names runner capacity; no step ran.

## Watch out
- Read the job annotation before diagnosing: a 15-minute "cancelled" with no executed steps is runner capacity, a real test failure shows failing tests in the log.

In the code:
- gh run rerun <id> --failed; gh api repos/<owner>/<repo>/check-runs/<job-id>/annotations
