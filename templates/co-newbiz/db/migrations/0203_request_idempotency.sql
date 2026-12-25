-- @reversible: true (additive only: one new table and its index; nothing else touched.
-- Rollback drops the table; the only loss is unexpired dedupe keys, so retries within
-- 24 h of the rollback are no longer recognised. Rollback mechanism of record:
-- pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_request_idempotency_expires;
--   DROP TABLE IF EXISTS request_idempotency;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (docker/entrypoint.sh, automatic). Post-hook: GET /api/health
-- 200; SELECT name FROM sqlite_master WHERE name = 'request_idempotency' returns one row.
--
-- Server-side duplicate protection (ADR-0209, design
-- 2026-12-09-server-side-idempotency-design D3). A short-lived dedupe record for the
-- optional Idempotency-Key request header. It is NOT an audit record (ADR-0012 does not
-- apply to it): expired rows are purged lazily inside the next write transaction.
--   - Scope is per actor: the primary key carries actor_user_id, so one user's key can
--     never replay another user's result.
--   - `operation` has no CHECK on purpose (a CHECK would force a table rebuild when a
--     third route adopts the header); its vocabulary is a constant in
--     db/lib/request-idempotency.ts.
--   - No foreign keys: this is a dedupe record, not a business fact.
--   - Only a reference (resource_id) is stored, never a response body.
CREATE TABLE request_idempotency (
  actor_user_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  project_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (actor_user_id, operation, idem_key)
);

CREATE INDEX idx_request_idempotency_expires ON request_idempotency(expires_at);
