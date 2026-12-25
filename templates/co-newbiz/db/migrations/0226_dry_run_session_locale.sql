-- 0226_dry_run_session_locale.sql
-- @version 1.0.0
-- @reversible: true (three additive columns on dry_run_session — one NOT NULL
-- default and two nullable; no existing row is rewritten, deleted or backfilled.
-- Rollback drops the three columns; the official rollback path remains the
-- pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   ALTER TABLE dry_run_session DROP COLUMN compare_locale;
--   ALTER TABLE dry_run_session DROP COLUMN override_template;
--   ALTER TABLE dry_run_session DROP COLUMN output_locale;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm dry_run_session exists and neither output_locale,
--   override_template nor compare_locale is present; pre-deploy backup is taken
--   by the deploy pipeline (ADR-0014).
-- Post-hook: GET /api/health 200; PRAGMA table_info(dry_run_session) carries
--   output_locale (NOT NULL DEFAULT 'ko'), override_template and compare_locale;
--   existing rows read output_locale='ko'; PRAGMA foreign_key_check returns no rows.
--
-- ADR-0230 (design 2026-12-16-llm-output-locale §10, §4.2):
-- Flow Console dry-run sessions need a chosen output locale, a template override
-- for user_template variants, and a second locale for the ko-vs-en compare mode.
-- Locales are validated in the application against i18n/locales.json (active or
-- preview), not by a CHECK list, so adding a language needs no schema change.
-- Dry-run outputs stay ephemeral session results: no localized_content rows are
-- written by dry-run execution.

ALTER TABLE dry_run_session ADD COLUMN output_locale TEXT NOT NULL DEFAULT 'ko';
ALTER TABLE dry_run_session ADD COLUMN override_template TEXT;
ALTER TABLE dry_run_session ADD COLUMN compare_locale TEXT;
