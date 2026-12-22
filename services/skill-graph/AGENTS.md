# AGENTS.md — services/skill-graph

This service is the public Cloudflare Access gateway and Compose deployment for
the workspace Skill Graph dashboard.

- Read `README.md` and `docs/operator-runbook.md` before changing deployment or
  authentication behavior.
- `src/server.ts` is the authenticated gateway; `src/health.ts` is the static
  liveness endpoint; `src/migrations.ts` holds the snapshot schema version.
- Keep container stages non-root, read-only and free of credential defaults.
- Never commit runtime `.env` files or operator credentials.
- Run `bun test services/skill-graph/server.test.ts` after changes; run
  `bun scripts/validate-variant-readiness.ts --workspace-service skill-graph`
  to verify operational readiness.
