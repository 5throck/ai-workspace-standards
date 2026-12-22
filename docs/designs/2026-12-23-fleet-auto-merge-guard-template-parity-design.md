# Fleet Auto-Merge Guard Template Parity

- **Status**: implemented
- **Date**: 2026-12-23
- **Scope**: `templates/common/.github/workflows/auto-merge.yml` (+ parity pin test) and ticket T-20261223-004.
- **Related**: `docs/designs/2026-12-12-fleet-auto-merge-design.md`; `docs/designs/2026-12-07-protected-path-memory-carveout-design.md`; T-20261214-003; T-20261223-004; ADR-0105 Decision 2.

## Problem

T-20261214-003 replaced the root `.github/workflows/auto-merge.yml` inline protected-path list with an SSOT-reading guard (`scripts/check-protected-paths.ts` against `docs/protected-paths.json`) and a fail-closed base-commit checkout. The L1 template mirror `templates/common/.github/workflows/auto-merge.yml` was left at the pre-fix inline 8-pattern copy (no `memory/**`, `docs/adr/**`, `docs/governance/**`, `prompts.manifest.json`, etc.). On 2026-12-23 the fleet upgrade PR `5throck/co-abap#310` touched `memory/MEMORY.md`; the runner's merge-gate refused it (`protected_path:memory/**`), but the fleet repo's delivered auto-merge workflow armed and `app/github-actions` merged it at 22:04:48Z.

## Decision

Replace `templates/common/.github/workflows/auto-merge.yml` with an explicit fail-closed fleet guard: the SSOT `docs/protected-paths.json` and its matcher consumer `scripts/check-protected-paths.ts` are L0-only and never delivered, so a fleet checkout cannot evaluate the protected-path floor. The template workflow therefore sets `skip=true` and leaves every PR for a human merge (it must not reference scripts absent from the template tree, which the `ci-template-fleet-test-baseline` invariant enforces). No fleet PR is auto-merged until a fleet-scoped protected-path floor is separately designed and delivered. A unit test pins the absence of any inline `protectedPatterns` list, the absence of dangling template script references, and the fail-closed `skip=true` contract.

## Scope and non-goals

- In scope: template workflow parity and its unit pin; ticket T-20261223-004 remediation.
- Non-goal: designing a fleet-scoped protected-path floor or re-enabling fleet auto-merge. That requires a separate design because the workspace SSOT is intentionally L0-only.

## Verification

- `bun test tests/unit/check-protected-paths.test.ts`
- `bun test tests/unit/workflow-lint.test.ts`
- `bun scripts/audit.ts`, `bun scripts/validate-templates.ts`
