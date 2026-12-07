# Record-Keeping Gate Hardening — Spec Status Evidence, ADR Status Parsing, Added-Design Registration

- **Status**: Implemented
- **Date**: 2026-12-07
- **Owner**: automation-engineer (PM dispatch)
- **Ticket**: T-20261207-006
- **Source**: `docs/reports/2026-12-07-governance-record-audit.md` §6 (gate blind spots)

## 1. Problem

The 2026-11-01..2026-12-07 governance record audit corrected records that the
battery could not see were wrong. Three gates were green while their subject
class was defective:

1. **Spec status has no evidence check.** `spec-register.ts` and
   `audit.ts --spec-check` validate that a status is one of eight vocabulary
   values and nothing else. A long-lived `draft`/`proposed`/`planned`/`approved`
   entry can describe work that already shipped; 13 entries had.
2. **ADR status is parsed for eligibility, never validated.**
   `verify-adr-governance.ts` extracted a status only to decide linkage
   eligibility, so `Proposed`-but-shipped, missing metadata, and a `Superseded`
   value (which fell into `Unparseable` and lost its linkage obligation) were
   invisible.
3. **A newly added design doc is never checked for a registry row.** The Design
   Gate guarded the commit that registers, not the commit that adds a design:
   `c68c361cd` landed three designs and one ADR with zero registry rows.

## 2. Decision

### 2.1 Spec status evidence (blind spot 1)

- **Detector**: `findStaleUnadjudicatedSpecs(entries, today, windowDays=14)` in
  `scripts/lib/spec-record-gates.ts`. An entry is stale when its status is
  `draft|proposed|planned|approved`, its `created` date is strictly older than
  the 14-day window, and `review_notes` is empty.
- **Write gate**: `validateStatusAdvance()` in `spec-register.ts`. Advancing an
  existing entry into `implemented` or `approved` requires `--review-notes`
  carrying a followable pointer (PR `#N`, commit sha, `T-`/`U-` ticket, `DEC-`,
  `ADR-`). A brand-new registration at a shipped status stays allowed
  (`spec-backfill.ts` path) — the guard is on the transition.
- **Surfaces**: `audit.ts --spec-check` Check 7 and
  `spec-hygiene-sweep.ts` (now all four non-final statuses).
- **Mode**: WARN by default with a documented soak, **not FAIL**. 21 entries
  carry the class on the landing tree (23 before the two already-adjudicated
  rows are excluded), so an ERROR would fail every `/sync` immediately. The
  WARN names the exact remediation command for each entry. Promotion is
  mechanical: `--spec-evidence-enforce` or `SPEC_EVIDENCE_ENFORCE=1`, which
  turns every finding into a named FAIL. The promotion condition is the sweep
  completing (each entry implemented/superseded/re-confirmed with notes).

### 2.2 ADR status consistency (blind spot 2)

`verify-adr-governance.ts` Phase 4 validates, WARN by default / strict-blocking
under `--strict`:

- status against `accepted|active|proposed|superseded|draft|implemented|
  deprecated|rejected`; out-of-vocabulary values report the accepted set;
- missing status or date is never silent;
- `Superseded` must name a resolvable successor, and the supersession chain is
  followed (ADR-0071 → ADR-0082 → ADR-0105) with cycle detection;
- partial supersession is expressible on an `Accepted` ADR
  (`Accepted (Partially Superseded by ADR-NNNN)`) and also accepts the reverse
  "supersedes ADR-NNNN" pointer (ADR-0026/0031);
- a `Proposed` ADR whose referenced design is registered `implemented`/`archived`
  is a mismatch finding.

**Legacy exemption**: five pre-cutoff ADRs (0001, 0036, 0041, 0042, 0066) lack
status or date metadata. Choosing their status is a content judgment, so they
stay WARN in both modes — the same grandfathering posture the existing
`CUTOFF_DATE` applies to linkage. Their backfill is a separate content sweep.

### 2.3 Added-design registration (blind spot 3)

- **Detector**: `findUnregisteredDesigns(addedPaths, registryEntries)` matches on
  the entry `file` field, never the id slug (five audit "orphans" included two
  false positives from slug matching).
- **Change set**: `git diff --diff-filter=A HEAD` plus untracked files under
  `docs/designs` — dev-sync step 3.9 runs before staging, so the gate reads the
  worktree.
- **Mode**: FAIL. The historical corpus is unaffected (only added files are
  examined), and a delivered project without a registry keeps the existing
  INACTIVE branch.
- **Reverse direction**: dev-sync step 6.55 (`danglingSpecRefs`) still fails a
  row whose `file` target is missing; both directions are pinned over one
  fixture set in `tests/unit/spec-record-gates.test.ts`.

## 3. Non-goals

- No status is guessed for the 21 stale entries or the five legacy ADRs; an
  audit that guesses repeats the defect class.
- No weakening of the existing linkage, marker-drift, amendment-reference,
  vocabulary, canonical-order, or projection gates.

## 4. Test plan

| Check | Test file | Cases |
|---|---|---|
| Stale unadjudicated specs | `tests/unit/spec-record-gates.test.ts` | stale fails, adjudicated passes, terminal statuses pass, 13 corrected entries pass, boundary 14/15, malformed date |
| Status-advance evidence | `tests/unit/spec-register-import.test.ts` | refuse implemented/approved without evidence, accept with PR/commit/ticket, no-op and new registration allowed, superseded pointer |
| ADR status consistency | `tests/unit/verify-adr-governance.test.ts` | missing metadata, out-of-vocabulary, Superseded without successor, Superseded with successor, Proposed-vs-implemented, clean — `--strict` exit codes |
| Added-design registration | `tests/unit/spec-record-gates.test.ts` | unregistered added design, file-field match without `-design` id suffix, clean, historical not added, path normalization, reverse direction |

## 5. Acceptance evidence

- `bun scripts/audit.ts` — green.
- `bun scripts/audit.ts --spec-check` — Check 7 WARN soak (21), Check 8 green.
- `bun scripts/verify-adr-governance.ts --strict` — exit 0 (54/54 linked, 9
  legacy metadata WARNs).
- `bun scripts/typecheck.ts` — 0 errors.
- `bun scripts/verify-scripts.ts --verify` — green.
- `bun test` for the three test files above.
