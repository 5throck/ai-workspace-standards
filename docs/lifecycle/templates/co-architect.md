# co-architect — Template Lifecycle

## Created

2026-11-01

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-11-01 | - | beta | Initial creation — architecture-firm collaboration variant, promoted from `Projects/co-architect` (L3) to a beta template by `scripts/l3-to-variant-pipeline.ts` (hub-and-spoke Phase 1 Batch E⑤, spec `2026-11-01-hub-consolidation-design` §6.3); promotion hold released on user ratification 2026-10-31/2026-11-01 (lifecycle record created 2026-12-08) | pm |

## Summary

Architecture-firm collaboration variant. Five teams (design, research, project coordination, engineering, platform engineering) cover UI/UX and service design, sketching and 3D modelling, ZWCAD drafting, structural/MEP review, bylaw research, and project coordination, with ZWCAD/SketchUp CAD skills and six named workflows (market-research, design-exploration, project-acquisition, design-delivery, permit-compliance, interior-execution). Jurisdiction content attaches through country profiles under `docs/countries/` (KR supported). Platform engineering inherits the common `automation-engineer` agent (L1 common layer), so `teams[].members` is not a subset of `agents[]`.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema (status beta, version 0.1.0)
- [x] Variant Readiness Gate: READY — 0 errors, 1 warning (`country_config.default` is unset, the policy default) (verified 2026-12-08)
- [x] All 23 agents present (analyst, architect, bylaw-expert, content-writer, design-lead, design-storyteller, drafting-architect, interior-designer, mep-engineer, ms365-expert, pm, project-coordinator, prototype-engineer, service-designer, sketchup-modeler, storyteller, structural-engineer, technical-writer, typography-expert, ux-researcher, visual-designer, visualization-expert, zwcad-drafter)
- [x] All 5 CAD skills present (cad-server-manager, cad-space-recognition, cad-svg-preview, generate-room-elevation, zwcad-ai-drawing)
- [x] Every agent and skill `file` path resolves on disk (verified 2026-12-08)
- [x] PROMOTION_CHECKLIST states Current Status: beta with the promotion criteria honestly Pending
- [x] Six named workflows and five team definitions documented in variant.json
- [ ] Real engagements — unverified: `variant.json` `lifecycle.betaEngagements` is empty and no engagement record exists
- [ ] Stable promotion pending — beta since 2026-11-01

### Production Phase

- [ ] All review phase criteria met
- [ ] Successfully tested in real scenario
- [ ] Documentation complete
- [ ] No known critical bugs

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — architecture-firm collaboration)
- **Current Phase**: review (variant.json status: beta)
- **Version**: 0.1.0
- **Owner**: pm
- **Last Updated**: 2026-12-08
- **Last Reviewer**: pm
