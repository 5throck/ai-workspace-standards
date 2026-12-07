# services-passing

Fixture workspace service that satisfies every readiness criterion.
Operator runbook: [docs/operations.md](docs/operations.md).

## Security model

Credentials live in `docker/.env` (never in the image) and are injected through compose.

## Accounts & sign-in

Users sign in with a session cookie; see `src/auth.ts`.

## Docker deployment

Build and run with compose. To rollback, redeploy the previous image tag.

## Data

The service stores tenant data in a SQLite database under `data/` (personal data: tenant
records only). Retention is 90 days; there is a documented deletion path (`DELETE` route).
A nightly backup runs with a 90-day retention policy. Restore test: 2026-12-01 — restored a
snapshot into a scratch volume and verified login.

## Logs

Failures are visible with `docker compose logs`; the server writes structured JSON lines.

## Upgrade

Run the migrations at boot (`src/migrations.ts`); rollback is the pre-migration backup.
