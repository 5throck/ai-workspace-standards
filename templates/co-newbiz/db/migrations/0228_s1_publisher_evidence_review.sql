-- @version 1.0.0
-- @reversible: false (dropping the tables would delete recorded evidence and decisions)
-- ADR-0233: publisher evidence and human review are independent of S1 versions.

CREATE TABLE s1_publisher_evidence_run (
  id TEXT PRIMARY KEY NOT NULL,
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id) ON DELETE CASCADE,
  base_version_no INTEGER NOT NULL CHECK (base_version_no >= 0),
  evidence_digest TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (analysis_id, base_version_no, evidence_digest)
);

CREATE INDEX idx_s1_publisher_evidence_run_analysis
  ON s1_publisher_evidence_run(analysis_id, created_at DESC, id DESC);

CREATE TABLE s1_publisher_evidence_draft (
  id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL REFERENCES s1_publisher_evidence_run(id) ON DELETE CASCADE,
  model_digest TEXT NOT NULL,
  model TEXT NOT NULL CHECK (json_valid(model)),
  preview TEXT NOT NULL CHECK (json_valid(preview)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decision TEXT CHECK (decision IN ('approved', 'rejected')),
  decision_by TEXT,
  decision_at TEXT,
  decision_reason TEXT,
  UNIQUE (run_id, model_digest),
  CHECK ((decision IS NULL AND decision_by IS NULL AND decision_at IS NULL AND decision_reason IS NULL)
    OR (decision IS NOT NULL AND decision_by IS NOT NULL AND decision_at IS NOT NULL AND decision_reason IS NOT NULL))
);
