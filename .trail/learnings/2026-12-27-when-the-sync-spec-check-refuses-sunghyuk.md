---
title: "When the sync spec check refuses an upgrade delivery, write a design doc rather than exempting it"
author: SungHyuk
date: 2026-12-27
branch: pr/20261226-222029-fix-templates-port-pre-push-test-isolati
cost: { minutes: 963, tokens: 8116255 }
id: l-5b770bf8
scope: repo
status: active
src: agent
touches:
  - CHANGELOG.md
  - docs/designs/2026-12-26-pre-push-isolate-template-design.md
  - docs/lifecycle/scripts/pre-push.md
  - docs/specs/entries/2026-12-26-pre-push-isolate-template-design.json
  - docs/specs/registry.json
  - memory/2026-12-26.md
  - scripts/SCRIPTS.md
  - scripts/hooks/pre-push.ts
  - templates/common/scripts/SCRIPTS.md
  - templates/common/scripts/hooks/pre-push.ts
---

## Decided
In one project upgrade the automatic sync-only exemption applied on the first run but not on the second, and the spec check refused. The owner chose to write and register a short design doc instead of passing a manual exemption. It passed without any exemption.

## Tried and ruled out
- A manual sync-only exemption: recommended by the agent, declined by the owner.
- Stopping with the change uncommitted: not chosen.

## Watch out
The refusal appeared after a platform agent mirror was regenerated to satisfy the parity gate. The likely but unconfirmed cause is that the mirror and the session memory log are not listed in the delivery manifest, so the diff no longer counts as fully explained by the delivery. A design doc that quotes a non-English sentence fails the language gate.

In the code: scripts/dev-sync.ts step 3.9; scripts/sync-agent-mirrors.ts; scripts/spec-register.ts; docs/designs/.
