---
title: "Reduce Claude Code permission popups via allowlist, not auto-approve mode"
author: Mark
date: 2026-12-04
branch: main
cost: { minutes: 12, tokens: 120831 }
id: l-5978b58c
scope: repo
status: active
src: agent
---

## Decided
Added ~13 read-only Bash/MCP patterns to .claude/settings.json permissions.allow, derived by scanning the last 50 session transcripts for frequent tool calls, filtering to read-only ones.

## Tried and ruled out
- Switching session permission mode to auto-approve/bypassPermissions: ruled out because the recurring popups come from PreToolUse hooks (GateGuard, DeleteGuard, PM dispatch gate) that explicitly request "ask" confirmation via hook script exit codes — this is independent of Claude Code's permission-mode system, so auto-approve mode would not suppress them.
- Manually asking the user to list repeated commands: user chose automatic transcript analysis instead.

## Watch out
- Did not add git/gh read-only subcommands (git status/diff/log/branch, gh pr/run) to the allowlist even though high-frequency, per standing rule: a global allow rule would apply even in untrusted repos.
- Did not touch GateGuard/DeleteGuard/PM dispatch gate hooks — those still fire ask-mode popups regardless of the allowlist; user may want those addressed separately.

In the code:
- File: .claude/settings.json (permissions.allow)
