# Instruction Bootstrap and Upgrade Follow-ups

- **Status**: implemented (follow-up items requested by the user on 2026-12-26)
- **Date**: 2026-12-26
- **Follows**: `docs/designs/2026-12-26-instruction-delivery-gaps-design.md`, "Outside this change"
- **Risk**: medium. It changes what an upgrade writes into project instruction files.

## Context

Measured read-only on the 17 project directories in `Projects/co-*`.

| Item | Finding |
|------|---------|
| Bootstrap text in `CLAUDE.md`, `GEMINI.md`, `CODEX.md` | 14 projects lack it. It has no marker, so no upgrade channel reaches it |
| `CODEX.md` §1 and §2 say no hook is wired | 15 projects carry one and the same earlier template body. co-abap and co-deck have local edits. co-abap-plugin and co-architect have no gate in `.codex/hooks.json` |
| co-abap `AGENTS.md` exceeds Codex's default doc limit | The template's `.codex/config.toml` sets no `project_doc_max_bytes` |
| First upgrade of a new scaffold drops a `docs/context.md` line | The scaffold blanks workspace-only references in Markdown; the upgrade delivered the template text without that step |
| "Orca Tier Dispatch" gate sentence | `orca-model-gate.ts` is registered in Claude Code settings only |

## Decision

1. `COMMON-BOOTSTRAP` marker zone around the bootstrap text in the three common templates, placed
   under the title when absent. An exact unmarked copy gets the markers in place. A differing
   unmarked copy is left alone.
2. Two update-only skeleton entries, `codex-s1` and `codex-s2`. They never insert. They replace a
   section only when the project copy hashes to an earlier template body, and only when
   `.codex/hooks.json` names `codex-user-prompt-gate`. Anything else is reported and kept, with no
   error exit. These are the first `CODEX.md` entries in the skeleton registry.
3. The `COMMON-CODEX` hook-support line now names only the hooks that do not fire.
4. `project_doc_max_bytes = 131072` in the co-abap template. An upgrade does not change an existing
   project `config.toml`; the co-abap project already sets the value, co-abap-plugin does not.
5. The upgrade blanks workspace-only references in delivered Markdown, as the scaffold does.
6. The gate sentence says it is a Claude Code hook only.

7. A verified `curl`/`wget` download whose first bytes mark a program gets mode 0755 (they write
   0644, so the installed `officecli` could not run), and the install success line names the pin when
   there is no commit or digest.

## Verification

- In-memory merge of all 17 projects: one bootstrap block in each of the three files, a second merge
  changes nothing. Both sections are replaced in 13 projects; co-deck keeps its edited §1; co-abap,
  co-abap-plugin and co-architect keep both.
- Dry-run upgrade of a throwaway scaffold carrying co-work's instruction files: three blocks
  inserted, both sections replaced, no conflict, and `docs/context.md` no longer loses a line.
- Unit tests for the placement cases and the update-only cases.

The root `CLAUDE.md`, `GEMINI.md` and `CODEX.md` are the source of the common copies, so the
markers and the hook-support line live in both. The first version of this change edited only the
common copies; `--governance-l1` rewrote them before the commit, and the checks above had run on the
uncommitted tree. A unit test now fails when a root or common copy loses the markers.

## Not covered

- co-abap-plugin and co-architect need the gate added by hand before their text may change.
- The same fresh-scaffold run still reports one dropped line in
  `deliverables/references/README.md` (variant asset directory); not investigated.
