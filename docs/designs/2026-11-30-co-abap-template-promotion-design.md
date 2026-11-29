# Design: co-abap project-ahead asset promotion (2026-11-30)

- **Spec ID**: 2026-11-30-co-abap-template-promotion
- **Date**: 2026-11-30
- **Status**: implemented
- **Source**: manual (user request: backport the Projects/co-abap project, then upgrade the project)

## Problem

The upgrade engine's PENDING BACKPORT list has flagged 11 paths (first seen
2026-11-12, 17 days) where Projects/co-abap content is ahead of its variant
template (`templates/co-abap/`): 3 variant-surface scripts/skills docs and 7
skill directories whose project copies carry newer versions. Without a
template-side port, a later delivery cannot distinguish project evolution from
divergence, and the engine keeps re-reporting the gap every wave.

## Decision

User-directed promotion (project-resync Step 2, backport-diff base 385e902 =
the template-v0.32.2 delivery revision):

- **Promote (8 variant-surface assets)**, byte-copy project →
  `templates/co-abap/`: `docs/clean-abap-checklist.md`,
  `scripts/co-abap/vsp-audit.ts` (1.1.0 → 1.2.0), and 6 skills —
  `abap-code-review` 1.0.0 → 1.0.2, `abap-dev` 1.2.0 → 1.3.0,
  `desktop-app-fallback` 1.0.0 → 1.0.1, `dump-monitor` 1.0.0 → 1.0.1,
  `performance-tuning` 1.0.0 → 1.0.1, `post-write-chain` 1.1.0 → 1.3.2.
- **Derived convergence** (sanctioned tooling, not hand edits):
  `sync-skill-registries.ts` (variant SKILLS.md registry + root
  Variant-Exclusive catalog), `sync-skills.ts --dir templates/co-abap`
  (5 platform skill mirrors), `generate-skill-lifecycle-records.ts --write`
  (5 SLR records).
- **Adjudicated — NOT promoted** (common-surface counterparts, fleet-wide
  blast radius, human-triage rows): `scripts/dispatch.ts` 1.2.0 vs common
  1.1.1, `scripts/dispatch-parallel.ts` 2.4.1 vs common 1.1.1,
  `skills/project-review` 1.3.3 vs common 1.3.2. Deferred to a separate
  user decision; the upgrade engine keeps them on its PENDING BACKPORT list.
- **Stays-project** (window delta since 385e902): `README.md` /
  `README_ko.md` refresh (forkable project docs), `memory/*` and session
  logs (engagement output), `docs/VERSION_MANIFEST.md` (generated).

## Accessibility

Non-UI infrastructure change — no accessibility impact (explicit statement per
ADR-0065).

## Preview Verification

Non-UI change — no rendered-preview verification required (explicit statement
per ADR-0070).

## Verification

- `bun scripts/validate-templates.ts` — 0 errors, 41 warnings (identical to
  the pre-change baseline; all warnings pre-existing thin-dispatcher budget /
  shadow notices on unrelated variants).
- `bun scripts/backport-diff.ts --project co-abap --base 385e902` — window
  candidates adjudicated above.
- Post-merge upgrade of Projects/co-abap follows in the same cycle (Step 4).
