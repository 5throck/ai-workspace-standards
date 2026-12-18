# Automation Lock `--state-dir` and Foreign-Host Release Fix

- **Spec ID**: `2026-12-18-automation-lock-state-dir-release-fix-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Scope**: `scripts/automation-lock.ts` CLI option parsing and `releaseLock()` foreign-host guard; `tests/unit/automation-lock.test.ts`
- **Related**: `docs/designs/2026-12-15-runner-canary-shared-state-design.md` (shared state directory), `docs/designs/2026-09-26-runner-lock-retry-enforcement-design.md` (lock model)

## Problem

The production runner executes in a fresh per-run worktree whose relative
`.pipeline-state` is empty, while the lock owner and watchdog use the shared
`/Users/techcross/git/ai_workspace/.pipeline-state`. `automation-lock.ts` v1.1.0
parsed `--state-dir` only for `run` and `hold`:

1. `status <name> --state-dir <shared>` ignored the flag and read the
   script-relative default directory (the empty per-run worktree), so it could
   report `lock '<name>' is free` while the shared lock was held. The runner
   prompt requires verifying `status` reports free before finishing; only running
   from the shared workspace root worked.
2. `releaseLock()` refused a same-host live lock without `--force`, but removed a
   foreign-host lock unconditionally. This contradicts the fail-closed rule that a
   foreign-host lock must never be broken (achieve recovery only through an
   explicit `--force`).

## Decision

1. Accept `--state-dir <absolute-path>` (and `--state-dir=<absolute-path>`) on the
   plain subcommands `acquire`, `release` and `status`, with the same contract as
   `run`/`hold`: the value must be an absolute path; a relative or missing value
   exits 1 before any state mutation. `run`/`hold` parsing is unchanged (their
   argv contains a child command after `--` and keeps its own strict shape).
   `status` (with or without a name) and the no-name lock listing read the
   explicit directory; `acquire`/`release` pass it into the existing model
   functions. The default remains the script-relative `<workspace>/.pipeline-state`
   when the flag is absent.
2. `releaseLock()` returns the typed `foreign` refusal without touching the lock
   file when the record's hostname differs from the current host and `force` is
   not set. `--force` keeps the explicit recovery path. Same-host held-live and
   hold-own-release semantics are unchanged.

## Verification

- `bun test tests/unit/automation-lock.test.ts tests/unit/automation-lock-supervisor.test.ts`
  (new CLI tests: status/acquire/release with explicit state dir, relative or
  missing value fail closed, foreign-host release refused then forced).
- `bun scripts/verify-scripts.ts --verify` (v1.2.0 registry row).
- `bun scripts/audit.ts` and `bun scripts/validate-templates.ts`.
