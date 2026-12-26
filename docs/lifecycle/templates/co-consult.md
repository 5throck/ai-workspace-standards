# co-consult — Template Lifecycle

## Created

2026-06-03

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-06-03 | - | production | Initial creation — consulting variant | pm |
| 2026-07-03 | production | production | Lifecycle record created (retroactive) | lifecycle-manager |
| 2026-10-05 | production | production | Stable admission ratified per ADR-0099 (migration fast-track); criteria 6/8/10 waived, remainder verified in the 2026-10-05 scoped review — see PROMOTION_CHECKLIST.md Review History | pm |
| 2026-12-08 | production | production | Record reconciled: Version field added (1.1.0) for cross-record comparability; phase unchanged | pm |
| 2026-12-14 | production | production | Skill content refresh: `investment-feasibility-review` 1.0.0 → 2.2.1 — the template now carries the co-consult project original (8-step method) instead of the condensed 6-step adaptation; single maintenance point, no agent or variant-contract change | pm |
| 2026-12-15 | production | production | Skill content update: `investment-feasibility-review` 2.2.1 → 2.2.2 — step 6 now requires reporting the openpyxl XML cached-value fallback and the figures it left unverified (accepted risk not reversed) | pm |
| 2026-12-17 | production | production | Skill content update: `investment-feasibility-review` 2.2.2 → 2.3.0 — reproducibility, simulation and decision-governance checks | pm |
| 2026-12-18 | production | production | Fleet backport from Projects/co-consult: added `gtm-strategy` and `site-selection` 1.0.0 (owner strategy-analyst), `strategy-analyst` 1.2.0 → 1.4.0 (`required_skills` adds both skills), `investment-feasibility-review` 2.3.0; skills 19 → 21 | pm |

## Acceptance Criteria

### Production Phase

- [x] variant.json exists with valid schema
- [x] All 12 agents present (change-management-partner, communications-lead, data-analyst, delivery-manager, i18n-specialist, industry-expert, pm, sme, solutions-architect, strategy-analyst, technology-specialist, workstream-lead)
- [x] All 20 skills present
- [x] inherits_common correctly points to templates/common
- [x] Agent manifest with dispatch notes documented

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — consulting)
- **Current Phase**: production
- **Version**: 1.1.0
- **Owner**: pm
- **Last Updated**: 2026-12-18
- **Last Reviewer**: pm
