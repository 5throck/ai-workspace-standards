# Design: co-abap sap-action trio SCRIPTS.md registry fix

- **Spec ID**: 2026-11-30-co-abap-sap-action-registry-fix
- **Date**: 2026-11-30
- **Status**: implemented
- **Upstream ticket**: U-20261130-001
- **Related**: DEC-20261106-03 (variant-scoped script registry precedent), delivery-riding design R2 (upgrade-project UNREGISTERED_SCRIPT gate), supervised Projects/co-abap-plugin 0.10.0 → 0.32.2 upgrade adjudication

## Problem

Template 0.32.2's co-abap variant ships three SAP action scripts in
`templates/co-abap/scripts/` (`hooks/sap-action-audit.ts`, `hooks/sap-action-gate.ts`,
`lib/sap-action-lib.ts`) and the delivered `scripts/sap-mcp-proxy.ts` imports all three,
but no SCRIPTS.md registry row exists for them in any registry consultable by
upgrade-project's delivery-riding R2 gate (L0 `scripts/SCRIPTS.md`,
`templates/common/scripts/SCRIPTS.md`, `templates/co-abap/scripts/co-abap/SCRIPTS.md`).
The R2 gate fail-closed skips the trio as UNREGISTERED_SCRIPT while the registered
`sap-mcp-proxy.ts` still delivers and the delivered `.mcp.json` re-points
`mcpServers.abap` to the proxy — so any co-abap-variant project taking the proxy path
ships a broken SAP MCP server (import-time module-not-found).

## Decision

Register the trio as **L0+L2 rows in the L0 `scripts/SCRIPTS.md`** following the
DEC-20261106-03 sibling precedent (sap-approve.ts / sap-integrity.ts / sap-mcp-proxy.ts
use exactly this shape for the same overlay tier):

- Row names use the path-relative form (`hooks/sap-action-audit.ts`,
  `hooks/sap-action-gate.ts`, `lib/sap-action-lib.ts`) so R2's exact-name L0 lookup
  matches (its fallback would also accept unique bare basenames in the variant
  sub-registry, but the sibling-consistent L0 row keeps all co-abap overlay rows in
  one place).
- `source` cell `co-abap`, `layer` cell `L0+L2` — verify-scripts' ghost scan accepts an
  L0+L2 row when the variant copy exists on disk
  (`variantScopedScriptExists`, scripts/verify-scripts.ts), and `isL0OnlyRegistryRow`
  is false, so delivery proceeds.
- Version cells equal the files' `@version` headers (2.0.0 / 3.0.0 / 2.1.0) so
  project-side registry reconciliation after delivery does not report REGISTRY_DRIFT.

## Alternatives considered

1. **Variant sub-registry rows** (`templates/co-abap/scripts/co-abap/SCRIPTS.md`): R2's
   fallback resolves unique bare basenames there, but the trio does not live in that
   namespace (it sits in the overlay `scripts/hooks/` and `scripts/lib/` dirs), and the
   siblings are not registered there — rejected for consistency.
2. **L1 mirror rows** (`templates/common/scripts/SCRIPTS.md`): the trio is co-abap-only,
   not common machinery; siblings have no L1 rows — rejected (no L1 mirror shipped).

## Scope

- 3 added registry rows in `scripts/SCRIPTS.md`. No script content changes, no version
  bumps, no delivery-path changes. Templates/co-abap variant templates carry no
  SCRIPTS.md mirror of the L0 registry (checked), so this is the only registration site.

## Verification

- `bun scripts/verify-scripts.ts --verify` stays green (new rows parse at 8 columns,
  L0+L2 layer with existing variant copies).
- `bun scripts/validate-templates.ts` stays green (no L1 counterpart registered, so the
  L0/L1 version-parity check is unaffected; rows reference existing files).
- Re-run of the plugin upgrade dry-run: the trio moves from UNREGISTERED_SCRIPT (ERROR)
  to plain NEW adds.
