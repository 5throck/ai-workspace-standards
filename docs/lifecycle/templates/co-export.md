# co-export — Template Lifecycle

## Created

2026-08-09

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-09 | - | beta | Initial creation — import/export trade consulting variant | pm |
| 2026-11-30 | review | production | beta → stable promotion per ADR-0099 — owner ruling 2026-11-30, PM-approved; 3.7 months in beta; machine floor 2 engagements / 2 months; engagement and beta-duration criteria explicitly WAIVED, not claimed (betaEngagements empty) | pm |

## Acceptance Criteria

### Beta Phase

- [x] variant.json exists with valid schema
- [x] All 11 export agents present (customs-duty-drawback-specialist, export-control-compliance-specialist, foreign-regulatory-intelligence-analyst, fta-origin-analyst, halal-certification-specialist, hs-classification-specialist, i18n-specialist, logistics-coordinator, market-entry-strategist, pm, trade-documentation-specialist)
- [x] All 11 domain export skills present (customs-duty-drawback-workflow, export-control-screening, foreign-regulation-monitoring, fta-origin-determination, halal-certification-workflow, hs-classification-workflow, landed-cost-calculation, logistics-coordination, market-entry-strategy, roo-qualification-worksheet, trade-documentation-checklist), plus 2 inherited platform/common skills available under `.claude/skills/`, `.gemini/skills/` (gateguard, sync) — not domain-specific export skills
- [x] inherits_common correctly points to templates/common
- [x] Engagement methodology and deliverable template documented in variant.json
- [ ] Stable promotion criteria met (beta age, engagements, bugs)

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — consulting)
- **Current Phase**: beta
- **Owner**: pm
- **Last Updated**: 2026-10-06
- **Last Reviewer**: pm
