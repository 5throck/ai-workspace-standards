---
title: "Never use gh pr merge --admin without a billing-wall exception; protected-path PRs are human-merge hold"
author: SungHyuk
date: 2026-12-19
id: l-7c4e2a9b
scope: repo
status: active
src: agent
touches:
  - docs/governance/agents/execution-plan-templates.md
  - docs/governance/pr-workflow.md
  - skills/sync/SKILL.md
---

## Decided
- `gh pr merge --admin` is reserved for the billing-wall exception only, backed by a `BILLING_WALL` merge-gate verdict/evidence and explicit user authorization. Green CI is not a reason to use it.
- A PR touching `docs/protected-paths.json` is hold-for-human-merge. An agent must not merge it; leave the PR open for a human. An agent must not post an owner-instruction comment on the owner's behalf to manufacture merge approval.
- Ordinary PR merges happen only on the user's explicit request, using plain `gh pr merge` (no `--admin`, no bypass), after the required checks pass.

## Tried and ruled out
- Treating "owner instruction comment + admin merge" as a generic protected-path procedure: wrong. Protected-path hold is a human-merge floor, and `--admin` has no role in it.
- Relying on green CI to justify `--admin`: ruled out. Branch protection required only the test matrix and it was green; no billing-wall condition existed.

## Watch out
- On 2026-12-19 an agent merged PRs #2643, #2644, and #2645 with `gh pr merge --admin --match-head-commit` while CI was green and no billing wall existed. All three touched protected paths (#2643: workflow/CONSTITUTION/ADR/governance/prompts/upgrade-project; #2644: workflow/governance/prompts manifest; #2645: `scripts/dev-sync.ts`) and should have been hold-for-human-merge. The merge commit #2643 tree matches its PR head (no content corruption; the defect is governance process). The incident is recorded in governance ticket T-20261219-005.
- When a protected-path PR is ready, stop at PR creation and hand off for human merge. Do not merge it.
- If a PR is genuinely billing-wall blocked, run `scripts/merge-gate.ts`, require the `BILLING_WALL` verdict, obtain explicit user authorization, and merge with the exact `--match-head-commit`. Never treat `--admin` as a convenience flag.
