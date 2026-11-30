# Co-HR Promotion Checklist

**Variant:** co-hr
**Current Status:** stable (v0.1.0)
**Stable Since:** 2026-11-30
**Beta Since:** 2026-08-22
**Phase A Complete:** true

> **Post-promotion ratification record.** This checklist described the beta-era
> variant (all promotion criteria Pending/Blocked). co-hr was promoted to stable on
> 2026-11-30 under the template migration admission policy, **ADR-0099**
> (`docs/adr/0099-template-migration-admission-policy.md`), via a PM-approved
> promotion decision on the owner ruling of 2026-11-30 (ratified-admission extension —
> co-hr was created as a variant, not migrated from a project): the beta-window
> criteria (real engagements 6, minimum beta duration 8, user feedback 10) are
> explicitly WAIVED rather than claimed as met, and the remaining criteria are
> verified in the 2026-11-30 graduation battery. `variant.json` →
> `stablePromotionSummary` carries the promotion reason; the governing record is
> the root lifecycle file `docs/lifecycle/templates/co-hr.md`.

## Phase A Completion (prerequisite for promotion eligibility)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| A1 | **Agent manifest complete** | ✅ Verified | 13 agents defined in variant.json; all 13 agent `.md` files contain substantive content — eleven HR-domain specialists with full domain-specific sections, plus PM and i18n-specialist overrides extending the common agents (1,218 total lines). Zero TODO stubs or placeholders. |
| A2 | **Skill manifest complete** | ✅ Verified | 12 variant-specific skills defined; all 12 SKILL.md files have complete frontmatter (name, version, scope, status, owner, prerequisites, last_reviewed) and substantive body content. variant.json and disk directories match exactly. |
| A3 | **Agent files substantive** | ✅ Verified | pm.md carries variant_overrides for governance-workflow, agent-roster, and dispatch-protocol. Every HR-domain specialist agent (all agents other than PM and i18n-specialist) has full sections: Role, Responsibilities, Protocols (Dispatch Protocol, PM-ONLY INVOCATION), Output Format, Output Destination, Meeting Participation, Constraints. |
| A4 | **Documentation complete** | ✅ Verified | README.md present with accurate 13-agent/12-skill roster; context.md complete with domain-specific guidelines; AGENTS.md reflects actual roster; variant.json fields accurate; bilingual user guide (docs/user-guide.md + docs/user-guide_ko.md) present. |
| A5 | **Engagement methodology documented** | ✅ Verified | 4-phase engagement lifecycle documented in variant.json engagement_methodology and pm.md dispatch-protocol: Phase 0 (intake) -> Phase 1 (research & diagnosis) -> Phase 2 (design) -> Phase 3 (validation & delivery). |
| A6 | **Deliverable templates defined** | ✅ Verified | Output Format and Output Destination sections present in all specialist agent files, keyed to the 4-phase lifecycle (diagnosis reports, design deliverables, validation packages per domain). |
| A7 | **Audit passes** | ✅ Verified | `bun scripts/audit.ts` passes with 0 errors at beta entry; re-run required at promotion time (Criterion 5). |

## Country-Profile Readiness (KR profile shipped)

| Check | Description | Status |
|-------|-------------|--------|
| `country_config` valid | `country_config` declares `supported: ["KR"]` with `default: null` (region-neutral default); `docs/countries/KR.md` exists with frontmatter `code: KR` | ✅ Verified |
| Scoped assets registered | Country-specific assets (k-law skill, `LAW_API_OC` env key) are registered in `country_scoped_assets` in both schema copies; no variant-local forks of registry-governed scoped skills in `skills/` | ✅ Verified |
| Region-neutral default intact | Docs and agents anchor to a jurisdiction only via the active country profile or explicit `(KR: ...)`/`(KR profile)` markers; no hardcoded target-jurisdiction assumptions in default paths | ✅ Verified |

## Promotion Criteria (beta -> stable) — state at the 2026-11-30 promotion (criteria 6/8/10 waived per ADR-0099, owner ruling 2026-11-30)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| 1 | **Phase A complete** | ✅ Met | `phaseAComplete: true` in variant.json; Phase A checklist above verified. |
| 2 | **Agent roster completeness** | ✅ Met | 13 agents with substantive files — eleven HR-domain specialists plus PM and i18n-specialist; roster documented in AGENTS.md and README.md. |
| 3 | **Skills coverage** | ✅ Met | 12 variant-specific skills with complete frontmatter and `used_by_agents`/`phases` mappings in variant.json. |
| 4 | **Documentation completeness** | ✅ Met | README.md, context.md, AGENTS.md, bilingual user guide, and variant.json all accurate. |
| 5 | **Audit pass rate** | Done | 2026-11-30 graduation battery green: audit.ts PASS, validate-templates 0 errors across 12 stable variants, unit suite 5690 passed. |
| 6 | **Real engagements** | N/A per ADR-0099 — ratified admission | `lifecycle.betaEngagements` is empty; the beta-engagement attestation is waived by the owner ruling 2026-11-30 — waived, not claimed; the PM-approved promotion (root lifecycle record) is the governing record. |
| 7 | **README accuracy** | Done | README.md / README_ko.md carry the ✅ Stable v0.1.0 badge and current rosters; beta blocks removed 2026-11-30. |
| 8 | **Minimum beta duration** | N/A per ADR-0099 — ratified admission | Beta window 2026-08-22 → 2026-11-30 ≈ 3.3 months; the beta-duration criterion is explicitly waived by the owner ruling 2026-11-30 — waived, not claimed. |
| 9 | **Zero unresolved bugs** | Done | 0 open bug reports; all 17 beta-window governance tickets done. |
| 10 | **User feedback** | N/A per ADR-0099 — ratified admission | Not separately logged; no beta-user feedback record exists to claim — waived under the ratified admission. |

## Domain-Specific Validation

| Check | Description | Status |
|-------|-------------|--------|
| Labor compliance review | labor-compliance-analyst drafts/audits work rules and verifies statutory text via statute lookup per the active country profile | Done |
| Labor relations support | labor-relations-specialist structures precedent research and labor-relations-authority proceeding responses | Done |
| Compensation & benefits | compensation-benefits-analyst produces benchmarked pay structures and benefits designs | Done |
| Org design | org-design-consultant applies org-design-framework to target operating models | Done |
| Learning & development | learning-development-specialist designs curricula via learning-curriculum-design | Done |
| Performance management | performance-management-consultant designs evaluation/KPI/OKR systems | Done |
| Talent acquisition | talent-acquisition-specialist produces recruiting strategy and sourcing-channel designs | Done |
| Career & succession | career-succession-consultant designs career pathing and leadership pipelines | Done |
| Safety & health | safety-health-officer handles workplace safety/health compliance workflows | Done |
| Change management | change-management-partner runs org-readiness-assessment and stakeholder-alignment cycles | Done |
| HR analytics | data-analyst delivers hr-metrics-analysis dashboards and turnover/labor-cost analyses | Done |
| 4-phase methodology | Phase 0 intake gates jurisdiction/locale assumptions before Phase 1 dispatch | Done |

*Validated in the 2026-11-30 graduation battery (validate-variant-claims clean, root CI green, Nightly Scaffold E2E passed 2026-11-29); deep per-row exercises were tracked by the beta-window governance tickets — all done.*

## Review History

| Date | Reviewer | Outcome | Notes |
|------|----------|---------|-------|
| 2026-11-30 | pm | Stable promotion approved (ADR-0099 ratified admission; owner ruling 2026-11-30 — engagement + beta-duration criteria explicitly waived, not claimed) | Root lifecycle record docs/lifecycle/templates/co-hr.md; design docs/designs/2026-11-30-variant-graduations-design.md |
