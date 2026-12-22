# Bun 1.5.0 toolchain refresh and workspace dependency update

- **Spec id**: `2026-12-22-bun-1-5-and-package-refresh-design`
- **Date**: 2026-12-22
- **Status**: implemented
- **Scope**: workspace root, `templates/common`, `templates/co-*` package manifests/lockfiles, `services/co-workspace` and `services/skill-graph`, and downstream fleet projects (delivered via `upgrade-project` + project dependency refresh).

## Decision

1. **Bun toolchain pin — 1.4.5 → 1.5.0** (latest release, `bun-v1.5.0`, 2026-12-18):
   - root `toolchain.json`, `templates/common/toolchain.json`, `templates/co-architect/toolchain.json` and each fleet project's `toolchain.json`.
   - `.tool-versions` regenerated with `bun scripts/toolchain-check.ts --sync`.
   - `services/co-workspace/docker/Dockerfile` `ARG BUN_VERSION` synced by the script; `services/skill-graph/docker/Dockerfile` literal base tag updated to `oven/bun:1.5.0`.
   - root README/README_ko Bun row updated 1.4.x → 1.5.x.
   - Fleet `engines.bun` constraints that would reject 1.5.0 are widened (`co-abap` exact 1.4.5 and `co-security` `>=1.4 <1.5` → standard `>=1.0.0` floor).
2. **Dependency refresh** (`bun update` in every tracked package/lock directory):
   - Root: no outdated packages remain.
   - Services: `services/co-workspace` (`@types/bun` 1.5.0, `typescript` 7.1.2); `services/skill-graph` (`jose` 6.3.1).
   - Templates: common lockfile refresh; variant overlays updated (`co-architect` SDK/js-yaml, `co-consult` docx/mdast, `co-deck` puppeteer/playwright/pdf-to-png, `co-design/playground` axe-core/vite 8.4.5, `co-game/projects/*` TypeScript/Vite/Vitest, `co-security/services/assessment-service` @types/bun/typescript, `co-work` lock refresh).
   - Fleet projects: root and nested tracked package directories updated with `bun update` (in-range latest; exact pins updated where same-major).
   - Standalone projects: QuickDL (`@types/node` 26.6.12, `typescript` 7.1.2, `js-yaml` 5.6.1, CI Bun pin 1.5.0) and Humanize (`@types/bun` 1.5.0, `typescript` 7.1.2).

## Verification

- `bun scripts/toolchain-check.ts` — passed (root, `templates/common`, `templates/co-architect`).
- `bun scripts/validate-templates.ts` — 0 errors.
- `bun scripts/audit.ts` — All checks passed.
- `bun outdated` — no outdated packages in updated locations.
- `templates/co-design/playground` — `bun install --frozen-lockfile` + `bun run build` passed.
- QuickDL/Humanize — local audit/test/typecheck green.
- Fleet projects — `upgrade-project` delivery, project audit, and PR sync.
