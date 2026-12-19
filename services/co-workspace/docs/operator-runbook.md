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
| Gateway container | compose service `co-workspace` |
| Isolation broker container | compose service `docker-broker` (only with the isolation overlay) |
| Default URL | `http://127.0.0.1:9030` (compose publish binding `CO_WORKSPACE_PUBLISH`) |

The four stores live under `data/tenants/`, not directly under `data/`. The registry
constructor creates `data/tenants/registry.db`; `users.db`, `audit.db` and `turns.db` are
created beside it.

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
- a store migration failed, or a store is newer than this binary (section 7).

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
| Only `.env` values | `docker compose up -d` (recreates containers, no build) |

```sh
cd services/co-workspace/docker
./rebuild.sh            # build the gateway image, recreate containers
./rebuild.sh --runtime  # also rebuild the per-turn runtime image from the Hermes checkout
```

`rebuild.sh` preserves your `COMPOSE_FILE` layering from `.env` and always calls plain
`docker compose`. It does not pull templates and does not touch the data dir.

For an inner loop without image builds, layer `docker-compose.dev.yml`
(`COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml`). It bind-mounts `src/` and
`web/` and runs `bun --watch`; dependency changes still need `./rebuild.sh`.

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
3. Update the checkout, then rebuild:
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
(mode `0600`). `GET /admin/turn-config` returns a masked key. Each team's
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

- `<data>/turn-config.json` carries the provider key in plaintext at mode `0600`. Preserve
  the mode when you copy or back up the data dir.
- Each team's `hermes-home/config.yaml` carries the provider key in plaintext by design
  (ADR-0092 Addendum 9). Under docker isolation the team can read it; a prompt-injected
  turn could exfiltrate it because egress is open. Use a dedicated low-limit key and
  rotate it on suspicion.
- Attached teams additionally store their per-session provider key in the registry row.
  Backups therefore contain credentials. Treat a backup as a secret.

---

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
