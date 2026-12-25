-- 0214_market_sizing_waiver.sql
-- @version 1.0.0
-- @reversible: true (purely additive — one new append-only table and two
-- indexes; no existing table, column or row is touched. Rollback drops the
-- indexes and the table; the append-only waiver record is not referenced by
-- stored matrix versions. Rollback mechanism of record: pre-migration backup
-- restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_msw_analysis;
--   DROP INDEX IF EXISTS idx_msw_industry_scope;
--   DROP TABLE IF EXISTS market_sizing_waiver;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table market_sizing_waiver and both indexes;
--   PRAGMA foreign_key_check returns no rows.
--
-- Uniform waiver record store (design 2026-12-14-s1-single-source-pinning §8.3,
-- R-11, D-7). Every waiver has one shape:
--   { actor, reason, at, decId, scope, expiresAt? }
-- Rows are append-only (no UPDATE/DELETE path); expired rows stay and are
-- simply read as inactive when expires_at <= now. A matching active waiver is
-- referenced by a rerun/pipeline/seed and recorded in sourcePinning.waiver, but
-- the stored state stays degraded — a waiver never turns a failure into pass.

CREATE TABLE market_sizing_waiver (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  analysis_id TEXT REFERENCES market_sizing_analysis(id),
  scope TEXT NOT NULL CHECK (scope IN ('source_coherence', 'reference_conflict', 'country_reconciliation')),
  subject_key TEXT NOT NULL,
  actor TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  dec_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX idx_msw_industry_scope ON market_sizing_waiver(industry_id, scope, subject_key, created_at DESC);
CREATE INDEX idx_msw_analysis ON market_sizing_waiver(analysis_id, created_at DESC);
