---
lang: en
counterpart: deployment_ko.md
---

# Runbook — Deployment and Release

**Owner**: release-engineer, platform-lead
**Design of record**: ADR-0014, `docs/security/security-baseline.md` §2 (pre-deployment gate)
**Status**: Post-cutover (ADR-0069/0070, Phase 5/6, 2026-08-26). Covers what actually exists today — `app/web-next/` (Next.js, serves both the REST API under `/api/**` and the web UI) and `mcp/co-newbiz/` (stdio MCP server). `app/server/` (Hono) and the old `app/web/` (Vite SPA) were decommissioned in Phase 6 — see `docs/designs/2026-08-25-web-stack-migration-nextjs-prisma_ko.md` for the migration record. As of 2026-09-21 production runs as a Docker container on the operator workstation (§9); development runs as a direct process on the host (§2–§4).

## 1. Pre-Deployment Gate (`docs/security/security-baseline.md` §2)

Run before every release, no exceptions:

1. **Secrets/dependency scan**: `gitleaks detect -v --source .` — 0 leaks required. Weekly cadence also covers this; a release doesn't skip it because the weekly scan ran recently.
2. **Test suite**: `bun test` — 0 failures required.
3. **Audit gate**: `bun scripts/audit.ts` — 0 errors required (warnings reviewed, not necessarily blocking).
4. **Threat-model currency check**: if this release touches a trust boundary (new API endpoint, new MCP tool, new auth path), confirm `docs/security/security-model.md` §2's STRIDE matrix and §8's verification-status table are still accurate — update them in the same PR, not as a follow-up.
5. **Pre-release DB check (conditional)**: when the release contains a migration with a guard or pre-hook, run `bun run db:prerelease-check --db <path> --source backup-copy|live` (design `docs/designs/2026-12-09-prerelease-db-checks-design.md` D3/D6). The check is read-only: it copies the named database file and its sidecars to a private temporary directory and opens only the copy. `--source` and `--db` are both required; add `--expect-target <NNNN>` (the highest migration the release adds) so pending migrations are judged. Run it against the newest backup copy first (`--source backup-copy`) and against the live database immediately before cutover (`--source live`; the run needs the user's explicit approval, recorded in the PR). Paste the aggregate JSON in the PR - aggregate counts only, never row ids. Exit codes: `0` go, `1` hold, `2` could not run (no evidence is not a pass), `64` bad arguments. Ship only on `ship_0204: go` or a recorded, human-approved decision for the flagged items. To enforce this step in the deploy script, save the JSON to a file and pass it to `bun scripts/deploy-web.ts --require-prerelease-evidence <file>` (see section 8, "Opt-in evidence gate").

   **A quiescent WAL database has no `-shm`.** A container that stops cleanly checkpoints the write-ahead log and removes the `-shm` coordination file, so the database the operator copies is a WAL-mode file with no sidecars — and on SQLite a read-only open of such a copy fails with `SQLITE_CANTOPEN`. Since `prerelease-db-check.ts` 1.2.0 the checker handles this itself: it initializes the coordination files on its own **disposable copy** (a short writable open, closed before the read-only checks) in every source mode, not only under `--verified-standalone-backup`. The named source file, its sidecars and its bytes are never modified — the checker compares device, inode, size, timestamps and SHA-256 of the source before and after the copy and fails closed if anything moved. Before 1.2.0 this affected `--source live` and `--source backup-copy` alike, and the operator had to initialize sidecars on the copy by hand (2026-12-12 production deployment). `--verified-standalone-backup` keeps its stricter meaning: it also refuses a nonempty source WAL.

## 2. Build (Development / Direct-Process)

```bash
cd app/web-next && bun install && bun run build
```

Next.js's own build serves both `/api/**` (Route Handlers) and the App Router pages from one process — no separate static-serve step or dist-directory existence check is needed (that was `app/server/index.ts`'s Hono-era mechanism, retired in Phase 6).

## 3. Database

0. **Pre-release DB check** - when section 1 step 5 applies, run it before the backup below, so a held release is stopped before any migration runs. A cleanly stopped container leaves a WAL-mode database with **no `-shm`** sidecar; since script 1.2.0 the checker initializes SQLite's coordination files on its own disposable copy, so `--source live` and `--source backup-copy` both run on that shape without hand-placed sidecars, and the named source is never modified (source fingerprints are compared before and after the copy).
1. **Backup immediately before migrating** (`docs/runbooks/backup-restore.md` §2-3) — this is the release's rollback plan, not a separate step someone might skip under time pressure.
2. `bun scripts/co-newbiz/newbiz.ts db:migrate` — applies any pending `db/migrations/*.sql` in filename order.
3. Confirm every new migration in this release is tagged `@reversible: true|false` (`db-migration-governance`) — an irreversible one requires joint release-engineer + dba sign-off, obtained before this step, not after this step.

**Release note — migrations 0221–0223.** Migrations `0221` (adds `market_sizing_analysis.extra_search_queries`), `0222` (adds `llm_call_log.detail_json` and its purpose index) and `0223` (creates `s1_source_domain` and seeds 101 source-domain rows) are additive and reversible. No extra deploy step is needed beyond running the migrations: after migrating, verify that the `s1_source_domain` table exists and, once migration `0223` has been applied, that it holds the expected 101 seed rows (`SELECT COUNT(*) FROM s1_source_domain;`). Source-domain edits made in the admin console (`/admin/source-domains`) take effect at runtime on the next search without a redeploy.

### Migration first, code second (container release)

`bun scripts/deploy-web.ts` cannot guarantee the order: it builds (or pulls) the image and then runs `docker compose up -d`, and the container's own boot applies pending migrations. When the release must migrate **before** the new code serves traffic, run this sequence on the production host, in this order:

```bash
# 1. Stop the writers: nothing writes to the volume database afterwards
docker compose stop web

# 2. Rollback artifact: the quiescent database AND its sidecars.
#    --entrypoint sh keeps the service entrypoint (and its own backup) out of
#    this one-off container, so exactly one artifact is produced.
ts=$(date +%Y%m%d-%H%M%S)
docker compose run --rm --no-deps --entrypoint sh -w /repo web -c "
  cp /repo/db/data/co-newbiz.sqlite /backups/pre-deploy-$ts.db
  cp /repo/db/data/co-newbiz.sqlite-wal /backups/pre-deploy-$ts.db-wal 2>/dev/null
  cp /repo/db/data/co-newbiz.sqlite-shm /backups/pre-deploy-$ts.db-shm 2>/dev/null
  exit 0"

# 3. Pre-release check on the backup, then on a copy of the live database
bun run db:prerelease-check --db backups/pre-deploy-$ts.db --source backup-copy --expect-target <NNNN> > <backup-report.json>
bun run db:prerelease-check --db db/data/co-newbiz.sqlite --source live --expect-target <NNNN> > <live-report.json>

# 4. Apply the migrations with the NEW image, in a one-off container
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
docker compose run --rm --no-deps -w /repo web bun scripts/co-newbiz/newbiz.ts db:migrate

# 5. Verify with read-only queries before the new code serves
#    (new tables/indexes present, PRAGMA integrity_check, expected row counts)

# 6. Deploy the code and let the health gate decide
bun scripts/deploy-web.ts --build --require-prerelease-evidence <live-report.json>
curl -s http://127.0.0.1:7749/api/health
```

`-w /repo` in step 4 is required: the service's own working directory is `/repo/app/web-next`, while the migration CLI and `db/migrations` live at the repo root. Step 4 needs the new image to exist, which is why the build comes before the migration; step 6's `--build` then rebuilds the same tag from cache. The step 4 container runs the service entrypoint, so it also drops its own `backups/pre-deploy-<stamp>.db` before the migration — that copy is pre-migration too, but the artifact you name in the release record is the step 2 file.

Two warnings, both from the 2026-12-12 deployment:

- **The new container's entrypoint backup is NOT the rollback artifact.** `docker/entrypoint.sh` copies the database when the container starts, which in this sequence happens after step 4 — that copy is already migrated. Restoring it hands the old code a new schema. The rollback artifact is the step 2 copy; `backups/pre-deploy-<stamp>.db` files taken after a migration must never be described as pre-migration.
- **Code rollback may require a rebuild.** On success `deploy-web.ts` prunes superseded image generations (it keeps the running one plus one older), and a local `--build` of the same tag adds a generation, so the previously deployed image can be gone. Check the label first (`docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest`, §8); if the prior generation is missing, rebuild the prior commit (`git switch --detach <previous-sha>`, `CO_NEWBIZ_REVISION=<previous-sha> docker compose build web`).

## 4. Start the Server

```bash
cd app/web-next && bun --bun run start
```

Runs on port 7748 by default (`package.json`'s `dev`/`start` scripts; 8787 until 2026-09-20, then 7749, then swapped to 7748 on 2026-10-11 so that 7749 can belong to the Docker production container the Cloudflare tunnel targets). `bun --bun` is required, not plain `bun run` — Next's dev/start scripts otherwise execute under Node, which cannot resolve `bun:sqlite` (`db/client.ts`'s import), found empirically during Phase 2.

Health check: `GET /api/health` should return `{"status":"ok"}`. This is the "health check immediately after" step ADR-0014 requires — confirm it before considering the release complete, not just that the process started without crashing.

## 5. MCP Server (Per Client)

The MCP server is launched per-client via each AI client's own config (`.mcp.json` for Claude Code; see `docs/architecture/mcp-integration.md` §4 for the other three clients' config locations) — it is not a separately deployed service, each client spawns its own `bun run mcp/co-newbiz/index.ts` process over stdio. A release that changes the REST API surface should confirm the MCP tool layer still passes `tests/unit/mcp.test.ts`'s real stdio-transport test, not just the `dispatch()`-level tests, since that's the one that actually exercises the JSON-RPC wire protocol a real client uses.

**npm package channel (no checkout)** — for consumers outside a repository clone, the same server publishes as `@co-newbiz/co-newbiz-mcp` to **two registries on one tag** (design `docs/designs/2026-11-18-mcp-package-distribution-design.md`). Release action: push a tag `mcp-vX.Y.Z` matching `mcp/co-newbiz/package.json`'s version; `.github/workflows/mcp-package.yml` then guards the tarball boundary (ADR-0011) once, then runs two parallel publish jobs from that same tagged commit — `publish-npmjs` → `registry.npmjs.org` with the `NPM_TOKEN` secret (primary channel), and `publish` → `npm.pkg.github.com` with the `MCP_PACKAGES_PAT` secret (secondary channel; prerequisite: the `co-newbiz` GitHub org exists) — and finally smoke-tests the installed tarball over real stdio. Because both jobs publish the same manifest version from the same tag, the registries cannot drift by construction; there is no ordering dependency between them (smoke does not wait on either registry round-trip — it installs the packed tarball). Consumer prerequisite for the primary path is simply `bun`: entry is `bunx @co-newbiz/co-newbiz-mcp` with **no `.npmrc` and no PAT**, since npmjs serves public packages anonymously (`1.0.1` onwards is the npmjs line; `1.0.0` exists only on GitHub Packages). GitHub Packages installs still need the PAT path — the `@co-newbiz:registry=https://npm.pkg.github.com` scope mapping and a `//npm.pkg.github.com/:_authToken=` line holding a `read:packages` PAT in `~/.npmrc`, which authenticates even public installs although any GitHub account's own PAT works (no org membership or package-level access grant). Either registry uses the same env contract (`CO_NEWBIZ_API_BASE_URL` / `CO_NEWBIZ_API_TOKEN`). Auth model is unchanged — this is a distribution channel, not a trust boundary. **`NPM_TOKEN` rotation (every 90 days):** the npmjs secret must be a granular access token with Read and write on `@co-newbiz/*`, bypass 2FA enabled, and an expiry of at most 90 days; rotate it every 90 days before it expires. The token set on 2026-11-18 lapses about 2027-02-16 (confirm the exact date on npmjs.com). An expired or insufficient token fails `publish-npmjs` with E403 while the GitHub Packages `publish` job still passes. Steps and the Rotation record table are in `docs/manuals/mcp-admin-guide.md` §4; check that record before cutting an `mcp-v*` tag.

## 6. Rollback

If the health check fails or a post-deploy issue surfaces: `docs/runbooks/backup-restore.md` §3's rollback procedure — restore the pre-migration backup taken in step 3.1 above, then redeploy the prior release's code. Database rollback and code rollback are two separate, sequenced actions; restoring the DB alone against newer code (or vice versa) is not a valid rollback state.

A release held or failed on a guarded migration (for example `0204` aborting at boot while `/api/health` stays green) follows the recovery order in design `docs/designs/2026-12-09-prerelease-db-checks-design.md` D8 and `docs/runbooks/backup-restore.md` section 3. A restore is the last resort and needs the user's approval. The restore and the redeploy of the prior image stay two separate, sequenced actions.

## 7. Post-Deployment

1. Confirm scheduled jobs are still registered with the OS scheduler after the deploy (`batch-scheduling-operations`) — a deploy process that doesn't preserve OS-level scheduler registrations is a real risk this check exists to catch.
2. Confirm `observability-and-alerting`'s job-run monitoring shows the expected jobs running on schedule post-deploy, not just that the deploy itself succeeded.

## 8. Container Production Deployment (Docker)

As of 2026-09-21 the production server is the Docker container built from `docker/Dockerfile` and deployed on the operator workstation; development stays a direct host process (§2–§4). The CI/CD split: **CI** — while GitHub Actions billing is healthy, every push to `main` builds the image and pushes it to `ghcr.io/5throck/co-newbiz-web` (`latest` + `sha-<commit>` tags; `.github/workflows/docker.yml`); PRs touching the app build the image without pushing, so Dockerfile breakage is caught before merge. **CD** — deploying an image to the production container is a deliberate manual act through `bun scripts/deploy-web.ts`: pulling is preferred while a published image is available, and `--build` (local build from the working tree) is the supported path while CI publish is billing-blocked — see "Pull path vs local build path" below for which one applies.

Deployment maps one-to-one onto the ADR-0014 discipline:

1. **Backup before migration** - run the pre-release DB check first when section 1 step 5 applies (it reads a copy, so it does not disturb the entrypoint backup). Then `docker/entrypoint.sh` copies the SQLite file (plus WAL/SHM sidecars; the server is not yet running, so a plain copy is consistent) to `backups/pre-deploy-<timestamp>.db` on every container start that finds an existing database. When the release must migrate before the new code serves traffic, use the migration-first sequence in §3 instead: there the entrypoint copy is taken **after** the migration and is therefore not a rollback artifact.
2. **Migrate** — server boot applies pending migrations automatically (`CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`, `app/web-next/instrumentation.ts`); a fresh volume also bootstraps the first admin account (a random password is written once to `<data-dir>/bootstrap-admin-password.txt`, permissions 0600 — read it from inside the container: `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt`, then delete the file after the first login; the container log never contains it).
3. **Health check after** — `bun scripts/deploy-web.ts` polls `http://127.0.0.1:7749/api/health` and fails loudly (with rollback hints) if it does not pass. On failure: tag the previous image back (the script prints the exact `docker tag` command) and follow §6 for the database half — code rollback and DB rollback remain separate, sequenced actions.

   **A green health check is not evidence that migrations applied.** A guarded migration that aborts at boot leaves the container up and `/api/health` returning 200. When section 1 step 5 applied, verify after `/api/health` passes:

   - Re-run the check with `--post-deploy` (and the same `--expect-target`; needs approval, like the live run) and require no pending migrations.
   - At minimum, `docker logs co-newbiz-web | grep "database bootstrap failed"` returns nothing.

   A pending guarded migration after deploy is a failed release step and is reported as one.

#### Opt-in evidence gate (`--require-prerelease-evidence`)

`bun scripts/deploy-web.ts --require-prerelease-evidence <file>` refuses to deploy unless `<file>` holds the JSON of a read-only run with `ship_0204: go` whose `checked_at` is within 24 hours. The flag is off by default; without it the script only prints a reminder. The deploy script never opens a production database and never runs the check itself - it validates a file a human produced earlier. CI never runs the check and never sees production data. Produce the file with `bun run db:prerelease-check ... > <file>` after the approved run.

Layout: host port **7749** → container 7749 (compose `127.0.0.1:7749:7749` — loopback-bound: a TRUST_PROXY_HEADERS precondition, since an interface-wide binding would let a LAN peer hit 7749 directly and spoof CF-Connecting-IP; the dev server runs on 7748; 8787 is taken by an unrelated local Docker service). The database lives in the `co-newbiz-data` named volume mounted at the app's own `<repo>/db/data` directory — never point `CO_NEWBIZ_DB_PATH` elsewhere, because `db/client.ts` derives the migrations location from the DB path's grandparent directory — so container replacement never touches data. Secrets live only in the host-local `.env.prod` (create from the Production section of `.env.sample`; gitignored, never baked into the image). The image is public (owner decision 2026-11-20; anonymous pull verified on the deployment host), so no `docker login` is needed — a PAT login would only be required if the image visibility were ever flipped back to private. While the Actions billing block is in force, anonymous pull can still fail; see “Pull path vs local build path” below.

§7 post-deployment checks apply unchanged: scheduled jobs stay registered at the **host OS scheduler** (launchd) per ADR-0019 — the container runs no in-process timers, and container replacement must not disturb the host scheduler registrations.

**Deployment names (2026-12-23).** The image and container names of this deployment live in `docker-compose.override.yml`, which Compose merges automatically. Without that file Compose derives both from the project directory. A second installation on one host sets `CO_NEWBIZ_HOST_PORT`, `CO_NEWBIZ_DEV_PORT` and `CO_NEWBIZ_INSTANCE_SLUG` (scheduler entry and log directory names). CI publishes the image only when the override file deploys this repository's own ghcr image or the repository variable `CO_NEWBIZ_PUBLISH_IMAGE` is `true`.

### Pull path vs local build path (when CI publish is blocked)

Pulling is the preferred path: `bun scripts/deploy-web.ts` deploys the CI-built `ghcr.io/5throck/co-newbiz-web:latest`. That path assumes GitHub Actions is publishing. While this account's Actions billing is blocked, it is not:

- `.github/workflows/docker.yml` fails within seconds at job start (`The job was not started because recent account payments have failed or your spending limit needs to be increased`), so `latest` stops advancing — measured 2026-12-08, the local `:latest` was three weeks stale.
- `docker compose pull web` fails with `error from registry: unauthorized`. The package is public by owner decision (2026-11-20), but the billing block also took away the anonymous pull path.

In that state **`bun scripts/deploy-web.ts --build` is the supported deployment path.** It runs the same ADR-0014 order (entrypoint backup → boot migrations → `/api/health` gate); the only difference is that the image is built from the working tree instead of pulled, which roughly doubles deploy time. Restore the pull path once billing is healthy and `docker.yml` publishes again — no runbook change is needed, because the script's default (no `--build`) is still pull.

#### Confirming which commit is deployed

Local builds stamp `org.opencontainers.image.revision` with `git rev-parse HEAD` (`deploy-web.ts --build` exports it and `docker-compose.yml` forwards it as a build arg; CI passes `GITHUB_SHA` on both the PR build and the publish job). Read it back:

```bash
docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest
```

A manual build outside the script must pass the arg itself:

```bash
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
# or: docker build -f docker/Dockerfile --build-arg CO_NEWBIZ_REVISION=$(git rev-parse HEAD) -t ghcr.io/5throck/co-newbiz-web:latest .
```

If the label prints `unknown` or nothing, the image predates 2026-12-08. Identify it by content — sha256 of the three files that have been used to distinguish deployed commits, compared between the tree and the image:

```bash
for f in client-identity.ts request-path.ts security-headers.ts; do
  printf '%-22s tree  %s\n' "$f" "$(shasum -a 256 "app/web-next/lib/$f" | cut -d' ' -f1)"
  printf '%-22s image %s\n' "$f" "$(docker run --rm --entrypoint sha256sum ghcr.io/5throck/co-newbiz-web:latest "/repo/app/web-next/lib/$f" | cut -d' ' -f1)"
done
```

Equal hashes for all three mean the image carries the checked-out tree; any mismatch means the image is older (or newer) than the tree.

### Optional Monte Carlo engine layer (`SIM_GPU` build argument)

The production image carries no Python by default: the S8 simulation then runs in the app's in-process TypeScript simulator and the deploy is unchanged. To bake the Python engine (`python/sim_engine`) into an image, build with the `SIM_GPU` build argument (`docker/Dockerfile`):

| `SIM_GPU` | Image content |
|---|---|
| `none` (default) | No Python. This is what CI pushes to `ghcr.io/5throck/co-newbiz-web` and what `bun scripts/deploy-web.ts` / `docker compose` use; neither passes the argument |
| `cpu` | Python and the numpy engine, no torch |
| `cuda`, `rocm`, `xpu` | `cpu` plus the matching accelerator packages (`python/requirements-gpu-<x>.txt`) |

```bash
docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .
```

- The layer runs `scripts/co-newbiz/setup-python-env.ts --gpu=<x>` inside the build (apt installs the interpreter first; there is no `sudo`). The venv lives at `/repo/.venv`, where `app/web-next/lib/sim-engine.ts` looks for it. An unknown value fails the build (`invalid SIM_GPU`).
- GPU variants are separate images that an operator builds and runs by hand: `mps` is macOS-only and cannot be built into a Linux image, and the GPU must be passed through at run time (for example `docker run --gpus all` for `cuda`; compose needs its own device entry). With no visible device the engine falls back to CPU.
- The engine uses a GPU only when `iterations x cases` reaches 200,000, so a GPU image pays off only for large runs. Rollback is unchanged: tag the previous image back (§8 step 3).
- Host-side setup and the `CO_NEWBIZ_SIM_GPU` variable: `docs/manuals/operations-manual.md` §3.3.

### Runtime-stage rules for `next.config.ts`

`next.config.ts` is loaded by `next start` at runtime and is not bundled into `.next`, so every local (relative) import it has, directly or transitively, must be copied explicitly in the `docker/Dockerfile` runtime stage. A missing copy crash-loops the container with `Cannot find module` (2026-10-13 incident: `./lib/dev-origins.ts`). `tests/unit/dockerfile-next-config-imports.test.ts` fails when a relative import has no matching `COPY`.

Post-deploy rule: if the health check fails, run `docker logs co-newbiz-web` first, before any other diagnosis or rollback, to read the actual startup error.

### Operator cutover steps (2026-10-11 port swap)

The Cloudflare tunnel (`cloudflared`, a docker container on the operator machine, configured outside this repository) targets host port 7749 for `https://newbiz.example.org`. Until the swap, 7749 was the dev server; afterwards it is the production container. Run in order:

```bash
# 1. stop the dev server that currently holds 7749 (Ctrl-C in its terminal, or)
lsof -ti tcp:7749 | xargs kill
# 2. start dev on the new dev port
cd app/web-next && bun run dev            # http://localhost:7748
# 3. start production (pull when a published image is available; use --build while CI publish is blocked)
docker compose pull web && docker compose up -d
bun scripts/deploy-web.ts                 # alternative: pull + up + health check in one step
curl -s http://127.0.0.1:7749/api/health  # expect {"status":"ok"}
curl -sI https://newbiz.example.org/ | head -1
```

No dev-server host is built in. Every host other than localhost that fronts the dev server (LAN IP, Tailscale address, or a Cloudflare hostname such as `dev-newbiz.example.org`) must be listed in `CO_NEWBIZ_ALLOWED_DEV_ORIGINS` in the root `.env` (comma- or space-separated bare hostnames or IPs, no scheme or port; no code change needed). Restart the dev server afterwards: `next.config` is evaluated at startup and the root `.env` is not watched. Otherwise the dev server returns 403 for `/_next/webpack-hmr` and dev chunks and the page cannot hydrate. Production builds ignore this variable.

Also set `CO_NEWBIZ_PUBLIC_ORIGIN=https://newbiz.example.org` in `.env.prod` (see the Production section of `.env.sample`) and update any local MCP client config to `CO_NEWBIZ_API_BASE_URL=http://localhost:7748` (or the public URL). The production container starts with a fresh volume unless `co-newbiz-data` already exists; on first boot read the admin password once from `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt` (written with permissions 0600, never logged — delete the file after the first login).

Rollback: `docker compose down`, then start the dev server on 7749 again (`cd app/web-next && bun --bun next dev -p 7749`) so the tunnel serves it as before; revert the port swap commit to restore the scripts.

### Production environment settings

The container reads `.env.prod` (compose `env_file`), **not** the root `.env`. Create it by copying the commented lines of the Production section of the tracked `.env.sample` (placeholders only; the real file stays gitignored). Changes apply only after `docker compose up -d --force-recreate`.

| Variable | Purpose | Format | Default | When to set |
|---|---|---|---|---|
| `CO_NEWBIZ_PUBLIC_ORIGIN` | Pins the OAuth issuer and the MCP resource identifier. Without it the origin comes from the request Host header, which a spoofed Host can change. | `https://host[:port]`, no path | unset | Always in production (boot logs a warning if unset or malformed) |
| `CO_NEWBIZ_MCP_ALLOWED_ORIGINS` | Extra browser Origins allowed to call `/api/mcp` and to receive CORS headers from the public OAuth endpoints (`/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke`) and `/.well-known` metadata; the pinned public origin is always allowed. Include any browser-based MCP client origin other than the public origin; non-browser clients (no `Origin` header) are unaffected, and preflight `OPTIONS` never emits `Access-Control-Allow-Origin: *` or credentials. | comma list of origins | empty | Only when a browser app on another origin calls `/api/mcp` or the public OAuth endpoints |
| `CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST` | Hosts allowed as OAuth client redirect targets. | comma list of hosts | empty (https or loopback only) | Only for OAuth clients redirecting to other hosts |
| `CO_NEWBIZ_TRUST_PROXY_HEADERS` | Makes `CF-Connecting-IP` the trusted client identity for rate limiting and lockout (auth, OAuth registration, share-link lookup). **Precondition**: the origin port stays loopback-bound (`127.0.0.1:7749`) and is reachable only through the Cloudflare tunnel; otherwise a direct caller could spoof the header. Requires `CO_NEWBIZ_EDGE_SECRET` — with the secret unset or the edge header missing, every caller shares one fail-closed bucket (limits still hold, but also throttle legitimate callers together). | `cloudflare` \| unset | unset | Always in production behind the tunnel (set in `.env.prod`) |
| `CO_NEWBIZ_EDGE_SECRET` | Authenticates the Cloudflare edge. The zone's Transform Rule adds `X-Co-Newbiz-Edge: <this value>` to every proxied request; `CF-Connecting-IP` is honoured only when that header matches (timing-safe). **Deployment precondition**: the Transform Rule is live and its value equals this secret. **If unmet**: the app fails closed to the single `untrusted-direct` bucket — no bypass, but all clients share the limit. Rotate the rule and this value together. | 64 hex chars (`openssl rand -hex 32`) | unset | Production behind the tunnel, whenever `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` |
| `CO_NEWBIZ_ALLOWED_DEV_ORIGINS` | Dev server HMR hostnames. | bare hostnames/IPs | empty (localhost only) | Development only (root `.env`); ignored in production |
| `CO_NEWBIZ_REQUEST_TIMEOUT_MS` | Request-receive timeout bound for stalled uploads, enforced by the `node:http` preload (`app/web-next/lib/http-timeout-preload.cjs`, activated via `BUN_OPTIONS`). A request body not received within this bound gets a `408` JSON response, `Connection: close` and socket teardown. | positive integer (ms) | `15000` | Optional — tune only when slow upload routes need a different bound; invalid values fall back to the default |
| `CO_NEWBIZ_HEADERS_TIMEOUT_MS` | HTTP headers receive timeout passed to native `server.headersTimeout` where supported (the preload's request-receive timer uses `CO_NEWBIZ_REQUEST_TIMEOUT_MS`). | positive integer (ms) | `10000` | Optional — tune only when needed; invalid values fall back to the default |

The cookie-session CSRF check only compares the request Origin host with the Host header, so a new public hostname needs no app setting unless it calls `/api/mcp` from a browser.

### Trusted client identity (T-20261208-006, hardened by T-20261208-007)

Rate limiting and account lockout on the unauthenticated surfaces (`/api/auth/*`, `/api/oauth/register`, `/api/share/[token]`) derive the caller identity from `CF-Connecting-IP` and **never** from `X-Forwarded-For` or `X-Real-IP`. Header presence alone is not trust: the header is honoured only when **both** conditions hold:

1. `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` is set; and
2. the request carries `X-Co-Newbiz-Edge` equal to `CO_NEWBIZ_EDGE_SECRET` (timing-safe compare).

The second condition is what T-20261208-007 item 1 added. The Cloudflare zone must have a Transform Rule (Rules → Transform Rules → Modify Request Header) that sets `X-Co-Newbiz-Edge` to the same secret on every request to this hostname. That authenticates the request as having passed the edge; a caller that reaches the origin directly cannot forge it without the secret.

**Mechanism and why not a loopback/peer check.** A peer-address gate was rejected: the production app is a Docker container (`127.0.0.1:7749:7749`), so inside the container the socket peer is the Docker bridge gateway, not loopback, and a Next.js Route Handler exposes no socket peer at all. A loopback check would either always fail or need another spoofable header; loopback binding also does not stop a local process on the operator workstation from calling `127.0.0.1:7749` directly. The edge-injected secret covers every peer, including loopback.

**What it fails closed to.** If the secret is unset, the Transform Rule is missing, or the header value differs, `CF-Connecting-IP` is ignored and every caller shares the single `untrusted-direct` bucket. Rate limits and lockout still hold (a forged header cannot mint a fresh bucket); the cost is that legitimate callers are throttled together and OAuth dynamic registration runs at the shared limit. A boot/runtime warning (`edge_secret_missing`) records the misconfiguration in production.

Rotate the secret by updating the Cloudflare rule and `.env.prod` together and recreating the container; a partial rotation fails closed, never open.

### Public CORS allowlist, page rate limit and image endpoint (2026-12-18)

- **CORS allowlist.** Public OAuth endpoints (`/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke`) and the `/.well-known` metadata routes use a request-aware allowlist: `CO_NEWBIZ_PUBLIC_ORIGIN` plus `CO_NEWBIZ_MCP_ALLOWED_ORIGINS`. An allowed browser `Origin` is echoed (normalized, trailing slash stripped) in `Access-Control-Allow-Origin` with `Vary: Origin`; preflight `OPTIONS` returns 204 with allow methods/headers/max-age only for an allowed origin and never emits `Access-Control-Allow-Origin: *` or `Access-Control-Allow-Credentials`. `CO_NEWBIZ_MCP_ALLOWED_ORIGINS` must include any browser-based MCP client origin other than the pinned public origin. Non-browser clients (requests without an `Origin` header) are unaffected. Both `.env.prod` and the root `.env` already pin `CO_NEWBIZ_PUBLIC_ORIGIN` (value not reproduced here).
- **Public page rate limit.** The proxy limits all non-API page/RSC `GET`/`HEAD` requests with two sliding windows per trusted client identity (`resolveClientIdentity`; fail-closed shared `untrusted-direct` bucket when edge trust is missing): burst 120 requests per 10 s and sustained 1200 requests per 60 s. Request headers are not inspected (`RSC`/`Next-Router-Prefetch` are stripped before the proxy, so spoofed headers cannot bypass). Over either limit returns 429 with `Retry-After` and `Cache-Control: no-store`; `/_next/static/*`, `/favicon.ico`, `/_next/image*` and `/api/health` are not counted.
- **Image optimizer.** `/_next/image*` (prefix match, including encoded variants) returns 404 at the proxy, and `next.config.ts` sets `images.unoptimized: true` so Next's optimizer handler returns 404 before optimization. The application has no `next/image` usage.

**Verification (dev `127.0.0.1:7748` and prod `127.0.0.1:7749`):**

```bash
# Plain document page burst over 120/10 s or sustained 1200/60 s per identity -> 429 + Retry-After; headers are not inspected (no RSC/prefetch exemption).
for base in http://127.0.0.1:7748 http://127.0.0.1:7749; do
  # image optimizer blocked: expect 404
  curl -s -o /dev/null -w "$base /_next/image -> %{http_code}\n" \
    "$base/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth&w=640&q=75"
  # denied browser origin: expect no access-control-allow-origin (never *)
  curl -s -i -X OPTIONS -H "Origin: https://evil.example" "$base/api/oauth/register" \
    | grep -i "^access-control-allow-origin:" || echo "$base denied origin: no ACAO"
  # allowed origin: expect access-control-allow-origin echo + vary: Origin
  curl -s -i -X OPTIONS -H "Origin: https://newbiz.example.org" \
    "$base/api/oauth/register" | grep -iE "^(access-control-allow-origin|vary):"
  # framework banner absent: expect no output
  curl -s -I "$base/" | grep -i "^x-powered-by:" || echo "$base x-powered-by absent"
done
```

Checklist on both targets:

1. `/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth...` returns `404`.
2. OAuth `OPTIONS` and `POST` with `Origin: https://evil.example` carry no `Access-Control-Allow-Origin: *` (no allow-origin header); an allowlisted origin echoes (normalized) with `Vary: Origin`; no `Access-Control-Allow-Credentials`.
3. `X-Powered-By` is absent on responses.
4. A bounded burst of plain document `GET` requests over 120 within 10 s from one identity returns `429` with `Retry-After` while `GET /api/health` stays `200` (sustained traffic above 1200 within 60 s also returns `429`); spoofed `RSC`/`Next-Router-Prefetch` headers do not bypass, while normal single-user navigation (including RSC/prefetch fan-out) remains within both windows.

### When AI-app dynamic registration (DCR) gets a 403 from Cloudflare (observed 2026-11-19)

Symptom: adding a custom connector in ChatGPT fails at the dynamic-client-registration step with `registration endpoint returned 403` (surfaced as `Some app settings were rejected`), while Claude.ai's DCR registers fine against the same endpoint.

Diagnosis (observed): the server app returns only 201·400·429 from `/api/oauth/register` (an allowlist violation is also a 400). Next's dev cross-origin check (`blockCrossSiteDEV`) applies to `/_next` and `/__nextjs` paths only, so it is irrelevant for `/api`. Sending the same ChatGPT UA·Origin headers and the same body from a different IP returns 201. The 403 therefore comes from **Cloudflare edge IP/TLS-fingerprint bot scoring** flagging OpenAI-originated requests; Anthropic-originated ones pass. No app change is needed.

Fix (Cloudflare dashboard, the `example.org` zone — configured outside this repository):

1. Check Security → Bots: is **Bot Fight Mode** or **Block AI Scrapers and Crawlers** on? Either one 403s automated POSTs from AI-vendor ASNs (OpenAI, Anthropic).
2. On a paid plan (Super Bot Fight Mode): switch it to Allow, or add a WAF custom Skip rule scoped to the OAuth·MCP paths:

   ```text
   (http.request.uri.path contains "/api/oauth/") or (http.request.uri.path eq "/api/mcp")
   or (startswith(http.request.uri.path, "/.well-known/")) or (http.request.uri.path eq "/oauth/authorize")
   ```

   Skip: bot defenses plus managed rules. Note the free plan's Bot Fight Mode cannot be skipped by rules — turn it off zone-wide or use the alternative below.
3. Fallback when the dashboard cannot be touched: serve the connector on a public address that bypasses the Cloudflare proxy. Pin `CO_NEWBIZ_PUBLIC_ORIGIN` to a Tailscale Funnel URL and hand out that URL as the connector address (a DNS-only grey-cloud record is not possible for tunnel hostnames). This changes the issuer, so already-connected apps must reconnect.

Verification: after the change, re-add the ChatGPT custom connector with defaults (DCR). It should be created without `Some app settings were rejected`, and the route's 403s should disappear from Cloudflare Security → Events. The app already rate-limits registrations to 20 per IP per hour, so abuse protection stays in place.

### Host-side port-publish invariant probe (`prod-port-probe`, 2026-11-28 addendum)

The compose healthcheck runs its `fetch` **inside** the container, so it cannot see the one outage class observed on 2026-11-28: Docker Desktop (macOS) lost the host port-forward while the container kept running and serving `/api/health` internally — `NetworkSettings.Ports["7749/tcp"]` was empty, nothing listened on host 127.0.0.1:7749, and the Cloudflare tunnel was dark. `docker restart` did **not** fix it (the same container object replayed the dead state); only `docker compose up -d --force-recreate web` did. The probe (design addendum REQ-P8–P11 in `docs/designs/2026-09-21-docker-prod-cicd-design.md`) is a read-only **host** process — one `docker inspect co-newbiz-web`, one `GET http://127.0.0.1:7749/api/health` (override with `CO_NEWBIZ_HEALTH_URL`), zero DB writes, no secrets — that runs every 5 minutes and classifies invariant-first:

| Outcome | Meaning | Exit code |
|---|---|---|
| `OK` | port published on the running container AND `/api/health` returns 200 | 0 |
| `DEGRADED` | `sub_reason` `app_down` (published but health fails) or `docker_down` (inspect failed / malformed / container not running) | 1 |
| `PUBLISH_DEAD` | container running but `NetworkSettings.Ports["7749/tcp"]` empty/absent — the incident signature; checked first, takes precedence over HTTP | 2 |

On any non-OK outcome it fires a macOS notification and appends the same JSON line it prints to `~/Library/Logs/co-newbiz/prod-port-probe.log` (launchd's own stdout log `prod-portprobe.out.log` records every run).

**Install** (the installer is the only supported registration path):

```bash
bun scripts/co-newbiz/scheduler-install.ts --job port-probe --dry-run   # preview, no writes
bun scripts/co-newbiz/scheduler-install.ts --job port-probe             # install
```

The label prefix in this section is `local`. It comes from `CO_NEWBIZ_LABEL_PREFIX`; when that is unset, the installer keeps the prefix of the agents already installed on the host and uses `local` only on a new host. Replace `local` in the commands below with your prefix.

This writes `~/Library/LaunchAgents/local.co-newbiz.prod.portprobe.plist` (`StartInterval 300`, `RunAtLoad true` — a dead publish left over from a previous session alerts at load, `ProcessType Background`) and creates the log files under `~/Library/Logs/co-newbiz/`. Uninstall: `bun scripts/co-newbiz/scheduler-install.ts --job port-probe --uninstall`.

**Verify**:

```bash
launchctl list | grep portprobe                                            # label + PID (or "-" between fires) + last exit code
launchctl print gui/$UID/local.co-newbiz.prod.portprobe           # state = waiting, run interval = 300000 milliseconds
bun scripts/co-newbiz/prod-port-probe.ts                                   # manual run; expect {"outcome":"OK",...} and exit 0
```

**Read the logs**:

```bash
tail -5 ~/Library/Logs/co-newbiz/prod-port-probe.log      # alerts only — empty is normal (non-OK runs only)
tail -5 ~/Library/Logs/co-newbiz/prod-portprobe.out.log   # every run, one JSON line each
```

Each line is one JSON object (`ts`, `outcome`, `sub_reason`, `publish_binding`, `http`, `detail`). `"outcome":"PUBLISH_DEAD"` is the incident signature; `publish_binding` tells you which fix applies — `present` means the desired binding is still configured (Docker backend desync → force-recreate below), `absent` means the binding itself is gone (compose/config drift).

**Recovery** (documented, not automated — the probe never self-heals):

```bash
docker compose up -d --force-recreate web   # plain docker restart replays the dead state (2026-11-28 incident)
```

### Stalled request-body bounds (`body-timeout-probe`, T-20261208-011 addendum)

**2026-12-19 update:** the request-receive timeout preload now bounds stalled uploads in dev
and production (see the next subsection); the 2026-12-09 measurements below are preserved as
the pre-fix baseline.

The public-route guard (`app/web-next/lib/public-route-guards.ts`) races the body read against `DEFAULT_READ_TIMEOUT_MS = 5_000` and is documented to answer `408 request_timeout`. In the deployed container that guard cannot bound a stalled upload: Next's middleware materialises the request body **before** the Route Handler runs, so the timer in `readJsonBodyWithinLimits` / `readForm` never starts against a client that has stopped sending. Measured on 2026-12-09 against the deployed build:

| Target | Request shape | What actually happens | What bounds it |
|---|---|---|---|
| `http://127.0.0.1:7749/api/auth/login` | declares `Content-Length: 500`, sends 11 bytes, stalls | no bytes back for 7 s, and still none at 20 s; a bare **400** arrives the instant the client half-closes (FIN) | the client's own half-close, or nothing at all while it holds the socket open |
| `https://newbiz.example.org/api/auth/login` | same, fully stalled | connection reset at **~15.2 s** (`read ECONNRESET`), no HTTP status; reproducible 4/4 runs | the edge itself (mechanism inferred: an edge idle limit; no app code ran) |
| the same, with `--drip-ms 1000` | 1 byte/s keeps the upload visibly alive | still held, no answer, at **150 s** | none observed within 150 s |

The earlier retest's edge figure (~100 s → `524`) does not reproduce in the stalled-upload shape: a `524` bounds a **completed** request whose origin response is slow, not an upload still in progress. Do not cite the 5 s guard as slow-upload protection in a middleware-bearing deployment — a socket-level bound in front of Next is a separate decision (T-20261208-011). That socket-level bound is now implemented in-process by the 2026-12-19 request-receive preload (see the next subsection).

**Reproduce** (read-only: the body is never completed, so no handler runs and no row is written):

```bash
bun scripts/co-newbiz/body-timeout-probe.ts                      # origin, 7 s stall
bun scripts/co-newbiz/body-timeout-probe.ts --stall-ms 20000     # historical pre-fix: still no 408
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login --drip-ms 1000 --stall-ms 150000
```

One JSON line per run (`ts`, `target`, `declared_body_bytes`, `sent_body_bytes`, `stall_ms`, `grace_ms`, `drip_ms`, `outcome`, `http_status`, `elapsed_ms`, `detail`). Outcomes: `guard_408` (the documented guard really fired), `early_response`, `bare_400_after_half_close`, `response_after_half_close`, `peer_reset`, `peer_closed_no_response`, `no_response`, `connect_failed`. Exit 0 for any completed measurement; exit 2 for a usage error (no JSON line).

### Request-receive timeout bound and client version scrub (2026-12-19)

The final residual hardening (design `2026-12-19-web-assessment-final-residuals-design`) adds:

- **Stalled-upload bound.** `app/web-next/lib/http-timeout-preload.cjs` patches `node:http` server creation process-wide. `CO_NEWBIZ_REQUEST_TIMEOUT_MS` (default `15000`) and `CO_NEWBIZ_HEADERS_TIMEOUT_MS` (default `10000`) are also set as native server properties where supported; because Bun ignores them for stalled bodies, a `request`-event timer cleared only when the request body receive phase completes (`end`/`aborted`/`error`/`close`, not response finish) enforces the bound and answers `408` JSON with `Connection: close` plus socket teardown. Long streaming responses are not cut once the request body is received. The preload is activated by `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs"` in the `app/web-next` `dev`/`start` scripts, `ENV BUN_OPTIONS="--preload /repo/app/web-next/lib/http-timeout-preload.cjs"` in `docker/Dockerfile`, and the scenario harness spawned-server environment.
- **Client framework version scrub.** `app/web-next/lib/next-version-scrub-loader.cjs` is registered in `next.config.ts` `turbopack.rules` for browser modules under `node_modules/{next,react,react-dom}` and replaces exact Next/React/React-canary version literals with `0.0.0` in dev and production client chunks (symbol keys consistent; larger numbers such as `16.5.10`, `116.5.1`, `v16.5.1` preserved). Dev source maps (`.js.map`) may still contain original versions in `sourcesContent` (dev-only residual; production emitted no matching maps). The `/.well-known` issuer hostname remains OAuth-spec-required.

**Verify**:

```bash
# Stalled upload must now yield a bounded outcome (not no_response past the bound)
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7748/api/auth/login --stall-ms 20000
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7749/api/auth/login --stall-ms 20000
# Exact Next/React versions in built client chunks: expect no matches
grep -rE '16\.5\.1|19\.3\.1|19\.3\.0-canary' app/web-next/.next/static app/web-next/.next/dev/static 2>/dev/null || echo "no exact version literals"
```

Because `--stall-ms 20000` exceeds the default 15000 ms bound, the probe on dev/prod must return a bounded outcome (`408`/peer close/reset), never `no_response` past the bound. Dev source maps may still contain the original versions in `sourcesContent`.

## 9. Scheduler (Minute-Tick)

Periodic jobs fire from the host OS scheduler, one launchd entry per environment (`local.co-newbiz.<env>.tick`, ADR-0189). The dev tick runs `schedule-tick.ts` as a host process against the dev DB; the prod tick runs it **inside the `co-newbiz-web` container** via `docker exec -e CO_NEWBIZ_SCHEDULER_ENV=prod ...` — the prod tick therefore requires the container to be up, and the installer injects the environment flag itself (no container env setup needed). Install, verify (heartbeat), seed, uninstall, and troubleshooting: `docs/runbooks/scheduler.md`. §7 applies unchanged: container replacement must not disturb the host scheduler registrations.

## 10. Related

- `docs/runbooks/backup-restore.md` — the rollback mechanism this runbook depends on
- `docs/security/security-baseline.md` — the pre-deployment gate this runbook executes
- the `deployment-and-release` row in `skills/SKILLS.md`, the `db-migration-governance` row in `skills/SKILLS.md` — the operational disciplines this runbook implements
