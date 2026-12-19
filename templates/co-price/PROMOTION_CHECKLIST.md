# co-price Promotion Checklist

**Variant:** co-price
**Current Status:** beta
**Beta Since:** 2026-08-25 (project converted to a template 2026-08-28, PR #723)
**Version:** 4.1.0

> **Authored snapshot — machine state is `variant.json`.** This checklist records
> the promotion review at its time; the authoritative status/version state lives
> in `variant.json` (`status: beta`). Nothing here promotes the variant. The
> beta-to-stable decision is a separate owner ruling under ADR-0099
> (`docs/adr/0099-template-migration-admission-policy.md`); until it is issued
> every criterion below stays Pending and never reads as met.

## Promotion Criteria (beta → stable)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| 1 | **Phase A complete** | Pending | `variant.json` → `agents[]` registers the 16-agent roster and `skills[]` registers 22 skills; documentation set present (README, README_ko, AGENTS.md, HERMES.md, user-guide, phase-definitions, context). The Variant Readiness Gate is READY for the template (0 errors, 1 warning: `country_config.default` unset, the policy default) — run `bun scripts/validate-variant-readiness.ts --dir templates/co-price`. |
| 2 | **Agent roster completeness** | Pending | 16 agents defined with substantive content across five groups (engineering, audit, strategy, market intelligence, UX/security); the `i18n-specialist` entry is the common extends-stub. Re-verify per-agent lifecycle records under `docs/lifecycle/agents/` before promotion. |
| 3 | **Skills coverage** | Pending | 22 variant-specific skills registered in `variant.json` `skills[]` and mirrored in `skill_manifest.variant_specific`; every `SKILL.md` resolves on disk. |
| 4 | **Documentation completeness** | Pending | README.md, README_ko.md, docs/co-price.context.md, docs/user-guide.md, docs/user-guide_ko.md, docs/phase-definitions.md, and AGENTS.md present. |
| 5 | **Audit pass rate** | Pending | `bun scripts/audit.ts` passes with 0 errors; `bun scripts/validate-variant-claims.ts --template co-price` reports 0 findings. |
| 6 | **Real engagements** | Pending | `variant.json` → `lifecycle.betaEngagements` is empty; no end-to-end engagement record exists. |
| 7 | **README accuracy** | Pending | README and README_ko reflect the current capability set and roster; re-check at promotion time. |
| 8 | **Minimum beta duration** | Pending | 3 months in beta status (beta since 2026-08-25). |
| 9 | **Zero unresolved bugs** | Pending | 0 open bug reports at promotion time. |
| 10 | **User feedback** | Pending | Positive feedback from beta users; no critical complaints. |
| 11 | **AI governance & IT audit readiness (R13)** | Pending | `docs/ai-governance/assessment.json` resolves all 7 legal domains + 4 IT-audit controls; R13 PASS in the recorded readiness report. |

## Domain-Specific Validation

| Check | Description | Status |
|-------|-------------|--------|
| Pricing analytics chain | `van-westendorp-psm`, `gabor-granger`, `price-waterfall-analysis`, `cost-shock-analysis`, and `trade-promotion-roi` are registered and resolve on disk | Present |
| Financial model chain | `double-entry-reconciliation`, `financial-statement-prep`, `sheet-model`, `excel-export`, and `pdf-export` are registered and resolve on disk | Present |
| Engagement procedure pipeline | Seven procedures under `procedures/` (engagement-review, engine-implementation, pricing-analysis, pricing-security-bootstrap, pricing-security-closeout, release-assurance, scenario-modeling) with `process/stages.yaml`, `decisions/gates.yaml`, and `governance/raci.yaml` | Present |
| Governance owner validity | Every `owner_agent` / `decider_agent` / `accountable` / `responsible` in the process, gate, and RACI files resolves to a roster agent (`validate-variant-claims.ts` check e) | Passing |
| KR country profile | `docs/countries/ACTIVE.md` seed and `country_config` (`supported: ["KR"]`, `default: null`) present | Present |

## Review History

| Date | Reviewer | Outcome | Notes |
|------|----------|---------|-------|
| 2026-09-28 | governance-ticket-runner | Beta retained | Four-layer KR region-profile backport (T-20260927-009); root lifecycle record `docs/lifecycle/templates/co-price.md` refreshed, phase unchanged |
| 2026-12-08 | pm | Beta retained; checklist re-authored | Checklist rewritten to the ratified beta shape (Current Status, criterion/evidence table, Domain-Specific Validation, Review History) and the readiness gate repointed from `Projects/co-price` to `templates/co-price`; `cost-shock-analysis` added to `skill_manifest.variant_specific` (22/22). No promotion claimed. |
