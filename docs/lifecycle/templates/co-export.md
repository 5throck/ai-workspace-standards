# co-export — Template Lifecycle

## Created

2026-08-09

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-09 | - | beta | Initial creation — import/export trade consulting variant | pm |
| 2026-11-30 | review | production | beta → stable promotion per ADR-0099 — owner ruling 2026-11-30, PM-approved; 3.7 months in beta; machine floor 2 engagements / 2 months; engagement and beta-duration criteria explicitly WAIVED, not claimed (betaEngagements empty) | pm |

## Summary

Import/export trade-compliance variant. Covers HS classification, export control and sanctions screening, FTA origin and ROO qualification, customs duty drawback, logistics coordination, market entry strategy, foreign regulation monitoring, and trade documentation, with jurisdiction content attached through country profiles under `docs/countries/` (KR and US supported).

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema
- [x] All 11 agents present (customs-duty-drawback-specialist, export-control-compliance-specialist, foreign-regulatory-intelligence-analyst, fta-origin-analyst, halal-certification-specialist, hs-classification-specialist, i18n-specialist, logistics-coordinator, market-entry-strategist, pm, trade-documentation-specialist)
- [x] All 11 trade-compliance skills present (customs-duty-drawback-workflow, export-control-screening, foreign-regulation-monitoring, fta-origin-determination, halal-certification-workflow, hs-classification-workflow, landed-cost-calculation, logistics-coordination, market-entry-strategy, roo-qualification-worksheet, trade-documentation-checklist)
- [x] inherits_common correctly points to templates/common
- [x] Engagement methodology and deliverable template documented in variant.json
- [x] Stable promotion completed 2026-11-30 per ADR-0099 (owner ruling; engagement criterion and beta-duration criterion explicitly WAIVED, not claimed — see Phase History)

### Production Phase

- [x] All review phase criteria met
- [ ] Successfully tested in real scenario — WAIVED per ADR-0099 (owner ruling 2026-11-30; betaEngagements empty — waived, not claimed)
- [x] Documentation complete
- [x] No known critical bugs (0 beta bugs; all beta-window governance tickets done)

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — consulting)
- **Current Phase**: production
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-11-30
- **Last Reviewer**: pm
