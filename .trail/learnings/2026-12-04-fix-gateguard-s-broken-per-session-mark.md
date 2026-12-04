---
title: "Fix GateGuard's broken per-session ask dedup; hold ticket-store drift separately"
author: Mark
date: 2026-12-04
branch: main
cost: { minutes: 13, tokens: 311324 }
id: l-f68c3df6
scope: repo
status: active
src: agent
touches:
  - CHANGELOG.md
  - scripts/hooks/gateguard-fact-force.ts
  - scripts/SCRIPTS.md
  - CLAUDE.md
  - tests/unit/hook-gateguard.test.ts
  - templates/common/scripts/SCRIPTS.md
---

## Decided
Fixed GateGuard's PreToolUse hook so "first edit per file per session" actually works: it was asking on every edit (not just the first) because its in-memory Map reset on every process respawn. Added session_id-keyed persisted state (tmp-dir JSON marker, same pattern as pm-role-bootstrap/pm-dispatch-gate). Also investigated PM dispatch gate: it already works correctly via its own session marker, so left untouched. Held committing/sync: discovered an unrelated pre-existing blocker (14 ticket IDs cited in memory/2026-11-27..29.md resolve in no store/archive, tripping dev-sync's FATAL step 3.87 ticket-store memory-drift check) and the user chose to defer investigating it rather than fix it now.

## Tried and ruled out
- Disabling/removing GateGuard or PM dispatch gate hooks entirely to stop popups: ruled out — these are intentional fleet-wide governance controls (CLAUDE.md), and removing them would affect other sessions/users sharing the same .claude/settings.json.
- Attempting to restore/fabricate the 14 missing ticket files to unblock /sync: ruled out — matches a standing caution (never restore redacted ticket data without verifying it wasn't deliberately removed); out of scope for a popup-reduction task.

## Watch out
- /sync cannot complete (no commit/push/PR) until the ticket-store drift (14 missing T-ids from Nov 27-29 memory logs) is resolved — this blocks ANY future sync attempt from this checkout, not just this session's changes.
- The GateGuard fix only activates when the hook payload carries session_id; standalone/no-session_id invocations (tests) keep the old in-memory-only (effectively "always ask") behavior by design, so this is a no-op outside real Claude Code sessions.

In the code:
- File: scripts/hooks/gateguard-fact-force.ts (v1.3.3 -> v1.4.0)
- File: scripts/SCRIPTS.md (version row updated)
- Pending/uncommitted: .claude/settings.json, CHANGELOG.md, .trail/learnings/2026-12-04-reduce-claude-code-permission-popups-via-mark.md
