-- 0213_market_sizing_run_failure.sql
-- @version 1.0.0
-- @reversible: true (purely additive — one new append-only table and four
-- indexes; no existing table, column or row is touched. Rollback drops the
-- indexes and the table; no stored matrix version references this table.
-- Rollback mechanism of record: pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_msrf_industry;
--   DROP INDEX IF EXISTS idx_msrf_attempt;
--   DROP INDEX IF EXISTS idx_msrf_code;
--   DROP INDEX IF EXISTS idx_msrf_analysis;
--   DROP TABLE IF EXISTS market_sizing_run_failure;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table market_sizing_run_failure and all four indexes;
--   PRAGMA foreign_key_check returns no rows.
--
-- Append-only failure detail store (design 2026-12-14-s1-single-source-pinning
-- §8.2, D-6, F-1, R-15). audit_log has no metadata column and the analysis
-- row's error_message is overwritten, so a blocked run's per-candidate
-- rejection table, tolerances and numbers used to disappear. One row = one
-- confirmed failure; no UPDATE/DELETE path is created.
--
-- `version_attempt` derivation (R-15): the next version number the analysis
-- would have saved, COALESCE(MAX(version_no), 0) + 1, computed by the writer.
-- A failed attempt consumes no version number, so consecutive failures may
-- share the same version_attempt (no UNIQUE); attempt identity is
-- created_at + id, and detail_json carries attempt_id/base_version_no.
-- `route` records which path blocked: pipeline | seed | corrections | rerun.

CREATE TABLE market_sizing_run_failure (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  version_attempt INTEGER NOT NULL CHECK (version_attempt > 0),
  code TEXT NOT NULL,
  route TEXT NOT NULL CHECK (route IN ('pipeline', 'seed', 'corrections', 'rerun')),
  detail_json TEXT NOT NULL,
  as_of TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_msrf_analysis ON market_sizing_run_failure(analysis_id, created_at DESC);
CREATE INDEX idx_msrf_code ON market_sizing_run_failure(code, created_at DESC);
CREATE INDEX idx_msrf_attempt ON market_sizing_run_failure(analysis_id, version_attempt);
CREATE INDEX idx_msrf_industry ON market_sizing_run_failure(industry_id, created_at DESC);
