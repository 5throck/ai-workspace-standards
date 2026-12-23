# SCRIPTS.md — co-develop Variant Scripts

> Lifecycle registry for co-develop variant-delivered scripts under `scripts/`.
> These scripts are co-develop only; they do NOT appear in the L1 common `scripts/SCRIPTS.md`.
> Executed via Bun per ADR-0036. Runtime dependencies are declared in the variant's
> root `package.json` — run `bun install` at project root before first use.

---

## Registry

| script | version | status | description | cli-usage |
|--------|---------|--------|-------------|-----------|
| `audit-variant.ts` | 1.0.2 | active | co-develop pluggable variant audit hook probed by core `audit.ts` §27: FAILs on machine-local absolute paths in tracked code/config (graft upkeep guard) and WARNs on a missing untracked `graft.local.json`; section 3 spawns `validate-ci-bun-pins.ts` | `bun scripts/audit-variant.ts` (spawned by `bun scripts/audit.ts`) |
| `validate-ci-bun-pins.ts` | 1.1.1 | active | Fail-closed CI bun pin guard: under `lockfileVersion >= 2`, every non-comment `bun-version:` pin in `.github/workflows/*.yml` must resolve to bun >= 1.4; accepts the ADR-0109 `toolchain.json` SSOT expression and fails closed when the pin is missing or below the floor | `bun scripts/validate-ci-bun-pins.ts` |

---

## Design Note

These scripts deliver to the project root `scripts/` directory through the variant scripts lane
(templates/co-develop/scripts/ → project scripts/) per ADR-0033.

**Governance chain:**
- `templates/co-develop/scripts/co-develop/SCRIPTS.md` registers each variant-delivered script row
- `bun scripts/validate-templates.ts` checks script registry layout and coverage
- `bun scripts/lifecycle-sync-audit.ts` Check V verifies `@version` consistency

**Reference:** ADR-0033 · ADR-0090 · Script Lifecycle §6.5

*Last Updated: 2026-12-23 — `audit-variant.ts` 1.0.0 → 1.0.1 (anchors cwd to the project/template root so the audit.ts section-28 sweep from the workspace root scans the variant tree).*
