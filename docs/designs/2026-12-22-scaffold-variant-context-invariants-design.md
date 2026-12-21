# Scaffold variant manifest and context invariants — 2026-12-22

- **Spec id**: `2026-12-22-scaffold-variant-context-invariants-design`
- **Date**: 2026-12-22
- **Status**: implemented
- **Scope**: `scripts/helpers/scaffold-markers.ts` (+ L1 mirror), `scripts/adopt-project.ts`, `scripts/helpers/adopt-plan.ts`, `scripts/new-project.ts`, all 16 `templates/co-*/docs/co-*.context.md`, QA iteration docs, and CI/merge-gate validators (`validate-templates.ts`, `audit.ts`, `validate-variant-claims.ts`).
- **Source**: 2026-12-21 co-consult co-workspace team response exposed three template/scaffold defects: missing `variant.json`, missing common platform agents in `docs/co-consult.context.md` Agents table, and conflicting QA iteration limits (3 in pm.md vs 2 in workflows/phase definitions).

## Problem and root causes

1. **`variant.json` was intentionally deleted by the legacy scaffold cleanup.** `scripts/helpers/scaffold-markers.ts` listed `variant.json` in both `NEW_PROJECT_WORKSPACE_ONLY_FILES` and `NEW_PROJECT_CLEANUP_FILES`; `new-project.ts` therefore removed the variant manifest (after §5.5b had even stamped its `lifecycle.statusSince`). The 2026-11-29 variant-json backfill design fixed the upgrade side (`upgrade-policy.ts` ADD_IF_MISSING seed) but explicitly deferred the `new-project` cleanup fix. Every co-workspace team is scaffolded through `new-project.ts`, so every new team (all 16 variants) lacked `variant.json`, leaving `AGENTS.md` / `context.md` / `workflows.md` manifest references dangling and degrading `dev-sync`, skill-manifest, design-lint and skill-graph tooling.
2. **The context Agents table predated the common platform agents.** `templates/common/agents/{automation-engineer,contract-gate-engineer,design-system-lead}.md` are delivered to every project and listed in `AGENTS.md`, but no variant `docs/co-*.context.md` Agents table listed them. (`public-data-analyst` is KR country-scoped and correctly omitted from the region-neutral co-workspace scaffold; co-workspace `scaffoldArgs` never passes `--country`, so teams are `country=none` by policy.)
3. **QA iteration limit contradicted across common docs.** `common/agents/pm.md` (and root `agents/pm.md`, co-architect PM override/mirror, and co-game/co-learning/co-develop context docs) said `Maximum 3 iterations`; `common/docs/governance/agents/workflows.md` and phase-definitions.md said max 2. Canonical limit is **2** (majority and workflow/QA-gate rule).

## Decision

- **Retain `variant.json` in new-project scaffolds**: remove it from both cleanup lists; `new-project.ts` fails closed if the manifest is missing after final cleanup; adopt-project keeps its seeded manifest (foreign-skill seed drops info/exclude protection after delivery; adoption-only remains protected); adopt-plan no longer flags `variant.json` as a leftover artifact.
- **Add a Common Platform Agents table** (three shared L1 agents, with file/tier/role) inside the `## Agents` section of all 16 variant context docs, before `## Skills`; bump each context doc footer version.
- **Canonicalize QA/review-cycle iteration limits to 2** in root/common/co-architect PM docs (and mirror) and the three variant context docs; leave implementation-loop limits (e.g. co-game/co-develop max 3 execution iterations) distinct.
- **Country policy stays region-neutral**: co-workspace does not pass `--country`; `public-data-analyst` remains conditioned on a country-scoped scaffold (documented, not changed here).
- **CI and merge-gate enforcement**:
  - `scripts/validate-templates.ts` v1.97.0 adds `scaffold-variant-json-retention`, `context-common-agents`, `qa-iteration-consistency` (runs in required CI `Validate templates` and dev-sync/weekly-health).
  - `scripts/audit.ts` v2.83.0 mirrors the same root invariants and adds a project-side `variant.json` presence check (runs in required CI `Workspace audit` and merge-gate's billing-wall compensation battery; delivered L1 copy also protects fleet project audits).
  - `scripts/validate-variant-claims.ts` v1.8.0 adds common platform agents to the check-n allowed roster (phantom-row tolerance without widening README completeness).
  - `scripts/test-new-project.ts` v1.14.0 Test 9 fails instead of skipping when `variant.json` is missing.

## Verification

- `bun scripts/validate-templates.ts` → 0 errors; `bun scripts/audit.ts` → 0 failures; all 16 `validate-variant-claims.ts --template` pass.
- `bun test tests/unit/scaffold-invariants.test.ts tests/unit/adopt-plan.test.ts` → pass.
- `scripts/test-new-project.ts` E2E (scripts suite) exercises Test 9 with variant.json present after scaffold.
- `bun scripts/generate-version-manifest.ts` / `generate-skill-graph.ts` refresh projected artifacts after version bumps.
