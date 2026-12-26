# co-newbiz Documentation Refresh and Template Disclaimer

- **Status**: implemented
- **Date**: 2026-12-26
- **Follows**: `docs/designs/2026-12-23-co-newbiz-variant-template-design.md`
- **Risk**: low. Documentation only.
- **Accessibility**: no UI changes. The diagram edits keep the existing colors, line styles and text sizes.

## Context

PR 2740 added `templates/co-newbiz`. Several hand-written documents still described the fleet without it.

## Changes

| Document | Change |
|----------|--------|
| `CONSTITUTION.md` | Adds co-newbiz to the variant lists. The variant count changes from sixteen to seventeen |
| `docs/constitution/09-operations-workflow.md` | Replaces a hand-kept variant list with `templates/co-*/` |
| `README*.md` | Completes the list of variants that ship a KR profile |
| `docs/architecture/workspace-architecture*.svg` | Shows co-newbiz as a beta template. Updates the stable and beta counts and styles |
| `docs/guides/project-upgrade-guide.md` | Describes the variant delivery classes |
| `docs/lifecycle/README.md` | Lists the co-newbiz template record |
| `templates/co-newbiz/docs/user-guide*.md` | States how a new project creates its database |
| `templates/co-*/README*.md`, `templates/common/README*.md`, `templates/common/docs/README*.template.md` | Adds one common responsibility and disclaimer block, identical in every template |

## Disclaimer decision

The user asked for one common notice in every template README. The text and its `COMMON-DISCLAIMER` markers follow section 1 of the proposed design `2026-12-26-project-disclaimer-delivery-design.md`. The marker hash is the SHA-256 of the lines between the marker lines, with LF line endings. Delivery to existing projects and the drift check are not part of this change.

## Scope limits

Exported files in `templates/co-newbiz/` change only through the source repository or the export manifest. Dated documents keep their original content.
