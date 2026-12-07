# Merge-Gate Protected-Path Config Resolution for Fleet Checkouts

- **Spec ID:** `2026-12-07-merge-gate-fleet-config-design`
- **Status:** Implemented
- **Date:** 2026-12-07
- **Scope:** `scripts/merge-gate.ts` (delivered L0+L1), `templates/common/scripts/merge-gate.ts`, `tests/unit/merge-gate.test.ts`, `SCRIPTS.md`; no policy change to `docs/protected-paths.json`
- **Related:** `T-20261207-011`; `docs/designs/2026-12-07-protected-path-memory-carveout-design.md`; ADR-0105 Decision 2

## Summary

`merge-gate.ts` v1.1.1 loaded the protected-path SSOT from
`<project>/docs/protected-paths.json`. That file is L0-only by its own header and is
never propagated to templates or scaffolded/fleet projects. Running the gate with
`--project Projects/<p>` therefore refused every fleet member with
`protected_paths_config_missing` (exit 1) — observed live on 2026-12-07 across all
14 private repositories. The operator copied the root file into each project as an
ephemeral untracked file to land merges, which is not a standing procedure.

This design makes the config **resolved** rather than assumed, keeps a single
source for each shape, and fails closed with the attempted path named.

## Requirements

1. A fleet member under `Projects/` MUST resolve the workspace-root
   `docs/protected-paths.json`.
2. A standalone checkout MUST keep working from its local
   `docs/protected-paths.json`.
3. The workspace root MUST be found with the existing helper
   (`detectWorkspaceRoot()` in `scripts/helpers/security-validator.ts`), not a
   second root-detection rule.
4. A project-local copy MUST NOT override the root file for any `Projects/*`
   member. When both exist, the root wins; a missing/unreadable root file
   refuses and never falls back to the project copy.
5. An explicit `--protected-paths <path>` override MUST be supported and MUST
   refuse when the path is unreadable or unparseable. No environment-variable
   skip path is added.
6. Every config failure MUST be a typed refusal that names the exact path
   attempted.
7. No verdict arm, carve-out rule, or exit-code contract changes.

## Resolution Rule

```
resolveProtectedPathsConfig(projectDir, { override? }):
  if override is supplied        -> read that file           (source: override)
  root = detectWorkspaceRoot(projectDir)
  if projectDir is <root>/Projects/<name> (any depth >= 2)
                                 -> read <root>/docs/protected-paths.json
                                                             (source: root; ROOT WINS)
  else                           -> read <projectDir>/docs/protected-paths.json
                                                             (source: project)
```

`detectWorkspaceRoot()` walks upward for an L0-only marker (`CONSTITUTION.md`
or `templates/common`). Both are absent from every delivered `Projects/co-*`
checkout, so a standalone checkout has no marker above it and the helper fails
closed to the project directory — which is exactly the standalone shape.

The root-wins rule is deliberate: the root file is the workspace policy SSOT,
and a project checking out a laxer copy must not be able to lower the floor for
its own merge. The code comment in `merge-gate.ts` records this.

## Fail-Closed Details

- `protected_paths_config_missing:<file>`
- `protected_paths_config_unreadable:<file>:<parser message>`
- `protected_paths_config_invalid:<file>:protectedPaths`
- `protected_paths_config_unsupported:<file>:negation`

The reason is carried into `evaluateProtectedPaths` and appears in the gate's
`reasons` and JSON `protectedPaths.detail`, so an operator sees the path that
was tried. `GateResult.protectedConfig` also reports `{ path, source }`.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — script CLI only | — |
| Antigravity (GEMINI.md) | None — no platform instruction change | — |
| templates/common | Required — L0+L1 script is delivered byte-identical | `templates/common/scripts/merge-gate.ts`, `templates/common/scripts/SCRIPTS.md` |

## Tests

`tests/unit/merge-gate.test.ts` (52 pass):

- (a) fleet member resolves the root SSOT and the protected-path arm refuses a
  protected file.
- (b) standalone checkout with a local config still refuses/permits correctly.
- (c) missing config refuses and the reason names the attempted path.
- (d) `--protected-paths` override is honoured; unreadable and unparseable
  overrides refuse, naming the override path; CLI flag wiring is covered.
- (e) root wins over a laxer project-local file; a member without a root file
  never falls back to the project copy.

## Residual: a standalone checkout without a protected-path SSOT refuses

`docs/protected-paths.json` is L0-only and is not delivered to `templates/` or to a
scaffolded project. A workspace member under `Projects/` is covered because it resolves
the workspace-root file. A **standalone** scaffolded checkout (delivered outside the
workspace, with no workspace-root marker above it) resolves to its own
`<project>/docs/protected-paths.json`, which does not exist, so the gate refuses with
`protected_paths_config_missing:<file>`.

That refusal is correct under this design's own rule (a merge floor that cannot be read is
not a floor), and it is the same fail-closed posture the protected-path arm already had.
The consequence is a delivery-contract fact that needs an owner decision rather than a
silent fix: in such a project `/sync` can evaluate the checks and billing arms but cannot
complete an unattended merge without a project-owned floor file or an explicit
`--protected-paths` override. Options are a delivered default SSOT for standalone
scaffolds, a per-project floor file written at scaffold time, or an explicit
"no floor in this checkout" refusal contract that callers document. Recorded here as this
design's residual and reported to the PM, which owns the decision and the ticket; nothing
in this change alters the behaviour either way.

## Acceptance Criteria

- [x] `--project Projects/<p>` evaluates the root SSOT instead of refusing on
      config.
- [x] Standalone checkout uses its local file.
- [x] `--protected-paths` override works and fails closed.
- [x] Every refusal names the attempted path.
- [x] Root wins over project-local for `Projects/*`.
- [x] `bun test tests/unit/merge-gate.test.ts` green (52/52).
- [x] `audit.ts`, `typecheck.ts`, `verify-scripts.ts --verify` green.
