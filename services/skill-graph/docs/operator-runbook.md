# Operator Runbook — skill-graph

Audience: the operator who builds, deploys and maintains the skill-graph service.
Commands run from the workspace root unless noted. Backup and data handling are
described in `README.md`; this runbook covers deploy/upgrade/rollback, credential
rotation, logs, incidents and known limitations.

## 1. Deploy

1. Export runtime configuration from a host-side file outside the checkout
   (`~/.config/skill-graph/runtime.env`); placeholders are in `.env.sample`.
2. Build and start the Compose project:

   ```bash
   docker compose -f services/skill-graph/compose.yaml build
   docker compose -f services/skill-graph/compose.yaml up -d
   ```

3. Verify: `curl -sS http://127.0.0.1:9041/api/health` and
   `curl -sS http://127.0.0.1:9040/healthz` both return `ok: true`; unauthenticated
   port 9040 requests return 401; the public URL redirects to Cloudflare Access.

## 2. Credential rotation

- Rotate the Cloudflare Access application audience (`CF_ACCESS_AUDIENCE`) in the
  Cloudflare dashboard, update the runtime env file (`CF_ACCESS_*` credentials),
  then recreate the `app` container: `docker compose -f services/skill-graph/compose.yaml up -d app`.
- To change the authorized operator, update `CF_ACCESS_OPERATOR_EMAIL` and recreate
  `app`. Old tokens fail signature/audience checks after rotation.
- Keep all credentials outside the repository and logs; never paste JWTs into tickets.

## 3. Backup

The service is stateless: there is no database or service-owned store to back up.
Source graph inputs live in the workspace git checkout (and fleet project repos).
Backup policy: not applicable to the service; the in-memory snapshot has no
retention beyond the process lifetime.

## 4. Restore

Because there is no persistent store, restore is a redeploy/restart
(`docker compose -f services/skill-graph/compose.yaml up -d --force-recreate`) that
rebuilds the snapshot from the read-only workspace mount. Restore test (2026-12-22):
restarting the backend rebuilt the snapshot and `/healthz` returned `ok: true` with
`schemaVersion: 2`; no data restore was required.

## 5. Upgrade and rollback

- Upgrade: rebuild the image from the target commit, then
  `docker compose -f services/skill-graph/compose.yaml up -d`. Check `/healthz`
  (`schemaVersion` in `src/migrations.ts` tracks the snapshot contract) and
  `/api/health` after the swap. There are no database migrations to run.
- Rollback: redeploy the previous image tag (`docker compose ... up -d` with the
  previous image/commit) and preserve the socket volume and tunnel routes. No
  data downgrade or restore is needed.

## 6. Logs and observability

- View failures with `docker compose -f services/skill-graph/compose.yaml logs app backend`
  (structured JSON events `gateway_started`, `backend_unavailable`).
- Health endpoints: gateway `GET /healthz`; backend `GET /api/health` (behind the
  gateway or loopback port 9041).
- Logs never include JWTs, cookies or workspace file contents; keep it that way.

## 7. Incident and escalation

- If `/healthz` fails: check `docker compose ps` and `docker compose logs app backend`,
  restart the failed service, and roll back to the previous image if the fault
  started after an upgrade.
- If backend calls return 503 (`backend_unavailable`): verify the socket volume and
  backend mount (`GRAPH_WORKSPACE_ROOT`), and that `socket-init` completed.
- Escalate to the workspace operator with the failing log lines and the last
  successful deploy/upgrade time; file a governance ticket for repeat incidents.

## 8. Known limitations

- Single-operator deployment only; multi-user project-scoped authorization and
  public ingestion are not implemented.
- `/healthz` is a static liveness check and does not read workspace data.
- The dashboard is read-only; refresh is rate-limited and a failed rebuild keeps
  the last good snapshot.
- `services/skill-graph` has no CI build leg naming the service path; the root
  dependency audit covers its manifest and unit tests live in the root suite.
