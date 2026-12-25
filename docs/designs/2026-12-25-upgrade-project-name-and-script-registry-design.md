# Upgrade Project Name and Script Registry

- **Status**: implemented
- **Date**: 2026-12-25
- **Scope**: `scripts/upgrade-project.ts` and one regression test.

## Context

Two gaps appeared in the co-consult upgrade (co-consult PR #203). Both were reproduced
on scratch projects at engine v1.149.0. Line numbers refer to that version.

**1. Wrong project name.** The engine reads the project name from the target folder:
`basename(projectDir)`. In a git worktree the folder has any name. The upgrade then wrote
`# <worktree folder> — Project Context` into `docs/context.md`.

- The name feeds the render at lines 4192, 10259, 10292, 10356 and 10647, and the
  delivery manifest `project` field at line 12424.
- The rendered file differs from the project file, so the engine reports "equal-version
  content drift" and overwrites the title, even when the template did not change.
- v1.142.0 corrected only the AI governance subject (line 10675).

**2. Stale registry row.** Scripts under `scripts/<variant>/` can have a row in the
project's main `scripts/SCRIPTS.md`. The upgrade adds such rows (T-20261012-001, from line
7749) but never updates them.

- `reconcileScriptRegistry` returns early for these paths (line 3928).
- The row check after delivery skips them (line 7864), so no `REGISTRY_DRIFT` appears.
- Both skips assume that the variant's own `SCRIPTS.md` holds the only row.
- `lifecycle-sync-audit.ts` Check A compares every main row with its file, so the project
  audit fails. The upgrade itself exits 0.

## Decisions

1. **One project name.** `resolveProjectName(projectDir)` runs once, and every use listed
   above takes its result.
   - The target is a linked worktree (`.git` is a file): use the folder name of the main
     checkout, from `git rev-parse --git-common-dir`.
   - Any other target, or a common directory not named `.git` (bare repository,
     submodule): use the folder name, as today.
   - The AI governance subject keeps its remote-first rule. Its fallback becomes this name.
   - Messages that describe the target folder (lines 2694, 2720, 2771) do not change.
2. **Update the main row when it exists.** For a `scripts/<variant>/` path,
   `reconcileScriptRegistry` sets the version cell of an existing main row to the file's
   `@version`. It adds no row. The check at line 7864 skips such a path only when the
   main registry has no row for it. A row that stays wrong is `REGISTRY_DRIFT` (ERROR).

### Alternatives rejected

| Alternative | Reason |
|-------------|--------|
| Name from the `origin` URL | A project whose repository name differs from its folder would be retitled in its normal checkout. A worktree without a remote stays wrong. |
| Name from `variant.json` `name` | It holds the variant slug, not the project name. |
| Keep the title already in `docs/context.md` | It depends on parsing a heading, and it makes a wrong title permanent. |
| Remove `scripts/<variant>/` rows from the main registry | It rewrites registries in several projects and reverses T-20261012-001. |

## Existing projects

- **Wrong title.** The next upgrade restores it when the file still equals its delivered
  baseline. A file with project-only sections is preserved, so its title needs a manual edit.
- **Wrong name in `docs/project.md`.** This file is written once and never overwritten.
  Correct it by hand.
- **Stale row.** The next upgrade corrects it, even when it delivers no script. The check
  covers files that equal the template copy; project-changed scripts stay the project's.
- **Normal checkouts.** The name does not change.
- **Limits.** A separate clone (not a worktree) in a renamed folder still uses the folder
  name. The row check covers `.ts` and `.py` files, not `.mjs`; Check A reads `.ts` only.

## Files

| File | Change |
|------|--------|
| `scripts/upgrade-project.ts` | Both fixes; version 1.150.0 and header note |
| `tests/unit/upgrade-project-name-and-registry.test.ts` | New test |
| `tests/unit/fixture-git-identity.test.ts` | Add the new test to the adopted-suite list |
| `scripts/SCRIPTS.md`, `docs/lifecycle/scripts/upgrade-project.md` | Version row and phase history |
| `docs/VERSION_MANIFEST.md`, `docs/specs/`, `CHANGELOG.md` | Generated or registered at `/sync` |

`upgrade-project.ts` is L0 only. No L1 copy, template file or template version changes.

## Verification

New test, `co-consult` variant, project folder `acme-demo`:

1. Upgrade a linked worktree with another folder name. The title and the manifest
   `project` field stay `acme-demo`.
2. Start from a wrong title that equals its baseline. The upgrade restores `acme-demo`.
3. Deliver `financial-report.ts` 1.0.0 → current. Its main row has the new version.
4. Age only the main row of `financial-kpi.ts`. The row is corrected.
5. Remove a `scripts/<variant>/` file's main row from the registry. No duplicate row and
   no `REGISTRY_DRIFT` appears.
6. Upgrade again. The title and the rows do not change.

On v1.149.0, a worktree run changed the title and left both rows stale. A scratch
prototype passed all six cases, Check A, and the 47 tests in five related suites.
The implementation also runs `bun run test:unit`.

## Platform Impact

| Platform | Impact |
|----------|--------|
| Claude Code | None: no instruction file, hook or command changes |
| Antigravity | None: the engine is a workspace-root script that no platform file describes at this level |
| templates/common | None: the engine is not delivered to projects |
