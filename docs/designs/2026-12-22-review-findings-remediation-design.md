# 2026-12-22 Review Findings Remediation

- **Status**: implemented
- **Date**: 2026-12-22
- **Scope**: Remediation of the eight review findings filed by `unified-2026-12-22` (`T-20261222-001`..`T-20261222-008`) across the skill-graph dashboard scripts/service, co-consult template records, spec headers, script lifecycle records, and README_es footer.
- **Related**: `docs/reports/2026-12-22-project-review-daily.md`, `tickets/governance/T-20261222-*.yaml`.

## Context

The 2026-12-22 03:00 KST batch runner's scoped root review reported one High and seven
Moderate/Low findings, filed as `T-20261222-001`..`T-20261222-008`. This change set lands
the code, template, documentation, and record fixes with regression tests; the tickets are
resolved with evidence in the same change set.

## Decisions and changes

- **T-20261222-001 (High)** — `scripts/skill-graph-dashboard-server.ts` v1.1.0: propagate
  `serverMain()`'s non-zero return code (`2` refused non-loopback bind, `1` initial snapshot
  failure, `3` `EADDRINUSE`) so failed startup exits non-zero; the `0` path stays alive
  under `Bun.serve`. Regression test spawns the server with `--host 0.0.0.0` and asserts
  exit code `2`.
- **T-20261222-002 (Moderate security)** — `/api/source` derives the extension allowlist
  check from the resolved realpath target (`realRel`), refusing a symlink whose allowed
  name points at a disallowed extension. Internal symlinks to allowed source files remain
  readable (pinned by the existing test); a new POSIX test covers the symlink bypass.
- **T-20261222-003 (Moderate)** — `scripts/lib/skill-graph-dashboard-models.ts` v1.0.1:
  `declared_consumer` relations report `missing-checkout` for `missing`, `invalid`, and
  `unconfigured` project projections instead of false `evidenced`; new unit test covers
  missing and invalid projections.
- **T-20261222-004 (Moderate)** — `services/skill-graph` aligned with workspace-service
  layout and readiness: Dockerfile moved to `docker/Dockerfile` and compose updated;
  gateway sources moved under `src/` with structured JSON logging (`src/logging.ts`),
  static `/healthz` liveness (`src/health.ts` + `src/migrations.ts` schema version);
  added `.env.sample`, `README.md`, `AGENTS.md`, `docs/user-guide.md`,
  `docs/operator-runbook.md`, and `readiness-declarations.json`. Validator result:
  8/8 PASS (READY).
- **T-20261222-005 (Moderate template)** — co-consult: context doc corrected to state that
  `.claude/settings.json` allows `WebSearch(*)` only (per security design U-004, WebFetch
  is not pre-approved); phantom `web-search.test.ts` registry row removed from
  `scripts/co-consult/SCRIPTS.md` and the test moved to the sub-registry-governed
  `scripts/co-consult/tests/web-search.test.ts` (delivery-riding R2); `generate-skill-lifecycle-records.ts` v1.5.2 preserves
  the existing generated record's `Created`/Phase History date across regeneration and the
  three overwritten records restored to their original Created dates (2026-12-02,
  2026-10-08, 2026-11-06). L0+L1 generator mirror updated byte-identically.
- **T-20261222-006 (Moderate docs)** — five design docs normalized to the parseable
  `- **Status**: implemented` header form; `2026-10-03-coworkspace-cli-refresh-design.md`
  reconciled to implemented (matching `docs/specs/registry.json`).
- **T-20261222-007 (Moderate lifecycle)** — dev-sync lifecycle record corrected to the real
  `v1.67.3 → v1.67.5` transition; generator lifecycle record updated to v1.5.2 with the
  missing v1.5.1 row and v1.5.2 row; `audit.ts` 2.82.0 row documents
  `detectAuditHomoglyphs`; SCRIPTS.md rows for the five Biome-formatting bumps
  (`platform-skeleton-merge.ts` 1.2.2, `upgrade-policy.ts` 1.68.1, `delivery-riding.ts`
  1.0.1, `scaffold-markers.ts` 1.11.1, `variant-overlay-guard.ts` 1.0.1) carry matching
  change notes; L1 SCRIPTS mirror regenerated.
- **T-20261222-008 (Low docs)** — `README_es.md` footer updated to 2026-12-20 matching the
  other READMEs after the optional usage statistics section update.

## Verification
- `bun test tests/unit/skill-graph-dashboard-server.test.ts tests/unit/skill-graph-dashboard-models.test.ts`
- `bun test tests/unit/generate-skill-lifecycle-records.test.ts`
- `bun test ./services/skill-graph/server.test.ts`
- `bun scripts/validate-variant-readiness.ts --workspace-service skill-graph --json` → READY 8/8
- `bun scripts/generate-skill-lifecycle-records.ts --check` → all generated records reproduce byte for byte
- `bun scripts/audit.ts`, `bun scripts/validate-templates.ts`, `bun scripts/verify-scripts.ts --verify`

## Risks / out of scope
- Operational follow-ups from the daily report (missed 2026-12-21 night, STEP I ledger-v2
  gate fail-closed, carryover backlog, held fleet PRs co-newbiz #1317/#1318) are not code
  defects of this change set and remain recorded in the daily report handoff.
