---
title: "Fix the node-not-found hook error per machine, never by editing the shared trail SessionStart hook line"
author: SungHyuk
date: 2026-12-02
branch: pr/20261201-091140-chore-templates-workspace-sync-3-files
cost: { minutes: 36, tokens: 194077 }
id: l-489f3c3a
scope: repo
status: active
src: agent
touches:
  - scripts/sync-variant-settings.ts
  - scripts/validate-templates.ts
  - AGENTS.md
  - agents/pm.md
---

## Decided
Hooks launched by a terminal-started Claude Code session can run without node on PATH, which prints "node: command not found" and a "hook failed" banner even when the hook ends with `|| exit 0`. Fix it per machine: put the absolute node path in the gitignored local settings file and in the user-level settings file. Leave the committed hook line alone.

## Tried and ruled out
- Wrapping the committed SessionStart hook in a `command -v node` guard: that line is a fleet-managed surface. It is propagated to variants and projects, parsed by the template hook-target validator, and fixed in wording by the trail fleet standard design. A root-only edit risks parity and audit failures and would need a design change plus fleet propagation.
- Setting PATH in the user settings `env` block: did not remove the error by itself.

## Watch out
The banner is cosmetic. The hook only prints trail's start-up notice, and `/sync` does not depend on node hooks. `trail init` can regenerate the local settings file and bring the bare `node` back. A node version bump breaks the absolute path.

In the code:
- .claude/settings.local.json (gitignored): hook commands use the absolute node path
- .claude/settings.json:118: managed trail SessionStart line, do not edit locally
- scripts/sync-variant-settings.ts (MANAGED_SUBSTRINGS) and scripts/validate-templates.ts (hook target extraction) consume that line
