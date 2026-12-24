-- 0206_value_chain_link_supersede.sql
-- @version 1.0.0
-- @reversible: conditional (additive: five nullable columns, one index swap, one trigger; no row is deleted,
-- merged or backfilled, and every existing row stays live). The in-place rollback below is valid ONLY while no
-- row has been superseded or retired; its named guard aborts otherwise. Once a revision or retirement exists,
-- rollback is a pre-deploy backup restore with user approval (scripts/co-newbiz/restore.ts, ADR-0014); code-only
-- rollback is NOT safe after that point, because pre-0206 code reads every row and would double-count an edge.
-- assessed_by values written after this migration are dropped by the rollback; the author of each link is
-- still recorded in audit_log (value_chain_link_create).
-- ROLLBACK-SQL-BEGIN
--   CREATE TEMP TABLE _vcl_supersede_rollback_guard (ok INTEGER NOT NULL CONSTRAINT vcl_rollback_requires_no_superseded_rows CHECK (ok = 1));
--   INSERT INTO _vcl_supersede_rollback_guard SELECT CASE WHEN EXISTS (SELECT 1 FROM value_chain_link WHERE superseded_by IS NOT NULL OR superseded_at IS NOT NULL) THEN 0 ELSE 1 END;
--   DROP TABLE _vcl_supersede_rollback_guard;
--   DROP TRIGGER IF EXISTS value_chain_link_append_only;
--   DROP INDEX IF EXISTS ux_value_chain_link_edge_live;
--   CREATE UNIQUE INDEX ux_value_chain_link_edge ON value_chain_link(project_id, from_industry_id, to_industry_id);
--   ALTER TABLE value_chain_link DROP COLUMN assessed_by;
--   ALTER TABLE value_chain_link DROP COLUMN supersede_reason;
--   ALTER TABLE value_chain_link DROP COLUMN superseded_actor;
--   ALTER TABLE value_chain_link DROP COLUMN superseded_at;
--   ALTER TABLE value_chain_link DROP COLUMN superseded_by;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm ux_value_chain_link_edge exists (0204 applied) and record
--   SELECT COUNT(*) FROM value_chain_link WHERE superseded_by IS NOT NULL   (no such column before 0206: count is 0)
--   so the release engineer knows which rollback is open. Pre-deploy backup is taken by the deploy pipeline.
-- If two rows already share an edge, the guard below aborts this migration (transaction rolled back, nothing
-- changed, this file and every later migration stay pending), exactly as 0204 does.
-- Post-hook: GET /api/health 200; sqlite_master has ux_value_chain_link_edge_live and value_chain_link_append_only
--   and no longer has ux_value_chain_link_edge.
--
-- ADR-0210 (design 2026-12-09-value-chain-link-supersede-design 3.1-3.3): a judged link is revised or retired by
-- supersede, never by an in-place update or a delete.
--   superseded_by    NULL = live. Successor id = revised. Own id = retired without successor (ADR-0056 signature).
--                    A successor is born with its own id here (non-live) and goes live after the predecessor is
--                    superseded, the three-step order the partial live index forces.
--   superseded_at    ISO-8601 moment the row stopped being live (ADR-0002 text timestamps).
--   superseded_actor user id that revised or retired the row.
--   supersede_reason why (the API requires it non-empty).
--   assessed_by      user id that recorded the row (NULL for legacy rows; the repository always fills it).
-- Reader contract (same words as ADR-0054): live = superseded_by IS NULL.
-- The unique edge key of ADR-0209 (project, from, to; direction is not part of it, ADR-0209 open question 1
-- closed) becomes a partial live index, so superseded or retired rows never block a new live row on the edge.

CREATE TEMP TABLE _vcl_supersede_precheck (
  ok INTEGER NOT NULL CONSTRAINT vcl_live_duplicate_edges_must_be_zero CHECK (ok = 1)
);
INSERT INTO _vcl_supersede_precheck
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM value_chain_link
    GROUP BY project_id, from_industry_id, to_industry_id
    HAVING COUNT(*) > 1
  ) THEN 0 ELSE 1 END;
DROP TABLE _vcl_supersede_precheck;

ALTER TABLE value_chain_link ADD COLUMN superseded_by TEXT REFERENCES value_chain_link(id);
ALTER TABLE value_chain_link ADD COLUMN superseded_at TEXT;
ALTER TABLE value_chain_link ADD COLUMN superseded_actor TEXT;
ALTER TABLE value_chain_link ADD COLUMN supersede_reason TEXT;
ALTER TABLE value_chain_link ADD COLUMN assessed_by TEXT;

DROP INDEX IF EXISTS ux_value_chain_link_edge;
CREATE UNIQUE INDEX ux_value_chain_link_edge_live ON value_chain_link(project_id, from_industry_id, to_industry_id) WHERE superseded_by IS NULL;

-- Append-only (ADR-0210 decision 3): value columns never change after insert, and a row whose superseded_at is
-- set (superseded or retired) is frozen. The only legal updates are the lifecycle transitions of a live or
-- born-non-live row: predecessor -> superseded_by/at/actor/reason set; successor -> superseded_by own id to NULL;
-- retire -> superseded_by = own id with at/actor/reason set.
CREATE TRIGGER value_chain_link_append_only
BEFORE UPDATE ON value_chain_link
FOR EACH ROW
WHEN OLD.superseded_at IS NOT NULL
  OR NEW.id IS NOT OLD.id
  OR NEW.project_id IS NOT OLD.project_id
  OR NEW.from_industry_id IS NOT OLD.from_industry_id
  OR NEW.to_industry_id IS NOT OLD.to_industry_id
  OR NEW.direction IS NOT OLD.direction
  OR NEW.elasticity IS NOT OLD.elasticity
  OR NEW.lag_months IS NOT OLD.lag_months
  OR NEW.correlation IS NOT OLD.correlation
  OR NEW.r2 IS NOT OLD.r2
  OR NEW.pass_through_rate IS NOT OLD.pass_through_rate
  OR NEW.pass_through_lag_months IS NOT OLD.pass_through_lag_months
  OR NEW.concentration_hhi IS NOT OLD.concentration_hhi
  OR NEW.switching_cost_grade IS NOT OLD.switching_cost_grade
  OR NEW.substitution_threat IS NOT OLD.substitution_threat
  OR NEW.evidence_ref IS NOT OLD.evidence_ref
  OR NEW.assessed_at IS NOT OLD.assessed_at
  OR NEW.assessed_by IS NOT OLD.assessed_by
BEGIN
  SELECT RAISE(ABORT, 'value_chain_link_append_only: value columns are immutable and a superseded or retired row is frozen');
END;
