# Windows CI Unit-Suite Retry — Design

- **Status**: implemented (2026-12-05, T-20261205-001)
- **Date**: 2026-12-05
- **Owner**: pm (dispatched execution), ticket-prescribed CI change
- **Related**: T-20261205-001, .github/workflows/test.yml "Run unit tests" step
- **UI exemption**: CI workflow only, no UI surface — exempt per ADR-0065/ADR-0070.

## Problem
2026-12-04 night produced four Windows-only CI failures where DIFFERENT unit files hit timeout ceilings each run (ENUM-T1 56s; co-workspace admin-console/migrations/shared-team-access 71-77s; upgrade-tree-sync 300s; suite total 827s vs ~590s typical), always passing on rerun while macOS/Ubuntu stayed green — runner-slowness flakes that block merges and burn ~15-minute manual rerun cycles.

## Decision
One automatic retry of the unit suite, on the Windows matrix leg only, implemented as a dependency-free bash loop in the existing "Run unit tests" step (`shell: bash`; first failure on windows prints a `::warning::` naming T-20261205-001 and reruns once; non-windows legs keep fail-fast). No third-party retry action (supply-chain surface), no timeout-value edits (the flake is runner-speed variance, not a per-test budget error), no sharding (follow-up if flakes persist past this).

## Acceptance
A Windows timeout-class flake recovers in the same CI run without human rerun; genuine regressions still fail (retry failure = red).

## Risks
- Doubles worst-case Windows job time on genuine failures (accepted: Windows leg is already the slowest; genuine failures still surface as red).
- Masks nothing: the retry only re-runs; both attempts' logs remain in the job.
