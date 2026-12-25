---
title: "Training demo scenarios — documentation index"
lang: en
doc_type: training-index
updated: "2026-12-20"
review_status: draft
---

# Training demo scenarios — documentation index

> **Current implementation note (2026-12-21)** — The dedicated training profile guard (`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), `/admin/training`, the two **showcase** scenarios `bf-s1-s12` and `gf-s1-s12`, and all seven **practice checkpoint** scenarios (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) are implemented. Showcase runs seed one shared read-only showcase deal with `learners` fixed to 1. Practice runs with `learners` 1–20 create numbered per-learner persona accounts and one independent deal copy per learner (`{idPrefix}-l<nn>-...`, e.g. `trn-bf-p4-l01-opportunity`), with memberships scoped to that learner's copy (no cross-learner access); remove, re-apply and reset clean up all copies. Training-profile suppression is implemented (scheduler ticks/jobs return `training_profile_skipped`; outbound integrations fail closed with `training_blocked`; startup warns with configured integration env var names only). The capture pipeline is parameterized (`--scenario`, `--locale`, `--out-dir`, `--manifest`, `--metadata-out`, repeatable `--actor`), seeds scenario captures through the training engine, logs in as scenario persona accounts (default `analyst`→`lead`, `admin`→training admin), resolves per-entry and manifest-level `locales` metadata, and keeps legacy defaults; training capture manifests live under `training/captures/`. UI catalogs remain Korean and English only (no Japanese catalog; `ja` UI locale is not active). Scenario narrative is not yet seeded into `localized_content`. Manual isolation remains recommended defense in depth (see [setup.md](en/setup.md)) because a few indirect low-level surfaces are not guarded.

## 1. Scenario catalog

| Scenario id | Track | Mode | Checkpoint | Current status | Track doc |
|---|---|---|---|---|---|
| `bf-s1-s12` | Brown Field | showcase | — | Implemented (v1.0.0; showcase only) | [ko](ko/scenarios/brownfield.md) · [en](en/scenarios/brownfield.md) · [ja](ja/scenarios/brownfield.md) |
| `gf-s1-s12` | Green Field | showcase | — | Implemented (v1.0.0; showcase only) | [ko](ko/scenarios/greenfield.md) · [en](en/scenarios/greenfield.md) · [ja](ja/scenarios/greenfield.md) |
| `bf-practice-s4` | Brown Field | practice | S4 | Implemented (per-learner copies) | [ko](ko/scenarios/brownfield.md) · [en](en/scenarios/brownfield.md) · [ja](ja/scenarios/brownfield.md) |
| `bf-practice-s8` | Brown Field | practice | S8 | Implemented (per-learner copies) | [ko](ko/scenarios/brownfield.md) · [en](en/scenarios/brownfield.md) · [ja](ja/scenarios/brownfield.md) |
| `bf-practice-s11` | Brown Field | practice | S11 | Implemented (per-learner copies) | [ko](ko/scenarios/brownfield.md) · [en](en/scenarios/brownfield.md) · [ja](ja/scenarios/brownfield.md) |
| `gf-practice-s4` | Green Field | practice | S4 | Implemented (per-learner copies) | [ko](ko/scenarios/greenfield.md) · [en](en/scenarios/greenfield.md) · [ja](ja/scenarios/greenfield.md) |
| `gf-practice-s5` | Green Field | practice | S5 | Implemented (per-learner copies) | [ko](ko/scenarios/greenfield.md) · [en](en/scenarios/greenfield.md) · [ja](ja/scenarios/greenfield.md) |
| `gf-practice-s8` | Green Field | practice | S8 | Implemented (per-learner copies) | [ko](ko/scenarios/greenfield.md) · [en](en/scenarios/greenfield.md) · [ja](ja/scenarios/greenfield.md) |
| `gf-practice-s11` | Green Field | practice | S11 | Implemented (per-learner copies) | [ko](ko/scenarios/greenfield.md) · [en](en/scenarios/greenfield.md) · [ja](ja/scenarios/greenfield.md) |

**Implemented practice scenarios:** `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`. The admin console lists the two showcase scenarios and all seven practice checkpoints.

## 2. Prerequisites

- A dedicated training instance and SQLite database — never a shared, development or production database. `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` in the process environment and a dedicated `CO_NEWBIZ_DB_PATH` (recommended `db/data/co-newbiz-training.sqlite`).
- A separate port (recommended `7750`; never `7748` or `7749`).
- `CO_NEWBIZ_BACKUP_DIR` set to a writable backup directory (defaults to `db/backups`).
- External integration settings blank and scheduled jobs disabled or not registered (recommended defense in depth) — the training profile also suppresses jobs/integrations automatically (`training_profile_skipped` / `training_blocked`), but a few indirect low-level surfaces remain unguarded.
- An admin account on the training instance (a fresh training database creates the initial `admin` account with a one-time password file beside the database on first boot).

## 3. Documentation map

| File | Purpose |
|---|---|
| [ko/README.md](ko/README.md) · [en/README.md](en/README.md) · [ja/README.md](ja/README.md) | Locale index: scenario catalog, prerequisites and links |
| [ko/setup.md](ko/setup.md) · [en/setup.md](en/setup.md) · [ja/setup.md](ja/setup.md) | Environment setup, isolation, `/admin/training` operations, credentials, backup/restore, troubleshooting, limitations |
| [ko/guidelines.md](ko/guidelines.md) · [en/guidelines.md](en/guidelines.md) · [ja/guidelines.md](ja/guidelines.md) | Instructor guidelines: objectives, persona mapping, agenda/timeboxes, exercises, assessment, reset, PII/security, accessibility |
| [ko/scenarios/brownfield.md](ko/scenarios/brownfield.md) · [en/scenarios/brownfield.md](en/scenarios/brownfield.md) · [ja/scenarios/brownfield.md](ja/scenarios/brownfield.md) | Brown Field track companion: `bf-s1-s12` seeded state, expected gates, exercises, manual/capture links, implemented practice checkpoints |
| [ko/scenarios/greenfield.md](ko/scenarios/greenfield.md) · [en/scenarios/greenfield.md](en/scenarios/greenfield.md) · [ja/scenarios/greenfield.md](ja/scenarios/greenfield.md) | Green Field track companion: `gf-s1-s12` seeded state, expected gates, exercises, manual/capture links, implemented practice checkpoints |

Operational setup is also documented as a paired runbook: [Training environment runbook](../runbooks/training-environment.md) (English) and `docs/runbooks/training-environment_ko.md` (Korean).

## 4. SSOT and ownership

- **Scenario implementation (`app/web-next/lib/training/catalog.ts` and the existing seeds)** is the current machine-readable definition of the two showcase scenarios (fixed entity IDs, expected gates, accounts).
- **The user manual target is the wiki** (`docs/wiki`, rendered at `/wiki`). Training documents in this directory are projected into `/wiki/training/<locale>/...` via `scripts/co-newbiz/sync-training-docs-projection.ts`; the general wiki remains Korean-only and training scenario wiki pages are a later phase.
- **`setup.md`** is the SSOT for environment configuration, apply/remove/reset operations, account/credential lifecycle, isolation guards, backup/restore and troubleshooting.
- **`guidelines.md`** is the SSOT for instructor facilitation: objectives, agenda/timeboxes, persona mapping, assessment, reset between cohorts, common pitfalls, accessibility and PII/security rules.
- **`scenarios/brownfield.md` and `scenarios/greenfield.md`** are the instructor/operator companions for seeded entities, expected states, exercises and answers, and manual/capture references. They link to the wiki pages instead of restating screen-by-screen clicks.
- **`docs/manuals/*`** are the role-based admin/operations/business manuals (not the user manual) and are cross-linked only where relevant.

## 5. Current gaps and pending phases

- **Per-learner deal copies implemented.** Showcase `learners` is fixed to 1 and seeds one shared read-only deal. Practice runs accept `learners` 1–20, create numbered per-learner persona accounts and independent deal copies `{idPrefix}-l<nn>-...` with memberships scoped to each learner's copy (no cross-learner access); cohorts remain dropped.
- **Localization.** Scenario narrative is seeded into `localized_content` as a ko source mirror plus authored en and ja `human_edited` rows (machine-contract parity verified, no runtime LLM translation). UI catalogs and wiki trees cover ko, en, and ja.
- **Training-profile suppression.** Implemented: scheduler ticks/jobs return `training_profile_skipped` before side effects, outbound integration clients (LLM, OTel, web research/search/fetch, DART, public-data collectors, notification email/webhook) fail closed with `training_blocked`, and startup warns with configured integration env var names only. A few indirect low-level surfaces remain unguarded (direct job-handler calls, legacy `watch-run.ts`, low-level defaults), so manual isolation — dedicated database, explicitly blank external key environment variables, disabled/not-registered scheduler jobs — remains recommended defense in depth.
- **Seed provenance.** Seeded human-act rows are captured in the ownership ledger and excluded from gate-integrity KPIs; seeded audit attribution uses `training.seed.<original>` with the applying admin and `<run_id>:` target prefix, and the seeded badge is wired on gate, committee, waiver and DD surfaces.
- **Wiki and docs projection.** `docs/training/**` is projected into `/wiki/training/<locale>/...` and the admin page links to those routes. Training-specific general wiki pages `95-training-getting-started` … `99-training-setup` exist in ko/en/ja with the server-side training token resolver.
- **Run-scoped IDs.** Every apply/reset allocates a fresh run-scoped namespace (`trn-<track>-r<seq>[-l<nn>]-<local>`); earlier runs and retained immutable rows stay untouched.
- **Capture pipeline.** `manual-capture.ts` + `capture-training.ts` support `--scenario`, `--locale`, `--only`, `--out-dir`, `--manifest`, `--metadata-out` and repeatable `--actor <actor>=<persona>`; training captures seed through the training engine, log in as scenario persona accounts (default `analyst`→`lead`, `admin`→training admin), and apply per-entry or manifest-level `locales` metadata. Legacy defaults are unchanged. Training capture manifests live under `training/captures/` (`bf-practice-s4`, `gf-practice-s5`).
- **Exception and committee coverage.** Both showcase tracks seed the ten exception-path features on secondary deals, route-steering committees (Brown Field also target-longlist-shortlist), and project Entity IC / Group IC committee sessions.

## 6. Related records

- Design: Training demo scenarios design
- ADR: ADR-0238 — Training demo scenarios and a training profile
- Runbook: [Training environment](../runbooks/training-environment.md) · `docs/runbooks/training-environment_ko.md`
- Manuals: [Admin manual](../manuals/admin-manual.md) · [Operations manual](../manuals/operations-manual.md) · [Training instance manual](../manuals/training-instance-manual.md)
- Existing wiki entry point (Korean): [`docs/wiki/ko/Home.md`](../wiki/ko/Home.md)
