---
title: Check what a variant conversion will carry before running it on a project that ships an application
author: SungHyuk
date: 2026-12-23
branch: main
cost: { minutes: 3, tokens: 171179 }
id: l-c2043c5c
scope: repo
status: active
src: agent
touches:
  - scripts/helpers/scan-l3-project.ts
  - scripts/project-to-variant.ts
  - AGENTS.md
  - agents/pm.md
  - skills/project-to-variant/SKILL.md
  - scripts/sync-model-registry.ts
  - docs/governance/agents/execution-plan-templates.md
---

## Decided
Neither variant converter fits an application-carrying project as it is. Agree the scope with the owner first (team and governance only, or the whole system), and honour any promotion hold the project declares.
The owner chose to remove decision and design history from existing templates. Content that a skill needs moves into that skill first.

## Tried and ruled out
- The full pipeline: it scans a fixed list of folders, so domain folders such as checklists, policies, process definitions, glossary, profiles, app and database would be left out.
- The simple converter: it copies nearly the whole directory, including project history and local-only files.
- Keeping the history and delivering it to new projects: it is one project's past, and scaffolding already drops the decision record folder.

## Watch out
Convert only from a clean copy of git-tracked files. The templates are public and reach every new project.

In the code:
- scripts/helpers/scan-l3-project.ts: SCAN_CATEGORIES is the full pipeline's folder list.
- scripts/project-to-variant.ts: collectFiles and SKIP_PATTERNS decide what the simple converter copies.
- Both converters abort when the source variant.json has promotionHold.hold set to true.
- validate-variant-readiness reports not-a-template (SKIP) until templates/<name> exists.
An upgrade does not delete these files from existing projects. Live configuration and files that code or tests read are not history; keep them.

- templates/*/docs/adr and templates/*/docs/designs hold only placeholders.
- scripts/sync-model-registry.ts requires one co-game design spec, so it stays until that script changes.
