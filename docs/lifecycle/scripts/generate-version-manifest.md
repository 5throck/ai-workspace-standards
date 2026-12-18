# generate-version-manifest.ts Script Lifecycle

## Metadata

- **Script**: generate-version-manifest
- **Status**: active
- **Version**: 1.16.0
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-18 (v1.16.0 — T-20261218-002: Gemini command parity probes `.toml`, workspace-skill mirror parity counts 46/47, header-first script version extraction reads detect-backport 1.0.1. Prior: 2026-12-14 (v1.15.0 — spec docs/designs/2026-12-14-version-manifest-determinism-design.md: deterministic `**Generated**:` header line (no wall-clock stamp) + no-op write when the rendered bytes are already on disk. Prior: 2026-12-02 v1.14.1 — U-20261201-002: replaced js-yaml with dependency-free loadYamlSubset from scripts/helpers/pm-md-parser.ts; Prior: 2026-12-01 v1.14.0 — T-20261201-002: single-stamp write-path invariant (`renderManifest`, `countGeneratedStamps`, `writeManifest` exported) and `--check` duplicate-stamp warning; Prior: 2026-11-28 v1.13.0 — T-20261127-009: COMMAND_SKILL_EXEMPT gains security-check — variant-specific command dispatches agents/security-monitor.md and is command-only by design; the sanctioned exemption shape clears the drift row class fleet-wide. Prior: 2026-11-12
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-10-26 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-06-01

## Description

Regenerates docs/VERSION_MANIFEST.md (the declared skill/version SSOT) from the tracked SSOT surfaces: workspace skills, agents, scripts, platform skills, and the template contract. Since v1.10.1 (ADR-0102) parseAgentFrontmatter resolves the normalized scalar `tier:` form so the Agents table keeps real tier values. SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

- **1.16.0** (2026-12-18, T-20261218-002): platform parity probes `.gemini/commands/<name>.toml` (7/7), counts workspace skills by their four raw mirrors (46/47), and delegates script versions to the shared header-first `extractScriptVersionFromContent` (detect-backport.ts reads 1.0.1).
- **1.15.0** (2026-12-14 — spec docs/designs/2026-12-14-version-manifest-determinism-design.md): deterministic render — the `**Generated**:` header is a fixed provenance line instead of `new Date().toISOString()`, and `writeManifest` skips the write (and mtime churn) when the target bytes already equal the rendered content. Stops the per-sync same-line rewrite that conflicted on every parallel PR.
- **1.14.0** (2026-12-01, T-20261201-002 — spec docs/designs/2026-12-01-validators-manifest-and-changelog-design.md): single-stamp write-path invariant (`renderManifest`, `countGeneratedStamps`, `writeManifest` exported) + `--check` warning on >1 `**Generated**:` stamps.
- **1.13.0** (2026-11-28, T-20261127-009): COMMAND_SKILL_EXEMPT += security-check (command-only by design).
| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-18 | production | production | v1.15.0 → v1.16.0 (T-20261218-002): Gemini command parity probes `.gemini/commands/<name>.toml`, workspace-skill mirror parity counts 46/47, header-first script version extraction reads detect-backport 1.0.1. Pinned by tests/unit/generate-version-manifest.test.ts. | automation-engineer |
| 2026-12-14 | production | production | v1.14.1 → v1.15.0 (spec docs/designs/2026-12-14-version-manifest-determinism-design.md): deterministic `**Generated**:` header line (no wall-clock ISO stamp) and a no-op write path when the rendered bytes already match the file; legacy timestamped/multi-stamp files still collapse to one deterministic stamp. Pinned in tests/unit/generate-version-manifest.test.ts. | automation-engineer |
| 2026-12-01 | production | production | v1.13.0 → v1.14.0 (T-20261201-002): exported `renderManifest`, `countGeneratedStamps`, `writeManifest` enforcing single-stamp replacement in place + `--check` warning on duplicate union-merge stamps; unit-pinned in tests/unit/generate-version-manifest.test.ts. | automation-engineer |
| 2026-11-12 | production | production | v1.12.0 → v1.12.1 (U-20261112-009): collectAgents no longer counts locale READMEs (agents/README_ko.md) as agents — shares the validate-agents.ts isAgentFile filter (README(_xx).md and `_`-prefixed excluded), exported as isAgentFileName. Pinned by tests/unit/generate-version-manifest-agent-filter.test.ts. | automation-engineer |
| 2026-11-10 | production | production | v1.11.2 → v1.12.0 (design docs/designs/2026-11-09-delivered-scripts-strict-profile-design.md §4.4, U-20261108-001 / DEC-20261109-01): extractScriptDependencies rewritten quote-agnostic and shape-complete — the old three-probe extractor's node-import branch was dead (`/import \* from/` cannot match `import * as x from`), its bun probe never matched a real line, bare builtins (fs/path) were misclassified as external deps, and @scope/pkg was truncated to @scope. node:<name> → <name> (protocol stripped, so the import-protocol sweep causes no manifest churn), bare builtins → builtin dep (not external), @scope/pkg kept whole. Pinned by tests/unit/extract-script-dependencies.test.ts. | automation-engineer |
| 2026-11-09 | production | production | v1.11.1 → v1.11.2 (2026-11-09, P0 correctness fix): getGitTimestamp's Bun Shell probe now uses gitCleanEnvForShell() (full env minus redirection keys) instead of the deleted gitEnvUnset(); Bun Shell's `.env()` replaces the child env, so the unset map ran `git` with no PATH. spawnSync probes keep gitCleanEnv() — spawnSync merges over process.env. | automation-engineer |
| 2026-11-09 | production | production | v1.11.0 → v1.11.1 (2026-11-09, rogue-commit incident): all four git probes (resolveRepoRoot, isShallowRepository, getTrackedFiles, getGitTimestamp) run under scripts/lib/git-env.ts (gitCleanEnv for spawns, gitEnvUnset for the Bun Shell call — replaced by gitCleanEnvForShell in v1.11.2) — an inherited GIT_DIR made resolveRepoRoot() resolve the INVOKING repository, so fixture runs generated and wrote the wrong manifest. | automation-engineer |
| 2026-10-28 | production | production | v1.10.1 → v1.10.2 (T-20261028-012, spec docs/designs/2026-10-28-dev-sync-staged-count-design.md D6): normalizeManifestForCompare collapses any number of pre-existing `**Generated**:` header lines to one placeholder, so a conflicted merge that lands two headers (root PR #1672/#1673 class) compares clean under --check and self-heals at the next sync's regeneration. | automation-engineer |
| 2026-10-26 | production | production | v1.10.0 → v1.10.1 (ADR-0102 / T-20261026-018, design docs/designs/2026-10-26-model-registry-platform-coverage-design.md §7): parseAgentFrontmatter resolves the normalized scalar `tier:` form (one of high/medium/low) (legacy per-platform block still parsed during transition) so the VERSION_MANIFEST Agents table keeps real tier values after the fleet normalizes. | automation-engineer |
