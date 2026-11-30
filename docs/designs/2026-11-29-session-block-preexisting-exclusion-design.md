# Design: dev-sync session blocks exclude pre-existing tree state

- **Spec id**: `2026-11-29-session-block-preexisting-exclusion`
- **Date**: 2026-11-29
- **Status**: implemented (dev-sync implements the exclusion, citing this design — T-20261129-025; registry flip 2026-11-30) (in-train with the implementation; owner-authorized processing same-day per T-20261129-025 defect evidence)
- **Author**: automation-engineer (dispatched per PM Gateway)
- **Ticket**: T-20261129-025 (backlog, low)
- **Scope**: L0 + L1 shared zone — `scripts/dev-sync.ts` (step 2, memory session block) and its `templates/common/scripts/dev-sync.ts` mirror; new unit test file. No memory-block format change, no staging behavior change.

## 1. Problem

Step 2's session-block `## Changes` list is built from a raw `git status --short`
captured at block-write time (`scripts/dev-sync.ts`, the `gitStatus` → `fileLines`
construction between the day-log date resolution and the block template). It lists
EVERY dirty path in the tree — including files that were untracked or tracked-modified
BEFORE the session started (left in the tree by an earlier session or an upgrade
wave). Those files read as this session's changes.

**Evidence** — co-consult PR #142 (merge 7d3eb08f66b50e5585e4c36c39a0ed0f3e5690da,
2026-11-29): its `memory/2026-11-29.md` carries the T-20261129-018 session block
listing `scripts/lib/extends-resolution.ts`, `skill-frontmatter-merge.ts`,
`worktree-prep.ts` as "modified" — files the preceding upgrade-wave session delivered
and left untracked; and the same-day "upgrade template to 0.32.2" block lists ~40
dirty paths wholesale. Both lists are the whole tree's dirt, not the session's
footprint. Verified by reading the commit's memory file (blob still on origin).

## 2. Root cause

The list enumerates the tree state at step 2 with no comparison against any pre-run
baseline. The pipeline ALREADY snapshots the pre-run tree (S0,
`git status --porcelain=v1 -z -uall` → `s0Paths`, taken before any pipeline mutation
for scoped staging) and the task-staged set (`agentStagedAtStart`,
`git diff --cached --name-only -z`, taken at start-of-run) — step 2 simply never uses
either.

## 3. Design — one exclusion at the `fileLines` construction

Exclusion set = **S0 dirty paths minus the agent's task-staged set**:

```
preExisting = s0Paths \ agentStagedAtStart
```

Rationale per path class at run start:

| S0 class | Meaning | Block behavior |
|---|---|---|
| staged (`agentStagedAtStart`) | session's deliberate work (sync skill step 0: stage task files BEFORE the pipeline) | **listed** — it is the commit footprint |
| untracked (`??`) | leftovers of earlier sessions/waves | **excluded** — the defect class |
| unstaged tracked-modified | residue not staged for commit (scoped staging already excludes it from the commit — the block should not list it either) | **excluded** |
| dirty after S0 (mid-run creations) | not in `s0Paths` | **listed** (unchanged) |

Failure direction is fail-open, matching the existing S0 conventions:
`snapshotFailed` (S0 unreadable) or `agentStagedAtStart === null` (index unreadable)
⇒ empty exclusion ⇒ today's behavior (list everything). A run that leaves nothing to
list degrades to the pre-existing `- N/A` default — the correct representation of a
no-tree-change run.

The edit is confined to the `fileLines` construction; both the append and the
branch-keyed replace paths consume the same `fileLines` variable, so one edit point
covers both. Version bump 1.56.1 → 1.57.0 in both copies.

## 4. Known boundaries (accepted)

- A session that deliberately stages a file which was ALREADY dirty before the
  session (e.g. T-20261129-018's delivery-fix staging wave-left files) still lists
  it — staging is the session's explicit authorship signal, and the block must
  document its own commit's contents.
- Degraded caller classes with an empty index and post-run staging
  (`--conclude-merge`, `--allow-generated-only`) may have real session work unstaged
  at S0; such runs may under-report in the block. Their commits are unaffected.
- Rename/copy block lines render `to -> from` (pre-existing quirk of the
  `--short` formatting) and never match the S0 path set → never excluded; unchanged.
- Paths needing git's C-quoting in `--short` output don't match the verbatim `-z`
  S0 paths → not excluded; unchanged (conservative).

## 5. Tests (new `tests/unit/dev-sync-session-block-preexisting.test.ts`, harness-B
slice pattern of `dev-sync-rerun-hygiene.test.ts` — real step-2 block executed
verbatim against scratch repos)

1. **(a)** pre-existing untracked file + staged session edit ⇒ untracked file absent
   from the block, staged edit present.
2. **(b)** file created AFTER the S0 snapshot (env-armed hook in the harness prelude,
   same deterministic-race shape as the staging harness) ⇒ recorded.
3. **(c)** pre-existing tracked-modified UNSTAGED file ⇒ excluded; a staged
   modification in the same run still recorded (positive control).
4. **(d)** session-modified tracked file staged at start ⇒ recorded.
5. Snapshot-failure fail-open: `snapshotFailed` ⇒ pre-existing junk still listed
   (today's behavior pinned).
6. Junk-only tree (nothing staged) ⇒ block shows the `- N/A` default (graceful
   empty-Changes run).

The existing B2 slice tests (`dev-sync-rerun-hygiene.test.ts`) gain the three new
free variables in their prelude with identity values (empty S0, empty staged set) —
behavior unchanged for every existing case.

## 6. Verification

Full `bun run test:unit` green; the landing train's own dev-sync run (self-referential)
must produce a valid block listing exactly the task-staged train files.
