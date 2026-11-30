# Design: memory union-verify dropped-block satisfaction honors working-tree restores (T-20261129-019)

- Status: implemented
- Date: 2026-11-29
- Ticket: T-20261129-019 (backlog, high)
- Scope: `scripts/helpers/memory-union-verify.ts` (v1.7.0 -> v1.8.0), unit tests. `scripts/dev-sync.ts` is NOT modified (its step-3.88 Fix guidance becomes correct once the satisfaction predicate is fixed).
- L1 delivery: byte-identical mirror of the helper to `templates/common/scripts/helpers/`.

## 1. Problem

Dev-sync step 3.88 reported `[dropped-block] block dropped from the {parent} side` for the
2026-11-29 merge trains (694bc44d / 85391583d / ef741b7db / 5b0130650). Its own Fix guidance —
"restore the named block(s) INTO the working tree as separate `---`-delimited block(s), verbatim" —
did NOT clear the finding: an exact-text fragment (byte-for-byte identical to the parent block,
verified against the matcher's own keys: exact text AND heading+firstLine both satisfiable) was
restored and the finding stayed FATAL across re-runs in two different worktrees, blocking the
close-out train and PR #2245 (T-20261129-010).

## 2. Root cause (verified against the live blobs)

The satisfaction set and the printed finding set enumerate against DIFFERENT bases:

- The gate PRINTS findings from `droppedBlocks(ours, theirs, merged)` — drops measured against the
  MERGED BLOB (verifyUnion, memory-union-verify.ts).
- The gate SATISFIES them via `repairedAtHead` (v1.1.0), which measured `droppedBlocks(ours,
  theirs, head)` — drops of the FULL parent union against the WORKING TREE.

When a merge DELIVERED a parent block (present in the merged blob) that the worktree later lost —
exactly the non-merge-loss class the gate's own design §5.3 documents as undetectable — that block
was never printed yet still failed the predicate. Live reproduction (merge 85391583d,
memory/2026-11-29.md): printed debt = `theirs: ## Skills Used / "- skill: sync"`; after restoring
that block verbatim, `repairedAtHead` still returned false because `ours: ## Session Summary /
"docs: approve ticket manual-description design"` — present in the merged blob, absent from the
worktree via the redo chain — sat in the full-union debt. The guidance was unsatisfiable by
construction. Hypotheses ruled out: (a) index-vs-worktree (the predicate reads the working tree
file; staging verified irrelevant); (b) leading-comment/firstLine offset in `matchesHead` (fallback
keys are comment-independent by construction; pinned by RV-T2 which passes at v1.7.0).

This is the v1.5.0 head-side principle applied one level down: owedBlocks already keys sparing on
MERGE-TIME debt precisely because "debt against the CURRENT WORKTREE zeroes out exactly when a
restoration is present"; v1.1.0's satisfaction predicate kept the worktree-full-union variant,
which instead never zeroes out — the same class of defect, opposite failure direction.

## 3. Decision

`repairedAtHead` gains a REQUIRED `merged` parameter; its satisfaction set is exactly the printed
debt — `droppedBlocks(ours, theirs, merged)` — each block checked against the head content under
the UNCHANGED match rules (exact trimmed text, or heading+firstLine for headed blocks; the
un-headed absorption tolerance — verbatim containment — is preserved). The match rule is
consolidated into one module-level `matchesAny()` used by `droppedBlocks`, `repairedAtHead` and
`owedBlocks`' `oursCarries` (three verbatim copies before): the satisfaction predicate MUST use the
same matcher the findings use.

Explicitly unchanged: `droppedBlocks` output, `verifyUnion` findings, `owedBlocks` entries and the
step-2 sparing contract, every tier arm (deleted-file / archive fallback / tombstone provenance),
and the window bounds (7 days / 20 merges — already bounded, no expiry work needed: the truth is
not historical-debt). Dev-sync's Fix guidance needs no edit — it names exactly the printed blocks,
which now are exactly the satisfiable set.

## 4. Alternatives rejected

- Print the full-union debt in the findings (satisfy the strict predicate): requires dev-sync.ts
  changes, and would demand repairs of blocks the merge never dropped — repairing history the gate
  itself documents as out of scope (§5.3 non-merge losses).
- Keep `merged` optional with legacy full-union fallback: keeps the unsatisfiable posture reachable
  by every caller that forgets the parameter. No caller exists without a merge blob at hand.

## 5. Consequences

- A merge-delivered block later lost from the worktree is NOT this gate's finding (consistent with
  the documented non-merge-loss limit); step 2's merged-present sparing (v1.7.0) remains the
  content-preservation mechanism for that class.
- Redo chains that orphan merges (85391583d/ef741b7db are not ancestors of HEAD) silently leave
  the sweep's enumeration — `git log` walks from HEAD. That visibility gap is a SEPARATE issue,
  noted for a future ticket; it did not cause this defect and is not fixed here.
- Existing repaired-at-head behavior for satisfiable restores is unchanged; only the
  unsatisfiable-by-construction FATAL state is removed.

## 6. Test plan

`tests/unit/memory-union-verify.test.ts`: RV-T1 (the morning shape — merge-delivered block lost
from the worktree no longer blocks the printed debt; RED at 1.7.0), RV-T2 (comment-leading block:
marker-less restore satisfies via heading+firstLine, marker-carrying via exact text), RV-T3
(reflow satisfies via fallback; same-heading/different-first-line does NOT), T19-E2E (end-to-end
unionScan: dropping merge + later non-merge loss of a delivered block + guidance-following staged
restore -> tier `repaired-at-head`, finding still INFO-visible; RED at 1.7.0). Existing
repairedAtHead tests updated to model `merged` (expected values unchanged). Full unit suite green.
