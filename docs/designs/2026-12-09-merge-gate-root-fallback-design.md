# Merge-Gate Protected-Path Root Fallback for Non-`Projects/*` Fleet Checkouts

- **Spec ID:** `2026-12-09-merge-gate-root-fallback-design`
- **Status:** Implemented
- **Date:** 2026-12-09
- **Scope:** `scripts/merge-gate.ts` (v1.6.0, delivered L0+L1), `templates/common/scripts/merge-gate.ts`, `tests/unit/merge-gate.test.ts`, `scripts/SCRIPTS.md` + `templates/common/scripts/SCRIPTS.md`; no change to `docs/protected-paths.json`
- **Related:** `T-20261209-014`; `T-20261207-011` / `T-20261207-021`; `docs/designs/2026-12-07-merge-gate-fleet-config-design.md` (v1.2.0 root-wins rule and standalone ruling); ADR-0105 Decision 2

## Problem

`merge-gate.ts` v1.2.0 resolves the protected-path floor by shape: a checkout
that is a literal `<workspace-root>/Projects/<name>` directory reads the
workspace-root SSOT (`source: root`); every other checkout reads
`<project>/docs/protected-paths.json` (`source: project`). That file is L0-only
and is never delivered to a fleet checkout.

The second shape is not only the documented standalone checkout. A fleet project
can be reached as a separate clone or worktree under the workspace, or through a
`Projects` path spelled via a symlink, in which case `isProjectsMember()` is
false even though `detectWorkspaceRoot()` still finds the workspace root above
the checkout. The window is left open above the checkout and the gate then
refuses every PR with `protected_paths_config_missing:<project>/docs/protected-paths.json`
although `docs/protected-paths.json` is present at the root. Measured on
2026-12-09 on fleet-project PRs.

Observed failure shape: the refusal named the PROJECT file while a workspace
root was detectable, which is only reachable from the non-member branch.

## Requirements

1. When the project-local file is ABSENT and a workspace root is detectable
   above the checkout, the resolver MUST fall back to the workspace-root
   `docs/protected-paths.json`.
2. The gate MUST refuse only when BOTH files are absent, and that refusal MUST
   name both attempted paths.
3. An existing readable project-local file MUST keep precedence in the
   non-member shape (it is the floor that shape has always read).
4. A `Projects/*` member MUST keep the v1.2.0 root-wins rule unchanged: the root
   file is the single SSOT and wins over any project-local copy.
5. An unreadable, invalid or negation-carrying project file MUST still refuse. A
   broken local floor is a defect, not an absence, and must never silently yield
   to the root file.
6. A truly standalone checkout (no workspace marker anywhere above it) MUST keep
   the documented v1.4.0 refusal and the `--protected-paths <path>` escape.
7. No verdict arm, carve-out rule, exit-code contract or environment-variable
   skip path changes.

## Resolution Rule (v1.6.0)

```
resolveProtectedPathsConfig(projectDir, { override?, workspaceRoot? }):
  override supplied                          -> read it            (source: override)
  root = workspaceRoot ?? detectWorkspaceRoot(projectDir)
  project is <root>/Projects/<name>          -> read <root>/docs/protected-paths.json
                                                                   (source: root; ROOT WINS)
  else:
     project file readable                   -> read it            (source: project)
     project file present but unreadable     -> REFUSE              (source: project)
     project file absent, root == project    -> REFUSE standalone   (source: project)
     project file absent, root file readable -> read <root>/...     (source: root)
     project file absent, root file absent   -> REFUSE, both paths named
```

`ProtectedPathsResolution.attempted` carries every file the resolver tried. The
CLI threads it into `ProtectedEvaluation.configAttempted`, and
`evaluateProtectedPaths` emits one `protected_paths_config_attempted:<path>`
detail line per attempt, so a both-absent refusal names both paths instead of
only the primary one.

## Fail-Closed Details

Unchanged vocabulary, plus one additive detail:

- `protected_paths_config_missing:<file>` (primary attempted path)
- `protected_paths_config_unreadable:<file>:<parser message>`
- `protected_paths_config_invalid:<file>:protectedPaths`
- `protected_paths_config_unsupported:<file>:negation`
- NEW detail line `protected_paths_config_attempted:<path>` (one per attempted file)

When both files are absent the error string joins both typed reasons
(`<project reason>|<root reason>`), and the refusal keeps `source: project` so
the existing standalone hint and the `--protected-paths <path>` escape remain in
the detail.

## Rationale for Precedence

The brief for this fix states the project file takes precedence. That holds in
the non-member shape, where the project file has always been the floor. It does
NOT extend to a `Projects/*` member: v1.2.0's root-wins rule exists so a project
checkout cannot lower the workspace floor for its own merge, and that security
property is preserved verbatim. Scoping the new precedence to the shape that was
previously refused keeps both rules true without weakening either.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — script CLI only | — |
| Antigravity (GEMINI.md) | None — no platform instruction change | — |
| templates/common | Required — L0+L1 script is delivered byte-identical | `templates/common/scripts/merge-gate.ts`, `templates/common/scripts/SCRIPTS.md` |

## Tests

`tests/unit/merge-gate.test.ts` v1.6.0 cases:

- (f) checkout with no project floor → root SSOT used, no
  `protected_path_config_unreadable`, and a root-protected glob still refuses.
- (g) both absent → refuses, error names both paths, both
  `protected_paths_config_attempted:` details present.
- (h) project-local floor present → source `project`, project globs enforced.
- (i) unreadable project-local floor → refuses, no silent fallback.
- (j) truly standalone checkout → unchanged refusal, `attempted` carries only
  the project path.

The v1.2.0/v1.4.0 resolution cases (a)-(e) and the `Projects/*` never-falls-back
case stay green unchanged: 84 pass in the file.
