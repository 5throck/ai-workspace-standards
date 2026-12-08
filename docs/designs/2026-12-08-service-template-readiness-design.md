# Service-bearing template readiness — co-design and co-game

- **Date**: 2026-12-08
- **Status**: implemented
- **Ticket**: none (task-scoped change; gaps filed as T-20261208-001 and T-20261208-002)
- **Source**: `scripts/validate-variant-readiness.ts` v2.0.3 service-bearing section (S1-S8)
- **Related**: `docs/designs/2026-12-07-stable-operational-readiness-design.md`, ADR-0099

## Problem

`validate-variant-readiness.ts --readiness` flags two stable templates as NOT-READY on the service-bearing section:

| Template | App surface | Failing criteria |
|----------|-------------|------------------|
| co-design | `playground/` Vite app | S2, S5, S6, S7, S8 |
| co-game | `projects/{pacman,bubble-bobble,donkey-kong,portal}` Vite apps | S2, S5, S6, S7, S8 |

S1 (security), S3 (backup/recovery), and S4 (user manual) already pass. R4 (upgrade dry-run) and R5 (delivery parity) also fail, but they are outside the service-bearing section and outside this change.

The templates had no operator runbook, no explicit observability declaration, no accessibility document, and no third-party notice. The shared CI also has no job that builds the apps. This change adds the missing documents, makes the declarations the scanner cannot infer, and files the real gaps as tickets.

## Decision

Add only controls and statements the templates actually support. Do not claim a control the template does not have.

- **S2 CI/CD**: document the real build, test, deploy, and rollback commands. The shared `templates/common` CI does not build `playground/` or `projects/`, so `variant.json.service_declarations.ci_build` records that fact and names a ticket. A deploy and rollback procedure lands in `docs/operations.md`; both apps build to static files, so deploy is static hosting or a local file server.
- **S5 Runbook**: add `docs/operations.md` per template. It covers all seven scanner topics: deploy, credentials/rotation, backup, restore, upgrade, incident/escalation, known limitations. It states the static-app facts (no credentials, no data store, no runtime telemetry) instead of inventing controls.
- **S6 Observability**: declare `service_declarations.observability = "static"`. The runbook defines health as page-load plus a clean console, names the browser console and build output as the log surfaces, and states that no server health endpoint exists.
- **S7 a11y/i18n**: add `docs/accessibility.md` per template. co-design links its existing WCAG 2.1 AA baseline, the `accessibility-audit` skill, axe-core, and the playground marker tests. co-game links the same common skill and states the honest Canvas limit. Both declare an intentional single-language UI posture through `service_declarations.i18n`.
- **S8 Third-party notices**: add `docs/third-party-notices.md` per template, derived from each app's `package.json` and bundled assets. No fonts, images, or audio files are bundled; sprites are code-drawn and audio is synthesized.

### Genuine gaps filed as tickets

Documentation cannot add a CI build job or a Canvas accessibility baseline. One governance ticket per template records those gaps:

- `T-20261208-001` (co-design): CI does not build `playground/`.
- `T-20261208-002` (co-game): CI does not build `projects/`; no automated accessibility baseline covers the Canvas game surfaces.

## Readiness before and after

Measured with `bun scripts/validate-variant-readiness.ts --variant <v> --readiness` on `origin/main` plus this change.

| Template | Before | After | Remaining |
|----------|--------|-------|-----------|
| co-design | PASS 9, FAIL 7, SKIP 3 (S2, S5, S6, S7, S8 FAIL) | PASS 15, FAIL 1, SKIP 3 (S1-S8 all PASS) | R4 upgrade dry-run |
| co-game | PASS 9, FAIL 7, SKIP 3 (S2, S5, S6, S7, S8 FAIL) | PASS 15, FAIL 1, SKIP 3 (S1-S8 all PASS) | R4 upgrade dry-run |

R4 is pre-existing and unrelated to the app surfaces: a stale accepted-keep review on a representative project (`PROJECT_KEEP_STALE`). It needs a separate remediation wave. R5 (delivery parity) failed at the start of this change and was fixed by an unrelated main-branch delivery update merged during the landing, so it no longer appears.

## Files changed

| File | Action | Description |
|------|--------|-------------|
| `templates/co-design/docs/operations.md` | create | Build, test, deploy, rollback, credentials, backup, restore, upgrade, incident, limitations |
| `templates/co-design/docs/accessibility.md` | create | WCAG 2.1 AA baseline, audit procedure, known limits, i18n posture |
| `templates/co-design/docs/third-party-notices.md` | create | Vite and axe-core, no bundled fonts or media |
| `templates/co-design/variant.json` | modify | `service_declarations`: `ci_build`, `observability`, `i18n` |
| `templates/co-design/README.md` / `README_ko.md` | modify | Documentation map rows and playground runbook link |
| `templates/co-game/docs/operations.md` | create | Per-game and portal build, test, deploy, rollback, upgrade, incident |
| `templates/co-game/docs/accessibility.md` | create | Shared audit skill, current coverage, Canvas limits, i18n posture |
| `templates/co-game/docs/third-party-notices.md` | create | Vite, TypeScript, Vitest, no bundled fonts or media |
| `templates/co-game/variant.json` | modify | `service_declarations`: `ci_build`, `observability`, `i18n`, `a11y` |
| `templates/co-game/README.md` / `README_ko.md` | modify | Documentation map rows |
| `tickets/governance/T-20261208-001.yaml` | create | co-design CI app-build gap |
| `tickets/governance/T-20261208-002.yaml` | create | co-game CI app-build and Canvas a11y gaps |

## Amendment (2026-12-08): shared app-build job closes the CI gap

T-20261208-001 and the build half of T-20261208-002 are closed by a **template-owned** job in
`templates/common/.github/workflows/ci.yml`, not by a variant-owned workflow file. The Trade-offs
row below rejected a variant-level `ci.yml` because it duplicates the common workflow and shadows
the delivered one; a shared job avoids both problems:

- One implementation, delivered to every variant and project through the ADR-0094 MERGE pass.
- Both build steps are guarded by `hashFiles` (`playground/package.json` and
  `projects/*/package.json`), so a repository without an app surface skips them and pays only
  checkout plus toolchain — no always-on build tax elsewhere.
- Installs are `bun install --frozen-lockfile`; the playground now ships a `bun.lock`, so the
  install is genuinely frozen rather than freshly resolved. No browser, network service, or
  flaky step is added; the loop runs `bun run build:games` first when an app declares it (the
  portal bundles the three games).
- Local proof: `templates/co-design/playground` (`bun install --frozen-lockfile` then
  `bun run build`) and all four `templates/co-game/projects/*` apps built clean on 2026-12-08.

The Canvas accessibility half was closed separately on 2026-12-08; see
`docs/designs/2026-12-08-co-game-canvas-a11y-baseline-design.md`.

| File | Action | Description |
|------|--------|-------------|
| `templates/common/.github/workflows/ci.yml` | modify | `app-build` template-owned job (`App Build`) |
| `templates/co-design/playground/bun.lock` | create | Frozen install lock for the playground |
| `templates/co-design/variant.json` / `templates/co-game/variant.json` | modify | `service_declarations.ci_build` reflects the shipped job |
| `tests/unit/ci-template-fleet-test-baseline.test.ts` | modify | Pins the `app-build` job shape and guards |

## Trade-offs

| Option | Pro | Con | Decision |
|--------|-----|-----|----------|
| Add a variant CI workflow that builds the apps | Closes S2(a) by measurement | Duplicates the common CI, needs full workflow maintenance, and would shadow the delivered common workflow | Rejected; file a ticket and declare the gap |
| Declare `observability` as a server control | Avoids a declaration | False claim: no server, no health endpoint | Rejected |
| Write one combined runbook for both templates | Less duplication | Different app layouts, commands, and failure modes | Rejected; one runbook per template |
| Claim WCAG conformance for co-game | Passes S7 with a stronger statement | False: Canvas surfaces are not audited | Rejected; document the limit and file a ticket |

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None | N/A - template docs and manifest data only |
| Antigravity (GEMINI.md) | None | N/A - no instruction-file change |
| templates/common | None | N/A - variant-owned docs only; no common file changed |

Both templates keep README/README_ko hash parity. No `CONSTITUTION.md` reference is added to any `templates/**` file.

## Acceptance criteria

- [x] co-design S2, S5, S6, S7, S8 PASS
- [x] co-game S2, S5, S6, S7, S8 PASS
- [x] `docs/operations.md` covers at least 6 of 7 runbook topics and is linked from README
- [x] `variant.json` declarations match the actual app behavior
- [x] `docs/third-party-notices.md` lists only dependencies and assets that exist
- [x] One governance ticket per template records the gaps documentation cannot close
- [x] `bun scripts/audit.ts` passes
- [x] `bun scripts/validate-templates.ts` passes
- [x] `bun scripts/typecheck.ts` passes
