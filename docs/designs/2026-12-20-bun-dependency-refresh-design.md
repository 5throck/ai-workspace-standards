# Bun dependency refresh

- Status: implemented
- Date: 2026-12-20

## Scope

Update the existing workspace dependency changes for Bun types, TypeScript, js-yaml and Playwright. Synchronize shared dependencies and the lockfile in the common template.

## Verification

Install with the frozen lockfile, audit dependencies, run the TypeScript and Biome checks, validate templates, and run the unit tests. The sync pipeline runs the workspace audit before publishing.
