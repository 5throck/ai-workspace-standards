---
lang: en
counterpart: training-instance-manual_ko.md
---

# Training Instance Manual — Operators and Instructors

> **Language**: **English** · [한국어](training-instance-manual_ko.md) · [日本語](training-instance-manual_ja.md)

**Audience**: training instance operators, instructors, and system administrators who run the dedicated training environment
**Not for**: analysts using the business screens (see `business-manual.md`) or operators running the shared development/production instance (see `operations-manual.md`)

## What This Manual Covers

How to run and manage the dedicated **training instance** end to end: provisioning, starting/stopping, isolation, applying/resetting/removing training scenarios, training accounts and credentials, backups/restores, upgrades and migrations, monitoring, troubleshooting, and end-of-session cleanup.

Exact screen behavior and settings are also maintained in the paired runbook [`docs/runbooks/training-environment.md`](../runbooks/training-environment.md), the setup/guidelines documents under [`docs/training/`](../training/README.md), and the Admin Manual.

## 1. Operating Model and Preconditions

- **One dedicated instance, never a shared database.** The training instance uses its own SQLite file (recommended `db/data/co-newbiz-training.sqlite`), its own backup directory (recommended `db/backups/training`), and its own port (recommended `7750`; never `7748` or `7749`).
- **Training deployment profile is mandatory.** Set `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` in the process environment. Standard, development, and production instances refuse apply/remove/reset with `403 training_profile_required` regardless of `system_mode` or database path.
- **Only the dedicated training profile enables training mutations.** In the training profile `system_mode` is ignored for training operations and continues to govern only project/opportunity DELETE blocks.
- **Practice capacity and showcase behavior.** The two showcase scenarios `bf-s1-s12` and `gf-s1-s12` keep `learners` fixed to 1 and seed one shared read-only showcase deal. The seven practice checkpoints (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) accept `learners` 1–20, create numbered per-learner persona accounts, and seed one independent deal copy per learner (`{idPrefix}-l<nn>-...`) with memberships scoped to that learner's copy.
- **One active run per scenario id.** A partial unique index enforces this. To run the same scenario again for another cohort, use **Reset** or **Remove**, or use a different checkpoint scenario.
- **Recommended manual isolation (defense in depth).** The training profile suppresses scheduler ticks/jobs (`training_profile_skipped`) and fails outbound integration clients closed (`training_blocked`), but a few indirect low-level surfaces are not guarded. Keep the following in place:
  - dedicated database and backup directory; never point `CO_NEWBIZ_DB_PATH` at shared dev/prod data;
  - explicit blank values for every external integration key in the launch environment (LLM provider/API key/model/base URL, DART, web search, ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, and all `NOTIFY_*` keys);
  - no OS scheduler tick registered on the training host; if `schedule_job` rows exist, disable them on `/admin/schedule` and verify no recent runs;
  - bind the app to loopback (`127.0.0.1`) and use a dedicated network/port;
  - never reuse real operational credentials or connect a real LLM provider.

## 2. Provisioning the Training Instance

1. **Prepare dedicated storage.** Create the dedicated database path and backup directory, for example:
   ```bash
   mkdir -p db/backups/training
   ```
2. **Export the launch environment** from the repository root shell:
   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
   export CO_NEWBIZ_LLM_PROVIDER=none
   export CO_NEWBIZ_LLM_API_KEY=
   export CO_NEWBIZ_LLM_MODEL=
   export CO_NEWBIZ_LLM_BASE_URL=
   export DART_API_KEY=
   export TAVILY_API_KEY=
   export BRAVE_SEARCH_API_KEY=
   export SERPER_API_KEY=
   export WEB_SEARCH_DDG_ENABLED=false
   export WEB_SEARCH_PLAYWRIGHT_ENABLED=false
   export ECOS_API_KEY=
   export KRX_API_KEY=
   export KOSIS_API_KEY=
   export LAW_API_OC=
   export DATA_GO_KR_API_KEY=
   export CO_NEWBIZ_KOFIA_COLLECT=off
   ```
   Also blank every `NOTIFY_*` transport variable in the launch shell.
3. **Start the dedicated instance** from `app/web-next`:
   ```bash
   cd app/web-next
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```
   For a production build on a dedicated training host, run `bun run build` in `app/web-next`, then start with `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -H 127.0.0.1 -p 7750` under the same environment.
4. **First boot on a fresh database.** Boot applies pending migrations (including ledger migration `0230_training_scenarios.sql` and capacity migration `0232_training_learners_cap20.sql`), then creates the initial `admin` account. Its random password is written once to a `0600` file beside the resolved database file (`bootstrap-admin-password.txt`; override with `CO_NEWBIZ_BOOTSTRAP_PASSWORD_FILE`). It is never printed to logs. The first login forces a password change; delete the password file after the change.
5. **Verify the profile.** Check `GET http://127.0.0.1:7750/api/health` returns `200`; open `/admin/training` and confirm the badge reads **Training profile** (not **Standard profile**) and the scenario cards list the catalog. Check the startup log for any training-profile warning naming configured integration env keys.
6. **Confirm no unintended workers or outbound activity.** Training-profile scheduler ticks and job execution exit 0 with `training_profile_skipped` before any heartbeat/claim/`job_run` write; outbound integrations fail with `training_blocked`. After applying scenarios, confirm no `job_run` rows, no notification delivery rows, and no `localization.drain` / `localize_artifact` work were queued.

## 3. Starting, Stopping, and Health Checks

- **Start** with the exported environment and dedicated port above. Keep the process bound to `127.0.0.1`.
- **Stop** the training server normally (`Ctrl-C` or terminate its process) before any restore, database copy, or host maintenance. Confirm no writes are in flight.
- **Health check**: `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7750/api/health` must return `200`.
- **Quick database checks** (read-only):
  ```bash
  sqlite3 db/data/co-newbiz-training.sqlite \
    "SELECT scenario_id, run_seq, status, learners, requested_locale, applied_at FROM training_scenario_run ORDER BY run_seq;"
  sqlite3 db/data/co-newbiz-training.sqlite "PRAGMA foreign_key_check;"
  ```
- **Audit and run history**: inspect `/admin/audit` and the **History** panel on `/admin/training`; run rows are never deleted, and removed runs retain immutable history.

## 4. Managing Scenarios in the Admin Console (`/admin/training`)

1. **Plan (read-only).** Press **Preview plan** on a scenario card, choose the apply locale and `learners` (disabled and fixed to 1 for showcases; 1–20 for practice checkpoints), and press **Compute plan**. The plan shows blockers, warnings, planned accounts, and the plan hash. Nothing is written.
2. **Apply.** Type the exact scenario id, enter the current admin password, and press **Apply** with the plan hash. Re-authentication failures are audited (`training.reauth_failed`) and limited to 5 failures per admin per 15 minutes (`429 reauth_rate_limited`); a changed plan/database returns `409 plan_stale`, so recompute the plan. Apply takes a pre-apply backup, then runs one transaction that creates/resets accounts, seeds the scenario with ownership-ledger recording, grants scoped memberships/roles, and verifies the result. Failure rolls back and appends `training.scenario.apply_failed`.
3. **Handle one-time credentials immediately.** The success response is `Cache-Control: no-store` and returns one-time temporary passwords once: 6 credentials for a showcase (five learner personas + training admin), or `5 × N + 1` credentials for a practice scenario with `N` learners (for `N=20`, 100 learner accounts + 1 training admin = 101 credentials). Copy them or download the CSV; closing the dialog discards them. Passwords are stored only as PBKDF2 hashes and never written to logs, audit, ledger or browser storage.
4. **Reset.** Removes the active run and applies a new run in one transaction with one backup; the new run gets the next `run_seq` and `replaces_run_id`. It issues fresh credentials for all learner/admin accounts and rotates the training admin password (earlier training-admin passwords become invalid). Use Reset between cohorts or to recover lost credentials.
5. **Remove.** Revokes access rows first (`revoked_retained`), revokes sessions/tokens/OAuth codes/share links, disables accounts (accounts are never hard-deleted), deletes mutable ledger-owned rows child-first, retains immutable rows and FK parents (`immutable_retained`), tombstones the carrier project, verifies foreign keys, and audits `training.scenario.remove`. Removing an already-removed run is an idempotent no-op (`noop: true`).
6. **Pre-class and between-class checklist.** Before class: verify the training profile badge, verify backups, plan/apply the chosen scenario with the correct locale/learners. Between classes or after class: remove/reset active runs as appropriate, delete downloaded credential files, and either restore a pre-apply backup or recreate the dedicated training database when a clean state is required.

## 5. Accounts, Personas, and Credentials

- **Training accounts** are owned by the training run:
  - Showcase personas: `trn-{scenario}-lead|analyst|viewer|entity-reviewer|group-reviewer`; training admin `trn-{scenario}-admin`.
  - Practice personas: `trn-{scenario}-{persona}-{nn}` for `nn = 01..N` plus `trn-{scenario}-admin`.
  - Existing seed fixtures (`demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer`, `demo-admin`) are recorded as disabled, no-login system fixtures and receive no credentials.
- **Personas and separation.** Lead/analyst/reviewer personas are analysts (lead has project role `lead`, others `member`); viewer is read-only; entity/group reviewers receive the corresponding human-role grant. The training admin is for `/admin/training`, `/admin/users`, `/admin/audit` exercises only and is blocked from business screens by ADR-0146. Use learner persona accounts for business-screen exercises.
- **Credential lifecycle.** All newly created/reset learner/admin accounts start `active` with `must_change_password = 1` and `preferred_locale` from the apply locale. Distribute credentials only through an approved secure channel — never in tickets, chat logs, repository files, or screenshots. Delete CSV exports after distribution; if a credential is lost, use `/admin/users` `reset_password` (enable a disabled account first) or scenario **Reset**.
- **User-route guards.** Training-owned accounts can be disabled/enabled and have passwords reset, but `delete` returns `409 training_account_disable_only` and `set_role` returns `400 training_account_role_fixed`.
- **Removal lifecycle.** Removal never hard-deletes accounts; it disables them and retains history. Re-apply/reset re-enables accounts and issues fresh credentials.

## 6. Backup, Restore, and Rollback

- **Automatic pre-operation backup.** Every apply, remove, and reset through `/admin/training` invokes `scripts/co-newbiz/backup.ts` (WAL checkpoint + file copy + row-count manifest) into `CO_NEWBIZ_BACKUP_DIR`. A failure aborts with `500 backup_failed` and no database change; the resulting backup path is stored in `training_scenario_run.backup_ref`.
- **Manual backup.** With the server stopped or idle:
  ```bash
  CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>
  ```
- **Automatic rollback.** A failed apply/remove/reset rolls back its SQLite transaction and appends a failure audit row (`training.scenario.apply_failed` / `remove_failed` / `reset_failed`); no partial state commits.
- **Full restore (CLI).** Stop the training server first, then run:
  ```bash
  bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>
  ```
  Restore requires the matching `.manifest.json`, checkpoints the live WAL, copies the backup over the database, and verifies every table's row count against the manifest; mismatch fails loudly. The admin console exposes no restore button while the server holds the database open. Basic procedure: [`docs/runbooks/backup-restore.md`](../runbooks/backup-restore.md).
- **Migration rollback.** `0230_training_scenarios.sql` is additive and `@reversible: true`; its rollback drops the three ledger tables. `0232_training_learners_cap20.sql` rebuilds `training_scenario_run` to widen the `learners` CHECK to 1–20 while preserving rows, indexes and FKs; its guarded rollback restores the 1–8 CHECK only when no row has `learners > 8`. For either migration, official rollback is restoring the pre-migration backup (ADR-0014).
- **Retained history vs. clean slate.** Removal intentionally retains immutable rows and revoked access rows for audit/history; do not manually delete ledger/audit/immutable rows. To discard retained history, restore a pre-apply backup or create a fresh dedicated training database.

## 7. Updates, Migrations, and Maintenance Windows

1. Announce a maintenance window; stop trainers/learners from applying or writing.
2. Take a manual backup of the training database and verify the backup manifest.
3. Update the application code and dependencies as usual for the project; keep the training environment isolated from shared dev/prod credentials.
4. Restart the training server with the same training environment. With the default `CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`, pending migrations apply at boot; you may also run `bun db/migrate.ts --db-path <training-db>` with the server stopped.
5. Verify `/api/health` returns 200, `/admin/training` shows the Training profile, `PRAGMA foreign_key_check` is empty, and existing run rows are intact.
6. After a migration that rebuilds a table (such as `0232`), confirm row counts of `training_scenario_run`, `training_scenario_owned_row`, and `training_scenario_account` match the pre-migration counts and `sqlite_master` shows the expected indexes.

## 8. Monitoring, Troubleshooting, and Incidents

| Symptom / code | Cause | Action |
|---|---|---|
| Buttons disabled; `403 training_profile_required` | Server not started with `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, or wrong database path | Export the training profile and dedicated DB path in the launch environment, then restart the server. |
| `409 scenario_already_active` | The scenario already has an active run | Reset or remove the active run first (one active run per scenario id). |
| `409 plan_stale` | Database or request changed after computing the plan | Recompute the plan and apply with the new plan hash. |
| `403 reauth_failed` / `429 reauth_rate_limited` | Wrong current admin password; five failures in 15 minutes for one admin | Re-enter the current password or wait for the retry window; check `training.reauth_failed` audit rows. |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | Confirmation id mismatch, missing plan hash, malformed request, or learners outside 1–20 | Type the exact scenario id, compute a plan first, and use `learners` 1–20 (showcase fixed at 1). |
| `404 scenario_not_found` / `run_not_found` | Unknown scenario/run id | Use a catalog id: `bf-s1-s12`, `gf-s1-s12`, `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`. |
| `400 locale_not_registered` | Requested locale has no active `md_locale` row | Use a registered active locale (for example `ko` or `en`); check `/admin/training` locale status. |
| `409 account_collision` | Planned `trn-...` or fixture id exists as a non-training account | Inspect `/admin/users`; never overwrite or rename a real account. Use a fresh dedicated training database or resolve the collision outside the workflow. |
| `422 verification_failed` | In-transaction post-seed verification failed; all changes rolled back | Read the response issues and the `training.scenario.apply_failed` audit row, fix the environment/data, and retry. |
| `500 backup_failed` | Backup directory not writable or database path missing | Fix `CO_NEWBIZ_BACKUP_DIR` / path permissions; no change was made. |
| `500 apply_failed` / `remove_failed` / `reset_failed` | Unexpected transactional error; rolled back | Check the failure audit row and server log (error codes only; no secrets). |
| Data remains after Remove | Immutable/access rows are retained as history and excluded from KPIs | Expected. To discard history completely, restore a pre-apply backup or recreate the dedicated training database. |
| `training_profile_skipped` / `training_blocked` in logs | Expected training-profile suppression: ticks/jobs skip without side effects and outbound integrations refuse before network calls | No action. To run live jobs/integrations, use a standard-profile instance. |
| Unexpected outbound collection or notification activity | Runtime guard should have returned `training_profile_skipped` / `training_blocked`; an indirect low-level path or misconfigured profile may be involved | Stop the training server immediately, confirm startup profile, check startup warning/logs, verify external keys are explicitly blank, disable jobs on `/admin/schedule`, ensure no OS tick is registered, and recreate the dedicated training database if needed. |
| Training admin cannot open `/deals` or business screens | Admin is blocked from business routes by design (ADR-0146) | Use learner persona accounts for business exercises; use `trn-{scenario}-admin` for admin-console exercises only. |
| `409 training_account_disable_only` / `400 training_account_role_fixed` on `/admin/users` | Attempted delete/role change on a training-owned account | Disable the account instead; roles are fixed by the scenario persona. |

**Operational checks.** During active training sessions, confirm health, inspect `/admin/training` history for failed applies/removes, and keep the backup directory writable with sufficient disk space. After any unexpected outbound activity, treat the training instance as exposed, stop it, and recreate the dedicated database.

## 9. End-of-Session and Re-provisioning

- Remove or reset active scenario runs as needed; do not rely on learner edits after apply being cleaned by Remove (ownership triggers are dropped after apply commits, so post-apply learner writes are outside the ledger). Treat showcase data as read-only and reset/restore between sessions.
- Delete all downloaded credentials and temporary CSV files. Rotate the bootstrap `admin` password or reset it if its one-time file was exposed; never leave the initial password file in place.
- Keep backups restricted (`CO_NEWBIZ_BACKUP_DIR`); they contain training data and account metadata (password hashes only, never plaintext passwords).
- For a completely clean class, restore the pre-apply backup or provision a new dedicated training database under a new path and update `CO_NEWBIZ_DB_PATH`; never clean a shared database for training use.

## 10. Related Documents

- [Training environment runbook](../runbooks/training-environment.md) · Korean counterpart: `docs/runbooks/training-environment_ko.md`
- [Training setup guide](../training/en/setup.md) · [Instructor guidelines](../training/en/guidelines.md) · [Training index](../training/README.md)
- [Brown Field scenarios](../training/en/scenarios/brownfield.md) · [Green Field scenarios](../training/en/scenarios/greenfield.md)
- [Admin Manual](admin-manual.md) · [Operations Manual](operations-manual.md)
- [Training environment command notes](../training/en/setup.md) and design of record: [`docs/designs/2026-12-19-training-demo-scenarios-design.md`](../designs/2026-12-19-training-demo-scenarios-design.md), [ADR-0238](../adr/0238-training-demo-scenarios-and-training-profile.md)
- Migration files: `db/migrations/0230_training_scenarios.sql`, `db/migrations/0232_training_learners_cap20.sql`
