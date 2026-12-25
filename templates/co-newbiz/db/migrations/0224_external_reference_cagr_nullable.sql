-- @notransaction (PRAGMA foreign_keys cannot run inside a transaction, and the
-- table rebuild below DROPs a table that carries a self-referencing FK
-- (superseded_by); design 2026-12-15-s1-external-cagr-null-precision-design
-- D-1, following the 0061/0094/0220 rebuild pattern with ONE deviation: the
-- rebuild itself runs inside an explicit BEGIN IMMEDIATE ... COMMIT between the
-- FK pragmas (ADR-0228), because the S1 pipeline writes this table concurrently
-- and an unwrapped rebuild could drop the table between a concurrent INSERT's
-- read and write. A failure before COMMIT leaves the original table intact.)
-- @version 1.0.0
-- @reversible: true (the rebuild reproduces every existing row and column
-- verbatim — only NOT NULL is dropped from external_cagr_pct, so no data is
-- lost or rewritten here; the 0-sentinel cleanup is a separate, dry-run-first
-- script, scripts/co-newbiz/backfill-external-cagr-null.ts. Manual rollback:
-- run the ROLLBACK-SQL block, which maps NULL back to the legacy 0 sentinel
-- and restores NOT NULL — a NULL stated CAGR is information that the 0
-- sentinel cannot carry, so the official rollback path is the pre-migration
-- backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
-- PRAGMA foreign_keys = OFF;
-- CREATE TABLE market_external_reference_rb (
--   id TEXT PRIMARY KEY NOT NULL,
--   industry_id TEXT NOT NULL REFERENCES md_industry(id),
--   version_no INTEGER NOT NULL,
--   source_label TEXT NOT NULL,
--   source_url TEXT,
--   target_year INTEGER NOT NULL,
--   external_cagr_pct REAL NOT NULL,
--   external_size_b REAL,
--   captured_from TEXT NOT NULL CHECK (captured_from IN ('user', 'web_research', 'llm_prior')),
--   created_by TEXT NOT NULL,
--   created_at TEXT NOT NULL,
--   superseded_at TEXT,
--   superseded_by TEXT REFERENCES market_external_reference(id),
--   market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
--   base_year INTEGER,
--   base_size_b REAL
-- );
-- INSERT INTO market_external_reference_rb
--   (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, superseded_at, superseded_by, market_geography, base_year, base_size_b)
--   SELECT id, industry_id, version_no, source_label, source_url, target_year, COALESCE(external_cagr_pct, 0), external_size_b, captured_from, created_by, created_at, superseded_at, superseded_by, market_geography, base_year, base_size_b
--   FROM market_external_reference;
-- DROP TABLE market_external_reference;
-- ALTER TABLE market_external_reference_rb RENAME TO market_external_reference;
-- CREATE INDEX IF NOT EXISTS idx_market_external_reference_industry
--   ON market_external_reference(industry_id, version_no DESC);
-- PRAGMA foreign_keys = ON;
-- PRAGMA foreign_key_check;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-migration backup (automatic, ADR-0014). Post-hook: GET
--   /api/health 200; PRAGMA foreign_key_check returns no rows;
--   market_external_reference row count matches pre-apply; PRAGMA
--   table_info(market_external_reference) shows external_cagr_pct notnull=0;
--   sqlite_master carries idx_market_external_reference_industry; the table's
--   FK list still carries industry_id→md_industry and superseded_by→self.
--
-- S1 external reference CAGR nullability (design
-- 2026-12-15-s1-external-cagr-null-precision-design D-1, ADR-0228): a missing
-- stated CAGR is stored as NULL ("not stated"), not as the 0 sentinel that the
-- UI rendered as "CAGR 0.00%" and that every consumer had to special-case with
-- `> 0` checks. SQLite cannot drop NOT NULL in place, so the table is rebuilt
-- per the 0061/0094/0220 pattern reproducing every column, CHECK, FK and index.

PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE market_external_reference_rebuilt (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  version_no INTEGER NOT NULL,
  source_label TEXT NOT NULL,
  source_url TEXT,
  target_year INTEGER NOT NULL,
  external_cagr_pct REAL,
  external_size_b REAL,
  captured_from TEXT NOT NULL CHECK (captured_from IN ('user', 'web_research', 'llm_prior')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  superseded_at TEXT,
  superseded_by TEXT REFERENCES market_external_reference(id),
  market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
  base_year INTEGER,
  base_size_b REAL
);
INSERT INTO market_external_reference_rebuilt
  (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, superseded_at, superseded_by, market_geography, base_year, base_size_b)
  SELECT id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, superseded_at, superseded_by, market_geography, base_year, base_size_b
  FROM market_external_reference;
DROP TABLE market_external_reference;
ALTER TABLE market_external_reference_rebuilt RENAME TO market_external_reference;

CREATE INDEX IF NOT EXISTS idx_market_external_reference_industry
  ON market_external_reference(industry_id, version_no DESC);

PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys = ON;
