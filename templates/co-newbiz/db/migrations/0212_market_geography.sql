-- 0212_market_geography.sql
-- @version 1.0.0
-- @reversible: true (additive nullable columns on three existing tables; no
-- existing row is rewritten. Rollback drops the added columns (SQLite 3.35+);
-- the added column data is lost on an in-place rollback — the official rollback
-- path is pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   ALTER TABLE entry_market_step DROP COLUMN market_geography;
--   ALTER TABLE market_external_reference DROP COLUMN base_size_b;
--   ALTER TABLE market_external_reference DROP COLUMN base_year;
--   ALTER TABLE market_external_reference DROP COLUMN market_geography;
--   ALTER TABLE market_sizing_analysis DROP COLUMN market_geography_declared_by;
--   ALTER TABLE market_sizing_analysis DROP COLUMN market_geography_declared_at;
--   ALTER TABLE market_sizing_analysis DROP COLUMN country_iso;
--   ALTER TABLE market_sizing_analysis DROP COLUMN market_geography;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   market_sizing_analysis has market_geography, country_iso,
--   market_geography_declared_at, market_geography_declared_by;
--   market_external_reference has market_geography, base_year, base_size_b;
--   entry_market_step has market_geography;
--   PRAGMA foreign_key_check returns no rows.
--
-- Market geography axis (design 2026-12-14-s1-single-source-pinning §7.1,
-- §10.1, D-17/D-18/D-20): domestic = Korea (KR) only, global = world market.
-- Legacy NULL means "unspecified/global with explicit notice", never inferred as
-- domestic. `country_iso` is reserved nullable (not populated by this migration).
-- `market_external_reference.base_year` / `base_size_b` record the reference's own
-- base so a scope-mismatched or incoherent reference cannot be compared.

ALTER TABLE market_sizing_analysis ADD COLUMN market_geography TEXT
  CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global'));
ALTER TABLE market_sizing_analysis ADD COLUMN country_iso TEXT;
ALTER TABLE market_sizing_analysis ADD COLUMN market_geography_declared_at TEXT;
ALTER TABLE market_sizing_analysis ADD COLUMN market_geography_declared_by TEXT;

ALTER TABLE market_external_reference ADD COLUMN market_geography TEXT
  CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global'));
ALTER TABLE market_external_reference ADD COLUMN base_year INTEGER;
ALTER TABLE market_external_reference ADD COLUMN base_size_b REAL;

ALTER TABLE entry_market_step ADD COLUMN market_geography TEXT
  CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global'));
