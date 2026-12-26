# Operator runbook - co-workspace

**Audience**: the operator who runs the deployed service. You need shell access to the
host, the workspace checkout, and Docker.

**Scope**: start, stop, health, deploy, upgrade, rollback, credential rotation, logs,
incidents, and known limitations. Backup and restore live in
[`backup-restore.md`](backup-restore.md); the store upgrade path lives in
[`migrations.md`](migrations.md); the sign-in contract lives in [`auth.md`](auth.md).

Every command below exists in this repository. Where the service has no automation, the
document says so and gives the manual procedure.

---

## 1. Layout and where state lives

| Item | Location |
|---|---|
| Service code | `services/co-workspace/` |
| Compose files and operator `.env` | `services/co-workspace/docker/` |
| Data dir (inside the gateway container) | `/data` (`CO_WORKSPACE_DATA_DIR`) |
| Data dir (on the host) | `CO_WORKSPACE_DATA_DIR_HOST` from `docker/.env` |
| Stores | `<data>/tenants/users.db`, `registry.db`, `audit.db`, `turns.db` (SQLite, WAL mode) |
| Team files | `<data>/storage/<principal>/<folder>/project` and `.../hermes-home` |
| Verification-mail outbox | `<data>/mail-outbox/` |
| Turn-config overlay | `<data>/turn-config.json` (mode `0600`, holds a plaintext provider key) |
| Variable-store master-key ring | `CO_WORKSPACE_VARS_KEYRING_FILE` (default container path `/run/secrets/co_workspace_keyring`) — boot checks require it to live outside the data dir, mode `0600`, owned by the gateway uid; store/inject modes load and validate the ring; never copied by `bun run backup` |
| Gateway container | compose service `co-workspace` |
| Isolation broker container | compose service `docker-broker` (only with the isolation overlay) |
| Default URL | `http://127.0.0.1:9030` (compose publish binding `CO_WORKSPACE_PUBLISH`) |

The four stores live under `data/tenants/`, not directly under `data/`. The registry
constructor creates `data/tenants/registry.db`; `users.db`, `audit.db` and `turns.db` are
created beside it.

Gateway, broker and turn containers disable core dumps (`ulimits.core: 0` in compose;
`--ulimit core=0` on the turn container argv), so crash output cannot carry credentials.

Run every compose command from `services/co-workspace/docker`. That directory holds the
operator `.env`, and compose reads `COMPOSE_FILE` from it.

---

## 2. Start and stop

### Docker deployment

```sh
cd services/co-workspace/docker

docker compose up -d            # build if needed and start (or recreate changed containers)
docker compose ps               # container state and health
docker compose stop             # stop containers, keep them
docker compose start            # start the stopped containers again
docker compose restart          # restart in place (no image build)
docker compose down             # remove containers and the compose network
```

`docker compose down` keeps the bind-mounted data dir. In volume-subpath mode
(`CO_WORKSPACE_DATA_VOLUME`) it keeps the named volume too - but never add `-v`: that
deletes the volume and every team with it.

To build or refresh the image, use `./rebuild.sh` (section 5). `docker compose up -d`
alone does not rebuild.

### Bare metal

```sh
cd services/co-workspace
bun install
CO_WORKSPACE_LLM_PROVIDER=custom \
CO_WORKSPACE_LLM_BASE_URL=https://api.openai.com/v1 \
CO_WORKSPACE_LLM_API_KEY=<provider key> \
CO_WORKSPACE_HERMES_MODEL=<model id> bun run dev
```

The process logs to stdout and stderr. `Ctrl-C` sends SIGINT; the server kills active
turns, drains chat locks (10 s bound), checkpoints the SQLite stores, and exits. Run the
process under your own supervisor if you need it to survive a logout.

### Boot refusals

The gateway exits with code 1 before listening when a boot precondition fails. The reason
is printed as a `[co-workspace] ...` line:

- empty variant catalog (`CO_WORKSPACE_VARIANTS` resolved to nothing) - fix
  `CO_WORKSPACE_WORKSPACE_DIR` / `CO_WORKSPACE_VARIANTS`, or set
  `CO_WORKSPACE_ALLOW_EMPTY_CATALOG=true` for a deliberately headless instance;
- `scripts/new-project.ts` not found under the workspace dir - point
  `CO_WORKSPACE_WORKSPACE_DIR` at a checkout of this repository;
- docker isolation probe failed (`CO_WORKSPACE_ISOLATION=docker` with an unusable broker) -
  check the `docker-broker` container and `DOCKER_HOST`;
- a store migration failed, or a store is newer than this binary (section 7);
- an invalid `CO_WORKSPACE_ISOLATION` (only `process` or `docker` are accepted) or an
  unsupported `CO_WORKSPACE_VARIABLES` value (accepts `off`, `store` or `inject`; messages
  name the variable only and never echo the value);
- a variable-store configuration failure: `CO_WORKSPACE_VARIABLES=store` or `inject`
  without a readable
  `CO_WORKSPACE_VARS_KEYRING_FILE` (or env fallback); an invalid ring line/format, a key
  line not canonical base64 decoding to exactly 32 bytes, a duplicate version/install/active
  line, a missing `active=` or active version absent from the ring, or the active version's
  key-check (KCV) mismatch; a ring path under the data dir; a process-isolation boot with a
  ring without `CO_WORKSPACE_VARS_PROCESS_ACK=1`, or with it while any secret row exists
  (including sealed rows — boot once under Docker isolation and delete/purge them first);
- missing mode requirements: `CO_WORKSPACE_ISOLATION=docker` without
  `CO_WORKSPACE_DATA_DIR_HOST`, or volume mode (`CO_WORKSPACE_DATA_VOLUME`) without
  `CO_WORKSPACE_ISOLATION=docker` or without `CO_WORKSPACE_BROKER_TOKEN`;
- malformed values: `CO_WORKSPACE_LLM_BASE_URL` not a valid `https://` URL (no
  whitespace), `CO_WORKSPACE_LLM_PROVIDER` not a safe provider token
  (`[a-z0-9][a-z0-9._-]{0,63}`, trimmed; `none` is accepted; documented selectors are
  `openai`, `anthropic`, `gemini`, `zai`, `custom`; other safe tokens use the
  OpenAI-compatible key mapping),
  `CO_WORKSPACE_LLM_API_KEY` or an entry in `CO_WORKSPACE_ATTACH_LLM_API_KEYS` over 4 KiB
  of UTF-8, or an invalid integer cap (`CO_WORKSPACE_RUN_BUDGET_SECONDS`,
  `CO_WORKSPACE_MAX_TURNS`, `CO_WORKSPACE_SCAFFOLD_TIMEOUT_MS`,
  `CO_WORKSPACE_TENANT_MAX_TURNS`, `CO_WORKSPACE_TENANT_MAX_TOKENS`,
  `CO_WORKSPACE_TENANT_MAX_PER_PRINCIPAL`, `CO_WORKSPACE_PRINCIPAL_MAX_TOKENS`,
  `CO_WORKSPACE_SESSION_TTL_HOURS`, `CO_WORKSPACE_SESSION_IDLE_HOURS`,
  `CO_WORKSPACE_CONTAINER_PIDS_LIMIT`, `CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS`);
- unsafe file permissions: `CO_WORKSPACE_API_KEYS_FILE`,
  `CO_WORKSPACE_VARS_KEYRING_FILE` or `<data>/turn-config.json` is group/world accessible
  (mode must be `0600`) or not owned by the gateway uid (missing files are skipped), or
  `CO_WORKSPACE_VARS_KEYRING_FILE` resolves inside `CO_WORKSPACE_DATA_DIR` (the ring must
  stay outside the data dir and backups). Errors name variables/files only, never contents
  or values. A non-active ring version that fails its KCV does not refuse boot; it only
  warns and seals rows under that version (`GET /admin/variables/status` reports counts).
  A ring install-id mismatch seals every row and boots with a warning (writes refuse).
  `CO_WORKSPACE_VARS_KEYRING` env fallback logs a warning when used.

---

## 3. Health check

```sh
curl -fsS http://127.0.0.1:9030/health
```

`GET /health` is exempt from the API-key gate and from the login gate, so it works before
anyone signs in. It returns JSON with no secrets:

| Field | Meaning |
|---|---|
| `ok` | always `true` when the server answers |
| `service` | `co-workspace` |
| `authEnabled` | at least one API key is configured |
| `googleSso` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` are all set |
| `loginRequired` | the web app demands a session |
| `isolation` | `process` or `docker` |
| `runtime` | `hermes`, `antigravity`, `claude`, or `codex` |
| `variables` | `ok`, `degraded` (a scrub-sealed team) or `sealed` (sealed variable rows); never counts or tenant ids |
| `variants` | resolved variant catalog |
| `templateVersion` | pinned template version, or `head` |
| `webBuild` | newest static-asset mtime (the open tab uses it to notice a redeploy) |
| `tenants` | number of registry rows |

The compose service carries a healthcheck that runs this probe from inside the container:
every 30 s, 5 s timeout, 3 retries, 15 s start period. `docker compose ps` shows `healthy`
or `unhealthy`. An `unhealthy` container has failed three consecutive probes - read the
logs (section 6) before restarting.

---

## 4. Deploy and upgrade

### 4.1 Reflect code changes into a running Docker stack

| What changed | What to run |
|---|---|
| `templates/**` | Nothing. `/workspace` is a live bind mount; the next team provisioning reads the edited templates |
| `services/co-workspace/src/**` or `web/**` | `./rebuild.sh` |
| The Hermes checkout (`~/.hermes/hermes-agent`) | `./rebuild.sh --runtime` |
| `Dockerfile`, `package.json`, `bun.lock`, compose files | `./rebuild.sh` |
| `HERMES_TAG` in `docker/.env` | `./rebuild.sh --runtime` (or `./rebuild.sh` when no runtime image is used) |
| Only `.env` values | `docker compose up -d` (recreates containers, no build) |

```sh
cd services/co-workspace/docker
chmod 600 .env           # rebuild.sh refuses a group/world-accessible .env
./rebuild.sh            # build the gateway image, run the SQLite gate, recreate containers
./rebuild.sh --runtime  # also build and gate the per-turn runtime image from the Hermes checkout
```

`rebuild.sh` preserves your `COMPOSE_FILE` layering from `.env` and always calls plain
`docker compose`. It does not pull templates and does not touch the data dir.

Stage-4C ordering (design 2026-12-19 §3 item 10, §6):

1. **Host preflight:** `docker/.env` must exist and be owner-only (mode `0600`); group or
   world permission bits make the script exit nonzero before any Docker command. `HERMES_TAG`
   must be present in `.env` (or the environment) and must not be unset/empty or `latest`.
2. **Gateway build:** `docker compose build` builds the gateway image and the broker when the
   isolation layer is active. The Dockerfile has no default `HERMES_TAG`; an unset/empty or
   `latest` value fails the build (compose interpolation requires it too).
3. **Runtime build (`--runtime`):** `build-runtime-image.sh` rebuilds the runtime image
   from the Hermes checkout on top of the gateway image under a local candidate tag derived
   from `CO_WORKSPACE_RUNTIME_IMAGE` (for example `co-workspace-runtime:gate-candidate-<pid>`).
   The published runtime tag is not moved yet.
4. **In-image SQLite version gate:** before any `docker compose up -d`, the script runs
   `bun src/sqlite-version-gate.ts <HERMES_TAG>` inside the built gateway image (honoring
   `CO_WORKSPACE_GATEWAY_IMAGE` from the environment or `.env`, default
   `co-workspace-gateway:latest`) and, with `--runtime`, inside the runtime candidate image
   (never the published tag). The gate records the pinned tag, the gateway Bun
   `sqlite_version()`, the Hermes Python runtime `sqlite3.sqlite_version` and the resolved
   Python interpreter path, creates a Hermes-like `state.db` with the image's Python
   (content rows plus external-content, default-content and contentless FTS5 tables), runs
   the gateway Hermes scrub, and asserts zero FTS5 `MATCH` hits and no raw sentinel bytes in
   `state.db`/`-wal`/`-shm` (free pages included). Only after the runtime candidate gate
   passes does `rebuild.sh` retag the candidate to `CO_WORKSPACE_RUNTIME_IMAGE` (and
   best-effort remove the candidate tag), so the order is build → gate → tag → up.
5. **Deploy:** only after all gates pass does `docker compose up -d --remove-orphans` run. A
   failing build or gate exits nonzero and leaves the running containers unchanged. On a
   runtime gate failure the published runtime tag (`CO_WORKSPACE_RUNTIME_IMAGE`) is also
   unchanged; the candidate is discarded best-effort. The gateway compose build still tags
   the gateway image before its gate, but running containers are not recreated and isolated
   turns keep using the existing runtime image.

For an inner loop without image builds, layer `docker-compose.dev.yml`
(`COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml`). It bind-mounts `src/` and
`web/` and runs `bun --watch`; dependency changes still need `./rebuild.sh`.

### Variable change classes

Every operator variable/file has one apply class (design 2026-12-19 §6; `.env.sample`
tags each line too):

| Class | What changes this way | How to apply |
|---|---|---|
| Hot reload | Key-file entries (`CO_WORKSPACE_API_KEYS_FILE` content); `turn-config.json` fields via the admin API; store variables are saved immediately and apply at the next turn under `CO_WORKSPACE_VARIABLES=inject` (`store` records would-inject names only) | `POST /admin/reload`, `PUT /admin/turn-config`, the variables API |
| Restart | Master-key ring file content (`CO_WORKSPACE_VARS_KEYRING_FILE`) | `docker compose restart` (stop/start the gateway process; no rebuild) |
| Recreate | Every `docker/.env` value: `CO_WORKSPACE_DATA_DIR_HOST`, `CO_WORKSPACE_ISOLATION`, `CO_WORKSPACE_VARIABLES`, `CO_WORKSPACE_LLM_API_KEY`, `CO_WORKSPACE_LLM_PROVIDER`, `CO_WORKSPACE_LLM_BASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `CO_WORKSPACE_API_KEYS`, `CO_WORKSPACE_API_KEYS_FILE_HOST`, `CO_WORKSPACE_BROKER_TOKEN`, `CO_WORKSPACE_ATTACH_LLM_API_KEYS`, `CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS`, `CO_WORKSPACE_VARS_PROCESS_ACK`, `CO_WORKSPACE_VARS_KEYRING_FILE`, `CO_WORKSPACE_VARS_KEYRING`, quotas/budgets/session knobs, `COMPOSE_FILE`, `HERMES_BIN`, `HERMES_INFERENCE_*`, `CO_WORKSPACE_RUNTIME_IMAGE`, `CO_WORKSPACE_CONTAINER_*`, and the remaining `CO_WORKSPACE_*` variables | `docker compose up -d` (recreates containers, no build) |
| Rebuild | `HERMES_TAG` (container image tag suffix or `tag@sha256:digest`; required, never unset or implicit `latest`) and Dockerfile/code changes | `./rebuild.sh --runtime` — builds the gateway image, builds the runtime image when `--runtime` is passed, runs the in-image SQLite version gate inside the built images, and recreates containers only after the gate passes; an unset/empty or `latest` `HERMES_TAG` fails the build |

Stage 3 enables `CO_WORKSPACE_VARIABLES=store` and stage 4A enables `inject`: the gateway
loads and validates the master-key ring at boot, enables the session-only variables API,
and encrypts values in `registry.db`. Under `inject`, the effective set resolves at turn
start inside the team chat lock and reaches only the child env (Docker: bare `-e NAME` from
the CLI env; process: plain values only with `CO_WORKSPACE_VARS_PROCESS_ACK=1`; attach
tenants: plain values only; volume-mode secret turns refuse `409
secrets_require_scrub_access` until broker scrub access exists). Docker injecting turns
require a fresh matching `GET /coworkspace/limits` answer (`503 broker_policy_mismatch`
otherwise) and the 32 KiB store / 64 KiB `Env` budgets (`409 variables_too_large`).
`CO_WORKSPACE_VARS_KEYRING` env fallback logs a boot warning;
`CO_WORKSPACE_VARS_PROCESS_ACK=1` is required for a ring-backed process-isolation boot and
refuses while any secret row exists. The ring file PATH is Recreate; changing the file
CONTENT is Restart. Boot checks enforce the ring file's path/placement and permissions
(outside the data dir, mode `0600`, gateway-owned) plus ring content/KCV validation (see
Boot refusals).

### 4.2 Upgrade a deployment

1. Read the release note or commit range you are moving to.
2. Take a backup. Migrations make this mandatory, not optional:
   ```sh
   cd services/co-workspace
   CO_WORKSPACE_DATA_DIR=$(sed -n 's/^CO_WORKSPACE_DATA_DIR_HOST=//p' docker/.env) bun run backup
   ```
   The command snapshots the SQLite stores online (`VACUUM INTO`), verifies every copy,
   and prunes under the retention policy without stopping the gateway. If you need a
   quiescent copy of everything (or use a named volume), follow the stop/copy procedure in
   [`backup-restore.md`](backup-restore.md) §2.3 instead.
3. Update the checkout, then rebuild (the build requires a pinned `HERMES_TAG` in
   `docker/.env`; `rebuild.sh` checks `.env` mode `0600`, builds the images, runs the
   in-image SQLite version gate, and recreates containers only if the gate passes — a
   failing gate leaves the running containers unchanged):
   ```sh
   git -C <workspace checkout> fetch origin
   git -C <workspace checkout> checkout <target tag or commit>
   cd services/co-workspace/docker
   ./rebuild.sh --runtime
   ```
4. Watch the boot:
   ```sh
   docker compose logs -f --tail=200 co-workspace
   ```
   A successful boot prints `running as uid ...`, the runtime credential mode, the sweep
   results, and no exit. Store migrations run automatically at startup; see
   [`migrations.md`](migrations.md) for versions and the one-way steps.
5. Verify:
   ```sh
   curl -fsS http://127.0.0.1:9030/health
   docker compose ps
   ```
6. Sign in and open one existing team to confirm history and files still render.

### 4.3 Upgrade a team's template

Team upgrades are not part of the image rebuild. They run through the tenant-loop admin
route, which uses the workspace upgrade engine against that team's project directory:

```sh
POST /admin/tenant-loop/tenants/<tenantId>/upgrade            # dry run: returns the plan
POST /admin/tenant-loop/tenants/<tenantId>/upgrade  {"confirm": true}
```

The route accepts only a signed-in admin who has set a password (covering-group
operators are not authorized on `/admin/tenant-loop/*`); it does not ask for password
re-confirmation. The tenant must be covered
by an active loop enrollment; an uncovered tenant answers 409.
Before the upgrade, the engine creates a local git backup branch
`tenant-backup/<timestamp>` inside the team's project. When the team has no remote
(`local-only`), the response notes that the backup is branch-local: if the disk is lost,
that branch is lost with it. Export or push the project first if that matters.

---

## 5. Rollback

Two independent things can need a rollback: the gateway code and the stores. Decide which
one moved.

### Upgrade notice / pre-upgrade checks

Before upgrading an existing deployment, expect boot to refuse configurations that used
to start (messages name variables/files only, never values or contents):

- a `CO_WORKSPACE_LLM_BASE_URL` that is not a valid `https://` URL with no whitespace;
- `CO_WORKSPACE_API_KEYS_FILE`, `CO_WORKSPACE_VARS_KEYRING_FILE` or
  `<data>/turn-config.json` that is group/world-accessible (must be mode `0600`) or not
  owned by the gateway uid; a ring path equal to or under `CO_WORKSPACE_DATA_DIR`;
- an invalid mode (`CO_WORKSPACE_ISOLATION`, unsupported `CO_WORKSPACE_VARIABLES` value),
  a ring that is unreadable/invalid without `store`/`inject`, an
  active KCV mismatch, a process-isolation boot with a ring missing
  `CO_WORKSPACE_VARS_PROCESS_ACK=1` or with secret rows, invalid numeric caps, an unsafe
  `CO_WORKSPACE_LLM_PROVIDER` token, or an oversized provider key /
  `CO_WORKSPACE_ATTACH_LLM_API_KEYS` entry (>4 KiB UTF-8).

One-line pre-upgrade checks (run from `services/co-workspace/docker`, using the real host
paths for the key file, ring file and data dir):

```sh
stat -c '%a %u %g %n' "$CO_WORKSPACE_API_KEYS_FILE_HOST" "$CO_WORKSPACE_VARS_KEYRING_FILE" "$CO_WORKSPACE_DATA_DIR_HOST/turn-config.json"   # expect 600 and gateway uid
grep -nE '^CO_WORKSPACE_LLM_BASE_URL=' .env | grep -vE '=https://[^[:space:]]+$'   # expect no output
```

Files on Linux host bind mounts may need `chown 10000:10000` (the gateway uid; macOS
Docker Desktop maps ownership). For ring loading through Docker secrets:
Docker secrets mount files root-owned `0444` by default, so a compose `secrets:` entry
(not present in the shipped compose files yet) must set `uid: "10000"`, `gid: "10000"` and
`mode: 0600` to satisfy the ring file check; see §6.7 for a wiring snippet.

### 5.1 Code rollback

Images are built and tagged `co-workspace-gateway:latest`; there is no separate versioned
image tag to pull. A code rollback therefore means rebuilding from an older checkout:

```sh
git -C <workspace checkout> checkout <previous commit or tag>
cd services/co-workspace/docker
./rebuild.sh --runtime
docker compose up -d
curl -fsS http://127.0.0.1:9030/health
docker compose logs --tail=100 co-workspace
```

If the newer version ran store migrations, an older binary will refuse to open the stores
(the downgrade guard) until you also restore the pre-upgrade data backup. That is why the
backup in step 4.2 comes first. Details and the exact refusal text are in
[`migrations.md`](migrations.md).

### 5.2 Data rollback

Restoring the pre-upgrade data dir is the only supported way back from migration v4
(users.db) and v5 (registry.db); both steps are one-way and have no reverse migration.
Follow the restore procedure in [`backup-restore.md`](backup-restore.md).

### 5.3 Rollback a team template upgrade

Each confirmed team upgrade creates a local branch `tenant-backup/<timestamp>` in the
team's project. To revert that team, check out the backup branch inside the team
directory and restore files from it. The gateway does not expose a "revert team upgrade"
button, and it does not delete the backup branch.

---

## 6. Credentials and rotation

Never paste a secret into a ticket, a chat, or a log. Rotation means: issue the new value,
install it, verify, then revoke the old value at the provider.

### 6.1 Provider key (`CO_WORKSPACE_LLM_API_KEY`)

Two supported paths.

**Hot path (no restart)** - admin session plus password re-confirmation:

```sh
curl -X PUT http://127.0.0.1:9030/admin/turn-config \
  -H 'content-type: application/json' \
  -H 'x-admin-password: <your password>' \
  --cookie 'gw_session=<session token>' \
  -d '{"apiKey":"<new provider key>"}'
```

The change applies to new turns immediately and is persisted to `<data>/turn-config.json`
(mode `0600`). With an active usable ring under Docker isolation, `PUT /admin/turn-config`
writes the `apiKey` to the reserved platform-managed secret `CO_WORKSPACE_LLM_API_KEY` in
the encrypted store, verifies a decrypt read-back, and keeps only non-secret overlay fields
in `turn-config.json`; an install-mismatched/sealed store returns `503 variables_sealed`
without writing the plaintext key to the file. Without a ring (or under process isolation)
the legacy file behavior above applies. `GET /admin/turn-config` returns a masked key from
the live config (loaded from the managed secret at boot). Each team's
`hermes-home/config.yaml` keeps the previously stamped key until that team's next turn
re-stamps it, so a team that never chats again keeps the old key on disk.

**Env path** - edit `CO_WORKSPACE_LLM_API_KEY` in `docker/.env`, then:

```sh
docker compose up -d
```

`data/turn-config.json` wins over the environment at boot. If that file exists, update it
through the API above instead, or delete it deliberately.

### 6.2 Bearer API keys (`CO_WORKSPACE_API_KEYS` / `CO_WORKSPACE_API_KEYS_FILE`)

Key-file entries use `key:label` or `key:label,expires,spoke-id`. `expires` is an ISO
timestamp; an expired or unparseable expiry rejects the key. `spoke-id` scopes the key to
one spoke and becomes the principal for attached teams.

Rotation without a restart:

```sh
# 1. write the new key file (add the new key, keep the old one for overlap)
# 2. reload (admin session + password)
curl -X POST http://127.0.0.1:9030/admin/reload \
  -H 'x-admin-password: <your password>' \
  --cookie 'gw_session=<session token>'
# 3. after clients move over, remove the old entry, reload again
```

Reload re-reads the file and re-unions it with the env keys. It refuses a reload that would
empty the pool while auth is on (`reload would disable auth`). Environment keys need
`docker compose up -d`; they are process-immutable.

### 6.3 Google SSO (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI`)

There is no hot reload. Rotate the secret in the Google console, then:

```sh
# edit the three values in docker/.env
docker compose up -d
curl -fsS http://127.0.0.1:9030/health   # googleSso: true
```

Open OAuth attempts fail with `400 invalid OAuth state` because the state cookie is
short-lived; users simply start sign-in again. The redirect URI must match the one
registered in Google exactly, including scheme and port.

### 6.4 Broker token (`CO_WORKSPACE_BROKER_TOKEN`, volume mode only)

The gateway and the broker share this secret (`x-co-workspace-token`). Change it in
`docker/.env` and recreate both services together:

```sh
docker compose up -d
```

A mismatch shows up as volume-control failures for tenant delete and provisioning.

### 6.5 Sessions and admin credentials

The gateway keeps no signing secret for sessions. A session token is 32 random bytes; the
store keeps only its SHA-256 hash. "Rotating" a session means revoking it:

| Goal | Action |
|---|---|
| Sign out this browser | `POST /auth/logout` (the Account menu does it) |
| Sign out every other device | `POST /auth/sessions/revoke-others` |
| Sign out everywhere, including here | `POST /auth/sessions/revoke-all` |
| Force one user to a new password | `POST /admin/users/:id/reset-password` (one-time password, 15 min, purges that user's sessions, forces a change at first sign-in) |

Sessions expire by themselves: 24 h absolute and 4 h idle by default
(`CO_WORKSPACE_SESSION_TTL_HOURS`, `CO_WORKSPACE_SESSION_IDLE_HOURS`).

The bootstrap admin comes from `CO_WORKSPACE_ADMIN_EMAIL` at boot. It is idempotent: if the
account exists it is promoted, its sessions are invalidated, and the event is logged and
audited. A passwordless admin (bootstrap or Google SSO) must set a password before any
admin action or credential change.

### 6.6 Secrets that sit on disk

> **WARNING — verify the ring before `POST /admin/variables/purge-sealed`:** purge-sealed
> destroys rows under a ring version whose KCV fails (the ring reports `failedVersions` /
> a mismatched KCV, or a wrong ring was supplied after restore). If the ring/key is wrong,
> those rows may still be recoverable with the correct ring — purge deletes them
> permanently. Restore/verify the correct keyring first; purge only after confirming the
> keys cannot be recovered.

- `<data>/turn-config.json` carries the provider key in plaintext at mode `0600` unless
  the optional managed migration has moved it to the encrypted store (or a ring-backed
  `PUT /admin/turn-config` wrote it there). Rewriting the file during migration overwrites
  it atomically (`0600`) without a secure erase of the old blocks (low residual on
  filesystems that do not zero overwritten blocks; preserve the mode and treat old data-dir
  copies/backups as secret). On an install-mismatch `purge-sealed`, the managed provider-key
  row is deleted with all rows — re-enter the provider key (for example `PUT
  /admin/turn-config`) after the purge adopts the new ring. Preserve the mode when you copy
  or back up the data dir. Optional one-shot migrations run at boot only with an active,
  usable ring under Docker isolation (skipped while the ring is absent,
  sealed/install-mismatched, process-exposed, or isolation is `process`): `turn-config.json`
  `apiKey` -> platform-managed secret `CO_WORKSPACE_LLM_API_KEY` (file left with
  non-secret fields, audit `variable.migrate.provider_key` target `platform:`), and each
  tenant record `attachProviderKey` -> team-managed secret `CO_WORKSPACE_ATTACH_LLM_API_KEY`
  (old field cleared after verified read-back, audit `variable.migrate.attach_key` target
  `team:<id>`). New attach sessions created under a usable ring write the allocated pool
  key straight into the team-managed secret (audit `variable.migrate.attach_key`) and keep
  no plaintext in the registry row. Both migrations are idempotent/resumable, audited once
  on completion, and never put the key value in audits or logs; managed rows are reserved
  (`CO_WORKSPACE_*`), secret kind with `inject_for=[]` (never delivered through store
  injection), and return metadata plus size bucket only through team/admin APIs. After
  migration, attach turns, pool allocation, provisioning and detach's masked release audit
  resolve the team secret, and detach's `variable.purge` removes it. Attach turns,
  provisioning, seeding and pool allocation fail closed with `503 variables_sealed` when the
  team-managed row exists but is sealed (never falling back to the deployment key); detach
  still removes the row and audits `attach.providerKey.unresolved`.
- Each team's `hermes-home/config.yaml` carries the provider key in plaintext by design
  (ADR-0092 Addendum 9). Under docker isolation the team can read it; a prompt-injected
  turn could exfiltrate it because egress is open. Use a dedicated low-limit key and
  rotate it on suspicion.
- Attached teams store their per-session provider key in the registry row under legacy/no
  ring, or in the team-managed encrypted secret under a usable ring. Backups therefore
  contain credentials. Treat a backup as a secret.
- Stage 3 enables the encrypted variable store (`CO_WORKSPACE_VARIABLES=store`). The
  ring file path/placement/permissions are checked at boot, and the ring content is
  validated (install id, 32-byte KEKs, active version, KCV). Values are encrypted with a
  per-row DEK wrapped under the active KEK; variable rows, history and wrapped DEKs live
  in `registry.db`. Secret values are never returned by any endpoint or audit row.
  Secret writes are refused under process isolation (`409 secrets_require_docker`), and
  attach tenants accept plain variables only (`409 secrets_unsupported_for_attach`).
  Process-isolation boots with a ring require `CO_WORKSPACE_VARS_PROCESS_ACK=1` and refuse
  while secret rows exist; exposed KEK versions require rotation (`409
  kek_rotation_required` on Docker secret writes). Missing/failed non-active ring versions
  seal only their rows; an install-id mismatch seals every row. The master-key ring lives
  outside the data dir and backups; losing it makes stored values unrecoverable by design.
  Turn injection is active in stage 4A (`CO_WORKSPACE_VARIABLES=inject`, policies above),
  and stage 4B adds transcript scrub/purge: secret turns write a `variable_scrub_pending`
  marker before the child starts and scrub the runtime home after the child exits under
  the team lock; failed scrubs seal the team (`503 variables_scrub_failed` on injecting
  turns, retry before the next injecting turn or at boot, turns injecting nothing still
  run). `POST /admin/variables/transcript-purge?tenant=` (password-set admin with
  `x-admin-password`, CSRF, 3 per principal per 10 minutes) destroys a scrub-sealed team's
  runtime session stores, clears its markers unless a deletion fails (retryable), and
  audits `variables.transcript_purge` intent before deleting, then `.done`/`.failed`.
  `GET /admin/variables/status` lists scrub-sealed teams and `/health` reports `variables`
  as `ok`/`degraded`/`sealed` with no counts or tenant ids. Stage 4C pins the Hermes base
  through the required `HERMES_TAG` build argument (unset/empty or `latest` fails the
  build), runs the in-image SQLite version gate inside the built gateway and runtime
  images (records the tag, Bun `sqlite_version()` and Hermes Python
  `sqlite3.sqlite_version`, and passes the Hermes scrub self-test), and orders
  `rebuild.sh` so the gate runs after both builds and before any container is recreated.
  Stage 6 adds KEK rotation and recovery: append a new `<version>:<base64 32-byte key>`
  line, set `active=<new version>` and restart; then as a password-set admin call
  `POST /admin/variables/rewrap` (with `x-admin-password` and CSRF) to rewrap DEKs of live
  rows and history under non-active versions (`wrapped_dek`, `wrap_nonce`, `kek_version`
  only; ciphertext, nonces and row `version` unchanged; CAS per row so a concurrent
  replace wins; idempotent/resumable, returns `activeVersion`, `rewrapped`,
  `remainingByVersion`, audits `variables.rewrap.start`/`.finish`). Remove the old ring
  version once its remaining count is 0; rows under a missing/failed old key stay sealed
  and counted until restored or purged. `GET /admin/variables/status` splits sealed rows
  into `missing_version` and `auth_failed` (failed GCM on decrypt, audited
  `variable.decrypt.failed`), and a restore without the matching ring boots with rows
  sealed (`503 variables_sealed` only on turns that would inject; other teams keep
  running). `POST /admin/variables/purge-sealed` (password-set admin +
  `x-admin-password` + CSRF) deletes sealed rows/history, audits `variables.purge_sealed`
  (`count=<n> history=<n> adopted=<true|false>`), preserves healthy rows, and on an install
  mismatch deletes all rows, adopts the ring install id, resets `process_exposed_versions`
  and replaces KCV rows. Verify the ring before purging: rows under a version whose KCV
  fails are destroyed even though a corrected ring could have recovered them; after an
  install-mismatch purge the managed provider-key row is gone, so re-enter the key.
  Stage 7 adds personal scope: each signed-in principal manages their own rows through
  session-only `/me/variables*` endpoints (self-only; admins manage only their own there),
  precedence platform → team → personal with personal applied only for the turn's
  `actingPrincipal`, and secrets still Docker-only (`409 secrets_require_docker` under
  process isolation). Personal variables apply only to your turns, and the agent can write
  their values into shared project files that other team members can see — the UI shows
  an accessible warning banner when personal rows/source are displayed. User deletion
  purges personal rows/history (`variable.purge` target `personal:<principal>`).
  Volume-mode secret injection (pending broker scrub access) remains a later stage;
  the `409 secrets_require_scrub_access` refusal policy is owner-confirmed
  (DEC-20261221-01). The Team settings Variables tab is active (stage 5B, §6.8).

### 6.7 Variables API (stage 3+)

`CO_WORKSPACE_VARIABLES=store` or `inject` turns on the variables API; data is encrypted in
`registry.db`. Under `inject` turn delivery, per-turn `variable.inject` auditing,
transcript scrub and admin transcript purge are active; the in-image SQLite version gate
and `rebuild.sh` ordering are active in stage 4C. A scrub-sealed team refuses any injecting
turn — including a plain-only variable turn — with `503 variables_scrub_failed`; turns that
inject nothing still run. History listing, plain-value rollback endpoints and the Team
settings Variables tab are active (stage 5A backend + stage 5B UI, §6.8); KEK rotation
(`POST /admin/variables/rewrap`), sealed-row status/health and purge-sealed
(`POST /admin/variables/purge-sealed`) are active (stage 6, §6.6), together with the
optional one-shot provider/attach key migrations into reserved managed secrets
(`CO_WORKSPACE_LLM_API_KEY`, `CO_WORKSPACE_ATTACH_LLM_API_KEY`) documented in §6.6/§6.1.
Personal scope (`/me/variables*`) is active (stage 7): the effective list for a turn is
platform → team → personal, with the personal layer resolved only for the turn's
`actingPrincipal` (absent/anonymous/`none` gets none; admin-bypass turns apply only the
admin's own rows; bearer keys apply their label principal's rows if any). A bearer key's
label maps to a principal for personal rows only if a matching principal exists; the
reserved namespace rule (API-key labels cannot be claimed as user login IDs) prevents a
bearer key from aliasing a user's personal scope.

All routes require a browser session — bearer and attach API keys alone are refused
(`401 session_required`). With the flag `off`, every variables route answers
`403 variables_disabled`. Every mutating route requires `x-requested-with: co-workspace`
regardless of `CO_WORKSPACE_CSRF_REQUIRED` (`403` otherwise). Per-principal limits:
30 writes/min, 5 imports/min, 10 stop-turns/min (`429`).

| Endpoint | Rule |
|---|---|
| `GET /tenants/:id/variables` | Session + `requireTenantAccess`; effective list (platform → team → caller's own personal layer) with source/override metadata. Plain values are revealed to the personal owner, live shared-team members, and administrators on shared/attach teams; administrators reaching a personal team only through the admin bypass get metadata only. Secrets never carry a value (metadata + size bucket only); another member's personal rows never appear |
| `PUT /tenants/:id/variables/:name` | Writer check; body `{ kind?, value, expectedVersion?, description?, injectFor? }`; returns metadata, classification/override, warnings and version. Secret→plain needs a re-entered value; `expectedVersion` mismatch `409 version_mismatch` |
| `DELETE /tenants/:id/variables/:name?version=n` | Writer check; version query required (non-negative integer); stale `409`, missing row `404` |
| `POST /tenants/:id/variables/import` | Writer check; body `{ text, dryRun?, expectedVersions? }`, `dryRun` defaults true; dry run returns names, line numbers, versions and reason codes only (never values); confirm requires `expectedVersions` for every non-rejected row (added/changed/unchanged/replace; missing coverage `400 invalid_request`), applies atomically, and any stale expected version returns `409 version_mismatch` storing nothing; rejected rows are reported and not applied. Text is capped at 256 KiB UTF-8 (`413 payload_too_large`) and 500 entries (`400 invalid_request`) |
| `GET /tenants/:id/variables/export` | Plain values only plus `# NAME=<secret, not exported>` placeholder lines; admin-bypass personal export refused `403` |
| `POST /tenants/:id/variables/stop-turns` | Writer check; kills the team's active turn through `state.activeProcs`; returns `{ stopped: boolean }` and audits `variable.stop_turns` |
| `GET /tenants/:id/variables/:name/history` | Session + `requireTenantAccess`; metadata-only timeline for the row: `{ name, kind, timeline: [{ at, actor, action, version, rollbackable }], availableRollbackVersions }` built from audit rows for `team:<id>` with exact `name=<name>` and `version=<n>` (never values); `availableRollbackVersions` lists plain history versions only (`[]` for secrets, whose entries are never rollbackable); `404` missing row |
| `POST /tenants/:id/variables/:name/rollback` | Writer check; body `{ version, expectedVersion }` (non-negative integers); CSRF unconditional; write rate limit (30/min). Plain rows only: decrypts the history entry under its own KEK version and history AD, then re-encrypts under a fresh DEK/nonce and active KEK with live AD at new version `current+1`; records the previous live value into history at the current version (last 10 kept); metadata-only response (`rolledBackTo`, new `version`, `action: variable.replace`, never a value); audits `variable.replace`. `409 rollback_plain_only` for secrets, `409 version_mismatch` stale, `404 history_version_not_found`, `503 variables_sealed` on decrypt/key failure (live row unchanged) |
| `GET /me/variables` | Session only (bearer/attach keys `401 session_required`); returns the caller's own personal rows (`scope: "personal"`, `principal`, `variables` with `source: "personal"` and plain values only — secrets metadata + size bucket only) plus `warning` text: personal variables apply only to your own turns and the agent can write their values into shared project files other team members can see |
| `PUT /me/variables/:name` | Session only, self-only (scope id = session principal; no tenant/principal/scope parameter); same body/classification/versions/limits as tenant PUT; response metadata includes a single `warning` (shared-project-file caution); 409 `secrets_require_docker` under process isolation; secret `injectFor` containing `attach` refused; audit target `personal:<principal>` |
| `DELETE /me/variables/:name?version=n` | Session only, self-only; version required; purges history; audit target `personal:<principal>` |
| `POST /me/variables/import` | Session only, self-only; same dry-run/confirm/atomic/limits semantics as tenant import; import rate limit 5/min |
| `GET /me/variables/export` | Session only, self-only; plain values plus `# NAME=<secret, not exported>`; audits `variable.export` target `personal:<principal>` |
| `GET /me/variables/:name/history` | Session only, self-only; metadata-only timeline built from audit rows for `personal:<principal>` (no values); secrets keep no rollbackable history |
| `POST /me/variables/:name/rollback` | Session only, self-only; body `{ version, expectedVersion }`; same plain-only rollback crypto and refusals as tenant rollback (fresh DEK/nonce, new live version AD); write rate limit; audit `variable.replace` target `personal:<principal>` |
| `GET /admin/variables?tenant=` / `GET /admin/variables/platform` / `GET /admin/variables/platform/:name` | Password-set admin, metadata and secret size buckets only — never values of either kind; item read is `404` when missing; audit `variable.admin.read` (item detail `scope=platform name=<name>`) |
| `PUT/DELETE /admin/variables/platform/:name` | Password-set admin + `x-admin-password` re-confirmation; metadata-only response; delete requires `?version=n` |
| `GET /admin/variables/platform/:name/history` / `POST /admin/variables/platform/:name/rollback` | Password-set admin; history is metadata-only timeline/versions (audited `variable.admin.read` with `history=1`); rollback additionally requires `x-admin-password` re-confirmation and CSRF, shares the write rate limit, and returns metadata only (`variable.replace` audit). History purge on delete or kind change to secret still applies |
| `GET /admin/variables/status` | Password-set admin; sealed counts split by `missing_version`/`auth_failed`, `scrubSealedTeams` (tenant id, runtime, `sealed_at`), `processExposedVersions`, `installMismatch`; no values |
| `POST /admin/variables/rewrap` | Password-set admin + `x-admin-password` re-confirmation + CSRF; rewraps DEKs of live rows and history under non-active KEK versions to the active version (ciphertext/nonces/row `version` unchanged; CAS per row, idempotent/resumable). Returns `{ activeVersion, rewrapped, remainingByVersion }` metadata only; audits `variables.rewrap.start`/`.finish` (`from=<v> to=<v> remaining=<n>`). No ring `400 no_keyring`; install mismatch/active KCV failure `503 variables_sealed` with no changes |
| `POST /admin/variables/purge-sealed` | Password-set admin + `x-admin-password` re-confirmation + CSRF; deletes sealed rows (`missing_version`/`auth_failed`) and their history, keeps healthy rows, audits `variables.purge_sealed` (`count=<n> history=<n> adopted=<true\|false>`) and returns the count. Destroys rows under a version whose KCV fails even if the correct ring could later recover them — verify the ring first. On install mismatch deletes all rows/history (including the managed provider-key row: re-enter the key), adopts the ring's install id, resets `process_exposed_versions` to `[]` and replaces `variable_keys` KCV rows for the current ring |
| `POST /admin/variables/transcript-purge?tenant=<id>` | Password-set admin + `x-admin-password` re-confirmation + CSRF; 3 per principal per 10 minutes (`429`); team must be scrub-sealed (`409 not_scrub_sealed`), no active/queued turn (`409 turn_active` via `state.chatPending`/`state.activeProcs`), volume mode refuses `409 secrets_require_scrub_access`. Audits `variables.transcript_purge` before clearing `conversationId` and deleting only the runtime-store paths (Hermes `state.db{,-wal,-shm}`, Claude `projects/`, `history.jsonl`, `file-history/`, `debug/`, `shell-snapshots/`, `todos/`, Codex `sessions/`, `history.jsonl`, `log/`); success clears markers and audits `.done`, failure keeps sealed and audits `.failed` with deleted count (retryable) |

**Writers:** platform = password-set administrators (existing admin-ready gate;
passwordless admins must set a password first) with password re-confirmation; shared team =
password-set administrators only, passwordless admins must set a password first (members
read); attach tenant = password-set administrators with plain variables only (secret write
`409 secrets_unsupported_for_attach`; any secret whose `injectFor` contains `attach` is refused
in every scope); personal team = its single owner principal only; personal scope = that
principal only through `/me/variables*` (self-only; no cross-principal writes, admin
callers manage only their own personal rows). Non-writers get `403`;
refused writes audit `variable.write.refused` with the scope target and reason only; invalid
or reserved names are audited as `name=-` and never echoed.

**Isolation:** secrets exist only under Docker isolation. Process-mode secret writes return
`409 secrets_require_docker`. A process-mode boot records every ring KEK version as
process-exposed, so a later Docker secret write while the active version is exposed returns
`409 kek_rotation_required` until a new active KEK version is added and
`POST /admin/variables/rewrap` finishes. Missing/failed non-active ring versions
seal only their rows; an install-id mismatch seals every row and boots with a warning
(`GET /admin/variables/status` reports counts). A sealed row refuses an injecting turn
with `503 variables_sealed` only when the turn would actually inject it; unauthenticated
`/health` reports only `variables: ok|degraded|sealed` with no counts or tenant ids.

**Keyring generation and Compose secrets:** generate a ring with a 16-byte install id and
32-byte KEKs, base64-encoded, for example:

```sh
{
  printf 'install=%s\n' "$(openssl rand -base64 16)"
  printf '1:%s\n' "$(openssl rand -base64 32)"
  printf 'active=1\n'
} > co_workspace_keyring
chmod 600 co_workspace_keyring
```

No compose file mounts the ring secret by default in this release. When you enable
`CO_WORKSPACE_VARIABLES=store` or `inject`, add a top-level `secrets:` block and a service reference;
Docker secrets mount files root-owned `0444` by default, so set the uid, gid and mode:

```yaml
secrets:
  co_workspace_keyring:
    file: ./co_workspace_keyring

services:
  co-workspace:
    secrets:
      - source: co_workspace_keyring
        target: co_workspace_keyring
        uid: "10000"
        gid: "10000"
        mode: 0600
```

**Limits and classification:** values ≤ 4 KiB UTF-8 (no NUL); names match
`^[A-Z_][A-Z0-9_]{0,63}$` and reject reserved namespaces (`CO_WORKSPACE_*`, `GOOGLE_*`,
`DOCKER_*`, provider/runtime prefixes, `PATH`, `LD_*`, `GIT_*`, etc.); at most 100 rows per
scope instance; secret sizes are reported only as buckets (`value_bytes` stays
server-side). New names matching
`KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION`, a PEM
block, or a URL with userinfo default to `secret`; the writer may override the kind and
the response names the matched rule. Secret→plain requires re-entering the value;
plain→secret purges history; secrets under 8 bytes are accepted with a warning. Import
never changes an existing row's kind (a plain row with a secret-pattern name rejects with
`kind_change_requires_edit`). Audit details carry names, versions, counts and reason codes
only (`variable.create/replace/delete/kind.change/import/export/write.refused/stop_turns/decrypt.failed/admin.read`).

### 6.8 Team settings Variables tab (stage 5B)

The team chat header shows **⚙ Team settings** when a team is selected. Its **Variables**
tab is a session-authenticated UI over the variables API; bearer/attach keys alone cannot
use it. The list shows the effective set (name, kind, effective value, source badge,
description, last modifier, last injected with a **Used in last turn** marker, overrides
metadata link and actions: copy name, edit/replace, history, delete). Search filters by
name; kind and source selects filter the rows. Row actions route by source
(`app-helpers.js` `variableRowActions`/`variableScopeBase`): personal rows call
`/me/variables/:name` (PUT/DELETE/history/rollback), team rows call
`/tenants/:id/variables/:name`, and platform rows are read-only in the tab (copy-name and
override metadata remain; edit/replace, history and delete are hidden with the note
"Managed by platform administrators (admin console/API)"). Plain values render escaped;
secret rows render only "set — write-only" and never a value. Banners explain process
isolation (secrets require Docker isolation; plain only), attached teams (plain only),
variables disabled and scrub-sealed/degraded health. The empty state recommends storing
only low-privilege, scoped, revocable credentials. When any personal row/source is visible
the tab also shows an accessible warning banner (`role="note"`): personal variables apply
only to your own turns, and the agent can write their values into shared project files
that other team members can see.

- **Create/edit:** the form has a labelled **Scope** selector — `Team (this team)`
  (default) or `Personal (only my turns)` — with the warning "Personal variables apply only
  to your turns; the agent can write them into shared project files visible to other team
  members." when Personal is selected. Editing locks the scope to the row's source
  (personal rows save to `PUT /me/variables/:name`, team rows to
  `PUT /tenants/:id/variables/:name`; platform rows cannot be edited), so a personal edit
  cannot accidentally write to the team. The form mirrors the server classification
  (`KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION`,
  PEM block, URL userinfo) and shows the matched rule ("name contains TOKEN"); the
  sensitive toggle overrides it. Editing loads metadata only (never a secret value); a
  blank value on an existing row keeps the current value unless a secret-to-plain kind
  change requires re-entry. Secret values under 8 bytes show the redaction warning. The
  secret wording reads: "This secret is available to the agent in every turn on this
  team. It cannot be viewed in the UI or API after saving." `injectFor` checkboxes default
  to `{session,bearer,attach}` for plain and `{session,bearer}` for secret (attach is
  disabled for secrets; `none` is never offered). Save sends `PUT` with
  `expectedVersion` (0 create, row version edit) and `x-requested-with`; a 409 version
  conflict shows a conflict message. Delete asks for confirmation and sends
  `DELETE ...?version=<n>` with CSRF.
- **Paste and import:** Import operates on team variables only; personal import is
  API-only (`POST /me/variables/import`). Pasting `.env` text into the name field (newline
  or `NAME=` assignment) or using **Import .env** / the `.env,text/plain` file input opens
  the import panel. **Preview** posts `{ text, dryRun: true }` with CSRF and renders Added / Changed /
  Unchanged / Replace / Rejected groups using names, line numbers and reason codes only —
  no submitted values are echoed. A successful preview captures that exact text and locks
  the textarea (`readonly`/`aria-readonly`); **Edit text** unlocks and clears the preview.
  **Confirm import** posts the captured previewed text as
  `{ text, dryRun: false, expectedVersions }` where `expectedVersions` covers every
  non-rejected row; a 409 shows "row changed; preview again" and stores nothing. Cancel
  closes without storing. A plain row matching a secret pattern is rejected with
  `kind_change_requires_edit`; edit it in the single-row editor.
- **Export and stop turns:** **Export** operates on team variables only (personal export
  is API-only: `GET /me/variables/export`), fetches `GET .../variables/export`, shows the
  text (secrets appear only as `# NAME=<secret, not exported>`) and offers copy and
  `variables.env` download. **Stop active turn** posts
  `POST .../variables/stop-turns` with CSRF and reports stopped / no active turn.
- **History and rollback:** each row's **History** action fetches
  `GET .../variables/:name/history` from the row's scope base (`/me/variables/:name/history`
  for personal rows, `/tenants/:id/variables/:name/history` for team rows; platform rows
  expose no history/rollback) and shows a metadata-only timeline (time, actor,
  action, version, rollbackable). The timeline selects the newest audit rows filtered by
  exact `name=<NAME> ` in SQL (busy scopes keep recent history) and only includes entries
  from the current row incarnation (`createdAt` / last `variable.delete`), so a
  delete+recreate never makes stale versions rollbackable. Secrets keep no rollback history
  and show no rollback buttons. Plain rows offer rollback controls for
  `availableRollbackVersions` / `rollbackable` entries; confirming posts
  `POST .../variables/:name/rollback` on the row's scope base (`/me/variables/:name/rollback`
  for personal rows) with `{ version, expectedVersion: row.version }` and CSRF, then
  refreshes list and history. Rollback audits `variable.replace` with
  `name=<NAME> version=<new> rolledBackTo=<target>`. A 409 refreshes the list and asks to
  try again; values are never displayed.
- **Accessibility:** the dialog and Variables tab meet WCAG 2.1 Level AA: semantic table
  with caption and column scopes, labelled controls, live status and alert regions, focus
  moved into the dialog, Tab focus trap, Escape closes layered panels/dialog, focus returns
  to the trigger, and light/dark theme tokens with visible focus rings. The manual
  keyboard/screen-reader checklist is
  [`accessibility-variables-checklist.md`](accessibility-variables-checklist.md).

### 6.9 Admin console Variables panel (stage 5)

The admin console (`/admin`, password-set admins only) has a read-only **Variables**
section (`#/variables`) over `GET /admin/variables` and `GET /admin/variables/status`:

- **Variable metadata table:** name, kind, scope, scope/team id, secret size bucket
  (secrets only; exact `value_bytes` is never exposed), description, last modifier/time and
  last injected. Search/filter by name, kind, scope and tenant; **Refresh** re-reads both
  GET endpoints. Plain and secret values are never included in the admin API responses and
  are never rendered.
- **Health summary:** sealed-row counts per KEK version split by `missing_version` and
  `auth_failed`, scrub-sealed teams (tenant id, runtime, `sealed_at`), process-exposed KEK
  versions and the `installMismatch` flag, with live status and error messages.
- **Read-only:** there are no mutating controls here; platform variable writes and
  transcript purge stay on the variables API described in §6.7. Non-admins never receive
  the console page or `/admin/variables*` routes.

---

### 6.10 Chat attachments

Chat attachments (design `docs/designs/2026-12-20-co-workspace-attachments-design.md`) let a
user attach up to 5 files of 10 MiB each (50 MiB per turn) to a message from either
workspace composer. The gateway streams each upload under `<data dir>/attachments/turn-*`
(mode 0700; files server-generated names, mode 0600, sealed read-only before the turn), and
mounts the turn directory read-only at `/work/attachments` inside Docker turn containers.
Process-isolation turns read the sealed host directory directly.

- Uploads are bound to the authenticated principal, team and client turn id; replay,
  wrong-turn and cross-team use are refused. Files are deleted after completion,
  cancellation, failed dispatch and tenant deletion; unused uploads expire after one hour
  and boot clears crash residue.
- **Bind mode:** the broker accepts one bind
  `<CO_WORKSPACE_DATA_DIR_HOST>/attachments/turn-*:/work/attachments:ro` alongside the
  standard project/home pair (and the attach ticket-queue bind for attached tenants).
- **Volume mode:** set `CO_WORKSPACE_ATTACHMENTS_VOLUME` (default
  `coworkspace-attachments` in `docker-compose.volume.yml`; compose creates the named volume
  and mounts it at `/data/attachments` in the gateway). Turn containers receive a read-only
  `--mount type=volume,src=<volume>,dst=/work/attachments,volume-subpath=turn-*,readonly`.
  Without a configured attachments volume, uploads answer `409
  attachments_unavailable_volume_mode`; plain messages keep working.
- Attachment bytes/names are untrusted data: the runtime prompt lists them with a
  read-only, do-not-execute warning; the gateway never logs file contents. Filenames are
  metadata only and are rejected for path separators, `..`, NUL and control characters.

## 7. Stores and migrations

Migrations run automatically at startup. The versions, the one-way steps, the downgrade
guard, and the recovery posture are documented in [`migrations.md`](migrations.md). Read it
before any code rollback.

---

## 8. Logs: where they are and how to read them

### 8.1 Container logs

The compose file sets no logging driver, so the Docker daemon default applies (`json-file`
on a standard install). Read the logs through compose:

```sh
cd services/co-workspace/docker
docker compose logs -f --tail=200 co-workspace     # follow, last 200 lines
docker compose logs --since 30m co-workspace       # a time window
docker compose logs --tail=500 docker-broker       # isolation overlay only
docker compose ps                                  # service names and health
```

To find the raw JSON log file on the host:

```sh
docker compose ps -q co-workspace | xargs docker inspect --format '{{.LogPath}}'
```

**Log retention gap**: the compose files configure no `max-size` / `max-file`. Container
logs grow until the daemon rotates them or the container is recreated. Either set the
daemon's default `log-opts` on the host, or accept manual cleanup. This is a documented
gap, not a configured control.

Bare metal: the process writes to stdout/stderr; capture that stream with your supervisor.

### 8.2 What the gateway writes

| Line | Meaning |
|---|---|
| `[co-workspace] running as uid N` | boot identity |
| `[co-workspace] runtime <rt>: credentials = ...` | which credential mode non-hermes turns use |
| `[co-workspace] scaffold sweep ...` / `storage sweep ...` | startup reconciliation of orphaned dirs |
| `[co-workspace] SIGTERM - killing N active turn(s) ...` | graceful shutdown |
| `[co-workspace] 500 on <METHOD> <path>: ...` | unhandled request error |
| `[turn-timing] {"ts":...,"turn":...,"stage":...}` | one JSON line per turn stage |
| `[docker-broker] ...` | broker request decisions |

Turn timing is on by default; `CO_WORKSPACE_TURN_TIMING=0` silences it. Each line carries
`ms_total` and `ms_stage`, so a slow turn can be attributed to lock wait, spawn, first
token, or completion.

### 8.3 Audit trail

Security-relevant actions are written to `<data>/tenants/audit.db` and exposed at
`GET /admin/audit` (admin only; `?actor=`, `?action=`, `?page=`, `?size=` for paging). The
table is append-only through the API. It records sign-in success and failure, admin
actions, key reloads, tenant provisioning denials, and password rotations. It does not
record chat text.

`GET /admin/mail-outbox` shows the newest 20 verification mails, and
`<data>/mail-outbox/` holds the files. The gateway sweeps files older than 24 h **at
startup only**, so a long-running process accumulates them until the next restart.

---

## 9. Incidents and escalation

### 9.1 First response

1. Check `curl -fsS http://127.0.0.1:9030/health` and `docker compose ps`.
2. Read `docker compose logs --tail=200 co-workspace` and, with isolation,
   `docker compose logs --tail=200 docker-broker`.
3. Confirm the data dir is intact: it should contain `tenants/` and `storage/`. Do not
   delete or "clean" it while diagnosing.
4. If a turn hangs, `POST /tenants/:id/cancel`; if the gateway is wedged, restart it
   (`docker compose restart`). A restart marks in-flight `provisioning` teams as `failed`
   and reaps orphaned turn containers for this instance id.

### 9.2 Severity and escalation

Classify locally; do not wait for permission to contain.

| Severity | Definition | Action |
|---|---|---|
| SEV1 | Confirmed secret or credential exposure in a tracked repository | Tell the owner in chat at once. Keep detail in a private record outside the repository. Block pushes. File no tracked ticket until containment. Rotate the exposed credential |
| SEV2 | Exploitable vulnerability in shared infrastructure, or a live service compromise | Same-day report to the owner and the security hub through the private record. No tracked ticket until the fix ships |
| SEV3 | Routine finding (misconfiguration, missing control, degraded behavior) | Normal ticket, generic wording. No secrets in the ticket |

Escalation path: the deployment owner first; then the workspace-root PM for adjudication;
security-domain hard problems go to the security hub through the delegation channel. Do
not copy a credential, a session token, a provider key, or a customer record into any
ticket, chat, or PR.

### 9.3 Specific failure patterns

| Symptom | Likely cause | Check |
|---|---|---|
| Turn produces no response, logs mention `ENOENT ... /seed/auth.json` | legacy OAuth mode without the seed overlay, or a stale single-file bind | add `docker-compose.seed.yml` to `COMPOSE_FILE` (directory bind, Addendum 7) |
| Every isolated turn fails at spawn | runtime image missing | `docker image inspect co-workspace-runtime:latest`; run `./rebuild.sh --runtime` |
| Rebuild fails asking for `HERMES_TAG` | `HERMES_TAG` unset/empty or `latest`, or missing from `docker/.env` | set a pinned tag or `tag@sha256:digest` in `docker/.env`; `./rebuild.sh` fails the build when unset or `latest` |
| Rebuild refuses `.env` mode | `docker/.env` is group/world accessible | `chmod 600 services/co-workspace/docker/.env`; preflight requires owner-only permissions |
| SQLite version gate fails before containers are recreated | in-image Bun/Hermes Python SQLite or Hermes scrub self-test failed | read the gate output (tag, Bun/Python SQLite versions, Python interpreter); running containers are unchanged, `docker compose up -d` was not run, and on a runtime gate failure the published `CO_WORKSPACE_RUNTIME_IMAGE` tag is unchanged (candidate discarded) |
| `docker isolation unusable` at boot | broker down or `DOCKER_HOST` wrong | `docker compose ps docker-broker`, broker logs |
| Login answers 429 | rate limit (per IP, or per login ID) | wait; behind a proxy set `CO_WORKSPACE_TRUST_PROXY=true` only if the proxy is really trusted |
| Sign-in page 401 | `GET /login` is key-exempt by design; a 401 here means a proxy or a modified route table | restore the shipped auth routes |
| Team stuck in `provisioning` after a crash | the provisioning promise is memory-only | restart; the row is marked `failed`; create the team again |
| Registry migration refuses at boot | duplicate `tenants.key` rows | see [`migrations.md`](migrations.md) section 6 |
| Older binary refuses to open a store | downgrade guard | restore the pre-upgrade backup, or run the newer binary |

---

## 10. Known limitations

- **Single-operator posture.** The docker-isolation design assumes one trusted operator
  and a Docker daemon used for nothing else sensitive. Do not co-locate other workloads on
  the same daemon.
- **Process isolation is not a sandbox.** With `CO_WORKSPACE_ISOLATION=process`, a turn
  shares the gateway uid and can read `/proc/1/environ` (provider key, API keys, Google
  client secret) and every principal's storage. The gateway prints a warning at boot. Use
  docker isolation for genuine separation.
- **Plaintext provider key on tenant disk.** Team `config.yaml` carries the key; a team
  can read it. Mitigate with a low-limit key.
- **No automated backup job.** The manual copy in [`backup-restore.md`](backup-restore.md)
  is the procedure that exists. Automation is filed as a ticket.
- **No log rotation in compose.** Container logs are unbounded by default.
- **Dev mailer only.** Verification mail is written to `mail-outbox`, not sent. Real users
  need an operator or admin to relay the verification link or key. No SMTP integration
  exists.
- **No password reset by email.** Recovery is an admin-issued one-time password, or a
  Google sign-in when SSO is configured and the account is verified.
- **No billing.** Usage is metered (turns, tokens) and capped by quotas; nothing invoices.
- **Asynchronous provisioning.** Team creation returns `202`; the team becomes usable when
  its status turns `ready`.
- **Not live-verified**: Google SSO end to end, legacy OAuth seed mode, Linux host
  bind-mount ownership (verification ran on macOS Docker Desktop).
- **Template catalog is read at boot.** Adding a variant directory does not add it to a
  running gateway; restart picks it up.

## 11. LibreChat stack (stage 1, not deployed)

The compose project `co-workspace-next` in `docker/librechat/` runs beside the current service and
shares no network or volume with it. The project tests it with fictional data only. Which data your
installation may use is your decision; read
[Choose the model provider](#choose-the-model-provider-installer) first.

| Part | Where |
|---|---|
| Start, stop | `docker/librechat/up.sh`, `docker/librechat/up.sh down` |
| Secrets and settings | `$CO_WORKSPACE_NEXT_STATE/stack.env` (default `~/.co-workspace-next`, 0600) |
| Workspaces, team bundles, audit database | `CO_WORKSPACE_NEXT_DATA` (default `<state>/data`) |
| Database, cache, uploads | Volumes `co-workspace-next_*` |
| Published ports, loopback only | 9045 web, 9046 file links, 9455 local token issuer |

### Choose the model provider (installer)

You choose the model provider. The project names no default and recommends none.

| Setting | Where | Value |
|---|---|---|
| `LLM_BASE_URL` | `up.sh` at the first start, later `stack.env` | Address of an OpenAI-compatible API, as a rule ending in `/v1` |
| `LLM_API_KEY` | The same | Your key for it |
| `LIBRECHAT_AGENT_MODEL` | `up.sh` at the first start and at each change; also the environment of the converter | Exact model id, as the provider lists it |

- Only OpenAI-compatible connections ship. Native connections of a vendor are not configured and not
  tested; the [design](../../../docs/designs/2026-12-24-co-workspace-librechat-adoption-design.md#connection-methods)
  lists what they would need.
- The connection uses the Chat Completions form with streaming and tool calls. The model must support
  both.
- Keep `LIBRECHAT_AGENT_PROVIDER=co-workspace`. It is the name of the connection, not of a vendor.
- Set `LIBRECHAT_MAX_CONTEXT_TOKENS` to the context size of your model. The default is 128000.
- A model id holds letters, digits and `_ . : / @ + ~ -` only, at most 256.
- After a change of address or key in `stack.env`, run `up.sh` again.

**The model list.** LibreChat runs an agent only when its model id is in the model list of the
connection. It takes the list from `<LLM_BASE_URL>/models`. A list with at least one entry replaces
the fallback list of `librechat.yaml`; the two are not merged. When the request gives nothing (an
error, no answer within 5 seconds, another form or an empty list), the fallback counts.

`up.sh` writes `<state>/librechat.generated.yaml` at every start: the shipped `librechat.yaml` with
your model id as the fallback list. It then runs `bun scripts/librechat-ops.ts check-model`, which
asks the provider from inside the `api` container and reports:

| Report | Meaning |
|---|---|
| `[OK]` | The list of the provider names the id |
| `[FAIL]` | LibreChat refuses the id. `up.sh` ends with an error and the stack keeps running: correct the id and run it again |
| `[WARN] no list of the provider` | LibreChat accepts the id from the fallback. Nobody has checked that the provider knows it |
| `[WARN] ... not checked` | The mounted configuration is your own and uses another connection |

| Case | What to do |
|---|---|
| Change the model | `LIBRECHAT_AGENT_MODEL=<model id> docker/librechat/up.sh`, then `check-model`, then the converter for each team with `--apply`. The ids of the agents stay |
| Stack started before this setting existed | It starts as before, and `up.sh` prints a `[WARN]`. Run the same command once |
| Your own configuration file | Set `LIBRECHAT_CONFIG_FILE` to its absolute path, in the shell or in `stack.env`. `up.sh` uses it unchanged and writes none; you maintain its model list |

Limits:

- When the provider gives no list, a wrong id is not detected. Only a real model call shows it, and
  the setup makes none.
- When the provider's list omits an id that works (for example a preview model), `check-model`
  reports `[FAIL]`. Copy `librechat.yaml`, put the id in `models.default` of the custom endpoint, set
  `fetch: false`, and use the copy as your own configuration file.
- A provider that never answers `/models` delays each chat by 5 seconds or more. The same own file
  avoids the wait.
- Without a list of the provider, only one model works. Teams with different models need an own file.
- The converter takes the model from its own environment and does not know the stack. Run
  `check-model "$LIBRECHAT_AGENT_MODEL"` before the converter.

**What is sent to the provider**: the messages of the chat and its history, files attached to a chat that
the model reads, the instructions and skills of the team, the content of each file that an agent reads,
the output of tools, scripts and code, an internal user id and the conversation id. A long chat sends its
history again with each step.

**Check before you use real data.** You are responsible for which data goes to your provider:

- [ ] Training: may the provider use your input or output to train models, and can you turn that off?
- [ ] Retention: how long does it keep requests and answers, and who can read them?
- [ ] Region: where are they processed and stored?
- [ ] Contract: do you need a data processing agreement, and is it signed?
- [ ] Work for others: do your contracts allow you to send data of clients or partners there?
- [ ] Intermediaries: if a gateway forwards requests, do the same answers hold for each service behind it?
- [ ] Users: do they know what is sent and what they must not enter?

Check again when you change the provider, the plan or the model.

### First setup

1. `LLM_BASE_URL=... LLM_API_KEY=... LIBRECHAT_AGENT_MODEL=... docker/librechat/up.sh`. It builds
   the workspace and tool images, creates the password-less service account of the converter and
   checks the model id.
2. `bun scripts/librechat-ops.ts create-admin ...` for the first administrator. Every person
   belongs to the one tenant `co-workspace`: the management API needs a tenant, and an
   administrator can share only objects of their own tenant. A person created another way has no
   tenant and cannot be given the teams.
3. `bun scripts/librechat-ops.ts roles <admin email>`. It asks for the administrator's password and
   sets who may create agents (below). It needs an administrator who signs in without a second
   factor. `LIBRECHAT_URL` names another address than the loopback port of the stack: HTTPS, or HTTP
   to this machine. `chat-rules` follows the same rule.
4. `create-user` for each other person.
5. Run `bun scripts/librechat-ops.ts check-model "$LIBRECHAT_AGENT_MODEL"`, then the converter (README). Then share each team by hand with the steps that `--group` prints:
   skills at `/skills/<id>`, agents in the Agent Builder (the general worker is one of them), the
   lead last. Put each administrator who uses the team in the group too.
6. `bun scripts/librechat-ops.ts chat-rules <admin email>` (below).
7. A group comes from the identity provider or is made through the administrator routes of the
   server (`/api/admin/groups`); this stack includes no admin panel. The contract run checks
   sharing with a group made that way.

Steps 1, 2 and 4 write to the database directly, which the integration boundary of the design
otherwise forbids: the management API needs a tenant id on the service account and on each person,
and the pinned release has no vendor script or admin route that sets it for a local account.
`scripts/librechat-ops.ts` is the only writer. It uses the application database user, creates the
service account once (a later run only sets its role again), and places only a local account that
has no tenant yet. After an upgrade, run
the contract check `vendor` before you use either command.

On a Linux host the data directory must be writable for uid 10000.

### Who may create agents

| Role | Use shared team agents | Create, change, copy or share agents |
|---|---|---|
| `USER` (ordinary users) | Yes, with the viewer role on each shared object | No |
| `ADMIN` | Yes | Yes |
| `co-workspace-converter` (the service account only) | Not needed | Creates, changes and deletes its own agents and skills. No sharing |

The `roles` command sets these values through the role routes of LibreChat and fails when the values
it reads back differ. Do not add `interface.agents` to `librechat.yaml`: at start LibreChat applies
it to administrators too, and it does not reach the role records of the tenant.

A stack that was set up before this step: run `docker/librechat/up.sh`, which moves the service
account to its own role, then run `roles`. In between, the converter is refused.

`roles` also sets, for `USER` only: one agent in a chat, no remote agent API, and the link sharing
values that `interface.sharedLinks` of `librechat.yaml` declares. Run it again after a change of
those values.

### Who may chat with which agent

| Role | PM agent of a team | Specialists and the general worker | A model without an agent |
|---|---|---|---|
| `USER` | Yes, with the team's group | Only through the PM | No |
| `ADMIN` | Yes; in the team's group for delegation | Yes | Yes |

`chat-rules <admin email>` reads the PM id of each converted team from the converter's mapping files
below `CO_WORKSPACE_NEXT_DATA`, writes the list of these agents for the tenant, exempts `ADMIN`,
reads both back and fails when a value differs. Run it after the converter, and again when a team is
added or removed. An update of a team keeps its ids.

- `librechat.yaml` holds the closed start: `modelSpecs.enforce` with one hidden entry that names no
  agent. Keep it. Without the stored list, nobody can chat; when LibreChat cannot load the stored
  configuration, administrators lose direct chat and ordinary users stay limited.
- A link to a team is `/c/new?spec=<variant>`. A link with `?agent_id=` is for administrators.
- Every signed-in person sees the names of all teams in the list and the names of specialists in
  lists. A person outside a team's group is refused.
- An administrator outside a team's group reaches its PM, but the PM works without the specialists:
  the check at delegation looks at shares only.
- The general worker is one agent of each team, made by the converter. The PM gives it a role in the
  task text. It cannot delegate, and the number of workers in one run has no fixed limit.

### Token issuer: local and production

The local issuer (`scripts/dev-oidc-issuer.ts`) is for stage 1 and tests. It makes a new signing
key in memory at each start, so no key file exists. It shares LibreChat's network namespace, because
LibreChat accepts plain HTTP keys only from loopback.

Production needs:

- an identity provider with the client-credentials grant and RS256 or ES256 access tokens, over
  HTTPS;
- in `librechat.yaml`, `endpoints.agents.managementApi.auth`: its `issuer`, `audience` and
  `jwksUri`, and one client binding with the client id, the subject if it differs from the client
  id, the user id of the service account and the tenant id;
- the client secret in a secret store, given to the converter as `LIBRECHAT_CLIENT_SECRET`, and a
  rotation period;
- `LOCAL_ISSUER=0 docker/librechat/up.sh`, so that the local issuer is not started.

Sign-in of people (for example Google) is not configured in stage 1. It needs an OAuth client that
the owner creates, and new accounts must receive the tenant id.

### Limits

- LibreChat v0.8.9 sends its model library's User-Agent to the model provider and ignores a
  configured one. The conversation id header does arrive.
- LibreChat v0.8.9 can ignore the confirm button of an approval question without a message, on the
  first turn of a new chat: its page still holds no saved conversation id, so no request is sent.
  Reloading the page ends it. The contract run reports each time it had to do so.
- LibreChat v0.8.9 can fail to show the approval question of a specialist or the worker. The chat
  stays at "Running agent", with no card and no error, and the tool has not run. Reloading the page
  shows the question. The contract checks `approval`, `stop-subagent` and `chat-rules` can fail for this
  reason.
- The people picker of the share dialog can show "No results found" without having searched. Typing
  one more character, or deleting and retyping the last one, starts the search.
- The workspace limits, on size (`WORKSPACE_QUOTA_BYTES`) and on the number of files, folders and
  links (`WORKSPACE_MAX_FILES`, default 20,000), are soft limits. Enforce the hard limit at the
  filesystem that holds `CO_WORKSPACE_NEXT_DATA` (a volume of its own, or a filesystem quota). Both
  values can be set in `stack.env`. A path that `write_file` writes has at most 32 parts.
- The workspace server holds a file in memory while it is transferred, so it takes one transfer at a
  time, upload or download, and answers 503 to a second one; the user tries the link again. A transfer
  that does not finish within 2 minutes is ended.

### Free the space of deleted conversations

Deleting a conversation in LibreChat does not remove its workspace folder, and the folder still counts
towards the limits. The stack does not read LibreChat's database to find such folders, so the person
who owns the conversation says which ones are gone.

1. Take a backup ([`backup-restore.md`](backup-restore.md) section 8.1) and start the stack again.
2. List the conversation folders. Each line shows the workspace key, the conversation id, the user,
   the team, the last recorded tool call and the size in bytes:

   ```sh
   docker exec co-workspace-next-workspace-1 bun src/workspace/cleanup.ts list
   ```

   A `-` means that no tool call was recorded for the folder.

3. Ask that person which conversations they deleted. The id of a conversation they still have is the
   end of its address, `/c/<id>`.
4. Remove each confirmed folder. Without `--apply` the command only prints what it would remove:

   ```sh
   docker exec co-workspace-next-workspace-1 bun src/workspace/cleanup.ts remove <key> <conversation>
   docker exec co-workspace-next-workspace-1 bun src/workspace/cleanup.ts remove <key> <conversation> --apply
   ```

   It removes that one folder and never `shared/`. It refuses while a tool container of the workspace
   runs, or when it cannot check that. Nothing is removed automatically.

### Measure the tool start time

The architect's ruling on spike S3 asks for this measurement on the host that will serve users, with
no unrelated load, before stage 2 closes (stage report, "Remaining work"):

```sh
docker exec co-workspace-next-workspace-1 bun scripts/measure-tool-start.ts [--runs 3] [--calls 100] [--parallel 1,4] [--json]
```

It calls `fs list`, `code bun` and `code python` through the broker with an empty workspace, and
prints the CPU count, the Docker version, the load average, and the median, p95 and maximum of every
run. A row passes when its p95 is at or below 1000 ms and no call failed; rows are not averaged.
`PASS` or `FAIL` is printed only for at least 3 runs of at least 100 calls, anything smaller is a
smoke run. Exit 0 means pass (or a clean smoke run), 1 a failed row, 2 that it cannot run. It uses
synthetic users and removes their folders at the end.

### Upgrade and rollback

The procedure follows design section 10. The operator owns the decision. Look weekly, wait 14 days
after a stable release, and finish within 30 days after that; a security fix that affects us skips
the wait. Stable tags only, one LibreChat version per change.

1. Read the release notes and every section of LibreChat's `UPGRADING.md` since the pinned version.
   Note changed settings, removed features and database steps. Stop if a required feature is gone.
2. Change the `pin` and `digest` in `external-deps.json` in a branch, then run
   `bun scripts/contract-librechat.ts --upgrade-from <image of the old pin>`. It creates accounts and
   a conversation on the old release and runs the whole list on that data, on a throwaway stack with
   a mock model. Stop if a check fails.
3. Take a backup ([`backup-restore.md`](backup-restore.md) section 8.1).
4. Restore-copy test: restore that backup into a second project (section 8.2) with the new pin. Run
   the converter without `--apply`, open an old conversation and do one real task. The contract run
   cannot start from a restored copy, so this step is by hand. Stop the second project afterwards.
5. Announce the change, let running jobs and approvals finish, then `docker/librechat/up.sh`.
6. Smoke subset: sign in, open an old conversation, one team chat, one approval, one download. Go to
   rollback if one fails.
7. Watch errors, approvals that stay open and token use for one day. Decide about a rollback within
   that day: work done after the switch is lost with it.
8. The server log may suggest a data migration (`npm run migrate:...`). From v0.8.8 it suggests
   `migrate:search-tokens`; people search works without it (it scans the accounts, tested
   2026-12-25), so it is only worth running when there are many accounts.
9. To go back, follow section 8.3 of `backup-restore.md`: restore the backup. Do not rely on starting
   the old release on upgraded data. From v0.8.9 back to v0.8.8 it starts and shows old
   conversations, but a new team chat got no answer (tested 2026-12-25).
