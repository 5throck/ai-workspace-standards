// @version 1.0.0
/**
 * Migration 0226 — dry-run session locale, template override and compare locale
 * (ADR-0230 / design 2026-12-16-llm-output-locale §10). Proves the reversible
 * header/rollback SQL, additive columns with the ko default for existing rows,
 * nullable override_template/compare_locale, and that runMigrations applies it
 * idempotently to a fresh temporary database.
 */
import { describe, expect, test, afterAll } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDb } from "../../db/client.ts";
import { runMigrations, splitSqlStatements } from "../../db/migrate.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const FILE = "0226_dry_run_session_locale.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");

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
    notnull: number;
    dflt_value: string | null;
  }> as Array<{ name: string; notnull: number; dflt_value: string | null }>;

function baseDb(): Database {
  const db = new Database(":memory:");
  db.run(`CREATE TABLE dry_run_session (id TEXT PRIMARY KEY, prompt_key TEXT NOT NULL)`);
  db.run("INSERT INTO dry_run_session (id, prompt_key) VALUES ('dr_legacy', 's2.discover')");
  return db;
}

function migratedDb(): Database {
  const db = baseDb();
  runSql(db, SQL);
  return db;
}

afterAll(() => {
  resetDb();
});

describe("migration 0226 metadata (ADR-0014)", () => {
  test("header, version, reversible marker and rollback SQL", () => {
    expect(SQL).toContain("-- 0226_dry_run_session_locale.sql");
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("ADR-0230");
    expect(rollbackSql()).toContain("DROP COLUMN compare_locale");
    expect(rollbackSql()).toContain("DROP COLUMN override_template");
    expect(rollbackSql()).toContain("DROP COLUMN output_locale");
  });
});

describe("migration 0226 schema and defaults", () => {
  test("adds output_locale NOT NULL DEFAULT 'ko' and nullable override_template / compare_locale", () => {
    const db = migratedDb();
    const cols = Object.fromEntries(columns(db, "dry_run_session").map((c) => [c.name, c]));
    expect(cols.output_locale).toMatchObject({ notnull: 1, dflt_value: "'ko'" });
    expect(cols.override_template).toMatchObject({ notnull: 0, dflt_value: null });
    expect(cols.compare_locale).toMatchObject({ notnull: 0, dflt_value: null });
  });

  test("existing rows inherit ko; new rows default to ko and accept explicit values", () => {
    const db = migratedDb();
    const legacy = db
      .query("SELECT output_locale, override_template, compare_locale FROM dry_run_session WHERE id = 'dr_legacy'")
      .get() as Record<string, unknown>;
    expect(legacy).toEqual({ output_locale: "ko", override_template: null, compare_locale: null });
    db.run(
      `INSERT INTO dry_run_session (id, prompt_key, output_locale, override_template, compare_locale)
       VALUES ('dr_en', 's2.discover', 'en', 'custom template', 'ko')`,
    );
    const row = db
      .query("SELECT output_locale, override_template, compare_locale FROM dry_run_session WHERE id = 'dr_en'")
      .get() as Record<string, unknown>;
    expect(row).toEqual({ output_locale: "en", override_template: "custom template", compare_locale: "ko" });
    db.run(`INSERT INTO dry_run_session (id, prompt_key) VALUES ('dr_default', 's2.discover')`);
    expect(
      (db.query("SELECT output_locale FROM dry_run_session WHERE id = 'dr_default'").get() as { output_locale: string })
        .output_locale,
    ).toBe("ko");
  });

  test("rollback drops the three added columns and keeps existing rows", () => {
    const db = migratedDb();
    runSql(db, rollbackSql());
    const names = columns(db, "dry_run_session").map((c) => c.name);
    expect(names).not.toContain("output_locale");
    expect(names).not.toContain("override_template");
    expect(names).not.toContain("compare_locale");
    expect(db.query("SELECT id FROM dry_run_session WHERE id = 'dr_legacy'").get()).toEqual({ id: "dr_legacy" });
  });
});

describe("migration 0226 integration with runMigrations", () => {
  test("a fresh temp DB applies 0226 and a second run is idempotent", () => {
    const dir = mkdtempSync(join(tmpdir(), "co-newbiz-m0226-"));
    const dbPath = join(dir, "test.sqlite");
    try {
      resetDb();
      runMigrations(dbPath);
      resetDb();
      runMigrations(dbPath); // applied migration is skipped
      const { getDb } = require("../../db/client.ts") as typeof import("../../db/client.ts");
      const names = columns(getDb(dbPath), "dry_run_session").map((c) => c.name);
      expect(names).toContain("output_locale");
      expect(names).toContain("override_template");
      expect(names).toContain("compare_locale");
    } finally {
      resetDb();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
