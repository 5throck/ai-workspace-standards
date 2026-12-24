-- @notransaction
-- 0232_training_learners_cap20.sql
-- @version 1.0.0
-- @reversible: true (rebuilds training_scenario_run to widen the learners
-- CHECK from 1..8 to 1..20; every existing row, column, index and FK is
-- reproduced verbatim. Manual rollback: run the ROLLBACK-SQL block, which
-- restores the 0230 CHECK 1..8 only after the GUARD returns 0 (no row with
-- learners > 8 exists); otherwise restore the pre-migration backup
-- (scripts/co-newbiz/restore.ts, ADR-0014). The official rollback path is
-- always the pre-migration backup restore; ledger/run rows are retained as
-- the training audit trail.)
-- ROLLBACK-SQL-BEGIN
--   PRAGMA foreign_keys = OFF;
--   -- GUARD (must be 0, else restore the pre-migration backup): SELECT COUNT(*) FROM training_scenario_run WHERE learners > 8;
--   CREATE TABLE training_scenario_run_old (
--     id TEXT PRIMARY KEY NOT NULL,
--     run_seq INTEGER NOT NULL UNIQUE,
--     scenario_id TEXT NOT NULL,
--     scenario_version TEXT NOT NULL,
--     track TEXT NOT NULL CHECK (track IN ('brownfield', 'greenfield')),
--     learners INTEGER NOT NULL DEFAULT 1 CHECK (learners BETWEEN 1 AND 8),
--     mode TEXT NOT NULL CHECK (mode IN ('showcase', 'practice')),
--     checkpoint TEXT,
--     status TEXT NOT NULL CHECK (status IN ('active', 'removed')),
--     manifest_hash TEXT NOT NULL,
--     plan_hash TEXT NOT NULL,
--     requested_locale TEXT NOT NULL REFERENCES md_locale(code),
--     applied_by TEXT NOT NULL,
--     applied_at TEXT NOT NULL,
--     removed_by TEXT,
--     removed_at TEXT,
--     backup_ref TEXT,
--     counts_json TEXT NOT NULL DEFAULT '{}',
--     retained_json TEXT,
--     replaces_run_id TEXT REFERENCES training_scenario_run(id),
--     created_at TEXT NOT NULL,
--     updated_at TEXT NOT NULL
--   );
--   INSERT INTO training_scenario_run_old
--     (id, run_seq, scenario_id, scenario_version, track, learners, mode, checkpoint, status, manifest_hash,
--      plan_hash, requested_locale, applied_by, applied_at, removed_by, removed_at, backup_ref, counts_json,
--      retained_json, replaces_run_id, created_at, updated_at)
--     SELECT id, run_seq, scenario_id, scenario_version, track, learners, mode, checkpoint, status, manifest_hash,
--            plan_hash, requested_locale, applied_by, applied_at, removed_by, removed_at, backup_ref, counts_json,
--            retained_json, replaces_run_id, created_at, updated_at
--     FROM training_scenario_run;
--   DROP TABLE training_scenario_run;
--   ALTER TABLE training_scenario_run_old RENAME TO training_scenario_run;
--   CREATE UNIQUE INDEX ux_training_run_active ON training_scenario_run(scenario_id) WHERE status = 'active';
--   CREATE INDEX idx_training_run_status_scenario ON training_scenario_run(status, scenario_id);
--   CREATE INDEX idx_training_run_track_status ON training_scenario_run(track, status);
--   PRAGMA foreign_keys = ON;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-migration backup (automatic, ADR-0014). Post-hook: GET
--   /api/health 200; PRAGMA foreign_key_check returns no rows; row counts of
--   training_scenario_run / training_scenario_owned_row / training_scenario_account
--   match pre-apply; sqlite_master carries training_scenario_run with CHECK
--   learners BETWEEN 1 AND 20, ux_training_run_active (partial active unique),
--   idx_training_run_status_scenario and idx_training_run_track_status; existing
--   run/ledger rows and self/FK references survive the rebuild.
--
-- Design 2026-12-19-training-demo-scenarios-design revision 2026-12-21
-- (ADR-0238): owner raised practice learner capacity from 8 to 20 while
-- keeping showcase fixed at 1. SQLite cannot alter a CHECK in place, so
-- training_scenario_run is rebuilt in the 0224 pattern (foreign_keys OFF,
-- explicit transaction, copy, drop, rename, recreate indexes). Child tables
-- training_scenario_owned_row and training_scenario_account reference
-- training_scenario_run(id); their rows are preserved and PRAGMA
-- foreign_key_check returns no rows.

PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE training_scenario_run_rebuilt (
  id TEXT PRIMARY KEY NOT NULL,
  run_seq INTEGER NOT NULL UNIQUE,
  scenario_id TEXT NOT NULL,
  scenario_version TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('brownfield', 'greenfield')),
  learners INTEGER NOT NULL DEFAULT 1 CHECK (learners BETWEEN 1 AND 20),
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

INSERT INTO training_scenario_run_rebuilt
  (id, run_seq, scenario_id, scenario_version, track, learners, mode, checkpoint, status, manifest_hash,
   plan_hash, requested_locale, applied_by, applied_at, removed_by, removed_at, backup_ref, counts_json,
   retained_json, replaces_run_id, created_at, updated_at)
  SELECT id, run_seq, scenario_id, scenario_version, track, learners, mode, checkpoint, status, manifest_hash,
         plan_hash, requested_locale, applied_by, applied_at, removed_by, removed_at, backup_ref, counts_json,
         retained_json, replaces_run_id, created_at, updated_at
  FROM training_scenario_run;

DROP TABLE training_scenario_run;
ALTER TABLE training_scenario_run_rebuilt RENAME TO training_scenario_run;

CREATE UNIQUE INDEX ux_training_run_active
  ON training_scenario_run(scenario_id) WHERE status = 'active';
CREATE INDEX idx_training_run_status_scenario
  ON training_scenario_run(status, scenario_id);
CREATE INDEX idx_training_run_track_status
  ON training_scenario_run(track, status);

PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys = ON;
