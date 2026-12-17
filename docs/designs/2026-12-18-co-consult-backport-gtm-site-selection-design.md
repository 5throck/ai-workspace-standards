# co-consult Fleet Backport: GTM Strategy, Site Selection, and Feasibility Update

- **Spec ID**: `2026-12-18-co-consult-backport-gtm-site-selection-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Scope**: L2 `templates/co-consult/` skills, agent, lifecycle records, registries, platform mirrors, glossary, and generated skill graph; root skill registry, template lifecycle record, promotion checklist count, and test pin
- **Source project**: `Projects/co-consult` (main at `6d01e5aa9`)
- **Source commits**: #181 `d83c843`, #182 `acc56ba`, #183 `22e78f8`, #184 `f1801cc`, #185 `74a88d0`
- **Related**: `docs/designs/2026-11-28-origin-l2-drift-design.md`, ADR-0031 (backport adjudication), ADR-0060 (skill graph), DEC-20261217-01, DEC-20261217-02

## Problem

The co-consult project accumulated reusable L2 work that had not reached its
template: two new variant-exclusive skills owned by `strategy-analyst`
(`gtm-strategy` v1.0.0 and `site-selection` v1.0.0), an updated
`investment-feasibility-review` (2.2.2 -> 2.3.0), an updated `strategy-analyst`
agent (1.2.0 -> 1.4.0) with the new skills in `required_skills`, a shared
`docs/terms-ko.json` glossary used by the new skills, and matching lifecycle
records. `templates/co-consult` still carried 19 skills and did not contain the
new skill directories or glossary, so new projects scaffolded from the variant
would miss them.

The owner explicitly requested the co-consult project backport including
`gtm-strategy` (`strategy-analyst`) and `site-selection` (`strategy-analyst`).

## Inventory and Verdicts

| Candidate | Source | Verdict | Target |
|---|---|---|---|
| `skills/gtm-strategy/**` (SKILL.md + 5 references) | #182 `acc56ba` | Promote to variant (L2) | `templates/co-consult/skills/gtm-strategy/` + five platform mirrors |
| `skills/site-selection/**` (SKILL.md + 10 references) | #183 `22e78f8` | Promote to variant (L2) | `templates/co-consult/skills/site-selection/` + five platform mirrors |
| `skills/investment-feasibility-review/SKILL.md` 2.3.0 | #181 `d83c843` | Promote to variant (L2) | `templates/co-consult/skills/investment-feasibility-review/SKILL.md` + mirrors |
| `agents/strategy-analyst.md` v1.4.0 | #182/#183 | Promote to variant (L2) | `templates/co-consult/agents/strategy-analyst.md`, lifecycle agent record |
| `docs/terms-ko.json` (gtm_terms + site_selection_terms categories) | #182/#183/#185 | Promote to variant (L2) | `templates/co-consult/docs/terms-ko.json` |
| `docs/co-consult.context.md` | project copy | Keep project (project context is older than template; only Domain Rule 10 consumer list updated in template) | no wholesale copy |
| `docs/designs/2026-12-17-*.md`, `docs/decisions/DEC-20261217-*.md`, `docs/specs/**` | project governance | Keep project; design record summarized here | root spec registry entry for this backport |
| `docs/evidence/ledger.md`, `docs/VERSION_MANIFEST.md`, `docs/skill-graph.*`, `CHANGELOG.md`, `memory/**` | project generated/state | Keep project / regenerate here | limited to root and template generated outputs |
| project `README*`, `AGENTS.md`, `PROMOTION_CHECKLIST.md` | existing template/project | Template `PROMOTION_CHECKLIST.md` count updated 19 -> 21; project identity remains untouched | template only |

## Decision

1. Copy the three canonical skill sources (`gtm-strategy`, `site-selection`, updated
   `investment-feasibility-review`) and the shared glossary into
   `templates/co-consult/`; update `strategy-analyst.md` to v1.4.0 with both new
   skills in `required_skills`.
2. Update `templates/co-consult/variant.json` `skills[]` (19 -> 21) and
   `skill_manifest.variant_specific[]` with both skills (`used_by_agents:
   ["strategy-analyst"]`, phases `[1, 3]`, `platform_parity: required`). Keep the
   variant version at 1.1.0; no template release bump.
3. Regenerate platform mirrors with `bun scripts/sync-skills.ts --dir
   templates/co-consult` (`.claude`, `.gemini`, `.agents`, `.codex`, `.hermes`)
   and generated lifecycle records with
   `bun scripts/generate-skill-lifecycle-records.ts --write`.
4. Converge curated registries with `bun scripts/sync-skill-registries.ts`
   (root `skills/SKILLS.md` variant-exclusive catalog and
   `templates/co-consult/skills/SKILLS.md`), then restore descriptive notes on
   the new rows.
5. Update `templates/co-consult/PROMOTION_CHECKLIST.md` counts, the template
   lifecycle record, the `variant-skills-registry` count pin (19 -> 21), template
   context Domain Rule 10 glossary consumers, and regenerate the root and
   co-consult skill graphs.

## Verification

- `bun scripts/sync-skill-registries.ts --check`
- `bun scripts/generate-skill-lifecycle-records.ts --check`
- `bun scripts/validate-skills.ts`, `bun scripts/validate-templates.ts`, `bun scripts/audit.ts`
- `bun scripts/validate-variant-claims.ts --template co-consult`, `bun scripts/validate-variant-readiness.ts --variant co-consult`
- `bun scripts/check-upgrade-coverage.ts --strict`, `bun scripts/verify-skill-graph.ts`
- `bun test tests/unit/variant-skills-registry.test.ts`
