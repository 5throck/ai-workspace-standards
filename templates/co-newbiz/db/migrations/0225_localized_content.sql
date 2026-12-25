-- 0225_localized_content.sql
-- @version 1.0.0
-- @reversible: true (purely additive: two new tables, three partial indexes, one
-- immutability trigger, and two nullable FK columns on existing tables; no existing
-- row is rewritten, deleted or backfilled. Rollback drops the two added columns,
-- the indexes and trigger, then the two tables; the official rollback path remains
-- the pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   ALTER TABLE market_sizing_analysis DROP COLUMN output_locale;
--   ALTER TABLE app_user DROP COLUMN preferred_locale;
--   DROP TRIGGER IF EXISTS trg_localized_content_immutable;
--   DROP INDEX IF EXISTS ix_localized_status;
--   DROP INDEX IF EXISTS ix_localized_entity;
--   DROP INDEX IF EXISTS ux_localized_current;
--   DROP TABLE IF EXISTS localized_content;
--   DROP TABLE IF EXISTS md_locale;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): confirm app_user and market_sizing_analysis exist and
--   neither preferred_locale nor output_locale is present; pre-deploy backup is
--   taken by the deploy pipeline (ADR-0014).
-- Post-hook: GET /api/health 200; sqlite_master carries md_locale,
--   localized_content, ux_localized_current, ix_localized_entity,
--   ix_localized_status, trg_localized_content_immutable; PRAGMA table_info on
--   app_user and market_sizing_analysis carry preferred_locale and output_locale;
--   md_locale carries one active row per entry in app/web-next/i18n/locales.json
--   (db/migrate.ts runs sync-locales.ts after the migration loop);
--   PRAGMA foreign_key_check returns no rows.
--
-- ADR-0230 (design 2026-12-16-llm-output-locale §7.2/§7.4, migration 0225).
-- Storage model for localized narrative: immutable artifacts such as
-- market_sizing_version never change their payload; per-locale narrative lives in
-- the side table localized_content keyed to the immutable entity. Supported
-- locales are rows in md_locale (synced from i18n/locales.json, never a CHECK
-- list), so adding a language is data, not schema. Entity types and ids are
-- polymorphic and carry no FK (the audit_log-target precedent); entity_id is
-- checked by a read-only orphan scan. locale references md_locale(code), and
-- app_user.preferred_locale / market_sizing_analysis.output_locale reference the
-- same table.
--
-- Content is append-only: the trigger below aborts any UPDATE of the identity,
-- content, hash, provenance or creation columns. Only status, superseded_at and
-- superseded_by may change (the supersede/stale lifecycle of §7.6). DELETE is not
-- blocked by this migration because localized_content has no parent FK and follows
-- its parent entity's lifecycle/retention (§7.2); it is registered as excluded in
-- db/lib/retention-registry.ts with no standalone delete path.

CREATE TABLE md_locale (
  code TEXT PRIMARY KEY NOT NULL,                       -- BCP 47, mirrored from i18n/locales.json
  status TEXT NOT NULL CHECK (status IN ('active','preview','retired')),
  synced_at TEXT NOT NULL
);

CREATE TABLE localized_content (
  id TEXT PRIMARY KEY NOT NULL,                         -- ULID
  entity_type TEXT NOT NULL,                            -- e.g. 'market_sizing_version'
  entity_id TEXT NOT NULL,
  field_path TEXT NOT NULL,                             -- RFC 6901 JSON Pointer into the entity payload
  locale TEXT NOT NULL REFERENCES md_locale(code),
  content TEXT NOT NULL,
  is_source INTEGER NOT NULL CHECK (is_source IN (0,1)),
  provenance TEXT NOT NULL CHECK (provenance IN ('generated','machine_translated','human_edited')),
  status TEXT NOT NULL CHECK (status IN ('fresh','stale')),
  source_hash TEXT NOT NULL,                            -- sha256 of the source-locale content this row derives from (= content_hash for a source row)
  content_hash TEXT NOT NULL,
  prompt_key TEXT,                                      -- registry key that produced it (generation or translation)
  llm_call_id TEXT,                                     -- llm_call_log.id when produced by a model
  created_by TEXT NOT NULL,                             -- calling user, or the system actor of a job (agents hold no accounts)
  created_at TEXT NOT NULL,
  superseded_at TEXT,
  superseded_by TEXT REFERENCES localized_content(id)
);

CREATE UNIQUE INDEX ux_localized_current ON localized_content(entity_type, entity_id, field_path, locale) WHERE superseded_at IS NULL;
CREATE INDEX ix_localized_entity ON localized_content(entity_type, entity_id, locale) WHERE superseded_at IS NULL;
CREATE INDEX ix_localized_status ON localized_content(status, locale) WHERE superseded_at IS NULL;

CREATE TRIGGER trg_localized_content_immutable
BEFORE UPDATE ON localized_content
FOR EACH ROW
WHEN NEW.id IS NOT OLD.id
  OR NEW.entity_type IS NOT OLD.entity_type
  OR NEW.entity_id IS NOT OLD.entity_id
  OR NEW.field_path IS NOT OLD.field_path
  OR NEW.locale IS NOT OLD.locale
  OR NEW.content IS NOT OLD.content
  OR NEW.is_source IS NOT OLD.is_source
  OR NEW.provenance IS NOT OLD.provenance
  OR NEW.source_hash IS NOT OLD.source_hash
  OR NEW.content_hash IS NOT OLD.content_hash
  OR NEW.prompt_key IS NOT OLD.prompt_key
  OR NEW.llm_call_id IS NOT OLD.llm_call_id
  OR NEW.created_by IS NOT OLD.created_by
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'localized_content is append-only: only status, superseded_at and superseded_by may change (ADR-0230)');
END;

ALTER TABLE app_user ADD COLUMN preferred_locale TEXT REFERENCES md_locale(code);
ALTER TABLE market_sizing_analysis ADD COLUMN output_locale TEXT REFERENCES md_locale(code);
