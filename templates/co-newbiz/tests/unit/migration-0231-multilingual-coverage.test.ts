// @version 1.0.0
/**
 * Migration 0231 — multilingual coverage additive locale metadata (ADR-0236,
 * design 2026-12-19-multilingual-coverage §7.1, PR-2).
 *
 * Proves the reversible header/rollback SQL, report_snapshot.locale, the exact
 * 17 content_locale tables (no extras), nullable TEXT REFERENCES md_locale(code)
 * columns, rollback dropping every added column, the full runMigrations
 * integration on a fresh temp DB, and md_locale syncing ja as preview.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb, resetDb } from "../../db/client.ts";
import { runMigrations, splitSqlStatements } from "../../db/migrate.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const FILE = "0231_multilingual_coverage.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");

export const CONTENT_LOCALE_TABLES = [
  "gate_decision",
  "route_decision",
  "greenfield_assessment",
  "brownfield_target",
  "dd_finding",
  "dd_interview",
  "project_checklist_item_custom",
  "project_checklist_item_state",
  "deal_structure_hypothesis",
  "ic_review_step_record",
  "investment_decision",
  "waiver",
  "closure_record",
  "project_business_goal",
  "project_milestone",
  "portfolio_entry",
  "partner_dd_finding",
] as const;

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
  db.query(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
  }>;

const foreignKeys = (db: Database, table: string) =>
  db.query(`PRAGMA foreign_key_list(${table})`).all() as Array<{
    table: string;
    from: string;
    to: string;
  }>;

/** Minimal base database carrying md_locale plus the 18 ALTER targets. */
function baseDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE md_locale (code TEXT PRIMARY KEY NOT NULL, status TEXT NOT NULL, synced_at TEXT NOT NULL)");
  db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ko', 'active', '2026-12-19T00:00:00.000Z')");
  for (const table of [...CONTENT_LOCALE_TABLES, "report_snapshot"]) {
    db.run(`CREATE TABLE ${table} (id TEXT PRIMARY KEY NOT NULL)`);
    db.run(`INSERT INTO ${table} (id) VALUES ('legacy-${table}')`);
  }
  return db;
}

function migratedDb(): Database {
  const db = baseDb();
  runSql(db, SQL);
  return db;
}

describe("migration 0231 metadata (ADR-0014)", () => {
  test("header, version, reversible marker and rollback SQL drop every added column", () => {
    expect(SQL).toContain("-- 0231_multilingual_coverage.sql");
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("ADR-0236");
    expect(SQL).toContain("Pre-hook");
    expect(SQL).toContain("Post-hook");
    const rollback = rollbackSql();
    expect(rollback).toContain("ALTER TABLE report_snapshot DROP COLUMN locale");
    for (const table of CONTENT_LOCALE_TABLES) {
      expect(rollback).toContain(`ALTER TABLE ${table} DROP COLUMN content_locale`);
    }
  });
});

describe("migration 0231 schema", () => {
  test("adds nullable report_snapshot.locale and content_locale on exactly the 17 tables, both FK -> md_locale(code)", () => {
    const db = migratedDb();
    const rsLocale = columns(db, "report_snapshot").find((c) => c.name === "locale");
    expect(rsLocale).toMatchObject({ type: "TEXT", notnull: 0, dflt_value: null });
    expect(
      foreignKeys(db, "report_snapshot").some(
        (fk) => fk.table === "md_locale" && fk.from === "locale" && fk.to === "code",
      ),
    ).toBe(true);

    for (const table of CONTENT_LOCALE_TABLES) {
      const col = columns(db, table).find((c) => c.name === "content_locale");
      expect(col, `${table}.content_locale`).toMatchObject({ type: "TEXT", notnull: 0, dflt_value: null });
      expect(
        foreignKeys(db, table).some(
          (fk) => fk.table === "md_locale" && fk.from === "content_locale" && fk.to === "code",
        ),
        `${table} FK content_locale -> md_locale(code)`,
      ).toBe(true);
    }

    // Exact scope: no other base table in this fixture gained content_locale or locale.
    for (const table of [...CONTENT_LOCALE_TABLES, "report_snapshot"]) {
      const names = columns(db, table).map((c) => c.name);
      if (table === "report_snapshot") {
        expect(names).toContain("locale");
        expect(names).not.toContain("content_locale");
      } else {
        expect(names).toContain("content_locale");
        expect(names).not.toContain("locale");
      }
    }
    db.close();
  });

  test("existing rows stay readable with NULL locale metadata; FK accepts md_locale codes and rejects unknown codes", () => {
    const db = migratedDb();
    const legacy = db.query("SELECT id, content_locale FROM gate_decision").get() as {
      id: string;
      content_locale: string | null;
    };
    expect(legacy).toEqual({ id: "legacy-gate_decision", content_locale: null });
    db.run("UPDATE gate_decision SET content_locale = 'ko' WHERE id = 'legacy-gate_decision'");
    db.run("UPDATE report_snapshot SET locale = 'ko' WHERE id = 'legacy-report_snapshot'");
    expect(
      (
        db.query("SELECT content_locale FROM gate_decision WHERE id = 'legacy-gate_decision'").get() as {
          content_locale: string;
        }
      ).content_locale,
    ).toBe("ko");
    expect(() => db.run("UPDATE gate_decision SET content_locale = 'zz' WHERE id = 'legacy-gate_decision'")).toThrow(
      /FOREIGN KEY/,
    );
    db.close();
  });

  test("rollback drops all added columns and preserves existing rows", () => {
    const db = migratedDb();
    runSql(db, rollbackSql());
    expect(columns(db, "report_snapshot").map((c) => c.name)).not.toContain("locale");
    for (const table of CONTENT_LOCALE_TABLES) {
      expect(
        columns(db, table).map((c) => c.name),
        table,
      ).not.toContain("content_locale");
      expect(db.query(`SELECT id FROM ${table}`).get()).toEqual({ id: `legacy-${table}` });
    }
    db.close();
  });
});

describe("migration 0231 integration with runMigrations", () => {
  test("fresh temp DB applies 0231 to the real schema, exact content_locale table set, idempotent, and md_locale has ja preview", () => {
    const dir = mkdtempSync(join(tmpdir(), "co-newbiz-m0231-"));
    const dbPath = join(dir, "test.sqlite");
    try {
      resetDb();
      runMigrations(dbPath);
      resetDb();
      runMigrations(dbPath); // applied migration is skipped
      const db = getDb(dbPath);

      expect(columns(db, "report_snapshot").map((c) => c.name)).toContain("locale");
      const tables = db
        .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>;
      const withContentLocale: string[] = [];
      for (const { name } of tables) {
        if (name === "schema_migrations") continue;
        const cols = columns(db, name).map((c) => c.name);
        if (cols.includes("content_locale")) withContentLocale.push(name);
      }
      expect(withContentLocale.sort()).toEqual([...CONTENT_LOCALE_TABLES].sort());

      // md_locale sync: ja carries registry active status (activation PR).
      const locales = db.query("SELECT code, status FROM md_locale ORDER BY code").all() as Array<{
        code: string;
        status: string;
      }>;
      expect(locales).toEqual([
        { code: "en", status: "active" },
        { code: "ja", status: "active" },
        { code: "ko", status: "active" },
      ]);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

      // Rollback SQL is executable against the real schema and restores the previous columns.
      const rollbackDb = new Database(dbPath);
      resetDb();
      runSql(rollbackDb, rollbackSql());
      expect(columns(rollbackDb, "report_snapshot").map((c) => c.name)).not.toContain("locale");
      for (const table of CONTENT_LOCALE_TABLES) {
        expect(
          columns(rollbackDb, table).map((c) => c.name),
          table,
        ).not.toContain("content_locale");
      }
      rollbackDb.close();
    } finally {
      resetDb();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
