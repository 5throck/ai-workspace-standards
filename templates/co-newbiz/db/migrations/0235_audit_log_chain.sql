-- 0235_audit_log_chain.sql
-- @version 1.0.0
-- @reversible: true (purely additive: three nullable chain columns, one unique
-- partial index and one singleton head table on audit_log; no existing row is
-- updated, deleted or backfilled. Rollback drops the two head-table triggers,
-- the head table, the index and the three columns in reverse order. This is a
-- schema-only rollback; chain fields written after migration are lost, and the
-- official rollback path remains the pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP TRIGGER IF EXISTS audit_log_chain_head_singleton;
--   DROP TRIGGER IF EXISTS audit_log_chain_head_no_delete;
--   DROP TABLE IF EXISTS audit_log_chain_head;
--   DROP INDEX IF EXISTS idx_audit_log_chain_seq;
--   ALTER TABLE audit_log DROP COLUMN row_hash;
--   ALTER TABLE audit_log DROP COLUMN prev_hash;
--   ALTER TABLE audit_log DROP COLUMN chain_seq;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm audit_log exists and carries id, actor_user_id,
--   action, target, created_at (and the five origin columns from 0234); take
--   the standard pre-migration backup (ADR-0014).
-- Post-hook: GET /api/health 200; sqlite_master carries audit_log with the
--   three new columns, idx_audit_log_chain_seq and audit_log_chain_head seeded
--   with (last_seq=0, last_hash='GENESIS', legacy_prefix_rows=COUNT(*));
--   audit_log_no_delete and audit_log_no_update triggers remain present;
--   PRAGMA foreign_key_check returns no rows.
--
-- Design 2026-12-22-audit-followups-design §4.1 and ADR-0240: tamper-evident
-- audit_log hash chain. Chain columns stay NULL on every pre-0235 row; the
-- legacy prefix count is recorded on the singleton head row.

ALTER TABLE audit_log ADD COLUMN chain_seq INTEGER;
ALTER TABLE audit_log ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN row_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_log_chain_seq
  ON audit_log(chain_seq) WHERE chain_seq IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_log_chain_head (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_seq INTEGER NOT NULL CHECK (last_seq >= 0),
  last_hash TEXT NOT NULL,
  legacy_prefix_rows INTEGER NOT NULL CHECK (legacy_prefix_rows >= 0),
  updated_at TEXT
);

INSERT INTO audit_log_chain_head (id, last_seq, last_hash, legacy_prefix_rows, updated_at)
VALUES (1, 0, 'GENESIS', (SELECT COUNT(*) FROM audit_log), NULL);

CREATE TRIGGER IF NOT EXISTS audit_log_chain_head_no_delete
BEFORE DELETE ON audit_log_chain_head
BEGIN
  SELECT RAISE(ABORT, 'audit_log_chain_head is not deletable');
END;

CREATE TRIGGER IF NOT EXISTS audit_log_chain_head_singleton
BEFORE INSERT ON audit_log_chain_head
WHEN EXISTS (SELECT 1 FROM audit_log_chain_head WHERE id = 1)
BEGIN
  SELECT RAISE(ABORT, 'audit_log_chain_head is a singleton');
END;
