# Merge-Gate Protected-Path Config Resolution for Fleet Checkouts

- **Spec ID:** `2026-12-07-merge-gate-fleet-config-design`
- **Status:** Implemented
- **Date:** 2026-12-07
- **Scope:** `scripts/merge-gate.ts` (delivered L0+L1), `templates/common/scripts/merge-gate.ts`, `tests/unit/merge-gate.test.ts`, `SCRIPTS.md`; no policy change to `docs/protected-paths.json`
- **Related:** `T-20261207-011`; `T-20261207-021` (standalone ruling); `docs/designs/2026-12-07-protected-path-memory-carveout-design.md`; ADR-0105 Decision 2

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
design's residual and reported to the PM, which owns the decision and the ticket. The PM's
ruling landed 2026-12-08 as §Standalone ruling below: option (c), the explicit contract.

## Standalone ruling (2026-12-08, T-20261207-021)

**Ruling: option (c) — the standalone refusal is the intended contract; make it explicit and point at the escape.** No default floor is delivered and no floor is generated at scaffold time.

### Evidence

- The root SSOT's entries are workspace authority, not project files: `CONSTITUTION.md`, `docs/adr/**`, `docs/governance/**`, `docs/fleet-membership.json`, `prompts.manifest.json`, and the runner/gate scripts (`scripts/ticket.ts`, `run-manifest.ts`, `stop-gate.ts`, `battery.ts`, `contained-run.ts`, `dev-sync.ts`, `audit.ts`, `protected-paths.json`). Most do not exist in a scaffolded project.
- A scaffolded project does own guardrails worth holding: `AGENTS.md`, `.github/workflows/**`, `.githooks/**`, `scripts/hooks/**`, and `scripts/audit.ts` / `dev-sync.ts`. That fact makes a project floor *meaningful*, but it does not make a **delivered default** correct — the gate already reads `<project>/docs/protected-paths.json` whenever the project supplies one. A project that wants the floor authors it; there is no need to ship one.

### Why the alternatives lose

- **(a) deliver a default SSOT to scaffolds — rejected.** A byte copy of `docs/protected-paths.json` protects workspace files a client project does not have, so most entries are inert and the rest imply a workspace relation the project does not have. It also contradicts the file's own L0-only header, and would need an ADR amendment plus a fleet-parity story for a floor no project asked for.
- **(b) generate a project floor from "the same schema" — rejected.** There is no protected-paths schema to derive from: `docs/workspace-schema.json` has no `protectedPaths` key; the JSON file itself is the SSOT. Generating one therefore means hand-authoring a second floor template, adding a scaffolder hook and an upgrade path, and accepting a self-owned floor that drifts from the root without the root-wins pin that protects `Projects/*`. That is materially more machinery than the ticket, and it weakens the single-source story to buy a default the opt-in file already provides.
- **(c) document the refusal as the contract and make the failure actionable — accepted.** The refusal is already fail-closed and correct; the defect was its silence about *which* shape failed and what to do. The escape is real and already implemented: `--protected-paths <path>` (or authoring `<project>/docs/protected-paths.json`).

The trust argument is the deciding one. A `Projects/*` member is pinned to the root floor by root-wins, so it cannot lower its own gate. A standalone project has no external authority; any floor it carries is self-owned, so the honest posture is an explicit opt-in by the operator, not a seeded file that looks authoritative while the project can edit it.

### Implementation

`scripts/merge-gate.ts` v1.4.0 (`templates/common/scripts/merge-gate.ts` byte-identical). When the config is missing the refusal keeps `protected_path_config_unreadable` and the attempted path, and adds:

- `protected_paths_config_missing_hint:standalone_checkout:no_project_floor`
  (or `fleet_member:workspace_root_ssot_missing` / `explicit_override:file_missing`);
- `protected_paths_config_missing_escape:--protected-paths <path> …`;
- `protected_paths_config_missing_consequence:no merge under the billing wall until a readable protected-path floor is supplied`;
- `protected_paths_config_missing_runbook:` this design and the project `docs/context.md` merge-gate paragraph.

`ProtectedEvaluation.source` carries the resolved shape so the hint is shape-specific. The delivered `templates/common/docs/context.md` paragraph now tells a standalone operator exactly what to do under the wall.

### Tests

- Standalone missing config: refusal names the runbook, `--protected-paths`, and the consequence (unit + CLI).
- `--protected-paths` override succeeds: a standalone checkout with no local file reaches `BILLING_WALL` and exit 0 once an override floor is supplied (CLI).
- Fleet path unchanged: a `Projects/*` member still resolves the root SSOT, root still wins, and a missing root names the workspace-root escape (not the standalone one).
- `protectedConfigMissingDetails` returns nothing for non-missing errors.

## Acceptance Criteria

- [x] `--project Projects/<p>` evaluates the root SSOT instead of refusing on
      config.
- [x] Standalone checkout uses its local file.
- [x] `--protected-paths` override works and fails closed.
- [x] Every refusal names the attempted path.
- [x] Root wins over project-local for `Projects/*`.
- [x] A standalone missing-config refusal names the standalone case, the escape,
      and the consequence (T-20261207-021).
- [x] `--protected-paths` makes a standalone checkout mergeable under the wall.
- [x] `bun test tests/unit/merge-gate.test.ts` green.
- [x] `audit.ts`, `typecheck.ts`, `verify-scripts.ts --verify` green.

## Addendum 2026-12-09 (merge-gate v1.6.0, `T-20261209-014`)

Requirement 4 (root wins for a `Projects/*` member) stands unchanged. Requirement
2 is widened: "standalone" was implemented as "not a literal `Projects/<name>`
directory", which also covers a fleet checkout cloned or worktreed under the
workspace, or one addressed through a symlinked path. For those checkouts the
project-local file is now read when present and the workspace-root
`docs/protected-paths.json` is used as a FALLBACK when it is absent; the gate
refuses only when both are absent, and the refusal names both attempted paths
(`protected_paths_config_attempted:<path>`). A `Projects/*` member still refuses
on a missing root and never falls back to the project copy. Design:
`docs/designs/2026-12-09-merge-gate-root-fallback-design.md`.
