# repo-integrity.ts Script Lifecycle

## Metadata

- **Script**: repo-integrity (scripts/lib/repo-integrity.ts)
- **Status**: active
- **Version**: 1.2.1
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-11
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-11-09 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-11-09

## Description

Repository-config integrity guard: `snapshotRepoConfig(root?)` (sorted `git config --local --list` lines plus the effective `core.bare`), `diffRepoConfig(before, after)` (pure added/removed/changed, order-insensitive and multi-value aware), and `assertWorkTreeHealthy(root?)` (one-line refusal carrying the exact repair command when the tree is not usable). Closes the second corruption mode of the 2026-11-09 incident — worktrees share the main `.git/config`, so a redirected `git config` write is repo-wide. Every git spawn inside runs under `gitCleanEnv()`. L0+L1 delivered (the delivered `hooks/pre-push.ts` imports it). SSOT: `scripts/SCRIPTS.md` registry row (`lib/repo-integrity.ts`), spec `docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md` §11.

## Phase History

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-11 | production | production | v1.2.1 (T-20261202-020): operator-identifier redaction landed in the classification prose (catch-up row for the template bump-first discipline — lifecycle-sync-audit Check J required a version-token advance for the content edit carried in the staged redaction set; no behavioral change). | automation-engineer |
| 2026-12-04 | production | production | v1.2.0 (T-20261202-024, design docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md §3.1): classifyRepoConfigDelta(delta, ownBranchSection) — the delta TIER for dev-sync 4.88 Arm 1: benign-concurrent (every row exactly branch.<subsection>.merge|remote with a foreign, exact-case-sensitive subsection) vs fatal fail-closed (core.*/user.*/remote.*/url.*/credential.*/gpg.*/alias.*/extensions.*/include.*, own-branch mutations, non-merge/remote branch keys, unknown own branch — fatal-conservative per design §7); ownBranch captured into the OPTIONAL RepoConfigSnapshot field via git branch --show-current; same version adds parseWorktreeList(porcelain, cwd) — the PURE worktree-porcelain parser (main/linked/bare-main/outside, main checkout root exposed as the mirror --from source) behind dev-sync step 3.865's detection. No skip env var. Unit-pinned by the classifyRepoConfigDelta + parseWorktreeList describes in tests/unit/repo-integrity.test.ts. | automation-engineer |
| 2026-11-09 | production | production | v1.1.0 (spec docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §3, T-20261109-002): corruption-MODE-1 detector + worktree-scope snapshot — ROGUE_IDENTITY_EMAIL_PATTERNS (seeded `/^test@example\.com$/i`, author AND committer, case-insensitive; extend by one commented literal + census re-run, NEVER a skip env), pure filterRogueCommits over one `git log` spawn, scanRogueCommitsInRange/scanRogueCommits (fail-closed), resolveRogueScanBase (upstream → origin/main → refuse), rogueScanRefusalLines (one derivation for both callers); snapshotRepoConfig gains worktreeEntries gated on the extensions.worktreeConfig probe (extension off → `[]`; on + no config.worktree file → empty via the exit-128 "unable to read config file" shape, verified 2026-11-09), formatRepoConfigDeltaRows for the `wt: ` rows. Unit-pinned by tests/unit/repo-integrity.test.ts v1.2.0. | automation-engineer |
| 2026-11-09 | production | production | v1.0.0 (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §11): initial release — snapshot/diff/work-tree-health primitives shared by dev-sync.ts v1.45.0 (start-of-run invariant + blocking step 4.88 config gate) and hooks/pre-push.ts v1.8.0 (snapshot/compare around the changed-path test run). Verified mechanism: with `core.bare = true`, `git rev-parse --is-inside-work-tree` prints `false` while still exiting 0, so the guard tests stdout rather than the exit code; `git config --local --list` keeps working, which is what makes the snapshot pair a viable detector. | automation-engineer |
