# Design: branch-aware addressing for the two dev-sync memory arms

- **Spec id**: `2026-12-07-devsync-branch-aware-memory-arms`
- **Date**: 2026-12-07
- **Status**: implemented (2026-12-07; `scripts/dev-sync.ts` v1.64.1 — step 2 legacy same-subject skip, step 2 fused-adjacency guard, and step 6.9 summary-header rewrite)
- **Ticket**: T-20261207-017
- **Owner design**: `docs/designs/2026-12-07-protected-path-memory-carveout-design.md` Amendment 2026-12-07b (same-branch block replacement row)
- **Implementation**: `scripts/dev-sync.ts` (steps 2 and 6.9), `scripts/SCRIPTS.md`, `tests/unit/dev-sync-rerun-hygiene.test.ts`, `tests/unit/dev-sync-branch-aware-memory-arms.test.ts`
- **Scope**: L0+L1 core script and tests only. `scripts/helpers/memory-union-verify.ts` (the gate's own parser) and `scripts/merge-gate.ts` are deliberately unchanged.

## Context

`/sync` writes one session block per branch per day into `memory/YYYY-MM-DD.md`.
Since dev-sync 1.50.0 a block's identity is its leading marker line:

```
<!-- dev-sync:session branch=<ref> -->
## Session Summary
<commit subject>
```

Step 2 (`scripts/dev-sync.ts`, memory-append block) and step 6.9 (final message
composition) both *edit* an existing block, and both used to address that block by
its **text** alone:

| Arm | Old addressing | Effect |
|-----|----------------|--------|
| step 6.9 | first `## Session Summary` line anywhere in the file whose next line equals the step-1 message (`summaryHeaderRe`) | rewrote whichever block matched first in file order |
| step 2 (legacy skip) | any `## Session Summary` line whose next line equals the step-1 message (`duplicatePattern`) | treated another branch's block as "already logged" and skipped appending this branch's own block |

Two branches can land the *same* derived subject — `chore: workspace sync (N files)`
is the standard fallback shape, and the file count is the only differentiator, so
identical subjects across two branches on one day are routine. Text-only addressing
then resolves to the wrong block.

### Measurement (PR #2463, 2026-12-07)

1. `pr/20261207-exec-closure-merge-gate` had already landed a block whose summary
   equalled the current branch's step-1 message.
2. Step 6.9 re-derived the message from the final staged set (11 → 12 files) and
   rewrote the **foreign** block's summary — a landed record of another branch.
3. Step 2's legacy same-subject skip then matched that same foreign text and
   suppressed the current branch's own block, so the run settled with the wrong
   block updated and its own block missing.
4. The operator restored the foreign block by hand and re-synced with an explicit
   message.

This is exactly the shape `scripts/merge-gate.ts` v1.3.0 keeps HELD for a human
merge: the same-branch-replacement carve-out row records **21 foreign-marker
removals over 200 merges, 0 self-marker removals** — every observed historical
removal rewrote another branch's landed record. A `/sync` arm that can produce that
diff is a pre-gate source of the very finding the merge gate must refuse.

## Decisions

### D1 — The marker is the address; text is only a locator

A block is owned by the branch named in the marker line **immediately preceding**
its `## Session Summary` heading (the exact shape the writer emits; strict
adjacency, so a stray marker elsewhere cannot claim a block). Both arms resolve the
owner first and act only when the owner equals the current branch's ref.

Resolution helper (in-file, pure, used by both arms):

```ts
findSessionSummaryHits(content, subject) → Array<{ lineIndex, branch: string | null }>
```

`branch === null` means the block has **no** marker (legacy writer, other tools) —
indeterminate, never treated as this branch's.

### D2 — Step 6.9 writes only its own block, otherwise logs and leaves the file alone

- A hit whose `branch` equals the current ref → rewrite that hit's summary line to
  the final message (line-index write; a trailing `\r` is preserved).
- No own hit, but at least one hit exists → **skip the write** and print a WARN
  naming the owner(s) and this run's branch. The file stays byte-identical.
- No hit at all → nothing to update, no write (unchanged behaviour).
- Empty/unresolved branch ref → no own hit is possible ⇒ skip (fail closed).

The MEMORY.md index refresh and the `git add` restage that follow (b)/(c) are
unchanged: they are not block edits, and the commit/PR still carry `finalMsg`.

### D3 — Step 2 never lets another branch's block stand in for its own

The legacy exact-subject skip applies only to a block **provably** of this branch —
i.e. a hit whose `branch` equals the current ref. Any other same-subject hit
(foreign marker, or no marker) does **not** suppress the append: this run's marker
block is written, and a DIM line names the ambiguous owner and says why the skip was
not applied.

Writing our own block cannot destroy another branch's content (the append path is
additive; the replace path is already marker-scoped), so the failure direction is
content-preserving. Suppressing the write is the only direction that loses a
record.

Behaviour change for **markerless** blocks: a legacy block with the same subject no
longer suppresses the append (it cannot be proven to be this branch's). A duplicate
block is structurally valid and visible; a missing block is a lost run record. The
marker path (dev-sync ≥ 1.50.0) is unaffected — a same-branch re-run still replaces
via the marker.

### D4 — No other arm gains a write path

The replace path remains keyed on the current branch's marker segment (unchanged),
and the owed-block sparing keeps every gate-owed segment verbatim (unchanged). No
new environment-variable skip exists; both rules are unconditional.

### D5 — Fused adjacency: a segment carrying two markers is never replaced (v1.64.1)

Found while landing this ticket, and it is the same defect class one level down.
The replace path's segment runs from this branch's marker to the next `\n---\n` or
EOF. A day log where another branch's marker follows this branch's block with **no**
separator between them therefore reads as ONE segment — and the replace deleted the
foreign block.

The shape is not hypothetical: merging `main` into a PR branch concatenates the two
sides' EOF appends, so the branch's block ends up immediately followed by another
branch's marker. The next `/sync --conclude-merge` run then replaced the segment and
dropped `pr/20261207-t014-ticket-close`'s landed block on this very PR; step 3.88
reported two `dropped-block` findings (its design working as intended, not a false
positive).

Rule: a segment whose text carries **more than one** `<!-- dev-sync:session branch=`
marker is not provably this branch's. It is left verbatim, a WARN names the fused
shape and the `verify-memory.ts --fix-structure` repair, and the run falls through to
the append path. The replacement summary line gains a `left N fused` field, and the
all-fused case reports the count before the append line. The healthy-path replace
(one marker per segment) is byte-identical, and the marker is the only identity the
guard consults — no separator arithmetic.

## Alternatives considered

| Alternative | Rejected because |
|-------------|------------------|
| Guard step 6.9 by file order ("the last block") | On `main` sessions the current block is usually last, but a PR branch run in a shared worktree appends after another branch's landed block only sometimes — order is not identity. |
| Match on the block's `## Changes` file list | The list is derived from the staged set and changes across attempts — the same reason 1.50.0 moved off exact-subject keying. |
| Delete/repair foreign blocks when the subject collides | Destroys landed history — the exact defect class the merge gate holds for a human. |
| Add a new L0+L1 helper module for the resolution | The logic is writer-side and consumed by one script; an in-file pure function keeps the delivery surface at zero and is unit-pinned through the established block-slice harness. |
| Keep the legacy skip for markerless blocks | A markerless block cannot be proven to be this branch's; the measured defect is precisely "another block's text stood in for ours". |

## Tests

`tests/unit/dev-sync-rerun-hygiene.test.ts` (v1.2.0) — B-T7 updated to the new
markerless rule, and the step-2 driver slice now starts at the shared helper.
`tests/unit/dev-sync-branch-aware-memory-arms.test.ts` (new) — block-slice drivers
for both arms:

- **BA-T1** two branches' blocks share one `## Session Summary` text → step 6.9
  rewrites only its own block's summary; the foreign block is byte-identical.
- **BA-T2** step 6.9 with only a foreign same-subject block → no write at all,
  WARN names the foreign branch, file byte-identical.
- **BA-T3** step 2 with a foreign same-subject block and no marker for this branch
  → this branch's own block is appended (not suppressed), foreign block
  byte-identical, DIM line explains the skipped legacy suppression.
- **BA-T4** union gate green on the resulting file: `verifyWellFormed` returns no
  findings and `unionScan` reports no debt.
- **BA-T5** end-to-end `/sync`-shaped sequence (step 2 then step 6.9) on a shared
  day log: own summary carries the final message, foreign block byte-identical,
  gate green.
- **BA-T6** fused adjacency (v1.64.1): this branch's block immediately followed by
  a foreign marker with no separator — the foreign block survives byte-identically,
  the original segment is left verbatim, and the run appends.

## Residual risk

- A markerless block written by another tool for another branch can still coexist
  with ours (duplicate subject) — visible, structurally valid, and no longer a
  silent suppression. Accepted: duplication is recoverable, loss is not.
- A block whose marker is separated from its heading by a blank line is treated as
  unmarked (indeterminate) ⇒ the arm skips. The writer never emits that shape.
- The step-6.9 skip leaves this run's block summary at the step-1 message while the
  commit/PR carry the re-derived message. The divergence is logged and confined to
  the memory log; the alternative (rewriting a foreign block) is the defect.
- A fused segment is now preserved rather than repaired in place, so the day log
  stays structurally malformed until `verify-memory.ts --fix-structure` runs. That
  is deliberate: an automatic in-place split from a writer that cannot prove the
  boundary would be a second unreviewed block edit, and the gate's Arm B reports
  the defect either way.
