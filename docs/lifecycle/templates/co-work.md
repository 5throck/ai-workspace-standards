# co-work — Template Lifecycle

## Created

2026-05-28

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-05-28 | - | production | Initial creation — collaboration variant | pm |
| 2026-07-03 | production | production | Lifecycle record created (retroactive) | lifecycle-manager |
| 2026-09-28 | production | production | Record refreshed (T-20260927-013): ADR-0091 R3 uniform country_config declaration delivered to variant.json (commit 6551e7c7, 2026-09-27, T-20260927-002); phase unchanged | governance-ticket-runner |
| 2026-10-06 | production | production | Record refreshed (ADR-0099 ratification wave): acceptance-criteria roster/skill lists reconciled to variant.json (adds pm and i18n-specialist to the agent list; skills list corrected to the variant-specific manifest, common L1 skills noted separately); phase unchanged | pm |
| 2026-12-08 | production | production | Record reconciled: the skills bullet now reflects `variant.json` `skills[]` (svg-slide-authoring, svg-quality-gate, pptx-export, i18n-layout — the previous bullet named the common `standup-synthesizer` and omitted the three PPTX skills), the 2026-11-03 native PPTX capability is recorded, and the Version field is added; phase unchanged | pm |
| 2026-12-16 | production | production | Record reconciled for the fleet asset backport: `skills[]` now carries hwp-document-processing and office-document-processing (7 variant skills) and the claim is aligned; phase unchanged | pm |
| 2026-12-18 | production | production | T-20261218-003: `skills[]` now declares the on-disk `project-review` override (7 variant skills); script_manifest.local covers the registered deck/humanize/hwp/office scripts; phase unchanged | pm |

## Acceptance Criteria

### Production Phase

- [x] variant.json exists with valid schema
- [x] All 9 collaboration agents present (analyst, content-writer, deck-builder, i18n-specialist, ms365-expert, pm, project-coordinator, storyteller, technical-writer)
- [x] All 7 variant skills present (svg-slide-authoring, svg-quality-gate, pptx-export, i18n-layout, hwp-document-processing, office-document-processing, project-review); `api-documentation`, `documentation-writing`, and `research-analysis` are common-inherited L1 skills, not variant-specific
- [x] Native PPTX deck capability delivered 2026-11-03 (DEC-20261103-01): `deck-builder` agent plus the `svg-slide-authoring` / `svg-quality-gate` / `pptx-export` chain and the `scripts/deck/` compiler
- [x] inherits_common correctly points to templates/common
- [x] Optional agents (ms365-expert, storyteller, deck-builder) documented

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — collaboration)
- **Current Phase**: production
- **Version**: 1.3.0
- **Owner**: pm
- **Last Updated**: 2026-12-18
- **Last Reviewer**: pm
