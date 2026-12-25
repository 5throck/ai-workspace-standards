# SKILLS.md — Skill Lifecycle Registry

Curated registry for the co-consult variant-exclusive skills (T-20260924-009). One row per variant-exclusive skill directory; values come from each skill's SKILL.md frontmatter. The auto-generated index this file replaces was produced by verify-skills.ts — converting this file to a curated registry opts the variant out of legacy-index regeneration.

## Registry

| skill | version | status | owner | last_reviewed | removal-date | notes |
|-------|---------|--------|-------|---------------|--------------|-------|
| `change-impact-assessment` | 1.0.0 | active | change-management-partner | 2026-06-13 | — | co-consult only — change-impact mapping for the Change Management Partner |
| `company-intelligence` | 1.1.1 | active | pm | 2026-12-18 | — | co-consult only — company and corporate-group intelligence gathering with search-engine evidence discipline and citation verification |
| `industry-research-pack` | 1.1.1 | active | pm | 2026-12-18 | — | co-consult only — source-laddered industry research pack with search-engine evidence acquisition, conflict/coverage records, 1-source-1-doc skeleton, cross-validation + warning marks, verify-user-hypotheses |
| `competitive-intelligence` | 1.1.1 | active | strategy-analyst | 2026-12-18 | — | co-consult only — evidence-based market and competitive analysis, considered-source ledger, regional sizing and confidence register |
| `consulting-report-writing` | 1.0.1 | active | communications-lead | 2026-10-08 | — | co-consult only — consulting-style report writing |
| `executive-presentation` | 1.0.1 | active | communications-lead | 2026-10-08 | — | co-consult only — C-level strategy presentation design |
| `investment-feasibility-review` | 2.3.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only — project original v2.2.1 (8-step method: scope lock, location-keyed comparables, deal structures, search-verified risk screening, scenario model with breakeven/sensitivity, gated report); carries the project text, not the earlier 1.0.0 condensation; v2.2.2 adds the cached-value provenance reporting clause; v2.3.0 adds reproducibility, simulation and decision-governance checks |
| `financial-modeling` | 1.0.1 | active | strategy-analyst | 2026-08-26 | — | co-consult only — business-case financial modeling |
| `financial-statement-analysis` | 1.3.2 | active | data-analyst | 2026-12-25 | — | co-consult only — financial statement analysis pipeline |
| `insight-synthesis` | 1.0.1 | active | strategy-analyst | 2026-10-08 | — | co-consult only — multi-specialist insight integration |
| `mece-logic-auditor` | 1.0.0 | active | strategy-analyst | 2026-08-06 | — | co-consult only — MECE issue-tree auditing and strategic reasoning |
| `narrative-framework` | 1.0.0 | active | communications-lead | 2026-06-13 | — | co-consult only — narrative construction frameworks |
| `org-readiness-assessment` | 1.0.1 | active | change-management-partner | 2026-10-08 | — | co-consult only — organizational change-capacity diagnosis |
| `project-delivery` | 1.0.0 | active | delivery-manager | 2026-06-13 | — | co-consult only — engagement delivery planning and management |
| `sample-driven-report-writing` | 1.1.0 | active | communications-lead | 2026-11-06 | — | co-consult only — structure extraction from deliverable samples |
| `solution-design` | 1.0.0 | active | solutions-architect | 2026-06-13 | — | co-consult only — requirements-to-architecture solution design |
| `stakeholder-alignment` | 1.0.1 | active | change-management-partner | 2026-10-08 | — | co-consult only — stakeholder mapping and resistance management |
| `stakeholder-review-management` | 1.0.0 | active | delivery-manager | 2026-06-13 | — | co-consult only — stakeholder review-cycle management |
| `technical-feasibility` | 1.0.0 | active | solutions-architect | 2026-06-13 | — | co-consult only — technical feasibility evaluation |
| `site-selection` | 1.0.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only — optimal site and location selection across seven site types (six-stage funnel, 76-criteria weighted matrix, sensitivity, shortlist) |
| `gtm-strategy` | 1.0.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only — evidence-backed go-to-market strategy for B2B/B2C products and services (ICP, positioning, pricing, channel, launch, GTM metrics) |

## Usage

Skills are invoked by the PM orchestrator or by individual agents using the trigger phrases defined in each SKILL.md file. Fleet-common skills (handbook, handbook-sync-audit, the lifecycle managers, sync, translate, and the rest of the common contract) are not listed here — they resolve from templates/common/skills/ at scaffold time.
