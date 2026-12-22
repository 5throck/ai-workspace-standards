# Claude 5.6 tier refresh — opus / sonnet registry migration

- **Spec id**: `2026-12-22-claude-5-6-tier-refresh-design`
- **Date**: 2026-12-22
- **Status**: implemented
- **Scope**: `docs/workspace-schema.json` `models.claude` / `models.hermes`, tier prose surfaces swept by `scripts/sync-model-registry.ts`, delivered schema copies (`templates/common/docs/workspace-schema.json`, `templates/co-architect/docs/workspace-schema.json`), generated `docs/VERSION_MANIFEST.md`, and `Projects/co-*` fleet projects via `upgrade-project.ts`.

## Decision

Upgrade the Claude 3-tier mapping in the workspace registry:

| Platform | Tier | Old | New |
|---|---|---|---|
| claude, hermes | high | `claude-opus-5-5` | `claude-opus-5-6` |
| claude, hermes | medium | `claude-sonnet-5-5` | `claude-sonnet-5-6` |
| claude, hermes | low | `claude-haiku-5-5` | unchanged |

`haiku` stays `claude-haiku-5-5`; other platform columns (gemini/antigravity/gemini-cli, codex, deepseek, zai, zcode) are unchanged.

## Implementation

1. Edited `docs/workspace-schema.json` `models.claude` high/medium to `claude-opus-5-6` / `claude-sonnet-5-6`.
2. Ran `bun scripts/sync-model-registry.ts --from claude-opus-5-5 --to claude-opus-5-6` and `--from claude-sonnet-5-5 --to claude-sonnet-5-6` (ordering per the skill: the old IDs remained registered under `models.hermes` until both sweeps completed), then updated `models.hermes` to the same new IDs.
3. Updated the hand-maintained L1 schema copy `templates/common/docs/workspace-schema.json` (the sweep covers `templates/co-architect/docs/workspace-schema.json`).
4. Updated the real-schema unit expectation in `tests/unit/sync-agent-mirrors.test.ts` (id-format passthrough) to the new registry IDs.
5. Regenerated `docs/VERSION_MANIFEST.md` via `bun scripts/generate-version-manifest.ts`.
6. Propagated to all fleet projects through `upgrade-project.ts` (template sync) and synced each repository through `dev-sync.ts`.

## Verification

- `bun scripts/validate-model-registry.ts` → all agent model names + tier→model mapping prose match registry.
- `bun test tests/unit/managed-block-parity.test.ts` → 28 pass.
- Targeted model/tier unit suites (`validate-model-registry-*`, `sync-model-registry`, `sync-agent-mirrors`, `orca-*`, `workspace-schema-merge`, `apply-tier-normalization`, `generate-version-manifest`) → pass.
- `bun scripts/audit.ts` and template validation green at root.
- Fleet projects upgraded, audited, and synced to `main` via PR merges.

## Deliberately not swept

Historical/provenance surfaces (`CHANGELOG.md`, `docs/designs/**`, `docs/decisions/**`, `memory/**`, `scripts/SCRIPTS.md` history columns, and code comments) keep their original pre-migration IDs as historical records.
