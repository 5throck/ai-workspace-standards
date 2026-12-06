# orca-model-gate.ts Script Lifecycle

## Metadata

- **Script**: orca-model-gate
- **Status**: active
- **Version**: 1.1.1
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-07
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-12-07 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-12-04

## Description

PreToolUse (Claude) / BeforeTool (Gemini) Bash gate over raw Orca launches. A raw `orca agent launch`, `orca orchestration worker-start`, or `orca worktree create --agent` without an explicit `--model` is blocked in `ask` mode and directed to `bun scripts/orca-dispatch.ts`; the v1.1.0 route-aware guidance lists the generated platform vocabulary and route ids, and a dispatch that names `--model` but omits `--effort` takes the same ask path. SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-07 | production | production | v1.1.0 → v1.1.1 (ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change. L1 mirror republished to `templates/common/scripts/hooks/orca-model-gate.ts`. | automation-engineer |
| 2026-12-07 | production | production | v1.0.1 → v1.1.0 (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md §11/§15 — ADR-0114): route-aware guidance — the refusal message now carries the generated platform vocabulary and the `orca_routes` route ids — plus the `--model`-without-`--effort` ask path. L1 mirror republished to `templates/common/scripts/hooks/orca-model-gate.ts`. | automation-engineer |
| 2026-12-05 | production | production | v1.0.0 → v1.0.1: ask verdicts print the supported PreToolUse shape (`hookSpecificOutput.permissionDecision`) instead of a top-level `decision: "ask"`, which the harness reported as "PreToolUse:Bash hook failed". | automation-engineer |
| 2026-12-04 | — | production | v1.0.0 created (T-20261204-002 — design docs/designs/2026-12-04-orca-tier-model-dispatch-design.md §3.2): PreToolUse/Bash gate enforcing an explicit `--model` on the three raw Orca launch forms, blocking in ask mode with a pointer to `bun scripts/orca-dispatch.ts`. | automation-engineer |
