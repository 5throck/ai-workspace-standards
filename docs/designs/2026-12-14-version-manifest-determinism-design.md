# Deterministic VERSION_MANIFEST Content

- **Spec ID**: `2026-12-14-version-manifest-determinism-design`
- **Status**: Implemented
- **Date**: 2026-12-14
- **Scope**: `scripts/generate-version-manifest.ts` v1.15.0 (+ its
  `templates/common/scripts/` L1 mirror), `docs/VERSION_MANIFEST.md`
  (regenerated), `.gitattributes` (comment only; the `merge=union` rule stays),
  `scripts/SCRIPTS.md`, `docs/lifecycle/scripts/generate-version-manifest.md`,
  `tests/unit/generate-version-manifest.test.ts`
- **Related**: T-20261201-002 (`2026-12-01-validators-manifest-and-changelog-design.md`,
  the single-stamp invariant this keeps), T-20260915-004 / T-20260918-001
  (`--check` normalization and date-column masking), ADR-0060 (auto-activating
  audit gates), ADR-0081 (informational date columns)

## Problem

`renderManifest()` writes the first content line as a `**Generated**:` header
carrying `new Date().toISOString()`. The value is a wall clock, so every `/sync`
run produces different bytes for the same tree:

1. **Every PR rewrites the same line.** `dev-sync` step 4.7 regenerates
   `docs/VERSION_MANIFEST.md` before committing, so every PR branch modifies
   the same header line. Two open PRs then conflict at merge time.
2. **`.gitattributes merge=union` does not help.** GitHub's server-side merge
   ignores custom merge drivers, so `docs/VERSION_MANIFEST.md merge=union` only
   affects local merges/rebases. Server-side resolutions produced the union of
   both stamp lines — the 7-stamp header observed on 2026-11-30.
3. **The stamp carries no information.** Per-row `Last Modified` cells are
   already derived from the committed `git log`, and `--check` masks the date
   columns (ADR-0081) and normalizes the stamp line. The wall-clock value is
   never read by any consumer; `git log` on the manifest is the real provenance.

Net effect: a recurring, mechanical merge conflict on a file whose content is
otherwise fully derived from committed inputs.

## Decision

Make the rendered manifest a pure function of the committed tree.

1. **Deterministic stamp line.** `renderManifest()` emits the fixed line
   `**Generated**: deterministic (from the committed tree; provenance in git history)`.
   It still matches `GENERATED_LINE_RE` (`^\*\*Generated\*\*: .*$`), so
   `normalizeManifestForCompare`, the duplicate-stamp collapse, and `--check`
   behave unchanged. No `new Date()` remains in the rendered content.
2. **No-op write when already identical.** `writeManifest()` renders, keeps the
   exactly-one-stamp invariant check, then compares the rendered string to the
   existing file. Identical → return without writing (no mtime churn, no
   git-visible change); the CLI reports `= Manifest unchanged`. Different
   (a legacy wall-clock stamp, a multi-stamp merge artifact, or any real row
   change) → write as before, collapsing to one deterministic stamp.
3. **Keep the `merge=union` rule, fix its comment.** The driver remains a
   local-merge convenience for rebases and replays in a working checkout; the
   comment now states that server-side merges do not honor it and that
   determinism is what keeps parallel PRs conflict-free.
4. **Pin it.** `tests/unit/generate-version-manifest.test.ts` asserts one stamp
   and no ISO value, byte-identical double render, 7-stamp collapse to one
   deterministic stamp, and that a second write over an identical file leaves
   both the bytes and the mtime untouched.

The manifest is therefore byte-stable unless a version, row, or path actually
changes — which is exactly when it *should* change.

## Alternatives

- **Gitignore `docs/VERSION_MANIFEST.md` — rejected.** The audit drift gate
  (`audit.ts` → `generate-version-manifest.ts --check`) reads the committed
  manifest and fails when it does not match a fresh regeneration. It is also the
  declared skill registry SSOT that `AGENTS.md` §6 and the registry-coverage
  audit arm assert against. Removing it from git removes the enforcement
  surface and the registry claim.
- **Keep the wall-clock timestamp — rejected.** The stamp is what causes the
  conflict, and no consumer reads it. Keeping it would require a post-merge
  reconciliation job whose entire purpose is to erase a value that only exists
  to be erased.
- **Regenerate only post-merge (on `main`) — rejected.** The drift gate runs on
  PR branches and merge previews; deferring regeneration to `main` would fail
  `--check` on every branch that changed a version, and the branch would still
  have to commit its own regenerated copy to pass. It also does not remove the
  conflicting line — it only moves *when* the branch writes it.
- **Drop the stamp line entirely — rejected.** `GENERATED_LINE_RE`,
  `normalizeManifestForCompare`, and the duplicate-stamp collapse all key on the
  line's presence; an absent header would silently disable the merge-artifact
  detection and the `--check` normalization contract.

## Acceptance Criteria

- **AC-1** `renderManifest()` output contains exactly one `**Generated**:` line
  and no `new Date()`/ISO-8601 wall-clock value.
- **AC-2** Rendering the same `ManifestData` twice returns byte-identical
  content.
- **AC-3** `writeManifest()` over a legacy 7-stamp file collapses it to exactly
  one deterministic stamp and no ISO value.
- **AC-4** A second `writeManifest()` over an already-identical file leaves the
  bytes and the file mtime unchanged.
- **AC-5** `bun scripts/generate-version-manifest.ts` run twice in a row leaves
  `docs/VERSION_MANIFEST.md` byte-identical (second run reports "unchanged").
- **AC-6** `bun scripts/generate-version-manifest.ts --check` passes against the
  regenerated committed manifest; `audit.ts` reports the VERSION_MANIFEST gate
  green.
- **AC-7** `.gitattributes` keeps `docs/VERSION_MANIFEST.md merge=union` and its
  comment states the local-only scope of the driver plus the determinism
  rationale.
- **AC-8** The script's `@version` is 1.15.0, with `scripts/SCRIPTS.md` and
  `docs/lifecycle/scripts/generate-version-manifest.md` carrying the matching
  version and Phase History row (Check H parity).

## Risks

- **Hand-edited stamp lines.** A contributor who hand-edits the `**Generated**`
  line will now see `--check` still normalize it (unchanged behavior), but the
  next regeneration restores the deterministic line. Low.
- **No-op write hides a regeneration.** A sync that changed nothing now leaves
  no diff, which could read as "the generator did not run". Mitigated by the
  explicit `= Manifest unchanged` CLI line and the counts line that still
  prints.
- **Third-party consumers of the stamp.** Any external tool that parsed the
  stamp as a date would now see a non-ISO value. In-repo consumers only match
  the line shape (`GENERATED_LINE_RE`); no date parsing exists. Accepted: the
  stamp was informational.
- **Delivered L1 copy drift.** The generator ships from `templates/common`;
  the L1 mirror must be updated in the same change or the `qa-gate`/`audit`
  L0↔L1 mirror-parity arm fails. Handled in this change.
