# Design: Runner Topology Integrity Guard (Orca `workspaceMode`)

- **Spec id**: `2026-12-19-runner-topology-integrity-guard-design`
- **Date**: 2026-12-19
- **Status**: implemented
- **Source**: 2026-12-19 03:00 KST batch runner incident (`run 10` completed without creating ledger, log, reports, or PR)
- **Related**: ADR-0105; `docs/designs/2026-12-15-runner-canary-shared-state-design.md`; `docs/designs/2026-12-15-orca-runner-production-activation-design.md`; `scripts/verify-prompt-integrity.ts`; `prompts.manifest.json`; Orca automation `599d872c-0205-44c3-b43c-a85bfb71853a`

## 1. Incident and root cause

The 2026-12-18 live prompt sync (v11 → v12) used `orca automations edit <id> --prompt …` without `--workspace-mode`. The edit reset the automation's saved `workspaceMode` from `new_per_run` to `existing`, and `workspaceId` pointed back at the root checkout (`/Users/techcross/git/ai_workspace`).

The 2026-12-19 03:00 scheduled run (`run 10`) therefore launched directly in the existing root checkout, which another session had left on the feature branch `pr/20261218-artex-template-seed`. The runner checked the STEP 0 checkout invariant (`branch == repo default`) and stopped before mutation with a readiness report only. Because the run was recorded `completed`, missed-run recovery did not fire. Evidence: run 9 workspace was `auto-unified-03-00-batch-runner-production-ru-20261217T1800` (new-per-run), run 10 workspace was `pr/20261218-artex-template-seed`, and no 2026-12-19 `session-start.json`, ledger, log, or report existed before the manual re-run.

The live configuration was restored with `orca automations edit 599d872c-0205-44c3-b43c-a85bfb71853a --workspace-mode new-per-run`; the manual re-run (`run 11`) then executed in a fresh isolated worktree and completed STEP 0–J normally. The residual risk is silent recurrence on the next live prompt edit that omits `--workspace-mode`.

## 2. Decision

Extend `scripts/verify-prompt-integrity.ts` from prompt-bytes-only verification to prompt bytes **plus Orca execution topology**:

1. `readOrcaLivePrompt` reads the `workspaceMode` field from `orca automations show <id> --json` alongside `prompt` and returns it as `orcaTopology: { workspaceMode }` (missing/malformed → `"(missing)"`).
2. Export `ORCA_REQUIRED_WORKSPACE_MODE = "new_per_run"`.
3. Add alert verdict class `orca-topology-drift` to `VerdictClass` / `ALERT_CLASSES`. `classifyEntry` fails closed with this verdict when an Orca entry's live `workspaceMode` differs from `new_per_run`, evaluated before the hash arms so a matching prompt can never mask wrong topology. Alert side effects (exit 1, alert JSON, memory line, urgent ticket) are identical to existing alerts. ZCode entries carry no topology field and are unchanged.
4. Clean match details record the verified Orca topology (`; Orca workspaceMode new_per_run`); CLI usage documents the new alert class.
5. Operator procedure (also recorded as an addendum in `docs/designs/2026-12-15-runner-canary-shared-state-design.md`): every live prompt edit must pass `--workspace-mode new-per-run`, and `orca automations show <id> --json` must confirm `workspaceMode: new_per_run`. The 06:00 KST scheduled verifier and the runner's STEP 0 gate wrapper now alert/fail closed on drift automatically.

## 3. Scope and non-goals

- Scope: `scripts/verify-prompt-integrity.ts` v1.4.0, its unit test, `scripts/SCRIPTS.md`, `docs/lifecycle/scripts/verify-prompt-integrity.md`, design docs, `CHANGELOG.md`.
- Non-goal: verifying schedule, agent model, or enabled state. Those are operator/schedule configuration concerns; this guard covers the specific execution-topology invariant whose drift broke the fresh-worktree/shared-state control.
- No prompt bytes or `prompts.manifest.json` hash change; no template propagation (L0-only).

## 4. Tests and verification

- `tests/unit/orca-prompt-integrity.test.ts`: valid `new_per_run` response round-trips topology; `existing` and missing `workspaceMode` produce `orca-topology-drift` alerts (exit 1, `matchCount` 0) even when prompt bytes equal the manifest hash.
- Existing `tests/unit/verify-prompt-integrity.test.ts` verdict-class matrix remains green (ZCode entries unaffected).
- `bun scripts/verify-prompt-integrity.ts --no-ticket` against the live automation reports `1/1 match` with verified `workspaceMode new_per_run` after landing.
- Root `audit.ts`, `verify-scripts.ts --verify`, `lifecycle-sync-audit.ts`, and changed-path tests pass.
