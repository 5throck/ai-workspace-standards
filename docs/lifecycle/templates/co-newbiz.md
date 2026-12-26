# co-newbiz — Template Lifecycle

## Created

2026-12-24

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-12-24 | - | beta | Initial template export from the co-newbiz project (source commit `6948a8b23097`; design `docs/designs/2026-12-23-co-newbiz-variant-template-design.md`; PR-T1). Status beta, Phase A prototype hold recorded in `docs/scope-closure.json` (T-20261207-022 / T-20261218-005). Lifecycle record created 2026-12-26 (T-20261226-001) | pm |

## Summary

New-business-review variant exported from the co-newbiz project. Covers the new-business development lifecycle (market analysis, financial modelling, risk and compliance, training scenarios, and the New Business Review Lead PM governance). The template ships 40 agents, 67 skills, and the `scripts/co-newbiz/` variant script namespace. Status is beta; Phase A promotion hold remains recorded for the downstream project.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema (status beta, version 0.1.0)
- [x] Variant Readiness Gate: readiness evaluated (report-only; remaining FAIL rows tracked — upgrade readiness conflicts, delivery parity gaps, docs completeness, AI governance assessment, and service readiness S2, S3, S5, S6 and S8; S1, S4 and S7 pass)
- [x] All 40 agents present with `docs/lifecycle/agents/<name>.md` records — PM record added 2026-12-26 per T-20261226-001
- [x] All 67 variant skills present with `docs/lifecycle/skills/<name>.md` records
- [x] Every agent and skill `file` path resolves on disk
- [x] Variant scripts declared in `variant.json` `script_manifest.local` — 114 entries added 2026-12-26 per T-20261226-002
- [x] `PROMOTION_CHECKLIST.md` states Current Status: beta with the promotion criteria honestly Pending
- [ ] Real engagements — unverified: `variant.json` `lifecycle.betaEngagements` is empty and no engagement record exists
- [ ] Stable promotion pending — beta since 2026-12-24

### Production Phase

- [ ] All review phase criteria met
- [ ] Successfully tested in real scenario
- [ ] Documentation complete
- [ ] No known critical bugs

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — new-business-review team)
- **Current Phase**: review (variant.json status: beta)
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-12-26
- **Last Reviewer**: pm
