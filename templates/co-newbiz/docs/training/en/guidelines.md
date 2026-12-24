---
title: "Instructor guidelines — facilitating the training demo scenarios"
lang: en
doc_type: training-guidelines
updated: "2026-12-20"
review_status: reviewed
---

# Instructor guidelines — facilitating the training demo scenarios

> **Current implementation note (2026-12-21)** — Practice checkpoints `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8` and `gf-practice-s11` are implemented for numbered learner accounts (`learners` 1–20). Each learner gets an independent deal copy (`{idPrefix}-l<nn>-...`) with memberships scoped to that copy; showcase classes remain read-only walkthroughs with `learners` fixed to 1. Training-profile suppression is implemented; UI catalogs are Korean and English only and scenario narrative is not yet seeded into `localized_content`.

## 1. Learning objectives

By the end of a session, participants can:

1. Navigate the S1–S12 new-business review lifecycle for both tracks, including the Brown Field branch (S1–S4, S6–S12; S5 skipped) and the Green Field branch (S1–S5, S8–S12; S6/S7 skipped).
2. Explain the human-only gate ladder (`screening` → `pre_fs` → `target_screening` → `fs` → `dd` → `entity_ic` → `group_ic`) and where each gate sits on each track, and locate gate decisions, snapshots and countersigns on screen.
3. Read the seeded showcase artifacts for each stage: S1 market sizing and confidence cap, S2 opportunity entry market, S3 synergy and capability gap, S4 route decision and deal shape, S6/S7 or S5 track-specific stages, S8 business case and WACC, S9 DD tools and M&A validators (Brown Field), S10 deal structure / execution baseline, S11 IC review and closing/establishment, S12 portfolio/PMI.
4. Recognize exception-path evidence that exists in the Brown Field showcase (a secondary opportunity killed with a learning capture, a HOLD decision followed by GO on the main chain, an active waiver, a cleared condition precedent) and explain what a stale/rejected/pending state would mean.
5. Distinguish seeded demo data from real deal data: explain the ownership ledger, retained immutable history after removal, KPI exclusion, and why seeded human acts are not learner decisions.
6. Use the role separation correctly: admins operate the admin console (`/admin/training`, `/admin/users`, `/admin/audit`) and cannot open business screens (ADR-0146); analysts and viewers use business screens through learner persona accounts.
7. Handle one-time credentials safely, and — for instructor/admin cohorts — plan, apply, reset and remove a showcase scenario and explain backup, rollback and retained-history behavior.

## 2. Audience and persona mapping

**Audience:** new deal analysts and leads, committee reviewers, operations/admin staff who run the training instance, and instructors preparing a cohort.

| Persona | Account id | Role | Main use in class | What learners practise |
|---|---|---|---|---|
| Lead | `trn-{scenario}-lead` | analyst (`project_role=lead`) | Primary business-screen account for the showcase tour | Reading the deal board, opportunities, stage tabs, gates, reports and project views as the deal lead |
| Analyst | `trn-{scenario}-analyst` | analyst (`project_role=member`) | Second business viewer/worker account | Reviewing DD checklists, committee minutes, evidence and project artifacts |
| Viewer | `trn-{scenario}-viewer` | viewer (`project_role=member`) | Read-only account | Verifying the viewer boundary: reads visible, writes refused |
| Entity reviewer | `trn-{scenario}-entity-reviewer` | analyst (`project_role=member`, human role `entity-ic-reviewer`) | Reviewer role demonstration | Locating entity IC countersigns, waiver records and mandatory `na` confirmations |
| Group reviewer | `trn-{scenario}-group-reviewer` | analyst (`project_role=member`, human role `group-ic-reviewer`) | Reviewer role demonstration | Locating group IC countersigns and group-level conditions |
| Training admin | `trn-{scenario}-admin` | admin | Admin-console exercises only | Inspecting `/admin/training`, `/admin/users`, `/admin/audit`, `/admin/gate-integrity`; never business screens (ADR-0146) |

Instructor notes:

- **Pair accounts, never merge them.** Because admin is blocked from business routes by design (ADR-0146), demonstrate admin-console exercises with `trn-{scenario}-admin` and business-screen exercises with a learner persona. One person holding two accounts for training is fine; using a single account for both is not possible.
- **One persona set per learner in practice.** Showcase scenarios seed one unsuffixed set with `learners` fixed to 1; practice scenarios seed numbered sets (`-01`..`-NN`) and one independent deal copy per learner, with each learner's memberships scoped to their own copy. Parallel classes on one training database must run sequentially (Reset) or use separate training databases/instances.
- **Fixture accounts are not personas.** `demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer` and `demo-admin` are disabled, no-login system fixtures used by the existing seeds. Learners never receive their credentials.

## 3. Session formats and agenda (timeboxes)

### 3.1 Three-hour workshop (Brown Field or Green Field showcase)

The showcase data is complete and read-only by convention: exercises are observation, reading and explanation tasks, not write tasks. No practice checkpoint scenario is required for this format.

| Timebox | Segment | Content | Led by |
|---|---|---|---|
| 0:00–0:15 | Orientation and sign-in | Objectives, track map, environment check, persona accounts, first-login password change, credential handling rules | Instructor |
| 0:15–0:40 | Common stages S1–S4 | S1 market analysis and confidence cap; S2 opportunity; S3 synergy and capability gap; S4 route decision, deal shape, committee history (Brown Field) and gates `screening`/`pre_fs` (+ `target_screening` BF) | Lead persona |
| 0:40–0:50 | Break | — | — |
| 0:50–1:20 | Track-specific stages | Brown Field: S6 target candidates and S7 target selection (shortlist, screening, target detail). Green Field: S5 entry strategy and greenfield assessment (no S6/S7 data) | Lead/Analyst personas |
| 1:20–2:00 | S8 business case and S9 DD | Adopted case, WACC confirmation, financial tabs; DD workspace, Brown Field six validators and waiver, or Green Field DD scope and site/permit/incentive evidence | Lead/Analyst personas |
| 2:00–2:40 | S10–S12 | Structure and financing evidence / Green Field execution baseline, IC review and closing or establishment, portfolio / PMI or venture scorecard, reports and stage tabs | Lead persona |
| 2:40–3:00 | Admin surfaces, exceptions and assessment | Exception deal walkthrough (Brown Field), admin separation and `/admin/training` tour, platform/gate-integrity/audit overview, assessment checklist and Q&A | Training admin + Instructor |

### 3.2 90-minute admin and operations module

For operators and instructors who run the training instance; uses an admin account, not a learner persona.

| Timebox | Segment | Content |
|---|---|---|
| 0:00–0:15 | Environment and guard | Dedicated profile/database/port, `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, standard-profile refusal, runtime suppression (`training_profile_skipped` / `training_blocked`), defense-in-depth isolation checklist |
| 0:15–0:35 | Plan, apply and credentials | Preview plan, blockers and plan hash, re-authentication and rate limit, backup requirement, one-time credentials dialog and CSV handling |
| 0:35–0:50 | Accounts and lifecycle | Persona accounts and fixtures, `/admin/users` reset/enable/disable, delete/role guard errors, training admin rotation |
| 0:50–1:05 | Remove, reset and retained history | Access revocation, mutable delete vs immutable/revoked retained rows, idempotent remove, reset transaction, fixed-ID reuse, KPI exclusion |
| 1:05–1:20 | Backup, restore and troubleshooting | Pre-operation backup reference, CLI backup/restore, error codes and remedies, current gaps |
| 1:20–1:30 | Exercise and Q&A | Instructor observes a supervised apply/reset on a disposable training database and walks the assessment checklist |

### 3.3 Practice checkpoint sessions

Implemented checkpoints are `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8` and `gf-practice-s11`. Practice runs apply `learners` 1–20, create numbered per-learner accounts (`-01`..`-NN`) and seed one independent deal copy per learner (`{idPrefix}-l<nn>-...`, e.g. `trn-bf-p4-l01-opportunity`). Learner accounts are members only of their own copy, so learners never collide on decisions, gates or WACC; showcase stays one shared read-only deal.

## 4. Per-stage exercises and expected outcomes (showcase)

Detailed stage tables, seeded IDs and expected gate states live in the track docs: [scenarios/brownfield.md](scenarios/brownfield.md) and [scenarios/greenfield.md](scenarios/greenfield.md). This table is the instructor's quick reference.

| Stage | Track | Exercise (read-only) | Expected outcome |
|---|---|---|---|
| S1 | Common | Open the showcase opportunity's S1 tab and `/market`; read market size/growth, competitive structure, value chain, limitations and confidence grade | S1 complete; a confidence grade is visible and the downstream cap is explainable |
| S2 | Common | Open S2 and `/opportunities`; trace the entry market linked to the S1 analysis version and the opportunity factors | S2 complete; opportunity registered; entry market linked with target scope |
| S3 | Common | Open S3, `/synergy`, `/our-company`; read synergy score, confirmed rationale, linkage items and capability gap | S3 complete; synergy confirmed (Brown Field score 88, Green Field score 55 in the seed) and our-company profile present |
| S4 | Common | Open S4 and `/route-decision`; read route decision, score rows, deal-shape verdict and S4/S7 committee history (Brown Field) | Route decision and deal-shape recorded; `screening=go`, `pre_fs=go`; Brown Field also `target_screening=go`; committee sessions open on Brown Field |
| S6 | Brown Field | Open S6; read the target universe, the three candidates (`demo-s1-s12-target-1..3`), shortlist/exclusion reasons and evidence | S6 complete; 1 shortlisted candidate, 2 excluded candidates with reasons |
| S7 | Brown Field | Open S7, `/brownfield/targets/{targetId}`, `/companies`; read screening checklist results, target selection and target detail evidence | S7 complete; shortlist has the surviving target; `target_screening=go`; target detail opens |
| S8 | Both | Open the project overview, business-case tabs, `/wacc`, `/charter`, `/milestones`; read the adopted case and WACC confirmation derivation | S8 complete; `fs=go`; adopted case readable; WACC confirmed (`kind=user`); target compare tab exists on Brown Field only |
| S9 | Brown Field | Open DD workspace, `/proxy-chain` and hidden DD tool routes; read checklist states (pass / non-pass / not-applicable), six M&A validators, waiver, DD findings/interviews, comp parity, customer CoC, risk heatmap | S9 complete; `dd=go`; all six validators recorded; active waiver visible; non-pass and NA rows readable |
| S9 | Green Field | Open the Green Field DD workspace and hidden routes; read DD checklist, site candidates, pre-IC permits and incentives, findings and risk heatmap | S9 complete; `dd=go`; Green Field DD scope (no six M&A validators); site/permit/incentive evidence present |
| S10 | Both | Open deal structure, `/debt`, more `/incentives`, `/sites`, `/permits`; read structure axes, sources and uses with funding evidence, debt schedule | S10 complete (no gate); four-axis structure and funding evidence readable; Brown Field deal structure / Green Field execution baseline entries present |
| S11 | Both | Open `/ic-review`, reports, hidden `/share`, `/agent-runs`, `/charter`; inspect entity IC and group IC decisions, countersigns, condition precedent, committee minutes (Brown Field) and establishment steps (Green Field) | S11 complete; `entity_ic=go`, `group_ic=go`; countersigns and cleared condition visible; establishment steps and confirmed baseline on Green Field |
| S12 | Both | Open portfolio, `/pmi` (Brown Field only), more `/partnership`, `/process`, `/timeline`, `/backtest`, `/milestones`, `/portfolio-view`; read scorecard/transition, PMI talent/synergy, backtest and milestones | S12 complete (no gate); PMI tab present on Brown Field and absent on Green Field; scorecard/monitoring state and milestone register readable |
| Exception path | Brown Field | Open the secondary opportunity `demo-s1-s12-killed-opportunity` and the main chain's earlier HOLD decision; read the kill learning capture, the active waiver and the cleared condition precedent; observe HOLD → GO history | KILL decision with learning capture visible on the secondary opportunity; HOLD followed by GO visible on the main chain; waiver and cleared condition readable |
| Admin / operations | Both (instructor-led) | With the training admin account, inspect `/admin/training` (profile badge, cards, locales, history), `/admin/users` (persona/fixture accounts and guards), `/admin/audit` (training actions), `/admin/gate-integrity` (KPIs exclude seeded rows) | Profile badge reads Training profile; scenario cards show active/removed state and counts; training actions are present in audit; KPI view remains usable and excludes ledger-owned seeded rows |

## 5. Assessment checklist

Use the checklist as an observation record per participant or cohort. A learner passes when every item they attempt is demonstrated without prompting (or with one clarifying prompt).

- [ ] Locates the showcase Brown Field or Green Field deal from `/deals` or `/opportunities` and explains the opportunity-to-project carrier split.
- [ ] Names the gates applicable to the chosen track and the skipped stage(s) (`S5` for Brown Field; `S6`/`S7` for Green Field).
- [ ] Reads an S1 market analysis result, states the data confidence grade and explains the confidence-cap rule.
- [ ] Finds the synergy result and our-company reference at S3 (and states the seeded score: 88 Brown Field / 55 Green Field).
- [ ] Explains the S4 route decision and deal-shape verdict and finds the S4 route-steering committee history on Brown Field.
- [ ] Walks the track-specific screens: S6/S7 target candidates and selection (Brown Field) or S5 entry strategy/greenfield assessment (Green Field).
- [ ] Opens the business-case tabs, confirms the adopted case and explains how WACC confirmation is shown at S8.
- [ ] Lists the S9 DD tools and — on Brown Field — names the six M&A validators and locates the active waiver and a non-pass / NA checklist row.
- [ ] Reads the S10 structure/funding evidence or the Green Field execution baseline entries.
- [ ] Reads entity IC and group IC decisions with countersigns at S11, locates the cleared condition precedent and explains why Green Field has no PMI kickoff at S12.
- [ ] Finds at least three Brown Field exception evidences: killed secondary opportunity with learning capture, HOLD-before-GO history, active waiver or cleared condition.
- [ ] Explains the admin/business separation (ADR-0146), why `trn-{scenario}-admin` cannot open business screens, and why learner personas do not carry admin rights.
- [ ] Handles one-time credentials safely: does not share, screenshot or paste them in chat; knows how to reset a lost password.
- [ ] Explains seeded-vs-real provenance: ledger-owned rows, retained immutable history after Remove, and gate-integrity KPI exclusion.
- [ ] (Instructor/admin track) Completes a supervised plan → apply → credentials handling → reset/remove flow on a disposable training database and states the backup/rollback path.

## 6. Reset between cohorts

1. **Announce and stop writing.** Learners should close sessions; the showcase is read-only by convention, but post-apply edits are not ledger-owned and will not be cleaned by Remove.
2. **Reset each scenario used by the cohort.** As the training admin (or applying admin), open `/admin/training`, press **Reset** on that scenario, type its exact id, enter the admin password and confirm. Reset removes the active run and applies a new run in one transaction, takes one pre-operation backup, allocates the next `run_seq`, sets `replaces_run_id`, and returns a new set of one-time credentials for all six learner/admin accounts. The training admin password is rotated, so any earlier `trn-{scenario}-admin` password is invalid.
3. **Distribute credentials once.** Copy or download the CSV from the credentials dialog, distribute securely to the new cohort per local policy, then close the dialog. Never reuse the previous cohort's credentials.
4. **Verify the starting state.** Confirmation: the scenario card shows an active run with the new run sequence; history shows the prior run as removed; the active-account list shows the six learner/admin accounts active and the four fixtures disabled.
5. **Understand retained history.** Each reset retains immutable rows (gate decisions, snapshots, audit, archives, etc.) and revoked access rows from earlier runs as history and excludes them from KPIs. Every apply/reset allocates a fresh run-scoped namespace, so earlier runs and their retained immutable rows stay untouched. This is expected; do not edit ledger, audit or immutable tables. For a completely clean training state, restore the pre-apply backup or recreate the dedicated training database.
6. **One class at a time per scenario.** There is one active run per scenario id. Run parallel classes sequentially via Reset or on separate training databases/instances.

## 7. Common pitfalls

- **Trying to view business screens as admin.** Admin is blocked from business routes by design (ADR-0146). Use a learner persona for business screens and `trn-{scenario}-admin` only for admin-console exercises.
- **Thinking the training profile is active without restarting.** `CO_NEWBIZ_DEPLOYMENT_PROFILE` is read from the process environment (not the repo-root `.env` loader); the server must be started with `training` in its environment. The `/admin/training` card buttons stay disabled with the Standard profile banner until then.
- **Leaving `.env` keys to be loaded implicitly.** The repo-root `.env` loader fills unset allowlisted keys. Explicitly export blank values for external integration variables in the launch environment; do not rely on the absence of keys from the shell alone.
- **Assuming runtime suppression replaces manual isolation.** The training profile already suppresses scheduler ticks/jobs (`training_profile_skipped`) and outbound integrations (`training_blocked`), but a few indirect low-level surfaces are unguarded (direct job-handler calls, legacy `watch-run.ts`, low-level defaults). Keep the defense-in-depth checklist in [setup.md](setup.md) section 7 (explicit blank keys, disabled/not-registered jobs).
- **Expecting cohort labels or shared practice deals.** Seven practice checkpoints exist with numbered learner accounts (`learners` 1–20) and independent per-learner deal copies; cohorts are dropped and showcase `learners` stays fixed to 1.
- **Writing to the showcase deal.** Ownership triggers are dropped after apply; learner edits after apply are outside the ledger and can leave untracked rows after Remove. Treat showcase data as read-only and reset between sessions.
- **Expecting row counts on the first plan.** The plan's row counts come from a previous run; a first apply has none. `localized_rows` shows the expected authored ko/en/ja localized row count for the scenario.
- **Losing one-time credentials.** Passwords are shown once and never stored in plaintext. Reset a password on `/admin/users` or Reset the scenario; never ask the server to reveal an existing password.
- **Expecting Japanese UI gaps or missing "Seeded" badges.** UI catalogs and wiki trees cover ko, en, and ja; the API `seeded` flag and UI "Seeded" badge are implemented.
- **Trying to hard-delete training accounts or retained rows.** Training-owned accounts are disabled, not deleted (`409 training_account_disable_only`); immutable/retained rows are expected history. Restore a backup or recreate the training DB to discard them.
- **Expecting missing committees or exception deals.** Both tracks seed route-steering committees, project Entity IC / Group IC committee sessions, and the ten exception-path deals on secondary deals.

## 8. Security, PII and data-handling rules

- **Dedicated training database only.** Never apply a scenario to a shared development, staging or production database, and never point a training instance at real operational data. Use a separate database file, port and backup directory.
- **Synthetic data only.** The showcase seeds are demo data; do not enter real customer names, contracts, personal data, MNPI or credentials into training screens. Do not use real employee or counterparty information in any learner write.
- **Access separation.** Admin accounts operate the admin console; learner accounts use business screens. Do not share one password across multiple participants; each persona credential is individual. Do not raise a learner account's role; training-owned roles are fixed.
- **Credential handling.** One-time passwords appear only in the credentials modal and the no-store response. Copy or download CSV only to a secure location approved for the session, distribute via a secure channel, never paste them into tickets, chat logs, emails to distribution lists, repository files or screenshots, and delete the CSV when the session ends. Closing the modal discards the credentials.
- **No external leakage.** Runtime suppression is implemented (scheduler ticks/jobs skip with `training_profile_skipped`; outbound integrations refuse with `training_blocked`; startup warns with configured env var names only). Keep external integration variables blank and scheduler jobs disabled/not registered as defense-in-depth isolation (section 7 of setup), and check that the startup log shows no training-profile warning. The training instance should not send notifications, collect external data or call LLM providers. Report any unexpected outbound activity to the instructor immediately.
- **Audit and immutability.** Training apply/remove/reset, re-authentication failures and account lifecycle events are audited. Treat audit logs, ledger tables and immutable gate rows as append-only; never edit or delete them directly. Removal intentionally retains immutable history and revoked access rows.
- **Retained data awareness.** Removed runs leave badged/excluded history; when repurposing a training host, restore a clean backup or recreate the database rather than attempting manual row deletion.

## 9. Accessible facilitation

- **Screen and keyboard access.** The admin dialogs use `role="dialog"`, `aria-modal="true"`, labelled titles, focus handling and Escape/close support; exercises should be completable by keyboard for learners who need it. Confirm text labels accompany color-coded status chips (for example profile badges, active/removed status, blockers) — never rely on color alone.
- **Announcements and error texts.** Form errors and success notices are announced with `role="alert"` / `role="status"`. Read error codes and messages aloud or share them in text; check that `training_profile_required`, `reauth_failed`, `plan_stale` and confirmation mismatches are understood.
- **Pace and timeboxes.** Announce timeboxes, offer breaks (the 3-hour agenda includes one), and share written stage checklists so participants can follow at their own pace. Pair learners who need more time on the admin console workflow with an instructor.
- **Content and language.** UI catalogs are currently Korean and English; training documents are available in Korean, English and Japanese. Provide the localized document links for the participant's language and note that Japanese UI/wiki localization is pending. Use plain-language explanations for technical terms and provide the glossary/wiki entry points.
- **Credential-related accessibility.** When helping a participant copy credentials via screen reader, avoid reading passwords aloud in a shared room; use the copy button or CSV download and confirm the destination privately.
- **Reduced motion and layout.** Respect reduced-motion settings; the application's design system tokens handle focus visibility, contrast and touch targets. If a participant reports a contrast or zoom/reflow issue, report it to the instructor rather than overriding styles ad hoc.

## 10. Related documents

- [Training environment runbook](../../runbooks/training-environment.md) (paired Korean: `docs/runbooks/training-environment_ko.md`)
- [Training instance manual](../../manuals/training-instance-manual.md)
- [Training setup guide](setup.md)
- [Brown Field scenarios](scenarios/brownfield.md) · [Green Field scenarios](scenarios/greenfield.md)
- [Training index](../README.md) · [Locale index](README.md)
- Design · ADR-0238
- Existing wiki entry point (Korean): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
