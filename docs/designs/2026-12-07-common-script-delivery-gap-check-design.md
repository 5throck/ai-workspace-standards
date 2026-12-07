# Common-script delivery-gap check — design

- **Date**: 2026-12-07
- **Ticket**: T-20261206-008
- **Status**: implemented
- **Source**: T-20261206-008 (`battery.ts` v1.2.0 reached 1 of 17 fleet projects)
- **Related**: ADR-0036 (TypeScript-first scripts), ADR-0081 (script registry), ADR-0073
  (upgrade policy SSOT), `docs/designs/2026-11-01-hub-consolidation-design.md` §8 Phase 4,
  `docs/designs/2026-11-10-delivery-gating-hardening-design.md` §4 Scope B/C-B,
  `docs/designs/2026-12-06-billing-fallback-merge-gate-design.md`

## Problem

`scripts/battery.ts` v1.2.0 moved to the L0+L1 layer in the 0.33.0 window. The file exists at
`scripts/battery.ts` and `templates/common/scripts/battery.ts` on `origin/main`, yet 15 of 16
fleet members never received it. `scripts/merge-gate.ts` runs the battery with the project as its
working directory (`bun scripts/battery.ts --project <dir> --record <ledger>`), so the billing-wall
merge path refuses with `battery_not_run` in every project that lacks the file. The operator
workaround was a hand copy per project, plus a `verify-scripts.ts --fix` SCRIPTS.md row that had to
be reverted after each run.

The failure is silent because nothing compares the common script tree against every fleet project
tree and reports absent scripts as a first-class finding. `fleet-script-parity.ts` already computes
a `missing` row per script, but it is a hash/version parity report: the row is one line among
hundreds of `behind`/`mismatch` rows, there is no dedicated delivery-gap section, and the script's
contract is "WARN-soak, exit 0". `verify-delivered-versions.ts` is per-project and reads that
project's own delivery manifest, so a path the engine never delivered is invisible to it.
`check-upgrade-coverage.ts` resolves template-side claims only and has no project dimension.

## Decision

Extend `scripts/fleet-script-parity.ts` (the existing fleet-wide common-tree comparison) rather than
mint a parallel checker:

1. **Pure core** — `findMissingCommonScripts(commonScripts, projectScripts, project)` returns the
   sorted list of scripts-relative paths present canonical-side and absent project-side. It is a
   pure function over two path lists so the fleet scan, the tests, and any future caller share one
   definition.
2. **Delivery obligation filter (CLI)** — the candidate set is restricted to common-tree files that
   are (a) executable scripts (`.ts` per ADR-0036, plus the `.mjs`/`.cjs`/`.js` helpers — the
   `README.md`/`SCRIPTS.md` docs in the tree are a docs concern, not a script-delivery gap) and
   (b) whose upgrade claim is a delivery policy (`isDeliveryPolicy(resolveClaim("scripts/<rel>").policy)`).
   This is what "every script present in `templates/common/scripts/`" means operationally: files
   parked in the common tree but classified `TEMPLATE_ONLY` (e.g. `scripts/propagation-map.json`,
   `TEMPLATE_ONLY_FILES` in `scripts/lib/upgrade-policy.ts`) are not delivery obligations, and
   treating them as gaps would make the check permanently red for a correct fleet.
3. **Report** — a dedicated `Common-script delivery gaps` section (always printed, plus
   `deliveryGaps` in `--json`) groups the gap by script and lists the affected projects with a
   `n/N projects` count.
4. **Gate** — `--gate-missing` exits 1 when the gap set is non-empty. Opt-in, so the script keeps
   its WARN-soak exit-0 contract for the parity rows it already reports (fork/mismatch/behind rows
   legitimately await the next upgrade wave). A red gate means an L0+L1 script is undelivered to at
   least one fleet member.

## Non-goals

- Not wired into `scripts/audit.ts` (the root repo's single-repo audit cannot judge fleet state,
  and `audit.ts` is a protected path).
- Not a replacement for `verify-delivered-versions.ts` (per-project manifest truth) or for the
  upgrade engine (the delivery vehicle). This check is the fleet-wide detection layer.
- No auto-delivery: the check reports, it never copies.

## Test plan

- Pure: one missing common script reports exactly that path; a complete project reports zero.
- Recursive fixture: a `mkdtempSync` common tree with a nested script missing from a project tree
  reports the nested relative path (proves the recursion contract `listRelativeFiles` provides).
- Live: `bun scripts/fleet-script-parity.ts --gate-missing` reports the real fleet gap set.
