-- 0219_s1_reference_baseline.sql
-- @version 1.0.0
-- @reversible: true (purely additive — nullable columns on five existing
-- tables, one new append-only table and four indexes; no existing row is
-- rewritten or backfilled. Rollback drops the triggers, indexes, the new
-- table and the added columns; the recorded baseline evidence is lost on an
-- in-place rollback — the official rollback path is pre-migration backup
-- restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP TRIGGER IF EXISTS trg_gdsr_no_update;
--   DROP TRIGGER IF EXISTS trg_gdsr_no_delete;
--   DROP INDEX IF EXISTS idx_gdsr_version;
--   DROP INDEX IF EXISTS idx_bcm_s1_version;
--   DROP INDEX IF EXISTS idx_bft_s1_version;
--   DROP INDEX IF EXISTS idx_rd_s1_version;
--   DROP TABLE IF EXISTS gate_decision_s1_reference;
--   ALTER TABLE gate_brief_record DROP COLUMN s1_reference_json;
--   ALTER TABLE opportunity_sketch_version DROP COLUMN s1_sizing_version_id;
--   ALTER TABLE business_case_model DROP COLUMN entry_market_derivation_json;
--   ALTER TABLE business_case_model DROP COLUMN entry_market_derivation_hash;
--   ALTER TABLE business_case_model DROP COLUMN s1_sizing_version_id;
--   ALTER TABLE brownfield_target DROP COLUMN s1_sizing_version_id;
--   ALTER TABLE route_decision DROP COLUMN s1_sizing_version_id;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   route_decision, brownfield_target, business_case_model and
--   opportunity_sketch_version carry s1_sizing_version_id;
--   business_case_model carries entry_market_derivation_hash and
--   entry_market_derivation_json; gate_brief_record carries s1_reference_json;
--   sqlite_master carries table gate_decision_s1_reference and its two
--   triggers and four indexes; PRAGMA foreign_key_check returns no rows.
--
-- S2~S8 S1 reference baseline snapshots (design
-- 2026-12-15-s2-s1-version-linkage-design D-4, DEC-20261215-05).
-- opportunity.sizing_version_id is the single canonical S1 pin;
-- entry_market.sizing_version_id is its synchronized mirror and derivation
-- provenance snapshot. Legacy rows stay NULL ("baseline unrecorded") — never
-- backfilled or estimated (D-8). gate_decision_s1_reference is append-only.

ALTER TABLE route_decision ADD COLUMN s1_sizing_version_id TEXT REFERENCES market_sizing_version(id);
ALTER TABLE brownfield_target ADD COLUMN s1_sizing_version_id TEXT REFERENCES market_sizing_version(id);
ALTER TABLE business_case_model ADD COLUMN s1_sizing_version_id TEXT REFERENCES market_sizing_version(id);
-- Entry-market derivation snapshot reference: hash and snapshot (derivation
-- version, scope, step summary) of the chain derived from the canonical pin.
ALTER TABLE business_case_model ADD COLUMN entry_market_derivation_hash TEXT;
ALTER TABLE business_case_model ADD COLUMN entry_market_derivation_json TEXT
  CHECK (entry_market_derivation_json IS NULL OR json_valid(entry_market_derivation_json) = 1);
ALTER TABLE opportunity_sketch_version ADD COLUMN s1_sizing_version_id TEXT REFERENCES market_sizing_version(id);
ALTER TABLE gate_brief_record ADD COLUMN s1_reference_json TEXT
  CHECK (s1_reference_json IS NULL OR json_valid(s1_reference_json) = 1);

CREATE TABLE gate_decision_s1_reference (
  decision_id TEXT PRIMARY KEY NOT NULL REFERENCES gate_decision(id),
  s1_sizing_version_id TEXT REFERENCES market_sizing_version(id),
  resolution TEXT NOT NULL CHECK (resolution IN
    ('artifact_pin','opportunity_pin','entry_market_mirror','derived_latest','name_fallback','unset')),
  artifact_pins_json TEXT CHECK (artifact_pins_json IS NULL OR json_valid(artifact_pins_json) = 1),
  latest_sizing_version_id TEXT REFERENCES market_sizing_version(id),
  stale INTEGER NOT NULL DEFAULT 0 CHECK (stale IN (0,1)),
  stale_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (stale_acknowledged IN (0,1)),
  stale_ack_reason TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK (stale = 0 OR stale_acknowledged = 1),
  CHECK (stale_acknowledged = 0 OR (stale_ack_reason IS NOT NULL AND length(trim(stale_ack_reason)) > 0))
);
CREATE TRIGGER trg_gdsr_no_update BEFORE UPDATE ON gate_decision_s1_reference
BEGIN SELECT RAISE(ABORT, 'gate_decision_s1_reference is append-only (design 2026-12-15-s2-s1-version-linkage-design)'); END;
CREATE TRIGGER trg_gdsr_no_delete BEFORE DELETE ON gate_decision_s1_reference
BEGIN SELECT RAISE(ABORT, 'gate_decision_s1_reference is append-only (design 2026-12-15-s2-s1-version-linkage-design)'); END;
CREATE INDEX idx_rd_s1_version ON route_decision(s1_sizing_version_id);
CREATE INDEX idx_bft_s1_version ON brownfield_target(s1_sizing_version_id);
CREATE INDEX idx_bcm_s1_version ON business_case_model(s1_sizing_version_id);
CREATE INDEX idx_gdsr_version ON gate_decision_s1_reference(s1_sizing_version_id);
