-- @reversible: true (adds one unique index; no table, column or row is changed).
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS ux_value_chain_link_edge;
-- ROLLBACK-SQL-END
-- Pre-hook (MANDATORY before the release that contains this file reaches production):
--   run the read-only duplicate query Q1 of design 2026-12-09-server-side-idempotency
--   against production and record the count. Ship this file only when Q1 returns no rows.
-- If duplicates exist, the guard below aborts this migration (transaction rolled back,
-- nothing changed) and boot logs "database bootstrap failed"; this file and every later
-- migration stay pending until the duplicates are resolved by a separate, human-approved
-- data decision. This migration never deletes or merges rows.
-- Post-hook: GET /api/health 200; sqlite_master has ux_value_chain_link_edge.
--
-- Unique edge key on value_chain_link (ADR-0209, design
-- 2026-12-09-server-side-idempotency-design D1): (project_id, from_industry_id,
-- to_industry_id), WITHOUT direction — no reader treats direction as part of the edge
-- identity (topology, simulation and the RAG snapshot filler all use from -> to only).
-- The application-level duplicate check in the repository does not depend on this index;
-- the index is the race backstop for any other writer.

CREATE TEMP TABLE _vcl_unique_precheck (
  ok INTEGER NOT NULL CONSTRAINT vcl_duplicate_edges_must_be_zero CHECK (ok = 1)
);
INSERT INTO _vcl_unique_precheck
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM value_chain_link
    GROUP BY project_id, from_industry_id, to_industry_id
    HAVING COUNT(*) > 1
  ) THEN 0 ELSE 1 END;
DROP TABLE _vcl_unique_precheck;

CREATE UNIQUE INDEX ux_value_chain_link_edge
  ON value_chain_link(project_id, from_industry_id, to_industry_id);
