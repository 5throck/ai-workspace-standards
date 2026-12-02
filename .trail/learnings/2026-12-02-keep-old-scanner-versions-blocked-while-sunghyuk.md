---
title: Keep old scanner versions blocked while testing on CI
author: SungHyuk
date: 2026-12-02
branch: 5throck/unified-runner-hardening
cost: { minutes: 9, tokens: 74915 }
id: l-af169b12
scope: repo
status: active
src: agent
touches:
  - docs/VERSION_MANIFEST.md
  - docs/designs/2026-12-02-orca-unified-runner-safety-design.md
  - docs/governance/automation-prompts/orca-runner-draft.snapshot.txt
  - docs/specs/entries/2026-12-02-orca-unified-runner-safety.json
  - docs/specs/registry.json
  - prompts.manifest.json
  - scripts/SCRIPTS.md
  - scripts/automation-lock.ts
  - scripts/contained-run.ts
  - scripts/run-manifest.ts
---

## Decided
Test history traversal using an injected scanner while separately exercising the real scanner only when a compatible binary is installed. Assert the old-version refusal independently.
## Tried and ruled out
A local real-scanner-only suite passed on macOS but failed in Linux CI, where an older gitleaks is installed. Weakening the production version check would allow unsupported full-config allowlists.
## Watch out
A test double verifies traversal and invocation contracts, not actual detection behavior; keep the real-binary integration test and production fail-closed version check.
In the code: scripts/scan-merge-history.ts and tests/unit/scan-merge-history.test.ts require Gitleaks 8.30 or newer.
