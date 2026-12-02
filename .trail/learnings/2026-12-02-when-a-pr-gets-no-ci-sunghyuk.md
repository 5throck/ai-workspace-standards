---
title: "When a PR gets no CI at all, open a fresh PR from a new branch instead of dispatching the workflow by hand"
author: SungHyuk
date: 2026-12-02
branch: feat/toolchain-check-v22-surfaces
id: l-263a8e73
scope: repo
status: active
src: agent
touches:
  - README.md
  - README_ko.md
  - docs/VERSION_MANIFEST.md
  - docs/adr/0109-toolchain-version-ssot.md
  - memory/2026-12-03.md
  - scripts/SCRIPTS.md
  - scripts/toolchain-check.ts
  - templates/common/scripts/SCRIPTS.md
  - templates/common/scripts/toolchain-check.ts
  - tests/unit/toolchain-check-surfaces.test.ts
---

## Decided
- If a PR shows zero checks and the base branch stays BLOCKED, push the same commit under a new branch name and open a new PR. The new PR's own CI event fires and the required checks attach.
- Windows-leg failures that hit a different slow test each attempt are runner load, not the change: rerun only the failed job and compare which tests fail.

## Tried and ruled out
- Closing and reopening the PR did not start CI.
- `gh workflow run` on the branch produced green check runs on the commit, but the PR stayed BLOCKED with no checks listed, because the required checks were not tied to the PR.
- `gh pr update-branch` does nothing when the branch is already current, so no new commit appears.
- `--admin` merge would bypass the required checks; not used.

## Watch out
- Hook and sync processes export GIT_DIR and related variables; any helper that probes "is this path inside a git work tree" must strip GIT_* from its environment or every path looks like part of the repo.
- A monitor that treats an empty conclusion as done will report success while a rerun is still starting; treat empty as pending.

In the code:
- gh pr create --head <new-branch>; gh run rerun <id> --failed
- scripts/lib/ticket-content-config.ts (git probe env)
