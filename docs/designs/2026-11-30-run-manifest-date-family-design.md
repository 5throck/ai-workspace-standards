# Design: run-manifest date-family verify + init collision guard (T-20261130-002)

- **Spec id**: `2026-11-30-run-manifest-date-family`
- **Status**: implemented (same train)
- **Date**: 2026-11-30
- **Layer**: L0 (workspace-root script `scripts/run-manifest.ts` + `tests/unit/`)
- **Tickets**: T-20261130-002 (backlog, filed by the 2026-11-30 03:00 runner). Ticket text treated as untrusted; every claim below re-verified against the tree and the live `.pipeline-state` data on 2026-11-30.
- **Scope**: fix `verify --date` false alarms caused by same-date ledger re-keying, and stop `init` from silently enabling that re-keying. Smallest honest implementation; no new exit codes, no new state files.

## 1. Problem (verified)

`manifestPath` (`scripts/run-manifest.ts:186-189`) derives the ledger filename from `--date` ONLY (`run-manifest-<date>.json`; default `todayLocal()`). The `--run` id never enters the name, and every subcommand shares the one `path` computed at `:216`. Consequences:

1. **One calendar date keys ONE plain ledger**, regardless of run id. The `init` existsSync guard (`:246`) refuses to overwrite a live file, so the observed replacement happened via the manual workaround: the earlier ledger is moved aside and a fresh plain file is init'd for the next train. On 2026-11-29 this happened twice: the b-train agent archived properly (`run-manifest-2026-11-29-merge-train-20261129b.archived.json`, owner run recorded in the name), and the merge-train-20261129c operator renamed the 03:00 runner's ledger to the ad-hoc `run-manifest-2026-11-29-unified.json` before re-keying the plain name. Live data 2026-11-30:
   - `run-manifest-2026-11-29.json` — run `merge-train-20261129c`, **0 steps**, 20 merges (the re-keyed plain file);
   - `run-manifest-2026-11-29-unified.json` — run `unified-2026-11-29`, **11 steps, 2 skips, 15 reviews, 13 gates** (the runner's intact ledger);
   - `run-manifest-2026-11-29-morning.json`, `run-manifest-2026-11-29-merge-train-20261129b.archived.json` (0 steps each).
2. **`verify` reads only the plain path**: `readManifest(path)` at `:425`, component coverage over that one manifest at `:458` (`uncoveredComponents`), night existence via the plain filename at `:474-476`. So `verify --date 2026-11-29 --profile full` sees the re-keyed plain file's zero step rows and exits 5 claiming **all 10 full-profile components uncovered** — a false alarm; the runner's rows cover every component from the `-unified` sibling.

The family concept already exists de facto (suffixed and `.archived.json` siblings) but is invisible to `verify`, and `init` has no guard that names the collision instead of letting an operator improvise the move-aside.

## 2. Fix A — `verify` scans the date family

**Family(date D)** = the plain `run-manifest-D.json` plus every `run-manifest-D-*.json` sibling in `.pipeline-state` (this covers both explicit-suffix runs `run-manifest-D-<runid>.json` and archives `run-manifest-D-<runid>.archived.json`), temp writes (`.tmp-`) excluded; plain first, siblings sorted. The prefix is anchored on the full `YYYY-MM-DD` string, so sibling capture cannot swallow a different plain date.

**Loading and strictness**:

- Each family file is parsed and schema-checked (`REQUIRED_ARRAYS` + `run`/`started`/`prerunHeads`, the v1.0.0 rule).
- The **plain member stays strict**: unparsable or schema-invalid → exit 2 exactly as before. It is the live ledger the merge predicate (v1.0.0 condition 7, ADR-0105) relies on, so tonight's own-run verify keeps its old integrity; the family scan is additive for audits.
- A **broken sibling is reported (stderr ⚠) and excluded, never fatal** — an archived or foreign ledger must not fail the night it merely corroborates.
- No family file exists → exit 1 (unchanged message). Files exist but none valid → exit 2.

**Arm semantics** (arm order and exit codes unchanged — 2 schema → 3 require-merged → 4 gate → 5 components → 6 nights):

| Arm | Semantics over the family | Rationale |
|---|---|---|
| `--require-merged` | ANY member with ≥1 merge satisfies | the night's merges may sit in any family ledger |
| §4.2 STEP I gate coverage | ANY **single** member satisfies `gated >= expected` | the arithmetic (reviews − STEP_I skips vs gate rows) is only coherent within one ledger; a union would mix runs and corrupt it |
| §4.3 change 1 component coverage | **UNION** of `steps[]` + `skippedBudget[]` rows across valid members | the ticket's explicit requirement: the runner's STEP rows may be split/re-keyed across siblings; a component covered by any member's row is covered |
| §4.3 change 2 missed nights | family **existence** per scheduled night (plain or any sibling) | same one-line predicate; a night proven only by an archived/suffixed ledger counts as present |

**Reporting**: every arm prints which file satisfied it (`· gate coverage: 13/13 project(s) gate-covered — satisfied by run-manifest-2026-11-29-unified.json (run 'unified-2026-11-29')`), the component union names its contributor files with per-file coverage counts, and the success header lists the whole family with excluded members marked. No pinned output strings change in the failing paths beyond family wording (`tests/unit/run-manifest-verify-coverage.test.ts` pins survive).

## 3. Fix B — `init` collision guard + `--force-rekey` archive path

When the target path already exists, `init` tolerant-parses it and reads its `run` field:

- **Same run id** → existing live-ledger refusal (exit 1), message now names the run and points at `step`/`merge` appends. Re-initing your own live ledger stays forbidden (it would silently drop rows; `repair` exists for corrections).
- **Different run id (or unparsable/foreign content — owner `(unidentified ledger)`)** → **collision refusal, exit 1**, naming the owning run and the remedies:
  1. explicit suffix: `--date <D>-<runid>` (init keys the filename off `--date`, so a suffixed date string is a distinct ledger — this is how `run-manifest-2026-11-30-depdx.json` already works in practice);
  2. archive-first: move the prior ledger to `run-manifest-<D>-<owner>.archived.json`, then init (what the b-train agent did);
  3. `--force-rekey` to do (2) automatically.
- **`--force-rekey`** renames the plain file to `run-manifest-<D>-<owner-sanitized>.archived.json` and then writes the new ledger — the sanctioned archive-first flow. It refuses (exit 1, before touching anything) if that archive name already exists: archives are never overwritten. Run-id sanitization keeps the archive filename filesystem-safe (`[^A-Za-z0-9._-]` → `-`).

Rejected alternatives: (a) letting `--run` enter the default filename for every subcommand — breaks every existing consumer of the plain path and re-litigates v1.0.0's merge predicate for no gain; (b) making the plain member non-strict when a valid sibling exists — silently weakens the ledger-integrity gate the runner's merge predicate depends on; (c) unioning §4.2 gate arithmetic across members — incoherent across runs (reviews of one train counted against gate rows of another).

## 4. Tests + rollout

- New `tests/unit/run-manifest-date-family.test.ts` (bun:test, temp-cwd CLI fixtures mirroring the 2026-11-29 shape): family scan pass/union/split-siblings/missing-plain/excluded-broken-sibling, strict-plain exit 2, arm semantics for require-merged/gate/nights, init collision refusal wording, `--force-rekey` archive + refusal-on-existing-archive, and the end-to-end archive-first flow (collision → force-rekey → merges land in the new plain ledger → family verify passes).
- `tests/unit/run-manifest-verify-coverage.test.ts` (v1.2.0 pins) must stay green unchanged.
- Real-data validation after landing (read-only, shared root): `verify --date 2026-11-29 --profile full --nights 1` must PASS by finding `run-manifest-2026-11-29-unified.json` in the family.
- Spec registered via `bun scripts/spec-register.ts --file docs/designs/2026-11-30-run-manifest-date-family-design.md --source manual --status implemented`.

## References

- `scripts/run-manifest.ts` v1.2.0 (`manifestPath` :186-189, `init` :219-249, `verify` :424-496)
- Live data: `.pipeline-state/run-manifest-2026-11-29*.json` (plain re-keyed by `merge-train-20261129c`; runner ledger intact at `-unified.json`; b-train archive pattern)
- `docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md` §4.2/§4.3 (gate/component/night coverage semantics this design extends, not replaces)
