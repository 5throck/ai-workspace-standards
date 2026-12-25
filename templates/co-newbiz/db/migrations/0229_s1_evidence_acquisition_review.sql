-- @notransaction (PRAGMA foreign_keys cannot run inside a transaction, and the
-- market_sizing_analysis rebuild must DROP the parent table while child FKs
-- reference it; design 2026-12-17-s1-default-evidence-acquisition-design §6,
-- following the 0220 table-rebuild pattern.)
-- @version 1.0.0
-- @reversible: true (the analysis table rebuild reproduces every existing row
-- and column; the only status CHECK gain is 'evidence_review_required' and the
-- review columns are additive nullable. Rollback maps the new status to
-- 'failed', drops the review table/index and rebuilds the 0220/0221/0225
-- column set — the official path is pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
-- DROP TABLE IF EXISTS s1_evidence_review;
-- DROP INDEX IF EXISTS idx_s1_evidence_review_state;
-- UPDATE market_sizing_analysis SET status = 'failed' WHERE status = 'evidence_review_required';
-- PRAGMA foreign_keys = OFF;
-- CREATE TABLE market_sizing_analysis_rb (
--   id TEXT PRIMARY KEY,
--   industry_id TEXT NOT NULL REFERENCES md_industry(id),
--   status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'pending', 'data_source_required')),
--   current_step INTEGER NOT NULL DEFAULT 0,
--   methodology_version TEXT NOT NULL DEFAULT '1.1.0',
--   created_by TEXT NOT NULL,
--   created_at TEXT NOT NULL,
--   completed_at TEXT,
--   error_message TEXT,
--   after_analysis_id TEXT REFERENCES market_sizing_analysis(id),
--   linked_relation TEXT CHECK (linked_relation IS NULL OR linked_relation IN ('전방', '전전방', '후방', '후후방')),
--   started_at TEXT,
--   rerun_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (rerun_in_progress IN (0, 1)),
--   unit_basis TEXT CHECK (unit_basis IS NULL OR (length(unit_basis) <= 32 AND unit_basis = lower(unit_basis))),
--   market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
--   country_iso TEXT,
--   market_geography_declared_at TEXT,
--   market_geography_declared_by TEXT,
--   extra_search_queries TEXT,
--   output_locale TEXT REFERENCES md_locale(code)
-- );
-- INSERT INTO market_sizing_analysis_rb
--   (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by, extra_search_queries, output_locale)
--   SELECT id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by, extra_search_queries, output_locale FROM market_sizing_analysis;
-- DROP TABLE market_sizing_analysis;
-- ALTER TABLE market_sizing_analysis_rb RENAME TO market_sizing_analysis;
-- CREATE INDEX IF NOT EXISTS idx_msa_industry ON market_sizing_analysis(industry_id, created_at DESC);
-- CREATE INDEX IF NOT EXISTS idx_msa_queue ON market_sizing_analysis(after_analysis_id, status);
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_msa_one_active ON market_sizing_analysis(industry_id) WHERE status IN ('in_progress', 'pending');
-- CREATE INDEX IF NOT EXISTS idx_msv_analysis ON market_sizing_version(analysis_id, version_no DESC);
-- PRAGMA foreign_keys = ON;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   market_sizing_analysis.status accepts 'evidence_review_required';
--   columns evidence_mode, evidence_mode_reason, evidence_review_state exist;
--   table s1_evidence_review and index idx_s1_evidence_review_state exist;
--   PRAGMA foreign_key_check returns no rows.
--
-- S1 default evidence acquisition (design
-- 2026-12-17-s1-default-evidence-acquisition-design, ADR-0235). Existing
-- stored versions are immutable and are never backfilled or relabelled. The
-- review table persists the pending consolidated review, draft/run links and
-- the base-version-0 base matrix needed to resume a new-analysis review after
-- a process restart. It reuses the existing publisher evidence run/draft
-- tables rather than creating a second evidence store.

PRAGMA foreign_keys = OFF;

CREATE TABLE market_sizing_analysis_rebuilt (
  id TEXT PRIMARY KEY,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'pending', 'data_source_required', 'evidence_review_required')),
  current_step INTEGER NOT NULL DEFAULT 0,
  methodology_version TEXT NOT NULL DEFAULT '1.1.0',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  error_message TEXT,
  after_analysis_id TEXT REFERENCES market_sizing_analysis(id),
  linked_relation TEXT CHECK (linked_relation IS NULL OR linked_relation IN ('전방', '전전방', '후방', '후후방')),
  started_at TEXT,
  rerun_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (rerun_in_progress IN (0, 1)),
  unit_basis TEXT CHECK (unit_basis IS NULL OR (length(unit_basis) <= 32 AND unit_basis = lower(unit_basis))),
  market_geography TEXT CHECK (market_geography IS NULL OR market_geography IN ('domestic', 'global')),
  country_iso TEXT,
  market_geography_declared_at TEXT,
  market_geography_declared_by TEXT,
  extra_search_queries TEXT,
  output_locale TEXT REFERENCES md_locale(code),
  evidence_mode TEXT CHECK (evidence_mode IS NULL OR evidence_mode IN ('standard', 'lightweight')),
  evidence_mode_reason TEXT,
  evidence_review_state TEXT CHECK (evidence_review_state IS NULL OR evidence_review_state IN ('pending', 'approved', 'rejected', 'published', 'cancelled'))
);
INSERT INTO market_sizing_analysis_rebuilt
  (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by, extra_search_queries, output_locale)
  SELECT id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message, after_analysis_id, linked_relation, started_at, rerun_in_progress, unit_basis, market_geography, country_iso, market_geography_declared_at, market_geography_declared_by, extra_search_queries, output_locale
  FROM market_sizing_analysis;
DROP TABLE market_sizing_analysis;
ALTER TABLE market_sizing_analysis_rebuilt RENAME TO market_sizing_analysis;

CREATE INDEX IF NOT EXISTS idx_msa_industry ON market_sizing_analysis(industry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_msa_queue ON market_sizing_analysis(after_analysis_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_msa_one_active
  ON market_sizing_analysis(industry_id) WHERE status IN ('in_progress', 'pending', 'evidence_review_required');
CREATE INDEX IF NOT EXISTS idx_msv_analysis ON market_sizing_version(analysis_id, version_no DESC);

CREATE TABLE s1_evidence_review (
  analysis_id TEXT PRIMARY KEY NOT NULL REFERENCES market_sizing_analysis(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'rejected', 'published', 'cancelled')),
  mode TEXT NOT NULL CHECK (mode IN ('standard', 'lightweight')),
  base_version_no INTEGER NOT NULL CHECK (base_version_no >= 0),
  run_id TEXT REFERENCES s1_publisher_evidence_run(id) ON DELETE SET NULL,
  draft_id TEXT REFERENCES s1_publisher_evidence_draft(id) ON DELETE SET NULL,
  model_digest TEXT,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  published_version_no INTEGER,
  published_version_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_s1_evidence_review_state
  ON s1_evidence_review(state, updated_at DESC);

PRAGMA foreign_keys = ON;
PRAGMA foreign_key_check;
