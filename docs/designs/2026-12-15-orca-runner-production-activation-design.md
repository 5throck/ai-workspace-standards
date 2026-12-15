# Design: Orca Runner Production Activation (2026-12-15)

- **Spec ID:** `2026-12-15-orca-runner-production-activation-design`
- **Status:** Implemented
- **Date:** 2026-12-15
- **Scope:** `scripts/automation-lock.ts` (v1.1.0, L0-only), `scripts/SCRIPTS.md` (L0-only), `tests/unit/automation-lock-supervisor.test.ts` (L0-only), `docs/governance/automation-prompts/orca-runner-v10.snapshot.txt` (L0-only), `prompts.manifest.json` (L0-only), `docs/decisions/DEC-20261215-01.md` (L0-only).
- **Related:** ADR-0105; `docs/designs/2026-12-02-orca-unified-runner-safety-design.md`; `docs/decisions/DEC-20261215-01.md`; Orca automation `599d872c-0205-44c3-b43c-a85bfb71853a`.

## Summary

The owner authorized enabling the Orca unified 03:00 batch runner in production
on 2026-12-15. This change makes the runner executable as a production job:

1. **F1 — long-lived lock owner.** `automation-lock.ts` gains a `hold <name>
   --state-dir <shared-absolute-path>` subcommand so the agent runner can own
   the shared `unified-automation` lock for its entire lifetime instead of a
   short-lived `acquire` process ID. `hold` fails closed on any existing
   lock (live, stale, foreign, corrupt), verifies ownership after acquisition,
   re-verifies ownership periodically, and releases only its own lock on
   SIGINT/SIGTERM.
2. **F2 — production prompt v10.** `orca-runner-v10.snapshot.txt` removes the
   disabled-draft banner and replaces the pre-start MANDATORY RELEASE GATE with
   binding in-run RELEASE CONTROLS: the `hold` lock owner at STEP 0, the
   installed launchd watchdog stop event, Orca-aware prompt-integrity
   reconciliation, and the eight detailed controls enforced by their steps.
   STEP J releases the lock via SIGTERM to `.pipeline-state/hold.pid` and
   verifies the lock is free.
3. **Governance registration.** `prompts.manifest.json` registers the v10
   snapshot and sha256; `DEC-20261215-01.md` records the owner authorization
   and accepted residual risks.
4. **Live activation.** Orca automation `599d872c-0205-44c3-b43c-a85bfb71853a`
   is renamed to production, given the v10 prompt, and enabled. Schedule
   (`0 3 * * *` Asia/Seoul), agent (`opencode/deepseek-v4.1-flash`) and
   missed-run policy (`run_once_within_grace`, 720 minutes) are unchanged.

## Requirements

1. `automation-lock.ts hold <name> --state-dir <abs>` requires the name and an
   absolute state dir, rejects unknown argv, acquires WITHOUT `breakStale`
   (fails closed on held-live/stale/foreign/corrupt), accepts
   `unified-automation` (the `acquire` refusal stays), verifies ownership,
   stays alive, detects ownership loss periodically and exits 1 without
   releasing another owner's lock, and on SIGINT/SIGTERM releases only its own
   lock (exit 0 on success, 1 on failure).
2. The v10 prompt changes only the owner-authorized production edits; all other
   bytes remain identical to v9 (including the `SKILL_REVIEW_AGGREGATE=1`
   clause).
3. The manifest Orca entry title/snapshot/sha256 match the v10 file and the live
   prompt; the coverage string records the activation.
4. Residual risks (STEP I gate and delivery verification remain in-run
   controls) are recorded in DEC-20261215-01.

## Design decisions

- `hold` reuses the existing `LockRecord` (pid/hostname/acquiredAt) and the
  existing `acquireLock`/`readLock`/`releaseLock` primitives rather than adding
  a new daemon or record schema; the lock stays in the shared
  `.pipeline-state` state directory configured by `--state-dir`.
- Ownership is checked by comparing the full record (pid, hostname, acquiredAt)
  against the owner read immediately after acquisition, matching the `run`
  path's release guard.
- No automatic stale takeover in `hold`: recovery from a killed holder is an
  operator/next-run decision, keeping the foreign-host safety rule intact.
- Prompt v10 deliberately keeps the historical v6 text untouched and changes
  only the amendment paragraphs and STEP 0/STEP J lock wiring.

## Alternatives rejected

- Keep `acquire` for the runner: it exits immediately, leaving no live owner
  and a stale-looking record while the runner works.
- Add `--break-stale` to `hold`: would silently break a foreign-host lock,
  which the safety design forbids.
- Enable v9 unchanged: it forbids production activation in its own text.

## Verification

- `bun test tests/unit/automation-lock*.test.ts`
- `bun scripts/typecheck.ts`
- `bun scripts/verify-scripts.ts --verify`
- `bun scripts/verify-prompt-integrity.ts --no-ticket` → Orca entry `match`
- `bun scripts/audit.ts`
- `orca automations show 599d872c-0205-44c3-b43c-a85bfb71853a --json`
