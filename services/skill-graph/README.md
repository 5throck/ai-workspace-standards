# skill-graph

Read-only Skill Graph dashboard for the workspace. The service has two parts in
one image:

- **backend** — runs `scripts/skill-graph-dashboard-server.ts` over the read-only
  workspace and `Projects/` mounts, building an in-memory snapshot and refreshing
  it every 15 minutes;
- **app** — the public gateway (`src/server.ts`) that validates Cloudflare Access
  JWTs and forwards authorized traffic to the backend over the shared Unix socket.

The Compose project is `skill-graph`, defined in `services/skill-graph/compose.yaml`.
The local browser uses `http://127.0.0.1:9041/`; the public endpoint is protected
by Cloudflare Access and Cloudflare Tunnel.

## Configuration (environment)

Runtime configuration is read from the host environment and kept outside the
checkout (for example `~/.config/skill-graph/runtime.env`). Required variables are
listed with placeholders in [`.env.sample`](.env.sample):

- `CF_ACCESS_ISSUER`, `CF_ACCESS_AUDIENCE`, `CF_ACCESS_OPERATOR_EMAIL` — Cloudflare
  Access verification inputs (`issuer` must be an `https://*.cloudflareaccess.com`
  origin, email is the single authorized operator);
- `GRAPH_PUBLIC_ORIGIN` — public HTTPS origin used for Host/Origin validation;
- `GRAPH_WORKSPACE_ROOT` — absolute host path to the workspace checkout, mounted
  read-only at `/workspace` in the backend container.

Never commit real credentials or tokens. The image carries no credential defaults.

## Security model

- The gateway verifies the `Cf-Access-Jwt-Assertion` signature, issuer, audience,
  expiry, issued-at and configured operator email before forwarding any request.
- Host and Origin headers are validated against `GRAPH_PUBLIC_ORIGIN`; the
  gateway strips Access and Cookie headers before forwarding over `/run/graph/dashboard.sock`.
- Containers run read-only with `no-new-privileges`, dropped capabilities and a
  non-root final `USER 10000:10000`; the `socket-init` service only fixes socket
  volume ownership (`0700`) without network access.
- Public port 9040 is published on host loopback only; local port 9041 is also
  host-loopback only. Local Docker users able to reach the published ports are
  inside the local trust boundary.
- `GET /healthz` returns a static `{ "ok": true, "service": "skill-graph", "schemaVersion": 2 }`
  liveness payload without reading workspace data; the public origin still sits
  behind Cloudflare Access.

## Accounts & sign-in

Authentication is delegated to Cloudflare Access for the single configured
operator email. There are no local accounts, passwords or sessions. The gateway
rejects requests without a valid Access JWT (401) or with a mismatched Host/Origin
(403).

## Docker deployment

From the workspace root (with `GRAPH_WORKSPACE_ROOT` exported and the runtime env
loaded so Compose sees `CF_ACCESS_*`):

```bash
docker compose -f services/skill-graph/compose.yaml build
docker compose -f services/skill-graph/compose.yaml up -d
docker compose -f services/skill-graph/compose.yaml ps
```

Verify the local health endpoint and security headers:

```bash
curl -sS http://127.0.0.1:9041/api/health
curl -sS http://127.0.0.1:9040/healthz
```

Operator procedures (deploy, credential rotation, backup/restore, upgrade, rollback,
incidents, logs and known limitations) live in
[`docs/operator-runbook.md`](docs/operator-runbook.md). End-user guidance lives in
[`docs/user-guide.md`](docs/user-guide.md).

### Rollback

Redeploy the previous `skill-graph:local` image and restart the Compose project;
because the service is stateless there is no data downgrade or restore step.
Preserve the socket volume and unrelated tunnel routes.

## Data handling

The service stores no database and holds no persistent service data. Its in-memory
snapshot reads repository metadata (skill/agent graph JSON) from the read-only
workspace mount and refreshes on an interval. It holds no personal data, PII,
customer data or tenant data, and logs contain request paths/events only (never
JWTs, cookies or file contents). Retention of the in-memory snapshot is the
process lifetime; the deletion path is deleting/updating the source files in the
workspace, which the next refresh reflects (or restarting the service to clear
the in-memory snapshot).

## Local development

```bash
bun test services/skill-graph/server.test.ts
bun test tests/unit/skill-graph-dashboard-server.test.ts
```
