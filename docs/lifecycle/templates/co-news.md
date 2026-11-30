# co-news — Template Lifecycle

## Created

2026-08-10

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-10 | - | review | Initial creation — business/finance journalism variant | pm |
| 2026-09-10 | review | review | Lifecycle record created (retroactive) | lifecycle-manager |
| 2026-11-30 | review | production | beta → stable promotion per ADR-0099 — owner ruling 2026-11-30, PM-approved; 3.7 months in beta; machine floor 2 engagements / 2 months; engagement and beta-duration criteria explicitly WAIVED, not claimed (betaEngagements empty) | pm |

## Summary

Business/finance journalism variant for economics reporters covering listed companies. Synthesizes regulator financial disclosures (DART via the k-dart skill) and commercial-law research (k-law) under the KR country profile into fact-checked articles with financial infographics, for readers including listed-company IR staff, CFOs/executives, and PE/VC/bank finance professionals.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema
- [x] All 8 newsroom agents present (fact-checker, financial-analyst, i18n-specialist, legal-researcher, pm, reporter, style-editor, visual-editor)
- [x] All 6 journalism skills present (ai-tell-reduction, financial-infographic-svg, financial-journalism-style, financial-narrative-brief, source-verification-ledger, style-lint-checklist)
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

- **Type**: Template (L2 Variant — journalism)
- **Current Phase**: production
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-11-30
- **Last Reviewer**: pm
