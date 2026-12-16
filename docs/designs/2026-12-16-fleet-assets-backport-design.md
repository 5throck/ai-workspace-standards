# Fleet Agents, Skills, and Scripts Backport

- **Spec ID**: `2026-12-16-fleet-assets-backport-design`
- **Status**: implemented
- **Date**: 2026-12-16
- **Owner**: automation-engineer
- **Related**: `skills/project-resync/SKILL.md` Step 2, ADR-0031, ADR-0033, ADR-0036,
  `docs/designs/2026-11-06-co-work-hwpx-consolidation-design.md`,
  `docs/designs/2026-12-07-humanize-local-lint-design.md`,
  `docs/designs/2026-12-07-project-ahead-backport-adjudication-design.md`,
  `tickets/governance/T-20261207-019.yaml`, `tickets/governance/U-20261209-002.yaml`.

## Problem

The fleet project checkouts under `Projects/co-*` carry project-authored and
project-updated capabilities that are absent or older in their upstream
`templates/co-*` variants. A targeted fleet backport review was requested for
the three assets classes: agents, skills, scripts.

## Decision

Promote template-grade, reusable fleet assets into the corresponding variant
templates and leave engagement-specific or explicitly project-owned assets in
the projects.

### Promoted

| Source project | Asset | Destination |
|---|---|---|
| co-work | `hwp-document-processing` skill (v1.1.0, SKILL.md + references), five platform mirrors, skill registry rows, lifecycle record | `templates/co-work` |
| co-work | `office-document-processing` skill (v1.1.0, SKILL.md + references), five platform mirrors, skill registry rows, lifecycle record | `templates/co-work` |
| co-work | `scripts/hwp/**` (adapter, libs, build-fixtures, hermetic audit test), `scripts/office/**` (adapter, libs, build-fixtures) | `templates/co-work/scripts/` |
| co-work | `scripts/humanize/humanize-adapter.ts` v1.3.0 (serverless `lint`, `--gate` exit 3) + `tests/humanize-lint.test.ts` | `templates/co-work/scripts/humanize/` |
| co-work | `scripts/deck/check_openability.py` v1.2.0 (absent-deck existence skip) | `templates/co-work/scripts/deck/` |
| co-work | `external-deps.json` kordoc v4.24.53, rhwp v0.9.1, officecli v1.0.161 entries | `templates/co-work/external-deps.json` |
| co-work | `WORK-R4` HWPX pre-delivery audit rule; humanize pin/engine current-state facts; `scripts/co-work/SCRIPTS.md` registry updates | `templates/co-work/docs/co-work.context.md`, `templates/co-work/scripts/co-work/SCRIPTS.md` |
| common | `external/` gitignore coverage (D5) for variant external-deps install dirs | `templates/common/.gitignore` (+ parity copies in co-abap/co-price) |
| co-develop | `scripts/validate-ci-bun-pins.ts` v1.1.0 (accepts the ADR-0109 toolchain-SSOT expression, fail-closed) + `scripts/audit-variant.ts` hook + `tests/unit/validate-ci-bun-pins.test.ts` | `templates/co-develop/scripts/`, `templates/co-develop/tests/unit/` |

The co-develop scripts are registered in L0 `scripts/SCRIPTS.md` (source `co-develop`, layer
`L0+L2`, co-abap precedent) and in `templates/co-develop/scripts/co-develop/SCRIPTS.md`
so upgrade delivery resolves an upstream row; delivery requires the row
(delivery-riding R2).

Template copies of the co-work skills add the standard template skill sections
(`Context`, `When to Use`, `Execution Steps`, `Output Format`, `Related Skills`)
and their lifecycle records stay L0-reference-free per the template SLR gate.
Golden HWP/Office fixtures and their binary-dependent contract suites remain
project fixtures (`tests/fixtures/*`) because the fixture markdown is
Korean-only source material; the hermetic HWP audit test and the humanize lint
test are promoted. The kordoc/rhwp/officecli `compatibility_test` entries point
at the adapter `paths` diagnostics in the template, with the full fixture
contract suite remaining in the co-work hub checkout.

### Reviewed and left in the project

- **co-abap** `scripts/dispatch-parallel.ts` v2.4.1 / `dispatch.ts` v1.3.0 /
  platform-parity and harness tools: plan-driven platform fan-out is
  SAP-write-grant coupled and was adjudicated do-not-backport by
  `T-20261207-019` / `U-20261209-002`.
- **co-security** `scripts/verify-authorization-gate.ts` (and its test),
  assessment-service backup/restore/lan-guard scripts, `scripts/audit-variant.ts`:
  `verify-authorization-gate.ts` is explicitly project-owned per the generalized
  decision-gates design; the remaining scripts serve the project-local
  assessment service. The label-source audit hook targets that service.
- **co-develop** adopted hub skills (`security-audit`, `finding-reconciliation`,
  `samm-maturity`, `sarif-exporter`, `spdx-sbom`, `stride-threat-matrix`,
  `design-review`, `insight-synthesis`, `mece-logic-auditor`, `solution-design`,
  `technical-feasibility`) belong to the co-security / co-consult variants; the
  co-develop project's adoption stays project-local. `validate-ci-bun-pins.ts`
  and the `audit-variant.ts` hook are promoted.
- **co-consult** `tender-feasibility-review` is deprecated (superseded by
  `investment-feasibility-review`) — never backport a deprecated skill; its
  `hwp-document-processing` v2.0.1 is the old project-local KOSME procedure,
  superseded by the co-work HWP adapter owner (2026-11-06 consolidation design).
- **co-safety** skill copies differing only in variant identity frontmatter are
  deliberate forks declared in `docs/templates/variant-shadow-allowlist.json`;
  `scripts/co-safety/safety-audit.ts` is already identical to the template.
- **co-deck** `scripts/co-deck/handbook/*` are older project copies of the
  common handbook scripts; no project-ahead content.
- **co-price** legacy `scripts/setup.ts` / `hooks/commit-msg.ts` / `lib/repo.ts`
  are pre-standard standalone-layout project tooling.
- **co-architect** CAD pipeline / benchmark / diagnostic scripts are
  engagement product code; **co-design** `validate-ci-bun-pins.ts` v1.0.0 is
  superseded by the co-develop v1.1.0 promoted above.
- **co-safety / co-consult / co-work agents**: no project-ahead template-grade
  agent content; delivered common agents remain L1-owned; variant README
  differences were template-ahead or common-agent delivery residue.

## Verification

- `bun scripts/validate-templates.ts` — exit 0 (including variant skill
  sections/frontmatter, mirror parity, script manifests, SLR, variant.json).
- `bun scripts/audit.ts` — exit 0.
- `bun scripts/lifecycle-sync-audit.ts` — exit 0.
- Root skill graph and VERSION_MANIFEST regenerated; `skills/SKILLS.md`
  Variant-Exclusive catalog rows added for both new co-work skills.

## Residual risk

- Downstream fleet projects receive the promoted assets on their next upgrade
  wave; this change does not modify any `Projects/co-*` checkout.
- The root `docs/designs/` tree does not carry the co-work project design docs
  cited in the skill prose; those references remain valid in the co-work hub
  repository and do not affect template validation.
