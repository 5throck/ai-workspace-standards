-- 0215_md_unit_currency_scale.sql
-- @version 1.0.0
-- @reversible: true (additive columns + additive seed rows. No existing
-- md_unit or fx_policy row is rewritten (INSERT OR IGNORE skips existing codes
-- and scopes). Rollback deletes only the seeded ids and drops the two added
-- columns; existing rows keep their pre-0215 columns. Column data loss on an
-- in-place rollback is recovered from the pre-migration backup,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DELETE FROM fx_policy WHERE id = 'fxp-market-sizing';
--   DELETE FROM md_unit WHERE id LIKE 'seed_unit_%';
--   ALTER TABLE md_unit DROP COLUMN scale;
--   ALTER TABLE md_unit DROP COLUMN currency;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   md_unit has currency and scale; the seven seed_unit_* rows exist
--   (usd/usd_m/usd_b/krw/krw_m/krw_b/pct); fx_policy has fxp-market-sizing
--   (scope='market_sizing', rate_type='transaction_date');
--   PRAGMA foreign_key_check returns no rows.
--
-- Currency and scale on md_unit (design 2026-12-14-s1-single-source-pinning
-- §6.3, D-12, D-22, R-9/R-17). No new unit enum: unit_code references md_unit,
-- and md_unit.currency (ISO 4217) is the single currency source — observation
-- tables do not duplicate a currency column. dimension IN
-- ('currency_amount','ratio','count'):
--   currency_amount: si_coefficient = multiplier to the base unit of the same
--     currency (USD=1, USD_m=1e6, USD_b=1e9; KRW=1, KRW_m=1e6, KRW_b=1e9).
--   ratio: si_coefficient = 0.01 (pct), currency NULL, scale 0.01.
-- No FX conversion at capture. Cross-currency comparison requires a recorded
-- rate via fx_policy (market_sizing row seeded below), fx_rate_snapshot or
-- person-set entry_market_fx; absent a recorded rate the request is refused
-- with 422 fx_rate_required.

ALTER TABLE md_unit ADD COLUMN currency TEXT
  CHECK (currency IS NULL OR (length(currency) = 3 AND currency = upper(currency)));
ALTER TABLE md_unit ADD COLUMN scale REAL NOT NULL DEFAULT 1 CHECK (scale > 0);

INSERT OR IGNORE INTO md_unit (id, code, dimension, si_coefficient, created_at, currency, scale) VALUES
  ('seed_unit_usd',   'usd',   'currency_amount', 1,    '2026-12-14T00:00:00.000Z', 'USD', 1),
  ('seed_unit_usd_m', 'usd_m', 'currency_amount', 1e6,  '2026-12-14T00:00:00.000Z', 'USD', 1e6),
  ('seed_unit_usd_b', 'usd_b', 'currency_amount', 1e9,  '2026-12-14T00:00:00.000Z', 'USD', 1e9),
  ('seed_unit_krw',   'krw',   'currency_amount', 1,    '2026-12-14T00:00:00.000Z', 'KRW', 1),
  ('seed_unit_krw_m', 'krw_m', 'currency_amount', 1e6,  '2026-12-14T00:00:00.000Z', 'KRW', 1e6),
  ('seed_unit_krw_b', 'krw_b', 'currency_amount', 1e9,  '2026-12-14T00:00:00.000Z', 'KRW', 1e9),
  ('seed_unit_pct',   'pct',   'ratio',           0.01, '2026-12-14T00:00:00.000Z', NULL,  0.01);

INSERT OR IGNORE INTO fx_policy (id, scope, rate_type, source_series_id, created_at) VALUES
  ('fxp-market-sizing', 'market_sizing', 'transaction_date', NULL, '2026-12-14T00:00:00.000Z');
