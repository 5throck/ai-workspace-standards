# Template Rendering: Leave Text With Nothing To Blank Unchanged

- **Status**: implemented
- **Date**: 2026-12-27
- **Scope**: `scripts/helpers/l0-ref-policy.ts` (`blankL0Refs`) and its tests.

## Context

`upgrade-project.ts` compares each project file with the rendered template file, and rendering
runs `blankL0Refs` on Markdown. The function compacted runs of blank lines even when it blanked
no reference. A generated agent mirror has such a run, so the rendered template differed by one
line from the mirror that `sync-agent-mirrors` writes from the same source. The upgrade then
reported the untouched mirror as project-evolved and skipped it.

## Decision

`blankL0Refs` returns its input when it blanks nothing. Compaction still applies when a
reference was blanked. The test that pinned compaction for text without a reference now uses
text with one.

## Alternatives rejected

- Guard only the upgrader call: the scaffold and the upgrader would render the same file
  differently.
- Adopt the template file in each project: it hides the false conflict until the next release.

## Verification

- `tests/unit/l0-ref-policy.test.ts`: text with nothing to blank stays byte-identical.
- A dry run on a `co-architect` project no longer lists the mirror conflicts.
