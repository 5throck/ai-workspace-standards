-- 0230_training_scenarios.sql
-- @version 1.0.0
-- @reversible: true (purely additive: three new ledger tables, their indexes and
-- one insert-validation trigger; no existing table, row or column is changed.
-- Rollback drops the three tables (their indexes and trigger drop with them);
-- the official rollback path remains the pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP TABLE IF EXISTS training_scenario_account;
--   DROP TABLE IF EXISTS training_scenario_owned_row;
--   DROP TABLE IF EXISTS training_scenario_run;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup taken by the deploy pipeline (ADR-0014).
-- Post-hook: GET /api/health 200; sqlite_master carries training_scenario_run,
--   training_scenario_owned_row, training_scenario_account, ux_training_run_active,
--   idx_training_run_status_scenario, idx_training_run_track_status,
--   idx_training_owned_reverse, idx_training_owned_module, idx_training_account_user;
--   PRAGMA foreign_key_check returns no rows.
--
-- ADR-0238 (design 2026-12-19-training-demo-scenarios-design §6.2): ownership
-- and provenance ledger for training demo scenarios. The ledger tables are the
-- only removal target set and the provenance marker (no text scans, no columns
-- added to protected or append-only tables). Ledger rows are retained
-- indefinitely as the training audit trail and are registered in
-- db/lib/retention-registry.ts as retention-excluded. The ledger tables
-- themselves are mutable (disposition/status lifecycle updates) and carry no
-- BEFORE DELETE/UPDATE abort triggers.

CREATE TABLE training_scenario_run (
  id TEXT PRIMARY KEY NOT NULL,
  run_seq INTEGER NOT NULL UNIQUE,
  scenario_id TEXT NOT NULL,
  scenario_version TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('brownfield', 'greenfield')),
  learners INTEGER NOT NULL DEFAULT 1 CHECK (learners BETWEEN 1 AND 8),
  mode TEXT NOT NULL CHECK (mode IN ('showcase', 'practice')),
  checkpoint TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'removed')),
  manifest_hash TEXT NOT NULL,
  plan_hash TEXT NOT NULL,
  requested_locale TEXT NOT NULL REFERENCES md_locale(code),
  applied_by TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  removed_by TEXT,
  removed_at TEXT,
  backup_ref TEXT,
  counts_json TEXT NOT NULL DEFAULT '{}',
  retained_json TEXT,
  replaces_run_id TEXT REFERENCES training_scenario_run(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX ux_training_run_active
  ON training_scenario_run(scenario_id) WHERE status = 'active';

CREATE INDEX idx_training_run_status_scenario
  ON training_scenario_run(status, scenario_id);

CREATE INDEX idx_training_run_track_status
  ON training_scenario_run(track, status);

CREATE TABLE training_scenario_owned_row (
  run_id TEXT NOT NULL REFERENCES training_scenario_run(id),
  table_name TEXT NOT NULL,
  pk_json TEXT NOT NULL CHECK (json_valid(pk_json)),
  row_ref TEXT NOT NULL CHECK (length(row_ref) > 0),
  module_id TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('active', 'deleted', 'revoked_retained', 'immutable_retained')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (run_id, table_name, row_ref)
);

CREATE INDEX idx_training_owned_reverse
  ON training_scenario_owned_row(table_name, row_ref);

CREATE INDEX idx_training_owned_module
  ON training_scenario_owned_row(module_id, disposition);

CREATE TRIGGER trg_training_owned_table_valid
BEFORE INSERT ON training_scenario_owned_row
FOR EACH ROW
WHEN NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = NEW.table_name)
BEGIN
  SELECT RAISE(ABORT, 'training_scenario_owned_row.table_name must name an existing table');
END;

CREATE TABLE training_scenario_account (
  run_id TEXT NOT NULL REFERENCES training_scenario_run(id),
  user_id TEXT NOT NULL REFERENCES app_user(user_id),
  persona_key TEXT NOT NULL,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('learner', 'admin', 'system_fixture')),
  role TEXT NOT NULL CHECK (role IN ('admin', 'analyst', 'viewer')),
  track TEXT NOT NULL CHECK (track IN ('brownfield', 'greenfield')),
  scenario_id TEXT NOT NULL,
  learner_no INTEGER,
  module_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (run_id, user_id)
);

CREATE INDEX idx_training_account_user
  ON training_scenario_account(user_id);
