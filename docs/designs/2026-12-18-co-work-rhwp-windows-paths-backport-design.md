# co-work Backport: Platform-Aware rhwp Binary Path (v1.0.1)

- **Spec ID**: `2026-12-18-co-work-rhwp-windows-paths-backport-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Scope**: L2 `templates/co-work/scripts/hwp/lib/paths.ts`
- **Source project**: `Projects/co-work` PR #114 (`757414b`, commit `d9c4b6a`)
- **Related**: `docs/designs/2026-12-08-generic-fanout-adjudication-design.md` (no relation); `templates/co-work` hwp adapter

## Problem

The co-work project merged platform-aware `rhwp` path resolution (`paths.ts`
1.0.0 → 1.0.1): on Windows the pinned binary is `external/rhwp/rhwp.exe`, not
`external/rhwp/rhwp`. The template still shipped 1.0.0, so upgraded projects
would show `scripts/hwp/lib/paths.ts` as project-ahead and future scaffolds
would miss the Windows path.

## Decision

- Copy the project's `scripts/hwp/lib/paths.ts` v1.0.1 into
  `templates/co-work/scripts/hwp/lib/paths.ts`.
- Cut template release 0.35.1 for the patch delivery.
- The project's rhwp Windows install design/spec remains project-local
  (`2026-12-16-rhwp-windows-install-design`); no template design copy is needed.

## Verification

- `bun scripts/validate-templates.ts`, `bun scripts/audit.ts`
- `bun scripts/upgrade-project.ts Projects/co-work --dry-run --prune-removed --yes`
  no longer lists `scripts/hwp/lib/paths.ts` as PROJECT_AHEAD.
