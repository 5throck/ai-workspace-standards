# SCRIPTS.md - co-newbiz Variant Scripts

> Registry for the variant scripts in `scripts/co-newbiz/`. They do not appear in the common `scripts/SCRIPTS.md`.
> Run them with Bun. The database and analysis scripts need the app dependencies (`bun install` at the project root and in `app/web-next`).
> These scripts are copied when the project is created. An upgrade does not change them.

---

## Registry

| script | version | status | description | cli-usage |
|--------|---------|--------|-------------|-----------|
| `adr-new.ts` | 1.0.0 | active | adr:new — scaffold docs/adr/NNNN-<slug>.md with the workspace ADR format (design §4-8 CLI catalog; ADR authoring support). | `bun scripts/co-newbiz/adr-new.ts` |
| `align-existing-projects.ts` | 1.1.1 | active | Present only on deterministic findings: the write to perform. | `bun scripts/co-newbiz/align-existing-projects.ts` |
| `assume.ts` | 1.0.0 | active | assume — register an assumption row (design v1.0 §4-8, FR-DATA-07). | `bun scripts/co-newbiz/assume.ts` |
| `audit-variant.ts` | 1.15.0 | active | See the file header | `bun scripts/co-newbiz/audit-variant.ts` |
| `backfill-brownfield-financial-criteria.ts` | 1.0.0 | active | One-off backfill — reduces the built-in S7 financial evaluation criteria from five items (`매출 성장률/영업이익률/순이익률/부채비율/영업 부문`) to three (`매출액/영업이익/부채 규모·5개년 추이`). Already-seeded opportunities do not pick up the new labels automatically (listOrSeedCriteria seeds lazily, once), so this script aligns them. | `bun scripts/co-newbiz/backfill-brownfield-financial-criteria.ts` |
| `backfill-capability-gap.ts` | 1.1.1 | active | ADR-0136 one-off backfill — merges the required-capability rows of greenfield_assessment.capability_gaps_json into opportunity.capability_gap_json (the S3 register). If a row with the same capability text (case-insensitive, trimmed) already exists in S3... | `bun scripts/co-newbiz/backfill-capability-gap.ts` |
| `backfill-external-cagr-null.ts` | 1.0.0 | active | One-time cleanup of the legacy "0 means not stated" CAGR sentinel on market_external_reference (design 2026-12-15-s1-external-cagr-null-precision-design D-4, ADR-0228). | `bun scripts/co-newbiz/backfill-external-cagr-null.ts` |
| `backfill-industry-name-en.ts` | 1.0.0 | active | One-time backfill of English industry names (design 2026-12-15-industry-name-en-auto, ADR-0229). | `bun scripts/co-newbiz/backfill-industry-name-en.ts` |
| `backfill-localized-source.ts` | 1.2.0 | active | Backfill Korean source rows into localized_content for existing immutable versions (ADR-0230 / design 2026-12-16-llm-output-locale §7.7, §12 row 10). | `bun scripts/co-newbiz/backfill-localized-source.ts` |
| `backup.ts` | 1.0.1 | active | SQLite backup — docs/security/security-baseline.md, ADR-0014, ADR-0015. | `bun scripts/co-newbiz/backup.ts` |
| `beta-series-core.ts` | 1.0.0 | active | beta-series-core.ts — register and collect KRX beta inputs (index + subject/target daily closes) for one brownfield project (WACC beta regression, issue #2 of the beta-series... | `bun scripts/co-newbiz/beta-series-core.ts` |
| `beta-series.ts` | 1.4.0 | active | beta-series.ts — register and collect KRX beta inputs (index + subject/target daily closes) for one brownfield project (WACC beta regression, issue #2 of the beta-series work). | `bun scripts/co-newbiz/beta-series.ts` |
| `body-timeout-probe.ts` | 1.0.0 | active | Origin default: the deployed container's loopback publish (deployment.md §8). | `bun scripts/co-newbiz/body-timeout-probe.ts` |
| `calibrate.ts` | 1.1.0 | active | calibrate.ts — statistical proxy-hop calibration (Wave A2). | `bun scripts/co-newbiz/calibrate.ts` |
| `capture-training.ts` | 1.2.0 | active | Scenario persona accounts a training capture can log in as. | `bun scripts/co-newbiz/capture-training.ts` |
| `check-wiki-nav.ts` | 2.1.0 | active | See the file header | `bun scripts/co-newbiz/check-wiki-nav.ts` |
| `cleanup-demo-data.ts` | 1.0.1 | active | One-off cleanup of the S1-S12 Brownfield demo chain (`demo-s1-s12-*`) from a live/operational SQLite database. | `bun scripts/co-newbiz/cleanup-demo-data.ts` |
| `committee-deliberation.ts` | 1.4.1 | active | committee-deliberation.ts — ad-hoc committee-style deliberation CLI (ADR-0097 §7), the executable behind the committee-deliberation skill. | `bun scripts/co-newbiz/committee-deliberation.ts` |
| `contrast-check.ts` | 1.1.0 | active | contrast-check — automated WCAG AA token-pair contrast gate (docs/design-system/design-accessibility.md rule 6: "verify contrast in both themes") | `bun scripts/co-newbiz/contrast-check.ts` |
| `convert.ts` | 1.1.0 | active | convert.ts — unit / proxy conversion with explicit error bands (Wave A2). | `bun scripts/co-newbiz/convert.ts` |
| `copy-legacy-bf-capability-judgements.ts` | 1.0.0 | active | ADR-0171 Consequences: ONE-OFF, person-run script | `bun scripts/co-newbiz/copy-legacy-bf-capability-judgements.ts` |
| `dart-collect.ts` | 1.0.0 | active | dart-collect.ts — DART OpenAPI collector for chain-node financials (ADR-0066 Phase A; the k-dart skill's retrieval discipline, wired to fact_industry) | `bun scripts/co-newbiz/dart-collect.ts` |
| `db-export.ts` | 1.0.0 | active | db-export.ts — ADR-0002's portability verification mechanism. | `bun scripts/co-newbiz/db-export.ts` |
| `db-integrity.ts` | 1.0.2 | active | 1.0.2 (ADR-0186 P3 H1): when the gate_decision delete guard (migration 0175) exists, --fix deletes nothing and only reports; orphans stay visible | `bun scripts/co-newbiz/db-integrity.ts` |
| `demo.ts` | 1.0.0 | active | Both demo chains with their human decisions already recorded — the full S1→S12 lifecycle per track (brownfield M&A and greenfield new establishment). | `bun scripts/co-newbiz/demo.ts` |
| `design-lint.ts` | 1.8.0 | active | design-lint (skills/design-lint) — mechanical enforcement of the Onyx 3.0 design guide (docs/design-system/design-guide.md) | `bun scripts/co-newbiz/design-lint.ts` |
| `driver-tree.ts` | 1.0.0 | active | fin:driver-tree — runs python/driver_tree.py against a canonical financial model JSON and prints the 5-level ROIC Value Driver Tree | `bun scripts/co-newbiz/driver-tree.ts` |
| `env-check.ts` | 1.3.0 | active | env-check.ts — ADR-0075 pre-flight gate for pipeline API stages. | `bun scripts/co-newbiz/env-check.ts` |
| `execution-brief.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/execution-brief.ts` |
| `fin-analyze.ts` | 1.0.0 | active | fin:analyze — runs python/kpi.py against a canonical financial model JSON and prints the KPI report | `bun scripts/co-newbiz/fin-analyze.ts` |
| `fin-pipeline.ts` | 1.0.0 | active | fin:pipeline — full DART-JSON -> validate -> normalize -> KPI pipeline, design v1.0 §4-4 ("DART collection → accounting consistency check → IFRS canonical normalization → KPI") | `bun scripts/co-newbiz/fin-pipeline.ts` |
| `fin-project.ts` | 1.0.1 | active | fin-project.ts — fin:project (Wave A3): one project's financial rollup as JSON. Read-only aggregate over what already exists: - business_case_model × business_case_line:... | `bun scripts/co-newbiz/fin-project.ts` |
| `gate-integrity-shadow-report.ts` | 1.1.0 | active | Which family owns each refusal code (the enforce-flip order is per family). | `bun scripts/co-newbiz/gate-integrity-shadow-report.ts` |
| `gate-precheck.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/gate-precheck.ts` |
| `gen-pk-notnull-rebuild.ts` | 1.0.0 | active | One-off generator for migration 0033 — ADR-0071 (PK NOT NULL rebuild) | `bun scripts/co-newbiz/gen-pk-notnull-rebuild.ts` |
| `generate-agent-registry.ts` | 1.2.0 | active | See the file header | `bun scripts/co-newbiz/generate-agent-registry.ts` |
| `generate-committee-registry.ts` | 1.0.0 | active | generate-committee-registry.ts — procedures/_committees.yaml → app/web-next/lib/committee-registry.generated.ts generator (review F-3). | `bun scripts/co-newbiz/generate-committee-registry.ts` |
| `generate-glossary-data.ts` | 1.1.0 | active | .yaml -> app/web-next/lib/glossary-data.generated.ts (ADR-0022, FR-SYS-04) | `bun scripts/co-newbiz/generate-glossary-data.ts` |
| `generate-pm-catalog.ts` | 1.6.1 | active | See the file header | `bun scripts/co-newbiz/generate-pm-catalog.ts` |
| `generate-process-flow.ts` | 1.5.1 | active | ADR-0187 P3: stable engine blocker keys with the artifacts / criteria (0-based) each covers. | `bun scripts/co-newbiz/generate-process-flow.ts` |
| `generate-prompt-registry.ts` | 3.5.0 | active | Changelog: 3.5.0 (2026-12-17, ADR-0230 / design 2026-12-16-llm-output-locale §5.4, §12 row 16) — removes the transitional Hangul allowlist mechanism: the registry is now... | `bun scripts/co-newbiz/generate-prompt-registry.ts` |
| `generate-review-matrix.ts` | 1.0.0 | active | missing = stale | `bun scripts/co-newbiz/generate-review-matrix.ts` |
| `generate-spec-activities.ts` | 1.3.0 | active | Process Flow Spec → app/web-next/lib/spec-activities.generated.ts generator | `bun scripts/co-newbiz/generate-spec-activities.ts` |
| `glossary-lint.ts` | 1.1.1 | active | glossary:lint — undefined-jargon report over the documented target surfaces (ADR-0022 / glossary/_schema.yaml tooling_integrations: "Skill/doc/UI strings are scanned for... | `bun scripts/co-newbiz/glossary-lint.ts` |
| `governance-sync.ts` | 1.0.0 | active | governance-sync.ts — governance:sync (registry of the five-layer hierarchy). | `bun scripts/co-newbiz/governance-sync.ts` |
| `graph-map.ts` | 1.3.0 | active | graph:map — procedure→agent/skill graph mapping over the MERGED procedure space | `bun scripts/co-newbiz/graph-map.ts` |
| `graph.ts` | 0.6.0 | active | Multi-element skill graph extractor — pilot per docs/designs/2026-08-24-multi-element-skill-graph-pilot-design.md. | `bun scripts/co-newbiz/graph.ts` |
| `hwp-extract.ts` | 1.0.0 | active | hwp-extract — legacy HWP 5.0 text extraction wrapper | `bun scripts/co-newbiz/hwp-extract.ts` |
| `i18n-lint.ts` | 1.3.1 | active | i18n-lint — the re-liquefaction guard (design 2026-10-23-i18n-ui-adoption §3.6; guard hardening batch E, design 2026-12-17-locale-e-guard-hardening) | `bun scripts/co-newbiz/i18n-lint.ts` |
| `import-base-rates.ts` | 1.1.0 | active | Import base_rate rows (ADR-0187 D2, migration 0181) from a JSON file. | `bun scripts/co-newbiz/import-base-rates.ts` |
| `import-benchmark-cases.ts` | 1.0.0 | active | Import benchmark_case rows with mandatory provenance (ADR-0187 D2, migration 0181) | `bun scripts/co-newbiz/import-benchmark-cases.ts` |
| `job-worker.ts` | 1.2.0 | active | Existing DB handle (in-process handler) | `bun scripts/co-newbiz/job-worker.ts` |
| `jobs/collect/common.ts` | 1.0.0 | active | Shared core of the five collect.* handlers (ADR-0189 phase P5, design docs/designs/2026-10-29-scheduled-jobs-design.md sections 3.1/3.2) | imported module or job handler |
| `jobs/collect/dart.ts` | 1.0.0 | active | collect.dart — weekday 07:00 KST full-market corp-code catalog sync (ADR-0189 phase P5, design section 3.1 row 1). | imported module or job handler |
| `jobs/collect/ecos.ts` | 1.0.0 | active | collect.ecos — daily 08:00 KST ECOS observation collection (ADR-0189 phase P5, design section 3.1 row 2) | imported module or job handler |
| `jobs/collect/fetch-source.ts` | 1.3.1 | active | fetch-source.ts — the library-level collection entry point (ADR-0189 phase P5, design docs/designs/2026-10-29-scheduled-jobs-design.md section 3.2). | imported module or job handler |
| `jobs/collect/kofia.ts` | 1.0.0 | active | collect.kofia - weekday 18:45 KST scheduled collection of the KOFIA grade-by-rating corporate bond yields (ADR-0208 slice 4) | imported module or job handler |
| `jobs/collect/kosis.ts` | 1.0.0 | active | collect.kosis — weekly Monday 09:00 KST KOSIS observation collection (ADR-0189 phase P5, design section 3.1 row 4) | imported module or job handler |
| `jobs/collect/krx.ts` | 1.0.0 | active | collect.krx — weekday 18:30 KST (after market close) KRX daily-close collection (ADR-0189 phase P5, design section 3.1 row 3) | imported module or job handler |
| `jobs/collect/law.ts` | 1.0.0 | active | collect.law — daily 06:00 KST statute catalog sync (ADR-0189 phase P5, design section 3.1 row 5) | imported module or job handler |
| `jobs/gate-integrity-shadow-report.ts` | 1.0.0 | active | gate_integrity.shadow_report - the weekly ADR-0186 shadow review report as a scheduler handler (design 3.1) | imported module or job handler |
| `jobs/index.ts` | 1.4.0 | active | The scheduler's handler registry | imported module or job handler |
| `jobs/localization-drain.ts` | 1.0.0 | active | localization.drain — bounded localization worker drain under the single ADR-0019/ADR-0189 scheduler tick (ADR-0237, design 2026-12-19-multilingual-coverage §12.1) | imported module or job handler |
| `jobs/notify-deliver.ts` | 1.2.0 | active | notify.deliver - the delivery worker for immediate notifications (ADR-0189/0190, scheduled-jobs design section 13.2, phase P3 row 3) | imported module or job handler |
| `jobs/notify-digest.ts` | 1.1.0 | active | notify.digest - the daily-bundle worker (ADR-0189/0190, scheduled-jobs design section 13.2, phase P3 row 3) | imported module or job handler |
| `jobs/retention-cleanup.ts` | 1.2.1 | active | 1.2.1 (2026-11-23, shell-WARN triage / DEC-20261123-01): the two chunked DELETE statements build their SQL through the deleteInStmt builder — table and pk come from the... | imported module or job handler |
| `jobs/types.ts` | 1.1.0 | active | Scheduler job handler contract (ADR-0189, design section 2.2) | imported module or job handler |
| `jobs/watch-evaluate.ts` | 1.0.0 | active | watch.evaluate - the FR-MON-01 monitoring cycle as a scheduler handler (design 3.1) | imported module or job handler |
| `kosis-units.ts` | 1.0.2 | active | kosis-units.ts — explicit mapping from KOSIS unit strings to md_unit rows. | `bun scripts/co-newbiz/kosis-units.ts` |
| `lib/deployment-identity.ts` | 1.1.0 | active | deployment-identity.ts - which container, image, host port and scheduler slug this checkout deploys as (design 2026-12-23-co-newbiz-variant-template-design §7) | imported module |
| `lib/llm-translate.ts` | 1.0.0 | active | Translate a map of string values into targetLocale, validating the reply. | imported module |
| `lint-server-boundary.ts` | 1.1.0 | active | ADR-0070 Decision boundary check — the mechanical guard the ADR called for and that was accepted (2026-08-26) with this exact gap open: without it, ADR-0070's "single... | `bun scripts/co-newbiz/lint-server-boundary.ts` |
| `locale-coverage.ts` | 1.1.0 | active | locale-coverage — read-only ops report for localized_content coverage (ADR-0230 / design 2026-12-16-llm-output-locale §11.4). | `bun scripts/co-newbiz/locale-coverage.ts` |
| `locale-debt-census.ts` | 1.0.0 | active | locale-debt-census — report-only sizing tool for the Korean code-line debt (ADR-0230 / design 2026-12-16-llm-output-locale §5.6) | `bun scripts/co-newbiz/locale-debt-census.ts` |
| `locale-format-lint.ts` | 1.0.0 | active | locale-format-lint — formatting-locale guard (ADR-0230 / design 2026-12-17-locale-formatting-batch-c §3) | `bun scripts/co-newbiz/locale-format-lint.ts` |
| `locale-jargon-lint.ts` | 1.0.0 | active | locale-jargon-lint — keeps internal references out of user-facing copy (project review 2026-10-26 H4) | `bun scripts/co-newbiz/locale-jargon-lint.ts` |
| `locale-pack-check.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/locale-pack-check.ts` |
| `locale-union-lint.ts` | 1.0.0 | active | locale-union-lint — closed-union guard (ADR-0230 decision 1, design 2026-12-16-llm-output-locale §11.4) | `bun scripts/co-newbiz/locale-union-lint.ts` |
| `localize-backfill.ts` | 1.0.0 | active | localize-backfill — count and enqueue translation of existing source rows to a target locale (ADR-0230 / design 2026-12-16-llm-output-locale §9.4, §12 row 10). | `bun scripts/co-newbiz/localize-backfill.ts` |
| `manual-capture.ts` | 1.6.0 | active | Injected before each shot: no personal identifiers, no animations. | `bun scripts/co-newbiz/manual-capture.ts` |
| `mcp-coverage.ts` | 1.0.0 | active | MCP coverage gate — ADR-0154 §4, design 2026-10-08-wave-m-mcp-parity §5.3. | `bun scripts/co-newbiz/mcp-coverage.ts` |
| `migrate-positional-placeholders.ts` | 1.2.0 | active | migrate-positional-placeholders — deterministic batch-G codemod for the positional `{pN}` placeholder rename (ADR-0230 / design 2026-12-17-locale-g-positional-placeholders-design) | `bun scripts/co-newbiz/migrate-positional-placeholders.ts` |
| `model.ts` | 1.0.0 | active | model/diff — run-based versioning CLI (design v1.0 §4-8, ADR-0005). | `bun scripts/co-newbiz/model.ts` |
| `newbiz.ts` | 1.27.0 | active | 1.27.0: `report --locale <code>` threads the locale registry code into renderReport (localized glossary appendix + registry report-font map, 2026-12-19) | `bun scripts/co-newbiz/newbiz.ts` |
| `orphan-memberships.ts` | 1.0.0 | active | Read-only report: active project_member rows whose user no longer exists (deleted before account-delete cleanup existed) or is disabled | `bun scripts/co-newbiz/orphan-memberships.ts` |
| `policy-sync.ts` | 1.0.1 | active | policy-sync.ts — policy:sync + policy:impact (Wave A3). | `bun scripts/co-newbiz/policy-sync.ts` |
| `prerelease-db-check.ts` | 1.2.0 | active | prerelease-db-check.ts - read-only pre-release DB checks (ADR-0209 follow-up, design docs/designs/2026-12-09-prerelease-db-checks-design.md). | `bun scripts/co-newbiz/prerelease-db-check.ts` |
| `prisma-schema-sync.ts` | 1.0.0 | active | prisma-schema-sync.ts — keeps app/web-next/prisma/schema.prisma a generated, read-only projection of db/migrations (ADR-0211, design 2026-12-09-prisma-schema-drift D1/D2/D5). | `bun scripts/co-newbiz/prisma-schema-sync.ts` |
| `proc-resolve.ts` | 1.2.1 | active | proc:resolve — merges a shared procedure with its region/entity overrides, per design v1.0 §6.3's references:/overrides: model (safety_os REFERENCE-SPEC pattern) | `bun scripts/co-newbiz/proc-resolve.ts` |
| `process-ssot-check.ts` | 4.2.0 | active | Process SSOT validators (ADR-0187 phase P1, design docs/designs/2026-10-27-process-ssot-decision-evidence-design.md section 4.6). | `bun scripts/co-newbiz/process-ssot-check.ts` |
| `prod-port-probe.ts` | 1.1.0 | active | docker .State.Running - a missing/not-running container is DEGRADED, never PUBLISH_DEAD. | `bun scripts/co-newbiz/prod-port-probe.ts` |
| `prompt-literal-lint.ts` | 1.0.0 | active | prompt-literal-lint — enforcement of P1 "prompts live only in the registry, in English" (ADR-0230 / design 2026-12-16-llm-output-locale §5.5). | `bun scripts/co-newbiz/prompt-literal-lint.ts` |
| `rag.ts` | 1.3.0 | active | rag — evaluate and persist a six-dimension RAG assessment from a scenario JSON. Design v1.0 §4-2, docs/governance/rag-framework.md, FR-RAG-01..08, Wave 5.3. | `bun scripts/co-newbiz/rag.ts` |
| `reconfirm-requirement.ts` | 1.1.0 | active | Open a project re-confirmation requirement (ADR-0186 owner decision O-6, migration 0179) from the command line | `bun scripts/co-newbiz/reconfirm-requirement.ts` |
| `report.ts` | 1.1.0 | active | report — renders a Markdown deliverable to docx / pdf / hwpx through the shared AST (python/report/), with the glossary appendix auto-appended from glossary/*.yaml | `bun scripts/co-newbiz/report.ts` |
| `reset-ungrounded-s1.ts` | 1.0.0 | active | One-time cleanup for S1 externally ungrounded versions (design 2026-12-15-s1-data-source-required-gate-design D-5/D-7/D-8, DEC-20261215-06). | `bun scripts/co-newbiz/reset-ungrounded-s1.ts` |
| `restore-capability-levels.ts` | 1.0.1 | active | UPDATE statement for the level restore | `bun scripts/co-newbiz/restore-capability-levels.ts` |
| `restore.ts` | 1.0.0 | active | SQLite restore — the rollback mechanism ADR-0014's migration discipline relies on (this codebase has no per-migration DOWN script; a migration is "reversible" precisely because... | `bun scripts/co-newbiz/restore.ts` |
| `route-audit-scan.ts` | 1.0.0 | active | route-audit-scan — audit-token scan for state-changing Route Handlers (project review 2026-10-26 M11, FR-SEC-07) | `bun scripts/co-newbiz/route-audit-scan.ts` |
| `run-job.ts` | 1.1.0 | active | injectable clock (tests) | `bun scripts/co-newbiz/run-job.ts` |
| `runbook-validate.ts` | 1.1.0 | active | v1.1.0 (2026-12-19, manual-library-ja): validate every locale declared in the registry files map (en/ko required, optional ja with counterpart = en source) and the library... | `bun scripts/co-newbiz/runbook-validate.ts` |
| `s5-staffing-check.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/s5-staffing-check.ts` |
| `s8-compare.ts` | 1.1.0 | active | See the file header | `bun scripts/co-newbiz/s8-compare.ts` |
| `schedule-seed.ts` | 1.1.0 | active | The scheduler's DB handle (bun:sqlite Database); db/client.ts getDb() is typed `any` so callers pass through. | `bun scripts/co-newbiz/schedule-seed.ts` |
| `schedule-tick.ts` | 1.0.0 | active | Present only when the training deployment profile suppressed the tick. | `bun scripts/co-newbiz/schedule-tick.ts` |
| `scheduler-core.ts` | 1.0.0 | active | Scheduler runtime primitives (ADR-0189, scheduled-jobs design sections 2-3, phase P1). | `bun scripts/co-newbiz/scheduler-core.ts` |
| `scheduler-install.ts` | 1.3.0 | active | v1.3.0 (2026-12-24): no organization-specific label prefix in the code | `bun scripts/co-newbiz/scheduler-install.ts` |
| `scope-impact.ts` | 1.0.0 | active | scope-impact.ts — read-only report for DEC-20261013-05. | `bun scripts/co-newbiz/scope-impact.ts` |
| `scorecard-rollup.ts` | 1.0.0 | active | scorecard-rollup — the E.4 portfolio rollup surface over the venture_scorecard table (ADR-0059): one review cycle's scorecard rows across the venture portfolio as JSON —... | `bun scripts/co-newbiz/scorecard-rollup.ts` |
| `seed-benchmark-cases.ts` | 1.0.0 | active | Seed idempotent external benchmarking cases (benchmark_case, migration 0041) | `bun scripts/co-newbiz/seed-benchmark-cases.ts` |
| `seed-committee-turn-demo.ts` | 1.2.0 | active | Sitting windows as [startOffsetMs, endOffsetMs] from the session start; one entry per sitting. | `bun scripts/co-newbiz/seed-committee-turn-demo.ts` |
| `seed-demo-gate-contract.ts` | 1.0.0 | active | Run `fn` with every gate-integrity family on `enforce`, restoring the previous environment afterwards. | `bun scripts/co-newbiz/seed-demo-gate-contract.ts` |
| `seed-s1-s12-demo.ts` | 1.20.0 | active | Realistic job-spec snapshot so the S8 params panel shows the real execution contract instead of a legacy placeholder. | `bun scripts/co-newbiz/seed-s1-s12-demo.ts` |
| `seed-training-exceptions.ts` | 1.0.0 | active | Seed the ten exception-path features for one showcase run prefix. | `bun scripts/co-newbiz/seed-training-exceptions.ts` |
| `setup-python-env.ts` | 1.0.0 | active | setup-python-env.ts — preliminary step that prepares the repo-root `.venv` for the Monte Carlo engine (python/sim_engine) and, when a GPU is present or requested, installs the... | `bun scripts/co-newbiz/setup-python-env.ts` |
| `shadow-compare.ts` | 1.0.0 | active | Shadow-traffic comparator — ADR-0069/0070 Phase 4 (design doc §6). | `bun scripts/co-newbiz/shadow-compare.ts` |
| `simulate.ts` | 1.0.0 | active | simulate — runs python/monte_carlo.py against a scenario JSON. Design v1.0 section 4-6 (ADR-0026), section 4-8 (CLI command), section 12 verification item 13 (seeded determinism). | `bun scripts/co-newbiz/simulate.ts` |
| `source-adapters.ts` | 1.6.0 | active | source-adapters.ts — the pluggable data-source adapter framework (design: docs/designs/2026-09-09-source-adapter-framework-design.md). | `bun scripts/co-newbiz/source-adapters.ts` |
| `staleness-report.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/staleness-report.ts` |
| `sync-agent-personas.ts` | 1.1.0 | active | sync-agent-personas — generate Claude Code subagent definitions (.claude/agents/<name>.md) from the canonical roster (agents/*.md). | `bun scripts/co-newbiz/sync-agent-personas.ts` |
| `sync-library-projection.ts` | 1.3.1 | active | See the file header | `bun scripts/co-newbiz/sync-library-projection.ts` |
| `sync-locales.ts` | 1.0.0 | active | sync-locales — mirrors the locale registry SSOT into the database master table `md_locale` (ADR-0230, design 2026-12-16-llm-output-locale §3.2/§7.4, migration 0225). | `bun scripts/co-newbiz/sync-locales.ts` |
| `sync-training-docs-projection.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/sync-training-docs-projection.ts` |
| `sync-wiki-projection.ts` | 2.3.0 | active | See the file header | `bun scripts/co-newbiz/sync-wiki-projection.ts` |
| `translate-glossary-aliases.ts` | 1.0.0 | active | Translates glossary aliases into the active non-master locales and writes glossary/aliases-localized.json (display aliases; the YAML `aliases` array stays the search list) | `bun scripts/co-newbiz/translate-glossary-aliases.ts` |
| `translate-library-ja.ts` | 1.0.0 | active | translate-library-ja.ts — generates the missing Japanese counterpart for every governance library document family (policies, procedures, checklists, references, templates,... | `bun scripts/co-newbiz/translate-library-ja.ts` |
| `translate-wiki.ts` | 1.0.0 | active | _ko.md) are mapped to the locale's library counterpart when // one exists | `bun scripts/co-newbiz/translate-wiki.ts` |
| `ui-spec-drift.ts` | 1.0.0 | active | ui-spec-drift — drift report between the as-built UI spec and the app that exists. | `bun scripts/co-newbiz/ui-spec-drift.ts` |
| `ux-layout-check.ts` | 1.0.1 | active | Wave U-1 runtime layout check (design §7/§10): at 1024, 1280 and 390px no position:fixed element's rect may intersect the sidebar (drawer closed on mobile), and no horizontal... | `bun scripts/co-newbiz/ux-layout-check.ts` |
| `verify-audit-chain.ts` | 1.0.0 | active | verify-audit-chain.ts — read-only tamper-evidence verifier for audit_log (ADR-0240, design 2026-12-22-audit-followups-design §4.4). | `bun scripts/co-newbiz/verify-audit-chain.ts` |
| `wacc-tax-check.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/wacc-tax-check.ts` |
| `watch-run.ts` | 1.1.1 | active | watch:run — the OS-scheduler-driven monitoring cycle (design v1.0 §4-3, ADR-0019, FR-MON-01, Wave 5.4) | `bun scripts/co-newbiz/watch-run.ts` |
| `wiki-baseline.ts` | 1.0.0 | active | See the file header | `bun scripts/co-newbiz/wiki-baseline.ts` |
| `wiki-drift-report.ts` | 1.1.0 | active | See the file header | `bun scripts/co-newbiz/wiki-drift-report.ts` |
