# Promote-Variant Skill Lifecycle

## Created

2026-07-03

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-07-03 | - | production | Backfilled lifecycle record for existing production skill | pm |
| 2026-08-24 | production | production | Version sync: aligned lifecycle doc to v1.2.1 per SKILL.md (country-profile readiness verification step added) | docs-writer |
| 2026-11-27 | production | production | Version sync: SKILL.md v1.4.0 → v1.4.1 — body script version pin refreshed (`l3-to-variant-pipeline.ts` v1.21.2 → v1.23.1 — SCRIPTS.md registry advanced; skill-lifecycle-audit SVP pin-drift warning) + last_reviewed stamp refresh — citation only, no procedure change | automation-engineer |
| 2026-12-07 | production | production | v1.5.0 — new Step 7.5: the stable operational-readiness gate (`validate-variant-readiness.ts --deep --require-ready --record`) is mandatory before a beta → stable flip; post-promotion checklist row added (ADR-0099 Amendment 1, design docs/designs/2026-12-07-stable-operational-readiness-design.md) | pm |
| 2026-12-09 | production | production | v1.6.0 — Step 7.5 names the new R12 `adr-implementation` row (every Accepted ADR needs resolvable implementation evidence) and the post-promotion checklist row names it; pre-2026-12-09 stable templates soak at WARN (ADR-0117, design docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md) | architect |
| 2026-12-19 | production | production | v1.7.0 — Step 7.5 and post-promotion checklist require R13 `ai-governance-audit` (template assessment schema validation + checklist row; amendment-date soak; --require-ready gates beta), design docs/designs/2026-12-19-ai-governance-and-audit-design.md / ADR-0099 Amendment 2 | architect |
| 2026-12-26 | production | production | v1.8.1 — R13 text restates the delegation rule (legal rows delegable with named laws, `access_control_hitl` not), ADR-0099 Amendment 3 | automation-engineer |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/promote-variant/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Triggers defined: promote variant, Phase B, variant promotion, promote to template, create template from prototype
- [x] Successfully tested in Phase B promotion operations

## Dependencies

- pm (owner agent)
- create-variant (predecessor Phase A skill)
- scripts/l3-to-variant-pipeline.ts (promotion pipeline execution)
- scripts/validate-templates.ts (template validation)
- scripts/tag-template.ts (git tag publication)

## Usage Statistics

- **First Used**: 2026-06-05 (estimated, per last_reviewed)
- **Last Used**: 2026-07-03 (current session)
- **Total Invocations**: ~3+ (estimated — one per variant promotion)

## Metadata

- **Current Phase**: production
- **Version**: 1.8.1
- **Owner**: pm
- **Last Updated**: 2026-12-26 (v1.8.1: delegation rule restated); 2026-12-23 (v1.8.0: committed-files-only copy commands and --allow-uncovered; design 2026-12-23-variant-upgrade-tool-defects)
- **Last Reviewer**: architect
