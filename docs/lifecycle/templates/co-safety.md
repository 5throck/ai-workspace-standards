# co-safety — Template Lifecycle

## Created

2026-08-26

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-26 | - | review | Initial creation — EHS regulatory compliance variant (South Korea) | pm |
| 2026-09-10 | review | review | Lifecycle record created (retroactive) | lifecycle-manager |
| 2026-11-30 | review | production | beta → stable promotion per ADR-0099 — owner ruling 2026-11-30, PM-approved; 3.2 months in beta (template era); machine floor 3 engagements / 2 months; engagement and beta-duration criteria explicitly WAIVED, not claimed (betaEngagements empty) | pm |

## Summary

EHS (Environmental Health & Safety) AI agent platform for South Korean regulatory compliance. Regulation-driven workflows (permit-to-work, risk assessment, chemical/PSM safety), industry profiles, and evidence models, with a KO routing glossary (docs/glossary/kr-safety-glossary.md, lang: ko declared) for Korean statute and keyword resolution via k-law queries.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema
- [x] All 4 agents present (pm, safety-governance-manager, safety-workflow-manager, i18n-specialist)
- [x] All 60 safety skills present (permit-to-work, risk-assessment, chemical-risk-assessment, ghs-classifier, msds-parser, psm-loto, psm-moc, audit-preparation, compliance-gap, evidence-collection-hot-work-permit, etc.)
- [x] inherits_common correctly points to templates/common
- [x] Variant skill scope declared (L0+L1+L2)
- [x] Stable promotion completed 2026-11-30 per ADR-0099 (owner ruling; engagement criterion and beta-duration criterion explicitly WAIVED, not claimed — see Phase History)

### Production Phase

- [x] All review phase criteria met
- [ ] Successfully tested in real scenario — WAIVED per ADR-0099 (owner ruling 2026-11-30; betaEngagements empty — waived, not claimed)
- [x] Documentation complete
- [x] No known critical bugs (0 beta bugs; all beta-window governance tickets done)

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — EHS compliance)
- **Current Phase**: production
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-11-30
- **Last Reviewer**: pm
