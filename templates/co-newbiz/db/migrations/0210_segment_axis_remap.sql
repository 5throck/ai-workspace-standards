-- 0210_segment_axis_remap.sql
-- @version 1.0.0
-- @reversible: true (purely additive — one new table and two indexes; no existing table,
-- column or row is touched. Rollback drops the indexes and the table; the only loss is the
-- record of who carried which stored segment reference from which axis to which — the
-- references themselves and every stored matrix version are untouched, and a later remap
-- of the same axis pair is still allowed. Rollback mechanism of record: pre-migration
-- backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP INDEX IF EXISTS idx_segment_axis_remap_to_version;
--   DROP INDEX IF EXISTS idx_segment_axis_remap_analysis;
--   DROP TABLE IF EXISTS segment_axis_remap;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table segment_axis_remap and both indexes;
--   PRAGMA foreign_key_check returns no rows.
--
-- Segment-axis remap record (design 2026-12-12-s1-consistency §6.4 "세그먼트 변경의
-- 종류별 대응", §6.8 delayed item ⑥ — "세그먼트 축 변경 도구(옛→새 사상을 사람이
-- 입력)"). One row = one person's stated mapping from one version's axis to another's,
-- and the record of exactly which stored references moved because of it.
--
-- Boundaries this schema keeps:
--   - The mapping is a PERSON's statement. Nothing derives it: an automatic mapping over
--     a split or a merge would quietly leave wrong numbers (design §6.4). This row is the
--     evidence of who said which old code becomes which new code, and when.
--   - No matrix is touched. `market_sizing_version.payload` (and its cell keys, mix,
--     cagrBase, bandOverrides) belongs to its version; the axis changes only through a
--     re-analysis or `seed`. `changes_json` records references — target scope codes and
--     entry-market segment tags — never cells.
--   - `unmapped_policy` records what happened to old codes the person did not map:
--     `none` = there were none, `drop` = the person explicitly accepted them as dropped.
--     A silent drop has no representation here on purpose.
--   - Frozen JSON columns (`opportunity.target_scope_json`,
--     `opportunity.entry_market_derivation_json`, ADR-0181 conditional freeze) are never
--     rewritten: a remap refuses while such a reference is stale (the person saves that
--     screen once, through the #1149 gate) instead of writing a column frozen by the
--     migration contract.
CREATE TABLE segment_axis_remap (
  id TEXT PRIMARY KEY NOT NULL,
  analysis_id TEXT NOT NULL REFERENCES market_sizing_analysis(id),
  from_version_id TEXT NOT NULL REFERENCES market_sizing_version(id),
  from_version_no INTEGER NOT NULL,
  to_version_id TEXT NOT NULL REFERENCES market_sizing_version(id),
  to_version_no INTEGER NOT NULL,
  -- [{from, to}, …] — the person's mapping, verbatim.
  mapping_json TEXT NOT NULL CHECK (json_valid(mapping_json) = 1),
  -- old codes with no mapping (the dropped list when unmapped_policy = 'drop').
  unmapped_json TEXT NOT NULL CHECK (json_valid(unmapped_json) = 1),
  unmapped_policy TEXT NOT NULL CHECK (unmapped_policy IN ('none', 'drop')),
  -- [{opportunity_id, field, position, from, to, action}, …] — what moved, per row.
  changes_json TEXT NOT NULL CHECK (json_valid(changes_json) = 1),
  affected_opportunities INTEGER NOT NULL CHECK (affected_opportunities >= 0),
  applied_by TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE INDEX idx_segment_axis_remap_analysis ON segment_axis_remap (analysis_id, applied_at);
CREATE INDEX idx_segment_axis_remap_to_version ON segment_axis_remap (to_version_id, applied_at);
