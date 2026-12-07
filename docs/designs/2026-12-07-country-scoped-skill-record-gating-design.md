# Country-Scoped Skill Lifecycle Record Gating

- **Spec ID:** `2026-12-07-country-scoped-skill-record-gating-design`
- **Status:** Implemented
- **Date:** 2026-12-07
- **Scope:** `scripts/upgrade-project.ts` (L0), `scripts/helpers/prune-country-scoped-assets.ts` (L0), `scripts/lib/country-scoped-skill-records.ts` (L0, new), `scripts/l3-to-variant-pipeline.ts` (L0) + `tests/unit/country-scoped-skill-records.test.ts`, `tests/unit/upgrade-country-skill-records.test.ts` (L0-only)
- **Related:** registry `docs/workspace-schema.json` → `country_scoped_assets.skills`; ADR-0057/0058; `T-20261207-023` (defect fix); prior passes `docs/designs/2026-10-05-country-prune-context-scrub-design.md`, `docs/designs/2026-11-14-country-scoped-agents-registry-and-prune-design.md`

## Summary

The country-scoped asset prune was incomplete. The registry maps six KR skills —
`k-law`, `k-dart`, `k-kosis`, `k-opendata`, `k-ecos`, `k-krx` — to `KR`. For a project
whose effective country does not match, `COUNTRY-SCOPED SKILL PRUNE` (upgrade) and
`prune-country-scoped-assets.ts` (scaffold) delete `skills/<name>/` plus the platform
mirrors. They did **not** gate the per-skill lifecycle record at
`docs/lifecycle/skills/<name>.md`, which rides a different delivery channel:

| Path | Delivered by | Claim |
|------|--------------|-------|
| `skills/<name>/` + 4 mirrors | upgrade `SYNC_IF_NEWER: skills/`, scaffold overlay | pruned today |
| `docs/lifecycle/skills/<name>.md` | upgrade `TEMPLATE TREE SYNC` `WORKSPACE` (add-if-missing seed), scaffold common overlay | **ungated** |

Two outcomes, both live:

- region-neutral projects (`co-deck`, `co-design`, `co-develop`) still hold all six
  records for skills they never received;
- `co-work` (`country_config.supported: []`) deleted the six records deliberately and got
  six `TOMBSTONED (ERROR)` decision rows on every upgrade — the engine forever re-offering
  files the project intentionally removed (measured 2026-12-07: 278 decision entries,
  9 ERROR; after the fix 278 entries, 3 ERROR).

The record now follows its skill: it is never seeded for a non-matching country and never
reported as a tombstone, while the existing KEEP safety rule is preserved.

## Requirements

1. For a registry skill whose country does not match the project's effective country, the
   upgrade MUST NOT deliver `docs/lifecycle/skills/<name>.md` and MUST NOT emit a
   `TOMBSTONED` row for it when the project deleted it.
2. A skill declared in the project's `variant.json`
   `skill_manifest.variant_specific` MUST keep its record even without country support
   (the same KEEP rule the skill-directory prune applies).
3. A new scaffold whose `country_config.supported` is `[]` MUST NOT receive any of the six
   records.
4. The gating MUST be loud: one line per gated record naming the skill and the country.
5. A non-country-scoped lifecycle record MUST be unaffected (it keeps seeding, and its
   tombstone still fires when deliberately deleted).
6. The registry is read once per upgrade run (single SSOT read shared by both passes).

## Decision

One pure decision module, `scripts/lib/country-scoped-skill-records.ts`, used by every
delivery path:

- `loadCountryScopedSkills()` — reads `country_scoped_assets.skills` from the schema SSOT
  (throws on malformed JSON; callers warn).
- `skillLifecycleRecordRel` / `skillNameFromLifecycleRecordRel` — the record path shape.
- `countryScopedSkillRecordWithholding(registry, targetCountry, manifestSkills)` — returns
  `{skill, scopedCountry, rel}` for every registry skill where
  `isPrunedForCountry(targetCountry, scopedCountry)` AND the skill is not manifest-declared.

Upgrade (`v1.137.0`): the registry read is hoisted above `TEMPLATE TREE SYNC`; the
`WORKSPACE` branch checks the withheld-record map **before** the tombstone guard (the
tombstone guard is where the six ERROR rows were born), prints
`SKIP docs/lifecycle/skills/<name>.md (KR-scoped skill lifecycle record — skill '<name>',
project country: none)` and records an INFO `SKIP` decision row
(`CORRECTIVE` policy, same shape as the adjacent country-scoped agent record guard).
The later prune pass consumes the same hoisted registry instead of re-reading the schema.

Scaffold (`prune-country-scoped-assets.ts v0.7.0`): `pruneSkillLifecycleRecord()` removes
the record alongside the skill, with one loud line per record. The helper now also reads
`variant.json` `skill_manifest.variant_specific` and keeps BOTH the skill and its record
for a declared skill — closing a pre-existing scaffold-side asymmetry (the upgrade path
has honoured that rule since v1.17.1).

Variant promotion (`l3-to-variant-pipeline.ts v1.23.4`): PHASE 2.5's country-scoped skill
exclusion also matches `docs/lifecycle/skills/<name>.md`, so a record can never fork into
a variant template whose projects may not receive the skill.

Deliberately NOT done: no automatic deletion of records already present in an existing
project. A record present on disk is the owner's file; the gate only stops re-seeding and
stops the tombstone loop. (co-deck/co-design/co-develop keep their six files until their
owners remove them; their upgrades now print the SKIP line and write nothing.)

## Verification

Live read-only upgrade dry-run of `Projects/co-work` (region-neutral, six records deleted
deliberately), before → after:

- `TOMBSTONED` rows: 6 → 0
- `DELIVERY CONFLICTS`: 9 files (9 ERROR) → 3 files (3 ERROR — the unrelated
  `scripts/humanize/tests/humanize-adapter-config.test.ts`,
  `scripts/lib/repo-integrity.ts`, `.env.sample` conflicts)
- every other decision row unchanged (278 entries before and after; INFO 155 → 161,
  ERROR 9 → 3 — the six converted rows are the only delta)
- six new loud lines naming skill + country

Tests: `tests/unit/country-scoped-skill-records.test.ts` (7 cases — pure decision plus
scaffold CLI for region-neutral/KR/manifest-keep/neighbor-record) and
`tests/unit/upgrade-country-skill-records.test.ts` (3 cases — no-support project: no seed,
no tombstone, non-scoped record still tombstones; KR project: records seeded;
manifest-declared `k-law`: seeded while the other five are gated).

## Files Changed

| File | Type | Change |
|------|------|--------|
| `scripts/lib/country-scoped-skill-records.ts` | New | shared registry loader + record path helpers + withholding decision |
| `scripts/upgrade-project.ts` | Modified | hoisted registry read; `WORKSPACE` gate before the tombstone guard; loud SKIP + INFO decision row |
| `scripts/helpers/prune-country-scoped-assets.ts` | Modified | record pruning alongside the skill; manifest KEEP for skill + record |
| `scripts/l3-to-variant-pipeline.ts` | Modified | PHASE 2.5 matches the lifecycle record path |
| `scripts/helpers/scaffold-markers.ts` | Modified | `pruneRegionNeutral` models the record prune so the derived scaffold delivery stays exact (Test 26) |
| `scripts/SCRIPTS.md` | Modified | version rows + new lib row |
| `templates/common/docs/country-profiles.md` | Modified | states that the per-skill lifecycle record follows its skill's country scope (deployment + deregistration paths) |
| `tests/unit/country-scoped-skill-records.test.ts` | New | 7 cases |
| `tests/unit/upgrade-country-skill-records.test.ts` | New | 3 cases |
| `tickets/governance/T-20261207-023.yaml` | New | defect record, closed in the same PR |
