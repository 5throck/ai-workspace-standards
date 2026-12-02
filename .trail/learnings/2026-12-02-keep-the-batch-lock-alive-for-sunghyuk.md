---
title: Keep the batch lock alive for the watchdog
author: SungHyuk
date: 2026-12-02
branch: 5throck/unified-runner-hardening
id: l-60f0aec0
scope: repo
status: active
src: agent
touches:
  - docs/specs/registry.json
  - scripts/automation-lock.ts
  - scripts/run-manifest.ts
  - scripts/stop-gate.ts
  - scripts/verify-prompt-integrity.ts
---

## Decided
Treat lock lifetime and watchdog liveness as one control: use a persistent supervisor and verify that the watchdog observes that same live owner before enabling the batch.

## Tried and ruled out
A one-shot acquire command cannot prove an agent session remains active after the command exits; its PID belongs to the short-lived CLI.

## Watch out
A dead lock PID can make a second runner take over while the first is active and can make the watchdog skip its stop event. Keep the schedule disabled until a shared-state supervisor and watchdog are exercised together.

In the code: scripts/automation-lock.ts, scripts/watchdog-automation-stop.ts, docs/designs/2026-12-02-orca-unified-runner-safety-design.md.
