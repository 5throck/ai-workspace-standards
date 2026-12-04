#!/usr/bin/env bun
// @version 1.10.0
// v1.10.0 (2026-12-04, T-20261202-018 — design
//          docs/designs/2026-12-04-memory-union-fused-block-design.md §3.1-§3.2):
//          the fused-block phantom. `parseBlocks` splits only on `/\n---\n/`, so a
//          merge that lost a separator (two `## Session Summary` headings inside
//          ONE raw segment) parses as ONE block carrying the FIRST half's
//          identity — the second half's text is verbatim-present inside the fused
//          blob, yet matchesAny could not see it, so Arm A reported a PHANTOM
//          dropped-block for every fused-pair merge (verified live on merges
//          b1b210e12/a1ede710b/321272368/30dd379bb touching memory/2026-12-02.md)
//          and the prescribed remedy (append the named block) left the fused blob
//          in place: two rounds of FATAL plus a duplicated block. Fix, per the
//          design: new exported `parseBlocksLiberated(content)` — run parseBlocks
//          first, then split any block carrying >= 2 `## Session Summary` headings
//          at each SUBSEQUENT `^## Session Summary` line (line start, exact
//          heading text), producing one block per session half. It is used ONLY
//          in the debt enumeration paths — droppedBlocks' head-side AND
//          parent-side candidate sets, and the owedBlocks merged-present /
//          repairedAtHead satisfaction predicates — so a fused-pair merge reports
//          NO dropped-block finding while the STRICT parse stays in
//          verifyWellFormed and the `fused-heading` structural finding keeps
//          firing on every fused blob (Arm B and verifyUnion's embedded
//          well-formedness check are unchanged). Satisfaction contract (design
//          §3.2, pinned by the new FU- tests): a finding group is repaired-at-head
//          when every liberated debt block exists at head as its own SEPARATE
//          well-formed block — inserting the missing `---` before the second
//          `## Session Summary` heading satisfies it; appending a verbatim
//          duplicate while the fused blob remains does NOT (repairedAtHead's new
//          fused-merged clause checks each fused blob's liberated halves against
//          the STRICT head parse restricted to well-formed, non-fused head blocks,
//          so the still-fused blob cannot match its own first half via
//          heading+firstLine and an append satisfies nothing). Non-fused merged
//          blobs leave repairedAtHead byte-identical to v1.9.0 (the clause is
//          vacuous), so the whole v1.8.0 printed-debt contract carries over
//          unchanged. Pinned by FU-T1..T5 in tests/unit/memory-union-verify.test.ts.
// v1.9.0 (2026-11-29, T-20261129-024 — design
//          docs/designs/2026-11-29-memory-union-merge-enumeration-design.md):
//          the merge-window enumeration gap. listMemoryMerges' window was a
//          HEAD-rooted `git log --merges --full-history --since -n
//          maxCommits -- memory` — a recency-ordered PREFIX of HEAD
//          ancestry, not a graph-derived set of recent merges. Redo chains
//          orphan merges from that prefix: an interior redo merge (created
//          on the PR branch by merging main INTO the branch, landed on main
//          only via the final redo merge's SECOND parent — the #2235 shape,
//          5b0130650←694bc44d←8f1a005ea) is older-dated than the merge flood
//          and silently falls past the `-n` cap, so its union debt is never
//          scanned by step 3.88 and never spared by step 2. Live evidence at
//          origin/main 0e4a4f033: 129 memory-touching merges in the 7-day
//          window, 694bc44d sorting at position 49 — outside `-n 20` while
//          being an ancestor of HEAD with unrepaired debt. Fix: drop the
//          count cap from the git log entirely — the `--since` date window
//          (still bounded, no full-history scan) is the sole enumeration
//          bound, because ANY date-ordered count prefix evicts interior
//          merges once the flood exceeds the cap (a depth-bounded parent
//          walk was implemented first and REJECTED: with the linking redo
//          merge itself at position 48/129, no depth-2 walk from the top-20
//          seeds reaches the interior merge — the prefix cut, not ancestry,
//          is the root cause). `maxCommits` becomes the LOUD hard safety
//          valve (MERGE_SWEEP_HARD_CAP-class sizing, callers now pass 500):
//          when the date-window enumeration exceeds it the sweep truncates
//          at the cap with ONE WARN naming the consequence — truncation is
//          observable, never silent (silence was the defect, not the
//          bound's existence). Callers: dev-sync steps 2 and 3.88 bump their
//          valve 20 -> 500 (dev-sync 1.57.0); tier arms, satisfaction
//          predicates and the sinceDays<=0/maxCommits<=0 off-switch are
//          untouched. Sweep cost: bounded by the date window (129 merges x
//          2 diff-tree calls today on this repo), never by history length.
//          Pinned by ENUM-T1..T4 in tests/unit/memory-union-verify.test.ts —
//          ENUM-T4 (loud truncation) is the cross-version RED at 1.8.0 /
//          GREEN at 1.9.0 pin; ENUM-T1 pins whole-window coverage (24/24
//          merges in the redo-chain flood fixture, interior included and
//          scanned). The live silent-orphan defect (694bc44d outside `-n 20`
//          on origin/main) cannot recur: the tail is either enumerated or
//          loudly warned.
// v1.8.0 (2026-11-29, T-20261129-019 — design
//          docs/designs/2026-11-29-memory-union-satisfaction-design.md):
//          the dropped-block satisfaction defect. The gate's findings
//          enumerate drops against the MERGED BLOB
//          (droppedBlocks(ours, theirs, merged) inside verifyUnion), but
//          repairedAtHead's v1.1.0 satisfaction enumerated drops against the
//          FULL parent union vs the WORKING TREE. When a merge DELIVERED a
//          parent block that the worktree later lost (the non-merge-loss
//          class the gate's own design §5.3 documents as undetectable), that
//          block was never printed by the findings yet still failed the
//          predicate: restoring every NAMED block left the group FATAL
//          forever — the printed Fix guidance was unsatisfiable. Evidence
//          (2026-11-29): merges 694bc44d/85391583d/ef741b7db/5b0130650 (the
//          #2235/#2238 redo trains) — byte-for-byte restores of the named
//          'Skills Used' blocks in two worktrees kept the gate failing,
//          because the docs branch's 'Session Summary' block (delivered by
//          the merge, later lost by the redo chain) sat in the full-union
//          debt the findings never mention. This is the v1.5.0 head-side
//          principle (owedBlocks keys on MERGE-TIME debt, not worktree debt,
//          or sparing is "unfireable in the very deadlock it exists to
//          close") applied to the repair predicate: repairedAtHead now takes
//          `merged` and its satisfaction set is exactly the printed debt —
//          droppedBlocks(ours, theirs, merged) — checked against the head
//          content under the UNCHANGED match rules (exact text, or
//          heading+firstLine for headed blocks, plus the un-headed
//          absorption tolerance). The match rule is now one shared
//          matchesAny() used by droppedBlocks, repairedAtHead and
//          owedBlocks' oursCarries (three drift-prone copies before —
//          the satisfaction predicate MUST use the same matcher the
//          findings use). Not changed: droppedBlocks itself, verifyUnion
//          findings, owedBlocks entries, all tier arms, the window bounds
//          (7 days/20 merges — already bounded). Signature note: `merged`
//          is REQUIRED (repaired semantics are meaningless without the
//          merge blob the damage is measured on); the only callers are
//          unionScan's two tier arms + tests. Pinned by RV-T1..T3 and
//          T19-E2E (RED at 1.7.0 / GREEN at 1.8.0) in
//          tests/unit/memory-union-verify.test.ts.
// v1.7.0 (2026-11-23, T-20261123-009 — design
//          docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §2): the
//          step-2 sparing inventory learns the merge-delivered class. The PR #2160
//          incident: a merge DELIVERED a theirs-side branch=main session block into
//          the merged blob; a non-merge loss then removed it from the committed
//          state; the manual restore was re-collapsed by a retry's step-2
//          same-branch replace, because owedBlocks() keyed on MERGE-TIME debt only
//          (droppedBlocks: parent-vs-merged) and a block present in `merged`
//          produces no entry — the restored segment had nothing to
//          fingerprint-match. Fix (the v1.5.0 principle applied one level over):
//          after the existing parent loop, owedBlocks() emits one `merged-present`
//          entry per block of the merged blob — git-side MEMBERSHIP, no run-time
//          worktree delta (at the fateful run the restored block IS present in the
//          worktree, so a "merged blob minus current worktree" inventory would be
//          empty exactly when sparing must fire — the same unfireability v1.5.0
//          already diagnosed for merge-time debt). New OwedBlock.source
//          discriminator: "merge-drop" (the existing class — entries otherwise
//          unchanged) / "merged-present" (new). `parent` on merged-present entries
//          is INFORMATIONAL-ONLY: "ours" when the ours parent carries the block
//          under droppedBlocks.matchesHead's fingerprint rules, "theirs" otherwise
//          (a resolution-authored block in neither parent gets "theirs"); sparing
//          and tests key on block + source. No dedup against merge-drop entries
//          (the classes are disjoint by construction — a block cannot be both
//          absent from and present in the merged blob; sparing is a boolean
//          some()). Worktree gating unchanged: an absent worktree file still
//          contributes nothing and a merged===null (deleted-file) merge still
//          contributes nothing (the tier arms own those shapes). No new git
//          plumbing — the merged blob is already fetched and was discarded after
//          droppedBlocks; it is now parsed instead. dev-sync step 2's
//          isOwedSegment consumes the extended inventory UNCHANGED (generic
//          fingerprint matching) — dev-sync stays 1.53.0. Consequence for the
//          incident: restoring a merge-delivered block WITH its `branch=` marker
//          now survives step-2 replace/collapse; the marker-less workaround is no
//          longer required (landed marker-less legacy blocks append/never-match,
//          behavior unchanged). Accepted over-breadth (fail-safe, self-healing —
//          the v1.5.0 consequence class): a same-branch segment matching a
//          merged-present block is spared even when the block is also in HEAD and
//          the worktree (the ordinary post-merge state) until the merge ages out
//          of the 7-day/20-merge window — content preservation outranks
//          block-count hygiene. Pinned by tests/unit/memory-union-verify.test.ts
//          MP-T1..T4 (MP-T1 demonstrated RED at 1.6.0 / GREEN at 1.7.0).
// v1.6.0 (2026-11-20, U-20261120-001 — design
//          docs/designs/2026-11-20-runner-hardening-integrity-design.md §3.5):
//          the exit-128 noise closure. `git()` gains an `absentOk` option: when
//          set and the exit code is 128 — the DOCUMENTED absent-path signal of
//          `git show <commit>:<path>` ("null when the path is absent in that
//          commit — file added or deleted relative to that side") — the failing
//          ref is pushed onto a module-level collector and null is returned
//          SILENTLY, instead of the anonymous incomplete-sweep WARN that made
//          every merge-touched one-side-taken file emit up to 3 WARN rows per
//          sweep (20+ per 14-day scan in Projects/co-security). showBlob is the
//          ONLY absentOk caller; every other git() call (log, diff-tree,
//          show -s) keeps the strict WARN — which now also NAMES its failing
//          ref (`git <cmd> failed (exit <code>) on <args[1] ?? args.join(" ")>`)
//          so genuine failures stop being anonymous. Justification for treating
//          ALL showBlob 128s as absent-path (design item 2): the commit SHAs
//          come from the same repo's `git log --merges` moments earlier, so an
//          unknown-SHA 128 is not a real shape here; corrupt-object pathologies
//          surface through the remaining strict calls. `unionScan` and
//          `owedBlocks` each end with ONE INFO line naming the collected refs
//          (`N absent-side blob reads (documented no-data — file added/deleted
//          between sides): ref1, ref2, ref3 [+k more]`), then drain — two INFO
//          lines per dev-sync pipeline worst case, each naming refs, vs 20+
//          anonymous WARNs. The earlier same-id report (restore-then-re-collapse
//          loop, v1.5.0 spare semantics) is regression-pinned by the loop test
//          in tests/unit/memory-union-verify.test.ts (one-side-taken merge +
//          worktree repair converges: owedBlocks keeps the merge-time debt for
//          step-2 sparing while unionScan tiers the group repaired-at-head —
//          one 3.88 pass, no FATAL loop).
// v1.5.0 (2026-11-18, T-20261118-003 — design
//          docs/designs/2026-11-18-memory-gate-step2-deadlock-design.md §3.1):
//          new exported aggregate owedBlocks() — the gate's debt inventory as a
//          pure composition of listMemoryMerges + showBlob + droppedBlocks.
//          Step 2's branch-keyed session-block replace (dev-sync 1.52.0)
//          consults it to SPARE same-branch segments the union gate still owes,
//          closing the restore-then-re-collapse FATAL loop on branch=main
//          sessions. Head-side clarification vs §3.1's prose (verified during
//          implementation, DL-T1 red/green): the debt that matters is the
//          MERGE-TIME inventory the gate's Arm A findings flag — droppedBlocks
//          computed against the MERGED BLOB (the same call verifyUnion/§0's
//          "a parent-owed block per droppedBlocks" tiers on) — because debt
//          against the CURRENT WORKTREE zeroes out exactly when a restoration
//          is present (the restored block satisfies the debt before step 2
//          runs), making the sparing unfireable in the very deadlock it exists
//          to close. The worktree still gates the inventory per merge-touched
//          file: absent file → contribute nothing (the tier arms at the
//          unionScan absent/archive/tombstone shapes own that state; there is
//          no actionable worktree restoration to spare for). Consequence
//          (accepted, design R4-class): a block whose repair was already
//          committed stays in the inventory until the merge ages out of the
//          window — a same-branch verbatim re-match is spared (content
//          preserved) and the segment becomes replaceable again once the merge
//          ages out (self-healing). No new git plumbing (the sweep is re-run,
//          bounded and read-only — design R1 accepts the doubled cost;
//          memoization deferred until profiled). Deliberately NO activationIso
//          parameter: sparing is tier-agnostic (a WARN-tier owed block spared
//          is harmless, fail-safe) and keeps step 2 free of
//          GATE_3_88_ACTIVATED_AT — declared in dev-sync.ts AFTER step 2 in
//          that top-level-await script (TDZ hazard). No tier logic — the
//          caller needs only the inventory.
// v1.4.0 (2026-11-18, T-20261117-008 — design
//          docs/designs/2026-11-18-memory-union-archival-tier-design.md §2): the
//          archival tier now also satisfies block-drop findings for merges whose
//          dropped-block file was LATER archived. v1.2.0's archive fallback fires
//          only when the local gitignored memory/archive/<basename> copy exists AND
//          carries the parent-owed blocks — but a merge whose file existed AT the
//          merge with a block dropped (the v1.1.1 merged===null tombstone arm never
//          runs) and whose log a later housekeeping commit archived leaves a fresh
//          worktree with NO worktree file and NO archive copy: the finding stayed
//          FATAL until the merge aged out of the 7-day window (3 live /sync FATALs
//          on 2026-11-17, co-deck PR-2/PR-4/PR-5; the gate's own "restore in the
//          working tree" guidance fights step 3.8's re-archival — the T-20261106-007
//          deadlock one level up). Fix: when neither the worktree file nor the
//          archive copy is readable, consult the MEMORY.md tombstone row for the
//          file (tracked; same regex as the v1.1.1 arm, now shared as
//          hasMemoryTombstone) — tombstone present = sanctioned archival provenance
//          = tier 'historical' (WARN, ages out with the window; the drop content
//          stays recoverable from git history); no tombstone keeps the original
//          tier (fail-closed). An archive copy that IS readable but does not carry
//          the parent-union stays blocking (readable evidence outranks provenance,
//          locally actionable). Fresh clones get the WARN, not the FATAL — the
//          documented degradation (machinery design
//          docs/designs/2026-11-17-root-machinery-batch-design.md §6).
// v1.3.0 (2026-11-17, U-20261116-012 PR-2 compat — design
//          docs/designs/2026-11-17-root-machinery-batch-design.md §2.2 item 4): the
//          block-start well-formedness rule accepts a leading single-line HTML comment
//          before the first '## ' heading. dev-sync 1.50.0 prefixes its session blocks
//          with a `<!-- dev-sync:session branch=<branch> -->` identity marker (one block
//          per branch per day), and this gate's Arm B runs FATAL on every flat memory
//          log — without the relaxation every post-1.50.0 memory log would fail
//          "block does not begin with a '## ' heading". Scope is deliberately narrow:
//          only whole single-line `<!-- ... -->` lines at the top of a block are skipped;
//          prose, unterminated comments, and multi-line comments still fail the rule,
//          and the block/separator count invariant plus the fused-heading check are
//          untouched.
// v1.2.0 (2026-11-06, T-20261106-007 — the gate-deadlock closure): the
//          archive↔union-verify fight. Merge e73b51057 deleted
//          memory/2026-10-29.md (archive-memory 7-day retention, post-
//          activation); the gate's prescribed repair ("restore in the
//          working tree") is immediately undone by the SAME pipeline's
//          archive step (step 3.8 re-moves the file to memory/archive/
//          before step 3.88 reads it), and with the file absent from the
//          working tree the repaired-at-head check could not run — the
//          finding was permanently FATAL. Fix: the repaired-at-head check
//          now falls back to memory/archive/<basename> when the worktree
//          file is absent — the archive is the documented end-state for
//          aged logs and its content IS the parent blocks (relocated, not
//          destroyed). Also (T-20261106-005 item 2): listMemoryMerges no
//          longer silently fails open on git plumbing errors — a failed
//          log/ls traversal now emits a stderr WARN naming the failed
//          command so an incomplete sweep is observable instead of
//          indistinguishable from an empty window.
// v1.1.1 (2026-11-06, T-20261105-002 follow-through — first post-merge sync
//          finding): the deleted-file arm (archive-memory 7-day retention
//          deletes a flat log; merge e73b51057 landed that deletion
//          post-activation) pushed an unconditional FATAL 'file deleted while
//          a parent still carries session blocks'. Archival deletions are the
//          documented retention cycle — now tiered 'repaired-at-head' (INFO)
//          when the MEMORY.md index row for the deleted log survives (the
//          tombstone is the positive evidence); no tombstone keeps the
//          original tier (a genuine clobber deletion stays FATAL).
// v1.1.0 (2026-11-05, T-20261105-002 — the v1 gap this landing closes):
//          post-activation drop findings were unrecoverable. Arm A compared
//          the merge commit's OWN blob, so the documented "restore the named
//          block(s) in the working tree — the repair lands forward" could
//          never clear a finding: the damaged blob is immutable history and
//          the finding refired on every sync (design §5.3's "a repaired file
//          passes" premise did not hold for the shipped implementation).
//          Repair-completion semantics (design §5.3 made implementable): a
//          finding group whose damage is repaired AT THE CURRENT WORKING
//          TREE is tier 'repaired-at-head' (INFO, not blocking) — verified by
//          the new exported repairedAtHead(): every parent-owed block present
//          in the working-tree content under the SAME strict rules as
//          verifyUnion, PLUS one absorption tolerance for the pause-line
//          class: an UN-HEADED parent block (heading === '') counts as
//          restored when its trimmed text appears VERBATIM inside the
//          working-tree content (it was absorbed into a headed block).
//          Headed parent blocks keep the strict heading+firstLine rule —
//          containment alone cannot fake a heading.
// memory-union-verify.ts — memory session-block union-verify (merge-integrity
// design §5.1, T-20261104-001). On 2026-11-04 two independent PR conflict
// resolutions (#1842, #1845) silently corrupted memory/YYYY-MM-DD.md session
// blocks — dropped blocks and a fused heading/separator, no conflict markers,
// detectable only by a manual post-merge block audit. No machine gate compared
// a merge result against its parents. This helper provides that gate as a
// pure core (no git, fully unit-testable) plus a thin git-plumbing wrapper:
//
//   Arm A — merge-commit union-verify: for bounded recent merge commits
//     touching flat memory logs, every block present in EITHER parent must
//     appear in the merged result (order-tolerant, dedup-tolerant); the merged
//     result must be structurally well-formed. Catches the drop AND fuse
//     shapes regardless of which tool produced the merge.
//   Arm B — worktree structural integrity: every flat memory log at HEAD must
//     be well-formed (block count === separator count + 1; every block starts
//     with a `## ` heading after trim; no block carries ≥ 2 Session Summary
//     headings — the fused-separator signature). Catches fuses that arrived
//     via non-merge commits. Drops via non-merge commits are NOT detectable
//     here (no parents to compare) — documented limit (design §5.3).
//
// Detection rules (design §5.1):
//   1. Drop: every block in `ours` and every block in `theirs` (fingerprint =
//      exact trimmed block text) must appear in `merged`. Order is never
//      checked (union semantics are order-tolerant). Identical blocks present
//      in both parents and deduplicated to one in the merged result pass —
//      correct union behavior, not a drop.
//   2. Fuse: any parsed block in `merged` containing ≥ 2 `## Session Summary`
//      headings — the signature the 11-04 incident produced when a heading
//      and its separator fused. (Scoped to the Session Summary heading, NOT
//      all `^## ` lines: every healthy block legitimately carries four `## `
//      sections.) Also caught by rule 3's count invariant.
//   3. Well-formed result: nonEmptyBlockCount === separatorCount + 1, and
//      every block begins with a `## ` heading after trim. Separator count is
//      taken as the `/\n---\n/` split-point count (the verify-memory.ts:109
//      convention) so the two measures cannot disagree; the invariant was
//      verified against the live repo (memory/2026-11-04.md: 16 blocks / 15
//      separators).
//   4. Match strategy: exact trimmed-text fingerprint first; if not found, a
//      fallback match on `heading + firstLine` prevents false alarms when a
//      resolution legitimately reflowed whitespace inside an otherwise-intact
//      block — the finding fires only when neither matches.
//
// L0/L1 delivery note: dev-sync.ts is L0+L1 (byte-identical mirror), so this
// helper ships to templates/common/scripts/helpers. Unlike ticket-drift.ts it
// has NO L0-only dependency (node:fs + git subprocess only), so the check is
// fully armed everywhere; a variant repo with no memory merge commits simply
// passes — absent memory/ is a documented no-op handled at the dev-sync step
// layer (same posture as step 3.87).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** One parsed session block (verify-memory.ts:108-117 conventions). */
export interface MemoryBlock {
  /** First `^## (.+)` heading in the block (trimmed), or '' when absent. */
  heading: string;
  /** First non-empty line of the trimmed block (fallback-match component). */
  firstLine: string;
  /** The trimmed block text — the exact-text fingerprint. */
  text: string;
}

/** One integrity finding. `detail` names the block (heading + first content
 * line) and, for drops, the owning parent — enough for mechanical repair. */
export interface UnionFinding {
  kind: "dropped-block" | "fused-heading" | "malformed-result";
  /** Repo-relative file, e.g. memory/2026-11-04.md. */
  file: string;
  detail: string;
}

/** Splits content on the verify-memory.ts:109 separator convention and
 * extracts each non-empty block's heading, first CONTENT line and trimmed
 * text. `firstLine` deliberately skips the heading line itself: every healthy
 * session block's first raw line is `## Session Summary`, so a heading-inclusive
 * firstLine would make the heading+firstLine fallback match vacuously true
 * for every pair of blocks and silently disable drop detection. */
export function parseBlocks(content: string): MemoryBlock[] {
  const blocks: MemoryBlock[] = [];
  for (const raw of content.split(/\n---\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    blocks.push(toBlock(trimmed));
  }
  return blocks;
}

/** Shared heading/firstLine extraction for one trimmed block (parseBlocks'
 * v1.0.0 rules, extracted verbatim so parseBlocksLiberated produces identical
 * shapes). `firstLine` deliberately skips the heading line itself — see
 * parseBlocks' doc. */
function toBlock(trimmed: string): MemoryBlock {
  const lines = trimmed.split("\n");
  let heading = "";
  let headingIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^## (.+)$/);
    if (m) {
      heading = m[1].trim();
      headingIdx = i;
      break;
    }
  }
  let firstLine = "";
  if (headingIdx >= 0) {
    for (let i = headingIdx + 1; i < lines.length; i++) {
      if (lines[i].trim()) {
        firstLine = lines[i].trim();
        break;
      }
    }
  } else {
    for (const line of lines) {
      if (line.trim()) {
        firstLine = line.trim();
        break;
      }
    }
  }
  return { heading, firstLine, text: trimmed };
}

/** Fuse signature: number of `## Session Summary` heading lines in one block. */
function sessionSummaryCount(blockText: string): number {
  return (blockText.match(/^## Session Summary/gm) ?? []).length;
}

/** The exact-heading line test used for both the fuse signature's split and
 * --fix-structure's separator insertion (v1.10.0, design §3.1: "line start,
 * exact heading text"). */
function isSessionSummaryHeadingLine(line: string): boolean {
  return /^## Session Summary$/.test(line);
}

/** v1.10.0 (T-20261202-018, design §3.1): the LIBERATED block parse for the
 * debt-enumeration paths. Runs parseBlocks first, then splits every block whose
 * `sessionSummaryCount >= 2` (the established fuse signature) at each
 * SUBSEQUENT `^## Session Summary` line — the first heading stays with its own
 * segment (including any leading HTML-comment lines), each later heading starts
 * a new segment, and each segment carries its own heading + firstLine via the
 * shared extraction. Effect: a fused pair (a merge that lost the `---`
 * separator between two session blocks) parses as its two halves, so
 * matchesAny can resolve both parent blocks against the fused blob and the
 * phantom dropped-block finding disappears.
 *
 * Deliberately NOT used by verifyWellFormed: the STRICT parse is the structural
 * gate's input, and the `fused-heading` finding must keep firing on every fused
 * blob (design §3.1: "the run still shows the fused-heading structural finding
 * from the strict path"). Callers: droppedBlocks (head-side AND parent-side
 * candidate sets) and owedBlocks' merged-present enumeration — the debt
 * enumeration paths named by the design. */
export function parseBlocksLiberated(content: string): MemoryBlock[] {
  const out: MemoryBlock[] = [];
  for (const block of parseBlocks(content)) {
    if (sessionSummaryCount(block.text) < 2) {
      out.push(block);
      continue;
    }
    for (const halfText of splitFusedBlock(block.text)) {
      out.push(toBlock(halfText));
    }
  }
  return out;
}

/** Arm A/B rule 3: separator count = `/\n---\n/` split points on the raw
 * content (blockCount - 1 for a well-formed file). Empty-trailing-block edge:
 * a file ending in a bare separator yields an extra empty split part, which
 * the count treats as the malformed shape it is. */
function separatorCount(content: string): number {
  return content.split(/\n---\n/).length - 1;
}

/** Arm B (and Arm A rule 3): structural well-formedness of one memory log.
 * A file with zero blocks (empty/whitespace) is vacuously well-formed. */
export function verifyWellFormed(opts: { file: string; content: string }): UnionFinding[] {
  const { file, content } = opts;
  const findings: UnionFinding[] = [];
  const blocks = parseBlocks(content);
  if (blocks.length === 0) return findings;
  const seps = separatorCount(content);
  if (blocks.length !== seps + 1) {
    findings.push({
      kind: "malformed-result",
      file,
      detail: `block/separator count invariant violated: ${blocks.length} session block(s) vs ${seps} '---' separator(s) (expected blocks === separators + 1)`,
    });
  }
  for (const block of blocks) {
    // v1.3.0: leading single-line HTML-comment lines (the dev-sync session marker) do
    // not disqualify a block — evaluate the rule on the text after them.
    const blockLines = block.text.split("\n");
    let headingStart = 0;
    while (headingStart < blockLines.length && /^<!--.*-->$/.test(blockLines[headingStart].trim())) {
      headingStart++;
    }
    if (!blockLines.slice(headingStart).join("\n").startsWith("## ")) {
      findings.push({
        kind: "malformed-result",
        file,
        detail: `block does not begin with a '## ' heading after trim — first line: ${JSON.stringify(block.firstLine.slice(0, 120))}`,
      });
    }
    if (sessionSummaryCount(block.text) >= 2) {
      findings.push({
        kind: "fused-heading",
        file,
        detail: `block carries ${sessionSummaryCount(block.text)} '## Session Summary' headings — the fused heading/separator signature (two session blocks share one separator)`,
      });
    }
  }
  return findings;
}

/** Arm A: parent-union integrity of one merged memory log. Every block owed
 * by either parent must be present in `merged` (exact trimmed fingerprint
 * first, then heading + firstLine fallback — design §5.1 rule 4), and the
 * merged content must be structurally well-formed (rules 2 and 3). */
export function verifyUnion(opts: { file: string; ours: string; theirs: string; merged: string }): UnionFinding[] {
  const { file, ours, theirs, merged } = opts;
  const findings: UnionFinding[] = [...verifyWellFormed({ file, content: merged })];
  for (const { parent, block } of droppedBlocks(ours, theirs, merged)) {
    const label = block.heading !== "" ? `## ${block.heading}` : "(no heading)";
    findings.push({
      kind: "dropped-block",
      file,
      detail: `block dropped from the ${parent} side of the merge: ${label} — first line: ${JSON.stringify(block.firstLine.slice(0, 120))}`,
    });
  }
  return findings;
}

/** The v1.8.0 shared block-presence matcher (T-20261129-019): exact trimmed
 * text first, then heading+firstLine for headed blocks — ONE definition used
 * by droppedBlocks, repairedAtHead and owedBlocks' oursCarries, so the
 * satisfaction predicate cannot drift from the matcher the findings use
 * (three verbatim copies before this version). */
function matchesAny(candidates: MemoryBlock[], block: MemoryBlock): boolean {
  return (
    candidates.some((m) => m.text === block.text) ||
    candidates.some((m) => m.heading === block.heading && m.heading !== "" && m.firstLine === block.firstLine)
  );
}

/** The parent-owed blocks MISSING from `head` content. v1.10.0 (design §3.1):
 * BOTH candidate sets enumerate through the LIBERATED parse — the head/merged
 * candidates (so a fused blob resolves as its two halves and the phantom
 * dropped-block disappears) and the parent-side blocks (so a parent carrying a
 * pre-existing fused blob contributes halves, not the fused identity).
 * Parent-labeled so repair tooling can attribute the debt. */
export function droppedBlocks(
  ours: string,
  theirs: string,
  head: string,
): Array<{ parent: "ours" | "theirs"; block: MemoryBlock }> {
  const headBlocks = parseBlocksLiberated(head);
  const dropped: Array<{ parent: "ours" | "theirs"; block: MemoryBlock }> = [];
  for (const [parent, content] of [
    ["ours", ours],
    ["theirs", theirs],
  ] as const) {
    for (const block of parseBlocksLiberated(content)) {
      if (matchesAny(headBlocks, block)) continue;
      dropped.push({ parent, block });
    }
  }
  return dropped;
}

/** One block the union gate currently OWES: a parent-owed block from a bounded
 * recent merge that is NOT accounted for in the current working-tree content,
 * or (v1.7.0) a block the merge DELIVERED into the merged blob. Consumed by
 * dev-sync step 2's session-block replace to spare same-branch segments the
 * gate would otherwise re-collapse (T-20261118-003; T-20261123-009). */
export interface OwedBlock {
  /** Owning merge commit (full hash). */
  commit: string;
  /** Merge-touched flat memory log, repo-relative (e.g. memory/2026-11-04.md). */
  file: string;
  /** Which parent owes the block. For "merge-drop" entries this is the parent
   * whose block is missing from the merged blob. For "merged-present" entries
   * it is INFORMATIONAL-ONLY: "ours" when the ours parent carries the block
   * verbatim (the matchesAny fingerprint rules), "theirs"
   * otherwise (a resolution-authored block in neither parent gets "theirs"). */
  parent: "ours" | "theirs";
  /** The owed block (text / heading / firstLine — droppedBlocks' match keys). */
  block: MemoryBlock;
  /** v1.7.0 debt-class discriminator. "merge-drop" = merge-time debt (parent
   * block missing from the merged blob). "merged-present" = the merge
   * delivered the block INTO the merged blob (T-20261123-009) — a block a
   * non-merge loss or same-branch replace must not destroy, because the gate's
   * own merged blob carries it (no merge-time debt exists for it). */
  source: "merge-drop" | "merged-present";
}

/**
 * The debt inventory behind unionScan's Arm A findings, as a pure composition
 * of listMemoryMerges + showBlob + droppedBlocks (v1.5.0, T-20261118-003 —
 * design §3.1; v1.7.0 adds the merged-present class — T-20261123-009, design
 * docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §2). Runs the
 * SAME bounded sweep as unionScan; for each merge-touched file the inventory is
 * two disjoint classes:
 *
 *   "merge-drop" — droppedBlocks computed against the MERGED BLOB (the same
 *     call the gate's findings tier on, verifyUnion): the merge-time debt a
 *     working-tree restoration must satisfy. NOT the still-missing remainder
 *     against the current worktree: a restoration satisfies the worktree-side
 *     debt before step 2 ever runs, which would zero the inventory and make
 *     sparing unfireable in the exact deadlock it closes (head-side
 *     clarification verified by DL-T1's red/green; see the v1.5.0 header).
 *   "merged-present" (v1.7.0) — one entry per block of the merged blob itself
 *     (git-side membership; the blob was already fetched for droppedBlocks and
 *     previously discarded). The PR #2160 class: a merge DELIVERS a block into
 *     the committed state, a non-merge loss removes it, and step-2 sparing had
 *     no entry to fingerprint-match — the restore got re-collapsed. Deliberately
 *     NO worktree subtraction: at the fateful run the restored block IS in the
 *     worktree, so "merged minus worktree" is empty exactly when sparing must
 *     fire (the same paradox v1.5.0 solved one level over).
 *
 * Worktree gating per merge-touched file: an absent worktree file contributes
 * nothing (the archive/tombstone tier arms own that state — no actionable
 * worktree restoration exists to spare), and a merge that deleted the file
 * contributes nothing (unionScan's merged===null arm owns it). No tier logic:
 * the caller needs only which blocks are owed, class-, parent- and
 * commit-labeled.
 *
 * Deliberately NO `activationIso` parameter: sparing is tier-agnostic (a
 * WARN-tier owed block spared is harmless, fail-safe), and this keeps the
 * caller free of `GATE_3_88_ACTIVATED_AT` — declared in dev-sync.ts AFTER
 * step 2 in that top-level-await script, so referencing it earlier would TDZ.
 */
export function owedBlocks(opts: { sinceDays: number; maxCommits: number; cwd?: string }): OwedBlock[] {
  const cwd = opts.cwd ?? process.cwd();
  const owed: OwedBlock[] = [];
  for (const target of listMemoryMerges({ sinceDays: opts.sinceDays, maxCommits: opts.maxCommits, cwd })) {
    const [p1, p2] = target.parents;
    for (const file of target.files) {
      const ours = showBlob(p1, file, cwd);
      const theirs = showBlob(p2, file, cwd);
      const merged = showBlob(target.commit, file, cwd);
      if (merged === null) continue; // deleted-file arm — unionScan's tier arms own that shape
      try {
        readFileSync(join(cwd, file), "utf8");
      } catch {
        continue; // absent worktree file → contributes nothing (tier arms own that shape)
      }
      for (const { parent, block } of droppedBlocks(ours ?? "", theirs ?? "", merged)) {
        owed.push({ commit: target.commit, file, parent, block, source: "merge-drop" });
      }
      // v1.7.0 merged-present: the blocks the merge DELIVERED into the
      // committed state. `parent` is informational-only — ours when the ours
      // parent carries the block under the matchesAny fingerprint rules
      // (exact text, or heading+firstLine for headed blocks), "theirs"
      // otherwise.
      const oursBlocks = parseBlocksLiberated(ours ?? "");
      const oursCarries = (block: MemoryBlock): boolean => matchesAny(oursBlocks, block);
      // v1.10.0: the merged-present enumeration goes through the LIBERATED parse
      // (design §3.1 — the debt-enumeration paths): a fused merged blob
      // contributes its two halves as separate entries, so step-2 sparing can
      // fingerprint-match a same-branch segment that lives inside the fused
      // blob's second half (the fused identity only ever carried the first
      // half's heading+firstLine — the same phantom shape droppedBlocks had).
      for (const block of parseBlocksLiberated(merged)) {
        owed.push({
          commit: target.commit,
          file,
          parent: oursCarries(block) ? "ours" : "theirs",
          block,
          source: "merged-present",
        });
      }
    }
  }
  reportAbsentRefs(); // v1.6.0: ONE INFO naming the absent-side reads, then drain
  return owed;
}

/**
 * The T-20261105-002 repair-completion predicate, v1.8.0 semantics
 * (T-20261129-019): TRUE when every block of the PRINTED merge-time debt —
 * droppedBlocks(ours, theirs, merged), the exact enumeration verifyUnion's
 * findings tier on — is accounted for in the working-tree/head content
 * under the strict rules PLUS the absorption tolerance. Before v1.8.0 the
 * predicate enumerated the FULL parent union vs the worktree, silently
 * re-opening the undetectable non-merge-loss class (design §5.3) inside the
 * satisfaction check: a merge-delivered block later lost from the worktree
 * is never printed by the findings, so demanding it made the printed Fix
 * guidance unsatisfiable (the 2026-11-29 redo-train FATAL loop).
 *
 * Match rules (unchanged, now shared as matchesAny): exact trimmed text, or
 * heading+firstLine for headed blocks; an UN-HEADED debt block (the
 * single-line pause-window-note class) additionally counts as restored when
 * its trimmed text appears VERBATIM inside the head content (absorbed into
 * a headed session block). Headed debt is NEVER satisfied by containment: a
 * heading must match by heading+firstLine, so containment alone cannot fake
 * a headed block's presence.
 *
 * v1.10.0 fused-merged clause (T-20261202-018, design §3.2): when the MERGED
 * blob itself carries fused blocks, their liberated halves are part of the
 * repair debt — "every liberated debt block exists at head as its own SEPARATE
 * well-formed block". Each half must match the STRICT head parse restricted to
 * WELL-FORMED (non-fused) head blocks: a head that still carries the fused
 * blob cannot satisfy the second half at all, and the fused blob's own
 * heading+firstLine identity (its first half's) cannot self-satisfy half one —
 * so a separator-split repair (insert the missing `---` before the second
 * `## Session Summary` heading) satisfies, while leaving the blob fused or
 * appending a verbatim duplicate satisfies NOTHING (the merge finding stays at
 * its base tier and Arm B keeps FATALing on the structural defect). For
 * non-fused merged blobs the clause is vacuous and this predicate is
 * byte-identical to v1.9.0 — the v1.8.0 printed-debt contract carries over
 * unchanged.
 *
 * `merged` is REQUIRED: repair semantics are meaningless without the merge
 * blob the damage (and the printed findings) are measured on.
 */
export function repairedAtHead(opts: { ours: string; theirs: string; merged: string; head: string }): boolean {
  const { ours, theirs, merged, head } = opts;
  // v1.10.0 fused-merged clause FIRST: a fused-pair merge's phantom debt is now
  // EMPTY (the liberated candidates resolve it), so the early return below must
  // not bypass the halves-must-be-separate-at-head check — the design §3.2
  // append-duplicate pin rides on this ordering.
  if (!fusedHalvesSatisfiedAtHead(merged, head)) return false;
  const dropped = droppedBlocks(ours, theirs, merged); // the PRINTED debt, not the worktree delta
  if (dropped.length === 0) return true;
  const headBlocks = parseBlocks(head);
  for (const { block } of dropped) {
    if (matchesAny(headBlocks, block)) continue;
    if (block.heading !== "") return false; // headed debt: strict rule only
    if (!head.includes(block.text)) return false; // un-headed debt: absorbed verbatim?
  }
  return true;
}

/** v1.10.0 satisfaction helper (design §3.2): TRUE when every liberated half of
 * the merged blob's FUSED blocks exists at head as its own separate well-formed
 * block — matched against the strict head parse MINUS its own fused blocks, so
 * a still-fused head cannot self-satisfy and an appended duplicate (which
 * leaves the fused blob in place) satisfies nothing. Vacuously true when the
 * merged blob carries no fused block (the common shape — v1.9.0 semantics
 * preserved). Exported for unit-pinning the clause in isolation. */
export function fusedHalvesSatisfiedAtHead(merged: string, head: string): boolean {
  const headBlocks = parseBlocks(head).filter((b) => sessionSummaryCount(b.text) < 2);
  for (const fusedBlock of parseBlocks(merged)) {
    if (sessionSummaryCount(fusedBlock.text) < 2) continue;
    for (const halfText of splitFusedBlock(fusedBlock.text)) {
      const candidate = toBlock(halfText);
      if (matchesAny(headBlocks, candidate)) continue;
      if (candidate.heading !== "") return false;
      if (!head.includes(candidate.text)) return false;
    }
  }
  return true;
}

/** Splits one fused block's text at each subsequent `^## Session Summary` line
 * (the v1.10.0 liberated-split primitive, shared with parseBlocksLiberated and
 * --fix-structure's consumers). */
function splitFusedBlock(blockText: string): string[] {
  const lines = blockText.split("\n");
  const segments: string[][] = [];
  let current: string[] = [];
  let seenFirstHeading = false;
  for (const line of lines) {
    if (isSessionSummaryHeadingLine(line)) {
      if (!seenFirstHeading) {
        seenFirstHeading = true;
      } else {
        segments.push(current);
        current = [];
      }
    }
    current.push(line);
  }
  segments.push(current);
  return segments.map((seg) => seg.join("\n").trim()).filter((t) => t !== "");
}

/** Scan-layer exemption — the verify-memory.ts:37-42 EXEMPT_PATTERNS set
 * (MEMORY.md, meeting-*, adr-*, date-*-meeting) plus the memory/archive/
 * subtree. `relPath` is repo-relative, e.g. memory/2026-11-04.md. */
export function isExemptMemoryFile(relPath: string): boolean {
  const rest = relPath.startsWith("memory/") ? relPath.slice("memory/".length) : relPath;
  if (rest.includes("/")) return true; // nested subtree (memory/archive/, memory/skill-review/, ...)
  return (
    /^MEMORY\.md$/.test(rest) ||
    /^meeting-/.test(rest) ||
    /^adr-/.test(rest) ||
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}-.*-meeting/.test(rest)
  );
}

/** Flat memory/*.md file names (relative, repo-root-forward) that pass the
 * exemption filter — the shared scan target list for both arms. */
export function flatMemoryFiles(memoryDir: string): string[] {
  if (!existsSync(memoryDir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(memoryDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const rel = `memory/${entry.name}`;
    if (isExemptMemoryFile(rel)) continue;
    out.push(rel);
  }
  return out.sort();
}

// ── Git plumbing (thin wrapper; the pure core above carries the logic) ──────

/** One merge commit and the flat, non-exempt memory files it touched. */
export interface MergeScanTarget {
  commit: string;
  /** Parent hashes in git order — P1 = ours, P2 = theirs. */
  parents: string[];
  /** Repo-relative flat memory log paths touched by the merge. */
  files: string[];
}

/** One merge's union-verify result (findings plus the owning commit so the
 * dev-sync step can print repair guidance naming the exact blobs).
 *
 * `tier` implements the two-tier rollout (user-approved adaptation of design
 * §8 step 3, 2026-11-05): the design's "expected pass on first run" premise
 * was false — the 7-day window contains REAL landed union violations
 * (e.g. merge 3db832974 / PR #1850 dropped ~20 session blocks) that immutable
 * history cannot repair, so findings on merge commits committed at or before
 * the gate-activation instant are tier 'historical' (WARN, ages out with the
 * window) and only post-activation merges are tier 'blocking' (FATAL). */
export interface MergeScanResult {
  commit: string;
  file: string;
  findings: UnionFinding[];
  tier: "blocking" | "historical" | "repaired-at-head";
}

/** Module-level collector for absent-path (exit-128) refs gathered under
 * `absentOk` (v1.6.0, U-20261120-001). Sweeps report + drain at their end
 * (one INFO line each via reportAbsentRefs), so the collector is empty between
 * sweeps; a direct showBlob call outside a sweep stays silent until the next
 * sweep end — the documented trade of the pure exit-code classification. */
const absentRefs: string[] = [];

/** Emit ONE INFO line when the collector holds absent-side refs, then drain.
 * Design §3.5 item 3: `N absent-side blob reads (documented no-data — file
 * added/deleted between sides): ref1, ref2, ref3 [+k more]`. */
function reportAbsentRefs(): void {
  if (absentRefs.length === 0) return;
  const refs = absentRefs.splice(0, absentRefs.length);
  const head = refs.slice(0, 3).join(", ");
  const more = refs.length > 3 ? ` [+${refs.length - 3} more]` : "";
  console.info(
    `memory-union-verify: ${refs.length} absent-side blob reads (documented no-data — file added/deleted between sides): ${head}${more}`,
  );
}

/** Git plumbing failures are no longer silent (T-20261106-005 item 2): a
 *  failed call WARNs to stderr so an incomplete sweep is observable instead
 *  of indistinguishable from an empty window. Return contract unchanged:
 *  null = "no data" (fail-open at the caller).
 *  v1.6.0 (U-20261120-001): `opts.absentOk` + exit 128 is the DOCUMENTED
 *  absent-path signal of `git show <commit>:<path>` — the ref goes to the
 *  collector and null returns SILENTLY (the sweep's closing INFO line names
 *  it); the strict WARN below keeps every non-showBlob call observable, and
 *  now names its failing ref instead of staying anonymous. */
function git(args: string[], cwd: string, opts?: { absentOk?: boolean }): string | null {
  const res = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (res.exitCode !== 0) {
    if (opts?.absentOk && res.exitCode === 128) {
      absentRefs.push(args[1] ?? args.join(" "));
      return null;
    }
    console.warn(
      `⚠️  memory-union-verify: git ${args[0]} failed (exit ${res.exitCode}) on ${args[1] ?? args.join(" ")} — sweep results may be incomplete`,
    );
    return null;
  }
  return res.stdout.toString();
}

/** v1.9.0 hard safety valve on the date-window enumeration (T-20261129-024,
 * design §3): a ceiling for pathological floods, sized far above any
 * plausible `--since` window so it never fires in practice. Truncation is
 * LOUD (one WARN naming the consequence) — the v1.8.0-and-before failure was
 * not the existence of a bound but its SILENCE. */
const MERGE_SWEEP_HARD_CAP = 500;

/** Bounded Arm A sweep: merge commits from the last `sinceDays` days (the
 * date window is the enumeration bound — no count truncation), touching
 * anything under memory/, with the touched flat non-exempt memory logs
 * enumerated against each parent. A repo without merge commits touching
 * memory returns an empty list (documented no-op).
 *
 * v1.9.0 (T-20261129-024): the enumeration WAS a HEAD-rooted
 * `git log -n maxCommits` prefix — a recency-ordered slice of HEAD ancestry,
 * not a graph-derived set of recent merges. Interior redo merges (landed on
 * main only via a later merge's SECOND parent — the #2235 shape,
 * 5b0130650←694bc44d←8f1a005ea — and older-dated than the merge flood)
 * silently fell past the `-n` cap, so their union debt was never scanned by
 * step 3.88 and never spared by step 2. Live evidence at origin/main
 * 0e4a4f033: 129 memory-touching merges in the 7-day window, 694bc44d at
 * position 49 — outside `-n 20` while being an ancestor of HEAD with
 * unrepaired debt. Fix: drop the count cap from the git log entirely; the
 * `--since` date window (still bounded — no full-history scan) is the sole
 * enumeration bound, and `maxCommits` becomes the LOUD hard safety valve:
 * when the date-window enumeration exceeds it, the sweep truncates at the
 * cap with one WARN naming the consequence (never silent). Callers size the
 * valve above any plausible flood (dev-sync: 500). */
export function listMemoryMerges(opts: { sinceDays: number; maxCommits: number; cwd?: string }): MergeScanTarget[] {
  // Non-positive window disables the sweep entirely — git's --since is >=
  // semantics, so "0 days" would still include same-instant commits; the
  // bounded-window contract needs a hard off-switch.
  if (opts.sinceDays <= 0 || opts.maxCommits <= 0) return [];
  const cwd = opts.cwd ?? process.cwd();
  const logOut = git(
    [
      "log",
      "--merges",
      // --full-history is required: default history simplification prunes a
      // merge that is TREESAME to one parent for the pathspec — a clean union
      // merge that took one side's file verbatim (the shape union-verify most
      // needs to bless) would silently vanish from the sweep without it.
      "--full-history",
      `--since=${opts.sinceDays} days`,
      // v1.9.0: deliberately NO `-n` here — a count cap truncates in
      // reverse-commit-date order and evicts interior redo merges (older-
      // dated than the flood) from the sweep; see the function doc.
      "--format=%H %P",
      "--",
      "memory",
    ],
    cwd,
  );
  if (logOut === null) return [];
  const candidates: Array<{ commit: string; parents: string[] }> = [];
  for (const line of logOut.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [commit, ...parents] = trimmed.split(/\s+/);
    if (parents.length < 2) continue; // defensive: --merges guarantees >= 2
    candidates.push({ commit, parents });
  }
  if (candidates.length > opts.maxCommits) {
    // The valve firing means the flood exceeded the caller's sizing — report
    // it loudly instead of silently orphaning the tail (the v1.8.0 defect
    // shape). The head of the list is the newest merges; the tail debt ages
    // out with the window either way, but the operator must know.
    console.warn(
      `⚠️  memory-union-verify: merge sweep hit the hard safety valve — ${candidates.length} memory-touching merges in the ${opts.sinceDays}-day window, truncating at ${opts.maxCommits}; the tail merges' union debt is NOT scanned this run`,
    );
    candidates.length = opts.maxCommits;
  }
  const targets: MergeScanTarget[] = [];
  for (const { commit, parents } of candidates) {
    const touched = new Set<string>();
    for (const parent of parents) {
      const diffOut = git(["diff-tree", "-r", "--name-only", parent, commit], cwd);
      if (diffOut === null) continue;
      for (const f of diffOut.split("\n")) {
        const p = f.trim();
        if (!p.startsWith("memory/") || !p.endsWith(".md")) continue;
        if (isExemptMemoryFile(p)) continue;
        touched.add(p);
      }
    }
    if (touched.size === 0) continue;
    targets.push({ commit, parents: [parents[0], parents[1]], files: [...touched].sort() });
  }
  return targets;
}

/** `git show <commit>:<path>` — null when the path is absent in that commit
 * (file added or deleted relative to that side). v1.6.0: the ONLY absentOk
 * caller — exit 128 (the documented absent-path signal) is collected for the
 * sweep's closing INFO line instead of WARNing per read (U-20261120-001). */
export function showBlob(commit: string, file: string, cwd?: string): string | null {
  return git(["show", `${commit}:${file}`], cwd ?? process.cwd(), { absentOk: true });
}

/** MEMORY.md tombstone-row check for one flat memory log — the sanctioned-
 * archival positive-evidence token (v1.1.1 posture: the tombstone IS the
 * evidence; positive-evidence-only). False when the index is unreadable, so
 * every caller is fail-closed by construction. */
function hasMemoryTombstone(file: string, cwd: string): boolean {
  try {
    const memoryIndex = readFileSync(join(cwd, "memory", "MEMORY.md"), "utf8");
    const base = file.replace(/^memory\//, "").replace(/\.md$/, "");
    return new RegExp(`^\\| ${base} \\|`, "m").test(memoryIndex);
  } catch {
    return false;
  }
}

/** Full Arm A: run verifyUnion over the bounded merge sweep. A parent blob
 * missing (file added on the other side) contributes no obligations; a merged
 * blob missing while a parent has one is itself the extreme drop shape and is
 * reported as such.
 *
 * `activationIso` (e.g. '2026-11-05T00:00:00+09:00') is the two-tier rollout
 * gate-activation instant: merge commits whose committer date is strictly
 * AFTER it are tier 'blocking'; commits at or before it are tier 'historical'.
 * Omitted = every finding is 'blocking' (the design-literal posture). */
export function unionScan(opts: {
  sinceDays: number;
  maxCommits: number;
  activationIso?: string;
  cwd?: string;
}): MergeScanResult[] {
  const cwd = opts.cwd ?? process.cwd();
  const results: MergeScanResult[] = [];
  for (const target of listMemoryMerges({ sinceDays: opts.sinceDays, maxCommits: opts.maxCommits, cwd })) {
    const tier = tierFor(target.commit, opts.activationIso, cwd);
    const [p1, p2] = target.parents;
    for (const file of target.files) {
      const ours = showBlob(p1, file, cwd);
      const theirs = showBlob(p2, file, cwd);
      const merged = showBlob(target.commit, file, cwd);
      if (merged === null) {
        if (ours !== null || theirs !== null) {
          // v1.1.1 archived-retention tier: a flat log deleted while a parent
          // carries blocks is the DOCUMENTED archive-memory 7-day retention
          // cycle when its MEMORY.md index row survives (the tombstone IS the
          // positive evidence — the same positive-evidence-only posture as
          // filterTransientCheckouts). No tombstone row = original tier.
          let deletedTier: MergeScanResult["tier"] = tier;
          if (hasMemoryTombstone(file, cwd)) {
            deletedTier = "repaired-at-head"; // sanctioned archival — INFO tier shared
          }
          results.push({
            commit: target.commit,
            file,
            tier: deletedTier,
            findings: [
              {
                kind: "dropped-block",
                file,
                detail:
                  deletedTier === "repaired-at-head"
                    ? "file deleted in the merge commit — archive-memory 7-day retention (MEMORY.md tombstone row present; INFO, ages out with the window)"
                    : "file deleted in the merge commit while a parent still carries session blocks",
              },
            ],
          });
        }
        continue;
      }
      const findings = verifyUnion({
        file,
        ours: ours ?? "",
        theirs: theirs ?? "",
        merged,
      });
      if (findings.length > 0) {
        // v1.1.0 repaired-at-head: findings computed against the merge's own
        // blob, but the repair contract lands FORWARD — when the current
        // working-tree file accounts for every parent-owed block
        // (repairedAtHead), the group reports tier 'repaired-at-head'
        // (INFO) instead of blocking. Unreadable worktree file = not
        // proven repaired = original tier stands.
        let effectiveTier: MergeScanResult["tier"] = tier;
        try {
          const worktreeContent = readFileSync(join(cwd, file), "utf8");
          if (repairedAtHead({ ours: ours ?? "", theirs: theirs ?? "", merged, head: worktreeContent })) {
            effectiveTier = "repaired-at-head";
          }
        } catch {
          // v1.2.0 archive-location fallback (T-20261106-007): the worktree
          // file may be absent because step 3.8's archive-memory just moved
          // it to memory/archive/ — the documented end-state for aged logs.
          // The archived content IS the parent blocks (relocated, not
          // destroyed), so the repaired-at-head check runs against it.
          try {
            const archivedContent = readFileSync(join(cwd, "memory", "archive", basename(file)), "utf8");
            if (repairedAtHead({ ours: ours ?? "", theirs: theirs ?? "", merged, head: archivedContent })) {
              effectiveTier = "repaired-at-head";
            }
          } catch {
            // v1.4.0 archival-provenance tier (T-20261117-008 — design
            // docs/designs/2026-11-18-memory-union-archival-tier-design.md §2):
            // neither the worktree file nor the archive copy is readable — the
            // fresh-worktree shape. When the file was later archived by the
            // documented retention cycle, its MEMORY.md tombstone row (tracked;
            // same regex as the v1.1.1 merged===null arm, now shared as
            // hasMemoryTombstone) is the positive evidence of sanctioned
            // archival: the damaged blob is immutable history, the gate's
            // "restore in the working tree" guidance fights step 3.8's
            // re-archival, and the local-only archive fallback has nothing to
            // read — re-tier to 'historical' (WARN, ages out with the window;
            // the drop content stays recoverable from git history). No
            // tombstone = no provenance = the original tier stands
            // (fail-closed). Fresh clones get the WARN, not the FATAL — the
            // documented degradation (machinery design §6).
            if (hasMemoryTombstone(file, cwd)) {
              effectiveTier = "historical"; // sanctioned archival — WARN tier shared
            }
          }
        }
        results.push({ commit: target.commit, file, findings, tier: effectiveTier });
      }
    }
  }
  reportAbsentRefs(); // v1.6.0: ONE INFO naming the absent-side reads, then drain
  return results;
}

/** Commit date (committer, ISO-8601) of a merge commit; null when git fails. */
function commitDateIso(commit: string, cwd: string): string | null {
  return git(["show", "-s", "--format=%cI", commit], cwd)?.trim() ?? null;
}

function tierFor(commit: string, activationIso: string | undefined, cwd: string): "blocking" | "historical" {
  if (!activationIso) return "blocking";
  const date = commitDateIso(commit, cwd);
  if (date === null) return "blocking"; // fail-closed: undatable commit treated as new
  return date > activationIso ? "blocking" : "historical";
}

/** Arm B plumbing: verifyWellFormed over every flat, non-exempt memory log in
 * the working tree. Returns one entry per file that produced findings. */
export function wellFormedScan(opts: { memoryDir: string }): Array<{ file: string; findings: UnionFinding[] }> {
  const out: Array<{ file: string; findings: UnionFinding[] }> = [];
  for (const rel of flatMemoryFiles(opts.memoryDir)) {
    const abs = join(opts.memoryDir, rel.slice("memory/".length));
    const content = readFileSync(abs, "utf-8");
    const findings = verifyWellFormed({ file: rel, content });
    if (findings.length > 0) out.push({ file: rel, findings });
  }
  return out;
}
