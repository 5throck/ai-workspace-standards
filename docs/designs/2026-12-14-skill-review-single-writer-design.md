# Skill-Review Single-Writer Aggregation

- **Spec ID:** `2026-12-14-skill-review-single-writer-design`
- **Status:** Implemented
- **Date:** 2026-12-14
- **Scope:** `scripts/skill-session-review.ts` (L0+L1, v1.5.0) + `scripts/dev-sync.ts` step 3.96c (L0+L1) + `tests/unit/skill-session-review-*.test.ts` (L0) + `templates/common/.gitattributes` (L1) + `templates/co-deck/.gitattributes` + `docs/governance/automation-prompts/runner-v9.snapshot.txt` and `prompts.manifest.json` (L0-only). `scripts/merge-gate.ts` predicate is **unchanged**.
- **Related:** ADR-0067 (session-evidence skill review loop); ADR-0105 (unified 03:00 batch runner, Decision 2 protected paths); `T-20261207-010` (merge-gate carve-out for machine-written memory shapes); `T-20261207-015` (block idempotency, script v1.4.x); `docs/designs/2026-09-06-skill-session-review-design.md`; `docs/designs/2026-12-07-skill-review-block-idempotency-design.md`; `docs/designs/2026-12-07-protected-path-memory-carveout-design.md`; `docs/designs/2026-12-06-billing-fallback-merge-gate-design.md`

## Summary

`scripts/skill-session-review.ts` v1.4.1 makes its write idempotent **per (date, branch)**, but
the file is shared **per date**. Every parallel session that runs `/sync` on the same day
appends or replaces *its own* block in the *same* `memory/skill-review/YYYY-MM-DD.md`, so when
those branches' PRs merge in sequence the second merge conflicts with the first — not on
duplicate text, but on the same file region. Observed: `memory/skill-review/2026-12-07.md`
held **54** generated blocks from many branches; `T-20261207-010` and `T-20261207-015` record
repeated holds and manual conflict repairs.

Per-branch block identity solved duplicate stacking; it cannot solve cross-branch file
contention, because it still allows N writers to the same path. This design removes the
contention instead: **one writer, one file per date, on the default branch only.** The
script becomes report-only by default and writes only when explicitly asked to aggregate, on
the default branch, for one completed day.

## Problem

Three properties of the current pipeline combine into the defect:

1. **Shared anchor, many writers.** `dev-sync.ts` step 3.96c runs on *every* `/sync`, from
   *every* branch. Each run reads `memory/skill-review/<date>.md`, computes a block, and
   writes the file. Branch B's write is a read-modify-write of a region Branch A is also
   changing.
2. **Git cannot merge the region.** Both branches modify the same tail region of the same
   file. `.gitattributes` at the workspace root declares `memory/**/*.md merge=union`, but
   union is a *client-side* merge driver: GitHub's server-side mergeability computation and
   `gh pr merge` do not honor it, so the pull request reports a conflict regardless.
   `templates/common/.gitattributes` and every fleet checkout declare only
   `memory/*.md merge=union`, which does not even match the nested
   `memory/skill-review/` path (`*` does not cross `/` in gitattributes).
3. **The block is derived data.** `observed_symptom` + `evidence` blocks are a pure function
   of `memory/<date>.md` plus git skill changes. Keeping N independently written copies of
   derived data in one file buys nothing and costs a conflict per parallel merge.

The merge gate already recognizes this surface: `evaluateSkillReviewAppend` admits a
purely additive single-hunk append and refuses anything that removes a landed line
(`T-20261207-010`). That predicate is correct and stays. What changes is *who writes and how
often*.

## Requirements

1. **At most one** `memory/skill-review/YYYY-MM-DD.md` content block per date may exist in
   the repository at any time. No per-branch files, no per-branch blocks for the same date.
2. The script MUST be **report-only by default**: it parses evidence, derives symptoms, runs
   structural checks, and emits console/JSON output, but it MUST NOT create, modify, or
   delete anything under `memory/skill-review/` unless `--aggregate` is passed.
3. `--aggregate` MUST fail closed unless the checked-out branch is the repository's default
   branch (`main` or `master`). There is no override flag, no environment bypass, no
   "continue anyway" path.
4. `--aggregate` MUST target exactly one date: `--date <YYYY-MM-DD>` when supplied, otherwise
   the **previous local day**. It MUST NOT default to "today".
5. `--aggregate` MUST collapse every existing generated block for the target date into one
   block, at the position of the first such block, and MUST leave all non-date content
   byte-identical.
6. Human triage (`diagnosis.likely_cause`, `candidate.*`, `status`) filled in any existing
   block for that date MUST survive aggregation, merged by `skill::type` key. Triaged entries
   the current evidence no longer derives MUST be kept verbatim.
7. Aggregation MUST be idempotent and byte-stable: a second run over unchanged inputs MUST
   produce byte-identical content, MUST NOT rewrite the file, and MUST report `unchanged`.
8. `dev-sync.ts` step 3.96c MUST invoke the script in report-only mode unless
   `SKILL_REVIEW_AGGREGATE=1` is set, and MUST forward `SKILL_SESSION_REVIEW_DATE` as
   `--date` when set. The step stays non-fatal.
9. The generated block's first content line and attribution line MUST remain exactly what
   `evaluateSkillReviewAppend` expects, so an aggregate file created fresh is admitted without
   a merge-gate change.
10. The change MUST reach `templates/common/` (script, `dev-sync.ts`, `.gitattributes`) and
    fleet projects through the normal L0→L1 publish + upgrade wave. No variant-only script.

## Decision

### Invariant

> **At most one `memory/skill-review/YYYY-MM-DD.md` block per date.** Only a run whose HEAD is
> the repository default branch and which carries `--aggregate` may write that block.
> Feature branches are report-only and never write. The nightly runner's close-out `/sync` is
> the single writer, at most once per repository per night.

The file is a **daily aggregate artifact**, not a per-session log. Session-level detail stays
where it already lives: `memory/<date>.md` (append-only session blocks, union-merged locally,
one file per date) and the console/JSON report the script prints on every run.

### Mode split

| Invocation | Writes `memory/skill-review/`? | Target date | Exit |
|---|---|---|---|
| `bun scripts/skill-session-review.ts` | No (report-only) | today (local) — unchanged | 0 |
| `… --json` | No | today | 0 |
| `… --dry-run` | No | today | 0 |
| `… --date D` | No | D | 0 |
| `… --aggregate` | Yes, if guard passes | **yesterday** (local) | 0 / 2 |
| `… --aggregate --date D` | Yes, if guard passes | D | 0 / 2 |
| `… --aggregate --dry-run` | No | yesterday | 0 / 2 |

Two deliberate asymmetries, both intentional:

- **Report-only keeps "today".** A feature-branch `/sync` during the working day reports on
  the evidence it just wrote to `memory/<today>.md`; changing that default would make the
  mid-session report describe a different day than the session it is reporting on.
- **Aggregate defaults to yesterday.** The unified batch runner's close-out `/sync` executes
  between 03:00 and 12:45 the *next* day, so the day it can report on with complete evidence is
  the previous day.

`--branch` is still accepted (and still reported in JSON) but has **no effect** on the write:
aggregate keying is by date only. `SKILL_SESSION_REVIEW_BRANCH` is read only for the
report-only diagnostic path.

### Default-branch guard (fail closed)

Resolution order, all read-only:

1. `git symbolic-ref --quiet --short HEAD` → the checked-out branch name. Failure (detached
   HEAD, unborn branch) → refuse with `detached_head`.
2. The name MUST be exactly `main` or `master` → otherwise refuse with
   `not_default_branch:<name>`.
3. `git symbolic-ref --quiet --short refs/remotes/origin/HEAD` → `origin/<default>`. When it
   resolves, `<default>` MUST equal the HEAD name → otherwise refuse with
   `default_branch_mismatch:<head>!=<origin>`. When it does not resolve (offline checkout, no
   remote) the local name from step 2 stands.

A refusal prints a single actionable line naming the guard that failed and the remedy
(`check out the default branch and re-run`), emits the JSON refusal object, and exits **2**.
Exit code 2 is new and means "aggregate authorization refused"; 1 remains "internal error".
No file is created, truncated, or partially written on any refusal path.

`dev-sync.ts` treats a non-zero exit of this step as a WARN (step 3.96c is non-fatal), so a
refused aggregation degrades to "no aggregate written tonight" rather than a failed sync — but
the warning carries the guard reason so the miss is visible in the run log.

### Aggregate algorithm

```
inputs:  date, existingFile (may be absent), records (derived), findings, branch (diagnostic)
output:  { content, action: created|collapsed|appended|unchanged }
```

1. **Classify segments.** Split the existing file into segments on separator lines (a line
   whose content is exactly `---`). A segment is `generated-for-date` when its first
   non-blank line equals `# Skill Session Review — <date>`. Everything else (a block for
   another date, hand-written prose, an operator note) is `other`.
2. **Harvest triage.** Run the existing `extractTriage` over the concatenation of *all*
   `generated-for-date` segments in file order; merge by `skill::type`; per field the **first
   non-empty value in file order** wins, and `status` takes the first value that is neither
   `""` nor `proposed` (falling back to `proposed`).
3. **Render one block** from `records` with the merged triage applied through the existing
   `renderEntry`. Triaged entries whose key is not in `records` are emitted verbatim after the
   derived entries, in triage-map order.
4. **Place it.**
   - No `generated-for-date` segment → append the block at end of file, preceded by a `---`
     separator when the file is non-empty (`appended`; when the file does not exist,
     `created`).
   - One or more → replace the **first** `generated-for-date` segment in place, delete every
     later `generated-for-date` segment **together with the separator immediately preceding
     it** (so no two separators become adjacent), and keep every `other` segment and its
     separator in its original order (`collapsed`; `appended` does not apply).
5. **Write only if changed.** Compare the rendered bytes with the on-disk bytes. Equal →
   `unchanged`, no `fs.writeFileSync`, no `mkdirSync` (the prior contract that a second run
   produces *no diff at all* is preserved). Different → create `memory/skill-review/` if
   missing, then write UTF-8 with exactly one trailing newline.
6. **Report.** Console: `✓ Review report collapsed: memory/skill-review/<date>.md (N blocks → 1)`
   / `appended` / `created` / `unchanged`. JSON adds the additive fields
   `mode: "aggregate"`, `action`, `target_date`, `collapsed_blocks`, `guard: { ok, branch, why }`;
   all existing JSON keys keep their names and meanings.

### Generated block shape

Unchanged header contract (`evaluateSkillReviewAppend` pins the first line and the
attribution), with a date-only identity marker replacing the branch marker:

```
# Skill Session Review — 2026-12-14

> Auto-generated by scripts/skill-session-review.ts v1.5.0.
> `observed_symptom` + `evidence` are automatic. `diagnosis` and `candidate`
> are filled at human triage (PM / lifecycle-manager). Never auto-applied.

<!-- skill-session-review:block date=2026-12-14 aggregate=1 -->

## Summary
...
```

The marker is **not** the key (legacy markerless blocks must collapse too, and the gate does
not read markers); it exists so a human and a test can tell an aggregate block from a legacy
branch block. The key is `# Skill Session Review — <date>` in the file for date `<date>`.

### dev-sync wiring (step 3.96c)

```ts
const reviewArgs = ["scripts/skill-session-review.ts"];
if (process.env.SKILL_REVIEW_AGGREGATE === "1") {
  reviewArgs.push("--aggregate");
  const d = process.env.SKILL_SESSION_REVIEW_DATE;
  if (d) reviewArgs.push("--date", d);
}
const reviewRes = await $`bun ${reviewArgs}`.nothrow();
```

The arguments are passed as an argv array (Bun Shell flattens arrays), never interpolated into
a shell string. No other behavior of step 3.96c changes. `--date` is validated by the script
(`^\d{4}-\d{2}-\d{2}$`, plus a real-calendar-date check); an invalid value refuses with exit 2
in aggregate mode and falls back to the default otherwise.

Ordering note that makes the guard satisfiable: in `dev-sync.ts`, step 3.96c runs while HEAD is
still the default branch — the `pr/<timestamp>-<slug>` branch is created in **step 5**, after
every gate. The nightly runner therefore aggregates on `main`/`master` and the resulting file
is committed into that night's PR by the existing step 5/6 path.

### Merge-gate interaction (unchanged predicate, deliberately)

`evaluateSkillReviewAppend` (merge-gate v1.8.1) keeps its shape. Against the aggregate output:

| Rollout situation | Diff shape | Gate outcome |
|---|---|---|
| First aggregate for a date, no prior file | new file, one additive hunk: H1, attribution, marker, `## Summary` | admitted (`memory_skill_review_append:<path>`) |
| Rollout day: aggregate replaces a legacy multi-block file | hunks with `-` lines | `REFUSED` / `memory_skill_review_refused:<path>:has_deletions` — one human merge |
| Operator re-aggregates an already-landed date | replacement | `REFUSED` — one human merge (fail closed) |

Extending the carve-out to replacements would admit "rewrite landed history", which is exactly
what the protected-path floor exists to prevent (`T-20261207-010` §Amendment ruling on B2).
The single human merge on rollout day is the accepted cost of keeping that floor intact.

### Union merge: belt-and-braces only

`memory/skill-review/*.md merge=union` is added to `templates/common/.gitattributes` and
`templates/co-deck/.gitattributes`. It is **explicitly not the fix**: GitHub ignores merge
drivers, and union on a per-branch append model would have produced a file with every
branch's block rather than a conflict (which is how `2026-12-07.md` reached 54 blocks). The
rule only keeps a local `git merge` from producing conflict markers if a stray per-branch write
ever appears again.

## Alternatives Considered

| Option | Verdict |
|---|---|
| **Union merge** (`memory/skill-review/*.md merge=union` as the actual fix) | **Rejected.** Union is a client-side merge driver. GitHub's server-side mergeability check and `gh pr merge` do not run it, so the reported PR conflicts persist — the evidence is the repeated holds on `T-20261207-010`/`T-20261207-015` despite `memory/**/*.md merge=union` already being declared at the root. Union also silently concatenates N branches' blocks, which is how one day reached 54 blocks. Kept only as a local-merge convenience. |
| **One file per branch** (`memory/skill-review/<date>-<branch>.md`) | **Rejected by the owner.** It removes the same-file contention but produces multiple files per date, contradicts the "one review artifact per day" reading of ADR-0067, multiplies protected-path files that each need a merge-gate carve-out, and leaves an unbounded, never-pruned directory. |
| **Keep per-branch blocks, add a lock / retry / rebase-on-conflict step in `/sync`** | Rejected. It treats a shared-writer design as a scheduling problem: the runner would still need N merges, N rebases, or a serialization primitive GitHub does not offer, and every developer `/sync` would still depend on a race the pipeline must win. |
| **Keep the current always-write append/replace, dedupe at triage time** | Rejected. The defect *is* the write. Every `/sync` still diffs a protected path and every parallel merge still conflicts. |
| **Rewrite the whole file from the day's evidence (drop triage)** | Rejected. Destroys human adjudication (`T-20261207-015` exists precisely to preserve it) and the audit trail of entries the evidence no longer derives. |
| **Report-only with no writer at all** | Rejected. ADR-0067 requires a persistent, dated artifact that quarterly review can read; a console-only loop leaves no record. |
| **Per-date writer gated on the default branch (chosen)** | **Adopted.** One writer, one file per date, derived data recomputed from landed evidence, triage preserved, merge-gate contract satisfied by construction. |
| **Time-windowed "first sync of day wins"** | Rejected. Depends on wall-clock ordering across machines and merges; the first PR to merge is not the first PR to run, and the window is unenforceable without a broker. |

## Compatibility & Migration

**Legacy multi-block files are not rewritten wholesale.** Only the target date is collapsed;
files for every earlier date keep their historical multi-block shape forever. There is no
backfill pass and no cleanup mandate (OQ-3).

**Rollout sequence.** On the first night after merge, the aggregate for the rollout day
replaces a legacy multi-block file (today: ~54 blocks in `2026-12-07.md`-shaped files). The
merge gate refuses that diff (`has_deletions`) and reports it as a protected-path HOLD; a human
merges that one PR after a skim that the surviving block carries the triage worth keeping.
**From the next date onward the file is new**, its diff is one additive hunk, and the gate
admits it automatically — the rollout HOLD is one-time and by design.

**Report-only rollout is behavior-changing but not breakage.** Developer `/sync` runs stop
writing the file. The artifacts that already exist stay valid; nothing downstream reads the
per-branch block count. The script's `--json` schema change is additive only.

**Triage continuity.** Triaged entries are read from every existing block for the target date,
so a human who triaged block 17 of 54 does not lose it to the collapse. Two humans triaging the
same `skill::type` in different blocks resolve by file order, first non-empty wins — a
deterministic, documented rule rather than a merge prompt.

**Delivery.** Script + `dev-sync.ts` are L0+L1 and mirror through the normal publish step; the
`.gitattributes` lines ride the same wave. Fleet projects receive the behavior at their next
upgrade; until then their `/sync` keeps the v1.4.x behavior, which the report-only default does
not make worse.

**Runner prompt.** `docs/governance/automation-prompts/runner-v9.snapshot.txt` adds one sentence
to the final report sync: set `SKILL_REVIEW_AGGREGATE=1` (and `SKILL_SESSION_REVIEW_DATE` when a
specific date is intended). `prompts.manifest.json` records the new sha256 and names v8 as the
prior ratified generation. Per the established pattern, the **live** automation store text is
updated by the owner after the PR merges; until then `verify-prompt-integrity.ts` reports
`unratified-live-edit` (live v8, snapshot and manifest v9) — a documented, transitional state,
not a defect.

## Acceptance Criteria

| # | Criterion | Verification |
|---|---|---|
| A1 | Default invocation, `--json`, and `--dry-run` do not create, modify, or delete anything under `memory/skill-review/` | unit test: run against a temp repo with a pre-existing file; assert mtime + bytes unchanged, directory not created |
| A2 | `--aggregate` on a non-default branch refuses, exits 2, writes nothing, and names `not_default_branch:<name>` | unit test: temp repo on `feature/x` |
| A3 | `--aggregate` on a detached HEAD refuses with `detached_head`, exit 2 | unit test |
| A4 | `--aggregate` with no `--date` targets the previous local day; with `--date D` targets D | unit test: freeze the clock, assert the target path |
| A5 | A legacy file with N same-date blocks collapses to exactly one block, at the first block's position, and non-date segments are byte-identical | unit test on a 54-block fixture: assert one H1, assert the surrounding prose preserved |
| A6 | Filled triage from a non-first block survives the collapse; a triaged entry no longer derived is kept verbatim | unit test: triage in block 3 of 5, assert it is present after collapse |
| A7 | Second aggregate run on unchanged inputs is byte-identical, reports `unchanged`, and performs no write | unit test: two runs, assert bytes and that the write path was not entered |
| A8 | A fresh date file is created with H1 first, attribution second, date-only marker, `## Summary` | unit test + cross-check through `evaluateSkillReviewAppend` (must return `allowed: true`) |
| A9 | An aggregate replacement of a landed date file is refused by `evaluateSkillReviewAppend` with `has_deletions` | unit test feeding the collapse diff to the gate predicate |
| A10 | `dev-sync.ts` step 3.96c passes no `--aggregate` without `SKILL_REVIEW_AGGREGATE=1`, passes it with, and forwards `SKILL_SESSION_REVIEW_DATE` | unit test on the arg builder; grep-level assertion for the env names |
| A11 | `templates/common/.gitattributes` and `templates/co-deck/.gitattributes` carry `memory/skill-review/*.md merge=union` | `git grep` assertion in the change set; `upgrade-project.ts` delivers the file to fleet projects unchanged |
| A12 | `prompts.manifest.json` names `runner-v9.snapshot.txt` with a sha256 that matches the snapshot bytes; the snapshot contains the aggregation sentence | `sha256sum` against the snapshot; `bun scripts/verify-prompt-integrity.ts --no-ticket` reports `unratified-live-edit` (live v8) until the owner updates the store, then `match` |
| A13 | Gates green: `audit.ts`, `typecheck.ts`, `verify-scripts.ts --verify`, `bun run test` unit suite | `/sync` |

## Risks

| Risk | Severity | Mitigation |
|---|---|---|
| A nightly checkout is not on the default branch (worktree, detached runner, repo whose default is neither `main` nor `master`) → aggregation refused, no artifact that night | Medium | Fail closed is intentional; `dev-sync` surfaces the guard reason as a WARN in the run log, and the next night's run aggregates the next date normally. A default branch that is neither `main` nor `master` is an explicit refusal rather than a guess. |
| Rollout-day PR is HOLD and could sit unmerged | Low | One-time and expected; the ticket/rollout note names it, and the file's content is reviewable in the diff. |
| Untriaged evidence entries from blocks whose `memory/<date>.md` never landed are dropped by the collapse | Medium | ADR-0067's evidence source is the landed memory log; a block is derived data, not a record. Tracked as OQ-1 for the owner if a wider carry-forward is wanted. |
| `origin/HEAD` absent → guard trusts the local branch name only | Low | The local-name check (`main`/`master`) is the binding gate; `origin/HEAD` is corroboration, not authority. |
| A manual `--aggregate` re-run on an already-landed date produces a HOLD PR | Low | Fail closed by design (A9); the operator either takes the human merge or abandons the re-run. |
| Aggregate block grows large as a day accumulates evidence | Low | It is bounded by the day's distinct `skill::type` keys, not by session count — strictly smaller than today's N blocks. |
| Local union rule masks a stray per-branch write | Low | `memory/skill-review/*.md merge=union` is documented as local-only convenience; the invariant is enforced by the guard, not by merge behavior. |

## Open Questions

- **OQ-1 — untriaged entries the evidence no longer derives.** This design drops them (only
  *triaged* non-derived entries survive, per the brief and v1.4.x `extractTriage` rules). If the
  owner prefers to keep all non-derived entries verbatim, the change is confined to the retired
  filter in `renderMarkdown` and does not affect the file model. Implemented behavior follows
  the brief (drop untriaged).
- **OQ-2 — zero-observation aggregate over an existing date file.** Today a zero-observation run
  writes nothing when a block exists. In aggregate mode the canonical zero-observation block
  would replace recorded observations if the evidence log were empty on the second run.
  Implemented behavior: aggregate still writes the canonical block for the date (the collapse
  is the point), and the completeness of `memory/<date>.md` is the input contract. If the owner
  wants a "never reduce an existing aggregate to zero observations" guard, it is a separate
  ruling.
- **OQ-3 — backfill of pre-rollout multi-block files.** This design does not backfill or prune
  them; history keeps its shape. Confirm that leaving ~dozens of legacy files untouched is
  acceptable, or file a one-off maintenance ticket for a human-driven cleanup.

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None — no agent, skill, hook, or command surface changes; step 3.96c is invoked identically | N/A |
| Antigravity (GEMINI.md) | None by explicit justification: the behavior lives in the script and in `dev-sync.ts`, both platform-agnostic; the env vars are set by the runner, not by a platform entry point | N/A |
| Codex / Hermes | None — same reasoning as Antigravity | N/A |
| templates/common | Required — script and `dev-sync.ts` mirror through the L0→L1 publish step; `.gitattributes` gains the nested union rule | `templates/common/scripts/skill-session-review.ts`, `templates/common/scripts/dev-sync.ts`, `templates/common/scripts/SCRIPTS.md`, `templates/common/.gitattributes` |
| templates/co-deck | Required — carries its own `.gitattributes` | `templates/co-deck/.gitattributes` |
| Fleet projects | Deferred to the next upgrade wave (script + `dev-sync.ts` + `.gitattributes`); behavior until then is v1.4.x, which this design does not regress | per-project `scripts/` and `.gitattributes` |
| Runner prompt store (out of repo) | Owner action after merge — v9 live text | `docs/governance/automation-prompts/runner-v9.snapshot.txt`, `prompts.manifest.json` |

## References

- ADR-0067 — Session-Evidence Skill Review Loop (`docs/adr/0067-session-evidence-skill-review-loop.md`)
- ADR-0105 — Unified 03:00 batch runner, Decision 2 protected paths (`docs/adr/0105-unified-batch-runner.md`)
- `T-20261207-010` — remaining machine-written memory shapes / merge-gate carve-out
- `T-20261207-015` — per-(date, branch) block idempotency (script v1.4.x)
- `docs/designs/2026-09-06-skill-session-review-design.md` — original loop design
- `docs/designs/2026-12-07-skill-review-block-idempotency-design.md` — marker-keyed block replace
- `docs/designs/2026-12-07-protected-path-memory-carveout-design.md` — the predicate this design must satisfy
- `docs/protected-paths.json` — `memorySkillReviewCarveOut` block
