---
title: Preserve project dates when composed agent metadata matches
author: SungHyuk
date: 2026-12-03
branch: 5throck/fleet-i18n-semantic-drift
id: l-084feed0
scope: repo
status: active
src: agent
touches:
  - docs/lifecycle/scripts/upgrade-project.md
  - docs/specs/registry.json
  - scripts/SCRIPTS.md
  - scripts/upgrade-project.ts
  - tests/unit/upgrade-stub-composed.test.ts
---

## Decided
Treat composed i18n agent frontmatter as equivalent only after conservative semantic comparison, and preserve the existing project file and its baseline rather than copying the template.

## Tried and ruled out
Raw frontmatter ordering was not the only difference: project-maintained top-level and lifecycle dates also differed. Treating every difference as formatting or adopting the template would misstate ownership and risk overwriting project history.

## Watch out
Unsupported YAML, duplicate keys, non-date metadata or body changes must keep the existing conflict path. A passing comparison does not prove other fleet conflicts are resolved or a delivery occurred.

In the code:
- scripts/helpers/agent-frontmatter-equivalence.ts
- scripts/upgrade-project.ts
- Read-only comparison against 14 composed fleet agents on 2026-12-03; project origin/main tracking refs were checked against remote at that time.
