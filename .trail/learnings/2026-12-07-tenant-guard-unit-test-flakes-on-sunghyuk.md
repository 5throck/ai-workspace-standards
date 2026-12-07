---
title: Tenant-guard unit test flakes on docs-only merges - rerun first
author: SungHyuk
date: 2026-12-07
branch: pr/20261207-trail-tenant-flake
id: l-dbe5a237
scope: repo
status: active
src: agent
touches:
  - tests/unit/upgrade-project-tenant-guard.test.ts
---

## Decided
A failure of `tests/unit/upgrade-project-tenant-guard.test.ts` that appears only after a docs-only merge and passes locally is a flake: rerun the failed jobs (`gh run rerun <run-id> --failed`) before investigating. On PR #2437 the suite passed CI at head `98e68ed5c`, then failed on all three runners after merging `origin/main` whose diff was memory/CHANGELOG/tickets only.

## Tried and ruled out
Reading the post-merge failure as a real regression: locally the file ran 18/18 green, the merge touched no `scripts/` or `tests/` file, and the rerun went green on macOS, Ubuntu and Windows. The test spawns real subprocesses (`upgrade-project.ts`) into `mkdtemp` fixtures through the `CO_WORKSPACE_TENANT_LOOP_REGISTRY_FILE` seam, so a transient spawn/environment hiccup flips its exit code — it is not sensitive to governance-document edits.

## Watch out
Do not use this as a blanket "rerun until green". It only applies when (a) the failing file is the tenant-guard suite, (b) the merge diff touched no `scripts/`/`tests/` file, and (c) it passes locally. A tenant-guard failure after a change to `upgrade-project.ts` or the guard fixtures is real — investigate it.
