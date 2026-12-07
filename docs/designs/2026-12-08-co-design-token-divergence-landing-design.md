# co-design token divergence landing (2026-12-08)

- **Spec ID:** `2026-12-08-co-design-token-divergence-landing-design`
- **Status:** Implemented
- **Date:** 2026-12-08
- **Owner:** architect (design) + docs-writer (records)
- **Scope:** `templates/co-design` only. `Projects/co-design` is the source and is not modified.
- **Related:** `docs/designs/2026-12-05-co-design-state-token-backport-design.md` (state-token declarations), `docs/designs/2026-12-08-r4-readiness-conflict-dispositions-design.md` §10 (the R4 ruling this design closes), `templates/co-design/docs/component-primitives.md` (binding contract), `templates/co-design/docs/design/components.registry.yaml`.

## 1. Problem

The 2026-12-08 R4 readiness wave recorded `co-design tokens.json` as `keep-project` and left a follow-up: "the design lane should port the layer" (§10). The template's own component catalog and component registry already describe the project's 2026-11-29 ladder, but `templates/co-design/tokens.json` still carried the pre-ladder component values. The project is the source of truth for those values.

A flat key/value comparison of the two files shows the template already carries every interactive-state declaration the R4 note lists (`button`/`card`/`input` `hover-bg`/`active-bg`/`disabled-bg`, `input.placeholder-fg`, `card.shadow-elevated`, `input.padding-x`/`padding-y`). The remaining divergence is value-only, plus one template-only token.

## 2. Decision

Align the template's component radius and padding values to the project, and keep the template-only `component.input.padding` token. No key is added or removed.

Values ported (project is the source):

| Token | Before (template) | After (project) |
|---|---|---|
| `component.button.radius` | `var(--border-radius-sm)` | `var(--border-radius-md)` |
| `component.button.padding-x` | `var(--spacing-md)` | `var(--spacing-lg)` |
| `component.button.padding-y` | `var(--spacing-sm)` | `var(--spacing-md)` |
| `component.card.radius` | `var(--border-radius-md)` | `var(--border-radius-lg)` |
| `component.card.padding` | `var(--spacing-md)` | `var(--spacing-lg)` |
| `component.input.radius` | `var(--border-radius-sm)` | `var(--border-radius-md)` |
| `component.table.padding` | `var(--spacing-sm)` | `var(--spacing-md)` |
| `component.modal.radius` | `var(--border-radius-md)` | `var(--border-radius-lg)` |
| `component.modal.padding` | `var(--spacing-lg)` | `var(--spacing-xl)` |

`component.input.padding` stays at `var(--spacing-sm)`: the project dropped it in favour of the `padding-x`/`padding-y` split, but the template playground still consumes it (`playground/src/style.css`). Removing it would regress the template's own value.

This reverses the spacing/radii exclusion in the 2026-12-05 design. That design was implemented before the project landed its ladder; the 2026-12-08 R4 ruling names the ladder as part of the layer to port, so this design supersedes that clause.

Result: the template is a strict key-superset of the project (project keys all present, project values on every shared key), with `component.input.padding` as the single template-only addition.

## 3. Version

`tokens.json` carries no inline version. The repo convention records a template asset change in `templates/CHANGELOG.md` under `[Unreleased]`, and the co-design variant version is the versioned identity of the token source. This landing advances `templates/co-design/variant.json` 1.0.0 → 1.0.1 and mirrors it in `docs/templates/VERSION_REGISTRY.json` and the README status badges. `templates/VERSION` is not bumped: template releases are cut separately (T-20261129-010).

## 4. Validation

- The token superset check: 0 project keys missing, 0 shared-key value mismatches, exactly one template-only key (`component.input.padding`).
- `compile-tokens.ts --check` compiles the file to CSS/TypeScript.
- The playground smoke test sees the new values through the existing value-agnostic component assertions.
- `design-lint.ts` component and theme checks.

## 5. Platform impact

| Surface | Impact |
|---|---|
| Claude Code | None — token data only. |
| Antigravity / Gemini | None — token data only. |
| `templates/common` | None — `tokens.json` is variant-owned. |
| Projects | `Projects/co-design` is untouched. Its hash-pinned `keep-project` will no longer diverge on the next template token change for these values. |
