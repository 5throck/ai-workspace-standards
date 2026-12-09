# Design: fleet L2→L1 backport pass (2026-12-09)

User instruction: run the fleet L2→L1 backport pass and land it via `/sync`.
Source of truth for scope: the read-only backport inventory (project-evolved
assets ahead of their variant template). This pass copies vetted project assets
into the matching `templates/co-*` variant, adapts only template-specific
surfaces, and registers each asset in the variant's lifecycle/registry surfaces.

## R1 — Backport set (project → template)

| Item | From → To | Content |
|------|-----------|---------|
| co-learning agents ×4 | `Projects/co-learning/agents/{content-steward,education-planner,program-operations,reporting-analyst}.md` → `templates/co-learning/agents/` | content/planning/operations/reporting roster; registered in `variant.json` agents[] + agent_manifest notes; agent lifecycle records added |
| co-learning skills ×3 | `Projects/co-learning/skills/{cms-operations,education-planning,lms-operations}/` → `templates/co-learning/skills/` | new variant-exclusive process skills; SKILLS.md rows, root Variant-Exclusive catalog rows, variant.json skills[] + skill_manifest, generated lifecycle records, 5 platform mirrors |
| co-abap skill | `Projects/co-abap/skills/fiori-rap-dev/` → `templates/co-abap/skills/` | Fiori/UI5 + RAP development skill; SKILLS.md row, catalog row, variant.json skills[] + skill_manifest, generated lifecycle record, 5 platform mirrors |
| co-work procedure | `Projects/co-work/procedures/deck-source-verification/` → `templates/co-work/procedures/` | deck source-verification procedure (README + schema.yaml); `source_verification_report` output type added to `_output-types.yaml` |
| co-safety skill engines | `Projects/co-safety/skills/{fall-hazard-assessor,ghs-classifier,gmp-qrm,msds-parser}/…` → matching `templates/co-safety/skills/<skill>/` | delivery-defect repair: the skills shipped their SKILL.md but not their executable engine / rule files. Added `fall-hazard-assessor.ts`, `ghs-classifier.ts`, `gmp-qrm/fmea-scoring.ts`, `msds-parser/rules/lotte_chemical.yaml`. SKILL.md unchanged (skills are `mirror: false`, so no platform mirror). |
| co-deck ADR-0002 gate-1 fix | `Projects/co-deck/scripts/co-deck/{download-videos.ts,lib/video-identity.ts}` + `tests/download-videos.test.ts` → `templates/co-deck/scripts/co-deck/` | download-videos 1.2.0 → 1.3.0 (id-matched / fail-closed / oEmbed identity), new `lib/video-identity.ts` 1.0.0, test 1.1.0 → 1.2.0; SCRIPTS.md rows updated |

## R2 — Deliberate exclusions / deviations

- **co-consult `tender-feasibility-review` REJECTED**: the project skill is
  `status: deprecated` (v1.0.1) and explicitly superseded by
  `investment-feasibility-review` (v2.0.0), which the co-consult template already
  ships. Porting a deprecated, empty-trigger skill into a template would seed new
  scaffolds with dead weight; skipped and reported instead.
- **co-safety `k-*` manifest entries NOT ported** — blocked by WS-03 / ticket
  T-20261209-011.
- **co-price / co-architect product code NOT ported** — the templates lack `src/`.
- **co-safety engine-verification nuance**: none of the three SKILL.md files name
  their `.ts` engine in prose. The project README explicitly documents each `.ts`
  as the shipped executable engine of its skill ("Three domain skills ship
  executable TypeScript: `gmp-qrm/fmea-scoring.ts`, `ghs-classifier/ghs-classifier.ts`,
  `fall-hazard-assessor/fall-hazard-assessor.ts`"), and `msds-parser/SKILL.md`
  references `rules/<supplier>.yaml` directly. All four files are attributable to
  their skill, so all four are ported; the SKILL.md-doesn't-name-it gap is reported
  as a finding for the co-safety project owner.
- **Template-surface adaptations** (not byte-verbatim): the three co-learning
  SKILL.md plus fiori-rap-dev were given the repo's canonical variant-skill
  sections (`## Output Format`, `## Related Skills`; fiori-rap-dev also
  `## Context`/`## When to Use`/`## Execution Steps`) because the project copies
  used `## Output` or a numbered layout. L0-internal references (DEC/ADR ids,
  `docs/designs/*` paths) were stripped from the copied agent lifecycle records
  and from co-learning skill `prerequisites`. Two Korean fragments in the co-work
  procedure README were translated to English (language policy) — the procedure's
  meaning is preserved.

## R3 — Verification

`bun scripts/validate-templates.ts` 0 errors; `bun scripts/audit.ts` all pass;
`bun scripts/typecheck.ts` 0 errors. Skill graph regenerated
(`docs/skill-graph.json`).
