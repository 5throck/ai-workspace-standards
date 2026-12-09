# Memory Fused-Block Repair — One Canonical Block Boundary and a Fixed Point — Design

- **Status**: implemented
- **Date**: 2026-12-09
- **Owner**: automation-engineer (dispatched by PM)
- **Ticket**: `U-20261209-001` (upstream co-security, flagged)
- **Related**: `docs/designs/2026-12-04-memory-union-fused-block-design.md` (Arm A/Arm B, `--fix-structure`, owner-acknowledge baseline), gate 3.88 in `scripts/dev-sync.ts`, `scripts/helpers/memory-structure-fix.ts`, `scripts/verify-memory.ts`, `scripts/merge-gate.ts` memory carve-out (ADR-0105 Decision 2 Amendment 2026-12-07b), prior deadlock designs `2026-11-18-memory-gate-step2-deadlock-design.md` and `2026-12-07-devsync-branch-aware-memory-arms-design.md`
- **UI exemption**: script/docs/test change only, no UI surface — exempt per ADR-0065 / ADR-0070.
- **Secrecy rule**: this document contains no credential or secret value.

## 1. Problem

`/sync` became unusable on co-security through a repair loop:

1. a merge that concatenates two EOF appends leaves a **fused segment** — two `## Session Summary` blocks with no `---` between them (live: `Projects/co-security/memory/2026-12-09.md`);
2. gate 3.88 Arm B correctly refuses it with `[fused-heading]`;
3. the documented repair `bun scripts/verify-memory.ts --fix-structure` inserts the missing `---`, but it inserted it **immediately before the second heading**. When that half is a dev-sync block its first line is the `<!-- dev-sync:session branch=... -->` marker, so the separator landed **between the marker and its heading**;
4. the marker was hence orphaned into the previous block and the true block boundary was still missing. The next dev-sync step-2 run read the orphan marker as a whole segment, replaced it in place with a fresh block, and **re-fused the two blocks** — `[fused-heading]` at the same line, forever.

Two secondary defects were confirmed on the same file:

- **A landed block was silently deleted.** co-security commit `88c2b30` replaced the already-committed `branch=main` block (`docs(reports): commit the ARTEX sidecar configuration audit`, from `6485330`) with a new subject. Step 3.88 Arm A then reported the missing block as union debt — correctly. The step-2 O-4 "one block per branch per day" replace targets *stale drafts*, but it also matched committed history.
- **`verify-memory.ts --verify` reports 38 blocks in `memory/2026-12-07.md`** with missing `## Decisions` / `## Open Issues` (pre-existing content debt; 77 errors across 2026-12-06/-07/-08). This is **not** a structural finding and audit maps it to a WARN; it never blocked `/sync`.

## 2. Verified facts

| Fact | Evidence |
|---|---|
| A fused pair + the v1.4.0 repair + one step-2 run reproduces the loop deterministically: `fused@14` → repair `fused=0` but `orphan marker@13` → step-2 run `fused@14`. | scratch fixture: a fused pair (`feat/alpha`, `feat/beta`) driven through the real step-2 block; the same loop reproduces on a copy of the live co-security day log at line 374. |
| The v1.0.0 repair splits at the HEADING: `fixFusedSeparatorsInContent` pushes the completed segment *before* the heading line, so the separator lands below any marker line. | `scripts/helpers/memory-structure-fix.ts` v1.0.0 `fixFusedSeparatorsInContent` |
| The step-2 writer's block unit is **marker + heading + body**: `findSessionSummaryHits` requires strict marker adjacency, and the segment regex starts at the marker. | `scripts/dev-sync.ts` `findSessionSummaryHits`, `segmentSource` |
| The append path always separates — the loop is **not** caused by the append. It emitted `\n---\n\n` whenever the file existed. | verified: fused fixture appended to → new block separated, original fuse untouched |
| The append path IS wrong for two other states: an existing EMPTY day log gets a LEADING `---`, and a log ending on a dangling `---` gets a second one; both violate `blocks === separators + 1` (`malformed-result`) and neither is repairable by `--fix-structure`. | `scripts/dev-sync.ts` v1.65.1 `let separator = ""; if (fs.existsSync(memoryFile)) separator = "\n---\n\n";` |
| The replace path assumed a separator always precedes the segment ("the separator itself stays in the file, so the replacement carries no leading separator"). With an orphan marker that assumption is false, so the replacement fuses. | `scripts/dev-sync.ts` v1.65.1 replace-path comment + `return blockTemplate` |
| The replace path had no landed guard: `landedMemoryContent()` is consulted only by the markerless rich-block adoption. | `scripts/dev-sync.ts` v1.65.1 |
| co-security's ARTEX block was dropped by the step-2 replace, not by the merge: `eff4390^1` carries it, `eff4390` does not; `88c2b30` rewrote the same marker's subject in place. | `git show 88c2b30 -- memory/2026-12-09.md`, `git show eff4390:…` |
| `wellFormedScan` over the workspace `memory/` returns **0** findings (the missing-sections class is not structural). audit maps `verify-memory` to `Warn`. | `scripts/helpers/memory-union-verify.ts`, `scripts/audit.ts` memory arm |
| merge-gate's repair carve-out required the line after an inserted `---` to be exactly `## Session Summary`. | `scripts/merge-gate.ts` v1.5.1 `evaluateAdditiveRuns` |

## 3. Decision

One canonical block boundary — **marker (if present) + `## Session Summary` + body** — shared by the writer and the repair, plus a writer that can never fuse. Additive correctness; no gate is relaxed.

### 3.1 The repair splits above the marker

`fixFusedSeparatorsInContent` walks back over the contiguous single-line HTML-comment lines (the dev-sync marker, the same shape `verifyWellFormed` tolerates) before a fused half's heading and moves them into the new segment. The inserted `---` therefore lands **above** the marker: marker adjacency survives, the true boundary exists, and only `---` lines are added. The reported split line number is the block's first line (the marker), not the heading.

### 3.2 The step-2 writer never fuses (dev-sync 1.66.1)

1. **Append separator from the bytes on disk.** `separator` is derived from the existing content: empty/whitespace-only → no separator; last non-blank line already `---` → one newline (the existing separator is reused); otherwise exactly `\n---\n\n`. An empty day log no longer starts with a separator and a dangling one is not doubled.
2. **Replace never fuses.** The replacement prepends its own separator when no `---` boundary precedes the matched segment (`hasBlockBoundaryBefore`). The orphan-marker shape inherited from a v1.0.0 repair is thereby harmless: the rewritten block opens with a boundary instead of gluing onto the block above.
3. **Landed history is spared.** A same-branch segment whose block text is present on the MERGE BASE with `origin/main` (`mergeBaseMemoryContent` — the history any PR diff shows as pre-existing) returns verbatim with a DIM line; when every same-branch segment is landed the run falls through to the append path. Two reasons: the rewrite deletes the record of an earlier landed sync, and the merge-base diff would carry that deletion (merge-gate holds a same-branch block replacement). A block committed only on THIS branch — the same PR re-synced after a gate fix, or `--conclude-merge` — is NOT landed by this definition and is still replaced, so the O-4 dedupe keeps applying to the PR's own artifact and the diff stays purely additive. Unresolvable merge base (offline / no remote) → replace exactly as before.
4. **A collapsed tail leaves no dangling separator.** When a stray draft at EOF is collapsed, the separator that preceded it is dropped too.

### 3.3 merge-gate follows the canonical boundary (1.6.0)

The separator-repair arm admits an inserted `---` followed by `## Session Summary` (legacy placement) **or** by exactly one session-marker line then `## Session Summary` (canonical placement). A new refusal, `repair_splits_marker_from_heading`, rejects the defective placement explicitly. No other verdict arm, resolution rule, or exit code changes; the repair is still `---`-only and removal-free.

### 3.4 Missing-sections class

`verify-memory --verify` full-mode errors for blocks lacking `## Decisions` / `## Open Issues` are **classified non-blocking**: the structural gate (`verifyWellFormed` / step 3.88 Arm B) does not consider section completeness, and `audit.ts` consumes the verifier as a WARN. No content is synthesized — inventing "- None" would fabricate a decision record. The class stays visible on every audit.

### 3.5 Out-of-band state

A file already carrying **orphan markers** (marker then `---` then heading, left by a v1.0.0 repair) is structurally well-formed and passes Arm B; the writer fix guarantees no further fusion. Restoring marker adjacency is an optional one-time manual move of each `---` above its marker (documented in the ticket reply), not required to unblock `/sync`, and intentionally not automated because it reorders existing lines (a shape the merge-gate carve-out does not admit).

## 4. Non-goals

- Changing `verifyWellFormed` strictness, the `fused-heading` finding, Arm A/Arm B, the owed-set sparing, the owner-acknowledge baseline, or locked restore.
- Repairing immutable merge history (the 7-day window and the baseline still cover it).
- Preventing fuse-producing merges at the git layer (no union merge driver).

## 5. Implementation plan

| File | Action | Description |
|------|--------|-------------|
| `scripts/helpers/memory-structure-fix.ts` | modify | v1.1.0 — repair splits above the leading marker comment lines |
| `scripts/dev-sync.ts` | modify | v1.66.1 — content-derived append separator, boundary-safe replace, landed-history guard, collapse tail cleanup (PROTECTED — human-merge held) |
| `scripts/verify-memory.ts` | modify | v1.5.0 — help/version only (behavior via the helper) |
| `scripts/merge-gate.ts` | modify | v1.6.0 — canonical-boundary repair arm + `repair_splits_marker_from_heading` refusal |
| `docs/protected-paths.json` | modify | descriptive `separatorRepair.requiredShape` accuracy (code is the gate) |
| `tests/unit/dev-sync-memory-fused-fixpoint.test.ts` | create | T1–T8 (loop, fixed point, append separator, landed guard, neighbour, classification) |
| `tests/unit/dev-sync-rerun-hygiene.test.ts` | modify | message wording; DL-T2 pin narrowed to uncommitted drafts |
| `tests/unit/dev-sync-branch-aware-memory-arms.test.ts` | modify | message wording |
| `tests/unit/merge-gate.test.ts` | modify | canonical placement admitted; marker/heading split refused |

Platform impact: none (scripts/tests/docs only). `templates/common` — the four scripts are L0+L1 and republish through dev-sync step 4.5.

## 6. Acceptance

- [x] A fused pair whose second half carries a marker is split **above the marker**; marker adjacency survives; `verifyWellFormed` passes; the repair is idempotent.
- [x] The repro fixture reaches a green structural gate on the second run and stays green on further runs (fixed point: `fix(devsync(fix(x))) == devsync(fix(x))`).
- [x] Appending to an empty day log and to a log ending on a dangling separator produce exactly one boundary and no `malformed-result`.
- [x] A block already on `origin/main` survives a later same-branch run (append, not rewrite); a block committed only on this branch is still replaced; uncommitted stale drafts still collapse.
- [x] A merge-gate diff that inserts `---` between a marker and its heading is refused (`repair_splits_marker_from_heading`), while the canonical placement is admitted.
- [x] The missing-sections class is pinned as non-structural and non-blocking.

## 7. Risks

- **Append on a base-landed block**: re-running `/sync` on a branch whose day block is already on `origin/main` now appends a second block for that branch/day (previously replaced). Memory is an append-only record, so this is the safer direction. The merge-base-only discriminator keeps the same-PR re-run on the replace path, so a re-synced PR never carries two own-branch blocks (merge-gate's `duplicate_session_blocks`).
- **One extra merge-base + `git show` per run** (`mergeBaseMemoryContent`) — bounded, single spawn each.
- **Legacy orphan markers** stay in already-repaired logs; harmless to the gate, documented out-of-band.
- **merge-gate refusal vocabulary grows by one reason**; strictly narrower, additive only.

## 8. Open questions

- Should `--fix-structure` also repair legacy orphan markers automatically? Deferred: it requires a merge-gate carve-out for a line reorder (a `-`/`+` pair), which is a wider security allowance than this ticket justifies.
