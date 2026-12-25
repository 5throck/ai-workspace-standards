-- @notransaction (PRAGMA foreign_keys cannot run inside a transaction, and the
-- table rebuild below must DROP the parent table while child FKs reference
-- market_sizing_analysis; design 2026-12-15-s1-data-source-required-gate-design
-- D-6, following the 0061/0094 rebuild pattern.)
-- @version 1.0.0
-- @reversible: true (the analysis table rebuild carries no data loss — every
-- existing row and column is reproduced verbatim, only the status CHECK gains
-- 'data_source_required'; the quarantine columns on market_sizing_version are
-- additive nullable. Manual rollback: run the ROLLBACK-SQL block (status
-- 'data_source_required' → 'failed', rebuild with the 0094 CHECK and drop the
-- quarantine columns/index) or restore the pre-migration backup — see
-- scripts/co-newbiz/restore.ts, ADR-0014. A data reset applied by
-- scripts/co-newbiz/reset-ungrounded-s1.ts is not automatically reversible;
-- its rollback is a pre-apply DB backup restore.)
-- ROLLBACK-SQL-BEGIN
-- PRAGMA foreign_keys = OFF;
-- UPDATE market_sizing_analysis SET status = 'failed' WHERE status = 'data_source_required';
-- CREATE TABLE market_sizing_analysis_rb (
--   id TEXT PRIMARY KEY,
--   industry_id TEXT NOT NULL REFERENCES md_industry(id),
--   status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'pending')),
--   current_step INTEGER NOT NULL DEFAULT 0,
--   methodology_version TEXT NOT NULL DEFAULT '1.1.0',
--   created_by TEXT NOT NULL,
--   created_at TEXT NOT NULL,
--   completed_at TEXT,
--   error_message TEXT,
--   after_analysis_id TEXT REFERENCES market_sizing_analysis(id),
--   linked_relation TEXT CHECK (linked_relation IS NULL OR linked_relation IN ('전방', '전전방', '후방', '후후방')),
--   started_at TEXT,
--   rerun_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (rerun_in_progress IN (0, 1)),
--   unit_basis TEXT CHECK (unit_basis IS NULL OR (length(unit_basis) <= 32 AND unit_basis = lower(unit_basis))),
--   market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
--   country_iso TEXT,
--   market_geography_declared_at TEXT,
--   market_geography_declared_by TEXT
-- );
-- INSERT INTO market_sizing_analysis_rb (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by)
--   SELECT id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by FROM market_sizing_analysis;
-- DROP TABLE market_sizing_analysis;
-- ALTER TABLE market_sizing_analysis_rb RENAME TO market_sizing_analysis;
-- CREATE INDEX IF NOT EXISTS idx_msa_industry ON market_sizing_analysis(industry_id, created_at DESC);
-- CREATE INDEX IF NOT EXISTS idx_msa_queue ON market_sizing_analysis(after_analysis_id, status);
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_msa_one_active ON market_sizing_analysis(industry_id) WHERE status IN ('in_progress', 'pending');
-- CREATE INDEX IF NOT EXISTS idx_msv_analysis ON market_sizing_version(analysis_id, version_no DESC);
-- DROP INDEX IF EXISTS idx_msv_active;
-- ALTER TABLE market_sizing_version DROP COLUMN invalidated_by;
-- ALTER TABLE market_sizing_version DROP COLUMN invalidated_reason;
-- ALTER TABLE market_sizing_version DROP COLUMN invalidated_at;
-- PRAGMA foreign_keys = ON;
-- PRAGMA foreign_key_check;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-migration backup (automatic, ADR-0014). Post-hook: GET
--   /api/health 200; PRAGMA foreign_key_check returns no rows; row counts match
--   pre-apply (market_sizing_analysis/market_sizing_version unchanged);
--   PRAGMA table_info(market_sizing_version) carries invalidated_at,
--   invalidated_reason, invalidated_by; sqlite_master carries idx_msv_active;
--   market_sizing_analysis.status accepts 'data_source_required'; its FK list
--   still carries industry_id→md_industry and after_analysis_id→self.
--
-- S1 data_source_required gate schema (design
-- 2026-12-15-s1-data-source-required-gate-design D-5/D-6, DEC-20261215-06):
-- (1) additive nullable quarantine columns + active partial index on
--     market_sizing_version (quarantine, never delete);
-- (2) market_sizing_analysis status CHECK gains 'data_source_required'
--     (SQLite cannot ALTER a CHECK in place, so the table is rebuilt per the
--     0061/0094 pattern, reproducing every existing column and row).
-- 'data_source_required' is not in uq_msa_one_active (in_progress/pending), so
-- it neither blocks a re-analysis nor a new analysis registration.

ALTER TABLE market_sizing_version ADD COLUMN invalidated_at TEXT;
ALTER TABLE market_sizing_version ADD COLUMN invalidated_reason TEXT;
ALTER TABLE market_sizing_version ADD COLUMN invalidated_by TEXT;
CREATE INDEX IF NOT EXISTS idx_msv_active
  ON market_sizing_version(analysis_id, version_no DESC) WHERE invalidated_at IS NULL;

PRAGMA foreign_keys = OFF;

CREATE TABLE market_sizing_analysis_rebuilt (
  id TEXT PRIMARY KEY,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'pending', 'data_source_required')),
  current_step INTEGER NOT NULL DEFAULT 0,
  methodology_version TEXT NOT NULL DEFAULT '1.1.0',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  error_message TEXT,
  after_analysis_id TEXT REFERENCES market_sizing_analysis(id),
  linked_relation TEXT CHECK (linked_relation IS NULL OR linked_relation IN ('전방', '전전방', '후방', '후후방')),
  started_at TEXT,
  rerun_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (rerun_in_progress IN (0, 1)),
  unit_basis TEXT CHECK (unit_basis IS NULL OR (length(unit_basis) <= 32 AND unit_basis = lower(unit_basis))),
  market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
  country_iso TEXT,
  market_geography_declared_at TEXT,
  market_geography_declared_by TEXT
);
INSERT INTO market_sizing_analysis_rebuilt
  (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by)
  SELECT id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by
  FROM market_sizing_analysis;
DROP TABLE market_sizing_analysis;
ALTER TABLE market_sizing_analysis_rebuilt RENAME TO market_sizing_analysis;

CREATE INDEX IF NOT EXISTS idx_msa_industry ON market_sizing_analysis(industry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_msa_queue ON market_sizing_analysis(after_analysis_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_msa_one_active
  ON market_sizing_analysis(industry_id) WHERE status IN ('in_progress', 'pending');
CREATE INDEX IF NOT EXISTS idx_msv_analysis ON market_sizing_version(analysis_id, version_no DESC);

PRAGMA foreign_keys = ON;
PRAGMA foreign_key_check;
