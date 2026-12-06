# Governance Record Corrections — 2026-12-07 (Design, Row 0)

- **Spec ID**: `2026-12-07-governance-record-corrections-design`
- **Date**: 2026-12-07
- **Status**: implemented (corrections land in the PR carrying this document; evidence: `docs/reports/2026-12-07-governance-record-audit.md` §7, `bun scripts/audit.ts` all checks passed, `verify-adr-governance.ts --strict` exit 0, `typecheck.ts` 0 errors, `validate-decisions.ts` 0 errors)
- **Author**: docs-writer (content) and automation-engineer (git/PR mechanics), PM Row 0 dispatch
- **Scope**: document and instruction surfaces only — `CONSTITUTION.md`, `AGENTS.md`, `templates/**/AGENTS.md`, three ADR files, one new decision record, one audit report. No script, workflow, or policy engine changes.
- **Source**: `docs/reports/2026-12-07-governance-record-audit.md` (audit window 2026-11-01..2026-12-07).

## 1. Problem

The audit found the governance record disagreeing with the machine truth in twelve places while every gate stayed green: the CONSTITUTION hub omitted authority that ADR-0105 grants and bounds, §5 contradicted the model registry and ADR-0102, three §10 rows contradicted `scripts/lib/upgrade-policy.ts` and ADR-0101, one ADR carried the wrong status, one ADR lacked its amendment line, one ADR-0080 hiring decision had no record at all, and 17 delivered `AGENTS.md` copies described the hub-delegation channel as unbuilt 35 days after ADR-0103 authorized it.

## 2. Goal and non-goals

Goal: make each corrected surface state what its governing record states, with a citation, and leave a single auditable record of the correction set.

Non-goals: no change to any ADR outcome, to any gate rule, to `scripts/lib/upgrade-policy.ts` or `scripts/merge-gate.ts`, to any roster, or to any variant status. The corrector never argues with the record it corrects — where the audit found a conflict, the ADR wins and the prose moves.

## 3. Corrections (requirement list)

| # | Requirement | Governing record | Acceptance |
|---|---|---|---|
| C1 | §3 states the unattended-merge authority and its protected-path floor | ADR-0105 Decision 2 + 2026-12-06 Addendum; DEC-20261206-01 | Clause present with both citations |
| C2 | §9 states the daily runner, its steps, kill-switch and STEP E limit | ADR-0105 Decisions 1, 4, 6 | Clause present |
| C3 | §5 states the scalar `tier` rule and registry-only model mapping | ADR-0102 D1-D3 | No model ID, no `model` field claim |
| C4 | §5 scopes phase ownership by layer and removes the project auditor | ADR-0096 D3-D4 | Clause present |
| C5 | §8 states the toolchain SSOT | ADR-0109 D1-D4 | Clause present |
| C6 | §10 MERGE row admits the ADR-0101 skeleton replace under G1/G2/backup | ADR-0101 Decision 1; `scripts/lib/platform-skeleton-merge.ts` | Row qualified |
| C7 | §10 JSON_MERGE row lists what `JSON_MERGE_FILES` lists | `scripts/lib/upgrade-policy.ts:599-606` | 6 files |
| C8 | §10 TEMPLATE_ONLY row drops `docs/specs` | ADR-0074 Decision 2; `upgrade-policy.ts:688-692` | Row matches code |
| C9 | The hub-delegation sentence states the channel is live | ADR-0103 Decision 1 | 18 files (root, common, 16 variants) |
| C10 | ADR-0110 is `Accepted` and records ADR-0112's extension | ADR-0110/0112 text | Status + one line |
| C11 | ADR-0099 records the 2026-11-30 owner ruling without upgrading "met" | graduation design `2026-11-30-variant-graduations` | Amendment line, waiver wording |
| C12 | A gate-moment hiring record exists for the four common agents | ADR-0080 Decision 1; ADR-0061 | `DEC-20261207-01.md`, retro-attested |

## 4. Constraints

- **Variant parity is a gate, not a preference.** C9 must land in `templates/common/AGENTS.md` and all 16 variant copies in one change set, because PM-04b compares them content-for-content (`scripts/validate-templates.ts:7549-7560`).
- **No CONSTITUTION citation inside `templates/`.** The L0-leakage check fails any `templates/**/*.md` line naming `CONSTITUTION.md` or `docs/constitution/` (`scripts/audit.ts:3464-3485`, `scripts/helpers/l0-ref-policy.ts:45`). The template-side pointer for C9 therefore names the delivered `delegate-to-hub` skill, not the workspace-root governance file; the root `AGENTS.md` carries the same sentence so the L1 governance publish (whose B-PGW guard rejects any surviving `pm-gateway-workflow.md` link, `scripts/propagate-to-templates.ts:1415-1433`) is a no-op instead of a hard failure.
- **Retro-attestation wording is mandatory** for C12: the record states it was written after the fact and names the design and lifecycle records as the evidence.
- **Never weaken a gate to make an edit pass.** Where a gate failed on a real consequence (skill-graph drift from the new `delegate-to-hub` citations), the artifact was regenerated; no check was relaxed.

## 5. Acceptance evidence

`audit.ts` all checks passed; `verify-adr-governance.ts --strict` exit 0 (54/54 linkage, 2/2 markers, all amendment references resolve); `typecheck.ts` 0 errors; `validate-decisions.ts` 0 errors; `validate-templates.ts` 0 errors. The before-state (the same battery green on `main` with all twelve defects present) is the audit's central finding.

## 6. Residual (out of scope, recorded)

The five orphan design docs, the memory-retention evidence gap, and the `pm.md:295` phase-number mention recorded in the audit report §8 stay open; each needs its own decision (status, retention policy, wording), and this design does not pre-empt them.
