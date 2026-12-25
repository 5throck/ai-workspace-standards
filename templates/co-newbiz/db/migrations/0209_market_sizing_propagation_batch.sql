-- 0209_market_sizing_propagation_batch.sql
-- @version 1.0.0
-- @reversible: true (purely additive — two new tables and four indexes; no existing table,
-- column or row is touched. Rollback drops the indexes and the tables; the only loss is the
-- record of which batch submitted which job — the jobs themselves, the propagation items and
-- every stored matrix version are untouched, and the next batch simply re-creates the grouping.
-- Rollback mechanism of record: pre-migration backup restore, scripts/co-newbiz/restore.ts,
-- ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_mspb_created;
--   DROP INDEX IF EXISTS idx_mspbi_analysis;
--   DROP INDEX IF EXISTS idx_mspbi_job;
--   DROP INDEX IF EXISTS idx_mspbi_batch_analysis;
--   DROP TABLE IF EXISTS market_sizing_propagation_batch_item;
--   DROP TABLE IF EXISTS market_sizing_propagation_batch;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200; sqlite_master
--   carries both tables; PRAGMA foreign_key_check returns no rows.
--
-- Batch reflection submission (design 2026-12-12-s1-consistency §6.6 "병렬 처리",
-- §6.8 delayed items ①–④). One batch = one person action ("select these open 반영 필요
-- notices and reflect them together"); the batch is a first-class record so the status
-- screen can show per-industry progress instead of a list of orphan job ids.
--
-- Boundaries this schema keeps (design §6.3, §6.6):
--   - The work unit is ONE industry (one `market_sizing_analysis`) = ONE
--     `execution_job` of kind `market-sizing.rerun`. A batch therefore holds one row per
--     analysis, never one job per propagation item.
--   - The batch never stores job state. `execution_job.status` remains the single source
--     for 대기/진행/완료/실패; `market_sizing_propagation_batch_item.job_id` is the join
--     key, so a job retried, cancelled or reclaimed by the layer is reflected without a
--     second copy of the state going stale.
--   - A batch never creates a version and never transitions an item by itself: item
--     transitions (`open → rerun_started`) happen in the submitting request inside the
--     same transaction as the batch row, and the save transaction of each industry's
--     re-analysis closes its own items (`sizing-propagation.ts`
--     `completeAndChainPropagation`). The batch is bookkeeping, not a writer of numbers.
--   - `item_ids_json` records which notices each row serves, so the status screen can show
--     the notice (and its `last_error`) next to the industry even when the notice is later
--     dismissed or closed.
--
-- Caps (§6.8 ③) are stored ON the batch row rather than recomputed at read time: what the
-- submitting request was allowed to spend is part of the record a reviewer reads later.
CREATE TABLE market_sizing_propagation_batch (
  id TEXT PRIMARY KEY NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  -- One row per industry: the design's work unit.
  industry_count INTEGER NOT NULL CHECK (industry_count >= 1),
  -- How many notices the batch serves (>= industry_count: one industry may hold several).
  item_count INTEGER NOT NULL CHECK (item_count >= 1),
  -- Worst-case LLM calls this batch may spend = industries x attempts x calls per run.
  -- Stored so the status screen states the ceiling the cap check used.
  estimated_llm_calls INTEGER NOT NULL CHECK (estimated_llm_calls >= 1),
  cost_cap_llm_calls INTEGER NOT NULL CHECK (cost_cap_llm_calls >= 1)
);

CREATE INDEX idx_mspb_created ON market_sizing_propagation_batch(created_at DESC);

CREATE TABLE market_sizing_propagation_batch_item (
  id TEXT PRIMARY KEY NOT NULL,
  batch_id TEXT NOT NULL REFERENCES market_sizing_propagation_batch(id),
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  -- The submitted (or reused) `execution_job.id`. Deliberately NOT a foreign key: the
  -- layer owns job lifecycle and a batch row must outlive nothing but the job row.
  job_id TEXT NOT NULL,
  item_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- One row per (batch, industry) — the work unit is the industry, so a second row for the
-- same analysis in one batch would be two concurrent re-analyses of one industry.
CREATE UNIQUE INDEX idx_mspbi_batch_analysis
  ON market_sizing_propagation_batch_item(batch_id, analysis_id);
CREATE INDEX idx_mspbi_job ON market_sizing_propagation_batch_item(job_id);
-- The report panel asks "the latest batch this analysis took part in".
CREATE INDEX idx_mspbi_analysis ON market_sizing_propagation_batch_item(analysis_id, created_at DESC);
