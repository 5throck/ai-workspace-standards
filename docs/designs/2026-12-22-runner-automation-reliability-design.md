# Runner Automation Reliability — Detached Worktrees, Single-Writer Aggregate, STEP I Findings Verification

- **Status**: implemented
- **Date**: 2026-12-22
- **Scope**: Shared batch-runner machinery fixes for isolated per-run worktrees (`scripts/dev-sync.ts`, `scripts/skill-session-review.ts`) and STEP I admission verification (`scripts/run-manifest.ts`), plus L0/L1 script mirrors, registries and lifecycle records.
- **Related**: `docs/reports/2026-12-22-project-review-daily.md` (handoff items), `docs/designs/2026-12-14-skill-review-single-writer-design.md`, `docs/designs/2026-11-20-runner-hardening-integrity-design.md`, `docs/designs/2026-12-18-runner-scope-and-prompt-v12-design.md`.

## Context

The 2026-12-22 production runner executed in a clean isolated worktree detached at the
fetched `origin/main` because the shared workspace root already owns branch `main`.
Three automation defects surfaced:

1. `dev-sync.ts` recognized only `main`/`master` (not detached `HEAD`) as a starting
   point that should create a `pr/<timestamp>-<slug>` branch. On detached HEAD it
   committed to a nameless HEAD and `git push` failed with “The destination you
   provided is not a full refname”; the memory session marker also used a
   `detached-<sha>` key instead of the final PR branch.
2. `skill-session-review --aggregate` refused a detached HEAD (`detached_head`), so
   the runner's final sync (with `SKILL_REVIEW_AGGREGATE=1`) could not write the
   previous-day single-writer aggregate even though the worktree HEAD was exactly the
   fetched origin default commit.
3. `run-manifest gate-step-i` failed closed unconditionally on every ledger-v2 project
   because no canonical project-to-findings index was wired, so STEP I upgrade waves
   deferred every night for all 16 projects.

A fourth item (2026-12-21 missed run) was investigated and is not a code defect: the
Orca automation run 14 terminal snapshot shows the OpenCode Go weekly limit was
reached before any tool ran. The worker session never started; quota/provider choice
is an operator-side action.

## Decisions

### 1. Detached HEAD starts a planned PR branch (`dev-sync.ts` v1.67.6)
- Step 2 records `detachedHead` when `git symbolic-ref HEAD` fails or the branch name
  is `HEAD`/empty, then computes `plannedPrBranch` before writing the memory session
  marker, exactly as for `main`/`master`. The marker names the final PR branch.
- Step 5 treats a detached checkout (`currentBranch === "" || "HEAD"`) like
  `main`/`master`: it creates or switches to `plannedPrBranch` before staging,
  committing and pushing. Closed/merged PR checks remain for named non-default
  branches.
- L1 mirror `templates/common/scripts/dev-sync.ts` is byte-identical; lifecycle
  record and SCRIPTS rows updated.

### 2. Single-writer aggregate admits detached-at-origin-default (`skill-session-review.ts` v1.5.2)
- `checkAggregateGuard()` still requires `main`/`master` for named branches and
  corroborates `origin/HEAD`. For a detached HEAD it additionally resolves the
  fetched `origin/main` / `origin/master` (and `origin/HEAD`) ref and admits only
  when `HEAD` commit SHA equals that origin default commit.
- Detached HEADs ahead/behind/diverged from the origin default still fail closed with
  `detached_head`; non-default branches still refuse with `not_default_branch`; there
  is no override flag or env bypass. The single-writer property is preserved: only
  the default-branch commit (named or detached at that exact commit) can write the
  aggregate, once per date.
- Tests cover admitted detached-at-origin, refused detached-ahead, and existing
  non-default/detached refusals.

### 3. Canonical findings verification for STEP I (`run-manifest.ts` v1.7.0)
- The tracked governance ticket store `tickets/governance/T-*.yaml` is the canonical
  project-to-findings index (STEP E files findings there). On ledger v2, after the
  fresh review pass and scope-closure checks, `gate-step-i` scans non-closed tickets
  with `priority: high|urgent` whose content names the project token (word-bounded
  `co-*` match):
  - readable store, no such ticket → project remains `pass` (fresh review + scope
    closure + no unresolved finding ticket);
  - one or more such tickets → `fail` with the ticket ids in the gate row detail;
  - missing/unreadable ticket store or unparsable status/priority → `fail` closed
    (“cannot be independently verified”).
- Legacy ledgers without `mergeIntents` keep prior behavior. Existing fresh-review,
  stale, failed, missing-row, zero-project and scope-closure semantics are unchanged.
- Tests pin: admitted previous-night pass with empty store, blocked by an open
  high/urgent ticket naming the project, fail-closed when the store is absent; the
  older “cannot bypass” test is replaced by this canonical verification contract.

## Verification

- `bun test tests/unit/dev-sync-session-branch-marker.test.ts`
- `bun test tests/unit/skill-session-review-aggregate.test.ts`
- `bun test tests/unit/run-manifest-merge-intent.test.ts tests/unit/run-manifest-gate-step-i.test.ts tests/unit/run-manifest-runner-v12.test.ts`
- `bun scripts/audit.ts`, `bun scripts/validate-templates.ts`, `bun scripts/verify-scripts.ts --verify`, `bun scripts/lifecycle-sync-audit.ts`

## Residual / operator actions

- OpenCode Go weekly quota: switch the Orca automation launch model/billing (owner
  decision) or wait for quota reset; the 2026-12-21 missed night is recorded in daily
  reports and no code change can bypass the provider limit.
- `co-newbiz` PRs #1317/#1318 remain conflicting/red for project-side (human) merge.
- `tickets/governance` project matching is conservative whole-file token matching;
  tickets that describe a project only indirectly are not matched, and a high/urgent
  root ticket mentioning a project name can block that project (fail-closed).
