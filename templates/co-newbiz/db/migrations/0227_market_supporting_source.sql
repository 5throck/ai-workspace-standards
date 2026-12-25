-- @version 1.0.0
-- @reversible: false (a down migration would discard supporting evidence)
-- ADR-0231: Supporting sources are stored independently of calibration references.

CREATE TABLE IF NOT EXISTS market_supporting_source (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id) ON DELETE CASCADE,
  analysis_version_id TEXT REFERENCES market_sizing_version(id) ON DELETE CASCADE,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  fingerprint TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (industry_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_market_supporting_source_industry_created
  ON market_supporting_source(industry_id, created_at, id);
