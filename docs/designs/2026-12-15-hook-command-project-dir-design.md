# Hook Commands Resolve Through the Project Root

- **Spec ID**: `2026-12-15-hook-command-project-dir-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Ticket**: U-20261215-003 (upstream request from co-newbiz)
- **Scope**: root `.claude/settings.json` and `.gemini/settings.json`,
  `templates/common/.claude/settings.json`,
  `templates/common/.gemini/settings.json`, and every
  `templates/co-*/.claude/settings.json` / `.gemini/settings.json`
  (36 files, 234 hook commands)
- **Related**: `docs/designs/2026-12-12-fleet-auto-merge-design.md` (settings
  delivery shape); `scripts/validate-templates.ts` hook-command-targets check
  (already accepts the `${CLAUDE_PROJECT_DIR:-.}` prefix);
  `scripts/lib/hook-dedupe.ts` path extraction; trail hook precedent
  (`node "${CLAUDE_PROJECT_DIR:-.}/.trail/hook.cjs"`)

## Problem

Every hook command in the workspace root and template settings used a
cwd-relative script path: `bun scripts/hooks/<file>.ts [args]`. When a client
host invokes a hook from a working directory other than the repository root
(a worktree, subdirectory, or after `cd`), Bun fails with
`Module not found "scripts/hooks/<file>.ts"`. co-newbiz additionally
accumulated both a relative and a project-dir hook entry for the same hook
(18 entries where the template has 11), so a single PreToolUse event fires the
same gate twice.

## Decision

Rewrite every hook command path to resolve through the project root while
preserving all arguments and quoting:

```
bun scripts/hooks/<file>.ts [--mode ask|--platform gemini|...]
  →
bun "${CLAUDE_PROJECT_DIR:-.}/scripts/hooks/<file>.ts" [--mode ask|--platform gemini|...]
```

1. **Scope**: root `.claude/settings.json` (8 commands) and
   `.gemini/settings.json` (5), plus the same two files in
   `templates/common` and every `templates/co-*` variant (36 files, 234
   command occurrences). The project-root variable is quoted around the script
   path only so shell argument preservation is unchanged; when
   `CLAUDE_PROJECT_DIR` is unset (some hosts) `${CLAUDE_PROJECT_DIR:-.}` falls
   back to the current directory, preserving previous behavior.
2. **No script or template-validator changes**: `validate-templates.ts`
   `extractHookScriptTargets` already strips `${CLAUDE_PROJECT_DIR:-.}/`, and
   `scripts/lib/hook-dedupe.ts` `commandPathRefs` already handles the prefix,
   so hook target validation and JSON-merge path guards keep working.
3. **Root parity**: root settings share the same defect and are updated so the
   L0/L1 settings stay structurally consistent (the `.gemini/settings.json`
   propagation domain mirrors root to `templates/common`).
4. **Project copies**: existing project settings are project-owned; the
   template fix reaches them on the next upgrade delivery. Removing co-newbiz's
   already-duplicated relative + project-dir entries is a project-side cleanup
   (the duplicate relative command no longer exists in the template).
5. **Version/registry**: settings JSON files carry no `@version`; no script
   version bumps. Design doc registered; CHANGELOG entry added.

## Alternatives rejected

- **Change hooks to `cd`-into-repo or wrapper script** — rejected: adds a
  wrapper file and shell indirection; the `${CLAUDE_PROJECT_DIR:-.}` pattern is
  already the workspace precedent (trail hook, hook-dedupe parser, validator).
- **Only fix `templates/common` and leave variant templates** — rejected:
  variants deliver their own `.claude/.gemini` settings copies; they would
  keep the defect until reconciled.
- **Globally replace across `Projects/*`** — rejected: project-owned files
  move through their own upgrade PRs; fleet edits are out of scope of this
  upstream request.

## Verification

- All 36 settings files parse as JSON and every hook command under
  `scripts/hooks/` matches `bun "${CLAUDE_PROJECT_DIR:-.}/scripts/hooks/<file>.ts" [args]`
  with zero relative `bun scripts/hooks/` commands remaining.
- `bun test tests/unit/validate-templates-hook-targets.test.ts`.
- `bun scripts/validate-templates.ts` (hook-command-targets check).
