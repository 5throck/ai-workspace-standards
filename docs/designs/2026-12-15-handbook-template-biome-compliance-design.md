# Handbook Template Scripts Pass the Strict Biome Profile

- **Spec ID**: `2026-12-15-handbook-template-biome-compliance-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Ticket**: U-20261215-002 (upstream request from co-newbiz)
- **Scope**: `templates/common/scripts/handbook/check-external-links.ts` v1.3.4,
  `templates/common/scripts/tests/check-structure.test.ts` v1.1.1,
  `templates/common/scripts/tests/handbook-mobile-drawer.test.ts` v1.2.1,
  `templates/common/scripts/SCRIPTS.md`
- **Related**: `docs/designs/2026-12-02-dependabot-template-delivery-design.md`;
  co-newbiz PR #1195 upgrade dry-run report; T-20261213-001 (previous
  `check-external-links.ts` transport fix)

## Problem

co-newbiz's upgrade report found three delivered template files failing the
template's own strict biome profile (recommended rules + formatter: 2-space,
120 columns, double quotes, semicolons):

- `scripts/handbook/check-external-links.ts`: regex literal
  `/[\u0000-\u001f\u007f]/g` trips `lint/suspicious/noControlCharactersInRegex`
  twice; co-newbiz silenced it with a project-local biome override.
- `scripts/tests/check-structure.test.ts`: formatter and import-order findings.
- `scripts/tests/handbook-mobile-drawer.test.ts`: formatter/import-order
  findings, `lint/style/noNonNullAssertion` (lines 64-66, 131) and
  `lint/style/useTemplate` (line 206).

All three files are template-common scripts delivered to projects, so every
project either inherits the violations or must carry a local override.

## Decision

Make the three files clean under the delivered strict profile without
project-local overrides:

1. `check-external-links.ts` v1.3.4: replace the control-character regex
   literal with the Unicode Cc property class `/\p{Cc}/gu` (biome-clean, no
   explicit control escapes; also covers C1 controls U+0080-U+009F). Remove the
   stale ESLint suppression comment. Behavior remains a control-character strip
   before URL redaction.
2. `check-structure.test.ts` v1.1.1 and `handbook-mobile-drawer.test.ts`
   v1.2.1: apply the strict formatter/import order; replace non-null assertions
   with null-safe reads (`strip?.[1] ?? ""`, `html.match(...)?.[0] ?? ""`) and
   the string concatenation with a template literal. Test assertions are
   semantics-preserving.
3. Bump each file's `@version` and the `templates/common/scripts/SCRIPTS.md`
   rows; verify with a fresh temporary directory using the strict profile
   (recommended preset, 2-space, 120 columns, double quotes, semicolons) —
   zero errors and zero warnings — and run the two template test files.

## Alternatives rejected

- **Add a template-side biome override for `noControlCharactersInRegex`** —
  rejected: the request's acceptance is clean under the standard profile with
  no override; a regex-class rewrite removes the lint hit at source.
- **Leave the files and document a project override** — rejected: every
  scaffolded/upgraded project would need to carry it and co-newbiz already had
  to work around two of the three files.
- **Change the template biome profile** — rejected: out of scope; the strict
  profile is the delivered baseline.

## Tests

- Strict-profile `biome check` over the three files: 0 errors, 0 warnings.
- `bun test templates/common/scripts/tests/check-structure.test.ts templates/common/scripts/tests/handbook-mobile-drawer.test.ts`: 46 pass.
