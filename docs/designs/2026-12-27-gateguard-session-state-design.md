# GateGuard Session State: Ask Once per File per Session

- **Spec ID**: `2026-12-27-gateguard-session-state-design`
- **Status**: implemented (approved 2026-12-27 with option B; implemented 2026-12-27)
- **Date**: 2026-12-27
- **Owner**: architect (design), automation-engineer (implementation)
- **Scope**: `scripts/hooks/gateguard-fact-force.ts`, `scripts/hooks/post-write-lifecycle-check.ts`,
  their tests and registry rows, `CONSTITUTION.md` §11.2
- **Related**: `docs/designs/2026-10-17-pm-dispatch-gate-design.md` (marker pattern);
  `docs/adr/0021-platform-settings-parity-policy.md` A2.1 (first persistence attempt);
  `.trail/learnings/2026-12-04-fix-gateguard-s-broken-per-session-mark.md`

## Problem

GateGuard must ask once per file per session. Today it asks on every edit of a file that has
importers.

The hook stores "first edit seen" in an in-memory `Map`. Each tool call starts a new process, so
the `Map` is always empty. Two identical payloads with the same `session_id` both returned `ask`
(run on 2026-12-27, v1.3.5).

Two earlier attempts did not solve this:

| Attempt | Result |
|---------|--------|
| v1.2.0: state file keyed on the process ID | Never worked. Each call has a new process ID. Removed in v1.3.0. |
| 2026-12-04: state keyed on `session_id` | Never committed. |

The v1.3.0 changelog entry says that no payload carries a session identifier. That is not correct
for the current platforms. Both hook references list `session_id` as a common input field [1][2].

## Decision

Keep one small marker file per session and file, outside the repository. Write the marker at a
different time in each mode:

- **Ask mode** (Claude default): write the marker after the edit succeeds.
- **Deny mode** (Gemini, and Claude `--mode deny`): write the marker when the hook denies.

A valid marker makes the hook exit 0 with no output. The normal permission flow still applies,
because a silent hook does not approve the call [1].

### D1. Marker location and name

- Directory: `GATEGUARD_STATE_DIR`, or `<os.tmpdir()>/ai-workspace-gateguard` when it is not set.
  This matches `PM_GATE_STATE_DIR` and `DELETE_GUARD_STATE_DIR`.
- File name: `sha256(session_id + "\0" + absolute file path)` in hex, with the suffix `.marker`.
- The absolute path is `resolve(payload.cwd ?? process.cwd(), file_path)`, with `/` separators.
- Content: the write time in milliseconds, as text.

The name contains only hex characters, so untrusted input cannot cause path traversal. Do not
replace unsafe characters instead: two different inputs could then share one name.

Two spellings of one path (a symlink, or different letter case on Windows) give two markers. The
only effect is one extra question.

### D2. One file per marker

Parallel calls for different files write different marker files. No call reads, changes and
rewrites shared data, so no update is lost. A shared JSON file per session is rejected for this
reason.

Write to a temporary file, then rename it. A damaged marker does not parse, so it counts as absent.

Two parallel first edits of the same file can both ask. This is acceptable.

### D3. When the marker is written

`PreToolUse` runs before the user answers. The hook cannot see the answer.

| Option | After the user denies | Cost | Decision |
|--------|-----------------------|------|----------|
| A. Write when the hook asks | The next attempt passes GateGuard silently | One script | Rejected |
| B. Write after the edit, from the existing `PostToolUse` hook | The next attempt asks again | Two scripts, no settings change | **Recommended** |
| C. Write after the edit, from a new `PostToolUse` entry | The next attempt asks again | Two or more settings files per layer, and 17 variant copies | Rejected: delivery cost |
| D. Read the earlier answer from the transcript | The next attempt asks again | Depends on an undocumented file format | Rejected |

Option A turns a user's "no" into a pass. The risk is highest where edits need no other approval,
such as accept-edits mode. In a `-p` run nobody can answer, so Claude Code denies the call [1].
With option A, a simple retry would then pass.

Option B works because `PostToolUse` runs after a tool completes successfully [1]. A denied or
failed edit writes no marker.

Mechanism for option B:

1. `gateguard-fact-force.ts` gets a `--record` flag. It writes the marker, prints nothing, and
   always exits 0.
2. `--record` acts only when `hook_event_name` is `PostToolUse` and the payload has a `session_id`
   and a `file_path`.
3. `post-write-lifecycle-check.ts`, in Claude mode, first starts
   `gateguard-fact-force.ts --record` and passes its own stdin through. It ignores the result.
4. It does this only when `CLAUDE_PROJECT_DIR` is set. People also run this script by hand, and
   waiting for stdin would then block. The variable was not set in the Bash tool environment.
5. The child process has a 5-second limit.

All state code stays in one file. Root, `templates/common` and all 17 variants already wire this
`PostToolUse` hook for `Write|Edit`.

Known limits of option B:

- The `PostToolUse` hook is asynchronous. A very fast second edit can ask once more.
- Its matcher does not include `MultiEdit`. A file changed only through `MultiEdit` keeps asking.
- If a project removes the `PostToolUse` hook, GateGuard asks every time, as it does today.

### D4. Deny mode

Deny mode has no user answer. The contract is: deny, let the agent investigate, then accept the
retry. The hook must therefore write the marker when it denies. A marker written after a
successful edit would never exist, and the file would stay blocked.

This changes behavior. Today deny mode blocks every attempt, because no state survives. The
reason text must also tell the agent to retry after the investigation.

### D5. Failure behavior

| Condition | Ask mode | Deny mode |
|-----------|----------|-----------|
| No `session_id`, or not a non-empty string | Ask (unchanged) | Deny (unchanged) |
| Marker unreadable, damaged, expired, or dated in the future | Ask | Deny, then write a new marker |
| Marker cannot be written | Ask again next time | Allow, with a warning on stderr |

The last cell is deliberate. If deny mode cannot store the marker, each retry is denied and the
file can never be edited. State errors must not break editing.

No state error may cause a non-zero exit, except the intended exit 2 of a denial.

### D6. Lifetime

- A marker is valid for 7 days. `pm-dispatch-gate.ts` moved from 24 hours to 7 days because long
  sessions passed the shorter limit.
- In ask mode each successful edit rewrites the marker, so an active file does not expire.
- There is no cleanup step. Markers are a few bytes each and live in the OS temp directory.

### D7. Order of checks

Check the marker after the safe-path check and before the `git grep` search. Repeat edits then
skip a search that can take up to 3 seconds.

### D8. What GateGuard is not

GateGuard is a reminder, not a security boundary. A local user who can write to the state
directory can create markers. The PM markers have the same property.

## Platform findings

| Question | Status | Finding |
|----------|--------|---------|
| Does the Claude payload carry `session_id`? | VERIFIED (docs) | It is a common input field [1]. |
| Do Claude subagents share `session_id`? | INFERRED | The documented `SubagentStop` example pairs `session_id` with the parent transcript, and gives the subagent its own `agent_id` [1]. A local subagent transcript (CLI 2.1.358) also records the parent's session ID. A live `PreToolUse` payload was not captured. |
| Do in-process teammates share `session_id`? | UNKNOWN | They get an `agent_id` [1]. The session ID was not checked. |
| Does `session_id` survive `/clear`, compaction or resume? | UNKNOWN | The parts of the docs that were read do not say. A new ID only causes one more question. |
| Does the Gemini payload carry `session_id`? | VERIFIED (docs) | It is in the base input schema [2]. No live run was done. |
| Does GateGuard fire on Gemini CLI today? | INFERRED: no | See below. |

**Subagents.** Key the marker on session and file only. Do not add `agent_id`. The user answers
the question, and the user is the same person for all agents in the session. The effect is that a
subagent is not asked about a file that the session has already edited.

**Gemini.** Three defects exist before this change:

1. The hook reads `tool_input.path`. The Gemini `write_file` and `replace` tools send
   `file_path` [3]. A payload with `file_path` made the hook exit 0 with no check.
2. The matcher in `.gemini/settings.json` does not include `replace`.
3. On exit 2, Gemini uses stderr as the reason [2]. The hook writes the reason to stdout only.

These defects are out of scope. File one follow-up ticket. **Fix them only after this design
ships.** Without D4, correcting the field name would block every edit of a file with importers.

## Implementation Plan

### Files to change

| File | Action | Description |
|------|--------|-------------|
| `scripts/hooks/gateguard-fact-force.ts` | modify | 1.3.5 → 1.4.0. Add marker check, deny-time write and `--record`. Remove `_firstEditSeen`. Rewrite the header (below). |
| `scripts/hooks/post-write-lifecycle-check.ts` | modify | 1.3.0 → 1.4.0. Start the `--record` step in Claude mode. |
| `scripts/SCRIPTS.md` | modify | Update both hook rows: version and a one-line note. No new row. |
| `CONSTITUTION.md` | modify | §11.2 "State semantics": replace the per-invocation text. |
| `tests/unit/hook-gateguard.test.ts` | modify | See the test plan. |
| `tests/unit/hook-post-write-lifecycle.test.ts` | modify | See the test plan. |
| `CHANGELOG.md` | modify | One `[Unreleased]` entry. |
| `docs/specs/registry.json` | modify | Run `bun scripts/spec-register.ts` for this document. |

Header changes in `gateguard-fact-force.ts`:

- "Blocks first edit per file per process" becomes "per session".
- The "State semantics" paragraph describes the markers, the two write times, the 7-day limit,
  `GATEGUARD_STATE_DIR`, and the behavior without a `session_id`.
- The comment block above `_firstEditSeen` is removed with the `Map`.

### Delivery to L1 and projects

`CLAUDE.md` §9 forbids root and template edits in one task. The implementer edits root files
only. The `/sync` pipeline then generates the L1 copies in the same commit:

| Step in `dev-sync.ts` | Result |
|-----------------------|--------|
| 2.6 `generate-scripts-mirror.ts` | Both rows in `templates/common/scripts/SCRIPTS.md` |
| 4.5 `propagate-to-templates.ts --apply` | Both files in `templates/common/scripts/hooks/` |

Both rows already have the `L0+L1` tag, so the publish step includes them. Do not edit the L1
copies by hand. Projects receive the scripts through the version-gated `upgrade-project` pass,
which is why both version bumps are required.

If a project receives only one of the two scripts, GateGuard asks every time, as it does today.

One template file needs a separate task. `templates/common/docs/context.md` still says that state
persists "via PID-keyed file". That text is already wrong, and no publish step changes it.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | One question per file per session | Both hook scripts |
| Antigravity (GEMINI.md) | None. Antigravity does not run hooks, so agents apply the gate themselves. | N/A |
| Gemini CLI | None in practice until the follow-up ticket. The deny-then-retry path is ready for it. | `gateguard-fact-force.ts` |
| templates/common | Generated by `/sync`. One separate text fix. | Two hooks, `SCRIPTS.md`; later `docs/context.md` |

Cross-platform: use only `node:path`, `node:os`, `node:fs` and `node:crypto`. Hex names are valid
on Windows. On Windows a rename over an open file can fail; D5 covers that failure.

## Test plan

Every test sets `GATEGUARD_STATE_DIR` to a new temp directory and removes it afterwards. The
existing 8 cases stay unchanged. They have no `session_id`, so they also prove that the old
behavior remains.

`tests/unit/hook-gateguard.test.ts`:

| # | Case | Expected |
|---|------|----------|
| 1 | Ask twice, same session and file, no `--record` | `ask` both times (a denied edit asks again) |
| 2 | Ask, `--record`, then the same edit | Second edit: exit 0, empty stdout |
| 3 | After `--record`: another session, then another file | `ask` for each |
| 4 | No `session_id`; also empty and numeric values | `ask` every time; state directory stays empty |
| 5 | Relative path and absolute path of one file | Same marker |
| 6 | `session_id` of `../../x`, and a `file_path` with `..` | All files are inside the state directory, with hex names |
| 7 | Marker is empty, not a number, older than 7 days, or in the future | `ask` |
| 8 | State directory path is a regular file, ask mode | `ask`, exit 0 |
| 9 | State directory path is a regular file, deny mode | Exit 0, warning on stderr |
| 10 | 20 parallel `--record` calls for different files | 20 valid markers |
| 11 | Gemini (`path` field): same payload twice | First exit 2, second exit 0 |
| 12 | Claude `--mode deny`: same payload twice | First exit 2, second exit 0 |
| 13 | `--record` with malformed JSON, or with a `PreToolUse` event | Exit 0, no output, no marker |

`tests/unit/hook-post-write-lifecycle.test.ts`:

| # | Case | Expected |
|---|------|----------|
| 14 | Claude mode, `CLAUDE_PROJECT_DIR` set, `PostToolUse` payload | Marker exists |
| 15 | Claude mode, `CLAUDE_PROJECT_DIR` not set | No marker; the script does not wait for stdin |

Case 8 uses a regular file because permission bits do not stop the root user in CI containers.

Manual check in a live Claude Code session: deny the first edit and retry (asks), approve and edit
again (silent), then edit the same file from a subagent (silent). The last step also settles the
INFERRED subagent finding.

## Acceptance criteria

- [ ] After one approved edit, later `Edit` or `Write` calls on that file in the session do not ask.
- [ ] After a denied edit, the next attempt asks again.
- [ ] A payload without `session_id` behaves as in v1.3.5.
- [ ] No state error blocks an edit.
- [ ] All existing and new tests pass, and `bun scripts/audit.ts` passes.
- [ ] After `/sync`, the root and L1 copies of both hooks match.

## Open questions for the user

Answered on 2026-12-27: option B is approved. The Gemini follow-up ticket is not approved and was not
filed.

1. **Marker timing.** Approve option B (a denied edit asks again)? Option A is smaller, but a
   denied edit then passes on the next attempt.
2. **Gemini follow-up.** File the ticket for the three Gemini defects? It makes the gate active on
   Gemini CLI, probably for the first time.

## References

Read on 2026-12-27:

1. Claude Code hooks reference: <https://code.claude.com/docs/en/hooks>
2. Gemini CLI hooks reference:
   <https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md>
3. Gemini CLI file system tools:
   <https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/file-system.md>
