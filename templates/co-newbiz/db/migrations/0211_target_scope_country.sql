-- 0211_target_scope_country.sql
-- @version 1.0.0
-- @reversible: true (purely additive — one new table; the existing 0151 tables
-- (opportunity_target_scope / target_scope_region / target_scope_segment) and the
-- frozen opportunity.target_scope_json column are unchanged and no existing row is
-- rewritten. Rollback drops target_scope_country; the source JSON and the 0151 rows
-- survive untouched. Rollback mechanism of record: pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP TABLE IF EXISTS target_scope_country;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table target_scope_country;
--   PRAGMA foreign_key_check returns no rows;
--   every valid country in a frozen target_scope_json with a 0151 scope header has
--   one target_scope_country row (scope_id, code, position).
--
-- Target-scope country storage (design 2026-12-14-s1-single-source-pinning
-- §6.6 (a), R-4, D-P12). The 0151 FK tables are the canonical target-scope store;
-- target_scope_json stays as the frozen read fallback. Countries are ISO 3166-1
-- alpha-2 uppercase keys (a separate namespace from region codes).
--
-- Data migration: copy country values that already exist in the frozen
-- target_scope_json of opportunities that have a 0151 scope header into
-- target_scope_country. Invalid fragments (not 2 ASCII uppercase letters after
-- trim) and duplicate codes inside one scope are skipped/deduped; the JSON itself
-- is never rewritten.

CREATE TABLE target_scope_country (
  id TEXT PRIMARY KEY NOT NULL,
  scope_id TEXT NOT NULL REFERENCES opportunity_target_scope(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (length(code) = 2 AND code = upper(code) AND code GLOB '[A-Z][A-Z]'),
  position INTEGER NOT NULL,
  UNIQUE (scope_id, code)
);

INSERT OR IGNORE INTO target_scope_country (id, scope_id, code, position)
SELECT
  'emscopectry-' || s.opportunity_id || '-' || MIN(CAST(je.key AS INTEGER)),
  s.id,
  upper(trim(je.value)),
  MIN(CAST(je.key AS INTEGER))
FROM opportunity_target_scope s
JOIN opportunity o ON o.id = s.opportunity_id
JOIN json_each(
  CASE
    WHEN json_valid(o.target_scope_json) AND json_type(o.target_scope_json, '$.countries') = 'array'
      THEN o.target_scope_json
    ELSE '{}'
  END,
  '$.countries'
) je
WHERE json_valid(o.target_scope_json)
  AND json_type(o.target_scope_json, '$.countries') = 'array'
  AND typeof(je.value) = 'text'
  AND length(trim(je.value)) = 2
  AND upper(trim(je.value)) GLOB '[A-Z][A-Z]'
GROUP BY s.id, upper(trim(je.value));
