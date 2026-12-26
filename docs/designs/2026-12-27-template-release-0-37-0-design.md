# Template release 0.37.0

- **Spec id**: `2026-12-27-template-release-0-37-0-design`
- **Date**: 2026-12-27
- **Status**: implemented
- **Scope**: `templates/VERSION`, `templates/CHANGELOG.md`, `templates/README.md`, `templates/README_ko.md`, post-merge git tag `template-v0.37.0`.

## Context

`template-v0.36.0` was tagged 2026-12-23. Since then the template tree gained the co-newbiz
variant, the common `org-readiness-assessment` skill, the README disclaimer notice and a set of
fixes. The two stale auto-release pull requests for 0.37.0 predate part of this window.

## Decision

1. Cut the release with `release-template.ts --version 0.37.0 --no-tag` from current main.
2. Update the template README version badge.
3. Land the release pull request through dev-sync; after merge, publish the tag with
   `bun scripts/tag-template.ts --fail-on-push-error`.

## Verification

- `bun scripts/validate-templates.ts` and `bun scripts/verify-scripts.ts --verify` pass.
- `bun scripts/audit.ts` passes after the tag is published.
