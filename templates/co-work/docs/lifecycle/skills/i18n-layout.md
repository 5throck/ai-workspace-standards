# i18n-layout Skill Lifecycle

## Metadata

- **Skill**: i18n-layout
- **Status**: active
- **Owner**: i18n-specialist
- **Created**: 2026-11-13
- **Scope**: co-work (variant override of the common L1 `i18n-layout` skill)

## Description

Text layout and encoding guidance: character encoding (UTF-8, legacy Korean code pages, BOM hazards), line endings, RTL/bidi handling, and script-specific font selection (Hangul focus). Use when: encoding is corrupted or mojibake appears, an RTL locale must render correctly, fonts must be chosen for a script, or CRLF/BOM issues surface.

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| 2026-11-13 | - | production | co-work variant copy created from the common `i18n-layout` skill (scope changed to `co-work`; the HWP/HWPX delegation line now points at the co-work `hwp-document-processing` skill and the `scripts/hwp/` adapter). Skill lifecycle record backfilled 2026-12-08 when the readiness gate R6 reported the missing record. | pm |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/i18n-layout/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated (`co-work`, v1.1.2, owner `i18n-specialist`)
- [x] Owner assigned: i18n-specialist
- [x] Variant override of the common `i18n-layout` skill (templates/common v1.1.1): the two copies differ only in the HWP/HWPX tooling paragraph, which delegates to the co-work `hwp-document-processing` skill instead of the generic hub channel
- [x] Dispatched by the `i18n-specialist` agent, as the common skill is

## Notes

`templates/co-work/docs/lifecycle/skills/i18n-layout.md` is hand-owned: `scripts/generate-skill-lifecycle-records.ts` deliberately skips skills whose name exists in the common set, so it does not generate or overwrite this record. The common record lives at `templates/common/docs/lifecycle/skills/i18n-layout.md` and is delivered to projects that carry the common copy unmodified.
