// @version 1.0.0
/**
 * Migration 0225 — locale registry and localized narrative storage (ADR-0230,
 * design 2026-12-16-llm-output-locale §7.2/§7.4). Proves the reversible
 * header/rollback SQL, the two tables/columns/CHECKs/indexes/trigger, the
 * partial unique current-row index, the immutability trigger, FK constraints on
 * all locale references and superseded_by, the runMigrations + sync-locales
 * integration (md_locale equals locales.json), and the retention-registry entry.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb, resetDb } from "../../db/client.ts";
import { runMigrations, splitSqlStatements } from "../../db/migrate.ts";
import { loadLocaleRegistryEntryList } from "../../scripts/co-newbiz/sync-locales.ts";
import {
  RETENTION_ELIGIBLE_TABLES,
  RETENTION_EXCLUDED_TABLES,
  validateRetentionPolicy,
} from "../../db/lib/retention-registry.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const FILE = "0225_localized_content.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");
const NOW = "2026-12-16T00:00:00.000Z";

const runSql = (db: Database, sql: string) => {
  for (const statement of splitSqlStatements(sql)) db.run(statement);
};

const rollbackSql = (): string => {
  const start = SQL.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = SQL.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return SQL.slice(start, end)
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^--\s?/, ""))
    .join("\n");
};

const columns = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

const hasTable = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const hasIndex = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name);
const hasTrigger = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?").get(name);

/** Minimal base database carrying only the two tables migration 0225 ALTERs. */
function baseDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
  db.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
  return db;
}

function migratedDb(): Database {
  const db = baseDb();
  runSql(db, SQL);
  return db;
}

function seedLocales(db: Database): void {
  db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ko', 'active', ?), ('en', 'active', ?)", [NOW, NOW]);
}

interface LocalizedRowOverrides {
  id?: string;
  entity_type?: string;
  entity_id?: string;
  field_path?: string;
  locale?: string;
  content?: string;
  is_source?: number;
  provenance?: string;
  status?: string;
  source_hash?: string;
  content_hash?: string;
  prompt_key?: string | null;
  llm_call_id?: string | null;
  created_by?: string;
  created_at?: string;
  superseded_at?: string | null;
  superseded_by?: string | null;
}

function insertLocalized(db: Database, overrides: LocalizedRowOverrides = {}): void {
  const row = {
    id: "01LOCAL0000000000000000001",
    entity_type: "market_sizing_version",
    entity_id: "v1",
    field_path: "/marketDefinition/narrative",
    locale: "ko",
    content: "source narrative",
    is_source: 1,
    provenance: "generated",
    status: "fresh",
    source_hash: "sha-source",
    content_hash: "sha-source",
    prompt_key: null as string | null,
    llm_call_id: null as string | null,
    created_by: "user:test",
    created_at: NOW,
    superseded_at: null as string | null,
    superseded_by: null as string | null,
    ...overrides,
  };
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      row.id,
      row.entity_type,
      row.entity_id,
      row.field_path,
      row.locale,
      row.content,
      row.is_source,
      row.provenance,
      row.status,
      row.source_hash,
      row.content_hash,
      row.prompt_key,
      row.llm_call_id,
      row.created_by,
      row.created_at,
      row.superseded_at,
      row.superseded_by,
    ],
  );
}

describe("migration 0225 metadata (ADR-0014)", () => {
  test("reversible tag, rollback block, pre/post hooks, deterministic timestamp (no wall clock)", () => {
    expect(SQL).toContain("-- 0225_localized_content.sql");
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("Pre-hook");
    expect(SQL).toContain("Post-hook");
    expect(SQL).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
  });

  test("rollback SQL drops both added columns, the trigger/indexes and both tables in FK-safe order", () => {
    const rollback = rollbackSql();
    expect(rollback).toContain("ALTER TABLE market_sizing_analysis DROP COLUMN output_locale");
    expect(rollback).toContain("ALTER TABLE app_user DROP COLUMN preferred_locale");
    expect(rollback).toContain("DROP TRIGGER IF EXISTS trg_localized_content_immutable");
    expect(rollback).toContain("DROP INDEX IF EXISTS ux_localized_current");
    expect(rollback).toContain("DROP INDEX IF EXISTS ix_localized_entity");
    expect(rollback).toContain("DROP INDEX IF EXISTS ix_localized_status");
    expect(rollback).toContain("DROP TABLE IF EXISTS localized_content");
    expect(rollback).toContain("DROP TABLE IF EXISTS md_locale");
    expect(rollback.indexOf("DROP TABLE IF EXISTS localized_content")).toBeLessThan(
      rollback.indexOf("DROP TABLE IF EXISTS md_locale"),
    );
  });

  test("rollback executes cleanly and leaves the base tables and rows intact", () => {
    const db = migratedDb();
    seedLocales(db);
    db.run("INSERT INTO app_user (id, user_id) VALUES ('u1', 'alice')");
    db.run("UPDATE app_user SET preferred_locale = 'ko' WHERE id = 'u1'");
    db.run("INSERT INTO market_sizing_analysis (id) VALUES ('a1')");
    db.run("UPDATE market_sizing_analysis SET output_locale = 'en' WHERE id = 'a1'");
    insertLocalized(db);

    runSql(db, rollbackSql());

    expect(hasTable(db, "md_locale")).toBe(false);
    expect(hasTable(db, "localized_content")).toBe(false);
    expect(hasIndex(db, "ux_localized_current")).toBe(false);
    expect(hasIndex(db, "ix_localized_entity")).toBe(false);
    expect(hasIndex(db, "ix_localized_status")).toBe(false);
    expect(hasTrigger(db, "trg_localized_content_immutable")).toBe(false);
    expect(columns(db, "app_user")).toEqual(["id", "user_id"]);
    expect(columns(db, "market_sizing_analysis")).toEqual(["id"]);
    expect(db.query("SELECT COUNT(*) AS c FROM app_user").get()).toEqual({ c: 1 });
    expect(db.query("SELECT COUNT(*) AS c FROM market_sizing_analysis").get()).toEqual({ c: 1 });
  });
});

describe("migration 0225 schema", () => {
  test("creates md_locale and localized_content with the exact design §7.2 columns", () => {
    const db = migratedDb();
    expect(hasTable(db, "md_locale")).toBe(true);
    expect(hasTable(db, "localized_content")).toBe(true);
    expect(columns(db, "md_locale")).toEqual(["code", "status", "synced_at"]);
    expect(columns(db, "localized_content")).toEqual([
      "id",
      "entity_type",
      "entity_id",
      "field_path",
      "locale",
      "content",
      "is_source",
      "provenance",
      "status",
      "source_hash",
      "content_hash",
      "prompt_key",
      "llm_call_id",
      "created_by",
      "created_at",
      "superseded_at",
      "superseded_by",
    ]);
    expect(columns(db, "app_user")).toContain("preferred_locale");
    expect(columns(db, "market_sizing_analysis")).toContain("output_locale");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("creates the three named partial indexes on superseded_at IS NULL", () => {
    const db = migratedDb();
    for (const name of ["ux_localized_current", "ix_localized_entity", "ix_localized_status"]) {
      expect(hasIndex(db, name)).toBe(true);
      const row = db.query("SELECT sql FROM sqlite_master WHERE type='index' AND name=?").get(name) as {
        sql: string;
      };
      expect(row.sql).toContain("WHERE superseded_at IS NULL");
    }
    const uniqueSql = (
      db.query("SELECT sql FROM sqlite_master WHERE type='index' AND name='ux_localized_current'").get() as {
        sql: string;
      }
    ).sql;
    expect(uniqueSql).toMatch(/CREATE UNIQUE INDEX ux_localized_current/);
    expect(uniqueSql).toContain("entity_type, entity_id, field_path, locale");
  });

  test("CHECK constraints reject invalid md_locale status and localized_content enums", () => {
    const db = migratedDb();
    expect(() => db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ja', 'draft', ?)", [NOW])).toThrow(
      /CHECK/i,
    );
    seedLocales(db);
    expect(() => insertLocalized(db, { is_source: 2 })).toThrow(/CHECK/i);
    expect(() => insertLocalized(db, { provenance: "model" })).toThrow(/CHECK/i);
    expect(() => insertLocalized(db, { status: "done" })).toThrow(/CHECK/i);
  });

  test("declares FK references for locale, superseded_by and the two added columns", () => {
    const db = migratedDb();
    const fks = (table: string) =>
      db.query(`PRAGMA foreign_key_list(${table})`).all() as Array<{
        from: string;
        table: string;
        to: string;
        on_update: string;
        on_delete: string;
      }>;
    expect(fks("localized_content")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "locale", table: "md_locale", to: "code" }),
        expect.objectContaining({ from: "superseded_by", table: "localized_content", to: "id" }),
      ]),
    );
    expect(fks("app_user")).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: "preferred_locale", table: "md_locale", to: "code" })]),
    );
    expect(fks("market_sizing_analysis")).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: "output_locale", table: "md_locale", to: "code" })]),
    );
  });
});

describe("migration 0225 foreign keys", () => {
  test("localized_content.locale must reference md_locale(code)", () => {
    const db = migratedDb();
    seedLocales(db);
    expect(() => insertLocalized(db, { locale: "ja" })).toThrow(/FOREIGN KEY/i);
    expect(() => insertLocalized(db, { locale: "ko" })).not.toThrow();
  });

  test("app_user.preferred_locale and market_sizing_analysis.output_locale reference md_locale(code)", () => {
    const db = migratedDb();
    seedLocales(db);
    expect(() => db.run("INSERT INTO app_user (id, user_id, preferred_locale) VALUES ('u1', 'alice', 'ja')")).toThrow(
      /FOREIGN KEY/i,
    );
    expect(() =>
      db.run("INSERT INTO app_user (id, user_id, preferred_locale) VALUES ('u2', 'bob', 'en')"),
    ).not.toThrow();
    expect(() => db.run("INSERT INTO market_sizing_analysis (id, output_locale) VALUES ('a1', 'ja')")).toThrow(
      /FOREIGN KEY/i,
    );
    expect(() => db.run("INSERT INTO market_sizing_analysis (id, output_locale) VALUES ('a2', 'ko')")).not.toThrow();
  });

  test("a referenced md_locale row cannot be deleted while history depends on it", () => {
    const db = migratedDb();
    seedLocales(db);
    insertLocalized(db);
    expect(() => db.run("DELETE FROM md_locale WHERE code = 'ko'")).toThrow(/FOREIGN KEY/i);
    expect(db.query("SELECT status FROM md_locale WHERE code='ko'").get()).toEqual({ status: "active" });
  });

  test("superseded_by must reference an existing localized_content row", () => {
    const db = migratedDb();
    seedLocales(db);
    insertLocalized(db);
    expect(() =>
      db.run("UPDATE localized_content SET superseded_by = 'missing-row' WHERE id = ?", ["01LOCAL0000000000000000001"]),
    ).toThrow(/FOREIGN KEY/i);
  });
});

describe("migration 0225 immutability trigger", () => {
  test("UPDATE of any protected column aborts", () => {
    const db = migratedDb();
    seedLocales(db);
    insertLocalized(db);
    const attempted: Array<[string, string | number]> = [
      ["id", "01LOCAL0000000000000000009"],
      ["entity_type", "opportunity"],
      ["entity_id", "v2"],
      ["field_path", "/other"],
      ["locale", "en"],
      ["content", "changed"],
      ["is_source", 0],
      ["provenance", "human_edited"],
      ["source_hash", "sha-new"],
      ["content_hash", "sha-new"],
      ["prompt_key", "s1.foo"],
      ["llm_call_id", "call-1"],
      ["created_by", "user:other"],
      ["created_at", "2026-12-17T00:00:00.000Z"],
    ];
    for (const [column, value] of attempted) {
      expect(() =>
        db.run(`UPDATE localized_content SET ${column} = ? WHERE id = ?`, [value, "01LOCAL0000000000000000001"]),
      ).toThrow(/append-only/i);
    }
  });

  test("status, superseded_at and superseded_by updates are allowed (supersede lifecycle)", () => {
    const db = migratedDb();
    seedLocales(db);
    insertLocalized(db);
    // Successor is inserted non-current first, then the predecessor points at it,
    // then the successor becomes current — the partial unique index stays satisfied.
    insertLocalized(db, {
      id: "01LOCAL0000000000000000002",
      content: "revised narrative",
      content_hash: "sha-revised",
      superseded_at: NOW,
    });
    expect(() =>
      db.run("UPDATE localized_content SET status = 'stale', superseded_at = ?, superseded_by = ? WHERE id = ?", [
        NOW,
        "01LOCAL0000000000000000002",
        "01LOCAL0000000000000000001",
      ]),
    ).not.toThrow();
    expect(() =>
      db.run("UPDATE localized_content SET superseded_at = NULL WHERE id = ?", ["01LOCAL0000000000000000002"]),
    ).not.toThrow();
    const current = db.query("SELECT id, status FROM localized_content WHERE superseded_at IS NULL").all();
    expect(current).toEqual([{ id: "01LOCAL0000000000000000002", status: "fresh" }]);
    const previous = db
      .query("SELECT status, superseded_at, superseded_by FROM localized_content WHERE id = ?")
      .get("01LOCAL0000000000000000001");
    expect(previous).toEqual({
      status: "stale",
      superseded_at: NOW,
      superseded_by: "01LOCAL0000000000000000002",
    });
  });
});

describe("migration 0225 partial unique current index", () => {
  test("only one current row per (entity_type, entity_id, field_path, locale); superseded rows are allowed", () => {
    const db = migratedDb();
    seedLocales(db);
    insertLocalized(db);
    expect(() => insertLocalized(db, { id: "01LOCAL0000000000000000002" })).toThrow(/UNIQUE/i);
    // Different locale / field / entity are distinct current rows.
    expect(() => insertLocalized(db, { id: "01LOCAL0000000000000000003", locale: "en" })).not.toThrow();
    expect(() =>
      insertLocalized(db, { id: "01LOCAL0000000000000000004", field_path: "/other", locale: "en" }),
    ).not.toThrow();
    expect(() =>
      insertLocalized(db, { id: "01LOCAL0000000000000000005", entity_id: "v2", locale: "en" }),
    ).not.toThrow();
    // Superseded rows never block a new current row for the same key.
    expect(() =>
      insertLocalized(db, {
        id: "01LOCAL0000000000000000006",
        content: "old revision",
        superseded_at: NOW,
      }),
    ).not.toThrow();
    db.run("UPDATE localized_content SET superseded_at = ?, superseded_by = ? WHERE id = ?", [
      NOW,
      "01LOCAL0000000000000000006",
      "01LOCAL0000000000000000001",
    ]);
    expect(() => insertLocalized(db, { id: "01LOCAL0000000000000000007", content: "new revision" })).not.toThrow();
    const currentKo = db
      .query(
        "SELECT id FROM localized_content WHERE entity_type='market_sizing_version' AND entity_id='v1' AND field_path='/marketDefinition/narrative' AND locale='ko' AND superseded_at IS NULL",
      )
      .all();
    expect(currentKo).toEqual([{ id: "01LOCAL0000000000000000007" }]);
  });
});

describe("migration 0225 integration with runMigrations and sync-locales", () => {
  test("runMigrations applies 0225 and mirrors locales.json into md_locale; re-run is idempotent", () => {
    const dir = mkdtempSync(join(tmpdir(), "co-newbiz-locale-schema-"));
    const dbPath = join(dir, "schema.sqlite");
    try {
      resetDb();
      const first = runMigrations(dbPath);
      expect(first.applied).toContain(FILE);
      const db = getDb(dbPath) as Database;
      const rows = db.query("SELECT code, status FROM md_locale ORDER BY code").all() as Array<{
        code: string;
        status: string;
      }>;
      const registry = loadLocaleRegistryEntryList();
      expect(rows).toEqual(
        registry
          .map((entry) => ({ code: entry.code, status: entry.status }))
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(
        (
          db.query("SELECT COUNT(*) AS c FROM md_locale WHERE synced_at IS NULL OR synced_at = ''").get() as {
            c: number;
          }
        ).c,
      ).toBe(0);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

      const second = runMigrations(dbPath);
      expect(second.applied).toEqual([]);
      expect(second.skipped).toContain(FILE);
      const rowsAfter = db.query("SELECT code, status FROM md_locale ORDER BY code").all() as Array<{
        code: string;
        status: string;
      }>;
      expect(rowsAfter).toEqual(rows);
    } finally {
      resetDb();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("localized_content is registered in the retention registry as parent-following, not standalone", () => {
    expect(RETENTION_ELIGIBLE_TABLES.find((entry) => entry.table === "localized_content")).toBeUndefined();
    expect(RETENTION_EXCLUDED_TABLES.localized_content).toContain("parent entity's retention");
    expect(validateRetentionPolicy("localized_content", "created_at", "delete")).toMatchObject({
      ok: false,
      code: "table_not_eligible",
    });
  });
});
