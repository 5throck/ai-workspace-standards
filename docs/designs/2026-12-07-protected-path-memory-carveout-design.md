# Protected-Path Enforcement and the Memory Session-Append Carve-Out

- **Spec ID:** `2026-12-07-protected-path-memory-carveout-design`
- **Status:** Implemented
- **Date:** 2026-12-07 (amended 2026-12-07b, T-20261207-010; amended 2026-12-08, U-20261208-001)
- **Scope:** L0 merge gate (`scripts/merge-gate.ts`, delivered L0+L1) + `docs/protected-paths.json`; no sync-skill or runner-prompt edit
- **Related:** `docs/adr/0105-unified-batch-runner.md` (Decision 2, Amendment 2026-12-07); `T-20261207-007`; `docs/designs/2026-12-06-billing-fallback-merge-gate-design.md`; `docs/designs/2026-12-07-constitution-tier-accuracy-design.md` (where the conflict was filed)

## Summary

The protected-path floor and the sync pipeline contradicted each other. `/sync` step 2 always
appends a `memory/YYYY-MM-DD.md` session block to the PR; `docs/protected-paths.json` lists
`memory/**` as hold-for-human-merge; `scripts/merge-gate.ts` implemented no protected-path
logic at all. Read literally, every PR the runner produces is held forever, which denies
ADR-0105's premise that the runner merges nightly. Observed live on 2026-12-07: a
documentation PR appended its session block and therefore touched `memory/**`.

This design keeps the rule and makes the auto-append permissible through a precise,
mechanically checkable carve-out enforced by the merge gate.

## Requirements

1. `memory/**` MUST stay protected. The rule prevents an agent from rewriting or deleting
   session history in a PR it merges itself.
2. The gate MUST read `docs/protected-paths.json` and evaluate the PR's changed files
   against `protectedPaths` (gitignore-style, root-relative globs).
3. A match MUST refuse with a typed reason `protected_path:<glob>`.
4. Carve-outs (v1.1.0, extended v1.3.0 — §Amendment 2026-12-07b): a `memory/**` diff is
   permitted only as machine-written ADDITIVE content, each shape with its own predicate.
   - `memory/YYYY-MM-DD.md`: purely additive (no removed lines, no deletion, no rename), one
     contiguous block at end of file or mid-file only when the block ends with its own `---`
     separator, first content line `<!-- dev-sync:session branch=<PR head ref> -->`, and a
     `## Session Summary` heading.
   - `memory/skill-review/YYYY-MM-DD.md`: purely additive, one hunk, and the added block is
     the generator's own block (`# Skill Session Review — <file date>`, the
     `scripts/skill-session-review.ts vX.Y.Z` attribution, `## Summary`).
   - `--fix-structure` separator repairs: the diff adds nothing but `---` lines, each
     immediately before a `## Session Summary` heading, and changes no other line.
5. Everything else under `memory/**` MUST still refuse: `memory/MEMORY.md`,
   `memory/archive/**`, `memory/.structure-baseline.json`, any deletion, any edit to a
   pre-existing block or heading (including a same-branch block replacement), any marker
   naming another branch, and any hand-written addition to `memory/skill-review/**`.
6. The arm MUST fail closed: a missing or unreadable config refuses, and a carve-out
   candidate whose diff cannot be read refuses.
7. Every pre-existing verdict arm MUST keep its current behaviour and ordering semantics.
8. Enforcement lives in `scripts/merge-gate.ts` — not in the runner prompt.

## Enforcement Point

`scripts/merge-gate.ts` is the only in-repo gate that sees the PR's changed files, and the
only one that can see the diff when the carve-out is claimed. The runner prompt lives in an
out-of-repo store; `prompts.manifest.json` records its expected SHA256 and
`scripts/verify-prompt-integrity.ts` reconciles the live text against that manifest daily at
06:00 KST, out-of-process (v1.2.0, `T-20261207-018`), so a prompt self-edit is detected. A
verifier detects drift; it does not audit the predicate, so a prose predicate there stays
neither auditable nor testable (ADR-0105 preserved dissent S2). Putting the predicate in the
gate makes it mechanical, testable offline through fixtures, and identical for the sync skill
and the batch runner, which both call the gate.

The arm runs after the fork/author/foreign-ride checks and before the check-rollup arms, so a
protected PR can never report GREEN. It returns `REFUSED`, reusing the existing verdict rather
than adding a new one.

## Predicate (mechanical)

Given config globs `P` and changed files `F`:

1. `config = loadProtectedPaths(project)`; null config → `protected_path_config_unreadable`.
2. For each `f` in `F`: `glob = protectedGlobFor(f, P)`; no match → skip.
3. `f` is a carve-out candidate iff `glob === "memory/**"` and `f` matches
   `^memory/\\d{4}-\\d{2}-\\d{2}\\.md$`; otherwise it is a violation →
   `protected_path:<glob>`.
4. Violations refuse first (sorted, deterministic).
5. Candidates require a diff: `gh pr diff <n> --repo <repo>` live, `--diff-file` offline.
   No diff → `protected_path_diff_unavailable`.
6. `parseUnifiedDiff(diff)` → per-file hunks. For a candidate, `evaluateMemoryAppend`:
   - deleted / renamed → refuse
   - not exactly one hunk → refuse
   - any `-` line → refuse (`has_deletions`)
   - an added line followed by a context line (interior insertion) → refuse unless the
     block's last non-empty added line is `---` (`interior_insertion_unterminated`)
   - `oldCount` must equal `newCount - addedLines` (old side untouched) → else
     `old_side_changed`
   - header after stripping leading blanks and a `---` separator must equal the head-branch
     marker → else `marker_mismatch`
   - the block must include `## Session Summary` → else `missing_session_summary`
7. An allowed candidate is recorded as `memory_session_append:<path>`; the verdict proceeds
   to the unchanged check-rollup arms.

The position is proven by the diff, not by prose: git emits up to three trailing context
lines, so context after an addition means the insertion is interior. An interior block is
permitted only when it ends with its own `---` separator — otherwise it would fuse two
pre-existing blocks into one segment (the memory union gate's `[fused-heading]` defect,
observed live on 2026-12-07 in open runner PRs #2443/#2445). Context before the additions is
expected (the tail of the pre-existing file) and is safe because any removal is already
refused.

## Alternatives Considered

| Option | Verdict |
|--------|---------|
| Exempt `memory/**` entirely | Rejected. An agent could rewrite or delete session history in a PR it merges. |
| Narrow `memory/**` to `MEMORY.md` plus curated records | Rejected. Dated logs are exactly the surface an unattended merge could launder. |
| Declare memory writes ambient (no protection) | Rejected. Removes the floor for hand-curated memory and the archive. |
| Enforce in the runner prompt only | Rejected. Out-of-repo and unaudited: a prompt edit reaches no in-repo gate, and the 06:00 verifier detects drift but cannot evaluate a predicate offline. |
| Blob-prefix comparison instead of patch parsing | Viable but needs a base-blob fetch per candidate and an offline fixture of two blobs. Patch parsing is one call and one pure function, and its failure modes are all refusals. |

## Residual Risk

- A first-sync-of-day PR that adds a `memory/MEMORY.md` index row still holds for a human.
  Deliberate: index rows are a curated table and a cross-branch collision surface. Recorded
  in ADR-0105 Amendment 2026-12-07 §4.
- A same-branch block replacement still holds (see §Amendment 2026-12-07b). It is not a
  reachable shape for a PR's own unmerged block, and when it is reachable the block is
  landed history.
- Merge-artifact whitespace churn inside pre-existing blocks (a blank line added or moved by
  a conflict resolution) is not separator-only, so it still holds. That is deliberate: it
  edits a pre-existing block.
- A file whose last line lacks a trailing newline would show a `-`/`+` pair on append and
  refuse. Fail-closed and consistent with the rule; dev-sync always writes a trailing newline.
- `gh pr view --json files` caps the file list; a PR beyond the cap could hide a protected
  path. The cap exceeds observed PR sizes by a wide margin, and the secrets gate remains a
  second layer.

## Amendment 2026-12-07b (T-20261207-010): the remaining machine-written shapes

The first amendment left three shapes held: the step 3.96c skill-review append, the B2
same-branch block replacement, and `--fix-structure` separator repairs. Each was decided
against one test: **does extending the carve-out let an agent rewrite history in a PR it
merges itself?**

| Shape | Ruling | Reasoning |
|-------|--------|-----------|
| `memory/skill-review/YYYY-MM-DD.md` (step 3.96c) | **Admitted** | `scripts/skill-session-review.ts` writes the file append-only (`fs.appendFileSync` with a `---` separator when it exists) and never rewrites an existing line, so no shape it produces can alter history. 60 skill-review file diffs across the last 200 first-parent merges carry **0** removals. |
| `--fix-structure` separator repairs | **Admitted** | `helpers/memory-structure-fix.ts` inserts only `---` lines; the bytes between split points are carried verbatim. Content-preserving by construction, and the sync memory gate *requires* the repair. |
| Same-branch block replacement (B2) | **Held** | `gh pr diff` is a merge-base diff. A removal therefore reaches content that already exists on the base branch — a landed block. A within-PR re-run whose earlier block lives only on the PR branch nets out as a purely additive append, so the shape as framed never reaches the gate. Measured: **0** of 140 PRs removed their own branch marker; **21** removed a foreign one, i.e. every observed removal rewrote another branch's landed record. Admitting it answers the test with "yes". |

### Extended predicate (mechanical)

`evaluateProtectedPaths` now classifies a `memory/**` candidate as a dated log
(`memory/YYYY-MM-DD.md`) or a skill-review report (`memory/skill-review/YYYY-MM-DD.md`);
every other match is still a violation.

Dated logs keep the v1.1.x append arm and gain `evaluateMemoryAdditiveShapes`, which admits
a diff only when it deletes nothing and **every contiguous added run** is one of:

- the PR's own session block — after leading blanks and at most one `---`, the first line is
  `<!-- dev-sync:session branch=<head> -->`, a `## Session Summary` heading is present, an
  interior block ends with its own `---`, there is exactly one own-branch block, and no
  foreign session marker appears anywhere in the additions; or
- a separator repair — every added line is `---`, the next post-image line is
  `## Session Summary`, and the previous one is not another `---`.

The shapes compose in one file (a repair hunk plus the branch's own appended block at EOF),
which is the live shape of PR #2413. Anything the predicate cannot classify refuses.

Skill-review reports are admitted only when the diff is one hunk, purely additive, and the
added block starts with `# Skill Session Review — <file date>`, carries
`> Auto-generated by scripts/skill-session-review.ts v<semver>.`, and carries `## Summary`.
A line change, a hand-written addition, or a block for a different date refuses.

Carve-out labels: `memory_session_append:<path>`, `memory_separator_repair:<path>`,
`memory_skill_review_append:<path>`. Refusals keep the v1.1.x
`memory_append_refused:<path>:<why>` vocabulary and add
`memory_additive_refused:<path>:<why>` / `memory_skill_review_refused:<path>:<why>`.

### Acceptance criteria (amendment)

- [x] A generated skill-review block appended at EOF passes; a line change inside the file,
      a hand-written addition, a block without the attribution, and a block for another date
      all refuse.
- [x] A separator-only repair before a fused `## Session Summary` passes; a stray separator,
      a separator after another separator, and a repair carrying any other added line refuse.
- [x] A repair and the branch's own block in one diff pass together.
- [x] A same-branch block replacement (partial and whole) still refuses, and so does an edit
      to another branch's block and a foreign marker smuggled into the additions.
- [x] Every v1.1.x/v1.2.0 case keeps its behaviour and its reason string.

## Acceptance Criteria

- [x] A PR touching `CONSTITUTION.md` refuses with `protected_path:CONSTITUTION.md`.
- [x] A PR whose only `memory/**` change is an additive session-block append for its own
      branch passes the protected-path arm and reaches GREEN.
- [x] A PR deleting a line under `memory/**` refuses.
- [x] A PR touching `memory/MEMORY.md` refuses.
- [x] A missing or unreadable `docs/protected-paths.json` refuses.
- [x] A separator-terminated block inserted mid-file after a main merge passes the
      protected-path arm; an unterminated one refuses.
- [x] Omitting the protected state in a caller fails closed (`protected_paths_unverified`).
- [x] ADR-0105 Decision 2 amended; `docs/protected-paths.json` carries a `v2026-12-07` note
      and the machine-readable carve-out block.
- [x] Gates green: `audit.ts`, `typecheck.ts`, `verify-scripts.ts --verify`,
      `verify-adr-governance.ts --strict`, `tests/unit/merge-gate.test.ts`.

## Amendment 2026-12-08 (U-20261208-001): the multi-hunk additive block and the markerless rich block

Two live shapes still defeated the carve-out on co-security PRs #240, #247 and #248/#249. In all
three the memory diff was a session block the pipeline itself produced; the gate refused, and the
caller merged with `gh pr merge --squash` after recording the refusal.

| Shape | Cause | Fix |
|-------|-------|-----|
| `marker_mismatch` | dev-sync's rich-block skip path: step 2's legacy exact-subject skip matched a hand-written ("rich") session block that lacked `<!-- dev-sync:session branch=... -->`, suppressed the marked append, and the PR landed a markerless block. | **dev-sync 1.65.0** — the path now *adopts* the block: it inserts this branch's marker above the block's `## Session Summary` heading and skips the duplicate append. A markerless block already present on the merge base (`origin/main`, falling back to HEAD) is landed history and is left byte-identical; that run keeps the append. The pipeline therefore emits a marker on every path. |
| `not_single_hunk` | A mid-run `git merge origin/main` reshapes one appended block across several hunks: git aligns identical section lines inside the block with lines already on the base. The change is still purely additive, but the v1.1.x "one contiguous hunk" assumption refuses. | **merge-gate 1.5.0** — a joined predicate, used only when the per-run classification fails and the file has multiple hunks. Every hunk must be purely additive (no `-` line, old side untouched) and the added lines, read in file order, must form exactly one own-branch block: own marker after leading blanks/one `---`, exactly one session marker, exactly one `## Session Summary`, no `---` closing the block early, and an added `---` terminator when the block is interior. |

The protection is unchanged: a foreign-branch marker, a second block, `memory/MEMORY.md`,
`memory/archive/**`, `memory/skill-review/**` hand edits, a removal, and every modification of an
existing line still refuse with the existing vocabulary. A single-hunk diff never reaches the
joined predicate, and every other verdict arm is untouched.

### Acceptance criteria (2026-12-08 amendment)

- [x] dev-sync emits a marker for an unlanded markerless same-subject block and does not duplicate it
      (B-T7); a markerless block already on the merge base is left byte-identical (B-T7b).
- [x] A multi-hunk purely additive own-branch block is admitted (merge-gate (4a)).
- [x] A multi-hunk change containing a removal still refuses with `has_deletions` ((4b)).
- [x] A multi-hunk change joining two branches' blocks refuses with `foreign_session_marker` ((4c)).
- [x] A multi-hunk additive change that is not an own block refuses ((4d)).
- [x] Every v1.1.x/v1.2.0/v1.3.0 case keeps its behaviour and its reason string.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — no agent, hook, skill or command surface changes | N/A |
| Antigravity (GEMINI.md) | None by explicit justification: the change is an in-script predicate with no platform-specific entry point; the gate is invoked identically from every platform's sync path | N/A |
| templates/common | Propagation required — `merge-gate.ts` is L0+L1, delivered by the sync propagation step | `templates/common/scripts/merge-gate.ts`, `templates/common/scripts/SCRIPTS.md` |
