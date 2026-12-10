# Handbook Skill Lifecycle

## Created

2026-09-21 (record backfill — the skill predates this record; active since at least 2026-09-20 per frontmatter `last_reviewed`)

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-09-21 | (pre-record) | production | Record backfill — active skill without a lifecycle record (2026-09-21 project review H-9) | pm |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `templates/common/skills/handbook/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope (`common`), version, owner populated
- [x] L1-only asset — deliberately absent from workspace-root `skills/` (2026-09-12 root-upgrade incident rule)
- [x] Declared as `common_skills` in `docs/templates/common-contract.json`
- [x] Companion validation skill `handbook-sync-audit` has its own L0 record

## Metadata

- **Current Phase**: production
- **Owner**: pm
- **Version at record creation**: 0.6.0
- **Last Updated**: 2026-12-10

## Changelog

| Version | Date | Change | Evidence |
|---------|------|--------|----------|
| 0.7.0 | 2026-12-10 | Mobile sidebar drawer (`sidebar-toggle.js`, SIDEBAR-DRAWER v1 CSS) and reconciliation of the skill assets with the two fielded handbooks: flat `docs/assets/` layout, canonical lang-switcher / inpage-search / site-search / copy-code, new diagram-zoom, widget styles moved into the components CSS, 8 page templates rewritten to the repo page contract, scaffold fixes (skill-root path, sanitize-strings vendoring, `ci` script), `migrate-sidebar-drawer.ts`. | 360px phone pages had a ~124px reading column; a fresh scaffold failed `bun run ci` on the unvendored `../helpers/sanitize-strings.ts` import. |
