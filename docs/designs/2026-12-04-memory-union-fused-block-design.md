# Fused Memory Blocks — Liberated Parsing, Satisfaction Semantics, and Mechanical Repair — Design

- **Status**: implemented
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: `T-20261202-018` (high), gate 3.88 in `scripts/dev-sync.ts` (step 3.88, v1.40.0), `scripts/helpers/memory-union-verify.ts` v1.9.0, prior designs `docs/designs/2026-11-29-memory-union-satisfaction-design.md` and `docs/designs/2026-11-29-memory-union-merge-enumeration-design.md`, ADR-0065 / ADR-0070 (UI scope)
- **UI exemption**: script/docs change only, no UI surface — exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential or secret value.

## 1. Problem

Gate 3.88 (memory session-block union-verify, `scripts/dev-sync.ts:1650-1726`) has two arms: Arm A sweeps recent merge commits touching flat memory logs and requires every parent-owed block to appear in the merged result (`unionScan`, `scripts/dev-sync.ts:1677`); Arm B requires every flat `memory/*.md` at HEAD to be structurally well-formed (`wellFormedScan`, `scripts/dev-sync.ts:1710`). Both arms FATAL on findings.

Two failure modes make the gate report false debt and give the operator no single correct action:

**(A) Phantom dropped-blocks from fused blobs.** A fused block — a merge that lost a `---` separator, leaving two `## Session Summary` headings inside one raw segment — parses as ONE block (`parseBlocks` splits only on `/\n---\n/`, `scripts/helpers/memory-union-verify.ts:335-370`), so the parsed block carries only the first half's identity (heading + firstLine, `:336-357`). The second half's text is verbatim-present inside the fused blob, yet `matchesAny` (`:449-454`, exact-text or heading+firstLine) cannot match it, so `droppedBlocks` (`:459-476`) reports a phantom drop. Verified on live merges `b1b210e12`, `a1ede710b`, `321272368`, `30dd379bb` touching `memory/2026-12-02.md`.

**(B) No satisfaction semantics across the two arms.** The only single action that clears both arms at once — inserting the missing `---` separator inside the fused block — is named only in Arm B's generic fused-heading remedy. Arm A's remedy text (`scripts/dev-sync.ts:1689`, "restore the named block(s) INTO the file … as separate '---'-delimited block(s), verbatim") invites the operator to APPEND a duplicate of the named block. Appending satisfies Arm A's matcher (the appended verbatim block matches) but leaves the fused blob in place, so Arm B FATALs unconditionally on any block carrying >= 2 `## Session Summary` headings (`fused-heading` check, `:414-421`) — with no notion that the append "satisfied" anything. The operator is sent through two rounds of FATAL, and the appended duplicate corrupts the log's content.

## 2. Verified facts

| Fact | Evidence |
|---|---|
| Gate 3.88 lives in dev-sync step 3.88 with two arms and a pass line. | `scripts/dev-sync.ts:1650` (comment), `:1674` (activation constant), `:1677` (Arm A `unionScan`), `:1710` (Arm B `wellFormedScan`), `:1725` (pass line) |
| `parseBlocks` splits content only on `/\n---\n/`; a fused segment becomes one block whose heading/firstLine come from its first `## ` heading. | `scripts/helpers/memory-union-verify.ts:335-370` |
| Fuse signature is `>= 2` `## Session Summary` heading lines inside one block. | `scripts/helpers/memory-union-verify.ts:372-374` (`sessionSummaryCount`), consumed at `:414-421` (`fused-heading` finding in `verifyWellFormed`, `:387`) |
| `matchesAny` matches exact block text or heading+firstLine; a half-block inside a fused blob matches neither when the fused blob's identity belongs to the first half. | `scripts/helpers/memory-union-verify.ts:449-454`; enumeration in `droppedBlocks` `:459-476` |
| `repairedAtHead` exists as a satisfaction tier and reports through the gate's `repaired-at-head` INFO band. | `scripts/helpers/memory-union-verify.ts:603-614`; `scripts/dev-sync.ts:1682-1683` (tier filter), `:1717-1721` (INFO band) |
| Arm A's remedy tells the operator to restore the named block(s) verbatim as separate `'---'` blocks; it does not mention fused blobs. | `scripts/dev-sync.ts:1689` |
| Arm B FATALs unconditionally on any `fused-heading` finding; no satisfaction, acknowledge, or WARN downgrade path exists. | `scripts/dev-sync.ts:1710-1716` (scan + FATAL), `scripts/helpers/memory-union-verify.ts:414-421` |
| Phantom drop reproduced on four live merges of `memory/2026-12-02.md` whose merged result carried fused blobs; the "dropped" second-half text is present verbatim inside each fused blob. | merges `b1b210e12`, `a1ede710b`, `321272368`, `30dd379bb` (git log verified); inspection 2026-12-02 recorded in `T-20261202-018` |
| Test suite pins current behavior at 1284 lines. | `tests/unit/memory-union-verify.test.ts` (1284 lines) |
| The gate's structural findings must keep firing: `verifyUnion` embeds `verifyWellFormed` on the merged content. | `scripts/helpers/memory-union-verify.ts:430-432` |

## 3. Decision

Make fused blobs parseable for drop-detection without weakening the structural gate, define satisfaction precisely, correct the operator guidance, and add a mechanical repair with an owner-acknowledge escape hatch.

### 3.1 `parseBlocksLiberated(content)` in `memory-union-verify.ts`

New exported function: run `parseBlocks` first; then, for every block whose `sessionSummaryCount >= 2`, split that block at each subsequent `^## Session Summary` line (line start, exact heading text), producing one block per session half, each carrying its own heading + firstLine. Strict `parseBlocks` stays in `verifyWellFormed` unchanged, so the `fused-heading` structural finding still fires on every fused blob (Arm B and the merged-result check inside `verifyUnion`, `:430-432` keep strict semantics).

`parseBlocksLiberated` is used ONLY inside the debt enumeration paths: `droppedBlocks` (head-side and parent-side candidate sets) and the `owedBlocks` / `repairedAtHead` satisfaction predicates. Effect: a fused pair merge reports NO dropped-block finding, because both halves resolve against the fused blob's liberated halves; the run still shows the `fused-heading` structural finding from the strict path and directs the operator to §3.4's repair.

### 3.2 Satisfaction semantics (documented + enforced by `repairedAtHead`)

"Repaired-at-head" means: every liberated debt block exists at head as its own SEPARATE well-formed block — i.e. after `parseBlocks(head)`, each debt block matches under `matchesAny`. Consequences, pinned by tests:

- **Separator-split repair satisfies.** Inserting the missing `---` before the second `## Session Summary` heading turns the fused blob into two well-formed blocks; both liberated halves match; `repairedAtHead` returns true; the merge finding lands in the gate's `repaired-at-head` INFO band.
- **Append-duplicate does NOT satisfy.** Appending a verbatim copy of the named block while the fused blob remains leaves the fused-heading structural finding firing (Arm B FATAL) and leaves `repairedAtHead` false. The design docs this explicitly so `T-20261202-018`'s observed loop cannot recur.

### 3.3 Corrected Arm A remedy text

Replace the `scripts/dev-sync.ts:1689` fix paragraph: when a named dropped-block's text appears inside a fused blob at the merge commit (detected via the liberated parse), the remedy says the block is almost certainly inside a fused block; instruct inserting the missing `---` separator immediately before the second `## Session Summary` heading (verify placement via `git show <commit>:<file>`), and explicitly say do NOT append a duplicate of the block. Keep the existing guidance for genuinely absent blocks (verbatim restore, `ticket.ts restore-file`, mirror-store note) unchanged.

### 3.4 `--fix-structure` mechanical separator auto-repair + owner-acknowledge baseline

Two additions, wired into `scripts/verify-memory.ts` (or a small helper next to `memory-union-verify.ts`, named in Arm B's remedy):

1. **`--fix-structure`**: for each file with `fused-heading` findings, split every fused block at its embedded `^## Session Summary` boundaries, inserting the `---` separator lines; print a byte diff (before/after sizes and per-split line numbers) and exit nonzero if any file needed repair (so a subsequent gate run confirms). Mechanical, no content synthesis — only separators are inserted.
2. **Owner-acknowledge baseline `memory/.structure-baseline.json`**: pairs of `{ file, fused-signature-hash }` recorded by an explicit owner action (a documented command on the helper). A matching Arm B finding whose file+hash pair is in the baseline downgrades FATAL to a loud WARN (the escape hatch for pre-existing fused history the owner declines to repair). Any content change to the fused block changes the hash and re-arms the FATAL; a repaired (split) file no longer matches and its baseline entry is stale-harmless. No environment-variable skip path — the only bypass is a file the owner wrote.

## 4. Non-goals

- Changing `verifyWellFormed` strictness or the `fused-heading` finding itself (Arm B keeps firing).
- Repairing immutable pre-activation history; the 7-day window and the baseline (§3.4) cover that.
- Detecting drops via non-merge commits (documented limit, gate 3.88 design §5.3).

## 5. Implementation plan

| File | Action | Description |
|------|--------|-------------|
| `scripts/helpers/memory-union-verify.ts` | modify | Add `parseBlocksLiberated`; route `droppedBlocks`/satisfaction predicates through it; keep strict parse in `verifyWellFormed`; bump version |
| `scripts/dev-sync.ts` | modify | Rewrite Arm A remedy paragraph (§3.3); name `--fix-structure` + baseline in Arm B's remedy; bump version |
| `scripts/verify-memory.ts` (or `scripts/helpers/memory-structure-fix.ts`) | modify/create | `--fix-structure` separator repair + baseline record/read/downgrade logic (§3.4) |
| `tests/unit/memory-union-verify.test.ts` | modify | New pins (see §6); existing 1284-line suite stays green |

Platform impact: Claude Code / Antigravity — none (scripts and tests only); `templates/common` — the helper and gate copies propagate via the standard L0→L1→L2 pipeline on the next publish (declared at implementation time).

## 6. Acceptance

- [ ] A fused-pair merge fixture (both halves inside one `---`-less blob) produces NO dropped-block finding from `droppedBlocks`, while `verifyWellFormed` still emits the `fused-heading` finding.
- [ ] A head where the fused blob was separator-split reports `repaired-at-head` (true) and the gate's INFO band.
- [ ] A head that appends a duplicate while leaving the fused blob is NOT `repaired-at-head` and Arm B still fails.
- [ ] `--fix-structure` splits a fused fixture, prints the byte diff, and the following gate run passes.
- [ ] A baseline entry downgrades its matching Arm B finding to WARN; editing the fused block re-arms FATAL.
- [ ] `bun test tests/unit/memory-union-verify.test.ts` — all existing tests pass unchanged plus the new pins.

## 7. Risks

- **Liberated parsing widens the matcher**: a fused blob now satisfies debts it previously flagged. Mitigated because the strict structural finding still fires in the same run — the union debt is forgiven only while the structural defect is loudly reported with a repair path.
- **Split heuristic**: splitting on `^## Session Summary` at line start could mis-split a block that legitimately quotes the heading as its own body line. Bounded: the split only applies to blocks already carrying `>= 2` occurrences (the established fuse signature, `:372-374`), and `--fix-structure` prints the diff before the operator re-runs the gate.
- **Baseline abuse**: the baseline is an escape hatch, not a bypass; it is file+hash-locked, loud (WARN), and owned by a person — no env var, no CI-side switch.

## 8. Open questions

1. Should the `--fix-structure` helper live in `scripts/verify-memory.ts` (extending the existing entry point) or as `scripts/helpers/memory-structure-fix.ts` called from both places? Recommended: helper module + thin CLI flags in `verify-memory.ts`.
2. Should stale baseline entries (file since repaired) be auto-pruned on the next successful gate pass? Recommended: report them as INFO, prune only on an explicit `--prune-baseline` flag.
