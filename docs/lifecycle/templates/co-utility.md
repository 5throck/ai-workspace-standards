# co-utility — Template Lifecycle

## Created

2026-11-19

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-11-19 | - | beta | Initial creation — standalone utility/tool application variant, derived from the QuickDL engagement doctrine; registered as `consumption: adoption-only` (lifecycle record created 2026-12-08) | pm |

## Summary

Standalone utility/tool application variant. Multi-interface apps (web UI, desktop shell, CLI) share one core service with runtime-output isolation, locale-matrix i18n, and external-input security audits. A deliberately zero-script posture: `variant.json` declares no `script_manifest`, and runnable script paths resolve in the common layer. The variant declares `consumption: adoption-only`, so it is adopted rather than scaffolded from scratch.

## Acceptance Criteria

### Review Phase

- [x] variant.json exists with valid schema (status beta, version 0.2.0)
- [x] Variant Readiness Gate: READY — all checks passed (verified 2026-12-08)
- [x] All 6 agents present (backend, frontend, i18n-specialist, pm, qa, security)
- [x] All 1 variant skill present (post-write-check)
- [x] Every agent and skill `file` path resolves on disk (verified 2026-12-08)
- [x] Zero-script posture is intentional: no `script_manifest`, and the documented paths resolve in `templates/common/scripts/`
- [x] PROMOTION_CHECKLIST states Current Status: beta with the promotion criteria honestly Pending
- [ ] Real engagements — unverified: `variant.json` `lifecycle.betaEngagements` is empty and no engagement record exists
- [ ] Stable promotion pending — beta since 2026-11-19

### Production Phase

- [ ] All review phase criteria met
- [ ] Successfully tested in real scenario
- [ ] Documentation complete
- [ ] No known critical bugs

## Dependencies

- templates/common (L1 common layer)

## Metadata

- **Type**: Template (L2 Variant — utility/tool application)
- **Current Phase**: review (variant.json status: beta)
- **Version**: 0.2.0
- **Owner**: pm
- **Last Updated**: 2026-12-08
- **Last Reviewer**: pm
