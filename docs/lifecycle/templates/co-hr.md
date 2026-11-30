# co-hr — Template Lifecycle

## Created

2026-08-22

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-22 | - | review | Initial creation — HR & labor relations consulting variant | pm |
| 2026-09-10 | review | review | Lifecycle record created (retroactive) | lifecycle-manager |
| 2026-11-30 | review | production | beta → stable promotion per ADR-0099 — owner ruling 2026-11-30, PM-approved; 3.3 months in beta; machine floor 2 engagements / 2 months; engagement and beta-duration criteria explicitly WAIVED, not claimed (betaEngagements empty) | pm |

## Summary

HR & Labor Relations multi-agent team covering labor-law compliance via per-jurisdiction country profiles (docs/countries/), HRM/HRD consulting, org design, and change management. Uses country-profile promotion standards; roster spans compensation, labor relations, learning & development, talent acquisition, and safety & health.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema
- [x] All 13 agents present (career-succession-consultant, change-management-partner, compensation-benefits-analyst, data-analyst, i18n-specialist, labor-compliance-analyst, labor-relations-specialist, learning-development-specialist, org-design-consultant, performance-management-consultant, pm, safety-health-officer, talent-acquisition-specialist)
- [x] All 12 HR skills present (competency-modeling, hr-metrics-analysis with ISO 30414 taxonomy mapping, labor-compliance-audit, org-design-framework, etc.)
- [x] inherits_common correctly points to templates/common
- [x] Stable promotion completed 2026-11-30 per ADR-0099 (owner ruling; engagement criterion and beta-duration criterion explicitly WAIVED, not claimed — see Phase History)

### Production Phase

- [x] All review phase criteria met
- [ ] Successfully tested in real scenario — WAIVED per ADR-0099 (owner ruling 2026-11-30; betaEngagements empty — waived, not claimed)
- [x] Documentation complete
- [x] No known critical bugs (0 beta bugs; all beta-window governance tickets done)

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — HR & labor relations)
- **Current Phase**: production
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-11-30
- **Last Reviewer**: pm
