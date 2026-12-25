# Instruction Delivery Gaps: CODEX.md, Orca Section, HERMES Bootstrap

- **Status**: implemented (approved by the user on 2026-12-26)
- **Date**: 2026-12-26
- **Follows**: `docs/designs/2026-12-25-variant-hermes-single-source-design.md`, "Related gaps" (PR 2748)
- **Risk**: high. The change touches more than three template files, so it needs explicit user approval.

## Context

PR 2748 left three gaps open. Evidence is from main at `1092c582a` and from the 17 project
directories in `Projects/co-*` (read only).

| # | Claim | Result |
|---|-------|--------|
| 1 | co-architect `CODEX.md` is behind common, and says that the PM dispatch gate is not wired | **Correct.** co-architect's `.codex/hooks.json` only sets the git hooks path. It is the only variant with its own `CODEX.md` |
| 2 | All 17 variant `AGENTS.md` files lack "Orca Tier Dispatch" | **Correct.** The section is in root and common, outside the `COMMON-AGENTS` zone |
| 2a | "No check fails if one `COMMON-AGENTS` zone drifts" (PR 2748 design) | **Wrong.** Check PM-04b (`common-agents-parity`) fails. Tested with one changed line in co-deck. No new check is needed |
| 3 | The upgrade does not know the `COMMON-HERMES-BOOTSTRAP` marker | **Correct.** It is not in `MANAGED_PATTERNS`. 13 of 17 projects have neither the marker nor the text |

Facts that limit the solution:

- **Upgrades never change an existing `.codex/hooks.json`.** The policy for `.codex/**` is
  `ADD_IF_MISSING`. The co-architect and co-abap-plugin projects have no gate, and will not get one.
- **Upgrades change only the `COMMON-CODEX` zone of a project's `CODEX.md`.** The hook status text is
  outside that zone.
- **An unknown block goes to the end of the file.** When a project has no copy of an unlabeled block,
  the merge engine appends it. A new `MANAGED_PATTERNS` entry alone would put the bootstrap text last.

## Decision

### 1. co-architect: wire the gate, then delete the copy

1. Add the two common hooks to `templates/co-architect/.codex/hooks.json`: `pm-role-bootstrap.ts` on
   `SessionStart` and `codex-user-prompt-gate.ts` on `UserPromptSubmit`. Keep the existing
   `git config core.hooksPath .githooks` hook. Copy the common `description`.
2. Delete `templates/co-architect/CODEX.md`. It has no variant content; each difference is older
   common text.
3. Remove that path from `SURFACES` in `scripts/sync-model-registry.ts`. That script fails when a
   listed file is missing.
4. Add `CODEX.md` to the `instruction-file-parity` check.
5. Add a check, `codex-hooks-parity` (ERROR). A variant `.codex/hooks.json` must contain each common
   hook, compared by event, matcher and command. Extra variant hooks are allowed. Without this check,
   a variant file could again make the common `CODEX.md` text false.
6. Add one sentence to root `CODEX.md` §1. `/sync` copies it to common.

   > The gate blocks only a session without the PM marker. `SessionStart` writes that marker, so a
   > session that started with trusted hooks is a PM session and the gate allows the prompt.

   I ran both hooks in a scaffold: the gate blocked `/analyst` before the bootstrap hook, and allowed
   it after. The current text is accurate, but a reader can expect more protection than there is.

**Existing projects stay truthful.** Their hooks do not change, and their `CODEX.md` continues to say
that no hook is wired.

### 2. Move the Orca section into the `COMMON-AGENTS` zone

In root `AGENTS.md`:

1. Move the section to a position after "PM Tier Semantics", inside the zone. Change the heading from
   `####` to `###`. Keep the rules unchanged.
2. In the last bullet, replace the three links with plain paths, and add: "These documents live in the
   workspace root and are not delivered to projects." The links do not resolve in a project.
3. In §3.6, leave a one-line pointer to the section, like the existing "Tier semantics" pointer.

`/sync` then updates common and all 17 variants, and upgrades update the projects. No script changes.
Correct the section reference in `docs/guides/orca-platform-integration.md`.

### 3. Teach the upgrade engine the bootstrap marker, with a position

In `scripts/lib/managed-block-merge.ts`:

1. Add `COMMON-HERMES-BOOTSTRAP` to `MANAGED_PATTERNS`, before `COMMON-HERMES`.
2. Add an optional pattern field, `insertWhenAbsent: "after-title"`. When the project has no such
   block, insert it after the first `# ` line, or at the top of the file if there is no title. All
   other labels keep the append behavior.

When the block exists, the current replace logic applies.

**Not delivered: the old file name.** 12 projects also have the title `# Hermes.md` and one line that
says `wc -c Hermes.md`. No other common line outside the zones is missing. This is a spelling
difference, so this design leaves it (decision 3).

### Alternatives

| Option | Result |
|--------|--------|
| 1: Delete co-architect's `hooks.json` too | Simpler, no new check needed for it. Rejected: a Codex-only user of a fresh clone loses the git hooks setup |
| 1: Keep the file, update only its text | Rejected: the copy stays behind common, and co-architect has no gate |
| 2: Put the section in a keyed `WORKSPACE-MANAGED` block in §3.6 | Rejected: `/sync` does not copy these blocks to variants, so each edit needs 17 manual changes |
| 2: Deliver only a short pointer | Saves about 4 KB per file. Rejected: the guide it points to is not in projects |
| 3: Register "Hermes Platform Mechanics" as a skeleton section | Rejected: the old line counts as project text, so 12 upgrades would stop with a CONFLICT for one file name |
| 3: Extend the `COMMON-HERMES` zone up to the title | Rejected: projects would keep the old text and get a second copy |

## Files

| File | Change |
|------|--------|
| `templates/co-architect/.codex/hooks.json` | Add two hooks |
| `templates/co-architect/CODEX.md` | Delete |
| `scripts/sync-model-registry.ts` | Remove one path; version |
| `scripts/validate-templates.ts` | `CODEX.md` in parity; new `codex-hooks-parity`; version |
| `scripts/lib/managed-block-merge.ts` | One pattern, one placement rule; version |
| `CODEX.md`, `AGENTS.md` (root) | One sentence; move one section |
| `docs/guides/orca-platform-integration.md` | Section reference |
| `docs/adr/0093-hermes-md-instruction-file.md` | Amendment 4: upgrades deliver the bootstrap zone |
| `tests/unit/` | See "Tests" |
| `templates/common/` `AGENTS.md`, `CODEX.md`, `scripts/`; 17 variant `AGENTS.md` | Written by `/sync` |
| `SCRIPTS.md`, lifecycle records, `VERSION_MANIFEST.md`, spec registry, `CHANGELOG.md` | Written or registered at `/sync` |

`upgrade-project.ts`, `new-project.ts`, `propagate-to-templates.ts`, `dev-sync.ts`,
`propagation-map.json` and the shadow allowlist do not change.

Use one PR. In gap 1, the hooks and the deletion must land together. The PR changes root and template
files, as an exception to `CLAUDE.md` §9, like PR 2748.

## Tests

| Test file | Cases |
|-----------|-------|
| `managed-block-merge.test.ts` | Block absent: inserted after the title, once. No title: inserted at the top. Block present: replaced in place. A second run changes nothing. Text outside the zones is unchanged. `COMMON-HERMES` still appends |
| `validate-templates-instruction-parity.test.ts` | A redundant and a drifted `CODEX.md` fail. A variant hooks file without a common hook fails; one with extra hooks passes. The live tree passes |
| Same file, co-architect | `hooks.json` has all three commands |
| `AGENTS.md` delivery (new case) | Root, common and each variant have "Orca Tier Dispatch" once, inside the zone. The zone has no Markdown link to `docs/guides/` or `docs/designs/` |
| Existing suites | `sync-model-registry`, `validate-surface-registry`, `managed-block-parity`, `hook-command-project-dir` |

## Migration

1. Write the tests and see them fail. Make the edits. Bump the versions.
2. Run `propagate-to-templates.ts --governance-l1 --docs --apply`, then `validate-templates.ts` and
   `bun run test:unit`. Then run `/sync`.
3. Upgrade one project first (co-architect), review the diff, then upgrade co-abap and the others.

**Effect on existing projects at the next upgrade**

- `HERMES.md`: 13 projects get the bootstrap block under the title.
- `AGENTS.md`: all 17 get the Orca section.
- `CODEX.md`: the zone updates as today. Hook files do not change.

## Risks

| Risk | Control |
|------|---------|
| `CODEX.md` claims a gate that a variant does not have | `codex-hooks-parity` fails |
| A hook is configured but does not run, because the user did not trust it | The common text already says so. Codex skips an untrusted or changed hook |
| Project text inside the `COMMON-AGENTS` zone is replaced | Same as today. One project (co-consult) has such a line: an example path. It returns to the common text |
| A project has the bootstrap text without markers and gets it twice | None of the 17 projects does |
| `AGENTS.md` grows by about 4 KB | The size check only warns. The root and common Codex configuration allows 131,072 bytes. co-abap's does not set a limit (see "Outside this change") |
| A co-newbiz re-export brings back the old zone | PM-04b fails until `/sync` updates it |

## Decisions (2026-12-26)

1. The change lands as one PR that touches root and template files.
2. No hook is added by hand to the two existing projects without the gate (co-architect,
   co-abap-plugin). Their text stays truthful. Adding the hooks would be a manual edit in each
   repository, and their `CODEX.md` §1 would have to change in the same edit.
3. The old `Hermes.md` spelling in 12 projects is not changed.

## Outside this change

- `CLAUDE.md`, `GEMINI.md` and `CODEX.md` have the same bootstrap gap: 14 of 17 projects lack the text.
  These files have no bootstrap marker. The placement rule in this design can serve them later.
- 15 projects have the Codex gate, but their `CODEX.md` still says that no hook is wired. This
  understates the protection.
- co-abap's `.codex/config.toml` does not set `project_doc_max_bytes`. In the template, the
  Orca section runs from about byte 29,800 to 33,700. If the Codex default limit is 32 KiB, Codex
  cuts the end of it. I did not check that default.

## Verification

**Done, in a scratch clone with throwaway projects**

- With the edits applied, `propagate-to-templates.ts` updated common and 17 variants. A second dry run
  reported nothing to do.
- `validate-templates` reported only the two missing version bumps. The surface, model-registry and
  docs-link validators passed.
- In-memory merges of all 17 real projects: each has one bootstrap block at line 3 and one Orca
  section, a second merge changes nothing, and no `LOCAL-PATCH` marker is lost. In 15 projects, no other
  text outside the zones changes. In co-abap and co-abap-plugin, the SAP sections also move into their
  PR 2748 block, and no SAP line is lost. I assumed that co-abap-plugin uses the co-abap template.
- An applied upgrade of an old-style co-architect project succeeded. It got both sections. Its hooks
  and its "not wired" text did not change.
- A new co-architect scaffold has the common `CODEX.md` and all three hooks. I ran the bootstrap and
  gate commands from its `hooks.json` directly.
- The hook comparison finds two missing hooks in co-architect on main, and none with this design.
- The unit suite ran 8,363 tests with one failure: the CV-02 test, which reports the same missing
  version bumps. It passes without the edits.
- The Codex documentation says that hooks are on by default, that all matching hooks run, and that
  untrusted hooks are skipped. [Source: https://learn.chatgpt.com/docs/hooks]

**Not verified**

- The hooks inside a real Codex session, `/sync` end to end, CI and Windows.
- Applied upgrades of the real projects. I only merged copies of their files in memory.
- A co-newbiz re-export.
- The final code of the new check and the new tests. The rehearsal used a throwaway version.

**Acceptance criteria**

- [x] No variant has its own `CODEX.md`, and co-architect's `hooks.json` has all three commands.
- [x] Removing a common hook from a variant `hooks.json` makes `validate-templates` fail.
- [x] "Orca Tier Dispatch" is present once, inside the zone, in root, common and 17 variants.
- [x] Upgrading a project without the bootstrap block puts it directly under the title, once.
- [x] `validate-templates`, `validate-surface-registry` and `bun run test:unit` pass.

## Platform Impact

| Platform | Impact |
|----------|--------|
| Claude Code | `CLAUDE.md` does not change. `AGENTS.md` gets the Orca section in variants and projects |
| Antigravity | `GEMINI.md` does not change, because the gaps are in other files. Same `AGENTS.md` effect |
| Codex | New co-architect projects get the gate and the common `CODEX.md`. One clearer sentence for all new projects |
| Hermes | Existing projects get the bootstrap text at the next upgrade |
| templates/common | `AGENTS.md`, `CODEX.md` and the script copies are republished |

## Accessibility

Not applicable: no user interface.
