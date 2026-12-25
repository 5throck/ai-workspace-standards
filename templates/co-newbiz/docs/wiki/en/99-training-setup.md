---
id: 99-training-setup
lang: en
counterpart: 99-training-setup
doc_type: tutorial
stage: training
tracks: [greenfield, brownfield]
personas: [P1, P2, P3, P4, P5]
route: /admin/training
verified_on: '2026-12-21'
verified_build: dev-7748
source_verified_on: '2026-12-21'
translated_from_build: dev-7748
translated_from_hash: ccc13f71a14fca8bd0bbb8c2e007fc31cc3564364b818e09454067e14f001d81
scenario: bf-s1-s12
capture_ids: []
review_status: reviewed
---
# Training setup guide: preparing and operating the dedicated instance

**Purpose:** Covers environment variables for the dedicated training instance, apply, remove, and reset procedures, account and credential lifecycle, backup and restore, and troubleshooting in one place.

**Who and when:** Administrators and instructors who prepare and operate the training instance. Read before the first apply and before and after each class.

**Prerequisites:** Permission to run the server and a dedicated training database path. Never reuse an operating or development database.

Facilitation guidance is in [guidelines](/wiki/training/en/guidelines), and track companions are in [Brown Field scenario](/wiki/training/en/scenarios/brownfield) and [Green Field scenario](/wiki/training/en/scenarios/greenfield).

After apply, check the showcase deals at the [S1-S12 Brown Field showcase deal](training-token:{bfOpp}) and the [S1-S12 Green Field showcase deal](training-token:{gfOpp}).

## Why this stage

Training scenarios cannot be applied to the same database as real operating data. The dedicated profile, dedicated database, separate port, and blocked external integrations must all be in place so seeded data does not mix with operating records. This page summarizes the repository training-environment guide as screen-oriented steps.

## Steps

### 1. Prepare environment variables

1. Set `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`. Without it the instance runs as standard and refuses apply.
2. Set `CO_NEWBIZ_DB_PATH` to a dedicated training database file, for example `db/data/co-newbiz-training.sqlite`.
3. Set `CO_NEWBIZ_BACKUP_DIR` to a training-only backup directory.
4. Keep LLM, search, DART, public-data, and notification environment variables empty. External calls are blocked in the training profile, and empty values are defense in depth.

### 2. Start the instance and check the profile

1. Start the server on a separate port (recommended `7750`). Do not overlap with development or operating ports.
2. Confirm `/api/health` responds normally.
3. Sign in as an administrator and open `/admin/training` to confirm the `Training profile` badge.
4. Do not register OS scheduler jobs on the training instance. Scheduler ticks and job execution return a skipped result in the training profile.

### 3. Apply, remove, and reset scenarios

1. Preview the plan first and confirm the scenario id, apply locale, and learner count.
2. Re-enter the current administrator password for apply, remove, and reset. Repeated failures are rate-limited.
3. Apply runs in one transaction and commits only after verification passes. On failure it rolls back with no change and records a failure audit.
4. Remove revokes access rows first, deletes mutable rows child-first, and retains immutable rows.

### 4. Accounts and credentials

1. Learner account ids are deterministic from scenario, persona, and practice number: `trn-<scenario>-lead`, with `-01` appended for practice.
2. Credentials are shown once in the apply response and are never stored in the database, audit, or ledger.
3. If a password is lost, reset it on `/admin/users` or reset the scenario.
4. Training-owned accounts cannot be deleted and can only be disabled. Role changes are not allowed.

### 5. Backup and restore

1. A pre-operation backup is created automatically before apply, remove, and reset, and its path is recorded on the run.
2. Full restore runs the repository restore script after stopping the server. There is no restore button in the admin console.
3. Follow [backup and restore](../../runbooks/backup-restore.md) and the [training environment runbook](../../runbooks/training-environment.md) for details.

### 6. Troubleshooting

| Symptom or code | Cause | Action |
|---|---|---|
| `403 training_profile_required` | Not the training profile or env set after startup | Set the profile env and restart |
| `409 scenario_already_active` | The scenario already has an active run | Remove or reset it first |
| `409 plan_stale` | The database or request changed after planning | Recompute the plan and apply with the new hash |
| `409 account_collision` | A planned account id collides with a non-training account | Inspect `/admin/users` and use a fresh training database |
| `422 verification_failed` | Verification failed during apply and rolled back | Read the failure audit and verification issues |
| `500 backup_failed` | Backup directory permission or path problem | Check the backup directory and database path |

## Check the result

| Check item | Where you see it |
|---|---|
| Training profile and active run | Profile badge and scenario cards on `/admin/training` |
| Apply, remove, and reset history | Run history and audit log |
| Account status and password reset | Training account badge on `/admin/users` |
| Backup file path | Run card and credentials dialog |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Applying to the development database is fine | Only a dedicated training database is supported |
| Changing env applies immediately | The profile is read at process start; restart is required |
| A backup file can be edited and restored directly | Restore goes through the restore script and manifest verification |
| Training accounts can be deleted for cleanup | Only disable is allowed and history remains |

## Check yourself

Name the three environment variables required to start the training instance and the items to check when `403 training_profile_required` occurs.

## Key takeaways

- The dedicated profile, dedicated database, separate port, and blank external keys are the baseline isolation.
- Apply, remove, and reset pass through plan, re-authentication, backup, one transaction, and verification.
- Credentials are shown once and accounts are disabled, never deleted.

Previous: [98-training-exceptions](98-training-exceptions.md) | First: [Home](Home.md)
