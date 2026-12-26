# lib/ai-governance.ts Script Lifecycle

## Metadata

- **Script**: lib/ai-governance (scripts/lib/ai-governance.ts; L1 mirror templates/common/scripts/lib/ai-governance.ts)
- **Status**: active
- **Version**: 1.2.0
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-26
- **Note**: optional record (SCRIPTS.md is the lifecycle SSOT).

## Description

Schema-driven AI governance assessment parser/validator shared helper (design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`). Loads the schema SSOT enums/IDs/risk triggers, validates assessment scope/subject/domains/controls, evidence (`path`/`ref`), template-only `delegated_to_project`, risk-tier derivation, freshness, and high-risk human legal-review fields; exports `deriveAssessmentSubjectFromRemote()` (v1.0.2), `renderAssessmentSeed()` and `checklistHasAiGovernanceRow()`. Unit-pinned by `tests/unit/ai-governance.test.ts`.

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| 2026-12-26 | production | production | v1.2.0 openDelegatedRows() for the upgrade notice | automation-engineer |
| 2026-12-26 | production | production | v1.1.0 legal rows delegable with named laws (`obligations`), `access_control_hitl` locked, delegated rows need owner/date, seed carries delegated obligations (design 2026-12-26-ai-governance-legal-delegation) | automation-engineer |
| 2026-12-21 | production | production | v1.0.2 add deriveAssessmentSubjectFromRemote for worktree-safe project assessment seed subject (T-20261219-004) | automation-engineer |
| 2026-12-19 | production | production | v1.0.1 biome formatting only — no behavior change | automation-engineer |
| 2026-12-19 | - | production | v1.0.0 initial release — shared helper for R13 and periodic auditor | automation-engineer |
