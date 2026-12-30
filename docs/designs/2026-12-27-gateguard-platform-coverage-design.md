# GateGuard Platform Coverage: Gemini CLI Fix, Codex Gate, and Other Platforms

- **Spec ID**: `2026-12-27-gateguard-platform-coverage-design`
- **Status**: implemented — change A (user approval of the recommendations, 2026-12-27), A-T, B-T and backlog tickets T-20261227-015 through T-20261227-025 landed 2026-12-27; change B (the Codex `PreToolUse` gate) landed 2026-12-29 as `gateguard-fact-force.ts` 1.7.0, not 1.6.0, which the Antigravity and Hermes arms had taken, and passed a live Codex CLI 0.180.0 run. The Codex rows in `CLAUDE.md` §2 and in `templates/common/docs/context.md` were updated in the same pull request. Follow-up 1.7.1 (2026-12-29): the safe list also matches absolute paths, relative to the project root
- **Date**: 2026-12-27
- **Owner**: architect (design), automation-engineer (implementation)
- **Risk**: high. Two tasks edit more than three template files, so they need explicit user approval.
- **Scope**: `scripts/hooks/gateguard-fact-force.ts`, `scripts/hooks/post-write-lifecycle-check.ts`,
  `.gemini/settings.json` (all copies), `.codex/hooks.json` (all copies), and the documents that
  describe the gate
- **Follows**: `docs/designs/2026-12-27-gateguard-session-state-design.md` (session markers, v1.4.0)
- **Related**: ADR-0021 (settings parity), ADR-0077 (Codex), ADR-0088 (Hermes), ADR-0111 (Gemini CLI
  consumer access)

## Summary

GateGuard works on Claude Code. It does nothing on every other platform, although our documents say
that it is automatic on Gemini CLI.

| Platform | Does GateGuard fire today? | Proposal |
|----------|----------------------------|----------|
| Claude Code | Yes | No change |
| Gemini CLI | **No** (tested) | Fix now |
| Codex CLI | No, not wired. A gate is possible (tested) | Add, as its own change |
| Codex Desktop, IDE extension | No, not wired. Behavior UNKNOWN | Shares the Codex file; make no claim |
| Antigravity | No. It does not read our hook file | Separate change, after verification |
| Hermes | No. It has hooks, but only in the user's own config | Separate change |
| Z.AI, DeepSeek | Not applicable. They are model providers; the host tool runs hooks | None |
| zcode, OpenCode | UNKNOWN | Separate check |

## Evidence labels

- **TESTED**: run on 2026-12-27 in a scratch repository, with the real CLI and scripted model
  answers. No account or API key was used.
- **SOURCE**: read in the published package or the tagged source code.
- **DOCS**: read in the vendor documentation.
- **SEARCH**: seen only in a web search summary. Verify it before use.
- **UNKNOWN**: not verified.

What could run here:

| Tool | Installed? | What was run |
|------|------------|--------------|
| Gemini CLI 0.74.1 | No, but the npm package runs | Full edit sessions, through its hidden `--fake-responses` option |
| Codex CLI 0.180.0 | No, but the npm binary runs | Edit sessions against a local mock model server |
| Antigravity | No. `antigravity.google` is blocked by this session's network settings | Nothing |
| Hermes 0.19.0 | No. The PyPI package was read, not run | Nothing |

## Gemini CLI findings

### The three reported defects

| # | Reported defect | Result |
|---|-----------------|--------|
| 1 | The hook reads `tool_input.path`, but Gemini sends `file_path` | **Correct** (SOURCE, DOCS, TESTED). The path can be relative or absolute |
| 2 | The matcher does not include `replace` | **Correct** (SOURCE, TESTED). Also, `replace_file_content` and `multi_replace_file_content` are not Gemini CLI tools. They are Antigravity names |
| 3 | On exit 2, the reason must be on stderr | **Partly wrong** (TESTED). Gemini 0.74.1 also reads the JSON on stdout, so the reason arrives. The documentation does not promise this |

Defect 3 has a different, real effect. With exit 2, Gemini shows the user a false warning: "Hook(s)
[...] failed for event BeforeTool". With exit 0 and the same JSON, the edit is blocked, the reason
arrives, and there is no warning.

### Test results

The script read one file, then edited it four times.

| Setup | Edit 1 | Retry | Later edits |
|-------|--------|-------|-------------|
| Current files | Allowed. **No gate** | - | Allowed |
| Matcher and field corrected, exit 2 | Blocked, reason shown, false warning | Allowed | Allowed |
| Matcher and field corrected, exit 0 | Blocked, reason shown, no warning | Allowed | Allowed |

Later edits included an absolute path to the same file. One marker covered all of them.

### Other facts

- The hook runs **before** the user is asked to approve the edit (SOURCE). A denial therefore does
  not cost the user an extra approval.
- The matcher is a regular expression without anchors (SOURCE). `replace` alone would also match an
  MCP tool with "replace" in its name.
- Project hooks run only in a trusted folder (TESTED). In an untrusted folder there is no gate.
- If a hook times out, the edit goes ahead (SOURCE).
- `AfterTool` also runs after a failed edit (SOURCE).
- `post-write-lifecycle-check.ts` has defects 1 and 2 as well, so its Gemini checks never run. Its
  checks also compare repository-relative paths, so an absolute path would match nothing.

### Is this fix worth it?

ADR-0111 records that consumer access to Gemini CLI ended on 2026-06-18, and that nobody on the team
uses it. The fix therefore changes little in practice. It is still small, and it makes a false
statement true. The alternative is to correct only the documents. See question 1.

## Per-platform findings

### Claude Code

- **Documents say**: automatic, `ask` mode. The Desktop App can be intermittent.
- **Files wire**: `PreToolUse` for `Edit|Write|MultiEdit`, and `PostToolUse` for `Write|Edit`.
- **Fires?** Yes. `file_path`, `session_id` and the `ask` answer match the documentation (DOCS).
- **Limits**: a file changed only with `MultiEdit` keeps asking. `NotebookEdit` and edits through
  Bash are not gated. Desktop App behavior is UNKNOWN.

### Gemini CLI

- **Documents say**: automatic, `deny` mode.
- **Files wire**: the hook, but with wrong tool names.
- **Fires?** No (TESTED). `session_id` is present and the contract works after the fix (TESTED).

### Antigravity

- **Documents say**: hooks do not fire, and it shares `.gemini/settings.json` (ADR-0021, `GEMINI.md`,
  `CONSTITUTION.md` §11.1).
- **Files wire**: nothing that Antigravity reads as hooks. There is no `.agents/hooks.json`.
- **Fires?** No.
- **Newer information** (SEARCH): Antigravity now has hooks, in `.agents/hooks.json`, and it never
  loads hooks from `settings.json`. Its tool names have also changed. The payload fields and the
  session ID are UNKNOWN.
- **Effect of this design**: none. ADR-0021 and the newer information agree that Antigravity ignores
  the `hooks` block. This design does not touch the shared parts of that file, such as
  `mcpServers` and `terminal.denyList`.

### Codex

- **Documents say**: the pre-edit gate is prompt-only. `CONSTITUTION.md` §11.1 says that Codex has
  **no** pre-tool or post-tool event.
- **Files wire**: `SessionStart` and `UserPromptSubmit` only.
- **Fires?** No. But a gate **can** be added:

| Question | Codex CLI 0.180.0 | Label |
|----------|-------------------|-------|
| Does a hook run before an edit? | Yes: `PreToolUse`, tool name `apply_patch` | TESTED |
| Matcher | `apply_patch` (TESTED). `Edit` and `Write` are also accepted | SOURCE |
| File path field | None. `tool_input.command` holds the whole patch, which can name many files | TESTED |
| Session ID | `session_id` is present and stable in a session | TESTED |
| How to block | Exit 2 with the reason on stderr. The model receives the reason | TESTED |
| Is `ask` possible? | No. The edit goes ahead | TESTED |
| Hooks not reviewed by the user | They do not run, and the edit goes ahead | TESTED |
| Desktop App and IDE extension | An upstream report says that some Desktop edits skip the hook [6] | UNKNOWN |

The test used a small probe hook, not GateGuard itself.

- **Limits**: edits through other shell commands, such as `sed`, are not gated.

### Hermes

- **Documents say**: Hermes has no hook system (`CONSTITUTION.md` §11.1, ADR-0088, the registry).
- **Fires?** No. But the claim is **wrong**: Hermes 0.19.0 has a `pre_tool_call` hook that can block a
  tool (SOURCE).
- The hook is set in the user's `~/.hermes/config.yaml`, and the user must approve it. A repository
  cannot deliver it. It needs an installer.
- Its write tools are `write_file` (field `path`) and `patch` (field `path`, or a multi-file patch).
  The session ID can be empty.

### Z.AI, DeepSeek, zcode, OpenCode

- Z.AI and DeepSeek are model providers. The tool that hosts them runs the hooks.
- The registry says that zcode settings live outside the repository. No vendor hook documentation was
  found: UNKNOWN.
- OpenCode plugin hooks were not checked: UNKNOWN.

## Statements that do not match reality

| Statement | Where | Fixed by |
|-----------|-------|----------|
| GateGuard is automatic on Gemini CLI | `CLAUDE.md` §2, `GEMINI.md`, `CODEX.md` §2, `CONSTITUTION.md` §11.2, the `gateguard` skill and command, `context.md` | Change A makes it true |
| `AfterTool` runs after `replace_file_content` | `GEMINI.md`, "Platform Hook Support" | Change A |
| Codex has no pre-tool or post-tool event | `CONSTITUTION.md` §11.1 table | Change B |
| Codex cannot gate edits by hook | `CODEX.md` §2, `CLAUDE.md` §2, `GEMINI.md` | Change B |
| Hermes has no hook system | `CONSTITUTION.md` §11.1, ADR-0088, `docs/workspace-schema.json`, `context.md` | Separate |
| Antigravity has no hooks | `GEMINI.md`, ADR-0021, `CONSTITUTION.md` §11.1, the registry | Separate, after verification |
| Gemini CLI starts agents with `invoke_subagent` | `GEMINI.md`, `CONSTITUTION.md` §11.2, `pm-dispatch-gate.ts`. The real name is `invoke_agent` (SOURCE) | Separate |
| Codex has no subagent tool | `CODEX.md`. The source has `spawn_agent` | Separate |

**"PID-keyed file"**: only `templates/common/docs/context.md` states this as current behavior.
ADR-0021 A2.1 and older designs describe it as history, which is correct. The comment "GateGuard
tracks state per-process" in `tests/unit/hook-gateguard.test.ts` is also out of date.

## Decision

### D1. Gemini: read `file_path`

`gateguard-fact-force.ts` and `post-write-lifecycle-check.ts` read `tool_input.file_path` on Gemini.
Remove `path`. No Gemini CLI edit tool sends it.

The lifecycle check also changes the path to a repository-relative path, with `/` separators. It
uses `cwd` from the payload. It ignores a file outside the repository.

### D2. Gemini: correct the matcher

Use `^(write_file|replace)$` for the GateGuard entry and for the `AfterTool` entry. The anchors keep
MCP tools out.

### D3. Gemini: exit 0 with JSON

Print `{"decision":"deny","reason":"..."}` on stdout and exit 0. This is the documented form [1], and
it removes the false warning.

Rejected: exit 2 with stderr only. It works (TESTED), but it is meant for hook errors. Rejected:
`ask`. The code accepts it, but the documentation does not describe it.

### D4. Deny mode must never lock a file

The earlier design keeps denying when the payload has no `session_id` (its D5). In deny mode, nothing
can then be remembered, so each retry is denied. This was harmless while the gate did nothing.

**Change**: in deny mode, a missing `session_id` allows the edit and prints a warning on stderr. This
applies to Gemini, Codex and Claude `--mode deny`. Claude `ask` mode does not change.

| Possible lock | Prevention |
|---------------|------------|
| No `session_id` | Allow with a warning (new) |
| Marker cannot be written | Allow with a warning (exists since v1.4.0) |
| Marker is damaged, old, or dated in the future | Deny once and rewrite the marker. The retry passes |
| The model writes the path in another form | Relative and absolute forms give one marker. Another form, such as a symlink, costs one more denial |
| The search is slow or the hook times out | The edit goes ahead |
| The model does not retry | The reason ends with "Then retry the edit." |
| Gemini loop detection | It needs five identical calls (SOURCE). One retry is safe |

### D5. Codex: a new `--platform codex` mode

1. Wire `PreToolUse` with the matcher `apply_patch` in `.codex/hooks.json`. Use a 10-second timeout
   and the same command form as the existing entries.
2. Read every file header in `tool_input.command`: `*** Add File:`, `*** Update File:`,
   `*** Delete File:` and `*** Move to:`. Resolve each path against `cwd`.
3. Remove safe files and files that already have a marker. Search for importers of the rest.
4. If any file has importers, write a marker for **each** such file and deny **once**. The reason
   lists all of them. One retry then passes for the whole patch.
5. Deny with exit 2 and the reason on stderr.
6. Allow silently if `review_only` or `tool_target_is_remote` is true, or if the patch has no
   readable file header.
7. Limit all searches in one call to 6 seconds in total. Allow the files that were not searched.
   Otherwise a large patch could pass the hook timeout.

A marker write failure for any file allows the whole patch, with a warning. Otherwise that file
would block every retry.

### D6. What the user sees

- **Gemini CLI**: the first edit of a file with importers shows an error that starts with
  `[GATEGUARD]`. The agent investigates and tries again. The normal approval question then appears.
  Files without importers show nothing.
- **Codex CLI**: the same, once per patch. After the update, each user must review the changed
  `hooks.json` once with `/hooks`. Until then, the new gate does not run.

## What belongs in which change

| Change | Contents | Reason |
|--------|----------|--------|
| **A. Gemini fix** (root) | D1 to D4, and the Gemini statements | Requested. Small, and tested |
| **A-T. Variant settings** (templates) | The matcher in 17 variant files | `CLAUDE.md` §9 forbids root and template edits in one task |
| **B. Codex gate** (root) | D5 and the Codex statements | New feature with a patch parser. It also makes every Codex user review the hooks again. It should be possible to revert it alone |
| **B-T. Codex variants** (templates) | `co-abap` and `co-architect` `.codex/hooks.json` | Same §9 rule. **Must merge before B** |

Separate tickets, not part of this design:

| Item | Reason |
|------|--------|
| Antigravity gate in `.agents/hooks.json` | The vendor documentation could not be read here |
| Hermes gate and corrected Hermes statements | It needs an installer for user settings, and an ADR-0088 amendment |
| PM dispatch gate on Gemini (`invoke_agent`) | A different gate. It never runs today, for a similar reason |
| Gemini `SessionStart` entry has the wrong shape, so Gemini discards it (TESTED) | A different hook |
| Gemini hook commands use `${CLAUDE_PROJECT_DIR:-.}`, which PowerShell does not understand (INFERRED from SOURCE) | It affects all Gemini hooks and the tools that compare commands |
| `delete-guard.ts` on Gemini uses exit 2 and shows the same false warning | A different gate |
| `generate-variant.ts` writes a Gemini `PostToolUse` entry. Gemini has no such event | A different tool |
| A check that variant matchers equal common | See "Validators" |
| zcode, OpenCode, and the Codex subagent statement | They need verification first |

## Delivery

### How a settings change travels

| From | To | Automatic? |
|------|----|-----------|
| Root `.gemini/settings.json` | `templates/common` | Yes. `/sync` step 4.5, domain `gemini-settings` |
| Root `.codex/hooks.json` | `templates/common` | Yes. `/sync` step 4.5, domain `codex-config` |
| Root hook scripts and `SCRIPTS.md` | `templates/common` | Yes. Steps 4.5 and 2.6 |
| `templates/common` | 17 variant `.gemini/settings.json` | **No**. `sync-variant-settings.ts` does not manage the GateGuard or `AfterTool` entries, and does not compare matchers |
| `templates/common` | 2 variant `.codex/hooks.json` | **No** |
| Template | Existing project, Gemini settings | Yes, by merge. The new entry is added and the old one stays. Gemini runs a repeated command once |
| Template | Existing project, Codex hooks | **No**. The policy is `ADD_IF_MISSING`. Existing projects do not get the Codex gate |

There are 19 `.gemini/settings.json` files: root, common and 17 variants. All have the wrong matcher.
`co-abap` also has a `settings.json.sample`, which has no hooks and needs no change.

### Order

1. **A**, then **A-T**. The order is not critical. A corrected matcher with the old script does
   nothing.
2. **B-T**, then **B**. The check `codex-hooks-parity` fails when a variant file lacks a common hook.
   If B merges first, template validation fails. An extra variant hook is allowed. With the older
   script, the new entry does nothing.
3. Merge each pull request before the next `/sync`, as `CLAUDE.md` requires. Pull request 2774 comes
   first.

### Validators

- Changing the Gemini matcher fails no check. **Forgetting** the variants also fails no check. The
  A-T task must therefore include the search in its acceptance criteria.
- `terminal.denyList` must stay byte-identical (check VA-11). Do not reformat the files.
- Every hook command must resolve through the project root (`hook-command-project-dir.test.ts`).
- `codex-hooks-parity` applies to B, as described above.

## Files to change

### Change A (root)

| File | Action | Description |
|------|--------|-------------|
| `scripts/hooks/gateguard-fact-force.ts` | modify | 1.4.0 → 1.5.0. D1, D3, D4 |
| `scripts/hooks/post-write-lifecycle-check.ts` | modify | 1.4.0 → 1.4.1. D1 |
| `.gemini/settings.json` | modify | Two matchers |
| `scripts/SCRIPTS.md` | modify | Version and note in both rows. No new row. Keep the `L0+L1` tag |
| `GEMINI.md` | modify | The tool names in "Platform Hook Support". One sentence: project hooks need a trusted folder |
| `CONSTITUTION.md` | modify | §11.2: the Gemini tool names, and the behavior without a `session_id` |
| `tests/unit/hook-gateguard.test.ts` | modify | See the test plan |
| `tests/unit/hook-post-write-lifecycle.test.ts` | modify | See the test plan |
| `CHANGELOG.md` | modify | One `[Unreleased]` entry |
| `docs/specs/` | modify | Run `bun scripts/spec-register.ts` for this document |

`/sync` generates the `templates/common` copies. Do not edit them by hand.

### Change A-T (templates only, high risk)

| File | Action | Description |
|------|--------|-------------|
| `templates/co-*/.gemini/settings.json` (17 files) | modify | The same two matchers. No other change |

### Change B-T (templates only)

| File | Action | Description |
|------|--------|-------------|
| `templates/co-abap/.codex/hooks.json` | modify | Add the `PreToolUse` entry |
| `templates/co-architect/.codex/hooks.json` | modify | Add the `PreToolUse` entry |

### Change B (root)

| File | Action | Description |
|------|--------|-------------|
| `scripts/hooks/gateguard-fact-force.ts` | modify | 1.5.0 → 1.6.0. D5 |
| `.codex/hooks.json` | modify | Add the `PreToolUse` entry |
| `scripts/SCRIPTS.md` | modify | One row |
| `CODEX.md`, `CLAUDE.md`, `GEMINI.md` | modify | The Codex rows. The gate needs trusted hooks. Desktop and IDE: keep prompt enforcement |
| `CONSTITUTION.md` | modify | §11.1 event table and §11.2 gate table |
| `skills/gateguard/SKILL.md` | modify | Add a Codex row, bump the version, and sync the mirrors |
| `tests/unit/hook-gateguard.test.ts` | modify | See the test plan |
| `CHANGELOG.md` | modify | One `[Unreleased]` entry |

The Codex row in `templates/common/docs/context.md` is a template edit. Add it to a later template
task, after B.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None in the default `ask` mode. `--mode deny` allows an edit that has no `session_id` | `gateguard-fact-force.ts` |
| Antigravity (GEMINI.md) | None. It ignores the `hooks` block, and the shared keys do not change | N/A |
| Gemini CLI | The gate and the lifecycle check start to work | Both scripts, `.gemini/settings.json` |
| Codex | Change A: none. Change B: a gate on `apply_patch`, after a hook review | `.codex/hooks.json` |
| Hermes, Z.AI, DeepSeek, zcode | None. Agents apply the gate themselves | N/A |
| templates/common | Generated by `/sync`. The variants need separate tasks | Settings, two scripts, `SCRIPTS.md` |

## Trade-offs

- **Two changes instead of one.** This costs one more pull request. It keeps the Codex parser and the
  hook review apart from a small fix.
- **Allow when state is missing.** GateGuard is a reminder, not a security boundary. A missed reminder
  is better than a locked file.
- **Deny instead of ask on Codex.** The user does not take part. Codex has no working alternative.

## Test plan

Each test sets `GATEGUARD_STATE_DIR` to a new temp directory.

### Change A

| # | Case | Expected |
|---|------|----------|
| 1 | Gemini `replace` payload with `file_path`, twice | First: exit 0, `decision` is `deny`, the reason ends with the retry sentence. Second: exit 0, empty stdout |
| 2 | Case 1, but the retry uses an absolute path | Allowed |
| 3 | Gemini `write_file` payload for a file without importers | Exit 0, empty stdout, no marker |
| 4 | Gemini, no `session_id` | Exit 0, empty stdout, warning on stderr |
| 5 | Claude `--mode deny`, no `session_id` | Exit 0, warning on stderr |
| 6 | Claude `ask`, no `session_id` | `ask` every time (unchanged) |
| 7 | Gemini, state directory is a regular file | Exit 0, no `decision`, warning on stderr |
| 8 | Lifecycle check, Gemini, agent file with an old `last_updated`: relative path, then absolute path | A warning each time |
| 9 | Lifecycle check, Gemini, file outside the repository | Exit 0, no lifecycle warning |
| 10 | Both root Gemini matchers, as regular expressions | They match `write_file` and `replace`. They do not match `read_file` or `mcp_x_replace` |

Existing tests that must change: the Gemini cases use `path`, and expect exit 2. The Claude deny case
has no `session_id`. Also correct the "per-process" comment.

Case 10 is important. The unit tests passed while the matcher was wrong, because no test read the
settings file.

### Change B

| # | Case | Expected |
|---|------|----------|
| 11 | Patch with two files that have importers, twice | First: exit 2, both files on stderr. Second: exit 0 |
| 12 | Patch with one marked file and one new file with importers | Denied. Only the new file is listed |
| 13 | Add, Delete and Move headers | Each path is read |
| 14 | `review_only` true, or `tool_target_is_remote` true | Exit 0, no marker |
| 15 | Empty patch, or a patch without headers | Exit 0 |
| 16 | A header text inside a changed line, such as `+*** Update File: x` | Not read as a header |
| 17 | No `session_id` | Exit 0, warning on stderr |

### Live check

Repeat the Gemini run (deny, retry, silent) with the final files, in a trusted folder. For B, do the
same with Codex and the real script. The method is in "Evidence labels".

## Acceptance criteria

- [ ] In a live Gemini CLI run, the first edit is denied with the reason and the retry passes.
- [ ] That run shows no "hook failed" warning for GateGuard.
- [ ] No deny-mode condition in D4 blocks the same edit twice.
- [ ] After A-T, `grep -rl "multi_replace_file_content" --include=settings.json .gemini templates`
      finds nothing.
- [ ] After B, a live Codex CLI run denies a two-file patch once, and the retry passes.
- [ ] After each change, the unit tests, `bun scripts/validate-templates.ts` and
      `bun scripts/audit.ts` pass.

## Coverage gaps (CONSTITUTION §11.0)

| Surface | Reason | Fallback | Ticket |
|---------|--------|----------|--------|
| Antigravity | Vendor documentation not verified | Prompt | To be filed |
| Codex Desktop, IDE extension | Behavior UNKNOWN | Prompt | To be filed |
| Existing Codex projects | Upgrades do not change `.codex/hooks.json` | Prompt | To be filed |
| Hermes | Hooks live in user settings | Prompt | To be filed |
| zcode | No hook documentation found | Prompt | To be filed |

## Open questions for the user

1. **Gemini.** Fix the gate (recommended), or only correct the documents? ADR-0111 says that nobody
   on the team uses Gemini CLI.
2. **Variants.** Approve the edit of 17 variant settings files? Without it, new projects keep the
   gate that does nothing.
3. **Codex.** Approve the new gate as its own change (recommended)? Each Codex user must review the
   hooks once.
4. **Missing `session_id` in deny mode.** Allow the edit with a warning (recommended)? This changes
   one approved rule of the earlier design.
5. **Tickets.** File the separate items? For Antigravity, please also allow the host
   `antigravity.google` in the network settings.

## Follow-up backlog resolution (2026-12-27)

Tickets `T-20261227-015` through `T-20261227-025` (created from this design's separate-items table)
were implemented in one follow-up batch after A, A-T and B-T:

| Ticket | Outcome |
|--------|---------|
| T-20261227-015 | Antigravity vendor contract verified; `gateguard-fact-force.ts` v1.6.0 `--platform antigravity` + `.agents/hooks.json` (root and `templates/common`, delivered via `workspace-customizations`); statements corrected |
| T-20261227-016 | Hermes `pre_tool_call` gate: `gateguard-fact-force.ts --platform hermes` + `scripts/install-hermes-hooks.ts` (`--dry-run`/`--apply`/`--uninstall`, first-use consent untouched) + `helpers/hermes-hooks-edit.ts`; ADR-0088 Amendment 2 and statements corrected |
| T-20261227-017 | Gemini dispatch tool corrected to `invoke_agent` in `.gemini/settings.json` (root/common/17 variants), `pm-dispatch-gate.ts` v1.4.0 (legacy `invoke_subagent` accepted), GEMINI.md and CONSTITUTION §11.2 |
| T-20261227-018 | All 19 `.gemini/settings.json` SessionStart git-hooks entries wrapped in `{hooks:[...]}`; `gemini-hooks-parity` rejects flat entries |
| T-20261227-019 | Gemini hook commands use `$GEMINI_PROJECT_DIR` (Gemini expands it per shell, including PowerShell; vendor source `hookRunner.ts` verified); command/target tools updated |
| T-20261227-020 | `delete-guard.ts` v1.3.0 Gemini denials print decision JSON on stdout with exit 0 |
| T-20261227-021 | `generate-variant.ts` v1.22.0 writes Gemini `AfterTool` with `^(write_file|replace)$` and `$GEMINI_PROJECT_DIR --platform gemini` |
| T-20261227-022 | `validate-templates.ts` v1.104.0 `gemini-hooks-parity`; `sync-variant-settings.ts` v1.7.0 syncs managed matchers; 17 variant `.gemini/settings.json` repaired |
| T-20261227-023 | Verified: zcode has hooks (`.zcode/config.json` + plugin hooks, trust grant required); OpenCode has JS plugin hooks (`tool.execute.before`/`after`, no config hooks file); Codex source has `spawn_agent`; registry/docs corrected |
| T-20261227-024 | Verified UNKNOWN/unfixed upstream: Codex Desktop/IDE pre-edit hook behavior has an open upstream report of skipped `PreToolUse`; CODEX.md keeps prompt enforcement, no automatic claim |
| T-20261227-025 | `upgrade-policy.ts` v1.72.0: `.codex/hooks.json` joins `JSON_MERGE_FILES`; existing projects receive hook changes by union merge, project-only hooks preserved |

### Vendor verification log (2026-12-27)

- Antigravity hooks: <https://antigravity.google/docs/hooks> (native `hooks.json` named-hook format, `.agents/hooks.json`, active tool names `read_file`/`write_file`/`edit_file`, payload `toolCall.name`/`toolCall.args.Path`/`conversationId`/`cwd`, output `{"decision":"deny","reason":...}` on exit 0, command runs via `sh`/`cmd.exe` with working directory = hooks.json directory, folder trust required). Also <https://antigravity.google/docs/ide/extensions/acp> (hook cwd is the hooks.json directory).
- Hermes shell hooks: vendored `hermes-agent` 0.19.0 `apps/docs/content/en/user-guide/features/hooks.md` and `agent/shell_hooks/{spec,wire,runner,spawn}.py` (`hooks:` in `~/.hermes/config.yaml`, `pre_tool_call`, stdin `{hook_event_name,tool_name,tool_input,session_id,cwd,profile,extra}`, stdout `{"action":"block","message":...}` or exit 2, first-use consent allowlist).
- zcode hooks: <https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/09-hooks.md> (`<repo>/.zcode/config.json` `hooks.enabled: true`, `zcode hooks trust grant` required for project hooks, plugin `hooks/hooks.json`).
- OpenCode plugin hooks: <https://opencode.ai/docs/plugins/> and the plugin API reference (`tool.execute.before` / `tool.execute.after` via `.opencode/plugins/` or `opencode.json` plugin entries; no config hooks file).
- Codex subagent tool: <https://github.com/openai/codex> tag `rust-v0.180.0` — `codex-rs/core/src/tools/handlers/multi_agents/spawn.rs` (`spawn_agent` v1) and `multi_agents_v2/spawn.rs`.
- Codex Desktop/IDE pre-edit hook behavior: <https://github.com/openai/codex/issues/26751> (function-call `apply_patch` bypasses the apply_patch hook route; open). No claim of automatic pre-edit hook coverage on Desktop/IDE.
- Gemini CLI project-dir expansion: `@google/gemini-cli-core` 0.74.1 `packages/core/src/hooks/hookRunner.ts` (`expandCommand` replaces `$GEMINI_PROJECT_DIR`/`$CLAUDE_PROJECT_DIR` with shell-escaped `cwd`; PowerShell appends exit-code propagation) and `docs/hooks/index.md` (`$GEMINI_PROJECT_DIR`).
- Gemini CLI tool names: `invoke_agent` (not `invoke_subagent`), `write_file`/`replace`, event `AfterTool` (no `PostToolUse`).

## References

Read on 2026-12-27:

1. Gemini CLI hooks reference:
   <https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md>, and the npm
   packages `@google/gemini-cli` and `@google/gemini-cli-core` 0.74.1
2. Gemini CLI file system tools:
   <https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/file-system.md>
3. Claude Code hooks reference: <https://code.claude.com/docs/en/hooks>
4. Codex source, tag `rust-v0.180.0`: <https://github.com/openai/codex/tree/rust-v0.180.0/codex-rs>
5. Hermes: PyPI package `hermes-agent` 0.19.0, file `agent/shell_hooks.py`

Seen only in search results, not verified:

6. Codex reports: <https://github.com/openai/codex/issues/26751> (Desktop edits skip the hook) and
   <https://github.com/openai/codex/issues/27833> (a denial that is not applied, older version)
7. Hermes hooks page: <https://hermes-agent.nousresearch.com/docs/user-guide/features/hooks>
8. Antigravity documentation: <https://antigravity.google>
