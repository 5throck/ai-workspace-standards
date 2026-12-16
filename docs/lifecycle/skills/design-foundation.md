# Design-Foundation Skill — Lifecycle Record

## Metadata
- **Skill**: design-foundation
- **Status**: active
- **Version**: 1.2.0
- **Created**: 2026-08-30
- **Last Updated**: 2026-12-16

## Description
Style-neutral procedure for deriving a project's own design system: domain evidence → design
principles → recorded design decisions (`design_decisions` YAML in the project's `docs/design.md`)
→ 3-layer token architecture (Primitive → Semantic ← `[data-theme]` mapping → Component) →
validation contract. Companion artifacts: `templates/common/docs/design-foundation.md` (spec) and
`templates/common/docs/design-tokens.template.css` (scaffold). Extracted from the proven methods of
Projects/co-price (Onyx 2.0) and Projects/co-newbiz (Onyx 3.0) without prescribing their styles.

## Changelog
- 2026-08-30: 1.0.0 — created (spec: docs/designs/2026-08-30-design-foundation-design.md)
- 2026-11-12: 1.1.1 — owner retargeted architect -> design-system-lead (common agent) so the owner resolves in every project (CA-3; design 2026-11-12-common-agents-for-common-skills D2). Metadata-only.
- 2026-12-16: 1.2.0 — backported the governed-suite (§4b) Stage 3/Stage 6 wording, canonical skill sections (Context, When to Use, Execution Steps, Output Format, Related Skills), and evaluator-facing outputs from the co-design project/template copy (source v1.3.0); scope stays common and owner design-system-lead.
- 2026-09-26: 1.1.0 — component inventory scaffold (`components.template.md`), inert icon
  tokens + icon vocabulary requirement, font fallback token contract, pattern field
  contract, §8 pointer genericization (spec: docs/designs/2026-09-26-design-foundation-v1.2-design.md)

## Dependencies
- None (procedural skill); composes with `token-usage-lint` and `accessibility-audit`; enables
  `ui-ux-design-intelligence`

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-08-30 | - | active | Initial release with Design Foundation framework | pm |
| 2026-09-26 | 1.0.0 | 1.1.0 | v1.2 spec wave — coverage gaps closed | PM (user-approved execution plan) |
| 2026-11-12 | 1.1.0 | 1.1.1 | Owner retarget to common agent design-system-lead (CA-3) | pm |
| 2026-12-16 | 1.1.1 | 1.2.0 | Fleet backport: governed-suite §4b guidance and canonical skill sections from co-design copy | pm |

## Acceptance Criteria

### Active Phase

- [x] SKILL.md exists at `skills/design-foundation/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Skill is registered in skills/SKILLS.md and docs/VERSION_MANIFEST.md
- [x] Scope: common (propagates L0 → L1); `l2_propagate: false` (autonomous per-project adoption)
- [x] Triggers avoid co-design `ui-ux-design-intelligence` overlap ("design system" excluded)

## Notes
- Owner: design-system-lead
- Follow-up backlog: automated design-lint implementation; co-design `tokens.json` flat → 3-layer migration
