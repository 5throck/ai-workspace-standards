# Backup and restore - co-workspace

**Audience**: the operator. **Scope**: what to back up, the retention policy, the restore
procedure, and the recorded restore test.

Read alongside [`operator-runbook.md`](operator-runbook.md) (stop/start, health) and
[`migrations.md`](migrations.md) (why a pre-migration backup is mandatory).

---

## 1. What the stores hold

The gateway keeps four SQLite databases under `<data dir>/tenants/`. All run in WAL mode,
so each live database also has `-wal` and `-shm` files beside it.

| Store | Contents |
|---|---|
| `users.db` | accounts (`users`), sessions (`sessions`), reset tokens (`reset_tokens`), pending email verifications (`pending_verifications`), groups (`groups`, `user_groups`), named policies (`policies`, `policy_assignments`), loop enrollments (`loop_enrollments`, `loop_operators`) |
| `registry.db` | one row per team (`tenants`): id, variant, status, name, owner principal, registry key, created time, and the full record as JSON (project paths, usage counters, attach fields) |
| `audit.db` | append-only audit trail (`audit`): timestamp, actor principal, action, target, detail |
| `turns.db` | per-team turn summaries (`turns`): sequence, session id, exit code, final text, token counts, acting principal. Pruned to the last 100 turns per team |

Beside the stores:

| Path | Contents |
|---|---|
| `<data>/storage/<principal>/<folder>/project` | the team's project files (whatever the agent wrote; may contain user or customer data) |
| `<data>/storage/<principal>/<folder>/hermes-home` | the team's Hermes home, including `config.yaml` with the provider key in plaintext |
| `<data>/turn-config.json` | runtime overlay, mode `0600`, plaintext provider key |
| `<data>/mail-outbox/` | verification mails (raw email addresses, short-lived) |
| `<data>/seed/shared/` or the configured shared auth dir | legacy OAuth token store (only in legacy seed mode) |

A backup therefore contains credentials and personal data. Protect it with the same care
as the live data dir: restrictive directory permissions, no public cloud share, no copy
into the repository.

The stores live under `data/tenants/`, not directly under `data/`.

---

## 2. Consistency: the online backup command

A plain `cp -a` of a live WAL database can capture a torn state: writes sitting in the
`-wal` file are part of the database but are not in the `.db` file until a checkpoint.
The service therefore ships an online backup command (`scripts/backup.ts`) that uses
SQLite's own snapshot statement (`VACUUM INTO`) over a **read-only connection**. The
snapshot includes committed WAL frames, so a running gateway is safe and the stores have
no torn-copy window. The stop/copy procedure remains documented below for volume-subpath
deployments and as a fallback.

### 2.1 Take an automated backup (recommended)

```sh
cd services/co-workspace

# Uses $CO_WORKSPACE_DATA_DIR, or ./data when the variable is unset.
bun run backup

# Explicit data dir and policy:
bun scripts/backup.ts --data-dir /srv/co-workspace-data --keep-daily 7 --keep-weekly 4
```

What the command does:

1. Discovers every SQLite store under `tenants/` (`users.db`, `registry.db`, `audit.db`,
   `turns.db`).
2. Creates `<data>.bak-<YYYYMMDD-HHMMSS>/` beside the data dir with mode `0700`, and
   snapshots each store into `tenants/` with `VACUUM INTO`.
3. Verifies every copy with `PRAGMA integrity_check`, records `user_version`, and writes
   `manifest.json` (mode `0600`).
4. Copies the rest of the data dir — `storage/`, `turn-config.json`, `mail-outbox/`,
   legacy seed files — with `cp -a` semantics (mode, timestamps, symlinks). That file copy
   is best-effort while agents are writing; the SQLite snapshots are the consistent part.
   Pass `--db-only` to back up only the stores.
5. Fails closed: a failed snapshot or verification removes the partial backup directory
   and exits 1, so a half-written directory can never pass as a recovery point.
6. Prunes older backups under the policy in section 3. A candidate that fails
   verification is **never** deleted; the command keeps it, reports it, and exits 1.

Flags: `--dry-run` (print the plan and prune candidates, write and delete nothing),
`--no-prune`, `--db-only`, `--json`. Exit codes: 0 success, 1 failure, 2 usage.

### 2.2 Scheduling (host responsibility)

The repository ships **no scheduler** and installs no cron entry. Add the invocation on
the host that runs the service. A daily cron entry at 03:15:

```cron
15 3 * * * cd /srv/ai_workspace/services/co-workspace && \
  CO_WORKSPACE_DATA_DIR=/srv/co-workspace-data /usr/local/bin/bun scripts/backup.ts \
  >> /var/log/co-workspace-backup.log 2>&1
```

A non-zero exit is the failure signal; cron mails non-empty output to the operator.
The backup, verification result, and prune list are appended to the log. The same
command works from a systemd timer or the platform's job runner — only the invocation
is documented here; none is installed by this repository.

The data-retention sweep is the companion job (details in
[`data-handling.md`](data-handling.md) §4.1) — it deletes expired verification rows that
still hold a raw email:

```cron
30 3 * * * cd /srv/ai_workspace/services/co-workspace && \
  CO_WORKSPACE_DATA_DIR=/srv/co-workspace-data /usr/local/bin/bun scripts/prune-verifications.ts --apply \
  >> /var/log/co-workspace-backup.log 2>&1
```

### 2.3 Full-stop copy (fallback and volume-subpath mode)

Use this when you need a quiescent copy of everything (for example a named Docker
volume, which the script cannot snapshot) or when the online command is unavailable.

Docker:

```sh
cd services/co-workspace/docker

# Read the host path from the operator .env (never hardcode it in a script)
DATA_HOST=$(sed -n 's/^CO_WORKSPACE_DATA_DIR_HOST=//p' .env)
echo "data dir: $DATA_HOST"          # confirm before copying

docker compose stop
cp -a "$DATA_HOST" "$DATA_HOST.bak-$(date +%Y%m%d-%H%M%S)"
docker compose start
docker compose ps
```

Bare metal:

```sh
cd services/co-workspace
# stop the gateway process first (Ctrl-C, or your supervisor's stop command)
cp -a data "data.bak-$(date +%Y%m%d-%H%M%S)"
# start the gateway again
```

Name backups `data.bak-<timestamp>` (optionally with a reason suffix, for example
`data.bak-20261208-093000-pre-v5`). The repository's existing backups follow this pattern.

### 2.4 Copy a single store instead?

For a targeted pre-migration copy, prefer the online command with `--db-only`; it copies
all stores consistently without stopping the gateway. If you must copy by hand, stop the
stack and copy `tenants/users.db` together with `tenants/users.db-wal` and
`tenants/users.db-shm` if they exist. Copying only the `.db` file from a stopped instance
is safe because the graceful shutdown checkpoints the WAL. Copying from a running
instance by hand is not.

---

## 3. Retention policy

The backup command enforces this policy. A backup that has never been restored is a hope,
not a control: run the restore test in section 7 monthly, and after any change to the
stores.

| Rule | Value |
|---|---|
| Mandatory backup points | before every code upgrade, before every store migration, before any manual data repair |
| Routine cadence | daily (schedule the command as in 2.2) |
| Keep daily | the newest backup of each of the **7** most recent days |
| Keep weekly | the newest backup of each of the **4** most recent ISO weeks older than the daily window |
| Minimum floor | the **2** newest backups are always kept |
| Config | `CO_WORKSPACE_BACKUP_KEEP_DAILY` / `CO_WORKSPACE_BACKUP_KEEP_WEEKLY`, or `--keep-daily` / `--keep-weekly` |
| Verification | every new copy and every prune candidate is checked with `PRAGMA integrity_check` |
| Never deleted | a backup that fails verification, an unrecognised directory name, the backup just created |

Pruning is deterministic: the command lists candidates, verifies each one, and deletes
only verified copies. `--dry-run` prints the candidate list without deleting anything.
To inspect the list yourself:

```sh
DATA_HOST=$(sed -n 's/^CO_WORKSPACE_DATA_DIR_HOST=//p' services/co-workspace/docker/.env)
ls -1dt "$DATA_HOST".bak-* | tail -n +8     # older than the newest 7 days
```

Delete individual directories by their exact printed path. Do not run a wildcard delete
against the parent directory. Do not delete a backup you have not verified.

---

## 4. What is not covered

- No off-host copy and no encryption. A backup on the same disk does not survive disk loss.
- No point-in-time recovery: the granularity is one copy at one moment.
- No backup of the workspace checkout or `templates/`; those live in git.
- No backup of a Docker named volume by `cp`; in volume-subpath mode
  (`CO_WORKSPACE_DATA_VOLUME`) the online command cannot reach the volume either — use
  `docker run --rm -v <volume>:/data ... tar` or the daemon's volume export, and stop the
  stack first.

---

## 5. Verify a backup without restoring it

Every backup the online command creates has already passed `PRAGMA integrity_check`, and
the result is recorded in the backup's `manifest.json`. To re-check a copy by hand on the
host:

```sh
BACKUP=/srv/co-workspace-data.bak-20261208-031500
bun -e '
import { Database } from "bun:sqlite";
import { readdirSync } from "node:fs";
const dir = process.argv[1] + "/tenants";
for (const file of readdirSync(dir).filter((f) => f.endsWith(".db"))) {
  const db = new Database(`${dir}/${file}`, { readonly: true });
  console.log(file, JSON.stringify(db.query("PRAGMA integrity_check").all()),
              JSON.stringify(db.query("PRAGMA user_version").get()));
  db.close();
}' "$BACKUP"
```

Inside the deployment the same check against the live stores (useful after a restore) is:

```sh
cd services/co-workspace/docker
docker compose exec co-workspace bun -e '
import { Database } from "bun:sqlite";
for (const name of ["users", "registry", "audit", "turns"]) {
  const db = new Database(`/data/tenants/${name}.db`);
  const integrity = db.query("PRAGMA integrity_check").get();
  const version = db.query("PRAGMA user_version").get();
  console.log(name, JSON.stringify(integrity), JSON.stringify(version));
  db.close();
}'
```

Expected: `integrity_check` returns `ok` for every store. `user_version` tells you which
migration level the copy is at (`users.db` at 4 and `registry.db` at 5 are current; lower
values upgrade on the next boot).

---

## 6. Restore procedure

Restore is a filesystem operation performed while the gateway is stopped. There is no
restore endpoint and no `--restore` flag.

1. **Stop the gateway.**
   ```sh
   cd services/co-workspace/docker
   docker compose stop
   ```
2. **Set the paths and confirm them.**
   ```sh
   DATA_HOST=$(sed -n 's/^CO_WORKSPACE_DATA_DIR_HOST=//p' .env)
   TS=$(date +%Y%m%d-%H%M%S)
   ls -d "$DATA_HOST" "$DATA_HOST".bak-*    # the live dir and the candidates
   ```
3. **Move the current data aside** (do not delete it; it may be the only evidence of what
   went wrong).
   ```sh
   mv "$DATA_HOST" "$DATA_HOST.corrupt-$TS"
   ```
4. **Copy the chosen backup into place.**
   ```sh
   cp -a "$DATA_HOST.bak-<timestamp>" "$DATA_HOST"
   ```
5. **Fix ownership on Linux** (macOS Docker Desktop maps ownership, so this is a no-op
   there). The gateway and turn containers run as uid/gid 10000.
   ```sh
   sudo chown -R 10000:10000 "$DATA_HOST"
   ```
6. **Start and verify.**
   ```sh
   docker compose start
   docker compose ps
   curl -fsS http://127.0.0.1:9030/health
   docker compose logs --tail=100 co-workspace
   ```
   A boot that reaches `running as uid ...` and prints no migration refusal is healthy.
7. **Check the data**, not just the process: sign in, open a team, confirm history and
   files. Then run the integrity check from section 5.

If the restored stores are older than the running binary, migrations apply at startup. If
they are newer, the downgrade guard refuses the boot; see
[`migrations.md`](migrations.md).

### 6.1 After a failed restore

The moved-aside directory is still there (`$DATA_HOST.corrupt-<ts>`). Stop the stack,
move it back, and start again. Nothing in the procedure deletes the previous state.

---

## 7. Recorded restore test

**Date**: 2026-12-08
**Operator**: co-workspace readiness session (documentation only; no service code changed)
**Snapshot restored from**: `services/co-workspace/data.bak-20261111-070547-pre-v4v5`
(a stopped-state copy taken before the users.db v4 / registry.db v5 migration)
**Target**: a temporary directory outside the repository and outside the live data dir.
The live `data/` was not opened for writing and was not modified.

### 7.1 Steps performed

1. Created a temporary directory under the system temp root.
2. Copied the snapshot into it:
   `cp -a data.bak-20261111-070547-pre-v4v5 "$TMP/data-restored"`.
3. Opened every store in the copy with `bun:sqlite` and read
   `PRAGMA integrity_check` and `PRAGMA user_version`.
4. Counted rows before the upgrade: users, tenants, turns, audit.
5. Ran the real migration runner (`runMigrations` from
   `services/co-workspace/src/migrations.ts`, `REGISTRY_MIGRATION_STEPS` for the registry)
   against the restored copy, exactly as `UserStore` and `TenantRegistry` do at boot.
6. Read the resulting versions and confirmed row counts were preserved.
7. Made a throwaway copy of the upgraded `users.db`, set `PRAGMA user_version` above
   `MIGRATION_HEAD`, reopened it, and confirmed the downgrade guard refuses.

### 7.2 Outcome

| Check | Result |
|---|---|
| `users.db` integrity after restore | `ok` (version 3 before upgrade) |
| `registry.db` integrity after restore | `ok` (version 0 before upgrade) |
| `turns.db` integrity after restore | `ok` |
| `audit.db` integrity after restore | `ok` |
| Rows before upgrade | users 3, tenants 2, turns 12, audit 147 |
| `users.db` upgrade | 1 step applied, reached head 4, user rows preserved |
| `registry.db` upgrade | 1 step applied, reached head 5 |
| Policy/enrollment rows created by v4 from this snapshot | 0 (the snapshot had no legacy group policies) |
| Downgrade guard | `MigrationDowngradeError` raised, opening refused |

The restore produced a bootable store set at the current schema head with every row
preserved. The test restores and upgrades the stores; it does not boot a gateway against
the restored directory, so HTTP-level behavior after a restore is verified by the
operator's post-restore check in section 6 step 7.

### 7.3 Repeat cadence

Monthly, and immediately after any change to `src/migrations.ts`, the store schemas, or the
data-dir layout. Record the date, snapshot name, and outcome in this section.

## 8. LibreChat stack (stage 1)

The `co-workspace-next` project keeps its state in the volumes `mongo-data`, `cache-data`,
`uploads`, `images` and `logs`, the data directory (`CO_WORKSPACE_NEXT_DATA`: workspaces, team
bundles, audit and job database) and `stack.env`. Sections 1 to 7 do not apply to it:
`bun run backup` covers only the current gateway.

A backup holds every secret of the stack. Without `CREDS_KEY` and `CREDS_IV` of `stack.env`, stored
credentials cannot be read. Keep the backup directory private (mode `0700`).

Last tested on 2026-12-25 on an isolated test stack: a backup restored into a second project kept
accounts, agents, skills, conversations and workspace files, the converter reported no change and a
new chat answered.

The blocks below run from `services/co-workspace/docker/librechat` in one shell. They use these
variables:

| Variable | Meaning | Default |
|---|---|---|
| `CO_WORKSPACE_NEXT_STATE` | state folder that holds `stack.env` | `~/.co-workspace-next` |
| `CO_WORKSPACE_NEXT_PROJECT` | compose project | `co-workspace-next` |
| `BACKUP` | the backup directory | set it yourself |

### 8.1 Backup

The stack is stopped for the copy, so that the database, the cache and the files agree.

```sh
(
set -eu
export CO_WORKSPACE_NEXT_STATE="${CO_WORKSPACE_NEXT_STATE:-$HOME/.co-workspace-next}"
P="${CO_WORKSPACE_NEXT_PROJECT:-co-workspace-next}"
BACKUP="${BACKUP:-$HOME/co-workspace-next.bak-$(date +%Y%m%d-%H%M%S)}"
(umask 077 && mkdir "$BACKUP")
./up.sh down
IMG=$(sed -n 's/^MONGODB_IMAGE=//p' "$CO_WORKSPACE_NEXT_STATE/stack.env" | tail -n 1)
DATA=$(sed -n 's/^CO_WORKSPACE_NEXT_DATA=//p' "$CO_WORKSPACE_NEXT_STATE/stack.env" | tail -n 1)
for v in mongo-data cache-data uploads images logs data; do
  src="${P}_$v"
  [ "$v" != data ] || src="$DATA"
  docker run --rm --network none --user 0 --entrypoint tar -v "$src:/v:ro" -v "$BACKUP:/backup" \
    "$IMG" -C /v --numeric-owner -cpf "/backup/$v.tar" .
done
cp -p "$CO_WORKSPACE_NEXT_STATE/stack.env" "$BACKUP/stack.env"
ls -l "$BACKUP"
)
```

Check that the folder holds six `.tar` files and `stack.env`, then start the stack again with
`./up.sh`.

### 8.2 Restore into a new project

Restoring into a new project and state folder leaves the old one untouched, so it is also the way to
test a backup. Set `CO_WORKSPACE_NEXT_PROJECT` to a project that does not exist yet and
`CO_WORKSPACE_NEXT_STATE` to an empty folder. To run it beside the old project, set three free ports
with `LIBRECHAT_PORT`, `LINK_PORT` and `ISSUER_PORT`; otherwise stop the old project first.

```sh
(
set -eu
P="${CO_WORKSPACE_NEXT_PROJECT:?}"
: "${CO_WORKSPACE_NEXT_STATE:?}" "${BACKUP:?}"
[ -z "$(ls -A "$CO_WORKSPACE_NEXT_STATE/data" 2>/dev/null)" ] || { echo "the data folder is not empty" >&2; exit 1; }
[ -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$P")" ] || { echo "project $P already has volumes" >&2; exit 1; }
mkdir -p "$CO_WORKSPACE_NEXT_STATE/data" && chmod 700 "$CO_WORKSPACE_NEXT_STATE"
{
  grep -v '^CO_WORKSPACE_NEXT_DATA=' "$BACKUP/stack.env"
  echo "CO_WORKSPACE_NEXT_DATA=$CO_WORKSPACE_NEXT_STATE/data"
  [ -z "${LIBRECHAT_PORT:-}" ] || echo "LIBRECHAT_PORT=$LIBRECHAT_PORT"
  [ -z "${LINK_PORT:-}" ] || echo "LINK_PORT=$LINK_PORT"
  [ -z "${ISSUER_PORT:-}" ] || echo "ISSUER_PORT=$ISSUER_PORT"
} > "$CO_WORKSPACE_NEXT_STATE/stack.env"
chmod 600 "$CO_WORKSPACE_NEXT_STATE/stack.env"
IMG=$(sed -n 's/^MONGODB_IMAGE=//p' "$BACKUP/stack.env" | tail -n 1)
for v in mongo-data cache-data uploads images logs data; do
  dst="${P}_$v"
  if [ "$v" = data ]; then
    dst="$CO_WORKSPACE_NEXT_STATE/data"
  else
    docker volume create --label "com.docker.compose.project=$P" --label "com.docker.compose.volume=$v" "$dst" >/dev/null
  fi
  docker run --rm --network none --user 0 --entrypoint tar -v "$dst:/v" -v "$BACKUP:/backup:ro" \
    "$IMG" -C /v --numeric-owner -xpf "/backup/$v.tar"
done
./up.sh
)
```

Then check the data, not only the health: sign in, open an old conversation, ask a team to list its
files, and run the converter without `--apply`. It must report no change.

### 8.3 Roll back a LibreChat upgrade

Take a backup (8.1) with the old pin before every upgrade. To go back, set the old `pin` and
`digest` in `external-deps.json` again, remove the upgraded project and restore that backup under
the same project name. **Removing the volumes destroys everything written after the backup.** Keep a
second backup of the upgraded state first if any of it matters.

```sh
./up.sh down -v
```

Then move the old data directory aside (`mv "$CO_WORKSPACE_NEXT_STATE/data" "$CO_WORKSPACE_NEXT_STATE/data.upgraded"`) and run the
block of 8.2 with the same `CO_WORKSPACE_NEXT_PROJECT`, `CO_WORKSPACE_NEXT_STATE` and `BACKUP`.
