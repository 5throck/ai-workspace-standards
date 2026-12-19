# Store migrations - co-workspace

**Audience**: the operator and the next developer. **Scope**: how the SQLite stores are
versioned, what each migration does, how an upgrade runs, what the downgrade guard refuses,
and how to recover.

Source of truth: `services/co-workspace/src/migrations.ts` (steps, runner, heads) and the
store constructors in `src/users.ts` and `src/registry-db.ts`.

---

## 1. Stores and versions

| Store | Path | Runner | Version |
|---|---|---|---|
| Accounts, sessions, groups, policies | `<data>/tenants/users.db` | `runMigrations` (default `MIGRATION_STEPS`) | `PRAGMA user_version`, current head **4** |
| Team registry | `<data>/tenants/registry.db` | `runMigrations(..., REGISTRY_MIGRATION_STEPS)` | `PRAGMA user_version`, current head **6** |
| Turn summaries | `<data>/tenants/turns.db` | none | additive `CREATE TABLE IF NOT EXISTS` plus a guarded `ALTER TABLE ... ADD COLUMN acting_principal` |
| Audit trail | `<data>/tenants/audit.db` | none | `CREATE TABLE IF NOT EXISTS` only |

`MIGRATION_HEAD` is the highest step version known to this binary (`4`).
`REGISTRY_MIGRATION_HEAD` is `6`. The two stores version independently: each has its own
`user_version`, but they share the step-numbering sequence, so "v5" names the same
round-3 change on both stores. There is no users.db v5 step, because shared teams needed
no users.db change. Registry v6 (variables schema) is registry-only as well, so users.db
stays at head 4.

**Semantics of `user_version`**: a database at version N has every step with
`version <= N` applied. Steps run in order; each is idempotent. A fresh database runs every
step. Re-running a migrated database applies nothing.

---

## 2. What the steps do

### users.db

| Version | Name | What it changes | Reversible? |
|---|---|---|---|
| 1 | tenant-loop groups | creates `groups`, `user_groups` | yes (drop tables) |
| 2 | PII-safe user columns | adds `login_id`, `email_hash`, `verified_at`, `must_change_password`, `temp_password_expires`, session timestamps; rebuilds `users` to make `email` nullable; creates the login and email-hash indexes | effectively yes via the pre-migration backup; the rebuild is not a reverse step |
| 3 | admin console groups | adds `groups.kind/policy/description/created_at`, `users.disabled_at`; indexes `user_groups(principal)` and `groups(kind)` | yes (additive) |
| 4 | named policies and loop enrollments | creates `policies`, `policy_assignments`, `loop_enrollments`, `loop_operators`; converts legacy `groups.policy` blobs into named group-only policies and sets the legacy column to NULL; converts each `kind='loop'` group to `kind='general'` plus an active `(group, '*')` enrollment and its operators | **no** |

### registry.db

| Version | Name | What it changes | Reversible? |
|---|---|---|---|
| 5 | shared teams | adds `team_kind` (default `personal`) and `owner_group`; refuses boot when two rows share a non-NULL `key`; replaces the non-unique `idx_tenants_key` with `idx_tenants_key_unique` | **no** |
| 6 | variables schema (stage 2; store/inject active from stage 4 behind `CO_WORKSPACE_VARIABLES=store\|inject`) | creates `variables`, `variable_history`, `variable_keys`, `variable_meta`, `variable_scrub_pending` plus `idx_variables_scope` and `idx_variable_scrub_pending_tenant`; schema only, no data seeded; store/inject read/write these tables when `CO_WORKSPACE_VARIABLES=store` or `inject` (default `off`) | yes (drop tables); still one-way for the downgrade guard — an older binary refuses a v6 registry |

Steps v4, v5 and registry v6 run inside one `db.transaction`. A crash mid-step rolls back
to the previous version instead of stranding a half-applied schema. The runner itself
applies steps without a per-step transaction; the transaction is inside each step.

---

## 3. When migrations run

At startup, before the server listens:

- `UserStore`'s constructor opens `users.db` and calls `runMigrations`.
- `TenantRegistry`'s constructor opens `registry.db` and calls `runMigrations` with the
  registry steps.
- On failure the constructor closes the handle and rethrows; the process exits with the
  error printed.

There is no migration CLI and no `--migrate` flag. Upgrading the stores means starting the
new binary once.

---

## 4. Upgrade procedure

1. **Back up first.** Migrations are not reversible; the backup is the only recovery
   point.
   ```sh
   cd services/co-workspace/docker
   docker compose stop
   DATA_HOST=$(sed -n 's/^CO_WORKSPACE_DATA_DIR_HOST=//p' .env)
   cp -a "$DATA_HOST" "$DATA_HOST.bak-$(date +%Y%m%d-%H%M%S)-pre-v5"
   ```
2. **Deploy the new binary** (new image or new checkout) and start it.
   ```sh
   ./rebuild.sh
   docker compose up -d
   docker compose logs -f --tail=200 co-workspace
   ```
3. **Read the boot log.** Success looks like `running as uid N` followed by the runtime
   credential line and sweep lines, with no exception. Failure prints the refusal reason
   and the process exits.
4. **Verify the versions.**
   ```sh
   docker compose exec co-workspace bun -e '
   import { Database } from "bun:sqlite";
   for (const name of ["users", "registry"]) {
     const db = new Database(`/data/tenants/${name}.db`);
     console.log(name, JSON.stringify(db.query("PRAGMA user_version").get()));
     db.close();
   }'
   ```
   Expected: `users` 4, `registry` 6.
5. **Check data**, not just versions: sign in, open a team, confirm history.
6. Keep the backup for at least the verification window defined in
   [`backup-restore.md`](backup-restore.md).

---

## 5. Rollback posture

There is no down migration. "Rollback" means one of two things:

### 5.1 Roll back the code, before it migrated

If the new binary never started, the stores are untouched. Check out the previous commit
and rebuild; nothing else is needed.

### 5.1b users.db v6 — per-principal entitlement versions (2026-12-19, one-way)

The 2026-12-19 co-workspace UI design (§Admin-only access) adds a per-principal
entitlement version (migration v6: `sessions.entitlement_version` + `entitlement_versions`
table). The version bumps on every admin-role grant or revocation, every group-membership
change, and logout; admin surfaces compare the session's recorded version on every request
and stream and fail closed after a mismatch.

Consequences for operators:

- **After upgrading to v6, every admin session must sign in again once.** Pre-v6 sessions
  carry no recorded version (NULL) and fail the admin gate fail-closed.
- **An older binary refuses a v6 users.db** (`MigrationDowngradeError` via the downgrade
  guard). Rolling the gateway back to a pre-v6 build requires **restoring the
  pre-migration `users.db` backup** — the same posture as the v4 one-way step.
- users.db v5 is deliberately skipped: registry.db v5 = shared teams, and the two stores
  share one numbering sequence.

### 5.2 Roll back the code after a one-way migration

An older binary refuses to open a store whose `user_version` is above its own head. The
gateway exits with `MigrationDowngradeError` and a message that names the one-way step and
the backup as the recovery. To go back you must both:

1. check out the older commit and rebuild, **and**
2. restore the pre-upgrade data dir ( [`backup-restore.md`](backup-restore.md) section 6).

Restoring only the binary without the data will not boot. Restoring only the data against
the newer binary is safe if the backup is older: migrations re-apply.

### 5.3 Data-only recovery

If a migration produced wrong data but the schema is current, restore the backup. Do not
hand-edit policy or enrollment rows unless you have recorded exactly which rows you
changed; the v4 migration nulls the legacy column, so a reverse data migration would have
to reconstruct it from the named policies.

---

### 5.4 Registry v6: schema-only variables tables

Registry migration v6 shipped the environment-variables schema one release before the
store API (design
`docs/designs/2026-12-19-co-workspace-environment-variables-design.md` §2, §8, §10
stage 2). Stage 3 activates the encrypted store and its HTTP API behind
`CO_WORKSPACE_VARIABLES=store` or `inject` (default `off`; a ring is required for both).

| Table | Purpose |
|---|---|
| `variables` | One encrypted variable row: `id` (random UUID, never reused), `scope` (`platform`/`team`/`personal`), `scope_id` (`''` for platform, tenant id for team, principal for personal), `name`, `kind` (`plain`/`secret`), ciphertext + nonce encrypted under a per-row DEK, `wrapped_dek` + `wrap_nonce` + `kek_version`, exact `value_bytes`, `inject_for` caller-kind set, optional `description`, optimistic-concurrency `version`, timestamps/actor metadata. `UNIQUE (scope, scope_id, name)`; lookup index on `(scope, scope_id)` |
| `variable_history` | Previous encrypted values of plain rows only (last 10 per row, for rollback). Secrets keep no history. `PRIMARY KEY (variable_id, version)`; `variable_id` references `variables(id) ON DELETE CASCADE` |
| `variable_keys` | Key-check value (`kcv`) per KEK version, for boot-time ring verification |
| `variable_meta` | Single-row store metadata (`id = 1`): `install_id` and `process_exposed_versions` (default `'[]'`) |
| `variable_scrub_pending` | Transcript scrub markers: `tenant_id`, `turn_id`, `runtime`, `entries` (`<variable id>@<version>` pairs, never values), `created_at`, `sealed_at`. `PRIMARY KEY (tenant_id, turn_id)`; index on `tenant_id` |

**Why schema one release early.** The schema is additive-only, so the release-N binary
opens and ignores a v6 registry, and a binary rollback by one release (N-1) still opens
the registry unchanged. Shipping the schema first means the store release does not combine
a schema migration with the feature.

**Downgrade behavior.** A binary that knows only v5 (or earlier) hits the downgrade guard
on a v6 registry: `runMigrations` throws `MigrationDowngradeError` before applying
anything, so the database is never mutated (`user_version` stays 6 and the v6 tables are
left in place). The gateway exits with that error. There is no down migration; the
recovery is to restore the pre-migration backup (the data dir copy taken before the
upgrade, runbook §5.2) alongside the older binary, and to keep the newer binary when the
v6 tables are present. Losing the v6 tables costs nothing in the stage-2 release because
no rows exist yet, but the guard refuses regardless of data.

## 6. The v5 duplicate-key refusal

Migration v5 makes `tenants.key` UNIQUE. Two rows with the same key would make team
resolution non-deterministic (first row wins in `findByKey`), so the migration **refuses**
rather than deduplicating. The error names every duplicate key and its row count:

```
registry migration v5 refused: duplicate tenants.key values make team resolution
non-deterministic - resolve by hand before upgrading: <key> (<n> rows)
```

Recovery, in order of preference:

1. **Restore the pre-upgrade backup** and fix the data with the old binary running.
2. **Resolve the duplicates by hand**, then restart. Inspect them with:
   ```sh
   docker compose exec co-workspace bun -e '
   import { Database } from "bun:sqlite";
   const db = new Database("/data/tenants/registry.db");
   console.table(db.query("SELECT key, COUNT(*) AS n FROM tenants WHERE key IS NOT NULL GROUP BY key HAVING COUNT(*) > 1").all());
   db.close();'
   ```
   Decide which row is the real team for each key; archive or delete the other one through
   the admin console after the gateway boots on the fixed data. The refused transaction
   rolled back the schema changes, so the store is still at its previous version and
   bootable by the previous binary.

NULL keys (native and attached rows) never conflict: SQLite UNIQUE indexes do not
constrain NULLs.

---

## 7. The downgrade guard, precisely

`runMigrations` reads `PRAGMA user_version`. If it is greater than the head known to this
binary, it throws `MigrationDowngradeError` and opens nothing. This protects against an
older binary guessing at a schema it does not know.

Consequences:

- You cannot run an old gateway image against a store migrated by a newer one.
- You cannot "try" a newer image without a backup: if it starts, it migrates.
- A downgrade error is a signal, not a bug. Read the message: it names the one-way step and
  tells you to restore the backup.

---

## 8. Verification record

The restore test recorded in [`backup-restore.md`](backup-restore.md) exercised this exact
path on 2026-12-08 against a copy of `data.bak-20261111-070547-pre-v4v5`:

| Check | Result |
|---|---|
| `users.db` from version 3 to head 4 | 1 step applied, users preserved |
| `registry.db` from version 0 to head 5 | 1 step applied |
| `integrity_check` on all four stores after restore | `ok` |
| `user_version` forced above head, then reopened | `MigrationDowngradeError`, refused |

---

## 9. Developer notes

- A new step is appended to `MIGRATION_STEPS` or `REGISTRY_MIGRATION_STEPS` with the next
  integer version. Never renumber an existing step; a shipped version is permanent.
- A step that is not reversible must say so in its name and comment, and must be listed in
  this document.
- Use `CREATE TABLE IF NOT EXISTS` and guarded `ALTER` (catch only "duplicate column
  name") so a re-run is a no-op.
- Wrap a multi-statement/one-way step in `db.transaction`.
- `PRAGMA user_version` cannot take bound parameters; the runner interpolates the integer
  constant.
- The registry store versions separately. If a change touches only one store, only that
  store's head moves.
- Turns and audit have no versioned runner. Additive columns there use the guarded-ALTER
  pattern in their constructors.
