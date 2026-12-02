---
title: "Merging a batch of Dependabot PRs: wait out the transient UNKNOWN state and skip bumps that need a human re-sign"
author: SungHyuk
date: 2026-12-02
branch: docs/co-price-node-baseline
id: l-1544c3ae
scope: repo
status: active
src: agent
touches:
  - package.json
---

## Decided
- Merge Dependabot PRs one at a time per repository, only when the merge state is CLEAN. After each merge, sibling PRs flip to UNKNOWN for a short time; wait for UNKNOWN to resolve instead of skipping, otherwise only one PR per repo merges per pass.
- Ask Dependabot to rebase PRs that turn DIRTY or BEHIND (`@dependabot rebase` comment) and pick them up in a later pass.
- Leave out bumps that need a human step: root package.json changes in the SAP-signed project (the proxy fails closed until a per-machine re-sign), a base-image bump that contradicts a dated toolchain exemption, and projects owned by another session.

## Tried and ruled out
- A single pass that treats UNKNOWN as "not ready": merged 9 PRs and skipped 57.

## Watch out
- Docker does not support inline comments after FROM; a toolchain exemption marker goes on the line above.
- A PR can show CONFLICTING on GitHub while a local merge-tree against the same main is clean; recheck after a minute before rebuilding the branch.

In the code:
- gh pr list --author "app/dependabot"; gh pr merge <n> --merge; gh pr comment <n> --body "@dependabot rebase"
