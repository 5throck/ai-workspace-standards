# orca-dispatch.ts Script Lifecycle

## Metadata

- **Script**: orca-dispatch
- **Status**: active
- **Version**: 2.1.1
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-07
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-12-07 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-12-04

## Description

Tier-pinned Orca launch wrapper. Resolves a logical platform + tier to an Orca launch route declared in `docs/workspace-schema.json` `orca_routes`, translates the `models.<platform>.<tier>` registry id into the id the Orca agent accepts, launches under the route, and appends one JSON evidence line per dispatch to `.pipeline-state/orca-dispatch.jsonl`. Refuses unpinnable routes unless `--allow-unpinned` is given, and detects launches parked on the Codex hooks-review dialog. SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-07 | production | production | v2.1.0 → v2.1.1 (ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change. L1 mirror republished to `templates/common/scripts/orca-dispatch.ts`. | automation-engineer |
| 2026-12-07 | production | production | v2.0.0 → v2.1.0 (2026-12-07 QA fixes H2/M1/L1/L2/L3/L7): post-launch surface verification (an `outcome.kind` / `receipt.detail` that contradicts the requested surface records `effort: null` + `surfaceFallback` and exits 2), the surface is computed after route fallback, `--surface` vocabulary validation, a null surface for worker mode, the legacy-schema upgrade hint, and a catalog-unavailable re-probe for unpinnable routes. L1 mirror republished to `templates/common/scripts/orca-dispatch.ts`. | automation-engineer |
| 2026-12-07 | production | production | v1.1.0 → v2.0.0 (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md — ADR-0114): `--route` / `--agent`, `--allow-unpinned`, `orca_routes` route resolution with cross-route fallback, the dsh chat-surface rule, a generated usage string, `loadCatalog` reading `orca agent models`, and the §12 evidence fields (`route`, `agentId`, `provider`, `catalogSource`, `catalogFetchedAt`, `pinnable`, `requestedModel`, `model`, `effortRequested`, `effort`, `effortPolicy`, `effortSubstituted`, `surface`, `source`). L1 mirror republished to `templates/common/scripts/orca-dispatch.ts`. | automation-engineer |
| 2026-12-04 | — | production | v1.1.0 created (T-20261204-004 — design docs/designs/2026-12-04-orca-codex-unattended-launch-design.md §3.2/§3.3): post-launch blocked-launch detection (3 worker-show probes over ~30 s; exit 3 `BLOCKED_NEEDS_HUMAN` when parked on the Codex hooks-review dialog), loud unknown-shape warning, `--launch-timeout-ms`, hooks-hash pre-flight re-arm detector. | automation-engineer |
