# verify-memory.ts Script Lifecycle

## Metadata

- **Current Phase**: production
- **Version**: 1.5.0
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-09
- **Last Reviewer**: pm
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort.

## Created

2026-11-13 (record seeded at v1.3.0; the script itself predates the record — per-script records are opt-in and this is its first record)

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-12-09 | production | production | v1.5.0 (U-20261209-001 — design docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md): `--fix-structure` splits at the canonical block boundary via helpers/memory-structure-fix.ts v1.1.0 — above a block's leading single-line session marker when present, else above the heading — so a repair no longer separates a marker from its heading (the co-security fix/re-fuse loop). Still `---`-only, content-preserving and idempotent; flags, exit codes and the owner-acknowledge baseline unchanged (version/help only in this file). | automation-engineer |
| 2026-12-04 | production | production | v1.4.0 (T-20261202-018, design docs/designs/2026-12-04-memory-union-fused-block-design.md §3.4): fused-block repair + the owner-acknowledge structure baseline as thin CLI flags over helpers/memory-structure-fix.ts v1.0.0 (the design's recommended helper-module + thin-CLI shape) — `--fix-structure` (split every fused block, inserting ONLY `---` separators; byte diff printed; exits nonzero when anything was repaired so the caller re-runs the gate; idempotent), `--acknowledge-structure <file>...` (record current fused-signature hashes into memory/.structure-baseline.json; matching dev-sync step-3.88 Arm B findings then WARN instead of FATAL; clean files record nothing) and `--prune-baseline` (stale entries reported INFO and removed). No environment skip path — the explicit owner command is the only bypass. Pinned by FU-T7/FU-T8 in tests/unit/memory-union-verify.test.ts. | automation-engineer |
| 2026-11-13 | production | production | v1.3.0 (U-20261112-007, spec docs/designs/2026-11-13-memory-index-link-validator-design.md): whole-index link integrity check (Check 3c) — every flat .md link anywhere in MEMORY.md (Sessions, Meetings, ADRs) must resolve to a file in memory/; missing targets WARN with a count, deduped against Check 3b's Sessions ERRORs. Archive/… and ../docs/… escapes plus fragment anchors out of scope. New exported findMissingIndexLinks() pinned by tests/unit/verify-memory-dead-links.test.ts v1.1.0. L0+L1 mirror updated verbatim; both SCRIPTS.md registries bumped to 1.3.0. | automation-engineer |
| 2026-09-09 | — | production | v1.2.0 (T-20260909-002, record backfilled at seed time): reverse dead-link check — MEMORY.md Sessions rows whose session log no longer exists are ERRORS; CLI dispatch import-guarded for unit tests. | automation-engineer |

## Ownership

- **Owner**: automation-engineer (memory-battery scripts family)
- **Review cadence**: follows the quarterly skill/script review schedule (docs/governance/agents/workflows.md §10)
