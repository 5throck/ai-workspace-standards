# Hook Command Project-Root Resolution Follow-up

- **Spec ID**: `2026-12-17-hook-command-project-dir-followup-design`
- **Status**: implemented
- **Date**: 2026-12-17
- **Ticket**: U-20261215-004 (upstream request from co-newbiz)
- **Scope**: every `templates/common/.claude/settings.json`,
  `templates/co-*/.claude/settings.json` and
  `templates/co-architect/.gemini/settings.json` hook command that invokes a
  non-hook script
- **Related**: `docs/designs/2026-12-15-hook-command-project-dir-design.md`
  (U-20261215-003, which converted `scripts/hooks/*` commands)

## Problem

PR #2607 converted every `scripts/hooks/*` command to the
`bun "${CLAUDE_PROJECT_DIR:-.}/scripts/hooks/<file>.ts"` form, but 24 hook
commands in 18 template settings files still invoked cwd-relative scripts:
`bun scripts/audit.ts`, `bun scripts/co-safety/safety-audit.ts` and
`bun scripts/sync-md.ts`. A host running a hook from a worktree or a
subdirectory fails with `Module not found`, so task completion, post-edit
lifecycle checks and the safety audit do not run.

## Decision

Wrap those script paths in `"${CLAUDE_PROJECT_DIR:-.}/scripts/..."` while
preserving arguments:

- `TaskCompleted` and variant hook occurrences of `bun scripts/audit.ts` →
  `bun "${CLAUDE_PROJECT_DIR:-.}/scripts/audit.ts"` (all 17 templates plus
  `templates/co-architect/.gemini/settings.json`).
- `templates/co-safety/.claude/settings.json`: `bun scripts/co-safety/safety-audit.ts`
  → `bun "${CLAUDE_PROJECT_DIR:-.}/scripts/co-safety/safety-audit.ts"` (two occurrences).
- `templates/co-abap/.claude/settings.json`: `bun scripts/sync-md.ts` →
  `bun "${CLAUDE_PROJECT_DIR:-.}/scripts/sync-md.ts"`.

Add `tests/unit/hook-command-project-dir.test.ts` as a regression pin: every
hook command in root and template `.claude`/`.gemini` settings and `.codex`
hooks that references a script path must resolve through
`${CLAUDE_PROJECT_DIR:-.}` or `$(git rev-parse --show-toplevel)`.

Existing project copies receive the template form on the next upgrade delivery;
removing already-duplicated relative entries in project-owned settings is
tracked separately in T-20261215-002.

## Verification

- All edited settings files parse as JSON and no template/root hook command
  still uses `bun scripts/...`.
- `bun test tests/unit/hook-command-project-dir.test.ts`.
- `bun scripts/validate-templates.ts`.
