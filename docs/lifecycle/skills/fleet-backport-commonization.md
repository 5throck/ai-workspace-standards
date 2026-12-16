# Fleet-Backport-Commonization Skill — Lifecycle Record

## Metadata
- **Skill**: fleet-backport-commonization
- **Status**: active
- **Version**: 1.1.0
- **Created**: 2026-12-16
- **Last Updated**: 2026-12-16

## Description
Workspace-operator procedure for reviewing the `Projects/co-*` fleet and promoting or commonizing reusable content into the workspace (L0) and templates (`templates/common` L1, `templates/co-*` L2) across docs, agents, skills, scripts, and supporting assets. Encodes inventory (fleet SSOT, `resync-audit`, `backport-diff`, upgrade dry-run pending/preserve/prune rows), adjudication verdicts, ADR-0050 Part 3 context commonization, layer-correct promotion and registry/lifecycle/mirror lockstep, validation gates, canary-first project propagation, and the mandatory gap-check questions for lagging common assets, project-ahead inventory, residual context candidates, generated-surface drift, upgrade hazards, and tooling gaps.

## Changelog
- 1.1.0 (2026-12-16): follow-up tooling — documents `backport-diff.ts` v1.4.0 (docs surface + `--base auto`) and the new report-only cross-asset `backport-parity.ts` v1.0.0 validator; design `docs/designs/2026-12-16-fleet-backport-tooling-followups-design.md`.
- 1.0.0 (2026-12-16): initial — created from the 2026-12-16 fleet context/asset backport and upgrade waves; composes `project-resync`, `context-commonization-review`, `upgrade-project`, and `sync`; design `docs/designs/2026-12-16-fleet-backport-commonization-skill-design.md`.

## Dependencies
- Skills: `project-resync`, `context-commonization-review`, `upgrade-project`, `sync`
- Scripts: `scripts/fleet-list.ts`, `scripts/resync-audit.ts`, `scripts/backport-diff.ts` (v1.4.0), `scripts/backport-parity.ts` (v1.0.0), `scripts/evidence-backport-scan.ts`, `scripts/detect-backport.ts`, `scripts/promote-context-section.ts`
- Validation: `scripts/validate-skills.ts`, `scripts/validate-templates.ts`, `scripts/audit.ts`, `scripts/lifecycle-sync-audit.ts`, `scripts/verify-scripts.ts`, `scripts/check-upgrade-coverage.ts`, `scripts/sync-skill-registries.ts`, `scripts/verify-skill-graph.ts`
- Design: `docs/designs/2026-12-16-fleet-backport-commonization-skill-design.md`

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-12-16 | - | active | New workspace operator skill covering fleet docs/agents/skills/scripts backport and commonization; composed existing tools and encoded canary/upgrade lessons | pm |

## Acceptance Criteria

### Active Phase
- [x] SKILL.md exists at `skills/fleet-backport-commonization/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Scope: workspace (L0-only; `l2_propagate: false`)
- [x] Registered in `skills/SKILLS.md`, `docs/VERSION_MANIFEST.md`, and the skill graph
- [x] Platform mirrors generated in the five workspace platform directories
- [x] Documented in `docs/templates/common-contract.json` as an L0-only platform-skill exclusion with mirrors present
- [x] Design record `docs/designs/2026-12-16-fleet-backport-commonization-skill-design.md` registered in `docs/specs/registry.json`
- [x] Gap analysis recorded: lagging common `design-foundation` backported in the same change; remaining project-ahead candidates, residual context candidates, and tooling gaps listed with verdicts

## Notes
- Owner: pm (workspace operator skill; coordinates backport decisions and validation).
- First application: backported the generic `design-foundation` §4b/canonical-section content from co-design project/template into `skills/design-foundation/SKILL.md` v1.2.0.
