# validate-model-registry.ts Script Lifecycle

## Metadata

- **Script**: validate-model-registry
- **Status**: active
- **Version**: 2.5.2
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-07
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-10-26 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-05-31

## Description

Tier-1 SSOT gate for agent model/tier declarations: validates each agent's tier declaration against the `models` registry in docs/workspace-schema.json. Since v2.1.0 (ADR-0102 post-soak flip, T-20261027-003) every tier-coverage finding is a FAIL: legacy per-platform map blocks (uniform and mixed) FAIL in both contexts and a missing declaration FAILs in delivered contexts too — the transition WARN classes and the TIER COVERAGE WARN summary are retired. SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-07 | production | production | v2.5.1 → v2.5.2 (ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change. L1 mirror republished to `templates/common/scripts/validate-model-registry.ts`. | automation-engineer |
| 2026-12-07 | production | production | v2.5.0 → v2.5.1 (2026-12-07 QA L8): the duplicate-route signature sorts `model_aliases` keys, so two routes whose alias maps differ only in key order are no longer reported as duplicates. L1 mirror republished to `templates/common/scripts/validate-model-registry.ts`. | automation-engineer |
| 2026-12-07 | production | production | v2.4.0 → v2.5.0 (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md §13.1 — ADR-0114): `PLATFORMS` gains `deepseek` (8 → 9) so the dsh / opencode-deepseek Orca routes have a registry column, and the new Step 6 `validateOrcaRoutesSchema` validates the `orca_routes` block against `PLATFORMS` + `models` (each platform's routes resolve to a registered platform, a pinnable route carries a usable model form, and `pinnable: false` carries `evidence`), reported through the new `orcaRouteMismatches` field. L1 mirror republished to `templates/common/scripts/validate-model-registry.ts`. | automation-engineer |
| 2026-12-04 | production | production | v2.3.0 → v2.4.0 (T-20261204-003, spec docs/designs/2026-12-04-orca-tier-model-dispatch-design.md §3.3/§6 PR-3): new Step 5 `validateEffortMapSource` — verifies the `EFFORT_BY_TIER` map in `scripts/lib/orca-dispatch-lib.ts` keeps exact key parity with the tiers declared in `docs/workspace-schema.json` `models` (no missing tier, no unknown tier) and that every effort value is a valid level (`low|medium|high|xhigh|max`), so the Orca tier-dispatch wrapper's effort map cannot drift from the registry. Mirror published to `templates/common/scripts/validate-model-registry.ts`. | automation-engineer |
| 2026-10-31 | production | production | v2.2.0 → v2.3.0 (T-20261031-004 + T-20261031-007, spec docs/designs/2026-10-31-registry-platform-vocabulary-design.md §R2.1 + §R2.4): the delivered-side agent scan becomes a bounded recursive walk (depth cap 6, `_legacy`/node_modules/dot-dirs/symlinks skipped, README excluded at every level — exported `walkAgentTree`) so legacy map-form tier blocks in nested agent trees (Projects/co-safety agents/domains/**) FAIL with kind `legacy-block` under the closed v2.1.0 matrix — no new WARN class, no transition period; upgrade-project TIER NORMALIZED (v1.75.0, T-20261027-005) remains the sanctioned healer at the next upgrade visit. zcode joins PLATFORMS (7 → 8) as a registry-only platform (zai/gemini-cli precedent): models.zcode mirrors the zai GLM ids, no delivery profile, no ZCODE.md proseTarget. | automation-engineer |
| 2026-10-27 | production | production | v2.0.0 → v2.1.0 (T-20261027-003, ADR-0102 §5 post-soak transition, design docs/designs/2026-10-26-model-registry-platform-coverage-design.md §8.3 step 11): legacy per-platform tier blocks (uniform AND mixed) FAIL in both contexts (kind `legacy-block`); missing tier declaration FAILs in delivered contexts too (kind `missing-tier`; L0 keeps `missing-tier-l0`); TIER COVERAGE WARN summary and coverageWarns/legacyBlockCount/missingTierCount report fields retired. Precondition verified: zero map-form tier files under templates/ (T-20261027-001 remediated co-safety's nested agents/domains/** + agents/_shared/** trees). Induced-fixture tests updated to assert FAIL (22 pass). | automation-engineer |
| 2026-10-26 | production | production | v1.5.0 → v2.0.0 (ADR-0102 / T-20261026-018, design docs/designs/2026-10-26-model-registry-platform-coverage-design.md §9): scalar tier declaration + transition matrix — agents/*.md declare ONE `tier: high/medium/low`; platform→model resolves from schema `models` at validation time. Legacy per-platform blocks WARN loudly ("normalize to `tier: <value>`"; mixed blocks WARN without picking a value); unknown platform key in a legacy block FAILs; missing tier FAILs at L0 / WARNs in delivered contexts (transition); both silent skips deleted; legacy `# model-id` comments still checked against models; exit 1 only on FAIL. Refactored import-safe (classifyAgentTier / runModelRegistryValidation) for unit tests. No agent_tiers anywhere (user ruling 2 — schema block removed; the former L0 parity row is retired). | automation-engineer |
