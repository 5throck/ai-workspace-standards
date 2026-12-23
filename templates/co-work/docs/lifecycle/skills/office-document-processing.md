# Office Document Processing Skill Lifecycle

## Metadata

- **Skill**: office-document-processing
- **Status**: active
- **Owner**: pm
- **Created**: 2026-11-12
- **Scope**: co-work (variant-exclusive)

## Description

Korean and English Office document pipeline behind the adapter boundary — OfficeCLI (Apache-2.0): DOCX/XLSX creation, reading, path-addressed DOM editing, template merge, CSV import, formula evaluation on write, validation and rendering; PPTX edit/inspect/render of existing files behind `scripts/office/office-adapter.ts`. Use when creating, editing, merging, importing, validating, or rendering Word/Excel documents and spreadsheets, inspecting or editing existing PowerPoint decks, rendering a deck as a pre-delivery check, or filling form templates.

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| 2026-11-12 | - | production | Initial registration of the co-work Office pipeline (`scripts/office/` adapter with contract suite, OfficeCLI pinned in `external-deps.json`); skill authored as the procedure, routing and attribution document for that pipeline. | pm |
| 2026-12-07 | production | production | v1.1.0 adds Windows acceptance and DOCX/PDF parity guidance and the supplied-DOCX-form authoring lane, both with references. | pm |
| 2026-12-23 | production | production | v1.1.1 removes citations of design documents that do not ship with the template. | pm |
| 2026-12-24 | production | production | v1.1.2 corrects the engine pins and states what the installer verifies. | pm |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/office-document-processing/SKILL.md` (scripts live in `scripts/office/`)
- [x] Frontmatter valid: name, description (Use when), status (`active`), scope (`co-work`), version (1.1.2), owner (`pm`), last_reviewed populated
- [x] `metadata.type: capability` with English and Korean triggers
- [x] Routing table encodes PPTX-MASTER-FIRST: deck deliverables use the SVG authoring, quality gate and ppt-master export chain; OfficeCLI `pptx-create` is fallback-only for non-deck utility artifacts with a mandatory rationale
- [x] Attribution block present (OfficeCLI Apache-2.0; pinned install keeps LICENSE and NOTICE intact)
- [x] Procedure routes all pipeline work through the adapter; allowlist refusals, copy-first guard and resident-discipline rules stated as hard rules
- [x] Acceptance-surface doctrine stated: adapter validation and screenshots are maker-side gates; final acceptance is a real Office application open or a recorded waiver

## Notes

`templates/co-work/docs/lifecycle/skills/office-document-processing.md` is hand-owned and delivered with the variant.
