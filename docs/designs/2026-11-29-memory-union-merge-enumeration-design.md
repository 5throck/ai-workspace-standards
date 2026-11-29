# Design: memory union-verify merge-window enumeration from the merge graph (T-20261129-024)

- Status: implemented
- Date: 2026-11-29
- Ticket: T-20261129-024 (backlog, normal; sibling of T-20261129-019, noted in its result)
- Scope: `scripts/helpers/memory-union-verify.ts` (v1.8.0 -> v1.9.0, `listMemoryMerges`), `scripts/dev-sync.ts` (v1.56.1 -> v1.57.0, two-line valve sizing in steps 2 and 3.88), unit tests.
- L1 delivery: byte-identical mirrors to `templates/common/scripts/helpers/` and `templates/common/scripts/`.

## 1. Problem

The bounded recent-merge window behind dev-sync step 3.88 (and step 2's sparing inventory) is
derived by a HEAD-rooted `git log` invocation, not from the merge graph:

```
git log --merges --full-history --since=<sinceDays> days -n <maxCommits> --format=%H %P -- memory
```

Redo chains orphan merges from this enumeration. The observed incident shape (PR #2235 redo
train): the interior redo merge `694bc44d22cc` ("docs(docs): workspace sync (11 files)", parents
`8f1a005ea` + `a55f28a86`) was created on the PR branch by merging main INTO the branch, and
landed on main only via the final redo merge `5b0130650`'s SECOND parent. Two mechanisms push
such an interior merge outside the window:

1. **Cap cut.** `-n maxCommits` truncates the enumeration in reverse-commit-date order. A busy
   merge flood fills the cap with newer-dated merges, silently evicting the older-dated interior
   merge even though it is an ancestor of HEAD with unrepaired union debt.
2. **Link-parent cut.** The interior merge is reachable from main only through the redo merge
   that carries it. Any layout where THAT linking merge falls outside the window (date or cap)
   removes the interior merge from HEAD ancestry enumeration entirely.

## 2. Root cause (verified against live history)

`listMemoryMerges` (scripts/helpers/memory-union-verify.ts, the seed `git log` invocation) is a
recency-ordered PREFIX of HEAD's ancestry, not a graph-derived set of recent merges.

Live reproduction at origin/main `0e4a4f033` (2026-11-29, PR #2261) — the exact commit the gate
runs on today:

- `git log --merges --full-history --since="7 days" -n 20 -- memory` from origin/main returns 20
  commits and does NOT contain `694bc44d22cc` (grep count 0).
- The full 7-day HEAD-rooted enumeration contains **129** memory-touching merges; `694bc44d22cc`
  sorts at **position 49** — outside the `-n 20` prefix purely by date-order flood, despite being
  an ancestor of HEAD whose union debt (the block drops T-20261129-019 repaired) is currently
  never scanned by step 3.88 or spared by step 2.

`--all` does NOT fix the cap cut (the same `-n` prefix semantics apply); it only widens roots.

## 3. Decision

**Drop the count cap from the enumeration; the `--since` date window is the sole enumeration
bound; `maxCommits` becomes a LOUD hard safety valve.** (Revised during implementation — the
originally planned depth-bounded parent walk is rejected, see §4.)

- `git log --merges --full-history --since=<N> days -- memory` runs with NO `-n`: every merge in
  the date window is enumerated. Bounded by date (today: 129 merges on this repo), never by
  history length — "no full-history scans" holds.
- `maxCommits` keeps its off-switch (`<= 0` disables the sweep before any git call) and gains
  the safety-valve semantic: when the date-window enumeration exceeds it, the sweep truncates
  at the cap WITH one WARN naming the consequence ("the tail merges' union debt is NOT scanned
  this run"). Truncation becomes observable — silence was the defect, not the bound's existence.
- Callers size the valve above any plausible flood: dev-sync steps 2 and 3.88 pass 500
  (dev-sync v1.57.0, two-line change). Sweep cost in the date window: 129 merges x 2
  `diff-tree` calls plus blob reads today — seconds, against a gate that already runs full
  audits; step 2's second sweep is the pre-existing accepted doubled cost (v1.5.0 design R1).
- `unionScan` (step 3.88) and `owedBlocks` (step 2 sparing) compose over `listMemoryMerges`
  unchanged; tier arms and satisfaction predicates untouched.

## 4. Alternatives rejected

- **Depth-bounded parent walk (IMPLEMENTED FIRST, THEN REJECTED — the recorded lesson)**: keep
  the `-n 20` seed enumeration, BFS merge-to-merge parent edges to depth 2. Probed against the
  live origin/main layout: the linking redo merge `5b0130650` itself sorts at position 48 of
  129 — OUTSIDE the seed set — so no depth-2 walk from the top-20 seeds reaches the interior
  merge at position 49. The prefix cut, not ancestry, is the root cause; any fix that keeps a
  date-ordered count prefix loses to a variable flood by construction.
- **`git log --all`**: fixes only the root set (mechanism 2), not the cap cut (mechanism 1) —
  `694bc44d22cc` still sorts past `-n 20` under `--all` on origin/main today. Also silently
  changes the contract to merges NOT in the current line of development.
- **Raise the cap (20 -> bigger, keep `-n`)**: any fixed cap loses to a variable flood by the
  same mechanism — the bug returns with a bigger number, silently.
- **`--first-parent` / reordering tricks**: `--first-parent` skips second parents entirely
  (misses interior merges outright); date-order cannot distinguish redo interiors from flood.

## 5. Tests (tests/unit/memory-union-verify.test.ts)

Fixture per the existing synthetic-git harness (the `initRepo`/`commitAll` pattern in the
`unionScan on a synthetic git fixture` describe block):

- **ENUM-T1 (whole-window coverage pin, production sizing)**: build the redo-chain layout —
  base with a memory log; side branch appends a block; interior redo merge (merge main INTO the
  side branch, resolution drops the block); then 22 memory-touching filler merges on main
  (well-formed filler blocks absent from both parents — no findings) dated AFTER the interior
  merge; finally the redo merge (merge side INTO main, drops C). Interior merge sorts at
  position 24 of 24. Call with production sizing (`maxCommits: 500`): assert ALL 24 merges are
  enumerated (the count prefix would have stopped at 20) AND the interior merge is enumerated
  AND `unionScan` reports its dropped block AND the redo merge's drop is still reported. (The
  parameter semantics changed with the fix — `maxCommits` is now the loud valve — so a single
  call cannot be RED at v1.8.0 and GREEN at v1.9.0; the cross-version RED pin is ENUM-T4.)
- **ENUM-T2 (link-parent mechanism)**: same chain WITHOUT the filler flood; assert the interior
  merge (reachable only via the redo merge's second parent) is enumerated — pins the
  second-parent reachability of the date-window enumeration.
- **ENUM-T3 (bounded-window property preserved)**: `sinceDays=0` and `maxCommits=0` still
  return `[]` on the full redo-chain fixture (hard off-switch precedes any git call).
- **ENUM-T4 (the loud valve — the cross-version RED at v1.8.0 / GREEN at v1.9.0 pin)**: on the
  filler fixture, call with `maxCommits` smaller than the merge count — at v1.8.0 the `-n` cap
  truncated SILENTLY (WARN assertion RED); at v1.9.0 the returned target set is truncated at
  the cap (hard bound holds) AND a WARN naming the truncation is emitted (spy on console.warn).
  Verified empirically: this test fails at v1.8.0 exactly on the WARN assertion.

## 6. Acceptance

- ENUM-T4 is RED at v1.8.0 (silent truncation) and GREEN at v1.9.0 (loud valve) — verified by
  temporarily restoring the v1.8.0 helper during development.
- ENUM-T1 pins the defect's closure: the silent-orphan shape (interior merge outside the
  enumerated prefix while inside the date window) cannot recur — the tail is either enumerated
  or loudly warned (live origin/main evidence: §2).
- Full unit suite green; template mirrors byte-identical (helper + dev-sync).
- Step 3.88 on origin/main-shaped history enumerates `694bc44d22cc` again (verified with the
  live-repo probe: 128 targets, 694bc44d present, sweep ~5s).
