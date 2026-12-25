---
title: "Brown Field training scenario — bf-s1-s12 (instructor and operator companion)"
lang: en
doc_type: training-scenario
updated: "2026-12-20"
review_status: reviewed
---

# Brown Field training scenario — bf-s1-s12 (instructor and operator companion)

> **Current implementation note (2026-12-21)** — Brown Field practice checkpoints (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`) and Green Field practice checkpoints (`gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) are implemented. Practice runs seed one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped to that copy; showcase runs seed one shared read-only deal with `learners` fixed to 1. The capture pipeline is parameterized by scenario and locale, uses training persona logins, and supports per-entry and manifest-level locale metadata; training capture manifests live under `training/captures/`. Training-profile suppression is implemented; UI catalogs are Korean and English only and scenario narrative is not yet seeded into `localized_content`. Manual isolation remains recommended defense in depth — see [setup.md](../setup.md). The showcase is read-only by convention: ownership triggers are dropped after apply, so post-apply learner writes are outside the ledger.

## 1. Scenario overview — bf-s1-s12

| Field | Value |
|---|---|
| Scenario id | `bf-s1-s12` |
| Track | Brown Field (`brownfield`) |
| Mode | `showcase` (practice checkpoints also available as separate scenarios) |
| Version | `1.0.0` (catalog: `app/web-next/lib/training/catalog.ts`) |
| Checkpoint | none (showcase) |
| Seeded lifecycle | Brown Field S1–S4 and S6–S12 complete; S5 skipped |
| Expected gates | Opportunity: `screening=go`, `pre_fs=go`, `target_screening=go`. Project: `fs=go`, `dd=go`, `entity_ic=go`, `group_ic=go` |
| Expected process state | Opportunity stages up to S7 complete or skipped; project current stage `null`; no blockers |
| Ledger module attribution | `bf-showcase` (single module id recorded for all apply-time rows) |
| Entity ID namespace | Fixed seed IDs `demo-s1-s12-*` (the design target `trn-bf-r<seq>-...` run-scoped IDs are not implemented yet; re-apply/reset reuses retained immutable rows) |
| Active run constraint | One active run per scenario id (partial unique index); `learners` is forced to 1 for showcase |
| Apply locale | Sets `requested_locale` and account `preferred_locale`; `ko`/`en` are registered today, `ja` requires the pending `md_locale` row; `localized_rows` is `0` (no `localized_content` seeding yet) |
| Committee demo | Three finished turn-engine sessions on the opportunity: two S4 route-steering sessions (one resumed two-sitting meeting) and one S7 target-longlist-shortlist session |

## 2. Accounts and credentials

Applying `bf-s1-s12` creates ten accounts and returns six one-time credentials (the five learner personas plus the training admin). The four legacy seed fixtures are disabled, no-login accounts with an unusable password hash and receive no credentials.

| Persona | Account id | Kind | Role | Project role | Human-role grant | Notes |
|---|---|---|---|---|---|---|
| Lead | `trn-bf-s1-s12-lead` | learner | analyst | lead | — | Primary deal-lead account; member of `demo-s1-s12-project` |
| Analyst | `trn-bf-s1-s12-analyst` | learner | analyst | member | — | DD checklists, minutes, evidence; project member |
| Viewer | `trn-bf-s1-s12-viewer` | learner | viewer | member | — | Read-only tour; project member |
| Entity reviewer | `trn-bf-s1-s12-entity-reviewer` | learner | analyst | member | `entity-ic-reviewer` | Reviewer role demonstration; project member |
| Group reviewer | `trn-bf-s1-s12-group-reviewer` | learner | analyst | member | `group-ic-reviewer` | Reviewer role demonstration; project member |
| Training admin | `trn-bf-s1-s12-admin` | admin | admin | — | — | Admin-console exercises only; blocked from business screens (ADR-0146) |
| Seed maker fixture | `demo-seed` | system fixture | analyst | lead | — | Disabled no-login fixture; existing seed actor for seeded acts; no credentials |
| Entity reviewer fixture | `demo-entity-reviewer` | system fixture | analyst | member | `entity-ic-reviewer` | Disabled no-login fixture; no credentials |
| Group reviewer fixture | `demo-group-reviewer` | system fixture | analyst | member | `group-ic-reviewer` | Disabled no-login fixture; no credentials |
| Admin fixture | `demo-admin` | system fixture | admin | — | — | Disabled no-login fixture; no credentials |

- All learner/admin accounts are created `active` with `must_change_password = 1`; the temporary passwords are CSPRNG-generated and returned once with `Cache-Control: no-store` in the credentials dialog (copy / client-side CSV download). Closing the dialog discards them.
- Memberships use `need_to_know_basis = 'training scenario bf-s1-s12/<run_seq>'`; project role is `lead` for the lead and `member` for the other learner personas.
- The legacy seed fixtures are recorded as training-owned system fixtures. The design's `system-{scenario_id}-...` fixture naming and the applying-admin audit attribution rewrite are pending; these legacy fixtures remain the recorded actors of seeded rows.
- Re-apply/reset resets all six learner/admin passwords (including `trn-bf-s1-s12-admin`, invalidating earlier admin passwords) and re-enables disabled accounts. Removal revokes grants and memberships first, disables accounts and keeps them as history.

## 3. Seeded entities and expected state

| Stage | Screens / tabs / routes | Seeded entities and fixed IDs | Expected state / gates | Exercise and expected outcome | Wiki manual page | Capture reference (design target) |
|---|---|---|---|---|---|---|
| S1 | `/deals/demo-s1-s12-opportunity/s1`, `/market`, `/process/S1`, deal tab S1 | `demo-s1-s12-industry` (S1-S12 demo industry), `demo-s1-s12-company` (target company), analysis `demo-s1-s12-analysis`, version `demo-s1-s12-analysis-v1` with a full sizing matrix (anchor, segments, regions, CAGR, chain grade B, competitive structure, limitations) | S1 complete; analysis readable with confidence grade B and downstream cap explainable; sizing correction / S1 evidence-review exception rows are not seeded in this slice | Open the S1 tab and `/market`; read the seeded matrix, limitations and chain-grade-B confidence cap. Expected: the analysis renders with limitations and a B-grade source cap; no blockers | [S1 market analysis](../../../wiki/ko/20-공통-S1-시장분석.md) | `s1-01..04`, `s1-evidence-review` (target) |
| S2 | `/deals/demo-s1-s12-opportunity/s2`, `/opportunities`, `/process/S2` | `demo-s1-s12-opportunity` (status `selected`, synergy score 88, attractiveness 82, target universe and capability gap JSON, linked to `demo-s1-s12-analysis-v1` with target scope), entry-market/opportunity factor surfaces read from the opportunity | S2 complete; opportunity registered with attractiveness; entry market linked to the sized version and target scope recorded | Open `/opportunities` and S2; trace the opportunity, entry-market link and factor/derivation surfaces. Expected: the opportunity is visible with its target scope and sizing link; no blockers | [S2 opportunity discovery](../../../wiki/ko/21-공통-S2-기회-발굴.md) | `s2-01..03` (target) |
| S3 | `/deals/demo-s1-s12-opportunity/s3`, `/synergy`, `/our-company`, `/process/S3` | Synergy analysis `demo-s1-s12-synergy` on the opportunity (score 88, confirmed rationale, confirmation timestamp/by), capability-gap rows on the opportunity; our-company reference surfaces | S3 complete; synergy score confirmed with a non-empty rationale; capability-gap register present; opportunity `selected` | Open S3, `/synergy` and `/our-company`; read the synergy score, linkage/rationale and capability gap. Expected: confirmed score 88 with rationale; our-company context reachable | [S3 synergy and strategic fit](../../../wiki/ko/22-공통-S3-시너지-전략적-적합성.md) | `s3-01..03` (target) |
| S4 | `/deals/demo-s1-s12-opportunity/s4`, `/route-decision`, `/process/S4`, deal tab S4 | Route decision `demo-s1-s12-route` (`m_and_a`, intent `capability_access`) with five score rows `demo-s1-s12-route-score-<criterion>`; deal-shape verdict `demo-s1-s12-dealshape` (one viable `majority_stake` / `capability_access` shape with rationale); three committee sessions on the opportunity | S4 complete; `screening=go`, `pre_fs=go`; deal-shape kill criterion reads clean; three committee sessions (two route-steering, one resumed two-sitting meeting; one target-longlist-shortlist) exist | Open S4 and `/route-decision`; read route decision, scores, deal-shape verdict and open the committee history/minutes. Expected: `m_and_a` route with five scored criteria; one viable shape; committee sessions open with minutes | [S4 route decision](../../../wiki/ko/23-공통-S4-진출방식-결정.md) | `s4-01..03`, `s4-committee` (target) |
| S6 | `/deals/demo-s1-s12-opportunity/s6`, deal tab S6 | Three brownfield targets `demo-s1-s12-target-1..3` (target 1 `shortlisted` rank 1; targets 2 and 3 `excluded` with exclusion reason); discovery/screening evidence rows `demo-s1-s12-target-<n>-discovery` and `demo-s1-s12-target-1-screening`; screening checklist states | S6 complete after `pre_fs=go`; target universe criteria, long-list candidates and coverage readable; S6 has no gate of its own | Open S6; read the target universe, the three candidates and their exclusion reasons/evidence. Expected: one shortlisted candidate (`demo-s1-s12-target-1`) and two excluded candidates with reasons | [S6 Brown Field target discovery](../../../wiki/ko/50-브라운필드-S6-대상-후보-발굴.md) | `s6-01..03` (target) |
| S7 | `/deals/demo-s1-s12-opportunity/s7`, `/brownfield/targets/demo-s1-s12-target-1`, `/companies`, `/companies/demo-s1-s12-company`, deal tab S7 | Shortlist candidate `demo-s1-s12-target-1`, screening evidence/checklist rows, target-selection run `demo-s1-s12-selection-run`, target detail evidence; `md_company` `demo-s1-s12-company` | S7 complete; `target_screening=go`; all long-list candidates have ranking or exclusion reason; target detail opens | Open S7 and target detail; read screening results and select/open the surviving target. Expected: target 1 is the selected shortlist target, target detail and company profile are readable; `target_screening=go` | [S7 Brown Field target selection](../../../wiki/ko/51-브라운필드-S7-대상-선정.md) | `s7-01..03`, `bf-target`, `bf-company` (target) |
| S8 | Project overview `/projects/demo-s1-s12-project`, business-case tabs (`overview`, `goals`, `technical`, `financial` with subtabs, `targets`, `decision`), `/wacc`, `/financial-analysis`, `/charter`, `/milestones`, project S8 tab | Business-case model `demo-s1-s12-business-case` with case lines, valuation simulation run `demo-s1-s12-run`, selection run `demo-s1-s12-selection-run`, adoption run `demo-s1-s12-adoption-run`, confirmed WACC session (`kind=user`, target subject), charter draft (`charter_confirmed_at` set), milestones (`demo-s1-s12-milestone-loi`, `-spa`, `-pmi-day1`) | S8 complete; `fs=go`; adopted case readable; WACC confirmed; target selection recorded; target compare/select tab present (Brown Field only) | Open the business-case tabs, `/wacc`, charter and milestones; read the adopted case and WACC derivation; locate the target comparison tab. Expected: WACC confirmed, adopted case readable, `fs=go`, target tab visible on Brown Field | [Brown Field S8 business case](../../../wiki/ko/52-브라운필드-S8-사업성-분석.md), [common S8](../../../wiki/ko/30-공통-S8-사업성-분석.md) | `s8-bf-01` (target) |
| S9 | `/projects/demo-s1-s12-project/dd`, `/proxy-chain`, hidden `/interviews`, `/comp-parity`, `/customer-coc`, `/risk-heatmap`, project S9 tab | DD custom item `demo-s1-s12-dd-custom` and state rows `demo-s1-s12-dd-*` (including non-pass and not-applicable rows with reasons), six M&A validator records, DD findings/interviews (`demo-s1-s12-dd-interview-*`), comp benchmark rows `demo-s1-s12-comp-1..2`, customer CoC rows `demo-s1-s12-coc-*`, management/compensation rows, risk heatmap, active waiver on the commercial checklist item | S9 complete; `dd=go`; all six M&A validators recorded; active waiver visible; non-pass and NA rows readable; no unresolved non-waivable failure | Open the DD workspace and hidden DD tool routes; read checklist states, the six validators, waiver and DD findings. Expected: all six validators listed, an active waiver visible, non-pass/NA rows with reasons, hidden routes open | [Brown Field S9 due diligence](../../../wiki/ko/53-브라운필드-S9-실사.md) | `s9-bf-01`, `bf-customer-coc`, `bf-comp-parity`, `bf-interviews`, `risk-heatmap` (target) |
| S10 | `/projects/demo-s1-s12-project/deal-structure`, `/debt`, more `/incentives`, `/sites`, `/permits`, project S10 tab | Deal-structure hypothesis `demo-s1-s12-structure` (four axes), financing sources and uses with `evidence_kind`/`evidence_ref`, debt schedule/covenant rows, site/permit rows where applicable | S10 complete (no gate); four-axis structure recorded; funding evidence present on every source; DSCR/headroom rows readable | Open deal structure, debt and the `more` routes; read the four-axis structure, sources/uses with evidence and debt schedule. Expected: four axes readable, every funding source carries evidence, debt panel opens | [Brown Field S10 deal structure](../../../wiki/ko/54-브라운필드-S10-거래-구조.md) | `s10-bf-01..02` (target) |
| S11 | `/projects/demo-s1-s12-project/ic-review`, reports, hidden `/share`, `/agent-runs`, `/charter`, project S11 tab | Entity IC and group IC gate decisions with snapshots and countersigns (fixture entity/group reviewers), condition precedent created at entity_ic and cleared by group reviewer, PMI kickoff item `demo-s1-s12-pmi-kickoff` marked done, charter, agent-run/report surfaces reading the project | S11 complete; `entity_ic=go`, `group_ic=go`; countersigns recorded; condition precedent closed; IC committee minutes are not seeded in this slice (design target) | Open IC review, reports, share/agent-runs/charter; read the entity and group IC decisions, snapshots, countersigns and cleared condition. Expected: both IC decisions GO with countersigns and a closed condition precedent; `fs=go` and `dd=go` precede them | [Brown Field S11 closing](../../../wiki/ko/55-브라운필드-S11-클로징.md), [common S11](../../../wiki/ko/33-공통-S11-투자심의와-실행.md) | `s11-bf-01`, `reports`, `share`, `agent-runs`, `charter` (target) |
| S12 | `/projects/demo-s1-s12-project/portfolio`, `/pmi`, more `/partnership`, `/process`, `/timeline`, `/backtest`, `/milestones`, `/portfolio-view`, project S12 tab | PMI synergy certification rows `demo-s1-s12-syn-cert-1..2`, PMI talent rows `demo-s1-s12-talent-1..3`, milestone register (`demo-s1-s12-milestone-loi`, `-spa`, `-pmi-day1`), backtest/timeline data, transition decision `demo-s1-s12-transition`, portfolio entry | S12 complete (no gate); PMI tab visible (`pmiKickoffApplies` true for M&A); transition/scorecard recorded; milestones populated | Open portfolio, `/pmi`, timeline, backtest and milestones; read PMI synergy/talent, transition and the backtest/timeline. Expected: PMI tab present, transition decision recorded, three milestones visible, backtest/timeline readable | [Brown Field S12 integration and PMI](../../../wiki/ko/56-브라운필드-S12-통합-PMI.md), [common S12](../../../wiki/ko/34-공통-S12-사후-관리.md) | `s12-bf-01`, `backtest`, `timeline`, `portfolio` (target) |

## 4. Gate and exception coverage

### 4.1 Expected gate states

| Carrier | Gate | Expected status |
|---|---|---|
| Opportunity (`demo-s1-s12-opportunity`) | `screening` | `go` |
| Opportunity (`demo-s1-s12-opportunity`) | `pre_fs` | `go` |
| Opportunity (`demo-s1-s12-opportunity`) | `target_screening` | `go` |
| Project (`demo-s1-s12-project`) | `fs` | `go` |
| Project (`demo-s1-s12-project`) | `dd` | `go` |
| Project (`demo-s1-s12-project`) | `entity_ic` | `go` |
| Project (`demo-s1-s12-project`) | `group_ic` | `go` |

Skipped stage: S5. S6 and S7 are present. Project current stage is `null` with no blockers.

### 4.2 Seeded exception and negative-path evidence

| Evidence | Seeded state | Exercise and expected outcome |
|---|---|---|
| Secondary opportunity killed with learning capture | `demo-s1-s12-killed-opportunity` exists as a secondary opportunity with a KILL decision at `screening` and a non-empty learning capture | Open the secondary opportunity/kill record; read rationale and learning capture. Expected: KILL decision visible with learning text; the main showcase chain stays clean |
| HOLD before GO | The main opportunity ladder records a HOLD before the `screening` GO, and the project `dd` gate records a HOLD (missing artifact: legal DD report) before the `dd` GO | Open the gate history for the affected gate; read the HOLD rationale/missing-artifacts list and the later GO. Expected: HOLD followed by GO history with the latest effective status `go` |
| Cleared condition precedent | An `entity_ic` GO creates a condition (`clear_by = group_ic`), and the group reviewer clears it before the `group_ic` GO | Open the condition/IC review; read the condition text, clearer and cleared state. Expected: condition displayed as closed, not open |
| Active waiver | A waiver is requested/approved through the contract on a commercial DD checklist item, and the checklist item is waived | Open the waiver/checklist view; read status, approver and expiry. Expected: active waiver visible and linked to the waived item |
| Six M&A validators | Six validator records (antitrust, customer retention, incentive, HR integration/management incentive, certification transferability, region labor) are recorded before `dd` GO | Open DD validators; verify all six are recorded. Expected: the six-validator completeness check reads complete |
| Non-pass and not-applicable DD rows | The DD workspace seeds a non-pass row with a reason and a not-applicable row with a note (plus custom item `demo-s1-s12-dd-custom`) | Open the DD checklist; locate the non-pass and NA rows. Expected: reasons/notes readable and the checklist state preserved |
| Committee sessions | Three finished turn-engine sessions on the opportunity: two route-steering sessions (the newer one resumed across two sittings) and one target-longlist-shortlist session | Open the committee history from S4/S7; inspect minutes v2 and transcript/turns. Expected: three sessions with finished status and recorded minutes |
| Divergence recorded on fs | The `fs` GO is recorded with `briefRecommended = hold` and an explicit divergence rationale explaining why the decision proceeds to DD | Open the `fs` gate record/snapshot; read the divergence rationale. Expected: the decision differs from the brief recommendation with a recorded reason |

**Not seeded in this slice (design targets):** full exception-module deals (separate ignored/conditional/rejected/pending/secondary projects for stale gate, pending countersign, rejected waiver, kill-criteria override, RAG data-confidence cap, S1 evidence-acquisition review states, unknown data confidence), IC committee sessions with unconfirmed minutes, and committee sessions for Green Field. Do not present these as present in `bf-s1-s12`.

## 5. Exercise answer key

| Exercise id | Task | Expected answer / result |
|---|---|---|
| BF-01 | Locate the showcase deal and state its track stages | Opportunity `demo-s1-s12-opportunity`, project `demo-s1-s12-project` (`DEMO-S1-S12`); S1–S4 and S6–S12 complete, S5 skipped |
| BF-02 | State the S1 confidence grade and cap rule | Chain/data confidence grade B (no statistical hop, LLM-estimate source cap); confidence structurally caps the downstream RAG grade |
| BF-03 | Read the S3 synergy evidence | Synergy score 88, confirmed by a person with non-empty rationale; capability-gap register present; our-company context reachable |
| BF-04 | Explain the S4 decision and committee history | Route `m_and_a` (intent `capability_access`) with five criterion score rows; deal-shape verdict has one viable `majority_stake` shape; three committee sessions exist (two route-steering incl. resumed two-sitting meeting, one target-longlist-shortlist) |
| BF-05 | Describe S6/S7 target candidates | Three candidates `demo-s1-s12-target-1..3`: target 1 shortlisted/rank 1, targets 2–3 excluded with a reason; `target_screening=go`; target detail opens |
| BF-06 | Read S8 business case and WACC | `fs=go`; adopted business case readable; WACC confirmed `kind=user` with target subject; target compare/select tab present (Brown Field only) |
| BF-07 | List S9 validators and waiver | `dd=go`; six M&A validators recorded; active waiver visible; non-pass and NA DD rows with reasons; hidden DD tool routes open |
| BF-08 | Read S10 structure and funding evidence | No gate; structure `demo-s1-s12-structure` carries four axes; each funding source carries `evidence_kind`/`evidence_ref`; debt/covenant panel opens |
| BF-09 | Verify S11 IC decisions | `entity_ic=go` and `group_ic=go` with countersigns; condition precedent cleared; PMI kickoff item `demo-s1-s12-pmi-kickoff` done; IC committee minutes are not seeded in this slice |
| BF-10 | Verify S12 PMI and monitoring | PMI tab visible; PMI synergy certification and talent rows exist; transition decision `demo-s1-s12-transition`; milestones LOI/SPA/PMI Day-1; backtest and timeline readable |
| BF-11 | Find exception evidence | Killed opportunity `demo-s1-s12-killed-opportunity` with learning capture; HOLD-before-GO history at screening and dd; active waiver; cleared condition precedent |
| BF-12 | Explain provenance and admin separation | Rows are ledger-owned (`bf-showcase`) and excluded from gate-integrity KPIs; retained immutable/revoked rows remain after Remove; `trn-bf-s1-s12-admin` cannot open business routes (ADR-0146); "Seeded" badge/API flag and applying-admin audit actor rewrite are pending |

## 6. Manual, capture and documentation links

- **Existing wiki pages (user-manual target, currently Korean-only):** the stage table links the existing Korean wiki pages for S1–S4, S6–S12, the Brown Field and common pages, and the glossary/home entry is [`docs/wiki/ko/Home.md`](../../../wiki/ko/Home.md). Training-specific wiki pages, tokenized links and the `/wiki/training/<locale>/...` projection are not implemented yet; the admin page points to `docs/training/` as repository text.
- **Capture references:** the capture IDs in the stage table (`s1-01..04`, `s4-01..03`, `s6-01..03`, `s7-01..03`, `s8-bf-01`, `s9-bf-01`, `s10-bf-01..02`, `s11-bf-01`, `s12-bf-01`, `bf-customer-coc`, `bf-comp-parity`, `bf-interviews`, `risk-heatmap`, `backtest`, `timeline`, `portfolio`, and related `common-*` / `reports` / `share` / `agent-runs` / `charter` targets) come from the design's manual map. The scenario-parameterized capture pipeline (`capture-training.ts`) and training manifest resolution are implemented; training capture manifests live under `training/captures/` and the legacy `docs/wiki/ko/capture-manifest.json` remains supported.
- **Related training documents:** [setup.md](../setup.md), [guidelines.md](../guidelines.md), [Green Field scenarios](greenfield.md), [training index](../../README.md) / [locale index](../README.md), [runbook](../../../runbooks/training-environment.md), design, ADR-0238, [Admin manual](../../../manuals/admin-manual.md), [Training instance manual](../../../manuals/training-instance-manual.md).

## 7. Track-specific limitations

- Showcase `learners` is fixed to 1; all practice checkpoints apply with `learners` 1–20, numbered learner accounts and one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped per learner. Cohorts remain dropped.
- Fixed IDs: entity rows use `demo-s1-s12-*` rather than run-scoped `trn-bf-r<seq>-...` IDs; re-apply/reset copies retained ledger rows from the previous removed run and reuses retained immutable rows.
- Committee coverage: three turn-engine sessions are seeded on the opportunity (S4/S7); IC committee sessions and their minutes are design targets, not seeded.
- Exception coverage: the secondary killed opportunity, HOLD-before-GO, waiver, cleared condition, divergence record, non-pass/NA DD rows and six validators are seeded; the full exception-module catalog is not.
- The showcase is read-only by convention. Ownership triggers are dropped after apply, so edits learners make afterward are not ledger-owned and will not be removed by Remove; use Reset or restore the database between sessions.
- Localization is pending: no `localized_content` rows (`localized_rows: 0`), Korean/English UI only, Korean-only wiki, pending Japanese runtime/wiki; training docs are available in ko/en/ja.
- The "Seeded" API flag/UI badge and applying-admin audit actor rewrite are pending; explain provenance with the ledger and run history.

## 8. Practice checkpoints

All three Brown Field practice checkpoints are implemented in the catalog and can be applied from `/admin/training`; each seeds per-learner deal copies (`{idPrefix}-l<nn>-...`) with scoped memberships.

### bf-practice-s4

Checkpoint S4: S1–S3 seeded complete, screening gate open, no S4 decision. Open learner acts: record the route decision and deal-shape verdict; record the screening and pre_fs gates. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).

### bf-practice-s8

Checkpoint S8: S1–S4 and S6–S7 complete, `screening`/`pre_fs`/`target_screening` GO, S8 data ready with WACC session unconfirmed. Open learner acts: confirm WACC, adopt a case, select the target and record the `fs` gate. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).

### bf-practice-s11

Checkpoint S11: S1–S10 complete, gates through `dd` GO, IC committee sessions convened with unconfirmed minutes, S11 IC decisions open. Open learner acts: confirm minutes (analyst, not the GO countersigner), record entity_ic GO (lead), countersign (entity reviewer), clear the condition, record group_ic GO + countersign, and confirm closing. Status: implemented with per-learner deal copies (`{idPrefix}-l<nn>-...`).
