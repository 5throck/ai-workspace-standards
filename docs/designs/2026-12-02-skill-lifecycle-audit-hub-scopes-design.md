# Design: Accept Hub-Consumed Scopes in skill-lifecycle-audit (U-20261201-001)

- **Date**: 2026-12-02
- **Status**: Implemented
- **Related**: U-20261201-001; pattern source `Projects/co-game/docs/designs/2026-12-01-skill-lifecycle-audit-hub-scopes-design.md` (co-game PR #90, commit `c273943`, T-20261201-011)

## Problem

L0/L1 `scripts/skill-lifecycle-audit.ts` v1.15.0 rejected hub-consumed skill scopes declared by variants (for example, `scope: co-develop` on `test-driven-development` and `refactoring` in `co-game`), emitting false-positive WARNs in standalone project checkouts where `templates/` is absent. In addition, the invalid-scope warning formatted `KNOWN_VARIANT_NAMES.join(" | ")` unconditionally, producing a trailing empty pipe when `KNOWN_VARIANT_NAMES` was empty.

## Decision

Promote the co-game v1.16.0 hub-consumed scope resolution pattern into L0 and L1 canon (`scripts/skill-lifecycle-audit.ts` + `templates/common/scripts/skill-lifecycle-audit.ts`):

1. **Checkout-invariant variant identity (`VARIANT_JSON_NAME`)** — read `variant.json` `name` field alongside `template-version.txt` and `basename(ROOT)` so worktrees/adoptions whose directory name differs from the variant slug resolve accurately.
2. **Hub-consumed scope resolver (`resolveHubConsumedScopes`)** — exported pure helper reading:
   - `variant.json` `hub.consumes` (string entries and `{ domain, hub_variant }` object rows), and
   - `docs/workspace-schema.json` `hub_topology.entries` whose `consumers[].variant` or `verticals[]` matches any candidate variant name.
   Fails open on malformed JSON.
3. **Deduplicated allowed-scope formatting (`buildAllowedScopes`, `isValidScope`)** — deduplicate and filter empty strings before joining with `" | "`, eliminating the trailing empty pipe when `KNOWN_VARIANT_NAMES` is empty.
4. **Import-safe CLI guard** — wrap top-level `auditSkills()` execution under `if (import.meta.main)` so unit tests can import the pure helpers directly.
5. **Unit tests (`tests/unit/skill-lifecycle-audit-hub-scopes.test.ts`)** — 4 cases covering root `docs/workspace-schema.json` resolution for `co-game`, `variant.json` `hub.consumes` parsing, non-matching `hub_topology` exclusion, and malformed-JSON fail-open behavior.

## Consequences

- Delivered copies of `scripts/skill-lifecycle-audit.ts` accept hub-consumed skill scopes without false-positive WARNs, preserving co-game's PR #90 fix across future template upgrade waves.
- Workspace-root runs remain green with all root and template variants validated.
