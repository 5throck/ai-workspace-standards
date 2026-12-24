-- 0233_localization_request_index.sql
-- @version 1.0.0
-- @reversible: true (purely additive partial expression index on execution_job;
-- no existing row is rewritten, deleted or backfilled. Rollback drops the index;
-- the official rollback path remains the pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_execution_job_localize_entity;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm execution_job exists and carries payload_json,
--   kind, created_at, id; take the standard pre-migration backup (ADR-0014).
-- Post-hook: GET /api/health 200; sqlite_master carries
--   idx_execution_job_localize_entity; an EXPLAIN QUERY PLAN for the
--   localize_artifact entity/locale lookup uses the index; PRAGMA
--   foreign_key_check returns no rows.
--
-- Design 2026-12-21-localization-request-workflow-design §4 (status read path).
-- The localization request status/control reads the latest localize_artifact
-- job for one entity + target locale, and findActiveLocalizationJob uses the
-- same key. Without an index this scans all execution_job rows; the partial
-- expression index bounds that lookup without adding a table or column.

CREATE INDEX IF NOT EXISTS idx_execution_job_localize_entity
  ON execution_job (
    json_extract(payload_json, '$.entityType'),
    json_extract(payload_json, '$.entityId'),
    COALESCE(json_extract(payload_json, '$.targetLocale'), json_extract(payload_json, '$.target_locale')),
    created_at DESC,
    id DESC
  )
  WHERE kind = 'localize_artifact';
