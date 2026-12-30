---
title: When main appends to CHANGELOG.md and an open PR goes conflicted, conclude the merge with dev-sync --conclude-merge
author: Claude
date: 2026-12-29
branch: pr/20261204-233220-docs-docs-workspace-sync-3-files-vuk43g
id: l-7c3a91f4
scope: repo
status: active
src: agent
touches:
  - CHANGELOG.md
  - .gitattributes
  - scripts/dev-sync.ts
---

## Decided
GitHub ignores the `merge=union` setting in `.gitattributes`, so an open PR is marked conflicted whenever main appends to `CHANGELOG.md`, even though a local merge is clean. Merge `origin/main` into the PR branch locally, then land the merge commit with `bun scripts/dev-sync.ts --conclude-merge` (with the PR's own body as `--body-file`).

## Tried and ruled out
- A plain `git commit` of the merge: commits are allowed only through the sync pipeline.

## Watch out
- Without `--conclude-merge` the pipeline refuses to run while a merge is in progress.
