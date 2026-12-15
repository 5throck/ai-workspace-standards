# SLR Parity Agrees With Variant-Notes Preservation

- **Spec ID**: `2026-12-15-slr-variant-notes-parity-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Ticket**: T-20261214-005
- **Scope**: `scripts/generate-skill-lifecycle-records.ts` v1.5.0 (+ its
  `templates/common/scripts/` L1 mirror), `scripts/SCRIPTS.md`,
  `docs/lifecycle/scripts/generate-skill-lifecycle-records.md`,
  `tests/unit/validate-templates-skill-records.test.ts`
- **Related**: `docs/designs/2026-11-22-skill-record-variant-notes-design.md`
  (the preservation feature), `docs/designs/2026-11-12-skill-lifecycle-record-delivery-design.md`
  §4.6 (the SLR parity gate)

## Problem

Two gates disagree about the same generated file.

- `generate-skill-lifecycle-records.ts` `main()` extracts the sanctioned
  `<!-- variant-notes:start -->` … `<!-- variant-notes:end -->` block from an
  existing generated record and injects it into the regenerated content before
  `--check`/`--write`, so `--check` passes on a well-formed block.
- `validate-templates.ts` check SLR calls `evaluateSlr()`, which planned via
  `planTemplateRecords()` and compared via `checkPlan()` without applying the
  same extraction. A record carrying a well-formed block therefore FAILed with
  a bare parity diff whose remedy ("run --write") would delete the author's
  note.

The 2026-11-22 variant-notes design scoped preservation to the `main()`
choke point and excluded the SLR gates; the template-side parity gate was never
reconciled with it.

## Decision

Move the preservation loop into one exported helper and call it from both
entry points.

1. **`applyVariantNotes(tree, plan): VariantNotesWarning[]`** (exported, pure
   over the injected `Tree`) iterates planned records, extracts variant notes
   from each existing generated target, injects a well-formed block into the
   planned content, and returns `{ path, warning }` for every malformed-block
   defect (the block is dropped).
2. **`main()`** calls the helper and prints the same
   `[WARN] <path>: variant-notes block <defect>; dropped — fix the markers and
   re-run` lines as before; exit semantics are unchanged.
3. **`evaluateSlr()`** calls the helper before `checkPlan()`. A well-formed
   block is now preserved and produces no parity finding — both gates agree.
   For a record whose malformed block was dropped (and therefore differs from
   the regenerated content), the parity finding carries the generator warning
   wording instead of the bare "differs from the regenerated record" message.
4. **Version and docs**: generator v1.5.0 in both root and L1 mirror (byte
   identical), SCRIPTS.md row, script lifecycle record.

## Alternatives

- **Delegate `validate-templates.ts` to the generator CLI `--check`** — rejected:
  the SLR check needs structured per-rule findings (coverage, parity, leak,
  owner) folded into validator issue lines; shelling out loses the shared plan
  and duplicates the tree walk.
- **Apply preservation inside `checkPlan()`** — rejected: `checkPlan` is used
  directly by tests and is documented as a byte-for-byte comparator over the
  plan it receives; mutating planned content is a plan-application concern.
- **Treat the SLR gate as out of scope** — rejected: it is the gate that
  blocked authors in practice, so the sanctioned block stayed unwritable.

## Tests

`tests/unit/validate-templates-skill-records.test.ts` adds:

- a well-formed variant-notes block on a generated record yields zero SLR
  findings;
- a malformed block yields one parity finding carrying the generator
  `variant-notes block …; dropped — fix the markers and re-run` wording;
- `applyVariantNotes` returns malformed warnings and injects the well-formed
  block into the planned content.
