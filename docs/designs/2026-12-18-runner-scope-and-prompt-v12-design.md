# Design: Runner Scope Closure, Prompt v12 Controls, and Contained-Run Platform Hardening

- **Spec id**: `2026-12-18-runner-scope-and-prompt-v12-design`
- **Date**: 2026-12-18
- **Status**: implemented
- **Source**: governance tickets `T-20261218-005`, `T-20261218-006`, `T-20261218-007`
- **Related**: `docs/designs/2026-12-02-orca-unified-runner-safety-design.md`; `docs/designs/2026-12-15-runner-canary-shared-state-design.md`; `docs/designs/2026-12-07-stable-operational-readiness-design.md`; `docs/governance/automation-prompts/orca-runner-v12.snapshot.txt`; `prompts.manifest.json`

## 1. Objective

Close the three 2026-12-18 runner governance tickets in one checked-in change set:

1. **T-20261218-005 — STEP I scope closure.** `Projects/co-newbiz` is an unpromoted Phase A L3 prototype (disposition (c), `T-20261207-022`) with no `templates/co-newbiz` directory. Record an explicit, machine-readable class so STEP I no longer re-litigates the same mismatch every night.
2. **T-20261218-006 — runner prompt v12.** The 2026-12-18 self-audit found (a) carryover and 2e learning-extraction overflow existed only as daily-report prose, (b) `run_start` was recorded about 2.5 minutes after session start, and (c) `STEP_C` was marked complete before Friday FULL domain reviews and the daily report were collected. Persist carryover, capture the session-start clock first, and refuse step completion before evidence exists.
3. **T-20261218-007 — contained-run Windows/POSIX hardening.** `scripts/contained-run.ts` did not await the scratch `.gitconfig` write, probed node with `/bin/sh` and slash slicing, joined `PATH` with `:` and hard-coded POSIX system dirs, and used `process.kill(-pid)` regardless of platform.

## 2. Decisions

### 2.1 Scope closure registry and ledger evidence (T-005)

- Add `docs/scope-closure.json` as the tracked SSOT for fleet projects without a variant template. Allowed classes are `worktree-mirror`, `host-only`, and `phase-a-prototype`; `co-newbiz` is declared `phase-a-prototype` (T-20261207-022; templates/co-newbiz remains intentionally absent).
- `scripts/run-manifest.ts` v1.6.0 adds `scope-check --project <p> [--root <path>]`: it resolves the project's declared variant from `Projects/<p>/variant.json` or `template-version.txt`, accepts `templates/<variant>` (class `template`) or a declared class from `docs/scope-closure.json`, and appends a `scopeChecks[]` row to the run manifest. An unclassified/unknown/malformed result fails closed (exit 1).
- New ledgers initialize `scopeChecks: []`; `gate-step-i` requires each submitted project's latest `scopeChecks[]` row to pass when that array exists. Legacy/test ledgers without `scopeChecks` keep their prior behavior.

### 2.2 Session-start clock, persisted carryover, evidence-gated completion (T-006)

- `run-manifest.ts session-start --run <id>` writes `<state-dir>/session-start.json` and prints the captured ISO timestamp. `init` consumes that timestamp (`started`, `startedSource: "session-start"`), and the prompt runs `init --require-session-start`, which fails closed if the capture is missing or belongs to another run.
- `run-manifest.ts carryover --action add|list|done` persists overflow items in `<state-dir>/runner-carryover.json`. `add` computes `dueDate` mechanically as the created KST date plus `--deadline-days` (default 1); `list` returns open items ordered by `dueDate` then sequence with computed `overdue` flags against `--as-of` (KST today default); `done` resolves an item. The prompt requires carried waves and 2e overflow to be recorded through this command and read at STEP 0.
- `step --status complete` requires one or more `--evidence <path>` files that exist and are non-empty, stores them on the `steps[]` row, requires the preceding pipeline component to be terminal (`complete`/`failed`/`skipped-budget` or a step-level `skippedBudget` row), and requires `STEP_C` specifically to name `docs/reports/<YYYY-MM-DD>-project-review-daily.md` as evidence after the reviews are collected.
- Prompt v12 (`docs/governance/automation-prompts/orca-runner-v12.snapshot.txt`) carries the new STEP 0 ordering, scope-check command/classes, evidence-gated step boundary commands, and persisted carryover instructions. `prompts.manifest.json` updates the Orca entry hash and snapshot path in the same change set.

### 2.3 Contained-run platform helpers (T-007)

- `scripts/contained-run.ts` v1.3.2 awaits `Bun.write(gitConfig, ...)`, resolves node via `Bun.which("node")` and directories via `path.dirname`, joins PATH through exported `containedPath()` using `path.delimiter`, uses platform-appropriate system directories (Windows `SystemRoot\System32`; POSIX `/usr/bin` etc.), and kills timeouts with `taskkill /pid <pid> /T /F` on Windows while keeping process-group SIGKILL on POSIX. `detached` is enabled only on POSIX.
- Unit coverage in `tests/unit/contained-run-env.test.ts` pins `containedPath()` with `:` and `;` and `resolveNodeDir()`.

## 3. Acceptance

- `bun test tests/unit/run-manifest-runner-v12.test.ts tests/unit/run-manifest-*.test.ts tests/unit/contained-run-*.test.ts` passes.
- `bun scripts/run-manifest.ts scope-check --project co-newbiz` against a fresh ledger records a passing `phase-a-prototype` row; unclassified projects fail closed.
- `prompts.manifest.json` Orca entry hash equals the SHA-256 of `orca-runner-v12.snapshot.txt`; `verify-prompt-integrity.ts` exec closure remains satisfied (no unlisted script refs).
- Root `audit.ts`, `verify-scripts.ts --verify`, and template validation stay green.
