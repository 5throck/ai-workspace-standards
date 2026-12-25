---
title: "Training setup guide — dedicated training environment"
lang: en
doc_type: training-setup
updated: "2026-12-20"
review_status: reviewed
---

# Training setup guide — dedicated training environment

> **Current implementation note (2026-12-21)** — All seven practice checkpoints (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) are implemented. Practice runs create one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped to that copy; showcase runs fix `learners` to 1 and seed one shared read-only deal. Training-profile suppression, capture parameterization (`--scenario`/`--locale`/`--actor` and manifest `locales` metadata) and the `/wiki/training/<locale>/...` document projection are implemented. UI catalogs are Korean and English only; scenario narrative is not yet seeded into `localized_content`. Manual isolation in section 7 remains recommended defense in depth because a few indirect low-level surfaces are not guarded.

## 1. Deployment profile and dedicated database

The only supported mode is a **dedicated training instance on its own SQLite database**. There is no shared-development apply path; a standard or production instance refuses training operations regardless of `system_mode` or database path.

| Setting | Value | Notes |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | Set it in the process environment (the repo-root `.env` loader does not load this key). Any other value or unset is treated as `standard`. Restart the server after changing it. |
| `CO_NEWBIZ_DB_PATH` | dedicated path, recommended `db/data/co-newbiz-training.sqlite` | Never point at a shared, development or production database. Explicitly set it in the launch environment so the repo-root `.env` cannot supply a different path. |
| Port | recommended `7750` (`7748`/`7749` are in use) | Give the training instance its own port and never expose it as the normal dev/prod app. |
| `CO_NEWBIZ_BACKUP_DIR` | writable directory, default `db/backups` | Where apply/remove/reset write pre-operation backups. Set it in the process environment. |
| External integration keys | explicitly blank (recommended) | Outbound integration clients fail closed automatically with `training_blocked` in the training profile; blank values remain defense in depth and also stop the repo-root `.env` loader from filling unset keys. |
| Scheduled jobs / OS tick | disabled or not registered (recommended) | Scheduler ticks and job execution return `training_profile_skipped` without side effects in the training profile; still keep the OS scheduler tick unregistered for a training host and disable seeded `schedule_job` rows on `/admin/schedule` as defense in depth. |

Example launch from the repository root (Bun runtime, separate port):

```bash
export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
# Explicit blanks shadow any repo-root .env values.
export CO_NEWBIZ_LLM_PROVIDER=none
export CO_NEWBIZ_LLM_API_KEY=
export CO_NEWBIZ_LLM_MODEL=
export DART_API_KEY=
export TAVILY_API_KEY=
export ECOS_API_KEY=
export KRX_API_KEY=
export KOSIS_API_KEY=
export LAW_API_OC=
export DATA_GO_KR_API_KEY=
# Also blank every NOTIFY_* transport variable in your shell before launch.

cd app/web-next
bun install
BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
```

For a production build on the training host, run `bun run build` in `app/web-next`, then start with the same environment: `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750`.

On the first boot against a fresh training database the server applies migrations and creates the initial `admin` account; its random password is written once to a `0600` file beside the resolved database file (never to the server log). The first login forces a password change. Do not reuse a real operational account or credentials from the shared instance.

## 2. Admin console workflow (`/admin/training`)

`/admin/training` is a standalone admin page (navigation entry "Training scenarios", after Users). All training APIs are admin-only and are never exposed through MCP. Scenarios and run history are readable in every profile; apply, reset and remove are enabled only when `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`. In a standard profile the page shows a warning banner and disables the mutation buttons.

1. **Open the page.** Confirm the profile badge reads "Training profile" (not "Standard profile"), then review the scenario cards: title, track, mode, version, status (`Active` / `Removed` / `Never applied`), catalog-outdated chip, locale registrations, active/latest run details, counts, retained counts, backup reference, and the active-account list.
2. **Preview plan.** Press **Preview plan** on any scenario card (`bf-s1-s12`, `gf-s1-s12`, or a practice checkpoint). The dialog lets you choose the scenario, the apply locale (from locales registered in `md_locale`) and `learners` (disabled and fixed to 1 for showcase scenarios). Press **Compute plan** to call the read-only plan endpoint: the dialog lists blockers, warnings, planned accounts with actions (`Create` / `Reset password` / `Reuse system fixture` / `Collision`), the next run sequence, and planned row counts (available only when a previous run exists; the first apply shows none). Nothing is written by planning.
3. **Confirm and apply.** In the same dialog, type the exact scenario id and enter your current admin password. **Apply** is enabled only when the plan is allowed, the typed id matches and the password is non-empty. A password failure is audited as `training.reauth_failed`; five failures per admin within 15 minutes return `429 reauth_rate_limited` (in-memory counter, resets on server restart). After a successful apply the original admin password is re-validated on every later apply/remove/reset.
4. **Handle credentials immediately.** Apply returns a one-time credentials dialog: one temporary password per learner persona plus the training admin account (six credentials for a showcase scenario). Copy them (Copy all) or download the client-side CSV, then close the dialog; closing discards them. The credentials are never shown again — reset a password from `/admin/users` or reset the scenario if they are lost.
5. **Reset or remove.** On an active scenario card press **Reset** (removes the active run and applies a new run in one transaction) or **Remove** (removes the active run). Both require the exact scenario id typed and your current admin password. Remove keeps the dialog open to show the deleted / retained / revoked summary; Reset opens the new run's credentials dialog.
6. **Review history and accounts.** The history panel lists recent runs (run sequence, scenario/version, status, applied/removed by and at, backup reference, counts, retained counts) and an active-accounts summary. Account actions reuse `/admin/users`: `reset_password`, `disable` and `enable` work as usual; `delete` on a training-owned account returns `409 training_account_disable_only` (disable instead), and `set_role` returns `400 training_account_role_fixed`. The page never displays hashes or stored passwords.

## 3. Training accounts and one-time credentials

Applying a showcase scenario creates ten accounts: five learner persona accounts, one training admin account, and four legacy seed fixture accounts. Only the six learner/admin accounts receive credentials.

| Persona | Account id (`{scenario}` = `bf-s1-s12` or `gf-s1-s12`) | Role | Project role | Human-role grant | Purpose |
|---|---|---|---|---|---|
| Lead | `trn-{scenario}-lead` | analyst | lead | — | Deal lead persona for business-screen exercises and writes |
| Analyst | `trn-{scenario}-analyst` | analyst | member | — | Data entry, DD checklist, committee minutes, reviews |
| Viewer | `trn-{scenario}-viewer` | viewer | member | — | Read-only tour and reports |
| Entity reviewer | `trn-{scenario}-entity-reviewer` | analyst | member | `entity-ic-reviewer` | Entity IC countersign, waiver decisions, mandatory `na` confirmations |
| Group reviewer | `trn-{scenario}-group-reviewer` | analyst | member | `group-ic-reviewer` | Group IC countersign, kill-criteria overrides, group conditions |
| Training admin | `trn-{scenario}-admin` | admin | — | — | Admin-console exercises only; admin is blocked from business screens by ADR-0146 |

- **Learner accounts** are created `pending` → `active` with a CSPRNG temporary password, `must_change_password = 1` and `preferred_locale` set from the apply request locale. Their memberships use `need_to_know_basis = 'training scenario <scenario_id>/<run_seq>'` with `project_role` `lead` for the lead persona and `member` for the others. The two reviewer personas also receive their human-role grant. The training admin receives no project membership or grant.
- **Legacy seed fixture accounts** — `demo-seed` (maker), `demo-entity-reviewer` (`entity-ic-reviewer`), `demo-group-reviewer` (`group-ic-reviewer`) and `demo-admin` — are created or reused as disabled, no-login accounts with an unusable password hash and are recorded as training-owned system fixtures. They are used by the existing deterministic seeds and are not personas; no credentials are issued for them.
- **Showcase runs fix `learners` to 1.** One persona set covers one shared showcase deal per scenario (read-only by convention). Practice runs accept `learners` 1–20, create numbered persona sets, and seed one independent deal copy per learner with IDs `{idPrefix}-l<nn>-...` (for example `trn-bf-p4-l01-opportunity`, `trn-bf-p4-l01-project`); each learner persona is a member only of their own copy (no cross-learner access). Cohorts remain dropped. One active run per scenario id is enforced (partial unique index); Brown Field and Green Field are independent scenarios.
- **Credential security.** Temporary passwords are generated with CSPRNG, returned once in a `Cache-Control: no-store` response, and are never written to the database (only PBKDF2 hashes), audit log, ledger, logs or error messages. The credentials dialog supports copy and client-side CSV download; nothing is written to browser persistent storage. The CSV filename is `training-<scenario>-run-<seq>-credentials.csv`.
- **Re-apply / reset / remove account lifecycle.** Re-apply or Reset re-enables disabled accounts, issues fresh temporary passwords for all six learner/admin accounts, revokes existing sessions and re-issues missing memberships/grants. Because the training admin password is rotated on every apply/reset, any earlier `trn-{scenario}-admin` password is invalid — the credentials dialog states this. Remove revokes active human-role grants and project memberships first (`revoked_retained`), revokes sessions, API tokens, OAuth codes and share links, then disables every account (accounts are never hard-deleted; history remains). Fixture accounts owned by another active run are not disabled by this run's removal.

## 4. Apply, remove and reset behavior

- **Plan blockers** (any blocker disables Apply): `training_profile_required`, `locale_not_registered` (the requested locale has no active `md_locale` row), `scenario_already_active`, `account_collision` (a planned account id already exists as a non-training account), and invalid `learners` (must be an integer 1–20; showcase coerces to 1). Warnings report a catalog version newer than the active run.
- **Plan hash.** Apply must send the `plan_hash` returned by the plan request; if the database or request changed in between, Apply returns `409 plan_stale` and you must compute the plan again. The planned row counts come from the previous run's `counts_json` when one exists; on a first apply there is no row-count preview. `localized_rows` shows the expected authored ko/en/ja localized row count.
- **Pre-operation backup.** Apply, remove and reset take a backup through `scripts/co-newbiz/backup.ts` (WAL checkpoint + file copy + row-count manifest) into `CO_NEWBIZ_BACKUP_DIR` before mutating anything. A backup failure aborts with `500 backup_failed` and no change; the backup file path is stored as the run's `backup_ref` and shown on the card and credentials dialog.
- **Apply transaction.** Apply opens one `BEGIN IMMEDIATE` transaction, inserts a `training_scenario_run` row (allocated `run_seq`), creates/resets accounts, seeds through the existing deterministic seed functions while temporary ownership triggers record every inserted or updated row in `training_scenario_owned_row` with `pk_json`, canonical `row_ref` and `disposition = 'active'`, then grants memberships and human roles (practice memberships scoped to each learner's deal copy), drops the capture triggers, and runs verification inside the transaction over every deal copy (showcase one copy; practice `l01..lNN`): process evaluation for the opportunity and project carriers (showcase requires every stage complete or skipped with no current stage or blockers), expected gate statuses and carrier rows per copy, the secondary killed opportunity for Brown Field, required ledger tables non-empty (`gate_decision`, `gate_decision_snapshot`, `approval_chain`, `project_member`, `app_user_human_role`, `route_decision`, `business_case_model`, `process_run`), account states/roles/locales/memberships/grants including cross-learner membership exclusion, and `PRAGMA foreign_key_check` empty. The result includes `deal_copies` listing each verified copy. Any failure rolls back and appends a `training.scenario.apply_failed` audit entry; the response is `422 verification_failed` (with issues) or `500 apply_failed`.
- **Remove transaction.** Remove revokes access rows first (`project_member`, `app_user_human_role`, `insider_list`) and marks them `revoked_retained`; revokes sessions/tokens/OAuth codes/share links and disables accounts; tombstones the carrier `md_project`; computes the retained set from protected tables (unconditional `BEFORE DELETE` trigger tables plus the explicit protected list, e.g. audit, gate decisions/snapshots, waivers, conditions, archives) and their FK parents as `immutable_retained`; deletes mutable owned rows child-first asserting each delete affects exactly one row; updates ledger dispositions; marks the run `removed` with `retained_json`; verifies `PRAGMA foreign_key_check` and audits `training.scenario.remove`. Removing an already-removed run is an idempotent no-op (`noop: true`) without new audit rows.
- **Reset transaction.** Reset performs remove and apply in a single transaction with one backup: the new run gets the next `run_seq` and `replaces_run_id = old run id`. If any step fails the whole transaction rolls back and the old run remains active. Reset returns the removed summary plus the new run and its one-time credentials.
- **Audit actions.** `training.scenario.apply`, `training.scenario.apply_failed`, `training.scenario.remove`, `training.scenario.remove_failed`, `training.scenario.reset`, `training.scenario.reset_failed`, `training.reauth_failed`, plus existing account actions (`account_create`, `account_approve`, `account_enable`, `password_reset`, `account_disable`, `membership_grant`, `membership_revoke`, `grant.issue`, `grant.revoke`). The applying-admin audit-attribution rewrite for seeded human acts is pending — current seeded rows still record the existing seed fixture actors.
- **Provenance and KPI exclusion.** Every row inserted or updated during apply (including gate decisions, snapshots, approvals, memberships, grants, route decisions, business cases, committee sessions) is ledger-owned. Gate-integrity KPIs exclude ledger-owned rows through the shared `row_ref` SQL predicate when the ledger table exists. The API `seeded` flag / UI "Seeded (training scenario)" badge rollout is pending; the `isSeededRow` helper exists in `lib/training/row-ref.ts`.
- **Run-scoped IDs.** Every apply/reset allocates a fresh run-scoped namespace (`trn-<track>-r<seq>[-l<nn>]-<local>`); earlier runs and retained immutable rows stay untouched.

## 5. Backup, restore and rollback

- **Automatic backup.** Every apply, remove and reset through `/admin/training` invokes `runBackup` with the training database path and `CO_NEWBIZ_BACKUP_DIR` (default `db/backups`). It produces `<db-file>.<timestamp>.bak` and `<db-file>.<timestamp>.bak.manifest.json` (row counts per table) and records the file path in `training_scenario_run.backup_ref`.
- **Manual backup.** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`.
- **Automatic rollback.** A failed apply/remove/reset rolls back its SQLite transaction; no partial state is committed and a failure audit row is appended after rollback.
- **Full restore (CLI).** Stop the training server first (or ensure it is not writing), then run `bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>`. Restore requires the matching `.manifest.json`, checkpoints the live WAL to neutralize post-backup frames, copies the backup over the database and verifies every table's row count against the manifest (fails loudly on mismatch). The admin console does not expose a restore button while the server holds the database open. See the backup/restore runbook (`docs/runbooks/backup-restore.md`) for the underlying procedure.
- **Migration 0230 rollback.** `0230_training_scenarios.sql` is tagged `@reversible: true`; its rollback SQL drops `training_scenario_account`, `training_scenario_owned_row` and `training_scenario_run` (their indexes and trigger drop with them). The official rollback path remains restoring a pre-migration backup (ADR-0014). Ledger/run rows are retained indefinitely as the training audit trail and registered as retention-excluded.

## 6. Troubleshooting

| Symptom / error code | Cause | Action |
|---|---|---|
| Apply/Reset/Remove disabled; `403 training_profile_required` | Server not running the training profile, or `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` was not in the process environment at startup | Export the variable in the launch environment, point at the dedicated training DB and restart the server. There is no DB toggle and `system_mode` does not enable training operations. |
| `409 scenario_already_active` | The scenario id already has an active run | Remove or Reset the active run first (one active run per scenario id). |
| `409 plan_stale` | Database or request changed after the plan was computed | Press Compute plan again and apply with the new plan hash. |
| `403 reauth_failed` | Wrong current admin password | Re-enter your current admin password. Check the `training.reauth_failed` audit entry if unexpected. |
| `429 reauth_rate_limited` | Five failed re-authentication attempts for this admin within 15 minutes | Wait for the retry window (in-memory counter resets on server restart) or perform the operation as another admin. |
| `400 confirmation_mismatch` / `400 plan_hash_required` / `400 invalid_request` / `400 invalid_learners` | Typed scenario id does not match, plan hash missing, or malformed body/learners | Type the exact scenario id; compute a plan first; send learners 1–20 (showcase uses 1). |
| `404 scenario_not_found` / `404 run_not_found` | Unknown scenario id or run id | The catalog contains `bf-s1-s12`, `gf-s1-s12` and all seven practice checkpoint ids (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`). |
| `400 locale_not_registered` | Requested locale has no active `md_locale` row | Use `ko` or `en`. Japanese (`ja`) requires the pending multilingual registry/`md_locale` row and is not an active UI locale in this slice. |
| `409 account_collision` | A planned `trn-...` id or legacy fixture id exists as a non-training account | Inspect `/admin/users`; never overwrite or rename a real account to force apply. Use a fresh dedicated training database or resolve the collision outside the training workflow. |
| `409 run_not_active` | No active run exists for the scenario/run (or reset was called on a removed run) | Check the card status and run history. Remove on an already-removed run is a no-op, not an error. |
| `422 verification_failed` | Post-seed verification inside the transaction failed; everything rolled back | Read the issues in the error response and the `training.scenario.apply_failed` audit entry; fix environment/data and retry. |
| `500 backup_failed` | Backup directory not writable or DB path missing | Fix `CO_NEWBIZ_BACKUP_DIR` / database path permissions; no change was made. |
| `500 apply_failed` / `500 remove_failed` / `500 reset_failed` | Unexpected transactional error; rolled back | Check the corresponding failure audit row and server log (error code only; no secrets). |
| One-time credentials lost or expired before distribution | Passwords are shown once and never stored in plaintext | Use `/admin/users` `reset_password` (enable a disabled account first) or scenario Reset, which issues new credentials and rotates the training admin password. |
| Admin account cannot open `/deals` or project business screens | Admin is blocked from business routes by design (ADR-0146) | Use learner persona accounts for business screens and `trn-{scenario}-admin` only for admin-console exercises. |
| Data remains after Remove (gate decisions, snapshots, audit, revoked memberships) | Immutable rows and access rows are retained as `immutable_retained` / `revoked_retained` history and excluded from KPIs | Expected behavior. Do not delete ledger/audit/immutable rows. To discard retained history completely, restore the pre-apply backup or recreate the dedicated training database. |
| `training_profile_skipped` / `training_blocked` in scheduler or integration logs | Expected training-profile suppression: ticks/jobs skip without side effects and outbound integrations refuse before any network call | No action. To run live jobs or integrations, use a standard-profile (non-training) instance. |
| Unexpected outbound collection or notification activity | Runtime guards should return `training_profile_skipped` / `training_blocked`; an unguarded indirect low-level surface or misconfigured profile may be involved | Stop the server, confirm `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` at startup, check the startup warning and logs, verify external keys are explicitly blank in the process environment, disable jobs on `/admin/schedule`, and ensure the OS scheduler tick is not registered for the training host. |
| `409 training_account_disable_only` / `400 training_account_role_fixed` on `/admin/users` | Attempted delete or role change on a training-owned account | Disable the account instead; roles are fixed by the scenario persona. |

## 7. Safety guards and isolation

- **Profile-only operations.** Apply/remove/reset run only with `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`. Standard, development and production instances refuse with `403 training_profile_required` regardless of `system_mode` or database path. In the training profile `system_mode` is ignored for training operations and continues to govern only project/opportunity DELETE blocks.
- **Dedicated database.** Use a separate SQLite file and backup directory for training. Never point a training instance at the shared development or production database, and never apply a scenario to a shared environment.
- **Admin-only, re-authenticated, no-store.** Every `/api/admin/training/**` route calls `authenticate` + `requireAdmin`, requires the current admin password for apply/remove/reset, checks the typed scenario id, enforces the 5-failures/15-minute re-auth limit, and returns `Cache-Control: no-store`. Credentials are returned once and never persisted or logged.
- **Ledger-based ownership.** Removal targets only ledger-owned mutable rows (child-first by FK graph); protected/immutable rows and their FK parents are retained; access rows are revoked first and kept as history. There are no full-table text scans and no columns added to protected tables. Do not edit or delete ledger tables, audit rows or immutable gate rows.
- **One active run per scenario id.** Enforced by a partial unique index; collisions with existing non-training accounts block apply instead of modifying a real user.
- **Runtime suppression implemented.** In the training profile, the scheduler tick (`schedule-tick.ts`) and job execution (`run-job.ts`, `job-worker.ts`) return `training_profile_skipped` and exit 0 before any heartbeat, claim, `job_run` write, lock or handler side effect; outbound integration clients (LLM provider calls, OTel span export, web research/search/fetch, DART, public-data collectors, notification email/webhook) fail closed with `training_blocked` before any network call; startup logs a warning naming configured external-integration env vars (names only, never values).
- **Defense-in-depth isolation checklist (recommended).** A few indirect low-level surfaces are not guarded (direct job-handler calls, the legacy `watch-run.ts`, low-level defaults), so keep the following manual isolation:
  1. Process environment sets `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, `CO_NEWBIZ_DB_PATH` to the dedicated training DB and `CO_NEWBIZ_BACKUP_DIR` to a training backup directory.
  2. Explicitly export blank values for every external integration variable in the launch environment as defense in depth (LLM provider/key/model, DART, Tavily/web search, ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, and all `NOTIFY_*` transport keys) so the repo-root `.env` loader cannot populate unset keys.
  3. Do not register the OS scheduler tick for the training host; if `schedule_job` rows exist, disable them on `/admin/schedule` and verify no recent runs occur.
  4. Use a dedicated port (`7750` recommended) and keep the training instance off shared networks/credentials.
  5. Confirm the startup log has no training-profile warning about configured integration env vars, and after apply that no `job_run`, external notification delivery or `localization.drain` work was queued.

## 8. Current limitations and pending design phases

- **Practice scope.** `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8` and `gf-practice-s11` are available with `learners` 1–20, numbered per-learner accounts (`-01`..`-NN`) and one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped per learner (no cross-learner access). Re-apply after removal with fewer learners leaves the dropped copy's retained immutable history inactive and tombstoned. Cohorts are not implemented; showcase `learners` is fixed to 1.
- **Localized scenario content and Japanese runtime.** Scenario narrative is seeded into `localized_content` as a ko source mirror plus authored en and ja `human_edited` rows (machine-contract parity verified, no runtime LLM translation). UI catalogs and wiki trees cover `ko`, `en`, and `ja` (all active, request-only stage translation).
- **Training-profile suppression implemented; indirect surfaces remain.** Scheduler ticks and job execution return `training_profile_skipped` before side effects, outbound integration clients (LLM, OTel, web research/search/fetch, DART, public-data collectors, notification email/webhook) fail closed with `training_blocked`, and startup warns with configured integration env var names only. A few indirect low-level surfaces are not guarded (direct job-handler calls, the legacy `watch-run.ts`, low-level defaults), so manual isolation in section 7 remains recommended defense in depth.
- **Seed provenance.** Ledger ownership and gate-integrity KPI exclusion are implemented; seeded audits are attributed to the applying admin with `training.seed.<original>` and a `<run_id>:` target prefix, and the Seeded badge is wired on gate, committee, waiver and DD surfaces.
- **Wiki training pages and projection.** `docs/training/**` is projected into `/wiki/training/<locale>/...`; training-specific general wiki pages `95-training-getting-started` … `99-training-setup` exist in ko/en/ja with the server-side training token resolver.
- **Run-scoped reseed.** Every apply/reset creates a fresh run-scoped namespace; earlier runs and retained immutable rows stay untouched.
- **Exception modules and committees.** Both showcase tracks seed the ten exception-path features on secondary deals, route-steering committees (Brown Field also target-longlist-shortlist), and project Entity IC / Group IC committee sessions.
- **Training capture pipeline.** `scripts/co-newbiz/manual-capture.ts` and `scripts/co-newbiz/capture-training.ts` support `--scenario`, `--locale ko|en|ja`, `--only`, `--out-dir`, `--manifest`, `--metadata-out` and repeatable `--actor <actor>=<persona>`. Scenario captures seed through the training engine, log in as the scenario persona accounts (default `analyst`→`lead`, `admin`→training admin, `password-change`→`lead`; configurable via `--actor`), and resolve locale metadata from entry-level `locales` or manifest-level `locales.<locale>.captures` overrides. Legacy defaults (`docs/wiki/ko`, `ko-KR`, both showcase chains, harness analyst/admin) are unchanged. Training manifests live under `training/captures/` (currently `bf-practice-s4`, `gf-practice-s5`); the legacy `docs/wiki/ko/capture-manifest.json` remains supported.
- **Post-apply writes are not ledger-owned.** Ownership triggers are dropped after apply commits. Edits made to showcase data by learners after apply are outside the ownership ledger and will not be cleaned by Remove; treat showcase data as read-only and Reset or restore the database between sessions.

## 9. Related documents

- [Training environment runbook](../../runbooks/training-environment.md) (paired Korean: `docs/runbooks/training-environment_ko.md`)
- [Training instance manual](../../manuals/training-instance-manual.md)
- [Instructor guidelines](guidelines.md)
- [Brown Field scenarios](scenarios/brownfield.md) · [Green Field scenarios](scenarios/greenfield.md)
- [Training index](../README.md) · [Locale index](README.md)
- Design · ADR-0238
- Existing wiki entry point (Korean): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
