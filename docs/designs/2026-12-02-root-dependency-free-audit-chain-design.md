# Design: Dependency-Free Root Audit Chain (U-20261201-002)

- **Date**: 2026-12-02
- **Status**: Implemented
- **Related**: U-20261201-002; pattern source `Projects/co-architect/docs/designs/2026-12-01-root-script-dependency-free-design.md` (co-architect PR #429, commit `d43b98c2`)

## Problem

Delivered root audit scripts violated the fleet root-script dependency-free contract (`package.json` `dependencies: {}` in scaffolded projects):

1. `scripts/audit.ts` directly imported `scripts/helpers/pm-md-parser.ts` and `scripts/helpers/resolve-pm-stub.ts`, both importing `js-yaml`.
2. `scripts/audit.ts` spawns child gate scripts as subprocesses (`lifecycle-sync-audit.ts`, `agent-lifecycle-audit.ts`, `skill-lifecycle-audit.ts`, `verify-skill-graph.ts` -> `generate-skill-graph.ts`, `generate-version-manifest.ts`, `sync-agent-mirrors.ts`, `design-lint.ts`, and at L0 `test-platform-parity.ts` -> `propagate-to-templates.ts`) and dynamically imports `scripts/validators/index.ts` (4 validators). Static import-graph dependency checks missed child-process spawns and dynamic imports, so `js-yaml` imports remained in 12 audit-reachable scripts.
3. Because project CI Documentation Audit jobs install only the root `package.json`, any project adhering to `dependencies: {}` (reproduced in `co-architect`, CI run 46536652795) failed at module load with `Cannot find package 'js-yaml'`.

## Decision

Promote co-architect's dependency-free YAML-subset engine (PR #429) into L0 and L1 canon, hardened against the full workspace corpus:

1. **In-file YAML-subset engine (`scripts/helpers/pm-md-parser.ts` v1.2.0, L0+L1)** — drop `js-yaml` and export `loadYamlSubset` / `dumpYamlSubset`. Covers plain/single/double-quoted scalars (including multi-line folded quoted scalars found in `co-export` agents), block lists (excluding quoted colon-bearing scalars from list-of-maps detection), list-of-maps, nested maps, bare keys with inline `#` comments, literal/folded block scalars (`|`/`>` with clip/strip/keep chomping and raw `#`-leading lines), and single-line flow collections (with trailing `#` comments). Verified 2,781/2,781 files zero-error and zero-diff against `js-yaml` across `agents/`, `skills/`, `templates/`, platform mirrors, and `docs/`.
2. **Audit-chain conversions (12 scripts total)**:
   - **L0+L1 (7 scripts, mirrored to `templates/common/scripts/`)**:
     - `scripts/helpers/pm-md-parser.ts` (v1.2.0)
     - `scripts/helpers/resolve-pm-stub.ts` (v1.3.0)
     - `scripts/design-lint.ts` (v2.6.1)
     - `scripts/generate-skill-graph.ts` (v2.3.1)
     - `scripts/generate-version-manifest.ts` (v1.14.1)
     - `scripts/lifecycle-sync-audit.ts` (v1.24.1)
     - `scripts/sync-agent-mirrors.ts` (v1.4.1)
   - **L0-only (5 scripts, reachable from root `audit.ts`)**:
     - `scripts/propagate-to-templates.ts` (v2.23.1, imported by `test-platform-parity.ts`)
     - `scripts/validators/capability-validator.ts` (v1.0.1)
     - `scripts/validators/extends-validator-wrapper.ts` (v1.0.1)
     - `scripts/validators/orphan-reference-validator.ts` (v1.0.1)
     - `scripts/validators/schema-validator.ts` (v1.5.1)
3. **Unit tests (`tests/unit/pm-md-parser.test.ts`)** — 32 cases: the 27 co-architect engine tests, 4 root-corpus edge-case regressions (multi-line quoted scalars, quoted-colon list items, bare-key inline comments, flow trailing comments), and a static regression test asserting zero `js-yaml` imports across all 12 audit-chain scripts.
4. **Marker lifecycle (ADR-0097)** — root L0/L1 canon carries no `LOCAL-PATCH` markers; once landed in root, co-architect's transitional `LOCAL-PATCH(upstream-request: U-20261201-002)` markers are retired per ADR-0097.

## Consequences

- `bun scripts/audit.ts` passes end-to-end with `js-yaml` unresolvable (verified under empty `node_modules/` simulation).
- All 7 L0+L1 audit-chain scripts are mirrored cleanly into `templates/common/scripts/` (via `propagate-to-templates.ts --apply`), so every fleet project inherits the dependency-free audit chain on the next template upgrade without needing `js-yaml` in its root `package.json`.
- Non-audit L0 tooling (`ticket.ts`, `validate-templates.ts`, `validate-decisions.ts`, etc.) continues using root `package.json`'s `js-yaml` dependency unchanged.
