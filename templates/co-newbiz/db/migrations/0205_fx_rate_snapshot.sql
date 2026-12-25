-- @reversible: true (additive only: one new table + indexes, three fx_policy seed rows.
-- Nothing existing is rewritten. Rollback drops the snapshot table/index and the three
-- seeded policy rows; no run or financial value is touched. Rollback mechanism of record:
-- pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_fx_rate_snapshot_run;
--   DROP TABLE IF EXISTS fx_rate_snapshot;
--   DELETE FROM fx_policy WHERE scope IN ('pl', 'balance_sheet', 'consideration');
--   DROP INDEX IF EXISTS uq_fx_policy_scope;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   SELECT name FROM sqlite_master WHERE name = 'fx_rate_snapshot' returns one row;
--   SELECT COUNT(*) FROM fx_policy returns 3.
--
-- ADR-0041 (FX rate-application timing policy with run-level snapshot), the
-- implementation surface the ADR has lacked since 0011 created fx_policy with
-- zero consumers. Two pieces:
--
-- (1) fx_policy gets one row per ITEM CATEGORY (scope) and a live unique key,
--     so `resolveFxRateType()` in db/lib/fx-policy.ts can prove which rate
--     type a category uses instead of only holding a column. The enum is the
--     0011 CHECK verbatim ('transaction_date' is the ADR's contract-date type;
--     no column rebuild is needed to add a synonym). No source_series_id is
--     seeded - no rate-series table exists, and inventing one would be a
--     fabricated source.
--
-- (2) fx_rate_snapshot stores, per run, the rate actually applied: currency,
--     rate_type, rate, source and the source reference. A later reference-rate
--     change never rewrites an earlier run's row (run immutability, ADR-0005),
--     which is the property ADR-0041 asks for ("an audit can show which rate
--     produced which number").
--
-- ADR-0041 amendment (2026-12-09) records the relationship to ADR-0181: the
-- ADR-0181 entry-market reference rate is authoritative for the S1 -> S8
-- translation seam (one person-set rate per currency), and this snapshot
-- records that applied reference rate under 'transaction_date' because it is
-- a dated spot rate. The per-category assignment governs item-category
-- translation of financial-statement values.

CREATE UNIQUE INDEX uq_fx_policy_scope ON fx_policy(scope);

INSERT OR IGNORE INTO fx_policy (id, scope, rate_type, source_series_id, created_at) VALUES
  ('fxp-pl',           'pl',           'period_average',   NULL, '2026-12-09T00:00:00Z'),
  ('fxp-balance-sheet','balance_sheet','period_end',       NULL, '2026-12-09T00:00:00Z'),
  ('fxp-consideration','consideration','transaction_date', NULL, '2026-12-09T00:00:00Z');

CREATE TABLE fx_rate_snapshot (
  id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL REFERENCES run(id),
  currency TEXT NOT NULL CHECK (length(currency) = 3 AND currency = upper(currency)),
  rate_type TEXT NOT NULL CHECK (rate_type IN ('transaction_date', 'period_average', 'period_end')),
  rate REAL NOT NULL CHECK (rate > 0 AND rate <= 1000000),
  -- Provenance - never blank (the ADR-0187 sourcing discipline applied here):
  -- 'person' | 'default' for the entry-market seam, or a series identifier.
  source TEXT NOT NULL CHECK (length(trim(source)) > 0),
  source_ref TEXT,
  captured_at TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  -- One row per (run, currency, rate type): a run applies at most one rate of
  -- a given type per currency, and a second, different rate is a conflict the
  -- writer raises rather than an update (runs are immutable, ADR-0005).
  UNIQUE (run_id, currency, rate_type)
);

CREATE INDEX idx_fx_rate_snapshot_run ON fx_rate_snapshot(run_id);
