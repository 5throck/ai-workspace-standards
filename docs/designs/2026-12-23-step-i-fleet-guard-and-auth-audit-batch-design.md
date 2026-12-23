# Ticket batch: STEP I conflict adjudication, fleet auto-merge guard delivery, co-design keep re-review, auth-audit learning promotion

- **Spec id**: `2026-12-23-step-i-fleet-guard-and-auth-audit-batch-design`
- **Date**: 2026-12-23
- **Status**: implemented
- **Tickets**: T-20261222-009, T-20261223-001, T-20261223-002, T-20261223-003, T-20261223-004
- **Scope**: `templates/common` (ci.yml, auto-merge.yml delivery), `scripts/lib/auth.ts` (+ L1 twin), `docs/guides/auth-audit-patterns.md`, fleet project upgrades (co-newbiz, co-design, and all fleet members for the auto-merge guard).

## Decisions

1. **T-20261222-009 — co-newbiz STEP I delivery conflicts.**
   - `.github/workflows/ci.yml` (MARKER_LOSS, U-20261211-001): port the conditional
     `Install web dependencies for variant audit` step into
     `templates/common/.github/workflows/ci.yml` (runs only when
     `app/web-next/bun.lock` exists). co-newbiz retires the LOCAL-PATCH marker
     once the template carries the step.
   - `scripts/lib/auth.ts` (equal-version drift): promote the project-side
     `export const PBKDF2_ITERATIONS` to L0+L1 and bump the template script
     version 1.0.0 → 1.1.0; SCRIPTS.md rows updated. co-newbiz receives 1.1.0
     through template sync (no project-side fork).
   - `scripts/lib/ssrf.ts` (equal-version drift): the project-side
     training-profile guard (`assertIntegrationAllowed()` calls in `safeFetch` /
     `fetchPinned`) is a deliberate project security control and cannot be
     adopted template-side (it imports project-only `db/lib/deployment-profile.ts`).
     Keep it as a registered project-side LOCAL-PATCH on the rebased template
     1.3.0 body, with a project version bump to 1.3.1 (PROJECT_AHEAD) and a
     `LOCAL-PATCH(upstream-request: pending)` marker recorded in the project task
     log per ADR-0097 (upstream request: generic preflight-guard hook in
     `scripts/lib/ssrf.ts`).
2. **T-20261223-004 — fleet auto-merge guard delivery.** The template
   `.github/workflows/auto-merge.yml` already fails closed for fleet checkouts
   (root commits `561ee96c7` / `1df62c5ea`: the protected-path SSOT is L0-only,
   so every fleet PR is left for human merge). Deliver the current template to
   all 16 fleet members via `upgrade-project`, creating/merging the upgrade PRs
   and verifying each project receives the fail-closed guard.
3. **T-20261223-003 — co-design stale keep-project reviews.** Revoke the now
   byte-equal `playground/package.json` keep (`--revoke-keep`), re-review the
   `playground/bun.lock` accepted divergence against the current template tuple
   (`--disposition keep-project=playground/bun.lock --keep-review …`), then run
   the co-design upgrade delivery.
4. **T-20261223-002 — auth audit learning promotion.** Publish
   `docs/guides/auth-audit-patterns.md` distilling co-newbiz #1317
   (`ac95e94cc3`): additive audit-origin columns, bounded deduped refusal
   auditing, pre-auth `(anonymous)` actor attribution, and trusted-IP rules.
5. **T-20261223-001 — prompt-integrity drift.** Verified remediation:
   `bun scripts/verify-prompt-integrity.ts --exec-closure` reports `1/1 match`
   with Orca `workspaceMode new_per_run`; the alert came from the halted 03:03
   attempt (report `docs/reports/2026-12-23-project-review-daily.md`). Close the
   ticket with command output.

## Verification

- `bun test tests/unit/ssrf-safe-fetch.test.ts`, `bun scripts/audit.ts`,
  `bun scripts/validate-templates.ts`.
- co-newbiz: `upgrade-project --dry-run` reports 0 ERROR (auth.ts UPDATE,
  ci.yml in sync, ssrf.ts PENDING BACKPORT project-ahead only);
  `verify-delivered-versions` incomplete-delivery conflicts cleared.
- co-design: `upgrade-project --dry-run` exits 0 with
  `playground/bun.lock` keep re-accepted and `playground/package.json` keep
  revoked; upgrade PR lands the template delivery.
- Fleet: every fleet project's `.github/workflows/auto-merge.yml` matches the
  fail-closed template guard (content hash comparison) after the upgrade wave.
