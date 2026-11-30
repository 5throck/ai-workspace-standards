# Design: Toolchain Upgrade Policy & Browser Consolidation Completion

- **Spec ID**: `2026-12-01-toolchain-upgrade-and-browser-consolidation-design`
- **Date**: 2026-12-01
- **Author**: Automation Engineer (Nightly STEP F, T-20261201-006 + T-20261201-007)
- **Status**: implemented
- **Related**: `T-20261201-006`, `T-20261201-007`, ADR-0108, ADR-0109, `docs/designs/2026-11-30-toolchain-version-ssot-design.md`, `docs/designs/2026-11-30-fleet-browser-consolidation-design.md`

## 0. Conclusion

Closes two post-train gaps uncovered in the 2026-12-01 nightly review before the next fleet upgrade wave runs:
1. **Toolchain upgrade safety (`T-20261201-006`)**: Classify `toolchain.json` as `JSON_MERGE` and `.tool-versions` as `REGENERATED` (plus pipeline artifact + post-upgrade `toolchain-check.ts --sync` regeneration in `upgrade-project.ts`), seed `templates/co-architect/toolchain.json` + `.tool-versions` with its `python 3.14` pin, and remove `templates/co-abap`'s redundant byte-identical copies of `templates/common` files. Existing projects carrying per-repo toolchain pins (such as `Projects/co-architect`'s `"python": "3.14"`) survive template upgrades while receiving `bun`/`node` updates.
2. **Browser consolidation completion (`T-20261201-007`)**: Align `templates/co-deck/package.json` from `devDependencies: playwright 1.63.0` to `optionalDependencies: playwright ^1.65.1`, add the Windows `%LOCALAPPDATA%\ms-playwright` default case to `scripts/contained-run.ts` (v1.3.1), scrub ADR-0108 / fleet-browser design-doc Linux wording and machine-local path, and mirror the `PLAYWRIGHT_BROWSERS_PATH=` block into `templates/common/.env.sample`.

## 1. Decisions

### 1.1 `upgrade-policy.ts` v1.59.0 + `upgrade-project.ts` v1.130.0
- `toolchain.json` joins `JSON_MERGE_FILES` (`policy: "JSON_MERGE"`, `pass: TEMPLATE_TREE_SYNC_PASS`): deep-merge delivers template `bun`/`node` updates while preserving project-only keys (`python`).
- `.tool-versions` joins `REGENERATED_FILES` (`policy: "REGENERATED"`, `pass: "(regenerated in place)"`) and `PIPELINE_ARTIFACT_PATHS`: `TEMPLATE TREE SYNC` never overwrites the generated shim, and `upgrade-project.ts` regenerates `.tool-versions` post-upgrade via `bun scripts/toolchain-check.ts --sync --root <projectDir>` whenever `toolchain.json` is present.
- `templates/co-architect/` carries variant-specific `toolchain.json` and `.tool-versions` (`bun 1.4.5`, `node 26`, `python 3.14`).
- `templates/co-abap/toolchain.json` and `templates/co-abap/.tool-versions` (byte-identical duplicates of `templates/common`) are removed.

### 1.2 Browser Consolidation Completion
- `templates/co-deck/package.json` replaces `devDependencies.playwright: "1.63.0"` with `optionalDependencies.playwright: "^1.65.1"` (one-version guarantee across fresh scaffolds and `Projects/co-deck`).
- `scripts/contained-run.ts` v1.3.1 exports `defaultPlaywrightBrowsersPath(platform, home, localAppData)` adding `win32` (`%LOCALAPPDATA%\ms-playwright`, falling back to `~/AppData/Local/ms-playwright`) alongside `darwin` and `linux`.
- `docs/adr/0108-fleet-browser-store-standardization.md` and `docs/designs/2026-11-30-fleet-browser-consolidation-design.md` align Linux shell wording to `~/.profile` (primary) and replace the machine-local macOS path with `$HOME/Library/Caches/ms-playwright`.
- `templates/common/.env.sample` mirrors the `PLAYWRIGHT_BROWSERS_PATH=` documentation block from root `.env.sample`.

## 2. Accessibility & Preview Exemption

Pure backend/CLI tooling and template metadata maintenance — no user-facing UI or visual layout surface; WCAG/preview verification per ADR-0065/ADR-0070 is not applicable.

## 3. Verification

- Unit tests: `tests/unit/toolchain-upgrade-policy.test.ts`, `tests/unit/ci-template-bun-pin.test.ts`, `tests/unit/contained-run-env.test.ts`, `tests/unit/upgrade-policy.test.ts`, `tests/unit/upgrade-delivered-diff.test.ts`, `tests/unit/upgrade-tree-sync.test.ts`.
- Template and coverage validation: `bun scripts/check-upgrade-coverage.ts`, `bun scripts/validate-templates.ts`, `bun scripts/toolchain-check.ts`, `bun scripts/audit.ts`, and `dev-sync.ts` full pipeline.
