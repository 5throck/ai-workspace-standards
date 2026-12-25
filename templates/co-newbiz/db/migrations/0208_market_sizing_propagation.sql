-- 0208_market_sizing_propagation.sql
-- @reversible: true (additive only — one new table and four indexes; no existing
-- table, column or row is touched. Rollback drops the indexes and the table; the
-- only loss is open/in-flight notifications, which the next correction rebuilds.
-- Rollback mechanism of record: pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_msp_one_open_per_root;
--   DROP INDEX IF EXISTS idx_msp_root;
--   DROP INDEX IF EXISTS idx_msp_industry_state;
--   DROP INDEX IF EXISTS idx_msp_analysis_state;
--   DROP TABLE IF EXISTS market_sizing_propagation;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table market_sizing_propagation and index
--   idx_msp_one_open_per_root; PRAGMA foreign_key_check returns no rows.
--
-- Value-chain propagation items (design 2026-12-12-s1-consistency-design §6.3,
-- decision 5 slice 1 items ①–④). One row = "industry B should look at its own
-- numbers because industry A's numbers changed".
--
--   - A's correction NEVER rewrites B's stored version. The row is the notice;
--     the update starts from a person (POST /rerun with propagation_item_id or
--     the dismiss action). No row of this table changes any stored matrix.
--   - `relation` is the relation of the ORIGIN (root_industry_id) seen from the
--     receiving industry's side, in the proxy_link taxonomy (migration 0093):
--     전방/전전방 = the origin is this industry's customer (the origin's numbers
--     feed this industry's prompt context → state action needed);
--     후방/후후방 = the origin is this industry's supplier (no number flows —
--     informational only). `depth` is the distance from the origin, and the
--     CHECK below keeps the two consistent (a 1-hop label is depth 1).
--   - `root_change_id` is the version id that started the chain (the correction /
--     seed / re-analysis version of the origin industry). Items created later by
--     a neighbour's own re-analysis inherit the SAME root id, so the whole chain
--     of one origin change is traceable as a group.
--   - `summary_json` carries the design's three before→after values (anchor
--     total, bottom-up CAGR, cell-weighted mean CAGR) so the receiving owner can
--     read what moved without opening the origin's report.
--   - State machine: open → (rerun_started → done) | dismissed. A failed
--     re-analysis leaves the row at rerun_started and records last_error
--     (design decision 2's stop path); it is not silently reopened.
--   - Duplicate prevention is STRUCTURAL: the partial unique index below allows
--     at most one OPEN (open | rerun_started) item per (industry, root). A second
--     correction of the same origin creates a new root id and is therefore a new,
--     legitimate item (design §6.3 "원점이 다르면 항목 둘 다 정당").
CREATE TABLE market_sizing_propagation (
  id TEXT PRIMARY KEY NOT NULL,
  industry_id TEXT NOT NULL REFERENCES md_industry(id),
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  root_change_id TEXT NOT NULL,
  root_industry_id TEXT NOT NULL REFERENCES md_industry(id),
  relation TEXT NOT NULL CHECK (relation IN ('전방', '전전방', '후방', '후후방')),
  depth INTEGER NOT NULL CHECK (depth IN (1, 2)),
  summary_json TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'rerun_started', 'done', 'dismissed')),
  dismissed_by TEXT,
  dismissed_reason TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  settled_at TEXT,
  -- Depth and relation label cannot disagree (전방/후방 = 1 hop, 전전방/후후방 = 2).
  CHECK (
    (depth = 1 AND relation IN ('전방', '후방'))
    OR (depth = 2 AND relation IN ('전전방', '후후방'))
  ),
  -- A dismissal is "사유 있는 무시" — the reason and the actor are not optional.
  CHECK (state <> 'dismissed' OR (dismissed_by IS NOT NULL AND dismissed_reason IS NOT NULL)),
  -- Settled states carry the moment they settled (done or dismissed).
  CHECK (state IN ('open', 'rerun_started') OR settled_at IS NOT NULL)
);

-- The list screen reads one row per analysis and groups by state.
CREATE INDEX idx_msp_analysis_state ON market_sizing_propagation(analysis_id, state);
-- The report panel and the chain walk read an industry's live items.
CREATE INDEX idx_msp_industry_state ON market_sizing_propagation(industry_id, state);
-- Chain bookkeeping (which items belong to one origin change).
CREATE INDEX idx_msp_root ON market_sizing_propagation(root_industry_id, root_change_id);
-- Exactly one live item per (industry, root) — the duplicate rule, enforced by
-- the database rather than by the writer's memory.
CREATE UNIQUE INDEX idx_msp_one_open_per_root
  ON market_sizing_propagation(industry_id, root_change_id)
  WHERE state IN ('open', 'rerun_started');
