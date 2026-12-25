# Software Requirements Specification (SRS)

**Owner**: data-architect, backend-engineer, frontend-engineer
**Design of record**: design v1.0 §4, §10 (Stage 4 task 4.1)
**Status**: Requirements derived from the regulation book (`policies/`, `procedures/`), checklists, `docs/governance/rag-framework.md`, `docs/governance/ops-cadence.md`, and ten real-case manual pilots (`docs/pilots/`). Priority uses MoSCoW, mapped to the MVP tiering already fixed in design v1.0 §10 (ADR-0042): Must = MVP (non-negotiable), Should = Tier 2 (deferrable), Could = Tier 3 (follow-on release). Stage 5 has since built every Must-priority requirement below (see `docs/planning/dev-plan.md`); this document remains the requirement source of record, not a status tracker — check `docs/governance/traceability-matrix.md` for per-requirement implementation status.

## 1. Scope

This SRS covers Stage 5's system build. It does not re-litigate process content (settled in Stages 2-3) — every requirement below traces to an already-approved governance artifact or a pilot finding, per `docs/governance/traceability-matrix.md`.

## 2. Data Architecture Requirements

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-DATA-01 | Three-layer data model: `raw_payload` (verbatim external data) → `md_*`/`fact_*` (normalized) → `v_*` (query views) | Must | Design §4-1 |
| FR-DATA-02 | Master data tables per design §4-1's catalog (industry/company/unit/currency/country/period/source/statute/account/entity/project), each with a real code system — no free-text codes | Must | Design §4-1 |
| FR-DATA-03 | Unit conversion restricted to `md_unit`-FK-mediated `proxy_link` traversal — dimension mismatch is a DB-enforced rejection, not an application check | Must | Design §4-1 |
| FR-DATA-04 | Unmapped master-data values quarantine to `staging_unmapped` on ingest — no silent auto-creation | Must | Design §4-1 |
| FR-DATA-05 | `ensure_fresh(series_id)`: cache-first fetch, conditional request (ETag/content-hash) on cache miss, revision-preserving insert (never overwrite) on a genuine change, logged to `data_change_log` | Must | Design §4-1, ADR-0004 |
| FR-DATA-06 | All external HTTP calls route through `scripts/lib/ssrf.ts`'s `safeFetch()` | Must | Design §4-1 |
| FR-DATA-07 | `assumption.kind ∈ {live, user, derived, assumed}`; `assumed` requires non-NULL `rationale`; `as_of + ttl_days` expiry blocks report finalization | Must | Design §4-1 |
| FR-DATA-08 | `fx_policy(scope, rate_type, source_series_id)` — P&L items use period-average, balance-sheet items period-end, transaction consideration contract-date rate; every `run` snapshots the applied rate and source series | Must | Design §9 (meeting G4), ADR-0041 |
| FR-DATA-09 | `retention_policy` table drives archival: `simulation_draw` raw iterations archived after N months (only `simulation_result` quantiles kept permanently); `raw_payload` compressed-archived after M months | Must | Design §9 (meeting G5) |
| FR-DATA-10 | `run`/`run_input` immutable snapshot with `input_hash`; `simulation` additionally records `seed`; `document.superseded_by` chain | Must | Design §4-1, ADR-0005 |

## 3. Governance-System Requirements

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-GOV-01 | `governance_doc` table with `layer ∈ {policy, procedure, guideline, checklist, template}`, `enforceability ∈ {mandatory, recommended, mixed}` | Must | Design §2-0 |
| FR-GOV-02 | `procedure` table supports `references:` + `overrides:` (add_steps, replace_steps, thresholds) — shared/entity/region merge with explicit precedence (`_shared` → `regions/<code>` → `entities/<company>`), no implicit merge | Must | Design §2-2, `procedures/_validate.ts` |
| FR-GOV-03 | Audit script (or its Stage 5 equivalent) detects and rejects duplicated copies of a `_shared` procedure in an entity/region override | Must | Design §2-2 (verification gate) |
| FR-GOV-04 | `approval_chain(level ∈ {entity, group})` — Group-level procedure entry hard-rejected (not soft-warned) without a recorded Entity IC approval; `blocked_reason` populated | Must | Design §2-3, `procedures/_shared/group-investment-review/schema.yaml` step 1 |
| FR-GOV-05 | `group_agenda` ranking view comparing concurrent proposals in one review cycle — ranking, not per-project isolated approval | Must | Design §2-3, ADR-0029 |
| FR-GOV-06 | `entity_ic_decision` / `group_ic_decision` support four states: approved / rejected / conditional / **withdrawn_pending_resubmission** | Must | pilot 003 finding F-2 |
| FR-GOV-07 | `project_policy_pin(project_id, policy_doc_id, pinned_version, pinned_at, superseded_by)` — a project is evaluated against its pinned version; one live pin per (project, policy doc), re-pinning is append-only (migration 0015, ADR-0047 §4); new-policy application requires an explicit `policy_change` migration record, never silent | Must | Design §2-4, ADR-0021 |
| FR-GOV-08 | `policy_change` impact analysis identifies affected `procedure`/`rag_rule`/`assumption`/checklist/glossary-term references on a regulation amendment | Must | Design §2-4 |
| FR-GOV-09 | `compliance_check`: gate blocked if a required deliverable or mandatory checklist item is missing, unless covered by an active (non-expired) `waiver` | Must | Design §2-5, `docs/governance/governance-operations.md` §1 |
| FR-GOV-10 | `waiver` requires a non-NULL `expires_at`; no indefinite waivers; the six-validator BF completeness check (DD gate) has **no waiver path at all** | Must | Design §2-5, ADR-0037 |
| FR-GOV-11 | Waiver-concentration and interpretation-query-volume feed `governance_kpi` as amendment-priority signals | Should | Design §2-5 |
| FR-GOV-12 | `interpretation` registry with `supersedes` chain — a later answer to the same clause/question never silently contradicts an earlier one | Should | Design §2-5, `docs/governance/governance-operations.md` §3 |

## 4. RAG Assessment Engine

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-RAG-01 | Six-dimension rule-based grading: Red if any dimension Red or Kill Criteria triggered; Green only if all six Green (including data confidence); else Amber — priority-ordered, **never averaged** | Must | `docs/governance/rag-framework.md` §3, ADR-0016; validated Red-path-for-real by pilot 010 |
| FR-RAG-02 | Financial dimension bands: Green = IRR≥hurdle+2.0pp AND DSCR≥1.3x; Amber = IRR≥hurdle below Green band; Red = IRR<hurdle | Must | `docs/governance/rag-framework.md` §2 (meeting M3 D-M3-1) |
| FR-RAG-03 | Data confidence mapping: chain grade A→Green, B→Amber, C/staleness-violation→Red; caps the overall grade structurally | Must | `docs/governance/rag-framework.md` §3 |
| FR-RAG-04 | Hysteresis: promote Amber→Green at IRR≥hurdle+2.0pp sustained one full run cycle; demote Green→Amber at IRR<hurdle+0.5pp; 7-day minimum hold measured against `run` timestamps, not wall-clock | Must | `docs/governance/rag-framework.md` §4 |
| FR-RAG-05 | Regulatory/Permit dimension distinguishes structural remedies (re-gradable once discharge confirmed) from behavioral remedies (capped for the full obligation duration) | Must | `docs/governance/rag-framework.md` §2.5, pilot 008 finding F-1 |
| FR-RAG-06 | Base-rate check: a growth projection outside the top decile of historical/peer distribution auto-warns and requires explicit risk-officer sign-off to proceed | Must | `docs/governance/rag-framework.md` §7 forward reference, `greenfield-fs`/`brownfield-fs` kill criteria |
| FR-RAG-07 | Calibration dry-run against 5-10 historical decisions before live gating is trusted; group-agenda-ranking's quantitative mechanics require internal historical cases specifically — no public-data calibration substitute exists | Should | `docs/governance/rag-framework.md` §6, pilot 004 finding F-1 |
| FR-RAG-08 | `rag_rule(stage_gate, dimension, grade, condition_expr, priority)` seed data encodable directly from `docs/governance/rag-framework.md` §2-4 without re-deriving from meeting transcripts | Must | `docs/governance/rag-framework.md` §7 |

## 5. Monitoring, Notification, and Alerting

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-MON-01 | OS-level scheduler (Task Scheduler / systemd timer) drives `watch:run` — never an in-process timer | Must | Design §4-3, ADR-0019 |
| FR-MON-02 | Bidirectional notification: RAG upgrade AND downgrade both alert; downgrade is not optional | Must | Design §4-3 |
| FR-MON-03 | Per-(project, trigger_type) cooldown, hysteresis-aligned re-trigger suppression, daily-digest bundling for non-urgent triggers | Should | Design §4-3 |
| FR-MON-04 | `job_run` is the operational audit trail — checked first when a scheduled run appears not to have fired | Must | `docs/governance/ops-cadence.md` §1 |

## 6. Financial Analysis and Proxy-Chain Engine

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-FIN-01 | Historical financial pipeline reused from co-consult: DART ingest → accounting-consistency validation → IFRS-canonical normalization → KPI → 5-stage ROIC driver tree | Must | Design §4-4 |
| FR-FIN-02 | `peer_group`/`peer_member` selection rationale mandatorily recorded — arbitrary peer selection defeats the benchmark | Must | Design §4-4 |
| FR-FIN-03 | Proxy chain: engineering hops (fixed coefficient) vs. statistical hops (regression-estimated) classified explicitly per hop; chain reliability grade (A/B/C) driven by **statistical hop count only** | Must | `docs/guidelines/proxy-chain-hop-classification.md`, ADR-0006, meeting M4 |
| FR-FIN-04 | `value_chain_link` and `proxy_link` stored in separate tables with no shared coefficient reference — code-level check verifies neither reads the other's beta | Must | Design §4-5, ADR-0025, pilot 006 §3 (null-result case) |
| FR-FIN-05 | A value-chain-linkage analysis producing a null result across all six axes is a valid, expected outcome for a pure-diversification thesis — not treated as an analysis failure | Should | pilot 006 finding F-3 |
| FR-FIN-06 | QoE/normalized-EBITDA step requires an alternate path (pipeline/licensing-value or comparable-deal-value approach) for pre-revenue or R&D-stage targets that have no historical EBITDA to normalize | Should | pilot 006 finding F-2 |
| FR-FIN-07 | Certification-transferability step requires an alternate branch (regulatory-pathway/clinical-stage risk assessment) for targets whose regulatory approval is asset-tied rather than entity-tied | Should | pilot 006 finding F-1 |

## 7. M&A Special Topics

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-MA-01 | Six-validator BF completeness check at DD exit: antitrust, customer-retention, incentive, hr-integration, contingent-liability, certification — **no waiver path** | Must | Design §8.9-1(f), `procedures/_shared/brownfield-dd/schema.yaml` step 14 |
| FR-MA-02 | Antitrust screening covers HHI/HHI-delta including **common-ownership/common-control** combinations (a sponsor controlling one competitor acquiring another), not only direct target-to-target mergers | Must | pilot 010 finding F-2 |
| FR-MA-03 | Multi-jurisdiction filing determination — real cases confirm both single-jurisdiction (pilots 001, 008) and multi-jurisdiction (pilot 002) shapes occur | Must | `checklists/ma-special-topics-checklist.yaml` ma-02 |
| FR-MA-04 | Gun-jumping prohibition enforced procedurally, not just checked retrospectively | Must | Design §4-6 |
| FR-MA-05 | Change-of-control clause scan covers customer **and supplier** contracts, debt covenants, and executive compensation — not customer-only | Must | pilot 002 finding F-2 |
| FR-MA-06 | `management_package.executive_ref` uses a role-based substitute key, never a real name; `comp_benchmark` stores job-family/grade aggregates only, never individual salary rows | Must | Design §4-9-1(b) |
| FR-MA-07 | Compensation harmonization applies an **upward bias** in both directions (target-higher and acquirer-higher both raise the post-integration floor) | Must | ADR-0027 |
| FR-MA-08 | Contingent liabilities carry probability + amount distribution (low/expected/high) + expected timing, integrated directly into Monte Carlo — no narrative-only entries | Must | Design §4-6, ADR-0026 |
| FR-MA-09 | Covenant-breach scenario tested under a rate shock (+200bp default); CoC acceleration clauses trigger a modeled cash outflow at closing | Must | `checklists/ma-special-topics-checklist.yaml` ma-11 |
| FR-MA-10 | Incentive table unifies acquisition (`direction=prospective`) and clawback (`direction=granted`) records — obligation and clawback risk on the same row | Must | Design §4-7, ADR-0030 |

## 7.5. R&BD (Brown Field Sub-Type)

Per user decision (2026-08-20): R&BD (Research & Business Development — technology/IP acquisition, license-in, or internal-venture spin-off carve-out) is a **Brown Field sub-type** (`case_subtype: rbd`), not a separate top-level case type — its deal mechanics (equity stake, license terms) are BF-shaped, not GF site-selection-shaped.

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-RBD-01 | Core-technology TRL assessed distinctly from production-process TRL (`technical-dd-checklist.yaml` tdd-03) — an R&BD target's core risk is whether the underlying technology works, before production readiness is relevant | Must | `checklists/rbd-technology-checklist.yaml` rbd-01 |
| FR-RBD-02 | Government co-funding conditions (technology-fee repayment, IP walk-away/ownership, employment/localization conditions) identified when applicable — conditional on funding source, not blanket | Should | `checklists/rbd-technology-checklist.yaml` rbd-02, pilot 011 (N/A case), pilot 012 (real positive case — TIPS/DIPS) |
| FR-RBD-03 | Freedom-to-operate/IP ownership diligence — who owns the IP and whether license terms transfer cleanly on the contemplated structure | Must | `checklists/rbd-technology-checklist.yaml` rbd-03 |
| FR-RBD-04 | Commercialization-path decision (build internal / license out / spin off) documented with explicit rationale, not defaulted | Must | `checklists/rbd-technology-checklist.yaml` rbd-04, validated by pilot 011 |
| FR-RBD-05 | Continuing parent-entity relationship (equity retained, customer/supplier ties, brand association, non-compete scope) documented as part of deal structure when the target originated as an internal venture | Must | `checklists/rbd-technology-checklist.yaml` rbd-05 |
| FR-RBD-06 | Track-record evidence independently corroborated, not accepted from the target's own reporting alone | Should | `checklists/rbd-technology-checklist.yaml` rbd-06 |
| FR-RBD-07 | `deal_structure_hypothesis` names "internal-venture spin-off carve-out" as an explicit structure option alongside direct/SPC/holdco | Must | `procedures/_shared/brownfield-pre-fs/schema.yaml` v1.2.0 |
| FR-RBD-08 | `dd_finding.rbd_source` distinguishes `internal_only`, `accelerator_partnered`, and `external_technology_acquisition` — each has a materially different public-disclosure/DD profile (real-case-validated across all three) | Must | pilot 011, pilot 012, pilot 013 |
| FR-RBD-09 | For `external_technology_acquisition` deals, rbd-01 (TRL) and rbd-05 (originator relationship) both branch: TRL leans on direct licensor documentation over public corroboration; the continuing relationship is royalty/follow-on-program-shaped, not equity/brand-shaped | Should | `checklists/rbd-technology-checklist.yaml` v1.1.0, pilot 013 findings F-1/F-2 |
| FR-RBD-10 | rbd-02 classifies a government-institute relationship as formal co-funded grant (binding conditions) vs. informal/in-kind collaboration (conditions may not apply) before assessing DD implications | Must | `checklists/rbd-technology-checklist.yaml` v1.2.0, pilot 014 finding F-1 |
| FR-RBD-11 | rbd-03 covers joint-IP-ownership diligence for active co-research/co-development relationships, distinct from a simple license-in ownership chain | Must | `checklists/rbd-technology-checklist.yaml` v1.2.0, pilot 014 finding F-2 |
| FR-RBD-12 | `deal_structure_hypothesis` names "minority venture investment" as a fourth R&BD deal shape alongside build/license/spin-off — not every R&BD review is an acquisition/absorption thesis | Must | `procedures/_shared/brownfield-pre-fs/schema.yaml` v1.3.0, pilot 014 finding F-4 |

## 8. Green Field (Site Selection, Infrastructure, Incentives)

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-GF-01 | Two-stage site selection: hard infrastructure pre-filter, then weighted score (infra 30% / incentive NPV 25% / logistics 15% / labor 15% / permit critical path 15%) — pre-filter excludes, never just down-weights | Must | Meeting M6 D-M6-1, `procedures/_shared/greenfield-screening/schema.yaml` |
| FR-GF-02 | Community-notification/consultation boundary computed from the **legally applicable affected-area radius**, never assumed equal to the project's administrative jurisdiction | Must | pilot 007 finding F-1 |
| FR-GF-03 | Kill-criteria escalation when infrastructure plans are not finalized at site announcement — an elevated-risk path, not a silent pass | Must | pilot 005 finding F-1 |
| FR-GF-04 | Incentive NPV compared on the same table as infra capex and logistics cost per site — never a separate, uncomparable figure | Must | Design §4-7 |
| FR-GF-05 | Permit-pathway DAG with per-agency statutory lead time; incentive application/construction deadlines checked against the DAG's critical path | Must | Design §4-7, §5-2 |
| FR-GF-06 | Site-selection checklist covers inter-regional resource disputes (e.g. upstream water-rights objections from a different jurisdiction), not only local-community-adjacent objections | Must | pilot 005 finding F-2 |

## 9. Partnership

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-PT-01 | Compliance screening (sanctions, anti-corruption history) mandatory for every shortlisted partner candidate | Must | `checklists/partnership-checklist.yaml` pt-02 |
| FR-PT-02 | Where the business model has a hard partner dependency, partner-sourcing failure is modeled as a Kill Criteria candidate (termination), not a schedule delay | Must | ADR-0031 |
| FR-PT-03 | JV governance, contribution valuation, exit clauses, and deadlock-resolution mechanism required before term-sheet negotiation | Should | `checklists/partnership-checklist.yaml` pt-06 |

## 10. Information Protection (Non-Descopable — MVP)

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-SEC-01 | Deny-by-default project access: `project_member` explicit membership required to see a project in any listing, search, API, or report response | **Must (non-descopable)** | Design §4-9-1(a), ADR-0038 |
| FR-SEC-02 | `admin` role grants system-administration privilege only — never automatic deal-data visibility | **Must (non-descopable)** | Design §4-9-1(a) |
| FR-SEC-03 | Repository-layer project-filter injection at every DB access entry point — no code path may bypass it | **Must (non-descopable)** | Design §4-9-1(a) |
| FR-SEC-04 | `wall_group` exclusion enforced at the same layer as project membership | **Must (non-descopable)** | Design §4-9-1(a) |
| FR-SEC-05 | No individual identifiers stored for compensation data; aggregate-first principle enforced at the schema level, not just by convention | **Must (non-descopable)** | Design §4-9-1(b), ADR-0039 |
| FR-SEC-06 | `mnpi_flag=true` projects auto-generate and maintain `insider_list`; every access logged to `data_access_log`; excluded from MCP tool responses by default, scoped-token override itself audited | **Must (non-descopable)** | Design §4-9-1(c), ADR-0040 |
| FR-SEC-07 | Audit log is append-only — no delete path exists for any role, including admin | **Must (non-descopable)** | ADR-0012 |
| FR-SEC-08 | Agents inherit the calling user's permissions; no agent service account exists anywhere in the system | **Must (non-descopable)** | Design non-negotiable boundary #1 |
| FR-SEC-09 | PBKDF2-HMAC-SHA256 (210,000 iter, 16B salt, 32B key) reused from `scripts/lib/auth.ts` — plaintext password never logged or recoverable, including by direct DB access | Must | ADR-0009 |

## 11. Three-Stage Review Model

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-REV-01 | AI 1st (formal/deterministic) → AI 2nd (cross-domain, different domain than author) → human final — no stage may be skipped | Must | Design §10.1-2 |
| FR-REV-02 | Human review surface shows no "PASS" stamp; output split verified / could-not-verify / needs-judgement; `review_stage.unverified_items_json` NOT NULL | Must | Design §8.9-1 |
| FR-REV-03 | Regulations, gate approvals, investment decisions, security/privacy model, and ADRs cannot pass on AI review alone | Must | Design non-negotiable boundary #2 |
| FR-REV-04 | `analysis_task.reviewed_by` NULL blocks the gate on any required deliverable | Must | `procedures/_shared/entity-ic-review/schema.yaml` kill criteria |

## 12. UI, API, and MCP (Detail in `docs/architecture/ui-spec.md`, `docs/architecture/api-spec.md`, `docs/architecture/mcp-integration.md` — Stage 4 follow-up)

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-SYS-01 | MCP server calls REST API exclusively — never a direct DB connection; same permission/audit enforcement as a web session | Must | ADR-0011 |
| FR-SYS-02 | `mnpi_flag` projects excluded from MCP tool responses by default (see FR-SEC-06) | Must | Design §4-9-1(c) |
| FR-SYS-03 | Every numeric figure in the UI carries a source tooltip (assumption key, as_of, source, anchor_ref) | Should | Design §4-10 |
| FR-SYS-04 | Glossary tooltip, report-appendix auto-generation, `glossary:lint`, and MCP `lookup_term` all wired from day one — no glossary addition ships without a consuming surface | Must | ADR-0022 |
| FR-SYS-05 | Color-blind-safe RAG display (icon + label, never color alone) | Should | Design §4-2 |
| FR-SYS-06 | MCP tool contracts are explicit: typed `body` schemas for body-bearing tools (REST validation remains authoritative), `structuredContent` with `isError: true` on REST/MCP errors, MCP annotations, scope-aware OAuth `tools/list`, and owner-scoped async jobs (`start_job`/`get_job`/`cancel_job`) that preserve per-tool scope and human-only refusals; no direct DB access is added | Must (implemented 2026-12-17) | ADR-0234, `docs/designs/2026-12-17-mcp-contract-improvements-design.md` |

## 13. Deployment, Operations, Security

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-OPS-01 | Every migration tagged reversible-or-not at write time; backup runs immediately before, health check immediately after | Must | ADR-0014 |
| FR-OPS-02 | Irreversible migrations require joint release-engineer + dba sign-off | Must | ADR-0014 |
| FR-OPS-03 | Monthly recovery drill — a backup never restored is not a verified backup | Must | `docs/governance/ops-cadence.md` §1 |
| FR-OPS-04 | Concurrent-deal capacity (`min(reviewer_capacity/0.3, wall_group_compatible_assignments)`) recomputed fresh at the start of every review cycle, never a hardcoded default beyond the conservative floor of 1 | Must | `docs/governance/ops-cadence.md` §2, meeting M7-3 |

## 14. Requirements Explicitly Out of MVP Scope (Tier 2/3)

| Area | Rationale |
|---|---|
| Web UI + admin console | CLI can substitute for MVP operation |
| Auto-monitoring/alerting automation | Manual re-run substitutes in MVP |
| MCP server | Deferred until REST API is stable |
| Region profiles beyond KR/EU (initial) | US/CN/SEA already drafted but not the full MVP-critical set |
| Simulation/calibration sophistication beyond the base Monte Carlo | Base implementation sufficient for MVP |
| Governance KPI dashboard | Manual KPI tracking substitutes in MVP |
| Multi-language UI | Korean-only UI is MVP-sufficient |

## 15. Related

- `docs/governance/traceability-matrix.md` — clause-to-requirement-to-implementation-to-test mapping for the Must-priority rows above
- `docs/architecture/db-schema.md` — ERD realizing the tables named throughout this SRS
- `docs/pilots/` — the ten real-case pilots this SRS's pilot-sourced requirements (FR-*-0x referencing `docs/pilots/pilot-NNN-*.md`) trace back to

## 16. Implemented Requirements (2026-12-15 — ADR-0217 through ADR-0222)

> **Implemented (2026-12-15).** These requirements are implemented in the 2026-12-15 wave (migrations 0211–0220) and are part of current behaviour, except the S2–S8 reference baseline which is **Phase 1 implemented, Phase 2–3 pending**. S1 single-source pinning: `docs/designs/2026-12-14-s1-single-source-pinning-design.md` (implemented 2026-12-15), ADR `docs/adr/0217-s1-single-source-pinning.md`, decision record `docs/decisions/DEC-20261214-09.md`. Overseas financial sourcing: `docs/designs/2026-12-15-overseas-financial-sourcing-design.md` (implemented 2026-12-15), ADR `docs/adr/0218-overseas-financial-sourcing.md`, decision record `docs/decisions/DEC-20261215-01.md`. S1 data-source gate: `docs/designs/2026-12-15-s1-data-source-required-gate-design.md` (implemented 2026-12-15), ADR `docs/adr/0219-s1-data-source-required-gate.md`, DEC-20261215-06. S2–S8 S1 reference baseline: `docs/designs/2026-12-15-s2-s1-version-linkage-design.md` (Phase 1 implemented 2026-12-15; Phase 2–3 pending), ADR `docs/adr/0220-s2-s8-s1-reference-baseline.md`, DEC-20261215-05. S1 source horizon and legacy reference retirement: `docs/designs/2026-12-15-s1-reference-horizon-legacy-retirement-design.md`, ADR `docs/adr/0221-s1-source-horizon-and-legacy-reference-retirement.md`, DEC-20261215-03. S1 intake and rerun geography flow: `docs/designs/2026-12-15-s1-new-analysis-geography-value-chain-design.md`, `docs/designs/2026-12-15-s1-region-total-label-and-rerun-geography-design.md`, ADR `docs/adr/0222-s1-analysis-intake-and-rerun-geography-flow.md`, DEC-20261215-02/04. Status: designs implemented (2026-12-15); ADRs Accepted; specs implemented (S2 design Phase 1). Priority is `Must` for all sets.

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-S1-11 | An S1 run adopts ONE nearest eligible primary source; the 2026 anchor, top-down growth rate, external forecast and matrix structure descend only from it (a decomposition fallback may lend shares and segment growth rates, never its total) — no average anchor and no separate forecast source | Must (implemented) | Design §2–§4, ADR-0217 |
| FR-S1-12 | The adopted source's coherence is checked before save in CAGR space; a failure blocks when the composition comes from the primary itself, else the run is stored degraded with a label and a recorded human waiver; zero eligible sources blocks with no version and an append-only failure record | Must (implemented) | Design §2.2 (5), §3.6, §8.2 |
| FR-S1-13 | The region axis is the adopted source's own taxonomy, and country-level values published by that source are captured (unit, currency, year, basis, stated/derived) against ISO 3166-1 alpha-2 and reconciled with the source's own total | Must (implemented) | Design §5–§6 |
| FR-S1-14 | One market geography per run (domestic = KR, or global), required on a new analysis and inherited by rerun; it gates source eligibility, the external reference, the region axis, the growth model and the qualitative sections, and there is no combined "both" run | Must (implemented) | Design §7, D-17–D-26 |
| FR-S2-09 | S2 target scope and entry-market derivation use the pinned S1 version's region axis as their canonical vocabulary behind one validator (PUT route, parser, FK read), and country options are offered only where stored country data exists | Must (implemented) | Design §6.6, ADR-0217 |
| FR-S1-15 | A primary S1 anchor candidate must have external grounding (verified web/research source or valid human-recorded external reference); LLM prior/recollection is never a primary anchor, forecast fallback, region prior or uniform-split justification. Zero grounded candidates fails with `data_source_required`, no waiver in v1, stores no version and does not bump `version_no`; ungrounded existing versions are quarantined (never deleted), analyses with zero grounded versions enter `data_source_required`, and read guards exclude quarantined versions | Must (implemented) | Design `2026-12-15-s1-data-source-required-gate-design`, ADR-0219 |
| FR-S1-16 | S1 candidate basis-year horizon is forward +5 / backward −4 from 2026 (future forecast target year uncapped); a legacy incomplete recorded reference (missing base year/size/market geography) is never backfilled and fails closed with `reference_legacy_incomplete` until explicitly retired via the record-preserving supersede | Must (implemented) | Design `2026-12-15-s1-reference-horizon-legacy-retirement-design`, ADR-0221 |
| FR-S1-17 | New S1 analyses confirm market geography in the intake form before value-chain candidate selection; linked-industry candidates are selectable and queued in both modes (reused primary never skips; locked candidates excluded from the 5-item cap); every rerun offers the geography step, requires a reason to change a stored scope (audited `scope_changed`) and declares legacy NULL explicitly; region-sum rows are labeled total; SECTION_SCOPE falls back to a single jurisdiction and dedupes identical rows | Must (implemented) | Designs `2026-12-15-s1-new-analysis-geography-value-chain-design`, `2026-12-15-s1-region-total-label-and-rerun-geography-design`, ADR-0222 |
| FR-S2-10 | S2–S8 read S1 through one canonical opportunity pin (`opportunity.sizing_version_id`) with synchronized `entry_market` mirror and derivation snapshot; downstream artifacts snapshot the baseline (migration 0219), auto-follow structurally freezes after seven artifact kinds, staleness/impact diff is computed on read (`GET /api/opportunities/{id}/s1-reference`) and legacy rows stay unrecorded; explicit rebase/re-derivation/gate 409 enforcement/S8 re-adoption are Phase 2–3 pending | Must (Phase 1 implemented; Phase 2–3 pending) | Design `2026-12-15-s2-s1-version-linkage-design`, ADR-0220 |
| FR-OVS-01 | Overseas company financial facts come only from official filing systems (tier A regulator filing systems, v1 `sec_edgar` enabled; other jurisdictions reserved as registry rows). Aggregator sites (tier C) are schema-only/unverified and excluded; general web content and LLM estimates (tier D) are never a financial fact and receive no `md_source` row; missing data is recorded as missing with a reason, never estimated | Must (implemented) | Design §2, §7, §10.1; ADR-0218 |
| FR-OVS-02 | Every `fact_financial_statement` fact carries full provenance: source id + matching reliability grade (A/B/C, trigger-enforced), filing id/url/date/kind/accepted_at and amendment/supersession state, `period_start`/`period_end`/`period_kind`/`fiscal_year`/`fiscal_period`/`duration_days`, `currency` FK `md_currency` and `unit_code` FK `md_unit` (scale from `md_unit.scale`), accounting standard, XBRL dimensions/scope (`dimensions_json`, `dimension_scope`, `is_consolidated`), `stated`/`derived` with structured `derivation_json`, `unit_kind`, `verification_state`, and exact-integer `value` (non-integer rejected, never truncated) | Must (implemented) | Design §4.3–§4.4, §5.1–§5.2; ADR-0218 |
| FR-OVS-03 | `fact_financial_statement` is a new additive table with the unique fact key `(source_id, filing_id, concept_tag, dimensions_hash, period_start, period_end, currency, unit_code, fact_origin)`; every financial consumer reads only through the `vw_financial_statement_eligible` view (A/B grade matching `md_source`, `verified`, active, dimensionless, consolidated; tier C/`html_extracted`/`unparseable`/inactive/superseded excluded), enforced by a read-seam guard test; S1 `fact_market_country_observation` and S2 `fact_financial_statement` are disjoint fact families | Must (implemented) | Design §5.2, §6.2, §7.1–§7.2; ADR-0218 |
| FR-OVS-04 | Entity resolution is deterministic (normalised exact single match) or asks a person to choose from recorded candidates (`ambiguous`); unresolved/`no_official_source`/`JURISDICTION_MISSING`/`IDENTIFIER_NOT_FOUND` are recorded with candidates and a single 16-value reason-code enum; resolution attempts, fetch attempts, failures and the cache (`financial_source_cache`, TTL 24h index / 30d filing) are append-only/retained records, and no failure mode is filled by an LLM estimate | Must (implemented) | Design §2.4, §3, §4.5, §10.1–§10.2; ADR-0218 |
| FR-OVS-05 | Master-data foundation: `md_company` gains nullable `country_iso` (FK `md_country`), `ticker`, `exchange`, `listing_jurisdictions_json` (validated on PATCH, audit `COMPANY_JURISDICTION_UPDATED`); `md_source_registry` records tier/tier_state/adapter/hosts/ToS/license/attribution/rate limits/approval evidence (manifest-seeded, PM + owner approval); `md_country` full ISO seed, `md_currency` ISO 4217 expansion and `md_unit` currency/scale are shared prerequisites from the S1 migration; fees are stored in the filing currency with no FX at capture, and conversion requires a recorded rate or fails with `FX_RATE_MISSING` | Must (implemented) | Design §2.2–§2.3, §4.5, §5.2, §6, §9.1, §12; ADR-0218 |
| FR-OVS-06 | The domestic DART path is unchanged: `dart-client.ts`, `dart-financial-facts.ts`, `fact_financial` (raw KRW value convention), its rows/indexes/CHECKs and existing ratio calculations are not modified and receive no backfill; overseas facts never mix into `fact_financial` sums | Must (implemented) | Design §1.1, §5.1, §6.1, §12; ADR-0218 |

## 17. Implemented Requirements (2026-12-15 — ADR-0223 and ADR-0224)

> **Implemented (2026-12-15).** These requirements are implemented and part of current behaviour. S1 search and source acquisition: `docs/designs/2026-12-15-s1-search-source-acquisition-design.md` (approved by the user 2026-12-15; implemented 2026-12-15; no separate DEC), ADR `docs/adr/0223-s1-external-source-search-and-citation-verification.md`, migrations `0221_s1_extra_search_queries.sql` and `0222_llm_call_log_detail.sql`. S1 industry deletion policy: `docs/designs/2026-09-14-s1-industry-delete-cascade-design.md` (2026-12-15 revision), ADR `docs/adr/0224-s1-industry-deletion-policy.md` (no migration). Status: designs implemented (2026-12-15); ADRs Accepted; specs implemented; priority `Must`.

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-S1-18 | S1 search uses market-aware locale routing (domestic kr/ko, global us/en or target country, fallback recorded), deterministic base-year query templates plus numeric-free LLM query expansion (failure falls back deterministically), up to three retry rounds with query/candidate/fetch/LLM/deadline budgets and URL dedupe, a hint-only trusted-domain registry, and an opt-in memory search cache (`S1_SEARCH_CACHE_ENABLED`, default off); Naver Search API and DART/ECOS/KOSIS/data.go.kr connectors are not wired in this implementation | Must (implemented) | Design `2026-12-15-s1-search-source-acquisition-design` §11, ADR-0223 D-1–D-4 |
| FR-S1-19 | S1 source extraction fetches top candidates through SSRF-safe, robots-respecting public-page fetching (HTML/table/PDF via optional `unpdf`), stores only short quotes and metadata (no fetched full text/secret), verifies quotes and numeric grounding on snippet and full-text paths, normalizes market scope/period/unit with FX required when converting, deduplicates republished documents, and performs citation snowballing to original sources (max depth 2, 5 refs/doc, shared budget, lineage) where unverified cited claims are never promoted; `data_source_required` fail-closed behavior and version rules are unchanged | Must (implemented) | Design §11, ADR-0223 D-5–D-8, D-11, D-14 |
| FR-S1-20 | Step 5-B external forecasts are accepted only from the same primary report (strict URL/report-ID identity) and must be coherent with the primary source's base size/year/stated CAGR within the existing 1.5 pp/yr tolerance; rejected items are saved as `consistency.warnings[]` (`forecast_source_mismatch` or `forecast_incoherent`), never used for external forecast/calibration, and rendered as an amber warning with details; `search_diagnostics` exposes the scrubbed latest search failure to readers, and `POST /analyses/:id/search-assist` (write role, rate-limited, audit summary only, no auto-save) plus `extra_queries` (migration 0221, audit summary only, cleared after success) let a person supply sources manually via the existing external-reference/rerun paths | Must (implemented) | Design §11.2, ADR-0223 D-9/D-10, decision on incident hardening |
| FR-S1-21 | Search/LLM observability: S1 has a `data-source-acquisition` flow activity with stable prompt purposes (`s1.search_query_expand`, `s1.search_excerpt_extract`, `s1.search_reference_verify`), each run has a `search_run_id` linking failure diagnostics and `llm_call_log.detail_json` (migration 0222, sanitized metadata ≤2,000 chars only + purpose index), and `/api/flows/runs` exposes activity/purpose/stage filters, attribution details, `usageByActivity`/`byPurpose`, and visibility-scoped scrubbed `searchRuns`; invalid `extra_queries` answer 400, missing migration 503, stale active runs recover with audit | Must (implemented) | Design §11, ADR-0223 D-15–D-18, D-13 operational addition |
| FR-S1-22 | S1 industry deletion is three-tier: S1-only industries delete all S1 rows, links (including retired proxy links) and project bindings in one transaction with cascade counts audited (`industry_delete`); industries with only unpromoted S2 opportunities (matched by industry_id or legacy market_scope name) cascade those opportunities and their transitive S2/S3 derivative rows with confirmation and audit; promoted opportunities, their projects, or confirmed business-case/gate-baseline/entry-market/s5-plan-pin usages block fail-closed with 409 `industry_in_use` (`details.reason=promoted_usage`, usage id lists) and delete/unlink nothing; running analyses still answer 409 `analysis_running`; no schema migration | Must (implemented) | Design `2026-09-14-s1-industry-delete-cascade-design` (2026-12-15 revision), ADR-0224 |

## 18. Implemented Requirements (2026-12-15 — ADR-0225 and ADR-0226)

> **Implemented (2026-12-15).** These requirements are implemented and part of current behaviour. Source-domain registry: design `docs/designs/2026-12-15-s1-search-source-acquisition-design.md` §11.5 (W1–W3), ADR `docs/adr/0225-s1-source-domain-registry-admin.md`, migration `0223_s1_source_domains.sql` (**added in code and tests; not applied to the live database in this wave**). Industry metadata: design `docs/designs/2026-12-15-mcp-industry-ksic-update-design.md`, ADR `docs/adr/0226-s1-industry-ksic-partial-update-and-mcp-tool.md` (no migration). Display follow-up: design `2026-12-14-s1-geographic-splits-design` (2026-12-15 implementation follow-up section).

| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-S1-23 | The S1 trusted source-domain registry is manageable by an admin at runtime: additive table `s1_source_domain` (migration 0223, 8 categories including `financial_disclosure`, 101 seed rows mirroring `s1-source-domains.json`, per-row `source` seed/admin/learned, `active` soft toggle, a domain unique across active **and** inactive entries) behind admin-only APIs (`GET|POST /api/admin/source-domains`, `PATCH /api/admin/source-domains/{id}`, `GET /api/admin/source-domains/candidates`), audited as `s1_source_domain.create` / `.update` with changed field names only. There is no DELETE route — deactivation is `PATCH {active:false}`. Candidate suggestions (unregistered `market_external_reference` hosts) never auto-register. The runtime reads active rows through a content-signature cache with explicit invalidation, falls back to the shipped JSON when the table is missing or empty, and returns an empty registry when every row is deactivated; the registry remains a query/ranking/Playwright-fallback **hint** and never an exclusion filter. The admin routes and screen are never MCP-exposed | Must (implemented) | Design `2026-12-15-s1-search-source-acquisition-design` §11.5, ADR-0225 |
| FR-IND-01 | `PATCH /api/market-overview/industry/{industryId}` is a partial update of `name_ko`, `ksic_code` and `pinned`: any non-empty subset is accepted, an omitted `ksic_code` preserves the stored value, an explicit `null` or empty string clears it, `name_ko` is optional when only the code or the pin is set (blank/invalid when supplied → 400 `invalid_request`), an invalid code answers 400 `invalid_ksic_code`, a code already assigned elsewhere answers 409 `code_in_use`, a non-boolean pin answers 400 `invalid_request`, and the response is the updated row including `pinned`; analysts+ write and `admin` is refused (403 `role_forbidden`) | Must (implemented) | Design `2026-12-15-mcp-industry-ksic-update-design`, ADR-0226 |
| FR-IND-02 | The industry metadata partial update is reachable through the shared MCP registry as `update_market_industry` (write scope, `PATCH /api/market-overview/industry/{industryId}`, body hint instructing callers to send only changed fields), with its route declared in the in-process route table so it resolves on both transports; the tool inherits the token owner's role and no admin token can use it | Must (implemented) | Design `2026-12-15-mcp-industry-ksic-update-design`, ADR-0226, ADR-0154 |
| FR-IND-03 | A user-supplied market data source can be registered for an industry through the shared MCP registry as `record_market_external_reference` (write scope, `PUT /api/market-overview/industry/{industryId}/external-reference`, body forwarded unchanged and validated only by the route, route declared in the in-process route table so it resolves on both transports); the stored reference is a human-recorded reference (`captured_from "user"`, `created_by` = the calling user) audited as `market_external_reference.set`, the tool inherits the token owner's role (read-only token refused, viewer `403 role_required`, admin `403 role_forbidden`), and the supersede handler is not exposed | Must (implemented) | Design `2026-12-15-mcp-record-market-external-reference-design`, ADR-0227, ADR-0154 |
| FR-IND-04 | `md_industry.name_en` follows the Korean name: a new industry gets a suggested English name (explicit `name_en` wins), `PATCH …/industry/{industryId}` accepts `name_en` (string or `null` = suggest) and re-suggests it on a `name_ko` change only when the stored value is not human-set; S1 English queries use it and never contain display tags such as `[demo]`; an unavailable suggestion never blocks or corrupts the write | Must (implemented) | Design `2026-12-15-industry-name-en-auto`, ADR-0229, ADR-0226 |
| FR-UI-01 | S1 4-B (demand pipeline) and 5-B (regulatory comparison) tables apply a **display-only** geography normalization for a global analysis: Korea-only rows are excluded (4-B keeps explicit `scope:"global"` programme rows with `koreaRole`; 5-B keeps rows that name Korea and another jurisdiction), legacy untagged rows receive a display-only overseas region from a deterministic mapping, multi-region/unmatched rows stay unclassified, and grouping is forced whenever any entry survives. Domestic and geography-unknown contexts render unchanged; stored version payloads are never rewritten, and the pipeline prompt/parser global filtering is explicitly **not** part of this requirement | Should (implemented) | Design `2026-12-14-s1-geographic-splits-design` (2026-12-15 follow-up) |
