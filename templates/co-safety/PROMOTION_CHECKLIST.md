# co-safety Promotion Checklist

> **Authored snapshot — machine state is variant.json.** This checklist records
> the promotion review at its time; the authoritative status/phase state lives
> in `variant.json` (the Phase A flag is cross-checked by
> `scripts/validate-variant-claims.ts` check u — U-20261028-022).

**Variant:** co-safety
**Current Status:** stable (v0.1.0)
**Stable Since:** 2026-11-30
**Beta Since:** 2026-06-04
**Phase A Complete:** true

> **Post-promotion ratification record.** This checklist described the beta-era
> variant (all promotion criteria Pending/Blocked). co-safety was promoted to stable on
> 2026-11-30 under the template migration admission policy, **ADR-0099**
> (`docs/adr/0099-template-migration-admission-policy.md`), via a PM-approved
> promotion decision on the owner ruling of 2026-11-30 (ratified-admission extension —
> co-safety was created as a variant, not migrated from a project): the beta-window
> criteria (real engagements 6, minimum beta duration 8, user feedback 10) are
> explicitly WAIVED rather than claimed as met, and the remaining criteria are
> verified in the 2026-11-30 graduation battery. `variant.json` →
> `stablePromotionSummary` carries the promotion reason; the governing record is
> the root lifecycle file `docs/lifecycle/templates/co-safety.md`.

## Promotion Criteria (beta -> stable) — state at the 2026-11-30 promotion (criteria 6/8/10 waived per ADR-0099, owner ruling 2026-11-30)

| # | Criterion | Status | Evidence / Notes |
|---|-----------|--------|-----------------|
| 1 | **Phase A complete** | Complete | `phaseAComplete` in variant.json; agent manifest registers 4 top-level roster entries (40 agent definition files ship in total, incl. the nested `_shared/` and `domains/` trees per `agents/README.md` manifest-scope note); skill manifest (61), documentation present. |
| 2 | **Agent roster completeness** | Done | All 40 agent definition files present and substantive — checkAgentQualityRecursive (tier scalar + ≥40-line bodies) green in the 2026-11-30 battery after the two `examples` frontmatter gaps were closed; the two governance-manager agents bumped to 1.1.2/1.1.3. |
| 3 | **Skills coverage** | Done | 60 skills registered in `skills[]`; the `skill_manifest.variant_specific` core workflow set gained its platform mirrors in the 2026-11-30 battery (WS-03 clean); variant.json manifest checks green. |
| 4 | **Documentation completeness** | Done | README.md / README_ko.md carry the ✅ Stable v0.1.0 badge (beta blocks removed 2026-11-30); AGENTS.md and variant.json verified by the 2026-11-30 battery. |
| 5 | **Audit pass rate** | Done | 2026-11-30 graduation battery green: audit.ts PASS, validate-templates 0 errors across 12 stable variants, unit suite 5690 passed. |
| 6 | **Real engagements** | N/A per ADR-0099 — ratified admission | `lifecycle.betaEngagements` is empty; the beta-engagement attestation is waived by the owner ruling 2026-11-30 — waived, not claimed; the PM-approved promotion (root lifecycle record) is the governing record. |
| 7 | **README accuracy** | Done | README.md / README_ko.md stable badges and rosters verified 2026-11-30 (verify-readme-sync green). |
| 8 | **Minimum beta duration** | N/A per ADR-0099 — ratified admission | Template-era beta window 2026-08-26 → 2026-11-30 ≈ 3.2 months (L3-era history to 2026-06-04); the beta-duration criterion is explicitly waived by the owner ruling 2026-11-30 — waived, not claimed. |
| 9 | **Zero unresolved bugs** | Done | 0 open bug reports; all 22 beta-window governance tickets done. |
| 10 | **User feedback** | N/A per ADR-0099 — ratified admission | Not separately logged; no beta-user feedback record exists to claim — waived under the ratified admission. |

*Validated in the 2026-11-30 graduation battery (validate-variant-claims clean, root CI green, Nightly Scaffold E2E passed 2026-11-29); deep per-row exercises were tracked by the beta-window governance tickets — all done.*

## Review History

| Date | Reviewer | Outcome | Notes |
|------|----------|---------|-------|
| 2026-11-30 | pm | Stable promotion approved (ADR-0099 ratified admission; owner ruling 2026-11-30 — engagement + beta-duration criteria explicitly waived, not claimed) | Root lifecycle record docs/lifecycle/templates/co-safety.md; design docs/designs/2026-11-30-variant-graduations-design.md |
