# co-safety Variant Scripts Registry

> Variant-specific scripts for the Safety OS (co-safety) domain, kept under
> `scripts/co-safety/` per the workspace scripts/<variant> layout convention
> (docs/designs/2026-08-28-skill-hygiene-and-conventions-design.md). Core/common
> scripts (audit.ts, dev-sync.ts, …) live in `scripts/` and mirror
> `templates/common/scripts/`; they are not listed here.

## Registry

| Script | Version | Purpose |
|--------|---------|---------|
| `audit-variant.ts` | 1.3.0 | co-safety variant-specific audit hook (pluggable per workspace policy); v1.3.0: gate 3 validates memory/workflows/ run records against docs/workflow-run-record.schema.md when present — zero records is an explicit "0 workflow runs recorded" INFO, malformed records FAIL naming file + field (U-20261028-016); v1.2.0: gate 0 parses variant.json → skill_manifest.variant_specific (JSON.parse-guarded, derived skills/<name>/SKILL.md path — U-20261028-017) |
| `check-pm-approval.ts` | 1.0.1 | PM approval gate check |
| `domain-config.ts` | 1.5.0 | Domain registry + DEFAULT_MIN_LEGAL_BASIS config |
| `migrate-registry-to-coordinates.ts` | 1.0.2 | Coordinate-registry migration utility |
| `new-domain.ts` | 1.1.3 | Scaffold a domain with explicit flat or nested skill layout (nested default) |
| `risk-register-rollup.ts` | 1.0.2 | Roll up RA instances into facility risk registers |
| `safety-audit.ts` | 4.10.2 | co-safety full compliance audit (legal_basis, schemas, evidence); validates both supported QRM skill layouts |
| `scaffold-industry.ts` | 0.1.2 | Scaffold an industry workflow/skill/evidence set |
| `start-mcp.ts` | 1.0.1 | Start the co-safety MCP servers — v1.0.1: servers list emptied to a documented scaffold extension point (the mcp/ dir ships empty; the previously spawned mcp/kr-safety-regs entry point never shipped) |
| `test-chemical-handling-profile.ts` | 1.0.1 | Chemical handling profile test suite |
| `test-cross-domain-integration.ts` | 1.0.1 | Cross-domain integration test suite |
| `test-domain-scenarios.ts` | 1.1.0 | Domain scenario test suite |
| `test-pharma-general-profile.ts` | 1.0.1 | Pharma general profile test suite |
| `test-runtime-tools.ts` | 1.0.2 | Runtime tools test suite |
| `training-ingest.ts` | 1.0.0 | Training record CSV ingestion → TRAIN-* JSON |

## Internal Libraries (`lib/`)

> Helper modules imported by the scripts above; never run standalone
> (except `plan-parser.ts`, which has a CLI entry point).

| Module | Version | Purpose |
|--------|---------|---------|
| `lib/auto-executor.ts` | 1.0.0 | Auto-mode workflow orchestrator (phase groups, checkpoints, rollback) |
| `lib/checkpoint-manager.ts` | 1.0.0 | Session-only in-memory checkpoint manager |
| `lib/evidence-validator.ts` | 1.0.0 | Evidence record validation (used by safety-audit, risk-register-rollup, training-ingest) |
| `lib/mcp-cache.ts` | 1.0.0 | Caching layer for MCP OpenAPI calls |
| `lib/plan-parser.ts` | 1.0.0 | Markdown plan-file parser (CLI: `bun run plan-parser.ts <plan-file>`) |
| `lib/platform-dispatcher.ts` | 1.0.0 | Cross-platform agent dispatch abstraction |
