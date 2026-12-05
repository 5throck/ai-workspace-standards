# memory-union-verify test fixture speedup

## Problem

`tests/unit/memory-union-verify.test.ts` took ~108s on a local Windows host. The redo-chain fixture (`setupRedoChain`, used by ENUM-T1..T4) spawned about 110 git processes: 22 fillers x (checkout -b, add, commit, checkout, merge). Process spawn cost on Windows dominates. T-20261205-001/-002/-005 track the resulting timeouts.

## Approach

Test-fixture change only. The filler commits and `--no-ff` merge commits are written in one `git fast-import` stream (`fastImportFillers`), followed by one `git reset --hard main` to sync the worktree. The graph is unchanged: each filler branch commit has main's tip as its parent, and each merge commit has parents (main tip, filler commit). Dates match the old `isoAt(58 - i)` values, and the merge tree contains the filler file. Test assertions are untouched.

## Acceptance

- The same 69 tests pass with assertions unchanged.
- Runtime is materially lower: the ENUM group went from ~58s to ~25s.
- Production code and the test-runner budget are unchanged. The whole-file time is still dominated by other git fixtures.

## Round 2: remaining fixtures

Per-test profiling (`--reporter=junit`) showed about 60 tests at roughly 1.3-2.5s each, apart from ENUM-T1.

- `writeGitConfig` writes repo-local config straight into `.git/config`, replacing 3 `git config` spawns per repo (13 sites).
- `fastImportRepo` and `setupDroppingMergeRepo` build the shared base/side/main/merge-drops-C repo with 3 spawns (init, fast-import, reset) instead of about 14. They are used in 5 fixtures, and the merge-delivered fixture uses `fastImportRepo` directly. The resulting graph is the same, and the merge resolution tree is identical.
- Assertions are unchanged. All 69 tests pass.

Results (same host, noisy): the file went from ~108s originally to ~55-57s (runs of 55.0 and 56.9s; earlier runs in the 59-67s range). A git spawn costs about 58ms on this host. What remains is dominated by the production scan code under test: `unionScan`, `owedBlocks` and `listMemoryMerges` spawn log, diff-tree and show per merge. ENUM-T1 alone is about 15-20s, from 24 merges scanned twice. Fixtures cannot reduce that without changing what is tested.

The <50s target was not reached, so `FILE_TIME_BUDGETS` in `scripts/test-runner.ts` is left unchanged.
