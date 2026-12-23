# Template release 0.36.0 (2026-12-18 → 2026-12-23 window)

- **Spec id**: `2026-12-23-template-release-0-36-0-design`
- **Date**: 2026-12-23
- **Status**: implemented
- **Scope**: `templates/VERSION`, `templates/CHANGELOG.md`, `templates/README.md`, `templates/README_ko.md`, post-merge git tag `template-v0.36.0`.

## Context

`template-v0.35.1` was tagged 2026-12-18. Since then 182 delivered template paths changed
(A 34 / M 148 / D 0 / R 0) without a release bump, and `bun scripts/audit.ts` reported
`Template release stale: template-v0.35.1 is published but 183 file(s) under templates/ changed since the tag`.
`bun scripts/auto-release-template.ts --plan` classified the accumulated diff as **MINOR** →
next version `0.36.0`.

## Decision

1. Run `bun scripts/auto-release-template.ts --release` on the clean main tree: it inserts the
   auto-release provenance line into `templates/CHANGELOG.md`, moves the full `[Unreleased]`
   block into `## [0.36.0] - 2026-12-23`, and bumps `templates/VERSION` 0.35.1 → 0.36.0 via
   `release-template.ts --bump minor --no-tag`.
2. Enrich the `[0.36.0]` section with the window summary bullets (2026-12-21/22/23): Bun 1.5.0
   toolchain and package refresh, Claude 5.6 model tiers, scaffold variant.json/common-agent
   invariants, co-consult skills + web-search backport, co-security ARTEX v0.7.2 starter,
   co-design playground Vite floor, ssrf v1.3.0 scoped IPv6 filter, auth v1.1.0 exported
   PBKDF2_ITERATIONS, ci.yml web-deps audit step, cursor-aware Trail hook, and the fail-closed
   fleet auto-merge guard.
3. Update the template README version badge (`0.33.1` → `0.36.0`).
4. Land the release PR through dev-sync; after merge, publish the tag with
   `bun scripts/tag-template.ts --fail-on-push-error`.

## Verification

- `bun scripts/auto-release-template.ts --release` — `templates/VERSION` 0.36.0, `[0.36.0]` cut.
- `bun scripts/tag-template.ts --fail-on-push-error` post-merge — publishes `template-v0.36.0`.
- `bun scripts/audit.ts` — template version tag check passes once the tag is published
  (`Template version tag: template-v0.36.0 published and current`).
- `bun scripts/validate-templates.ts` — pass.
