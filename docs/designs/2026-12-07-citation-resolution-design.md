# Design: citation resolution against repository history (dev-sync 3.87 / 3.88 deadlock)

- **Spec id**: `2026-12-07-citation-resolution`
- **Date**: 2026-12-07
- **Status**: implemented (2026-12-07; `scripts/helpers/ticket-drift.ts` v1.3.1 (v1.3.0 + the Windows CI anchoring fix), `scripts/dev-sync.ts` v1.63.0, `scripts/ticket.ts` v1.27.0)
- **Ticket**: T-20261207-001
- **Owner design**: `docs/designs/2026-11-04-project-loss-hardening-design.md` §5.3b
- **Implementation**: `scripts/helpers/ticket-drift.ts` v1.3.1, `scripts/dev-sync.ts` step 3.87, `scripts/ticket.ts doctor`, `scripts/SCRIPTS.md`
- **Scope**: L0+L1 helpers/scripts plus unit tests; `scripts/helpers/memory-union-verify.ts` and `scripts/verify-memory.ts` are deliberately unchanged

## Context

Two gates meet on the same memory block and deadlock each other.

- **Step 3.87** (`driftCheck` in `scripts/helpers/ticket-drift.ts`) scans
  `memory/*.md` for `[TU]-YYYYMMDD-NNN` citations and requires every cited id to
  resolve through `resolveTicketLocation` — a live store file or an archive file.
  A cited id that resolves nowhere is a silent-loss candidate and FATALs the sync.
- **Step 3.88** (`verifyUnion` in `scripts/helpers/memory-union-verify.ts`) requires
  every block a merge commit's parents contributed to survive in the merged
  result. `matchesAny` accepts an exact trimmed-text match, or a
  `heading + firstLine` match when the text was reflowed.

The defect (reproduced twice this week): a block that 3.88 requires verbatim has a
first line that cites a ticket id which no longer resolves anywhere. Editing the
first line to drop the dead citation changes `firstLine`, so `matchesAny` no longer
recognises the block and 3.88 FATALs. Leaving the citation in place keeps 3.87
FATAL. The only repair found in the field was restoring the cited ticket files
byte-identically — which imported another workstream's tickets into an unrelated
PR.

Evidence from this repository's own history (the cited instance):

```
$ git log HEAD --diff-filter=A --no-renames --name-only --format=@@%H -- tickets/
@@c1f3ac356 ...
tickets/governance/T-20261206-004.yaml
tickets/governance/T-20261206-005.yaml
@@92f573505 ...
```

Both ids were **committed** on 2026-12-06 and then **renamed** to `-006` / `-007`
in the same day's renumbering. `resolveTicketLocation` looks at live stores and
archives only, so a rename leaves the old id resolving nowhere even though the
repository provably held it. The memory citation is a true historical record: the
ticket existed when the block was written.

## Decision

**Resolve a citation against the repository's own history when it resolves in no
live store and no archive.**

`driftCheck` gains a third resolution stage, entered **only** for ids that already
failed live-store and archive resolution:

1. Build a history index once per process: `git log HEAD --diff-filter=A --no-renames
   --name-only --max-count=20000 --format=@@%H -- <serviceDir> <governanceDir>`.
   Every `tickets/**/<id>.yaml` path a commit ever added yields `id -> { commit, path }`.
2. An id present in that index is reported as a **historical** finding carrying the
   adding commit and path, and is removed from the unresolved (fatal) set.
3. An id absent from the index stays unresolved and 3.87 stays FATAL.

Three properties follow directly from the ticket's requirements:

- An id that never existed in any commit reachable from `HEAD` still FATALs.
- The 3.88 matcher is untouched, so a genuinely altered or truncated block still
  FATALs (test v).
- No environment variable, flag, or config key can skip the check. There is no
  skip path at all.

The history arm is never silent: `reportDriftFindings` prints one INFO line per
historically-resolved id naming the citation site, the adding commit and the path
it was added at, and the step's pass line is annotated (`; N historical`). The
`ticket.ts doctor` diagnostic arm prints the same rows.

### Why the other candidates lose

| Candidate | Why it loses |
|---|---|
| **(b)** union-verify matches on heading only when the differing first line is a citation under repair | Weakens the matcher that protects every block, for one narrow case. It cannot tell "citation under repair" from "first content line genuinely rewritten" without parsing citations inside `memory-union-verify.ts`, which would couple the memory-structure gate to the ticket-id grammar. It also fixes only the detection side: 3.87 would still FATAL on the untouched block, so the repair would have to edit the citation, i.e. rewrite a true historical record. |
| **(c)** tombstone / stub row for a cited-but-absent id | Fabricates store state. A stub with no body satisfies the resolver but asserts "this ticket exists now", which is false, and it re-introduces exactly the failure the original gate was built to catch (T-20261104-004: a filing vanished while its id stayed cited). It also mutates the store from a read-only gate band. |
| **(a) chosen** | Fabricates nothing, keeps 3.88 and its matcher intact, and treats the memory log for what it is — a historical record. Cost is one bounded `git log` per process, and only when a citation already failed live resolution. |

Considered and rejected within (a): walking history per unresolved id
(`git log -S<id> -- tickets/`) is O(unresolved x history) and was measured slower
than one pathspec-bounded walk; `--all` instead of `HEAD` was rejected because an
id that exists only on an unmerged branch is not part of this repository's landed
history and must not silently satisfy a citation.

## Design

### Files changed

| File | Action | Description |
|---|---|---|
| `scripts/helpers/ticket-drift.ts` | modify (v1.2.0 → v1.3.0) | third resolution stage (`historicalStoreIndex`, `HistoricalFinding`), verdict `historical` |
| `scripts/dev-sync.ts` | modify (comment + version) | step 3.87 doc block names the history arm; exit semantics unchanged (fatal only) |
| `scripts/ticket.ts` | modify (v1.26.0 → v1.27.0) | `doctor` prints the historical arm |
| `scripts/SCRIPTS.md` | modify | registry rows for the three scripts above |
| `tests/unit/ticket-drift.test.ts` | modify | tests i–iv, plus verdict coverage |
| `tests/unit/memory-union-verify.test.ts` | modify | test v (altered first line still FATALs) |

`scripts/helpers/memory-union-verify.ts` and `scripts/verify-memory.ts` are
deliberately **not** modified: the defect is in citation resolution, and a change
to the union matcher would weaken the gate that caught real drops.

### Resolution order (one definition, three callers)

```
live store -> archive -> history (HEAD-reachable, added paths)
                |             |
                |             +-- hit  => historical finding (INFO, non-fatal)
                +-- miss ------------------> unresolved finding (FATAL)
```

`driftCheck` remains the single definition, so dev-sync step 3.87, the step-3.865
pre-flight probe, and `ticket.ts doctor` cannot disagree.

### Performance

- The history walk is **lazy**: it runs only when at least one cited id already
  failed live-store and archive resolution. A clean sync performs zero extra git
  calls.
- One walk per process, memoized by the canonical store directory. dev-sync probes
  drift twice per run (steps 3.865 and 3.87); the second probe reuses the first
  index.
- The walk is anchored at the store directory itself — `git -C <store> log HEAD
  --diff-filter=A --no-renames --name-only --max-count=20000 --format=@@%H -- .`
  — so git, not the gate, resolves the directory. The first implementation
  computed a pathspec with `path.relative(rev-parse --show-toplevel, storeDir)`,
  which silently produced an out-of-repository pathspec under the macOS `/var`
  symlink and under the Windows 8.3 short-name form (`RUNNER~1`); the Windows CI
  leg caught it. Anchoring removes the path arithmetic entirely, and the service
  dir contains governance and both archives, so one spawn covers every store path.
  `--no-renames` removes rename-detection cost and `--max-count=20000` is a hard
  ceiling well above the store's full history.
- Measured on this repository (2 328 added ticket paths across all of HEAD):
  the walk costs **~177 ms** (3 runs, warm cache). End-to-end `driftCheck` over
  the real `memory/` tree (332 distinct cited ids) costs **~217 ms** on the first
  call when a miss forces the walk, **2–5 ms** on repeated calls (memoized), and
  **~10 ms** when nothing misses (zero git calls). Against a typical dev-sync
  run this is noise, and it is paid only on the failure path.

No on-disk cache is written: the 3.x gate band is read-only and lock-free by
contract, so a cache file would be a second-order violation for a 0.27 s saving.

### Bounds and non-goals

- **Fused-block repair (T-20261206-007)** is a different shape: inserting a heading
  changes the block heading, not a citation, and 3.87 is not involved. Out of
  scope here; the union matcher is untouched.
- Citation **inside** a block that 3.88 does not owe (an ordinary current-day
  block) is likewise out of scope: there is no deadlock, the operator can just
  correct the citation.
- Ids cited but never committed anywhere still FATAL — that is the original
  silent-loss signal, unchanged.

## ADR check

No ADR owns the citation-resolution rule. The rule lives in
`docs/designs/2026-11-04-project-loss-hardening-design.md` §5.3b (decision (i)),
which this design amends for the resolution set only: "live stores + both
archives" becomes "live stores + both archives + commit history reachable from
HEAD". ADR-0110 (no security-sensitive ticket content) is unaffected: the history
arm reads file paths and commit SHAs, never ticket bodies, and never prints body
content.

## Consequences

- The 2026-12-06 deadlock closes without restoring foreign ticket files and without
  rewriting memory history.
- A renamed or archive-removed ticket keeps satisfying its historical citations,
  which is the correct reading: the memory log records what happened.
- Detection power is preserved in the direction that matters: an id that never
  existed fails; a block altered beyond a citation still fails.
- Historical resolution is visible in every run's output, so it cannot become a
  quiet dumping ground.

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None | — (no agent, command, or skill surface changes) |
| Antigravity (GEMINI.md) | None — justified: the change is confined to operational scripts and their unit tests; no agent instruction, no platform config, no command surface is touched, so no Antigravity-specific rendering exists to update. | — |
| templates/common | Propagation required via the normal L0→L1 publish (`propagate-to-templates.ts --apply`): `helpers/ticket-drift.ts` and `dev-sync.ts` are L0+L1 delivered files. `ticket.ts` is L0-only. | `templates/common/scripts/helpers/ticket-drift.ts`, `templates/common/scripts/dev-sync.ts`, `templates/common/scripts/SCRIPTS.md` |

## Acceptance criteria

- [x] A live-store id resolves (test i).
- [x] An archived id resolves (test ii).
- [x] An id present only in git history resolves, with commit and path evidence (test iii).
- [x] An id that never existed in any commit FATALs (test iv).
- [x] A truncated or altered block still FATALs under 3.88 (test v).
- [x] No env-var or config skip path exists.
- [x] History walk is lazy, memoized, and bounded; cost measured (0.27 s full walk).
