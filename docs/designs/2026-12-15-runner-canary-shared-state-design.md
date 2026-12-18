# Runner Canary Hardening: Shared State Directory for Ledger and Stop Gate

- **Spec ID**: `2026-12-15-runner-canary-shared-state-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Scope**: `scripts/run-manifest.ts` v1.5.0 (L0-only), `scripts/SCRIPTS.md`,
  `docs/governance/automation-prompts/orca-runner-v11.snapshot.txt`,
  `prompts.manifest.json`, `docs/decisions/DEC-20261215-02.md`,
  `tests/unit/run-manifest-state-dir.test.ts`,
  `tests/unit/automation-lock-supervisor.test.ts`
- **Related**: ADR-0105; `docs/designs/2026-12-02-orca-unified-runner-safety-design.md`;
  `docs/designs/2026-12-15-orca-runner-production-activation-design.md`;
  `docs/decisions/DEC-20261215-01.md`; Orca automation `599d872c-0205-44c3-b43c-a85bfb71853a`

## Problem (canary findings)

The 2026-12-15 production activation passed static verification only. A
non-mutating canary rehearsal on the real host before the first scheduled run
found two blockers:

1. **Stale foreign-host shared lock.** `.pipeline-state/automation-unified-automation.lock`
   was left by `Mac-mini-6.local` (pid 59288, dead; `acquiredAt`
   2026-12-01T18:01:20Z) while the current host is `Mac-mini-7.local`. The real
   `automation-lock.ts hold unified-automation --state-dir <shared>` exited 1
   (`left by foreign host`) — STEP 0 fails closed and the scheduled run aborts
   as a no-op. Older stale locks from 2026-11-18/19 carry the same old hostname,
   confirming the machine rename.
2. **State-directory topology.** Production runs with Orca
   `workspaceMode: new_per_run`, so the runner's CWD is a fresh worktree under
   `/Users/techcross/orca/workspaces/ai_workspace/<run>` with no
   `.pipeline-state`. The lock owner already receives the shared absolute state
   path (`--state-dir /Users/techcross/git/ai_workspace/.pipeline-state`) and the
   host watchdog writes the stop file to that shared path, but prompt v10 called
   `stop-gate.ts --run-start <ISO>` without `--state-dir` and `run-manifest.ts`
   only used the CWD-relative `.pipeline-state`. Reproduced: with a live stop
   event in the shared state, `stop-gate.ts --run-start` from a fresh worktree
   CWD printed `no stop file` and exited 0 — the kill-switch was invisible, and
   the ledger would have been written into the throwaway worktree.

Canary passes (unchanged): prompt integrity live = manifest = v10 snapshot
(`82c11b9c…`), Orca schedule/agent/policy, `automation-lock.ts hold` lifecycle
(acquire → second holder refused → SIGTERM release), stale/foreign/corrupt
fail-closed, stop-gate matrix when `--state-dir` is passed (absent 0, pre-run 0,
live 1, corrupt 2), watchdog idle skip and live-event write.

## Decision

1. **`run-manifest.ts` v1.5.0 — global `--state-dir <absolute>` option.**
   Accepted anywhere in argv (also `--state-dir=<path>`), extracted before
   subcommand flag parsing, and used as `STATE_DIR`. A relative or missing path
   fails closed with exit 1. Absent the flag the behavior is byte-identical to
   v1.4.0 (tests and standalone callers keep the CWD-relative default).
2. **Prompt v11 (`orca-runner-v11.snapshot.txt`).** Adds the binding SHARED
   STATE DIRECTORY paragraph (every `.pipeline-state/...` path named in the
   prompt means the shared absolute directory) and passes
   `--state-dir /Users/techcross/git/ai_workspace/.pipeline-state` on every
   `run-manifest.ts` and `stop-gate.ts` command in the prompt (20 commands).
   `prompts.manifest.json` points the Orca entry at the v11 snapshot with its
   sha256; `orca-runner-v10.snapshot.txt` stays as the prior ratified generation.
3. **Stale lock recovery.** The lock holder was proven dead before removal:
   pid 59288 does not exist, the record is from 2026-12-01 (previous hostname,
   same `.pipeline-state` directory), the automation was disabled between the
   old runs and the 2026-12-15 activation, and no run was active. The stale
   record is removed once and the lock lifecycle rehearsal is repeated on the
   real shared state directory. No foreign or live lock is ever broken
   automatically by `hold`.
4. **Rollout.** The Orca automation is disabled during remediation, the
   repository change (manifest/snapshot/code) lands first, the live prompt is
   updated to the v11 bytes, the canary is re-run, and only then is the
   automation re-enabled.
5. **Windows test portability.** The `hold` SIGTERM graceful-release test is
   POSIX-only (`test.skipIf(process.platform === "win32")`): Windows
   `child.kill("SIGTERM")` terminates the process without delivering a catchable
   signal, which made the unit suite red on windows-latest.

## Alternatives rejected

- **Keep prompt v10 and rely on the agent `cd`-ing to the shared root.** The
  prompt already says "authoritative state and lock shared across all run
  worktrees"; an instruction-only convention left the stop-gate path
  CWD-dependent and already failed in rehearsal. Explicit flags are mechanical.
- **Make `stop-gate.ts` / `run-manifest.ts` resolve the main workspace root
  automatically.** A worktree carries its own script copy, so `import.meta.dir`
  resolves to the worktree; guessing from git metadata or environment couples
  the scripts to one checkout layout. An explicit absolute `--state-dir` matches
  the lock owner invocation already in the prompt.
- **Clear the stale lock and run without fixing the topology.** That would let
  the first production run proceed with an invisible kill-switch.

## Tests / verification

- `tests/unit/run-manifest-state-dir.test.ts`: init writes into the shared dir
  and leaves the worktree CWD untouched; `--state-dir=<abs>` form works and is
  stripped before subcommand parsing; relative/missing path exits 1.
- `tests/unit/automation-lock-supervisor.test.ts`: Windows skip for the
  SIGTERM-only assertion; POSIX behavior unchanged.
- Canary re-run after merge + live prompt update: prompt integrity match with
  live = manifest = v11 snapshot sha; hold acquire/refuse/SIGTERM/release on the
  real shared state directory; stop-gate and run-manifest shared-state checks
  from a fresh worktree CWD; Orca enabled with next run 2026-12-16 03:00 KST.

## 2026-12-19 addendum — topology drift incident guard

A 2026-12-18 live prompt sync (`orca automations edit <id> --prompt …` without
`--workspace-mode`) reset the automation's saved `workspaceMode` from
`new_per_run` to `existing`, so the 2026-12-19 03:00 run launched in the root
checkout on a foreign feature branch and stopped before mutation (no ledger,
log, reports, or PR). The live automation was restored to `new_per_run`; the
manual re-run then completed normally in a fresh isolated worktree.
`scripts/verify-prompt-integrity.ts` v1.4.0 now checks the live Orca
`workspaceMode === new_per_run` as part of prompt-integrity verification and
emits `orca-topology-drift` (exit 1) on drift. When updating the live prompt,
always include `--workspace-mode new-per-run` and confirm with
`orca automations show <id> --json`. Design
`docs/designs/2026-12-19-runner-topology-integrity-guard-design.md`.
