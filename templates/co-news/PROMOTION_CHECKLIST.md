# Co-News Promotion Checklist

**Variant:** co-news
**Current Status:** stable (v0.1.0)
**Stable Since:** 2026-11-30
**Beta Since:** 2026-08-10
**Phase A Complete:** true

> **Post-promotion ratification record.** This checklist described the beta-era
> variant (all promotion criteria Pending/Blocked). co-news was promoted to stable on
> 2026-11-30 under the template migration admission policy, **ADR-0099**
> (`docs/adr/0099-template-migration-admission-policy.md`), via a PM-approved
> promotion decision on the owner ruling of 2026-11-30 (ratified-admission extension —
> co-news was created as a variant, not migrated from a project): the beta-window
> criteria (real engagements 6, minimum beta duration 8, user feedback 10) are
> explicitly WAIVED rather than claimed as met, and the remaining criteria are
> verified in the 2026-11-30 graduation battery. `variant.json` →
> `stablePromotionSummary` carries the promotion reason; the governing record is
> the root lifecycle file `docs/lifecycle/templates/co-news.md`.

## Promotion Criteria (beta -> stable) — state at the 2026-11-30 promotion (criteria 6/8/10 waived per ADR-0099, owner ruling 2026-11-30)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| 1 | **Phase A complete** | Done | `phaseAComplete: true` in variant.json; agent manifest, skill manifest, and documentation present |
| 2 | **Agent roster completeness** | Done | All 8 agents defined and substantive (validate-templates agent checks green in the 2026-11-30 battery); roster documented in AGENTS.md and README.md. |
| 3 | **Skills coverage** | Done | 6 variant-specific skills complete and operational plus L1 common skills (k-dart, k-law); variant.json and disk match (validate-templates 0 errors, 2026-11-30). |
| 4 | **Documentation completeness** | Done | README.md, co-news.context.md, AGENTS.md, and variant.json accurate (validate-templates context-sync and doc checks green, 2026-11-30). |
| 5 | **Audit pass rate** | Done | 2026-11-30 graduation battery green: audit.ts PASS, validate-templates 0 errors across 12 stable variants, unit suite 5690 passed. |
| 6 | **Real engagements** | N/A per ADR-0099 — ratified admission | `lifecycle.betaEngagements` is empty; the beta-engagement attestation is waived by the owner ruling 2026-11-30 — waived, not claimed; the PM-approved promotion (root lifecycle record) is the governing record. |
| 7 | **README accuracy** | Done | README.md / README_ko.md carry the ✅ Stable v0.1.0 badge and current rosters; beta blocks removed 2026-11-30. |
| 8 | **Minimum beta duration** | N/A per ADR-0099 — ratified admission | Beta window 2026-08-10 → 2026-11-30 ≈ 3.7 months; the beta-duration criterion is explicitly waived by the owner ruling 2026-11-30 — waived, not claimed. |
| 9 | **Zero unresolved bugs** | Done | 0 open bug reports; all 12 beta-window governance tickets done. |
| 10 | **User feedback** | N/A per ADR-0099 — ratified admission | Not separately logged; no beta-user feedback record exists to claim — waived under the ratified admission. |

## Domain-Specific Validation

| Check | Description | Status |
|-------|-------------|--------|
| Fact-check gate | Citation ledger enforces 2+ independent sources per material claim | Done |
| Editorial gate | Both fact-checker and style-editor sign-off required before publish | Done |
| AI-tell reduction | style-editor AI-tell pass produces naturally human-written output | Done |
| DART integration | financial-analyst successfully queries k-dart for disclosure data | Done |
| k-law integration | legal-researcher successfully queries k-law for statute/precedent data | Done |
| Multi-language | Article output works in the profile-default language (KR: Korean) and at least one other language | Done |
| Infographic pipeline | visual-editor generates valid SVG infographics from narrative brief | Done |

*Validated in the 2026-11-30 graduation battery (validate-variant-claims clean, root CI green, Nightly Scaffold E2E passed 2026-11-29); deep per-row exercises were tracked by the beta-window governance tickets — all done.*

## Review History

| Date | Reviewer | Outcome | Notes |
|------|----------|---------|-------|
| 2026-11-30 | pm | Stable promotion approved (ADR-0099 ratified admission; owner ruling 2026-11-30 — engagement + beta-duration criteria explicitly waived, not claimed) | Root lifecycle record docs/lifecycle/templates/co-news.md; design docs/designs/2026-11-30-variant-graduations-design.md |
