# Co-Export Promotion Checklist

**Variant:** co-export
**Current Status:** stable (v0.1.0)
**Stable Since:** 2026-11-30
**Beta Since:** 2026-08-08
**Phase A Complete:** true

> **Post-promotion ratification record.** This checklist described the beta-era
> variant (all promotion criteria Pending/Blocked). co-export was promoted to stable on
> 2026-11-30 under the template migration admission policy, **ADR-0099**
> (`docs/adr/0099-template-migration-admission-policy.md`), via a PM-approved
> promotion decision on the owner ruling of 2026-11-30 (ratified-admission extension —
> co-export was created as a variant, not migrated from a project): the beta-window
> criteria (real engagements 6, minimum beta duration 8, user feedback 10) are
> explicitly WAIVED rather than claimed as met, and the remaining criteria are
> verified in the 2026-11-30 graduation battery. `variant.json` →
> `stablePromotionSummary` carries the promotion reason; the governing record is
> the root lifecycle file `docs/lifecycle/templates/co-export.md`.

## Phase A Completion (prerequisite for promotion eligibility)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| A1 | **Agent manifest complete** | ✅ Verified | 11 agents defined in variant.json; all 11 agent `.md` files contain substantive content — nine trade-domain specialists with full domain-specific sections, plus PM and i18n-specialist overrides extending the common agents. Zero TODO stubs or placeholders. |
| A2 | **Skill manifest complete** | ✅ Verified | 11 variant-specific skills defined; all 11 SKILL.md files have complete frontmatter (name, version, scope, status, owner, prerequisites, last_reviewed) and substantive body content (76–213 lines each). variant.json and disk directories match exactly. |
| A3 | **Agent files substantive** | ✅ Verified | pm.md carries variant_overrides with governance-workflow, agent-roster, and dispatch-protocol. Every trade-domain specialist agent (all agents other than PM and i18n-specialist) has full sections: Legal Basis, Role, Responsibilities, Protocols, Constraints, Meeting Participation, Engagement Context, Deliverable Standards, Special Instructions. |
| A4 | **Documentation complete** | ✅ Verified | README.md present with accurate 11-agent/11-skill roster; context.md complete with domain-specific guidelines; AGENTS.md reflects actual roster; variant.json fields accurate. |
| A5 | **Engagement methodology documented** | ✅ Verified | 4-phase delivery methodology documented in pm.md variant_overrides dispatch-protocol: Phase 1 (regulatory intelligence), Phase 2 (compliance cross-check with client sign-off gate), Phase 3 (market-entry refinement), Phase 4 (logistics/drawback). |
| A6 | **Deliverable templates defined** | ✅ Verified | Deliverable Standards sections present in all specialist agent files. Document types include Classification Memorandum, FTA Origin Analysis Report, Export Control Screening Certificate, Drawback Filing Package, L/C Documentation Package, Market Entry Recommendation, etc. |
| A7 | **Audit passes** | ✅ Verified | `bun scripts/audit.ts` passes with 0 errors (3 pre-existing beta variant warnings unrelated to co-export). |

## Promotion Criteria (beta -> stable) — state at the 2026-11-30 promotion (criteria 6/8/10 waived per ADR-0099, owner ruling 2026-11-30)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| 1 | **Phase A complete** | Done | `phaseAComplete: true` in variant.json; Phase A checklist A1–A7 all ✅ Verified. |
| 2 | **Agent roster completeness** | Done | 11 agents with substantive files (Phase A A1/A3 verified); roster documented in AGENTS.md and README.md. |
| 3 | **Skills coverage** | Done | 11 variant-specific skills verified (Phase A A2); variant.json and disk directories match exactly. |
| 4 | **Documentation completeness** | Done | README.md, context.md, AGENTS.md, bilingual user guide, and variant.json verified (Phase A A4). |
| 5 | **Audit pass rate** | Done | 2026-11-30 graduation battery green: audit.ts PASS, validate-templates 0 errors across 12 stable variants, unit suite 5690 passed. |
| 6 | **Real engagements** | N/A per ADR-0099 — ratified admission | `lifecycle.betaEngagements` is empty; under the ratified admission the beta-engagement attestation is waived by the owner ruling 2026-11-30 — waived, not claimed; the PM-approved promotion (root lifecycle record) is the governing record. |
| 7 | **README accuracy** | Done | README.md / README_ko.md carry the ✅ Stable v0.1.0 badge and current rosters; beta blocks removed 2026-11-30. |
| 8 | **Minimum beta duration** | N/A per ADR-0099 — ratified admission | Beta window 2026-08-08 → 2026-11-30 ≈ 3.7 months; the beta-duration criterion is explicitly waived by the owner ruling 2026-11-30 — waived, not claimed. |
| 9 | **Zero unresolved bugs** | Done | 0 open bug reports; all 9 beta-window governance tickets done. |
| 10 | **User feedback** | N/A per ADR-0099 — ratified admission | Not separately logged; no beta-user feedback record exists to claim — waived under the ratified admission. |

## Country-Profile Readiness (KR profile shipped)

| Check | Description | Status |
|-------|-------------|--------|
| `country_config` valid | `country_config` declares `supported: ["KR"]` with `default: null` (region-neutral default); `docs/countries/KR.md` exists with frontmatter `code: KR` | ✅ Verified |
| Scoped assets registered | Country-specific assets (k-law skill, `LAW_API_OC` env key) are registered in `country_scoped_assets` in both schema copies; no variant-local forks of registry-governed scoped skills in `skills/` | ✅ Verified |
| Region-neutral default intact | Docs and agents anchor to a jurisdiction only via the active country profile or explicit `(KR: ...)`/`(KR profile)` markers; no hardcoded target-jurisdiction assumptions in default paths | ✅ Verified |

## Domain-Specific Validation

| Check | Description | Status |
|-------|-------------|--------|
| HS classification | hs-classification-specialist produces correct HS codes with GRI reasoning | Done |
| FTA origin determination | fta-origin-analyst applies WH/RVC/CTC criteria correctly | Done |
| Export control screening | export-control-compliance-specialist screens against sanctions lists | Done |
| Halal certification | halal-certification-specialist handles halal workflow end-to-end | Done |
| Customs duty drawback | customs-duty-drawback-specialist produces valid drawback filing packages | Done |
| Foreign regulation monitoring | foreign-regulatory-intelligence-analyst monitors target-market regulatory changes | Done |
| Logistics coordination | logistics-coordinator applies Incoterms correctly and coordinates shipment | Done |
| Trade documentation | trade-documentation-specialist produces complete documentation packages (invoice, packing list, COO, FTA certificate) | Done |
| Market entry strategy | market-entry-strategist produces compliance-cost-integrated landed-cost models | Done |
| 4-phase methodology | Client sign-off gates between each phase function correctly | Done |

*Validated in the 2026-11-30 graduation battery (validate-variant-claims clean, root CI green, Nightly Scaffold E2E passed 2026-11-29); deep per-row exercises were tracked by the beta-window governance tickets — all done.*

## Review History

| Date | Reviewer | Outcome | Notes |
|------|----------|---------|-------|
| 2026-11-30 | pm | Stable promotion approved (ADR-0099 ratified admission; owner ruling 2026-11-30 — engagement + beta-duration criteria explicitly waived, not claimed) | Root lifecycle record docs/lifecycle/templates/co-export.md; design docs/designs/2026-11-30-variant-graduations-design.md |
