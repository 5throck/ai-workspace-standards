---
title: "Green Field training scenario — gf-s1-s12 (instructor and operator companion)"
lang: en
doc_type: training-scenario
updated: "2026-12-20"
review_status: reviewed
---

# Green Field training scenario — gf-s1-s12 (instructor and operator companion)

> **Current implementation note (2026-12-21)** — Brown Field practice checkpoints (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`) and Green Field practice checkpoints (`gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) are implemented. Practice runs seed one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped to that copy; showcase runs seed one shared read-only deal with `learners` fixed to 1. The capture pipeline is parameterized by scenario and locale, uses training persona logins, and supports per-entry and manifest-level locale metadata; training capture manifests live under `training/captures/`. Training-profile suppression is implemented; UI catalogs are Korean and English only and scenario narrative is not yet seeded into `localized_content`. Manual isolation remains recommended defense in depth — see [setup.md](../setup.md). The showcase is read-only by convention: ownership triggers are dropped after apply, so post-apply learner writes are outside the ledger.

## 1. Scenario overview — gf-s1-s12

| Field | Value |
|---|---|
| Scenario id | `gf-s1-s12` |
| Track | Green Field (`greenfield`) |
| Mode | `showcase` (practice checkpoints also available as separate scenarios) |
| Version | `1.0.0` (catalog: `app/web-next/lib/training/catalog.ts`) |
| Checkpoint | none (showcase) |
| Seeded lifecycle | Green Field S1–S5 and S8–S12 complete; S6 and S7 skipped |
| Expected gates | Opportunity: `screening=go`, `pre_fs=go`. Project: `fs=go`, `dd=go`, `entity_ic=go`, `group_ic=go` |
| Expected process state | Opportunity stages up to S7 complete or skipped (S6/S7 skipped); project current stage `null`; no blockers |
| Ledger module attribution | `gf-showcase` (single module id recorded for all apply-time rows) |
| Entity ID namespace | Fixed seed IDs `demo-gf-*` (the design target `trn-gf-r<seq>-...` run-scoped IDs are not implemented yet; re-apply/reset reuses retained immutable rows) |
| Active run constraint | One active run per scenario id (partial unique index); `learners` is forced to 1 for showcase |
| Apply locale | Sets `requested_locale` and account `preferred_locale`; `ko`/`en` are registered today, `ja` requires the pending `md_locale` row; `localized_rows` is `0` (no `localized_content` seeding yet) |
| Committee demo | None seeded for Green Field in this slice (no committee sessions are created; the design's Green Field route-steering session is a target, not seeded) |

## 2. Accounts and credentials

Applying `gf-s1-s12` creates ten accounts and returns six one-time credentials (the five learner personas plus the training admin). The four legacy seed fixtures are disabled, no-login accounts with an unusable password hash and receive no credentials.

| Persona | Account id | Kind | Role | Project role | Human-role grant | Notes |
|---|---|---|---|---|---|---|
| Lead | `trn-gf-s1-s12-lead` | learner | analyst | lead | — | Primary deal-lead account; member of `demo-gf-project` |
| Analyst | `trn-gf-s1-s12-analyst` | learner | analyst | member | — | DD checklists, evidence, reviews; project member |
| Viewer | `trn-gf-s1-s12-viewer` | learner | viewer | member | — | Read-only tour; project member |
| Entity reviewer | `trn-gf-s1-s12-entity-reviewer` | learner | analyst | member | `entity-ic-reviewer` | Reviewer role demonstration; project member |
| Group reviewer | `trn-gf-s1-s12-group-reviewer` | learner | analyst | member | `group-ic-reviewer` | Reviewer role demonstration; project member |
| Training admin | `trn-gf-s1-s12-admin` | admin | admin | — | — | Admin-console exercises only; blocked from business screens (ADR-0146) |
| Seed maker fixture | `demo-seed` | system fixture | analyst | lead | — | Disabled no-login fixture; existing seed actor for seeded acts; no credentials |
| Entity reviewer fixture | `demo-entity-reviewer` | system fixture | analyst | member | `entity-ic-reviewer` | Disabled no-login fixture; no credentials |
| Group reviewer fixture | `demo-group-reviewer` | system fixture | analyst | member | `group-ic-reviewer` | Disabled no-login fixture; no credentials |
| Admin fixture | `demo-admin` | system fixture | admin | — | — | Disabled no-login fixture; no credentials |

- All learner/admin accounts are created `active` with `must_change_password = 1`; the temporary passwords are CSPRNG-generated and returned once with `Cache-Control: no-store` in the credentials dialog (copy / client-side CSV download). Closing the dialog discards them.
- Memberships use `need_to_know_basis = 'training scenario gf-s1-s12/<run_seq>'`; project role is `lead` for the lead and `member` for the other learner personas.
- The legacy seed fixtures are recorded as training-owned system fixtures. The design's `system-{scenario_id}-...` fixture naming and the applying-admin audit attribution rewrite are pending; these legacy fixtures remain the recorded actors of seeded rows. Because Brown Field and Green Field share the same legacy fixture ids, only one scenario's active run is needed to keep them recorded as training-owned fixtures; removing a run leaves a shared fixture account undisabled while another active run still owns it.
- Re-apply/reset resets all six learner/admin passwords (including `trn-gf-s1-s12-admin`, invalidating earlier admin passwords) and re-enables disabled accounts. Removal revokes grants and memberships first, disables accounts and keeps them as history.

## 3. Seeded entities and expected state

| Stage | Screens / tabs / routes | Seeded entities and fixed IDs | Expected state / gates | Exercise and expected outcome | Wiki manual page | Capture reference (design target) |
|---|---|---|---|---|---|---|
| S1 | `/deals/demo-gf-opportunity/s1`, `/market`, `/process/S1`, deal tab S1 | `demo-gf-industry` (S1-S12 greenfield demo industry), `demo-gf-company` (newco company), analysis `demo-gf-analysis`, version `demo-gf-analysis-v1` with a full sizing matrix (anchor, segments, regions, CAGR, chain grade B, competitive structure, limitations) | S1 complete; analysis readable with confidence grade B and downstream cap explainable; sizing correction / S1 evidence-review exception rows are not seeded in this slice | Open the S1 tab and `/market`; read the seeded matrix, limitations and chain-grade-B confidence cap. Expected: the analysis renders with limitations and a B-grade source cap; no blockers | [S1 market analysis](../../../wiki/ko/20-공통-S1-시장분석.md) | `s1-01..04`, `s1-evidence-review` (target) |
| S2 | `/deals/demo-gf-opportunity/s2`, `/opportunities`, `/process/S2` | `demo-gf-opportunity` (status `selected`, synergy score 55, target universe and capability gap JSON, linked to `demo-gf-analysis-v1` with target scope), entry-market/opportunity factor surfaces read from the opportunity | S2 complete; opportunity registered; entry market linked to the sized version and target scope recorded | Open `/opportunities` and S2; trace the opportunity, entry-market link and factor/derivation surfaces. Expected: the opportunity is visible with its target scope and sizing link; no blockers | [S2 opportunity discovery](../../../wiki/ko/21-공통-S2-기회-발굴.md) | `s2-01..03` (target) |
| S3 | `/deals/demo-gf-opportunity/s3`, `/synergy`, `/our-company`, `/process/S3` | Synergy analysis `demo-gf-synergy` on the opportunity (score 55, confirmed rationale, confirmation timestamp/by), capability-gap rows on the opportunity; our-company reference surfaces | S3 complete; synergy score confirmed with a non-empty rationale; capability-gap register present; opportunity `selected` | Open S3, `/synergy` and `/our-company`; read the synergy score, linkage/rationale and capability gap. Expected: confirmed score 55 with rationale; our-company context reachable | [S3 synergy and strategic fit](../../../wiki/ko/22-공통-S3-시너지-전략적-적합성.md) | `s3-01..03` (target) |
| S4 | `/deals/demo-gf-opportunity/s4`, `/route-decision`, `/process/S4`, deal tab S4 | Route decision `demo-gf-route` (greenfield route with self-establishment entry; intent and rationale recorded) with criterion score rows `demo-gf-route-score-<criterion>`; deal-shape verdict `demo-gf-dealshape`; opportunity gates `screening=go`, `pre_fs=go` | S4 complete; `screening=go`, `pre_fs=go`; deal-shape verdict present; no committee sessions are seeded for Green Field in this slice | Open S4 and `/route-decision`; read the route decision, scores and deal-shape verdict. Expected: greenfield route with scored criteria and a recorded verdict; `screening=go` and `pre_fs=go` on the opportunity; committee history is not seeded on Green Field | [S4 route decision](../../../wiki/ko/23-공통-S4-진출방식-결정.md) | `s4-01..03` (target) |
| S5 | `/deals/demo-gf-opportunity/s5`, `/greenfield`, `/process/S5`, deal tab S5 | Greenfield assessment `demo-gf-assessment` (entry strategy build + hire, alternatives considered, rationale, capability gaps, entry-market steps linked to the route decision); **no S6/S7 data** | S5 complete; `pre_fs=go`; S6/S7 skipped; S6/S7 routes absent or not applicable | Open S5 and `/greenfield`; read the entry strategy, alternatives and capability-gap table. Expected: S5 assessment visible with the Green Field entry strategy; S6/S7 stages read skipped and carry no target data | [Green Field S5 entry](../../../wiki/ko/40-그린필드-S5-자체-진출.md) | `s5-01..03` (target) |
| S8 | Project overview `/projects/demo-gf-project`, business-case tabs (`overview`, `goals`, `technical`, `financial` with subtabs, `decision`; **no `targets` tab**), `/wacc`, `/financial-analysis`, `/charter`, `/milestones`, project S8 tab | Business-case model generated by the real `generateBusinessCases` generator (project-level subject, market-capture anchor, `market_forward` variant with `target_id = NULL`), adoption run `demo-gf-adoption-run`, valuation run `demo-gf-run`, confirmed WACC session (`kind=user`, subject `project_newco`), site announcement `demo-gf-site-announcement`, dimension input `demo-gf-infra-plan-finalized` (`infra.plan_finalized = yes`), charter draft (`charter_confirmed_at` set), milestones (`demo-gf-milestone-establish`, `demo-gf-milestone-plant`, `demo-gf-milestone-breakeven`) | S8 complete; `fs=go`; kill criteria #5 and #10/#11 read clean; `targets` tab hidden; WACC confirmed | Open the business-case tabs, `/wacc`, charter and milestones; read the generated case and its adoption, confirm the `targets` tab is hidden. Expected: adopted case readable, WACC confirmed, `fs=go`, no `targets` tab, site announcement/infra evidence present | [Green Field S8 business case](../../../wiki/ko/41-그린필드-S8-사업성-분석.md), [common S8](../../../wiki/ko/30-공통-S8-사업성-분석.md) | `s8-gf-01` (target) |
| S9 | `/projects/demo-gf-project/dd`, `/proxy-chain`, hidden `/interviews`, `/comp-parity`, `/customer-coc`, `/risk-heatmap`, project S9 tab | Greenfield DD checklist custom item `demo-gf-dd-custom` and state rows `demo-gf-dd-*` (including non-pass and not-applicable rows with reasons), Greenfield DD findings/interviews/risk heatmap, site candidate `demo-gf-site-candidate-1` with infrastructure assessment, pre-IC permit and incentive captures with clawback terms (seeded by the greenfield evidence seed) | S9 complete; `dd=go`; Greenfield DD scope (no six M&A validators); site/permit/incentive evidence present | Open the DD workspace, `/proxy-chain` and hidden routes; read the Greenfield DD checklist, non-pass/NA rows and site/permit/incentive evidence. Expected: Greenfield DD scope without the six M&A validators; site candidate and pre-IC captures visible | [Green Field S9 due diligence](../../../wiki/ko/42-그린필드-S9-실사.md) | `s9-gf-01`, `gf-sites`, `gf-permits`, `gf-incentives` (target) |
| S10 | `/projects/demo-gf-project/deal-structure`, `/debt`, more `/incentives`, `/sites`, `/permits`, project S10 tab | Execution structure hypothesis `demo-gf-structure`, financing sources and uses `demo-gf-fin-*` with `evidence_kind`/`evidence_ref` reconciled to the adopted case capex, debt/covenant schedule, site rows `demo-gf-site-1..2`, pre-IC permit/incentive captures, execution-baseline entries recorded | S10 complete (no gate); baseline entries recorded and reconciled; uses reconcile to the adopted investment within tolerance; DSCR/headroom threshold met | Open deal structure, `/debt`, sites, permits and incentives; read the funding sources/uses with evidence and the baseline/tranche state. Expected: four-axis structure and funding evidence visible; site/permit/incentive evidence linked; no gate at S10 | [Green Field S10 execution baseline](../../../wiki/ko/43-그린필드-S10-실행-기준선.md) | `s10-gf-01..03` (target) |
| S11 | `/projects/demo-gf-project/ic-review`, reports, hidden `/share`, `/agent-runs`, `/charter`, project S11 tab | Entity IC and group IC decisions with snapshots and countersigns, condition precedent created at entity_ic and cleared by the group reviewer, confirmed execution baseline, five `entity_establishment_step` rows `demo-gf-est-*` all done (origin internal), business-unit formation checklist item, project classification `greenfield`/`internal` | S11 complete; `entity_ic=go`, `group_ic=go`; baseline confirmed; establishment steps done; no closing/PMI kickoff (Green Field); IC committee minutes are not seeded in this slice | Open IC review, reports, share/agent-runs/charter and the establishment panel; read decisions, countersigns, cleared condition and establishment steps. Expected: both IC decisions GO with countersigns, closed condition precedent, confirmed baseline and five completed establishment steps; `fs=go`/`dd=go` precede them | [Green Field S11 establishment execution](../../../wiki/ko/44-그린필드-S11-설립-실행.md), [common S11](../../../wiki/ko/33-공통-S11-투자심의와-실행.md) | `s11-gf-01` (target) |
| S12 | `/projects/demo-gf-project/portfolio`, more `/partnership`, `/process`, `/timeline`, `/backtest`, `/milestones` (**no `/pmi` tab**), `/portfolio-view`, project S12 tab | Venture scorecard run recorded through the sanctioned service (`revenue_vs_case = 105` vs target 100, `headcount_vs_plan = 11` vs target 10, both `on_target`), transition decision `demo-gf-transition` (`graduate_to_core`), execution baseline variance rows, milestone register (`demo-gf-milestone-establish`, `-plant`, `-breakeven`), backtest data, portfolio entry | S12 complete (no gate); PMI tab hidden (`stageTabGroupsFor`); scorecard recorded; variance vs execution baseline present | Open portfolio, more menu and `/portfolio-view`; confirm the PMI tab is absent, read the scorecard/transition, milestones, backtest and timeline. Expected: no `/pmi` tab on Green Field; scorecard and transition decision readable; milestones populated | [Green Field S12 post-management](../../../wiki/ko/45-그린필드-S12-사후-관리.md), [common S12](../../../wiki/ko/34-공통-S12-사후-관리.md) | `s12-gf-01` (target) |

## 4. Gate and exception coverage

### 4.1 Expected gate states

| Carrier | Gate | Expected status |
|---|---|---|
| Opportunity (`demo-gf-opportunity`) | `screening` | `go` |
| Opportunity (`demo-gf-opportunity`) | `pre_fs` | `go` |
| Project (`demo-gf-project`) | `fs` | `go` |
| Project (`demo-gf-project`) | `dd` | `go` |
| Project (`demo-gf-project`) | `entity_ic` | `go` |
| Project (`demo-gf-project`) | `group_ic` | `go` |

Skipped stages: S6 and S7. Project current stage is `null` with no blockers.

### 4.2 Seeded exception and negative-path evidence

| Evidence | Seeded state | Exercise and expected outcome |
|---|---|---|
| Cleared condition precedent | An `entity_ic` GO creates a condition (`clear_by = group_ic`, site permit schedule confirmation) and the group reviewer clears it before the `group_ic` GO | Open the condition/IC review; read the condition text, clearer and cleared state. Expected: condition displayed as closed, not open |
| Countersigned IC decisions (maker/checker) | `entity_ic` and `group_ic` GO decisions are countersigned by distinct fixture grant holders (`demo-entity-reviewer`, `demo-group-reviewer`) | Open IC review/gate history; verify maker and checker are distinct and both countersigns exist. Expected: both IC GOs show countersigns |
| Cleared infrastructure minimum | Site candidate `demo-gf-site-candidate-1` carries a complete four-flag infrastructure assessment (wastewater, power, industrial water, logistics all sufficient), clearing the carried zero-site halt criterion at `fs` | Open site candidate/DD context; verify the four-flag assessment is complete. Expected: carried infrastructure criterion reads cleared at `fs` |
| Case classification present | Project classification `greenfield`/`internal` is recorded so the entity_ic exit kill criterion (`origin_classification_missing_at_entity_ic_exit`) is satisfied | Open project classification/context; verify the classification exists. Expected: no missing-classification blocker at `entity_ic` |
| Non-pass and not-applicable DD rows | The DD workspace seeds a non-pass row with a reason and a not-applicable row with a note (plus custom item `demo-gf-dd-custom`) | Open the Greenfield DD checklist; locate the non-pass and NA rows. Expected: reasons/notes readable and the checklist state preserved |
| Site, permit and incentive evidence | The Greenfield seed captures a site announcement, `infra.plan_finalized = yes` dimension input, site candidates, and pre-IC permit/incentive captures with clawback terms adopted by the S11 baseline | Open the S9/S10 site, permit and incentive routes; read the captured evidence. Expected: site/permit/incentive evidence present with clawback terms |

**Not seeded in this slice (design targets):** a secondary ignored/killed opportunity, HOLD-before-GO, waiver or rejected waiver, divergence record, kill-criteria override, stale gate, pending countersign exception deal, conditional-approval exception deal, RAG data-confidence-cap exception, S1 evidence-acquisition review exception, unknown data confidence, IC committee sessions and the `gf-exceptions` module. Green Field seeds no separate exception deals and no committee sessions in this slice; do not present them as present in `gf-s1-s12`.

## 5. Exercise answer key

| Exercise id | Task | Expected answer / result |
|---|---|---|
| GF-01 | Locate the showcase deal and state its track stages | Opportunity `demo-gf-opportunity`, project `demo-gf-project`; S1–S5 and S8–S12 complete, S6/S7 skipped |
| GF-02 | State the S1 confidence grade and cap rule | Chain/data confidence grade B (no statistical hop, LLM-estimate source cap); confidence structurally caps the downstream RAG grade |
| GF-03 | Read the S3 synergy evidence | Synergy score 55, confirmed by a person with non-empty rationale; capability-gap register present; our-company context reachable |
| GF-04 | Explain the S4 route decision | Greenfield route `demo-gf-route` with self-establishment entry and criterion score rows; deal-shape verdict `demo-gf-dealshape`; no committee sessions are seeded for Green Field in this slice |
| GF-05 | Read the S5 entry strategy | Greenfield assessment `demo-gf-assessment` (build + hire, alternatives, rationale, capability gaps); `pre_fs=go`; S6/S7 skipped and no target data; `targets` tab absent at S8 |
| GF-06 | Read S8 business case and WACC | `fs=go`; business case generated project-level (`market_forward`, no target axis) and adopted; WACC confirmed `kind=user` with subject `project_newco`; site announcement and `infra.plan_finalized = yes` present; `targets` tab hidden |
| GF-07 | Verify S9 DD scope and evidence | `dd=go`; Greenfield DD checklist with non-pass/NA rows and six-validator M&A checks not present; site candidate with four-flag infrastructure assessment; pre-IC permit/incentive captures visible |
| GF-08 | Read S10 funding and baseline evidence | No gate; structure `demo-gf-structure`; sources/uses `demo-gf-fin-*` carry `evidence_kind`/`evidence_ref` and reconcile to the adopted case capex; site/permit/incentive evidence and baseline entries readable |
| GF-09 | Verify S11 IC decisions and establishment | `entity_ic=go` and `group_ic=go` with countersigns; cleared condition precedent; execution baseline confirmed; five establishment steps done; no closing/PMI kickoff; IC committee minutes are not seeded in this slice |
| GF-10 | Verify S12 post-management | No `/pmi` tab; venture scorecard recorded (`105` vs `100`, `11` vs `10`, on target); transition decision `demo-gf-transition` (`graduate_to_core`); milestone register (`establish`, `plant`, `breakeven`); backtest and timeline readable |
| GF-11 | Find seeded exception/negative-path evidence | Cleared condition precedent, maker/checker IC countersigns, cleared four-flag infrastructure candidate, recorded case classification, non-pass/NA DD rows, site/permit/incentive evidence; no killed secondary deal, HOLD, waiver or committee session is seeded |
| GF-12 | Explain provenance and admin separation | Rows are ledger-owned (`gf-showcase`) and excluded from gate-integrity KPIs; retained immutable/revoked rows remain after Remove; `trn-gf-s1-s12-admin` cannot open business routes (ADR-0146); "Seeded" badge/API flag and applying-admin audit actor rewrite are pending |

## 6. Manual, capture and documentation links

- **Existing wiki pages (user-manual target, currently Korean-only):** the stage table links the existing Korean wiki pages for S1–S4, S5, S8–S12, the Green Field and common pages, and the glossary/home entry is [`docs/wiki/ko/Home.md`](../../../wiki/ko/Home.md). Training-specific wiki pages, tokenized links and the `/wiki/training/<locale>/...` projection are not implemented yet; the admin page points to `docs/training/` as repository text.
- **Capture references:** the capture IDs in the stage table (`s1-01..04`, `s4-01..03`, `s5-01..03`, `s8-gf-01`, `s9-gf-01`, `gf-sites`, `gf-permits`, `gf-incentives`, `s10-gf-01..03`, `s11-gf-01`, `s12-gf-01`, and related `common-*` / `reports` / `share` / `agent-runs` / `charter` targets) come from the design's manual map. The scenario-parameterized capture pipeline (`capture-training.ts`) and training manifest resolution are implemented; training capture manifests live under `training/captures/` and the legacy `docs/wiki/ko/capture-manifest.json` remains supported.
- **Related training documents:** [setup.md](../setup.md), [guidelines.md](../guidelines.md), [Brown Field scenarios](brownfield.md), [training index](../../README.md) / [locale index](../README.md), [runbook](../../../runbooks/training-environment.md), design, ADR-0238, [Admin manual](../../../manuals/admin-manual.md), [Training instance manual](../../../manuals/training-instance-manual.md).

## 7. Track-specific limitations

- Practice checkpoints exist (see section 8) with one independent deal copy per learner (`{idPrefix}-l<nn>-...`) and scoped memberships; cohorts are dropped and showcase `learners` is fixed to 1.
- Fixed IDs: entity rows use `demo-gf-*` rather than run-scoped `trn-gf-r<seq>-...` IDs; re-apply/reset copies retained ledger rows from the previous removed run and reuses retained immutable rows.
- Committee coverage: Green Field seeds no committee sessions in this slice (the catalog sets `committeeDemo: false`); Brown Field is the only track with the three seeded committee sessions.
- Exception coverage: the cleared condition precedent, maker/checker countersigned IC decisions, cleared infrastructure candidate, recorded classification, non-pass/NA DD rows, and site/permit/incentive evidence are seeded; there is no killed secondary opportunity, waiver, HOLD-before-GO, full exception-module deal or committee session.
- The showcase is read-only by convention. Ownership triggers are dropped after apply, so edits learners make afterward are not ledger-owned and will not be removed by Remove; use Reset or restore the database between sessions.
- Localization is pending: no `localized_content` rows (`localized_rows: 0`), Korean/English UI only, Korean-only wiki, pending Japanese runtime/wiki; training docs are available in ko/en/ja.
- The "Seeded" API flag/UI badge and applying-admin audit actor rewrite are pending; explain provenance with the ledger and run history.

## 8. Practice checkpoints

All four Green Field practice checkpoints are implemented in the catalog and can be applied from `/admin/training`; each seeds per-learner deal copies (`{idPrefix}-l<nn>-...`) with scoped memberships.

### gf-practice-s4

Checkpoint S4: S1–S3 seeded complete, screening gate open, no S4 decision. Open learner acts: record the route decision (greenfield/integration) and record the screening and pre_fs gates. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).

### gf-practice-s5

Checkpoint S5: S1–S4 complete, `screening` GO, S5 assessment open. Open learner acts: complete the greenfield assessment and record the `pre_fs` gate. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).

### gf-practice-s8

Checkpoint S8: S1–S5 complete, `pre_fs` GO, S8 data ready with WACC session unconfirmed. Open learner acts: confirm WACC, adopt a case and record the `fs` gate. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).

### gf-practice-s11

Checkpoint S11: S1–S10 complete (S10 baseline entries recorded, confirmation open), gates through `dd` GO, IC sessions convened with unconfirmed minutes, S11 IC decisions open. Open learner acts: confirm the execution baseline (lead), confirm minutes (analyst), record entity_ic/group_ic decisions and countersigns, and confirm establishment steps. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).
