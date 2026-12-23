# HWP Document Processing Skill Lifecycle

## Metadata

- **Skill**: hwp-document-processing
- **Status**: active
- **Owner**: pm
- **Created**: 2026-11-07
- **Scope**: co-work (variant-exclusive)

## Description

Korean HWP/HWPX document processing behind the co-work adapter boundary: kordoc (MIT) as the agent pipeline engine and rhwp (MIT) as the human-facing surface, consumed verbatim behind `scripts/hwp/hwp-adapter.ts`. Use when generating, editing, converting, or verifying Korean official documents (notices, draft documents, press releases, minutes), filling HWPX form templates, producing old-vs-new amendment comparison tables, reading HWP or PDF content, or working with `.hwpx` files.

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| 2026-11-07 | - | production | Initial registration of the co-work HWP/HWPX pipeline (`scripts/hwp/` adapter with contract suites, kordoc + rhwp pinned in `external-deps.json`); skill authored as the procedure and attribution document for that pipeline. | pm |
| 2026-12-07 | production | production | v1.1.0 adds the adapter-native `audit` (template residue, italic and size drift; no pinned binary) and `references/hwpx-layout-pitfalls.md`. | pm |
| 2026-12-24 | production | production | v1.1.2 corrects the engine pins and states what the installer verifies. | pm |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/hwp-document-processing/SKILL.md` (scripts live in `scripts/hwp/`)
- [x] Frontmatter valid: name, description (Use when), status (`active`), scope (`co-work`), version (1.1.2), owner (`pm`), last_reviewed populated
- [x] `metadata.type: capability` with English and Korean triggers
- [x] Attribution block present (kordoc MIT, rhwp MIT; pinned installs keep LICENSE files intact)
- [x] Procedure routes all pipeline work through the adapter; refused-via-allowlist and safety discipline stated as hard rules
- [x] Acceptance-surface doctrine stated: maker-side gates are not user acceptance; real acceptance is a Hancom Office / web editor open or an explicit waiver
- [x] Registry row in `skills/SKILLS.md`; routing pointer present in `skills/i18n-layout/SKILL.md` and the i18n specialist routing table

## Notes

`templates/co-work/docs/lifecycle/skills/hwp-document-processing.md` is hand-owned and delivered with the variant.
