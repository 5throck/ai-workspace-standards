-- 0231_multilingual_coverage.sql
-- @version 1.0.0
-- @reversible: true (purely additive: one nullable report compose-locale column
-- and seventeen nullable content_locale FK columns on existing tables; no
-- existing row is rewritten, deleted or backfilled. Rollback drops the added
-- columns; the official rollback path remains the pre-migration backup restore,
-- scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   ALTER TABLE gate_decision DROP COLUMN content_locale;
--   ALTER TABLE route_decision DROP COLUMN content_locale;
--   ALTER TABLE greenfield_assessment DROP COLUMN content_locale;
--   ALTER TABLE brownfield_target DROP COLUMN content_locale;
--   ALTER TABLE dd_finding DROP COLUMN content_locale;
--   ALTER TABLE dd_interview DROP COLUMN content_locale;
--   ALTER TABLE project_checklist_item_custom DROP COLUMN content_locale;
--   ALTER TABLE project_checklist_item_state DROP COLUMN content_locale;
--   ALTER TABLE deal_structure_hypothesis DROP COLUMN content_locale;
--   ALTER TABLE ic_review_step_record DROP COLUMN content_locale;
--   ALTER TABLE investment_decision DROP COLUMN content_locale;
--   ALTER TABLE waiver DROP COLUMN content_locale;
--   ALTER TABLE closure_record DROP COLUMN content_locale;
--   ALTER TABLE project_business_goal DROP COLUMN content_locale;
--   ALTER TABLE project_milestone DROP COLUMN content_locale;
--   ALTER TABLE portfolio_entry DROP COLUMN content_locale;
--   ALTER TABLE partner_dd_finding DROP COLUMN content_locale;
--   ALTER TABLE report_snapshot DROP COLUMN locale;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm the eighteen target tables exist and none of the
--   added columns is present; confirm md_locale exists (0225); pre-deploy backup
--   is taken by the deploy pipeline (ADR-0014).
-- Post-hook: GET /api/health 200; PRAGMA table_info(report_snapshot) carries
--   nullable locale; PRAGMA table_info on the seventeen listed tables carries
--   nullable content_locale and no other table does; PRAGMA foreign_key_check
--   returns no rows.
--
-- ADR-0236 (design 2026-12-19-multilingual-coverage §7.1, PR-2).
-- Two additive locale-metadata changes:
--   1. report_snapshot.locale records the compose locale of a saved report
--      (frozen markdown artifact). Old rows stay NULL and read as the source
--      locale (ko) with the legacy language badge.
--   2. content_locale records the authoring locale of class-3 human-entered
--      narrative on the exact seventeen tables enumerated by design §7.1.3:
--      gate_decision, route_decision, greenfield_assessment,
--      brownfield_target, dd_finding, dd_interview,
--      project_checklist_item_custom, project_checklist_item_state,
--      deal_structure_hypothesis, ic_review_step_record,
--      investment_decision, waiver, closure_record, project_business_goal,
--      project_milestone, portfolio_entry, partner_dd_finding.
--      No other table gets content_locale. NULL reads as the registry default
--      locale (ko) with the honest legacy badge.
--
-- Both columns reference md_locale(code), synced from
-- app/web-next/i18n/locales.json (ADR-0230, migration 0225): no CHECK list is
-- added, so adding a language remains data, not schema. No change is made to
-- localized_content, md_locale, or any existing retention registration; the
-- new columns are locale metadata on their parent rows and follow the parent
-- entity's retention/lifecycle. localized_content remains retention-excluded
-- (follows its parent), and report_snapshot is already retention-excluded as
-- frozen report evidence.

ALTER TABLE report_snapshot ADD COLUMN locale TEXT REFERENCES md_locale(code);

ALTER TABLE gate_decision ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE route_decision ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE greenfield_assessment ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE brownfield_target ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE dd_finding ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE dd_interview ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE project_checklist_item_custom ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE project_checklist_item_state ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE deal_structure_hypothesis ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE ic_review_step_record ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE investment_decision ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE waiver ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE closure_record ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE project_business_goal ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE project_milestone ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE portfolio_entry ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
ALTER TABLE partner_dd_finding ADD COLUMN content_locale TEXT REFERENCES md_locale(code);
