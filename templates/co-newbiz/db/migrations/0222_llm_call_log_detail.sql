-- 0222_llm_call_log_detail.sql
-- @version 1.0.0
-- @reversible: true (additive nullable column and one index on an append-only
-- execution ledger; no existing column or row is rewritten or backfilled.
-- Rollback drops the index and the column; in-place rollback loses the stored
-- call detail metadata, and the official rollback path is pre-migration backup
-- restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_llm_call_log_purpose;
--   ALTER TABLE llm_call_log DROP COLUMN detail_json;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   PRAGMA table_info(llm_call_log) carries detail_json;
--   sqlite_master carries index idx_llm_call_log_purpose;
--   PRAGMA foreign_key_check returns no rows.
--
-- S1 search/source acquisition observability (design
-- 2026-12-15-s1-search-source-acquisition-design D-10/D-16/D-17, migration
-- 0222). Additive nullable JSON metadata column for the LLM call ledger:
-- stage, round, role, search_run_id, analysis_id and a human-readable purpose
-- label only. Prompts, responses, raw queries, fetched text, API keys and other
-- secrets must never be written here (application-side sanitizer, <=2,000
-- chars). The purpose index supports /api/flows/runs purpose filter and
-- byPurpose grouping without scanning the whole ledger.

ALTER TABLE llm_call_log ADD COLUMN detail_json TEXT;
CREATE INDEX idx_llm_call_log_purpose ON llm_call_log(purpose, created_at DESC);
