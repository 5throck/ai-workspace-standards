---
title: The LibreChat-based co-workspace is stopped and its code removed; the current gateway stays
author: SungHyuk
date: 2026-12-26
branch: chore/remove-co-workspace-librechat
id: l-e8727405
scope: repo
status: active
src: agent
touches:
  - docs/adr/0118-co-workspace-librechat-native-agents.md
  - services/co-workspace/src/docker-broker-policy.ts
  - scripts/lib/external-deps.ts
---

## Decided
- The owner stopped the LibreChat-based co-workspace on 2026-12-26, after testing the stage 1 stack: development with it did not seem to help. No further reason was given. The current gateway (ADR-0092) stays, and ADR-0118 is withdrawn.
- The removal goes path by path: delete what LibreChat added, and restore mixed files from f92bc8b53, the last merge before the work began.
- Fixes that the current service or other templates use stay: replayTurns (the chat shows the newest turns), image digest and update checks in external-deps, and digest-pinned tags in toolchain-check.
- The SSPL-1.0 image exception ends, because MongoDB for LibreChat was its only use.

## Tried and ruled out
- Reverting the nine merges with git: it would also remove the kept fixes and the decision records.
- Leaving the undeployed code in the repository: the owner asked for its removal.
- Keeping the SSPL rule unused: a license exception without a user would be delivered to every project.

## Watch out
- BROKER_POLICY_VERSION goes from 4 back to 3. The gateway refuses a broker of another version, so rebuild both together.
- Keep the gitleaks allowlist entries for co-workspace-docker-broker-tool-profile.test.ts: the weekly scan reads the git history, where the deleted test stays.
- ADR-0118 in the co-newbiz template is that project's own ADR with the same number, not this one.
- If LibreChat comes up again, read the stage 1 report and spikes in docs/reports first. They hold the measured limits of v0.8.9.
