# Design: Validators, Manifest Stamp Invariant, and Changelog Housekeeping Batch

- **Spec ID**: `2026-12-01-validators-manifest-and-changelog-design`
- **Date**: 2026-12-01
- **Author**: Automation Engineer (Nightly STEP F, T-20261201-002/-003/-005/-008/-012)
- **Status**: implemented
- **Related**: `T-20261201-002`, `T-20261201-003`, `T-20261201-005`, `T-20261201-008`, `T-20261201-012`

## 0. Conclusion

Resolves five workspace script, validator, and changelog hygiene findings from the 2026-12-01 nightly review:
1. **`T-20261201-002` (`generate-version-manifest.ts` v1.14.0)**: Export `renderManifest`, `countGeneratedStamps`, and `writeManifest` enforcing a single-stamp post-render invariant on in-place writes and surfacing a loud `[WARN]` in `--check` when on-disk manifests carry duplicate `**Generated**:` lines (e.g. from `.gitattributes` `merge=union` replays during rebases).
2. **`T-20261201-008` (`normalize-registry-provenance.ts` v1.2.0)**: Replace `basename(PROJECT)` variant lookup with `resolveVariantName(PROJECT)` reading `variant.json`'s `name` field with `basename` fallback (checkout-invariant in worktrees and ADR-0107 adoption repos, matching `#2287`).
3. **`T-20261201-012` (`dependency-audit.ts` v1.3.0)**: Fall back to `scripts/package.json` via exported `resolveManifestDir(repoRoot)` when root `package.json` is absent (parity with `contained-run.ts` v1.1.0), running `bun audit --json`, lockfile lookup, `loadPackageJson`, and `matchWaivers` against `manifestDir` while keeping `.github/dependency-waivers.toml` at repo root.
4. **`T-20261201-005` (`lib/skill-graph-compat.ts` v1.3.1)**: Fold lone-CR (`\r`) to `\n` in `frontmatterVersion()` matching `normalizeForHash()`.
5. **`T-20261201-003` (CHANGELOG housekeeping)**: Add `## [Unreleased]` header to root `CHANGELOG.md` (and clean pre-existing 2026-09-16 cross-layer duplicate rows exposed by enabling scanning); merge duplicate `### Changed` blocks inside `templates/CHANGELOG.md` `## [0.31.0] - 2026-11-27`.

## 1. Accessibility & Preview Exemption

Pure CLI scripts, library helpers, and markdown changelog maintenance — no user-facing UI surface; ADR-0065/ADR-0070 are not applicable.

## 2. Verification

- Unit tests: `tests/unit/generate-version-manifest.test.ts`, `tests/unit/normalize-registry-provenance.test.ts`, `tests/unit/dependency-audit.test.ts`, `tests/unit/skill-graph-hash-platform-stability.test.ts`, `tests/unit/registry-version-parity.test.ts`.
- Real scripts-scoped repo check: `bun scripts/dependency-audit.ts` in `Projects/co-safety` audits `scripts/package.json` + `scripts/bun.lock`.
- `changelogGateFindings` returns 0 findings on both root `CHANGELOG.md` and `templates/CHANGELOG.md`.
- L0/L1 byte-identity parity for all 4 mirrored scripts (`generate-version-manifest.ts`, `normalize-registry-provenance.ts`, `dependency-audit.ts`, `lib/skill-graph-compat.ts`) + full `dev-sync.ts` pipeline.
