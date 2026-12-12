# Memory archival becomes a weekly maintenance action — step 3.8 leaves `/sync` (Design-lite, Row 0)

- **Spec ID**: `2026-12-12-memory-archive-weekly-maintenance-design`
- **Date**: 2026-12-12
- **Status**: implemented
- **Author**: automation-engineer (PM-dispatched, Design Gate Row 0, ADR-0074)
- **Decision record**: none — scheduling/placement change inside an existing maintenance script; the 7-day retention rule is unchanged
- **Related**: `scripts/archive-memory.ts` (v1.3.0, gains `--dry-run`), `scripts/dev-sync.ts` (v1.66.3, step 3.8 retired), `docs/constitution/02-memory-system.md` §2.3 (retention policy), `docs/constitution/09-operations-workflow.md` §9.1 (Weekly Health Check), `.github/workflows/weekly-health-check.yml` (report-only dry-run)

## 0. Summary

`/sync` used to archive memory as step 3.8: every pipeline run executed `bun scripts/archive-memory.ts`, which moves flat `memory/*.md` logs older than 7 days into the gitignored `memory/archive/` and tombstones their `memory/MEMORY.md` rows. That made routine PRs carry memory deletions, and a stale-base re-sync could re-show deletions that had already landed. Archival is now a **weekly, explicit maintenance action** instead: `dev-sync.ts` v1.66.3 retires step 3.8, the Friday Weekly Health Check reports eligibility with `bun scripts/archive-memory.ts --dry-run`, and a maintainer applies the move deliberately; those deletions land in the next normal sync PR. The 7-day window, the tombstone behavior and the local-only (gitignored) archive are unchanged.

## 1. Problem

- **Every sync could delete a tracked log.** `archive-memory.ts` selects flat `memory/*.md` older than 7 days by filename date (date-named logs) or mtime (everything else). Because the archive directory is gitignored, the move surfaces in git as a deletion of the tracked `memory/<date>.md` plus a `MEMORY.md` tombstone edit. Running it inside `/sync` means an ordinary feature or docs PR can carry unrelated memory deletions.
- **Stale-base re-syncs re-show landed deletions.** When a PR branch is re-synced against an older base, the archival step can reproduce a deletion that already landed on `main`; the diff then looks like the PR is deleting memory it never touched, and reviewers have to reconstruct why.
- **The side effect is invisible at decision time.** Nothing in a sync run asks "should this log be archived now?" — the step just happens because the pipeline ran.

## 2. Decision

1. **Retire dev-sync step 3.8.** `/sync` no longer runs `archive-memory.ts`; no other step or gate changes, and no replacement step is added to the pipeline.
2. **Archival is a weekly maintenance action.** The Friday Weekly Health Check runs `bun scripts/archive-memory.ts --dry-run` (report-only, non-mutating, always exits 0) to surface the eligible set. Applying `bun scripts/archive-memory.ts` (without `--dry-run`) is a maintainer action; its deletions land in the next normal sync PR.
3. **The retention rule is unchanged.** Strictly more than 7 days (from local midnight today) remains the only selection window, and no new flag or environment variable changes it.
4. **The archive stays local-only.** `memory/archive/` remains gitignored; files are preserved on the machine, not in the repository.

## 3. Implementation

| File | Change |
|------|--------|
| `scripts/dev-sync.ts` | v1.66.3 — the "3.8 Archive old memory files" block (`archiveMemoryTs` and its `if` body) is deleted. |
| `scripts/archive-memory.ts` | v1.3.0 — `--dry-run` prints `Would archive <file>` per candidate and makes no filesystem change (no `memory/archive/` creation, no rename, no `MEMORY.md` rewrite); an unknown argument is a usage error (exit 2); default apply behavior unchanged; `tombstoneIndex` stays exported and the `import.meta.main` guard is kept. |
| `.github/workflows/weekly-health-check.yml` | New report-only step "Memory archive dry-run (report-only)" after the ticket archive dry-run; `permissions` unchanged (`contents: read`). |
| `docs/constitution/02-memory-system.md` | §2.3 keeps the 7-day rule and states archival is a weekly maintenance action, not part of `/sync`. |
| `docs/constitution/09-operations-workflow.md` | §9.1 adds the dry-run command and a checklist item to apply deliberately. |
| `scripts/SCRIPTS.md` | Rows bumped (`dev-sync.ts` 1.66.3, `archive-memory.ts` 1.3.0) with the change notes. |
| `docs/lifecycle/scripts/dev-sync.md` | Version 1.66.3 + Phase History row. |
| `tests/unit/archive-memory-tombstone.test.ts` | A-T7 (dry-run mutates nothing, then apply still works) and A-T7b (unknown argument exits 2); header at v1.3.0. |

## 4. Verification

- `bun test tests/unit/archive-memory-tombstone.test.ts` — A-T1..A-T7b green (12 pass).
- `bun scripts/typecheck.ts` — zero-error baseline unchanged.
- `bun scripts/audit.ts` — green after the sync's L0→L1 publish (`propagate-to-templates --apply`). Before propagation the only failures were the expected L0↔L1 mirror rows for the files this change edits; the sync's step-3.9 early-publish heal runs the propagation and re-checks, which is the step that closes them.

## 5. Non-goals

- No change to the 7-day constant or the selection arithmetic.
- No edit to the external 03:00 batch runner's prompt or manifest — that runner's behavior is out of this change's scope.
- No change to ticket archival (`ticket.ts archive`), which keeps its own dwell and dry-run.
- `scripts/resync-audit.ts` RETENTION-PRUNE stays as a defensive recognizer for manual runs: a maintainer-applied archival still produces the same working-tree deletion and de-linked index row, so the verdict remains accurate (comment text updated to name the former step).

## 6. Risks

- **`memory/` grows between weekly runs.** If a weekly check is skipped, flat logs accumulate until the next one. Accepted: the report is non-blocking and the tree is local; the volume is bounded by one week's logs plus any skipped weeks, and the maintainer can apply at any time.
- **A maintainer may forget to apply.** Accepted: the dry-run prints the eligible set every Friday, and the checklist item makes the deliberate apply visible.
