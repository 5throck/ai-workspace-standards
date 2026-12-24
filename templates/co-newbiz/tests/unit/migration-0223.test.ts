// @version 1.0.0
/**
 * Migration 0223 — admin-managed S1 source-domain registry table + JSON seed.
 * Proves the reversible header/rollback SQL, table/index/columns, CHECK guards,
 * seed parity with `s1-source-domains.json`, and rollback dropping the table.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import rawRegistry from "../../app/web-next/lib/s1-source-domains.json";
import { resetDb } from "../../db/client.ts";
import { runMigrations, splitSqlStatements } from "../../db/migrate.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const FILE = "0223_s1_source_domains.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");
const NOW = "2026-12-15T00:00:00.000Z";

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
const count = (db: Database, table: string) =>
  (db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

function migratedDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  runSql(db, SQL);
  return db;
}

describe("migration 0223 metadata (ADR-0014)", () => {
  test("reversible tag, rollback block, pre/post hooks, deterministic timestamp (no wall clock)", () => {
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("Pre-hook");
    expect(SQL).toContain("Post-hook");
    expect(SQL).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql()).toContain("DROP TABLE IF EXISTS s1_source_domain");
  });
});

describe("migration 0223 apply", () => {
  test("creates table, columns and category/active index", () => {
    const db = migratedDb();
    expect(hasTable(db, "s1_source_domain")).toBe(true);
    expect(hasIndex(db, "idx_s1_source_domain_category_active")).toBe(true);
    const idxSql = (
      db
        .query("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_s1_source_domain_category_active'")
        .get() as {
        sql: string;
      }
    ).sql;
    expect(idxSql).toContain("category");
    expect(idxSql).toContain("active");
    expect(columns(db, "s1_source_domain")).toEqual([
      "id",
      "name_ko",
      "name_en",
      "site_url",
      "domains_json",
      "category",
      "markets_json",
      "priority",
      "active",
      "source",
      "notes",
      "created_by",
      "updated_by",
      "created_at",
      "updated_at",
    ]);
  });

  test("seeds every shipped JSON entry faithfully (id, names, domains, markets, category, priority)", () => {
    const db = migratedDb();
    expect(count(db, "s1_source_domain")).toBe(rawRegistry.entries.length);
    expect(rawRegistry.entries.length).toBe(101);
    const rows = db.query("SELECT * FROM s1_source_domain ORDER BY id").all() as Array<{
      id: string;
      name_ko: string;
      name_en: string;
      site_url: string | null;
      domains_json: string;
      category: string;
      markets_json: string;
      priority: number;
      active: number;
      source: string;
      notes: string | null;
      created_by: string | null;
      updated_by: string | null;
      created_at: string;
      updated_at: string;
    }>;
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const entry of rawRegistry.entries) {
      const row = byId.get(entry.id);
      expect(row).toBeDefined();
      if (!row) continue;
      expect(row.name_ko).toBe(entry.name.ko);
      expect(row.name_en).toBe(entry.name.en);
      expect(JSON.parse(row.domains_json)).toEqual(entry.domains);
      expect(JSON.parse(row.markets_json)).toEqual(entry.markets);
      expect(row.category).toBe(entry.category);
      expect(row.priority).toBe(entry.priority);
      expect(row.site_url).toBeNull();
      expect(row.active).toBe(1);
      expect(row.source).toBe("seed");
      expect(row.created_at).toBe(NOW);
      expect(row.updated_at).toBe(NOW);
    }
  });

  test("CHECK constraints reject invalid priority, category, JSON, active flag and source", () => {
    const db = migratedDb();
    const insert = (over: Partial<Record<string, unknown>> = {}) => {
      const values = {
        id: "test-entry",
        name_ko: "테스트",
        name_en: "Test",
        domains_json: '["test.example.com"]',
        category: "research_institute",
        markets_json: '["global"]',
        priority: 2,
        active: 1,
        source: "admin",
        created_at: NOW,
        updated_at: NOW,
        ...over,
      };
      return db.run(
        `INSERT INTO s1_source_domain
          (id, name_ko, name_en, site_url, domains_json, category, markets_json, priority, active, source, notes,
           created_by, updated_by, created_at, updated_at)
         VALUES (?,?,?,NULL,?,?,?,?,?,?,NULL,NULL,NULL,?,?)`,
        [
          values.id,
          values.name_ko,
          values.name_en,
          values.domains_json,
          values.category,
          values.markets_json,
          values.priority,
          values.active,
          values.source,
          values.created_at,
          values.updated_at,
        ],
      );
    };
    expect(() => insert({ priority: 4 })).toThrow(/CHECK/);
    expect(() => insert({ category: "bogus" })).toThrow(/CHECK/);
    expect(() => insert({ domains_json: "not-json" })).toThrow(/CHECK/);
    expect(() => insert({ markets_json: "{" })).toThrow(/CHECK/);
    expect(() => insert({ active: 2 })).toThrow(/CHECK/);
    expect(() => insert({ source: "other" })).toThrow(/CHECK/);
    expect(() => insert({ id: "test-entry-ok" })).not.toThrow();
  });
});

describe("migration 0223 rollback SQL", () => {
  test("drops the table and its index", () => {
    const db = migratedDb();
    runSql(db, rollbackSql());
    expect(hasTable(db, "s1_source_domain")).toBe(false);
    expect(hasIndex(db, "idx_s1_source_domain_category_active")).toBe(false);
  });
});

describe("migration 0223 via runner", () => {
  test("runMigrations applies 0223 on a temp DB with the full seed", () => {
    const dir = mkdtempSync(join(tmpdir(), "migration-0223-"));
    const dbPath = join(dir, "test.sqlite");
    try {
      resetDb();
      const result = runMigrations(dbPath);
      expect(result.applied).toContain(FILE);
      const db = new Database(dbPath, { readonly: true });
      try {
        expect(count(db, "s1_source_domain")).toBe(101);
        expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
      } finally {
        db.close();
      }
    } finally {
      resetDb();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
