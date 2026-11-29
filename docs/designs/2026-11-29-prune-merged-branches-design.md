# Design: Fleet prune-merged-branches tool — dry-run default, safe `-d` only

Status: implemented (2026-11-29 — landed with the tool in the same PR).
Approved 2026-11-29 (owner confirmation; the PM presented the exact
scope and the owner said proceed).

Spec id: `2026-11-29-prune-merged-branches`. Ticket: T-20261129-022.
Owner-approved scope, stated by the PM this session (2026-11-29): "fleet-wide
loop, safe deletion of merged local branches — dry-run by default". The PM
presented this exact scope and the owner said proceed (owner confirmation
2026-11-29); the design below is that scope written out, not a redesign.

## 0. Conclusion

One new L0-only script, `scripts/prune-merged-branches.ts`: for each fleet
member repo (enumerated via `scripts/fleet-list.ts --json` — never hardcoded),
delete LOCAL branches that are fully merged into the repo's default branch
(`main`), using only `git branch -d` (the safe flag — git refuses unmerged
branches). The default mode is a DRY RUN that prints what WOULD be deleted;
deletion happens only under `--apply`. Seven mandatory safety rails (§3) make
the destructive path unreachable except through the merged-only, guarded
candidate set.

## 1. Problem

Feature branches accumulate across the Projects/co-* fleet after their PRs
merge. Deleting them by hand is repetitive and error-prone; a fleet-wide loop
with a conservative candidate rule (`--merged main` + `git branch -d`) turns
it into one auditable command whose dry-run output can be reviewed before any
state changes.

## 2. Scope

In scope:

- One CLI: `bun scripts/prune-merged-branches.ts [--apply] [--json]
  [--repo Projects/co-x] [--root <path>]` (workspace root override for
  fixtures / read-only inspection of another checkout — same affordance as
  `fleet-list.ts --root`).
- Fleet enumeration through the membership SSOT: the script spawns
  `bun scripts/fleet-list.ts --json` against the resolved root and consumes
  `projects[]`. No `Projects/co-*` glob anywhere in this script.
- Unit tests for the candidate-selection logic with REAL fixture git repos.

Out of scope (non-goals):

- Deleting REMOTE branches (remote-tracking hygiene is `fetch --prune` only).
- Deleting unmerged branches (never `-D`), squashed-branch detection
  (`git branch --merged` misses squash-merged work — accepted limitation,
  recorded per-repo as not-a-candidate).
- Touching the workspace ROOT repo (this script prunes fleet members only).
- Template delivery: L0-only (`layer: L0`) — never propagated to
  `templates/common/` or scaffolded projects.

## 3. Safety rails (all mandatory)

1. **Safe flag only**: deletion is `git branch -d -- <name>` per branch.
   The `-D` spelling appears nowhere in the script; the `--` separator
   defeats option-injection from branch names starting with `-`.
2. **Never the default branch, never the current branch** of any repo:
   both are excluded from the candidate set by name, before any deletion
   (`git branch -d` additionally refuses the current branch — belt and
   suspenders, not a substitute).
3. **Never worktrees-in-use branches**: `git worktree list --porcelain` per
   repo; every `branch refs/heads/<name>` found in ANY worktree joins the
   protected set. The MAIN checkout of the repo is itself a worktree in this
   listing, so its current branch is covered by the same mechanism (rail 2's
   current-branch check remains independent).
4. **Merged-only candidates**: run `git fetch --prune` first (remote-tracking
   hygiene; a fetch failure is recorded as a per-repo warning and does not
   block — `--merged <default>` reads LOCAL refs only), then compute
   `git branch --merged <default>`; only branches listed there are
   candidates.
5. **In-progress-rebase/merge repos are skipped entirely**: a dirty tracked
   tree or a non-default checkout is STILL SAFE for pruning (branch deletion
   does not touch the working tree or HEAD), so those are NOT skipped — but
   a repo with `.git/REBASE_HEAD` or `.git/MERGE_HEAD` (resolved via
   `git rev-parse --git-path`, worktree-correct) is skipped with reason
   `rebase-or-merge-in-progress`.
6. **Full reporting**: per repo the report carries candidates found, deleted
   (with `--apply`), and skipped branches with reasons, plus repo-level skip
   reasons (non-git dir, no default branch, rebase/merge guard, not a fleet
   member).
7. **Registry + header**: conventional script header (version, purpose,
   usage, safety notes — house style of SCRIPTS.md-registered scripts),
   registered as an L0 row in `scripts/SCRIPTS.md` via the normal regen path
   (typed cells + Guide entry; dev-sync regenerates `scripts/README.md`).

## 4. CLI contract

```
bun scripts/prune-merged-branches.ts [--apply] [--json] [--repo Projects/co-x] [--root <path>]
```

- Default (no `--apply`): DRY RUN. Nothing is deleted.
- `--apply`: perform the deletions (`git branch -d -- <name>` only).
- `--json`: machine-readable report (the same shape as the human report,
  plus `mode`, `root`, and a `summary` block).
- `--repo Projects/co-x`: single-repo override for spot checks. Must be a
  fleet member per fleet-list output (same membership derivation, no bypass);
  otherwise usage error, exit 2.
- Exit codes: `0` success (including zero candidates); `1` operational
  failure (fleet-list failed / a repo enumeration hard error); `2` usage
  error.

## 5. Per-repo algorithm

1. Skip with reason `not-a-git-repo` when the directory has no git repo
   (`git rev-parse --is-inside-work-tree` fails).
2. Rebase/merge guard (rail 5): skip entirely on `REBASE_HEAD`/`MERGE_HEAD`.
3. Default branch resolution: local `refs/heads/main` when it exists;
   otherwise the `origin/HEAD` symbolic-ref basename; otherwise skip with
   reason `no-default-branch`.
4. `git fetch --prune` (best-effort, warning on failure).
5. Protected set = current branch (`git branch --show-current`) ∪ every
   branch checked out in any worktree (`git worktree list --porcelain`).
6. Candidates = `git branch --merged <default>` minus {default branch,
   current branch, protected set}.
7. Dry run: report candidates. `--apply`: `git branch -d -- <name>` each;
   git refusals are recorded as failed rows (never retried with `-D`).

## 6. Report

Human: one block per repo — repo path, default branch, mode, candidate list,
deleted list (apply mode), per-branch skip reasons, repo-level skip reason or
warnings — then a fleet summary line (repos scanned / candidates /
deleted / skipped). `--json`: `{mode, root, repos: [{repo, default_branch,
current_branch, candidates, deleted, skipped: [{branch, reason}], warnings,
skip_reason?}], summary: {repos, candidates, deleted, skipped}}`.

## 7. Test plan

`tests/unit/prune-merged-branches.test.ts` — REAL fixture git repos under
mkdtemp dirs (the `git-aware-scan.test.ts` pattern: sanitize
`GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_OBJECT_DIRECTORY` for the
suite, `git init -q -b main`, `-c user.email=t@t -c user.name=t` commits),
fixtures rooted at `<tmp>/Projects/co-fixture-*` so the fleet-list
enumeration path runs for real:

- merged-only: a fully merged branch is a candidate; an unmerged branch is
  not; dry-run deletes nothing (branch still exists after run).
- excludes default/current: `main` and a checked-out feature branch never
  appear as candidates.
- excludes worktree-checked-out: a branch checked out in a linked worktree
  of the fixture repo is protected even though it is fully merged.
- rebase-guard skip: a fixture with a hand-planted `.git/REBASE_HEAD`
  (and a second with `MERGE_HEAD`) is skipped entirely with the reason.
- `--repo` spot check: single-repo run only reports that repo; non-member
  `--repo` exits 2.
- `--apply` path: on a fixture whose merged candidate exists, `--apply`
  deletes exactly the candidate and leaves default/current/worktree branches.
- dirty-tree repo (uncommitted tracked change) still prunes its merged
  branch — rail 5's "still safe" semantics pinned by test.

## 8. Non-goals

As §2. No cron/runner wiring is added — the tool is operator-invoked; wiring
it into the nightly loop would be a separate owner decision.
