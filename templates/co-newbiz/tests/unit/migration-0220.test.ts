// @version 1.0.0
/**
 * Migration 0220 — S1 data_source_required gate schema (design
 * 2026-12-15-s1-data-source-required-gate-design D-6, DEC-20261215-06).
 *
 * Applies every migration before 0220 to a scratch SQLite, seeds existing rows
 * (status values, versions, child FK rows), applies 0220, and proves the
 * additive quarantine columns/index, the rebuilt status CHECK, preserved rows,
 * self-FK integrity, brace-free rollback SQL and PRAGMA foreign_key_check.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const ALL = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const BEFORE = ALL.filter((f) => f < "0220_");
const FILE = "0220_s1_data_source_required.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");
const NOW = "2026-12-15T00:00:00.000Z";

const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};
const applyFile = (db: Database, f: string) => {
  const sql = readFileSync(join(DIR, f), "utf-8");
  if (sql.startsWith("-- @notransaction")) {
    runSql(db, sql);
    db.exec("PRAGMA foreign_keys = ON");
  } else {
    db.transaction(() => runSql(db, sql))();
  }
};
const rollbackSql = (): string => {
  const start = SQL.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = SQL.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return SQL.slice(start, end)
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
};
const columns = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const hasIndex = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name);
const hasTable = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const count = (db: Database, table: string) =>
  (db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
const fkTables = (db: Database, table: string) =>
  (db.query(`PRAGMA foreign_key_list(${table})`).all() as { table: string }[]).map((r) => r.table);

function seededDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of BEFORE) applyFile(db, f);

  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-1','99001','산업','Industry',?)",
    [NOW],
  );
  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-2','99002','산업2','Industry 2',?)",
    [NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message)
     VALUES ('a-completed','ind-1','completed',8,'1.1.0','test',?,?,NULL)`,
    [NOW, NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, error_message)
     VALUES ('a-failed','ind-2','failed',2,'1.1.0','test',?,NULL,'failed earlier')`,
    [NOW],
  );
  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-3','99003','산업3','Industry 3',?)",
    [NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at)
     VALUES ('a-pending','ind-3','pending',0,'1.1.0','test',?)`,
    [NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, after_analysis_id)
     VALUES ('a-child','ind-1','completed',3,'1.1.0','test',?,'a-completed')`,
    [NOW],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES ('v-1','a-completed',1,?, 'test', ?)",
    [JSON.stringify({ matrix: { anchor: { total: 1, sources: [] } } }), NOW],
  );
  db.run(
    `INSERT INTO market_sizing_run_failure (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
     VALUES ('f-1','ind-1','a-completed',2,'data_source_required','pipeline','{}',?,?)`,
    [NOW, NOW],
  );
  return db;
}

function migratedDb(): Database {
  const db = seededDb();
  runSql(db, SQL);
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

describe("migration 0220 metadata (ADR-0014)", () => {
  test("notransaction header, reversible tag, ROLLBACK-SQL block, pre/post hooks, no wall clock", () => {
    expect(SQL.startsWith("-- @notransaction")).toBe(true);
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("Pre-hook");
    expect(SQL).toContain("Post-hook");
    expect(SQL).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql().trim().length).toBeGreaterThan(0);
  });
});

describe("migration 0220 apply", () => {
  test("adds quarantine columns + active partial index and rebuilds status CHECK", () => {
    const db = migratedDb();
    expect(columns(db, "market_sizing_version")).toEqual(
      expect.arrayContaining(["invalidated_at", "invalidated_reason", "invalidated_by"]),
    );
    expect(hasIndex(db, "idx_msv_active")).toBe(true);
    const idxSql = (
      db.query("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_msv_active'").get() as {
        sql: string;
      }
    ).sql;
    expect(idxSql).toContain("WHERE invalidated_at IS NULL");
    expect(() =>
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-dsr','ind-2','data_source_required','test',?)",
        [NOW],
      ),
    ).not.toThrow();
    expect(() =>
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-bad','ind-2','bogus','test',?)",
        [NOW],
      ),
    ).toThrow(/CHECK/);
  });

  test("preserves every existing row and column value; foreign_key_check clean", () => {
    const db = migratedDb();
    const rows = db
      .query(
        "SELECT id, industry_id, status, current_step, completed_at, error_message, after_analysis_id, rerun_in_progress FROM market_sizing_analysis ORDER BY id",
      )
      .all() as Array<Record<string, unknown>>;
    expect(rows).toEqual([
      {
        id: "a-child",
        industry_id: "ind-1",
        status: "completed",
        current_step: 3,
        completed_at: null,
        error_message: null,
        after_analysis_id: "a-completed",
        rerun_in_progress: 0,
      },
      {
        id: "a-completed",
        industry_id: "ind-1",
        status: "completed",
        current_step: 8,
        completed_at: NOW,
        error_message: null,
        after_analysis_id: null,
        rerun_in_progress: 0,
      },
      {
        id: "a-failed",
        industry_id: "ind-2",
        status: "failed",
        current_step: 2,
        completed_at: null,
        error_message: "failed earlier",
        after_analysis_id: null,
        rerun_in_progress: 0,
      },
      {
        id: "a-pending",
        industry_id: "ind-3",
        status: "pending",
        current_step: 0,
        completed_at: null,
        error_message: null,
        after_analysis_id: null,
        rerun_in_progress: 0,
      },
    ]);
    expect(count(db, "market_sizing_version")).toBe(1);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(fkTables(db, "market_sizing_analysis").sort()).toEqual(["market_sizing_analysis", "md_industry"]);
    expect(() =>
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, after_analysis_id) VALUES ('a-bad-fk','ind-1','completed','test',?,'missing-parent')",
        [NOW],
      ),
    ).toThrow(/FOREIGN KEY/);
  });

  test("status data_source_required does not join uq_msa_one_active", () => {
    const db2 = migratedDb();
    db2.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-active','ind-1','in_progress','test',?)",
      [NOW],
    );
    expect(() =>
      db2.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-active2','ind-1','in_progress','test',?)",
        [NOW],
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      db2.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-dsr2','ind-1','data_source_required','test',?)",
        [NOW],
      ),
    ).not.toThrow();
  });
});

describe("migration 0220 rollback SQL", () => {
  test("reverses the rebuild and quarantine columns and restores the 0094 status CHECK", () => {
    const db = migratedDb();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-dsr-rb','ind-2','data_source_required','test',?)",
      [NOW],
    );
    runSql(db, rollbackSql());
    db.exec("PRAGMA foreign_keys = ON");
    expect(columns(db, "market_sizing_version")).not.toContain("invalidated_at");
    expect(columns(db, "market_sizing_version")).not.toContain("invalidated_reason");
    expect(columns(db, "market_sizing_version")).not.toContain("invalidated_by");
    expect(hasIndex(db, "idx_msv_active")).toBe(false);
    expect(hasTable(db, "market_sizing_analysis_rb")).toBe(false);
    expect(
      (db.query("SELECT status FROM market_sizing_analysis WHERE id='a-dsr-rb'").get() as { status: string }).status,
    ).toBe("failed");
    expect(() =>
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES ('a-bad-rb','ind-2','data_source_required','test',?)",
        [NOW],
      ),
    ).toThrow(/CHECK/);
    expect(count(db, "market_sizing_analysis")).toBe(5);
    expect(count(db, "market_sizing_version")).toBe(1);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});
