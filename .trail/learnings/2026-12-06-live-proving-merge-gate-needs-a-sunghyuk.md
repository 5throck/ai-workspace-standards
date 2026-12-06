---
title: "Live-proving merge-gate needs a scratch checkout, not an untracked battery copy"
author: SungHyuk
date: 2026-12-06
branch: pr/20261206-governance-artifacts
id: l-aedac1f1
scope: repo
status: active
src: agent
touches:
  - scripts/merge-gate.ts
  - scripts/battery.ts
---

## Decided
- Prove the merge-gate billing wall by running the gate in a scratch checkout created at the PR head, so the gate sees the branch's own scripts and the project under test exactly as a reviewer would.
- The proof is only a proof if the gate reaches the BILLING_WALL verdict on a real project; anything that stops earlier says nothing about the wall.

## Tried and ruled out
- Copying `origin/main:scripts/battery.ts` into `Projects/<p>/scripts/battery.ts` as an untracked file, so the older project would get the v1.2.0 gate check without a delivery.
- That path fails at the project's own audit: `verify-scripts` / `audit.ts` rejects the harness with "Unregistered script: battery.ts". The gate reports `battery_failed:1` and returns before it ever evaluates BILLING_WALL, so the run proves nothing.

## Watch out
- The same trap applies to any project that enforces a `scripts/*.ts` registry row: an untracked copy of a new script is always an unregistered script, and the audit blocks the run before the behaviour under test starts.
- The real fix is delivery, not a copy: ship `battery.ts` v1.2.0 to the fleet through the template path (governance ticket T-20261206-008).

In the code:
- scripts/merge-gate.ts (billing-wall proof, scratch checkout)
- scripts/battery.ts (version-gated checks; v1.2.0)
- Projects/<p>/scripts/audit.ts and scripts/verify-scripts.ts (unregistered-script gate)
