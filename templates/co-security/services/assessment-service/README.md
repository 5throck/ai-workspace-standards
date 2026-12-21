# assessment-service — ARTEX consumer starter (template)

This directory is the **starter subset** the `co-security` variant template ships so
every new project can consume the ARTEX engine (image `ghcr.io/baarai/artex`, pinned
`v0.7.2`, AGPL-3.0 as a separate service across a network boundary — `DEC-20261119-02`)
from day one: the sidecar compose stack, its `.env.sample`, the single coupling client
(`src/services/artex-client.ts`), the trimmed zod contracts it parses, a runnable probe
entry point, and one offline test. The v0.7.2 image releases a finished task's sandbox
containers and per-task network after quiescence (up to 10 minutes) while preserving the
task record, findings, activity and workspace files (the project's
`2026-12-21-artex-v072-upgrade-design.md`). The client sends `turbo:false` explicitly
because v0.7.2 defaults Turbo mode ON when the field is omitted.

**Ownership boundary: this is a starter; the project's copy is authoritative.** After
creation the co-security project owns its `services/assessment-service/` tree and it is
expected to diverge (new endpoints, its own contracts, the full compose with the app
service). Delivery is scaffold-only — an upgrade never creates, overwrites or proposes a
backport of a `services/**` file (`PROJECT_STATE` claim; `services` in
`VARIANT_ASSET_DIR_SKIP`).

The authoritative deployment designs are `2026-12-13-artex-baarai-071-migration-design.md`
and `2026-12-21-artex-v072-upgrade-design.md` in the co-security project's repository
(`Projects/co-security/docs/designs/` at the workspace root). This starter **cites** them
for the v0.7.2 deployment facts (sandbox required, panel/runner/postgres topology,
automatic sandbox release with records preserved, volume and runner-root derivation,
credentials) and never duplicates them; the template-side design is
`docs/designs/2026-12-13-co-security-artex-template-seed-design.md` in the workspace root
(Amendment 2026-12-21).

## What is installed when

**Nothing installs into the template.** The template carries files only: no clone, no
`docker pull`, no running stack, no lockfile, no recorded digest. The scaffold copies
this tree into the new project, and the scaffold's external-deps step then pulls the
pinned image into the **new project's** Docker and writes the resolved digest into the
**new project's** `external-deps.json`. A missing Docker or a failed pull is a scaffold
WARN — the project is still created; the documented retries are:

- from the project root: `bun scripts/external-deps.ts install --id artex`
- from the workspace root: `bun scripts/upgrade-project.ts "<dir>" --external-deps-only`

## Run steps (fresh project)

1. `cp .env.sample .env` and fill in:
   - `COMPOSE_PROJECT_NAME` — the project's name; it namespaces the derived volume
     names, so two co-security projects on one host never share a database or key volume;
   - `ARTEX_RUNNER_TOKEN` — `openssl rand -hex 32` (root-equivalent secret);
   - `ARTEX_PG_PASSWORD`.
2. Pre-create the data volume and derive the runner roots (the compose requires them,
   `:?`, and the **daemon** resolves the strings — derive, never type; the command is
   inline in `.env.sample`):
   `docker volume create "${COMPOSE_PROJECT_NAME}_artex-data"`, then run the
   `docker volume inspect … --format` derivation from `.env.sample` and set
   `ARTEX_HOST_WORKSPACE_ROOT` (`<mountpoint>/tasks`) and `ARTEX_HOST_AUDIT_ROOT`
   (`<mountpoint>/egress-audit`).
3. `bun install` (this package — for the client and the probe).
4. `docker compose --profile sandbox-images pull` — pre-pulls the worker and
   egress-proxy images at the same `ARTEX_TAG` (without this the first task fails at
   container create).
5. `docker compose up -d` — starts panel, postgres and runner; the panel is reachable
   at `127.0.0.1:8787`.
6. Bootstrap: open `/setup` and enter the one-time token the panel printed to **stderr**
   (`docker compose logs artex` shows it once at boot) plus the admin password.
   Nothing automates this step by design (project migration design D5).
7. `bun run probe` — prints the typed probe result, exits 0 when the sidecar answers
   (a non-failing warning prints as `probe: WARNING (<warning>)` on stderr and keeps
   exit 0); exit 1 when the probe fails.

Runnability, stated exactly: the sidecar stack runs and the client can talk to it. What
the starter cannot do standalone is *be consumed by an application* — `ARTEX_BASE_URL`
defaults to `http://127.0.0.1:8787`; a project that runs its app in a compose network
overrides it to `http://artex:8787` and joins `artexnet`. LLM credentials are not wired
in the starter compose; tasks that need a model get them by adding the upstream
`ARTEX_LLM_*` / API-key rows to `.env` and the panel environment (project's decision).

## Client env contract (`src/probe.ts`, `src/services/artex-client.ts`)

| Variable | Meaning | Default |
|---|---|---|
| `ARTEX_BASE_URL` | Panel base URL | `http://127.0.0.1:8787` |
| `ARTEX_MIN_VERSION` | Version floor (prefix compare) — **applies only when the image reports a version** (see "Health and version" below) | `0.7.1` |
| `ARTEX_ADMIN_PASSWORD` | The `/setup` admin credential — **export at runtime, not persisted**: deliberately NOT a `.env.sample` row (the name is the retired upstream panel variable; the pinned panel ignores it; the client uses it only as its own login credential) | unset → probe exits 1 (`credential_missing`) |
| `ARTEX_ENFORCE_VERSION_FLOOR` | `false` downgrades a floor miss to a probe warning | `true` |

Auth is bearer-only (`Authorization: Bearer`; no URL query credential anywhere), one
zod parse per ARTEX response at this boundary, exactly one re-login and call retry on
a 401. `bun run typecheck` typechecks this package on its own (`tsconfig.json` is a
self-contained root); `bun test` runs the offline starter test.

## Health and version

The unauthenticated `GET /api/health` on the pinned `ghcr.io/baarai/artex:v0.7.2` image
answers exactly `{"ok":true}` — **no `service`, no `version`** (unchanged from the
recorded v0.7.1 literal of 2026-12-19, revision `6479ed70`; project migration design
§9.1 Amendment 2026-12-19; v0.7.2 adds `service`/`version` only to the authenticated
response, which the probe does not call). The client therefore treats `service` and
`version` as optional:

| Health body | Probe result |
|---|---|
| `{"ok":true}` (the unauthenticated pinned literal) | `ok:true`, `warning:"version_unverified"`, no `version` field — exit 0 |
| `ok:false` | `unhealthy` — exit 1 |
| `service` present and not `artex` | `service_mismatch` — exit 1 |
| `version` present but unparseable | `version_unknown` — exit 1 |
| `version` present and below `ARTEX_MIN_VERSION` | `version_floor` — exit 1, or a warning when `ARTEX_ENFORCE_VERSION_FLOOR=false` |
| `service` absent | continue; identity is established by the authenticated API-surface check |

**The unauthenticated health response does not report a version**, and no other endpoint
is called for a version. The `version_unverified` warning is expected on the pinned image
and is emitted whatever `ARTEX_ENFORCE_VERSION_FLOOR` says. The version check for that
image is the **`ARTEX_TAG` pin** (it drives all four images in `docker-compose.yml`),
which the release's image label `org.opencontainers.image.version` confirms at rollout
(`0.7.2`, revision `1418228fc374b9df6bcb2fa1dded695571bf7ceb`) — not the probe.
`ARTEX_MIN_VERSION` stays at the `0.7.1` floor and keeps its meaning only for an image
that reports a version (the v0.3.15 image does; that is the half-migrated case it
exists for).

## Excluded from this starter

The starter consumes ARTEX; it does not *be* the assessment service. Deliberately
absent (the project's tree owns all of it, and the project's fuller files replace these
without import edits):

- the assessment-service web UI — `src/web/**` (CSP, ops pages, the embed island);
- the REST/MCP application layer — `src/api/**`, `src/mcp/**`;
- the findings/ingestion pipeline and scanners — `src/scanners/**`;
- `artex-proxy.ts` and the `Caddyfile` (they depend on the app's session/CSRF layer);
- backups/retention/scheduler;
- the app `Dockerfile`;
- database schema and migrations;
- the project's `data/` runtime tree;
- the root `.env.sample` rows for the app.
