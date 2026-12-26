# Pre-push changed-path tests run isolated — template delivery (T-20261225-003)

- **Spec ID:** `2026-12-26-pre-push-isolate-template-design`
- **Status:** Implemented (2026-12-26)
- **Owner:** automation-engineer
- **Related:** `tickets/governance/T-20261225-003.yaml`, `tickets/governance/T-20261226-007.yaml`

## Problem

The co-newbiz project carried a local patch in `scripts/hooks/pre-push.ts` adding
`--isolate` to the changed-path `bun test` spawn. Without it, every changed test file
shares one process, so leaked env/module state fails pushes that touch many files; CI
and the unit runner already isolate. The patch was marked
`LOCAL-PATCH(upstream-request: pending)`, so an upgrade delivery without the hunk would
lower the marker count and be refused as `MARKER_LOSS`.

## Decision

Port the hunk template-side: the changed-path test spawn in `scripts/hooks/pre-push.ts`
and its L1 mirror `templates/common/scripts/hooks/pre-push.ts` passes `--isolate`
(version 1.11.0). The co-newbiz project then takes the template copy with an explicit
`--disposition adopt-template=scripts/hooks/pre-push.ts` grant, retiring the local
patch marker. `docs/lifecycle/scripts/pre-push.md` and both `SCRIPTS.md` registry rows
record the bump.

`T-20261225-003` also covers `.github/workflows/ci.yml` (`U-20261223-001`, already
fixed template-side by the 25-minute timeout) and `T-20261226-007` covers
`scripts/helpers/audit-hook-sweep.ts` (template already at 1.1.0); both need only the
explicit `adopt-template` disposition on the project side.
