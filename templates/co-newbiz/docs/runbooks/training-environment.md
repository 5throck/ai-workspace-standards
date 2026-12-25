---
lang: en
counterpart: training-environment_ko.md
---

# Runbook — Training environment (dedicated training profile)

**Owner**: platform-lead, release-engineer, sre
**Design of record**: ADR-0238 (training demo scenarios and training profile), `docs/designs/2026-12-19-training-demo-scenarios-design.md`, `docs/training/README.md`
**Status**: implemented — dedicated training profile guard, `/admin/training`, showcase scenarios `bf-s1-s12` and `gf-s1-s12` (apply/remove/reset, ownership ledger, KPI exclusion, training accounts, run-scoped entity IDs `trn-<track>-r<seq>[-l<nn>]-<local>`), all seven practice checkpoints (`learners` 1–20, per-learner deal copies), the full ten-feature exception-module catalog and IC committee sessions on both tracks, authored ko/en/ja localized scenario content seeded into `localized_content`, automatic training-profile suppression of scheduled jobs and outbound integrations (`training_profile_skipped` / `training_blocked`), capture parameterization (`manual-capture.ts`/`capture-training.ts`), `/wiki/training/<locale>/...` training-document projection, and training-specific general wiki pages `95-training-getting-started` … `99-training-setup` with the server-side training token resolver. **Manual isolation remains recommended defense in depth because a few indirect low-level surfaces are not guarded.**

## 1. Scope and supported topology

The only supported training setup is a **dedicated training instance on its own SQLite database**. Do not apply training scenarios to a shared development, staging or production database.

| Item | Required value | Notes |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | Read from the process environment (the repo-root `.env` loader does not load this key). Any other value or unset is `standard`. Restart after changing. |
| `CO_NEWBIZ_DB_PATH` | dedicated file, recommended `db/data/co-newbiz-training.sqlite` | Never a shared/live database. Set explicitly in the launch environment. |
| Port | recommended `7750` | Never `7748`/`7749`; keep the training instance on a separate host/port. |
| `CO_NEWBIZ_BACKUP_DIR` | writable training backup directory, default `db/backups` | Where pre-operation backups are written. Set in the process environment. |
| External integration keys | explicitly blank (recommended) | Outbound integration clients fail closed automatically with `training_blocked` in the training profile; blank values remain defense in depth and also prevent the repo-root `.env` loader from filling unset keys. |
| Scheduler jobs / OS tick | disabled or not registered (recommended) | Scheduler ticks and job execution return `training_profile_skipped` without side effects in the training profile; still keep the OS scheduler tick unregistered on a training host and seeded `schedule_job` rows disabled on `/admin/schedule` as defense in depth. |

**Guards enforced by the application:** training apply/remove/reset require `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`; any standard/production profile is refused with `403 training_profile_required` regardless of `system_mode` or DB path. In the training profile `system_mode` is ignored for training operations and continues only to govern project/opportunity DELETE blocks. All `/api/admin/training/**` routes are admin-only (`authenticate` + `requireAdmin`), never exposed through MCP, return `Cache-Control: no-store`, require the current admin password for apply/remove/reset (5 failed attempts per 15 minutes per admin, in-memory; failures audited as `training.reauth_failed`), and require typed scenario-id confirmation plus the plan hash on apply. There is no shared-development apply path and no system-setting toggle.

## 2. Set up a dedicated training instance

1. **Choose a separate database path and backup directory** (for example `db/data/co-newbiz-training.sqlite` and `db/backups/training`). Never point `CO_NEWBIZ_DB_PATH` at the shared database.
2. **Export the training environment in the launch shell** (explicit blanks are defense in depth against the repo-root `.env` loader, which only fills unset allowlisted keys; the runtime guards also fail closed):

   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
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
   # Also blank every NOTIFY_* transport variable in the shell.
   ```

3. **Start the app on the dedicated port** (Bun runtime; from `app/web-next` after `bun install`):

   ```bash
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```

   For a production build on a dedicated training host, run `bun run build` in `app/web-next` and start with `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750` under the same environment.
4. **First boot on a fresh database** applies migrations (`0230_training_scenarios.sql` is additive and `@reversible: true`; `0232_training_learners_cap20.sql` widens the practice `learners` CHECK to 1–20) and creates the initial `admin` account; its random password is written once to a `0600` file beside the resolved database file (never to logs). The first login forces a password change. Do not reuse real operational credentials.
5. **Confirm the profile**: open `/admin/training` as an admin. The profile badge must read "Training profile" (not "Standard profile"); scenario cards list `bf-s1-s12` and `gf-s1-s12`. In a standard profile the page shows a warning banner and mutation buttons are disabled.

## 3. Runtime suppression and defense-in-depth isolation checklist

Automatic training-profile suppression is **implemented**: in the training profile the scheduler tick (`schedule-tick.ts`) and job execution (`run-job.ts`, `job-worker.ts`) return `training_profile_skipped` and exit 0 before any heartbeat, claim, `job_run` write, lock or handler side effect, and outbound integration clients (LLM provider calls, OTel span export, web research/search/fetch, DART, public-data collectors, notification email/webhook) fail closed with `training_blocked` before any network call. Startup logs a warning naming configured external-integration env vars (names only, never values). Manual isolation remains recommended defense in depth because a few indirect low-level surfaces are not guarded (direct job-handler calls, the legacy `watch-run.ts`, low-level defaults). Perform the following before every training session and verify again after apply:

- [ ] Launch process environment sets `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, `CO_NEWBIZ_DB_PATH` to the dedicated training DB and `CO_NEWBIZ_BACKUP_DIR` to a training backup directory.
- [ ] Every external integration variable is explicitly exported blank in the launch environment as defense in depth: LLM provider/key/model, DART, Tavily/web-search (`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `SERPER_API_KEY`, `WEB_SEARCH_DDG_ENABLED=false`, `WEB_SEARCH_PLAYWRIGHT_ENABLED=false`), ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, and all `NOTIFY_*` transport keys. Explicit blank values shadow repo-root `.env` values.
- [ ] The OS scheduler tick is **not registered** on the training host. If `schedule_job` rows exist on the training DB, disable them on `/admin/schedule` and verify history has no recent runs.
- [ ] `CO_NEWBIZ_KOFIA_COLLECT` is not `on`; no connected OAuth clients are registered on the training instance.
- [ ] Confirm the startup log has no training-profile warning about configured integration env vars; after apply, confirm no `job_run` activity, no external notification delivery rows and no queued `localization.drain` / `localize_artifact` work was created.
- [ ] The training instance uses its own port (`7750` recommended) and is not reachable as the normal dev/prod app.

If any outbound activity occurs despite these guards and the checklist, stop the training server immediately, treat the instance as exposed, and recreate the dedicated training database.

## 4. Admin console workflow (`/admin/training`)

1. **Review cards.** Each scenario card shows title, track, mode, version, status (`Active` / `Removed` / `Never applied`), catalog-outdated chip, locale registrations (`ko`/`en` registered today; `ja` pending), active/latest run details, counts, retained counts, backup reference, and active accounts.
2. **Preview plan.** Press **Preview plan** on any scenario card (`bf-s1-s12`, `gf-s1-s12`, or a practice checkpoint), choose the apply locale and `learners` (disabled and fixed to 1 for showcase), and press **Compute plan**. The read-only plan shows blockers (`training_profile_required`, `locale_not_registered`, `scenario_already_active`, `account_collision`, invalid learners), warnings, planned accounts with actions (`Create` / `Reset password` / `Reuse system fixture` / `Collision`), the next run sequence, and row counts from a previous run when one exists (none on first apply). `localized_rows` shows the expected authored ko/en/ja localized row count for the scenario.
3. **Apply.** Type the exact scenario id and enter the current admin password; Apply sends the plan hash. If the DB/request changed, the response is `409 plan_stale` — recompute the plan. On success the response is no-store and opens the one-time credentials dialog.
4. **Reset or remove.** On an active card press **Reset** (remove + apply in one transaction, one backup, new run with `replaces_run_id`) or **Remove** (delete mutable owned rows, retain immutable/revoked rows, idempotent no-op if already removed). Both require the exact scenario id and current admin password. Remove keeps the summary dialog open (deleted/retained/revoked counts, disabled accounts, grant/membership revocation, FK violations, backup reference); Reset opens the new credentials dialog and states that earlier training-admin passwords are invalid.
5. **History and accounts.** The history panel lists recent runs and active-account summaries. Account actions reuse `/admin/users`: `reset_password`, `disable`, `enable` work normally; `delete` on a training-owned account returns `409 training_account_disable_only`; `set_role` returns `400 training_account_role_fixed`. Never edit ledger tables, audit rows or immutable gate rows.

## 5. Training accounts and credential handling

Applying a showcase scenario creates ten accounts: five learner personas (`trn-{scenario_id}-lead|analyst|viewer|entity-reviewer|group-reviewer`), one training admin (`trn-{scenario_id}-admin`) and four existing seed fixture accounts (`demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer`, `demo-admin`) recorded as disabled, no-login system fixtures. Only the six learner/admin accounts receive one-time credentials; showcase `learners` is fixed to 1. Applying a practice scenario with `learners` N creates `5 × N + 1` learner/admin accounts with numbered personas (`-01`..`-NN`) and one independent deal copy per learner (`{idPrefix}-l<nn>-...`); each learner persona is a member only of their own copy (no cross-learner access). Cohorts are dropped.

- Learner and training-admin accounts are active with `must_change_password = 1`, `preferred_locale` from the apply locale, and CSPRNG temporary passwords returned once in the credentials dialog (copy all / client-side CSV download). Closing the dialog discards them; nothing is stored in plaintext, logs, audit, ledger or browser persistent storage.
- Credentials are distributed only through an approved secure channel, never pasted into tickets, chat logs, repository files or screenshots. Collect or delete the CSV at session end.
- Lost credentials: enable the account if disabled and use `/admin/users` `reset_password`, or use scenario **Reset**, which issues a fresh set for all six accounts and rotates `trn-{scenario_id}-admin` (earlier admin passwords become invalid).
- Admin separation (ADR-0146): `trn-{scenario_id}-admin` is for admin-console exercises only and cannot open business screens; learner personas use business screens. Never use a real operational account as a training persona.
- Removal revokes active human-role grants and memberships first (`revoked_retained`), revokes sessions, API tokens, OAuth codes and share links, then disables accounts (never hard-deletes; history remains). Re-apply/reset re-enables accounts, resets passwords and re-issues missing grants/memberships.

## 6. Backup, restore and rollback

- **Automatic pre-operation backup:** every apply/remove/reset through `/admin/training` calls `scripts/co-newbiz/backup.ts` (WAL checkpoint + copy + row-count manifest) into `CO_NEWBIZ_BACKUP_DIR` before mutation. Failure aborts with `500 backup_failed` and no change; the file path is stored in `training_scenario_run.backup_ref` and shown on the card and credentials dialog.
- **Manual backup:** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`.
- **Automatic rollback:** a failed apply/remove/reset rolls back its SQLite transaction; no partial state commits and a failure audit row (`training.scenario.apply_failed` / `remove_failed` / `reset_failed`) is appended.
- **Full restore (CLI):** stop the training server first, then run `bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>`. The matching `.manifest.json` is required; restore checkpoints the live WAL to neutralize post-backup frames, copies the backup over the database and verifies every table's row count against the manifest, failing loudly on mismatch. The admin console has no restore button while the server holds the DB open. Base procedure: `docs/runbooks/backup-restore.md`.
- **Migration 0230 rollback:** `0230_training_scenarios.sql` is `@reversible: true`; rollback SQL drops `training_scenario_account`, `training_scenario_owned_row`, `training_scenario_run` (indexes and trigger drop with them). Official rollback remains pre-migration backup restore (ADR-0014). Ledger/run rows are retained indefinitely as the training audit trail (retention-excluded).
- **Migration 0232 rollback:** `0232_training_learners_cap20.sql` rebuilds `training_scenario_run` to widen the `learners` CHECK from 1–8 to 1–20 while preserving every row, index and FK; its guarded rollback restores the 1–8 CHECK only when no row has `learners > 8`, otherwise restore the pre-migration backup (ADR-0014).
- **Retained history:** removal retains protected immutable tables (audit, gate decisions/snapshots, waivers, conditions, archives, etc.) and their FK parents as `immutable_retained`, and access rows as `revoked_retained`; these rows are excluded from gate-integrity KPIs. Each apply/reset creates a fresh run-scoped namespace; earlier runs and their retained immutable rows stay untouched. To discard retained history completely, restore a pre-apply backup or recreate the dedicated training database — do not manually delete ledger/audit/immutable rows.

## 7. Troubleshooting

| Symptom / code | Cause | Action |
|---|---|---|
| Buttons disabled; `403 training_profile_required` | Not running the training profile or env not set at startup | Export `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` in the launch environment, point at the training DB, restart. `system_mode` does not enable training operations. |
| `409 scenario_already_active` | Scenario already has an active run | Remove or Reset it first (one active run per scenario id). |
| `409 plan_stale` | DB/request changed after planning | Recompute the plan and apply with the new hash. |
| `403 reauth_failed` / `429 reauth_rate_limited` | Wrong current admin password; 5 failures in 15 minutes (in-memory) | Re-enter the current password; wait for the window/reset or use another admin. Check `training.reauth_failed` audit. |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | Typed id mismatch, missing plan hash, malformed body/learners | Type the exact scenario id, compute a plan first, send learners 1–20 (showcase 1). |
| `404 scenario_not_found` / `run_not_found` | Unknown scenario or run id | Catalog: `bf-s1-s12`, `gf-s1-s12` and practice ids `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`. |
| `400 locale_not_registered` | Requested locale missing from `md_locale` | Use `ko` or `en`; `ja` requires the pending multilingual registry/`md_locale` row. |
| `409 account_collision` | Planned `trn-...` or fixture id exists as a non-training account | Inspect `/admin/users`; never overwrite a real account. Use a fresh training DB or resolve outside the workflow. |
| `409 run_not_active` | No active run for the scenario/run | Check card/history. Removing an already-removed run is a no-op. |
| `422 verification_failed` | In-transaction verification failed; rolled back | Read the issues and `training.scenario.apply_failed` audit row; fix and retry. |
| `500 backup_failed` | Backup dir unwritable or DB path missing | Fix `CO_NEWBIZ_BACKUP_DIR`/path permissions; no change was made. |
| `500 apply_failed` / `remove_failed` / `reset_failed` | Unexpected transactional error; rolled back | Check failure audit row and server log (error code only). |
| Credentials lost | Passwords shown once, never stored plaintext | `/admin/users` `reset_password` (enable first if disabled) or scenario Reset. |
| Admin cannot open business screens | Admin blocked from business routes by ADR-0146 | Use learner personas for business screens; training admin for admin console only. |
| Data remains after Remove | Immutable/access rows retained as history and excluded from KPIs | Expected. To discard, restore pre-apply backup or recreate the training DB. |
| Unexpected outbound activity | Runtime guards should return `training_profile_skipped` / `training_blocked`; an unguarded indirect low-level surface or misconfigured profile may be involved | Stop the server; confirm `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` at startup, check the startup warning and logs, verify explicit blank external env, disabled jobs and no OS tick; then recreate the training DB if needed. |
| `409 training_account_disable_only` / `400 training_account_role_fixed` | Delete/role change attempted on a training-owned account | Disable the account instead; roles are fixed by persona. |

## 8. Current limitations and gaps

- **Practice scope:** showcase `bf-s1-s12` and `gf-s1-s12` (`learners` fixed to 1, one shared read-only deal) plus all seven practice checkpoints (`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`) with `learners` 1–20, per-learner deal copies (`{idPrefix}-l<nn>-...`) and scoped memberships. Cohorts are dropped; re-apply with fewer learners leaves the dropped copy's retained immutable history inactive/tombstoned.
- **Localization:** scenario narrative is seeded into `localized_content` as a ko source mirror plus authored en and ja `human_edited` rows (machine-contract parity verified; no runtime LLM translation); UI catalogs and wiki trees cover `ko`, `en`, and `ja` (all active, request-only stage translation).
- **Train-profile suppression implemented; indirect surfaces remain:** scheduler ticks and job execution return `training_profile_skipped` before side effects, outbound integration clients (LLM, OTel, web research/search/fetch, DART, public-data collectors, notification email/webhook) fail closed with `training_blocked`, and startup warns with configured integration env var names only. A few indirect low-level surfaces are not guarded (direct job-handler calls, the legacy `watch-run.ts`, low-level defaults), so manual isolation with explicit blank keys in section 3 remains recommended defense in depth.
- **Seed provenance:** ledger ownership and gate-integrity KPI exclusion are implemented; seeded audits are attributed to the applying admin with `training.seed.<original>` and a `<run_id>:` target prefix, and the Seeded badge is wired on gate, committee, waiver and DD surfaces.
- **Wiki and projection:** `docs/training/**` is projected into `/wiki/training/<locale>/...`; training-specific general wiki pages `95-training-getting-started`, `96-training-practice-brownfield`, `97-training-practice-greenfield`, `98-training-exceptions`, `99-training-setup` exist in ko/en/ja with the server-side training token resolver (resolved link on an active run, plain label + note otherwise).
- **Run-scoped IDs:** every apply/reset allocates a fresh run-scoped namespace (`trn-<track>-r<seq>[-l<nn>]-<local>`); old run rows and immutable history stay untouched in the previous run.
- **Exception and committee coverage:** both showcase tracks seed the ten exception-path features on secondary deals (`bf-exceptions` / `gf-exceptions`), route-steering committees (Brown Field also has target-longlist-shortlist), and project `entity-ic-committee` + `group-ic-committee` sessions.
- **Capture pipeline:** `manual-capture.ts` + `capture-training.ts` support `--scenario`, `--locale ko|en|ja`, `--only`, `--out-dir`, `--manifest`, `--metadata-out` and repeatable `--actor <actor>=<persona>`; scenario captures seed through the training engine, log in as scenario persona accounts (default `analyst`→`lead`, `admin`→training admin, `password-change`→`lead`), and resolve entry-level `locales` plus manifest-level `locales.<locale>.captures` metadata. Legacy defaults are unchanged. Training capture manifests live under `training/captures/` (`bf-practice-s4`, `gf-practice-s5`); legacy `docs/wiki/ko/capture-manifest.json` remains supported.
- **Post-apply writes:** ownership triggers are dropped after apply; learner edits after apply are outside the ledger and will not be removed by Remove. Treat showcase data as read-only and reset/restore between sessions.
- **Other design surfaces:** the five flat training routes and the `/admin/training` overview/history endpoints, the Seeded badge, capture pipeline, and the training wiki/token resolver are implemented.

## 9. Related

- `docs/training/README.md` and `docs/training/{ko,en,ja}/` — setup, instructor guidelines and track scenario companions.
- `app/web-next/lib/training/` — profile guard, catalog, plan, accounts, ledger, rerun/removal/reset engine, row-ref provenance helpers.
- `db/migrations/0230_training_scenarios.sql` — ownership ledger migration.
- `docs/runbooks/backup-restore.md` — backup/restore and rollback discipline (ADR-0014/ADR-0015).
- `docs/designs/2026-12-19-training-demo-scenarios-design.md`, `docs/adr/0238-training-demo-scenarios-and-training-profile.md` — design and decision record.
- `docs/manuals/admin-manual.md`, `docs/manuals/operations-manual.md`, `docs/manuals/training-instance-manual.md` — role manuals with training cross-links.
