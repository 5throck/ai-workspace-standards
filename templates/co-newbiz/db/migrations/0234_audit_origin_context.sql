-- 0234_audit_origin_context.sql
-- @version 1.0.0
-- @reversible: true (purely additive: five nullable origin columns and one
-- partial index on audit_log; no existing row is rewritten, deleted or
-- backfilled. Rollback drops the index and the five columns; the official
-- rollback path remains the pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_audit_log_attempted_user;
--   ALTER TABLE audit_log DROP COLUMN attempted_user_id;
--   ALTER TABLE audit_log DROP COLUMN detail;
--   ALTER TABLE audit_log DROP COLUMN route;
--   ALTER TABLE audit_log DROP COLUMN user_agent;
--   ALTER TABLE audit_log DROP COLUMN ip;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm audit_log exists and carries id, actor_user_id,
--   action, target, created_at; take the standard pre-migration backup
--   (ADR-0014).
-- Post-hook: GET /api/health 200; sqlite_master carries audit_log with the five
--   new columns and idx_audit_log_attempted_user; audit_log_no_delete and
--   audit_log_no_update triggers remain present; PRAGMA foreign_key_check
--   returns no rows.
--
-- Design 2026-12-21-auth-audit-findings-remediation-design §1 (findings #6/#7):
-- bounded audit origin context (trusted ip, user-agent, route, fixed-enum
-- detail, sanitized attempted login id) for auth-event and gate-refusal rows.

ALTER TABLE audit_log ADD COLUMN ip TEXT;
ALTER TABLE audit_log ADD COLUMN user_agent TEXT;
ALTER TABLE audit_log ADD COLUMN route TEXT;
ALTER TABLE audit_log ADD COLUMN detail TEXT;
ALTER TABLE audit_log ADD COLUMN attempted_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_log_attempted_user
  ON audit_log(attempted_user_id, created_at DESC)
  WHERE attempted_user_id IS NOT NULL;
