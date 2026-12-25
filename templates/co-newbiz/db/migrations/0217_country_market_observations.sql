-- 0217_country_market_observations.sql
-- @version 1.0.0
-- @reversible: true (purely additive — two new tables with their indexes and
-- one nullable column on entry_market_step; no existing row is touched. Rollback
-- drops the indexes, tables and the added column; country observation data is
-- not referenced by stored matrix versions, and the pre-migration backup is the
-- official restore path, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   ALTER TABLE entry_market_step DROP COLUMN country_tags_json;
--   DROP INDEX IF EXISTS idx_mclu_industry;
--   DROP TABLE IF EXISTS market_country_label_unresolved;
--   DROP INDEX IF EXISTS idx_fmco_batch;
--   DROP INDEX IF EXISTS idx_fmco_coverage;
--   DROP INDEX IF EXISTS idx_fmco_unit;
--   DROP INDEX IF EXISTS idx_fmco_analysis;
--   DROP INDEX IF EXISTS idx_fmco_version;
--   DROP INDEX IF EXISTS idx_fmco_industry_iso;
--   DROP TABLE IF EXISTS fact_market_country_observation;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries fact_market_country_observation (6 indexes) and
--   market_country_label_unresolved (idx_mclu_industry);
--   entry_market_step has country_tags_json; PRAGMA foreign_key_check returns no rows.
--
-- Country-level market observations (design 2026-12-14-s1-single-source-pinning
-- §6.3, §9.0, D-P9, D-12, F-12). Values published per country are preserved as
-- queryable rows with source provenance and stated/derived distinction, keyed to
-- md_country(iso_code) and md_unit(code). The matrix payload carries only a
-- `countryCapture` summary; these tables are the single raw-value source.
--
-- Boundaries this schema keeps:
--   - `value` is always REAL NOT NULL with an md_unit FK; there is NO value_real
--     column and no duplicated currency column (md_unit.currency is the single
--     currency source). Values with unknown unit/currency stay in
--     market_country_label_unresolved (`reason: "no_unit"` etc.), never here.
--   - No FX at capture: the published unit is stored as-is. Cross-currency
--     comparison needs a recorded rate session-wise, otherwise 422 fx_rate_required.
--   - Unmapped/ambiguous/non-country labels are preserved raw in
--     market_country_label_unresolved (never guessed) and also queued in
--     staging_unmapped; the observation tables only hold mapped ISO rows.
--   - Rows are cumulative per analysis/version (no silent overwrite across
--     versions); a capture batch may collapse duplicate stated/derived keys in
--     the writer, while the schema keeps provenance per row.

CREATE TABLE fact_market_country_observation (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  matrix_version_id TEXT NOT NULL REFERENCES market_sizing_version(id),
  iso_code TEXT NOT NULL REFERENCES md_country(iso_code),
  metric TEXT NOT NULL CHECK (metric IN ('size', 'share', 'cagr')),
  value REAL NOT NULL,
  unit_code TEXT NOT NULL REFERENCES md_unit(code),
  basis TEXT NOT NULL,
  year INTEGER NOT NULL,
  market_geography TEXT NOT NULL CHECK (market_geography IN ('domestic', 'global')),
  value_status TEXT NOT NULL CHECK (value_status IN ('stated', 'derived')),
  derivation TEXT,
  source_label TEXT NOT NULL,
  source_url TEXT,
  captured_from TEXT NOT NULL CHECK (captured_from IN ('user', 'web_research', 'llm_prior')),
  source_type TEXT,
  source_year INTEGER,
  raw_country_label TEXT NOT NULL,
  label_map TEXT NOT NULL,
  label_map_version TEXT,
  capture_batch TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_fmco_industry_iso ON fact_market_country_observation(industry_id, iso_code, metric, year);
CREATE INDEX idx_fmco_version ON fact_market_country_observation(matrix_version_id);
CREATE INDEX idx_fmco_analysis ON fact_market_country_observation(analysis_id);
CREATE INDEX idx_fmco_unit ON fact_market_country_observation(unit_code);
CREATE INDEX idx_fmco_coverage ON fact_market_country_observation(industry_id, market_geography, basis, metric, year, iso_code);
CREATE INDEX idx_fmco_batch ON fact_market_country_observation(capture_batch);

CREATE TABLE market_country_label_unresolved (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  matrix_version_id TEXT REFERENCES market_sizing_version(id),
  source_label TEXT NOT NULL,
  raw_country_label TEXT NOT NULL,
  capture_batch TEXT NOT NULL,
  reason TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_mclu_industry ON market_country_label_unresolved(industry_id, created_at);

ALTER TABLE entry_market_step ADD COLUMN country_tags_json TEXT
  CHECK (country_tags_json IS NULL OR json_valid(country_tags_json) = 1);
