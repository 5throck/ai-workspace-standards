# Upgrade Delivery Placeholder Render

- **Status**: proposed
- **Date**: 2026-12-25
- **Scope**: `scripts/upgrade-project.ts` and one regression test.

## Context

`new-project.ts` runs `helpers/substitute-placeholders.ts` over a scaffolded project.
`upgrade-project.ts` copied template files raw, apart from the project name in
`agents/` and `docs/context.md`. An upgrade of a fresh scaffold therefore put
`<variant>` tokens back into files such as `agents/pm.md` and
`docs/procedure-schema-spec.md`.

## Decisions

1. **One map.** The engine renders with `applySubstitutions`, the function the scaffold uses.
2. **Render at resolution.** A template file that holds tokens is rendered to a temporary
   copy when the engine resolves it (`resolveTemplate`, the tree-sync loop, the skill
   trees, the common side of the managed-block merge). Drift compares, writes and
   delivery baselines then use the same bytes. A rewrite after delivery was rejected:
   every later run would read the rendered files as drifted.
3. **Known values only.** Project name and variant are rendered. Description,
   characteristics and country are not known at upgrade time and stay as written.
4. **`extends:` stubs.** Relative `extends:` paths resolve from the original template path.

`.ts` files are not rendered, as at scaffold time.

## Verification

`tests/unit/upgrade-project-placeholder-render.test.ts`, and an upgrade of a fresh
`co-develop` scaffold.
