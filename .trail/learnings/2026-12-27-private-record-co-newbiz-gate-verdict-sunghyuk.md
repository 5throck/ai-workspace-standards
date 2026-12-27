---
title: Private record - co-newbiz gate verdict API accepts write tokens
author: SungHyuk
date: 2026-12-27
id: l-3c3f4915
scope: repo
status: active
touches:
  - "templates/co-newbiz/app/web-next/lib/gate-integrity.ts#humanSessionDenied"
---

## Decided
Found 2026-12-26 by a security-expert agent: a bearer token with write scope can record a GO on `POST /api/projects/[id]/gate-decisions` (reproduced with a temporary test). The opportunity gate route looks the same from code, not probed. The in-process MCP path refuses it. Likely fix: apply `humanSessionDenied` (`app/web-next/lib/gate-integrity.ts`) to both POST handlers in the source repo, then re-export the template.

**Why:** the template states gate verdicts are human only. Both repos are public, so details stay out of tickets, commits and PR text until fixed.

Other write paths still accept tokens (2026-12-26): waiver PATCH approve (guarded only when the waiver integrity flag is enforce; default shadow), route-decision, transition-decision, close/archive, promote, synergy-confirm, target-selection, charter/confirm, pmi/kickoff, business-case actions, dd-checklist state, brownfield rerank, market-overview external-reference delete. Local production container (built 2026-12-22) lacks even the gate fix. Not fixed; awaiting user.

## Watch out
fixed and redeployed 2026-12-26: co-newbiz #1358 and #1360 (`8be04870b`, ADR-0241) close the decision, approval and delete paths to tokens; local web app rebuilt from it (rollback image `co-newbiz-web:rollback-eb52448a`). Still open: re-export of templates/co-newbiz. Owner judgement left open to tokens: Long List exclusion, competitor registration, value-chain link registration, deal-shape verdict. Related: co-newbiz-template-open-items. Uncommitted assessment redraft: `.claude/worktrees/conewbiz-assessment`.

_From Claude Code's memory of this repo, last updated Dec 26._
