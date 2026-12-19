# Design: Early `--body-file` language gate in dev-sync

- **Spec id**: `2026-12-19-dev-sync-early-pr-body-language-gate-design`
- **Date**: 2026-12-19
- **Status**: implemented
- **Source**: governance ticket `T-20261219-001` (learning from co-consult PR #186, merge `6d01e5aa97`)
- **Related**: `scripts/dev-sync.ts` v1.67.3 (L0+L1), `scripts/lib/language-guard.ts`, `tests/unit/dev-sync-pr-body-language-gate.test.ts`

## 1. Problem

`scripts/dev-sync.ts` read and language-checked an agent-written `--body-file` only at step 7, after step 2 wrote the memory session block and after step 5 committed and pushed the branch. A non-English PR body therefore exited 1 with a pushed branch and no PR; re-running `/sync` appended another memory block, so the workaround was to open the PR manually from the pushed branch (`co-consult` PR #186 evidence).

## 2. Change

Add an early `--body-file` language guard in `scripts/dev-sync.ts` immediately after the existing commit-message / PR-title language gate and before the pre-flight main-drift check, step 2 memory mutation, commit, and push:

- If `bodyFilePath` exists and its trimmed content is non-empty, run `hasNonEnglish` (the shared detector that also catches Japanese/Chinese).
- On a hit, print the same English-only error used at step 7 and exit 1 before any git mutation; a missing/empty body file keeps the existing step-7 fallback behavior.
- Keep the step-7 check unchanged as defense in depth for any corrupted/regenerated body path.
- Bump `dev-sync.ts` to 1.67.3 in the L0/L1 mirror and lifecycle/registry records.

## 3. Scope and non-goals

- Scope: `scripts/dev-sync.ts` (+ L1 mirror), its unit pin and lifecycle record, `scripts/SCRIPTS.md` (+ mirror), `CHANGELOG.md`.
- Non-goal: changing the PR-creation retry path or making step 7 resumable; early rejection removes the failure mode that motivated the workaround. No language-policy change: English-only remains per `CONSTITUTION.md` §3 and delivered `docs/context.md` §3.

## 4. Tests and verification

- `tests/unit/dev-sync-pr-body-language-gate.test.ts` pins the guard's content and its order before the memory session-block write, `git commit`, and `git push`, and confirms step 7 retains its late guard; shared detector behavior is checked directly.
- `tests/unit/dev-sync-hunk-staging.test.ts` version pin updated to 1.67.3.
- Root `audit.ts`, `verify-scripts.ts --verify`, `lifecycle-sync-audit.ts`, and `bun run test:unit` pass.
