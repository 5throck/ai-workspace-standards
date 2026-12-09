# Governance Drift Follow-Ups — Schema Truth, Platform Settings Floor, and the L1 Country-Skill Keep-Guard — Design

- **Status**: implemented
- **Date**: 2026-12-09
- **Owner**: automation-engineer (dispatched by PM)
- **Tickets**: `T-20261209-012` (workspace-schema skill_manifest drift), `T-20261209-001` (protected-paths omits platform settings), `T-20261209-011` (co-safety k-* manifest ruling)
- **Related**: `docs/workspace-schema.json` and the hand-maintained `templates/common/docs/workspace-schema.json` pair (DEC-20261028-05), `docs/protected-paths.json` + `scripts/merge-gate.ts` (ADR-0105 Decision 2), ADR-0057 (country mechanism) Amendment 2026-12-09, `scripts/upgrade-project.ts` COUNTRY-SCOPED SKILL PRUNE (v1.17.1 KEEP arm), `scripts/helpers/prune-country-scoped-assets.ts` v0.7.0
- **UI exemption**: config/docs change only, no UI surface — exempt per ADR-0065 / ADR-0070.
- **Secrecy rule**: this document contains no credential or secret value.

## 1. Problem

Three drift items found by the fleet ADR-execution audit (2026-12-09) each let a
description of record disagree with what the machinery actually does.

1. **Schema description drift.** `docs/workspace-schema.json` described
   `variant_extensions.co-price.skill_manifest` and `…co-safety.skill_manifest` as
   "named skill groups with descriptions and `keepInVariant`/prune hints" with required
   fields `{name, skills}`. No shipped manifest has that shape. `keepInVariant` is a
   reconciliation-manifest decision inside the promotion pipeline
   (`l3-to-variant-pipeline`), not a `variant.json` key.
2. **Merge-floor gap.** The `/sync` skill names `.claude/settings.json` and
   `.gemini/settings.json` as human-merge-only, but the mechanical gate
   (`scripts/merge-gate.ts`) evaluates `docs/protected-paths.json` `protectedPaths`, which
   did not list either path. A PR changing a platform's shell/permission posture could
   merge without a human.
3. **Unrecorded keep-guard pattern.** `Projects/co-safety/variant.json` lists the six
   `k-*` L1 country-scoped skills in `skill_manifest.variant_specific[]`. That keeps them
   through every prune pass, but no ruling said whether a project may do that for skills
   the variant template does not — and cannot — own (WS-03 blocks the template-side
   declaration because `k-*` live in `templates/common`).

## 2. Verified facts

| Fact | Evidence |
|---|---|
| The real manifest shape is `skill_manifest.variant_specific[]`, present in all 24 template/project manifests that carry a manifest. | scan of `templates/*/variant.json` + `Projects/*/variant.json`: `variant_specific` 24/24; entry keys `name` 269, `used_by_agents` 224, `phases` 208, `layer` 110, `platform_parity` 110, `file` 45, `legal_basis` 16. |
| Optional sibling keys in real use: `allowlist`, `ssot`, `mirror_dirs`, `mirror_exceptions`, `notes`, `planned_v10_1`; `external` is read by `ingest-external-skills.ts` and `qa-gate.ts` even though no manifest currently sets it. | `templates/co-price/variant.json` (`allowlist`, `planned_v10_1`), `Projects/co-deck/variant.json` (`ssot`, `mirror_dirs`, `mirror_exceptions`, `notes`). |
| WS-03 resolves every declared entry under `templates/<variant>/skills/<name>` — correct for a template, which cannot declare an L1 skill. | `scripts/validate-templates.ts` WS-03 loop. |
| The country prune keeps a skill the **project** manifest declares, on both the scaffold path and the upgrade path. | `scripts/helpers/prune-country-scoped-assets.ts` v0.7.0 `loadManifestVariantSpecificSkills` → `manifestSkills` keep arm; `scripts/upgrade-project.ts` v1.17.1 SAFETY arm (`if (projectManifestSkills.has(skillName)) KEEP`). |
| The per-skill lifecycle record is withheld under the same declaration, so a kept skill never dangles without its record. | `scripts/lib/country-scoped-skill-records.ts` `countryScopedSkillRecordWithholding(registry, country, projectManifestSkills)`. |
| co-safety is `country=KR`, so its `k-*` skills survive the country-match branch today regardless of the manifest; the manifest entry is the fallback for a project whose country detection regresses to `none` (the v1.17.1 observed case: co-newbiz's `k-law` pruned on an undetected-country upgrade). | `Projects/co-safety/template-version.txt` `country=KR`; `bun scripts/upgrade-project.ts Projects/co-safety --dry-run` → `COUNTRY-SCOPED SKILL PRUNE … (no country-scoped skills needed pruning)`. |
| Both validators scan templates only, so a project-level L1 entry is out of their scope by construction. | `validate-templates.ts` (`--variant` → `templates/<variant>`), `validate-variant-claims.ts` (`--template` → `templates/<variant>`). |

## 3. Decision

### 3.1 The schema describes the shipped shape (T-20261209-012)

Both drifted `skill_manifest` blocks now describe `variant_specific` as required, list the
per-entry fields actually in use (`name`, `layer`, `used_by_agents`, `phases`,
`platform_parity`, `file`, `legal_basis`), name the optional sibling keys, and state that
`keepInVariant` is a promotion-pipeline reconciliation decision, not a `variant.json` key.
The identical text is applied to `templates/common/docs/workspace-schema.json` because the
pair is hand-maintained and drift-gated (DEC-20261028-05).

### 3.2 Platform settings surfaces join the merge floor (T-20261209-001)

`docs/protected-paths.json` `protectedPaths` gains the two exact root-level patterns
`.claude/settings.json` and `.gemini/settings.json`. Exact paths, not `**/` globs: the
ticket's gap is the root repo's own platform posture, and a glob would also hold every
upgrade-wave delivery of a template/project settings file, widening the floor beyond the
finding. The file is itself protected, so the landing PR is hold-for-human-merge — the
expected outcome, not a defect.

### 3.3 The project-level manifest entry IS the keep-guard (T-20261209-011)

Ruling: **(a)**. A scaffolded project (L3) may list an L1 country-scoped skill in its own
`variant.json` `skill_manifest.variant_specific[]`. The entry means "adopted asset", not
"owned asset", and every prune path already honours it. A **variant template** must not do
so: WS-03 (correctly) requires the skill to resolve under `templates/<variant>/skills/`, and
the country layer (`templates/common` + `country_scoped_assets`) owns `k-*`. Tolerance is
structural, not a special case: both validators scan templates only. Recorded in full as
ADR-0057 Amendment 2026-12-09.

No mechanism was replaced. Ruling (b) — an explicit `country=KR` + keep switch — was
rejected because correct country detection is already the primary guard and the manifest
declaration is the explicit override for the undetected-country case; replacing it would
re-open the v1.17.1 data-loss path for every project whose country detection regresses.

## 4. Verification

- `bun scripts/validate-templates.ts` → 0 errors (53 pre-existing warnings).
- `bun scripts/validate-variant-claims.ts --template co-safety` → PASS, 0 findings.
- `bun scripts/upgrade-project.ts Projects/co-safety --dry-run` → COUNTRY-SCOPED SKILL
  PRUNE reports nothing to prune (country match), confirming the guard did not need to fire.
- `node -e` JSON parse of both schema copies and `docs/protected-paths.json`.

## 5. Residual

- `docs/workspace-schema.json` remains a hand-written description; no validator derives it
  from a real manifest (T-20261209-012's "prefer deriving" preference). A future drift guard
  would compare the described required/optional entry keys against a sampled manifest; not
  included here to keep this PR a description-truth correction.
