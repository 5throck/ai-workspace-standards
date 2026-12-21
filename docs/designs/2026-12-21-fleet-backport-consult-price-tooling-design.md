---
status: implemented
---

# Fleet backport — co-consult research skills, co-price ADR amendments, workflow pin

- **Status**: implemented
- **Date**: 2026-12-21
- **Spec id**: `2026-12-21-fleet-backport-consult-price-tooling-design`
- **Scope**: Fleet backport/commonization pass over the 16 `Projects/co-*` members; promotions to `templates/co-consult`, `templates/co-price`, and `templates/common`; verdicts for all pending-backport/parity candidates.
- **Related**: `skills/fleet-backport-commonization/SKILL.md`, `docs/designs/2026-12-16-fleet-assets-backport-design.md`, `docs/designs/2026-12-18-market-analysis-evidence-workflow-design.md`, `docs/designs/2026-12-18-web-search-fallback-design.md`

## Context

A fleet-wide inventory (`fleet-list.ts`, `backport-parity.ts`, `backport-diff.ts`, `upgrade-project --dry-run`) found a small set of project-side improvements that had landed after the last template upgrade and were still absent from the delivery templates. The rest of the candidate rows were engagement/project-owned content, stale project copies already superseded by newer template content, or variant-template overrides already in sync.

## Decisions

### Promoted to L2 `templates/co-consult`

- **Skills** `company-intelligence`, `competitive-intelligence`, `industry-research-pack` (project v1.1.1) — the evidence-based market analysis workflow added in co-consult commits `e7bb888` and `9d248ea` (search-engine evidence acquisition, considered-source ledger, publisher-series conflict/coverage, regional sizing, supporting-source comparability, confidence/limitation registers). Promoted `SKILL.md` files; curated `skills/SKILLS.md` versions/last_reviewed updated; generated lifecycle records refreshed. These were the 3 `PROJECT_AHEAD` rows reported by `upgrade-project --dry-run`.
- **Script** `scripts/co-consult/web-search.ts` v1.0.1 (provider-chain fallback: Tavily → Brave → Serper → DuckDuckGo → Google News RSS → Bing HTML; v1.0.1 decodes HTML entities in a single pass so the CodeQL double-escaping alert stays clean) and its unit test `scripts/co-consult/tests/web-search.test.ts` (includes a single-pass decoding pin); rows added to `templates/co-consult/scripts/co-consult/SCRIPTS.md`.
- **Docs/config**: `docs/co-consult.context.md` gains the web-search tool rows and search-engine status note (version 2.15; the rest of the project's context drift is stale relative to newer template text and is not copied); `templates/co-consult/.env.sample` promotes the project copy (optional `TAVILY_API_KEY` / `BRAVE_SEARCH_API_KEY` / `SERPER_API_KEY` / `WEB_SEARCH_DDG_ENABLED` keys, so `upgrade-project` reports it in sync); `variant.json` `script_manifest.local` registers `web-search`; platform mirrors synced via `sync-skills.ts --dir templates/co-consult`; `docs/skill-graph.json` regenerated via `generate-skill-graph.ts --scope co-consult`; root `skills/SKILLS.md` Variant-Exclusive rows and root `docs/skill-graph.*` refreshed.

### Promoted to L2 `templates/co-price`

- **ADRs** `docs/adr/0002-scenario-b-conversion-markers.md` and `docs/adr/0003-onrails-multiprovider-copilot.md` — the project's 2026-09/12 amendments (root `template-version.txt` marker path; flat `CO_PRICE_LLM_*` env surface; route-level critic gate closure) brought the template copies to current-state accuracy.
- **`docs/countries/ACTIVE.md`** heading restored to match the project copy.

### Promoted to L1 `templates/common`

- **`.github/workflows/ci.yml`** — `actions/setup-node` pin advanced from `49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0` to `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0`, convergent across co-export PR #112 and co-security PR #318.
- **`templates/co-abap/.github/workflows/ci.yml`** — the two copied `unit-tests` / `unit-tests-os` job bodies carry the same `actions/setup-node` pin; advanced in lockstep so the byte-identical overlay test (`tests/unit/ci-template-fleet-test-baseline.test.ts`) stays green.

### Kept in project / deferred (not backported)

- **co-abap** `scripts/dispatch.ts` (1.3.0 local fork) and `scripts/dispatch-parallel.ts` (2.4.1) — `U-20261209-002` resolved `rejected` (duplicate of T-20261207-019 generic-fan-out ruling): keep project-owned.
- **co-newbiz** `scripts/lib/ssrf.ts` (project deployment-profile guard importing `db/lib/deployment-profile.ts`), `skills/meeting-facilitation/SKILL.md` (stale local patch for resolved U-20261121-001), project context/docs/designs/app code — project/engagement-owned; co-newbiz is on an active feature branch and is not touched by this pass.
- **co-price** `skills/copilot-onrails-audit/SKILL.md` — currently listed in `planned_v10_1` and tied to project-only `src/lib/ai/**` / tests; deferred until the co-price app surface is part of the variant delivery.
- **co-learning** product-stream agents (`architect`, `code-writer`, `security-monitor`, `test-runner`) and README/rename docs — project-local product implementation/stale fork; no template counterpart exists; deferred.
- **co-security** `docs/decisions/DEC-20261221-01/02`, backup script and assessment-service app changes — project-owned service implementation; template starter portions already mirrored by #2686.
- **co-export** `package.json` name `co-exprt` and older dependency pins — project drift (template already newer); only the setup-node workflow pin was promoted.
- **co-design** `design-foundation` owner/last_reviewed metadata, **co-consult/co-deck** agent READMEs, all `agents/pm.md` full-body project copies, declared `agents/i18n-specialist.md` forks — project stale/declared forks; template copies remain canonical.
- **co-design/co-work** `upgrade-project` dry-run `PROJECT_AHEAD` rows for `token-usage-lint`, `ui-ux-design-intelligence`, `i18n-layout` are already matched by the variant-template overrides (zero diff with `templates/co-<v>/skills/...`); no action.
- **co-price** `i18n-audit` `"2.1.0"` vs `2.1.0` YAML quoting — semantically identical; keep template style. (The dry-run `PROJECT_AHEAD 2.1.0 vs template 1.0.2` row comes from the common-skills pass comparing the project's variant override against `templates/common/skills/i18n-audit` 1.0.2; the variant pass reports it OK at 2.1.0.)
- **Generated/surface rows** (`docs/skill-graph.*`, `docs/specs/registry.json`, `CHANGELOG.md`, `.claude/last-upgrade-*`, `docs/VERSION_MANIFEST.md`) — regenerated/generated surfaces; never hand-copied.

## Verification

- `bun test ./templates/co-consult/scripts/co-consult/tests/web-search.test.ts`
- `bun scripts/generate-skill-lifecycle-records.ts --check`
- `bun scripts/generate-skill-graph.ts --scope co-consult` (deterministic)
- `bun scripts/validate-templates.ts`, `bun scripts/lifecycle-sync-audit.ts`, `bun scripts/audit.ts`
- `bun scripts/upgrade-project.ts Projects/co-consult --variant co-consult --dry-run --prune-removed --yes` → the 3 skill `PROJECT_AHEAD` rows clear and the `.env.sample [CONFLICT]` row clears (exit 0).
- `bun scripts/backport-parity.ts --json` → co-consult project-ahead rows cleared; co-price doc divergences cleared (only the co-abap `dispatch*.ts` verdict rows remain project-ahead fleet-wide).
- `bun scripts/verify-skill-graph.ts`, `bun scripts/verify-scripts.ts --verify` → pass. `upgrade-project` co-price dry-run still lists the documented `i18n-audit` common-pass false positive (exit 0).
