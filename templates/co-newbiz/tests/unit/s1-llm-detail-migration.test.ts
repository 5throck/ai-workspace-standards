// @version 1.0.0
/**
 * Migration 0222 (llm_call_log.detail_json + purpose index) and migration 0221
 * (market_sizing_analysis.extra_search_queries) — design
 * 2026-12-15-s1-search-source-acquisition-design D-10/D-16/D-17.
 *
 * Applies every earlier migration to a scratch SQLite, seeds existing rows,
 * applies the additive migration, and verifies columns, index, preserved rows,
 * nullable metadata, header metadata and rollback SQL.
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
const FILE_0222 = "0222_llm_call_log_detail.sql";
const SQL_0222 = readFileSync(join(DIR, FILE_0222), "utf-8");
const FILE_0221 = "0221_s1_extra_search_queries.sql";
const SQL_0221 = readFileSync(join(DIR, FILE_0221), "utf-8");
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
const rollbackSql = (sql: string): string => {
  const start = sql.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = sql.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return sql
    .slice(start, end)
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
};
const columns = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const hasIndex = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name);
const count = (db: Database, table: string) =>
  (db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

function baseDb(beforePrefix: string): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of ALL.filter((f) => f < beforePrefix)) applyFile(db, f);
  return db;
}

function seedLlmCall(db: Database, id = "call-old"): void {
  db.run(
    `INSERT INTO llm_call_log (id, agent_key, purpose, source, provider, model, ok, latency_ms, created_by, created_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, "market-intelligence-agent", "legacy purpose", "synthesis", "deterministic", "template", 1, 0, "system", NOW],
  );
}

function seedAnalysis(db: Database, id = "analysis-old"): void {
  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-0221','99021','산업','Industry',?)",
    [NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at)
		 VALUES (?,?,'completed',8,'1.1.0','test',?)`,
    [id, "ind-0221", NOW],
  );
}

describe("migration 0222 metadata (ADR-0014)", () => {
  test("reversible header, ROLLBACK-SQL block, pre/post hooks, no wall clock", () => {
    expect(SQL_0222).toContain("-- @version 1.0.0");
    expect(SQL_0222).toContain("@reversible: true");
    expect(SQL_0222).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL_0222).toContain("-- ROLLBACK-SQL-END");
    expect(SQL_0222).toContain("Pre-hook");
    expect(SQL_0222).toContain("Post-hook");
    expect(SQL_0222).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql(SQL_0222)).toContain("DROP COLUMN detail_json");
    expect(rollbackSql(SQL_0222)).toContain("DROP INDEX IF EXISTS idx_llm_call_log_purpose");
  });

  test("adds nullable detail_json and purpose index, preserving existing rows", () => {
    const db = baseDb(FILE_0222);
    seedLlmCall(db, "call-before-0222");
    const beforeCount = count(db, "llm_call_log");
    runSql(db, SQL_0222);
    expect(columns(db, "llm_call_log")).toContain("detail_json");
    expect(hasIndex(db, "idx_llm_call_log_purpose")).toBe(true);
    const idxSql = (
      db.query("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_llm_call_log_purpose'").get() as {
        sql: string;
      }
    ).sql;
    expect(idxSql).toContain("purpose");
    expect(idxSql).toContain("created_at");
    expect(count(db, "llm_call_log")).toBe(beforeCount);
    const oldRow = db.query("SELECT purpose, detail_json FROM llm_call_log WHERE id = 'call-before-0222'").get() as {
      purpose: string;
      detail_json: string | null;
    };
    expect(oldRow).toEqual({ purpose: "legacy purpose", detail_json: null });
    expect(() =>
      db.run(
        `INSERT INTO llm_call_log (id, agent_key, purpose, source, created_by, created_at, detail_json)
				 VALUES ('call-new','market-intelligence-agent','S1 데이터 출처 검색 — 질의 확장','synthesis','system',?,?)`,
        [NOW, JSON.stringify({ v: 1, search_run_id: "01JABC" })],
      ),
    ).not.toThrow();
    const newRow = db.query("SELECT detail_json FROM llm_call_log WHERE id = 'call-new'").get() as {
      detail_json: string;
    };
    expect(JSON.parse(newRow.detail_json)).toEqual({ v: 1, search_run_id: "01JABC" });
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("rollback drops index and column while preserving rows", () => {
    const db = baseDb(FILE_0222);
    seedLlmCall(db, "call-rb");
    runSql(db, SQL_0222);
    db.run("UPDATE llm_call_log SET detail_json = ? WHERE id = 'call-rb'", [JSON.stringify({ v: 1 })]);
    runSql(db, rollbackSql(SQL_0222));
    expect(columns(db, "llm_call_log")).not.toContain("detail_json");
    expect(hasIndex(db, "idx_llm_call_log_purpose")).toBe(false);
    expect(count(db, "llm_call_log")).toBe(1);
    expect((db.query("SELECT purpose FROM llm_call_log WHERE id='call-rb'").get() as { purpose: string }).purpose).toBe(
      "legacy purpose",
    );
  });
});

describe("migration 0221 metadata and apply/rollback", () => {
  test("reversible header, nullable extra_search_queries column, existing rows preserved", () => {
    expect(SQL_0221).toContain("-- @version 1.0.0");
    expect(SQL_0221).toContain("@reversible: true");
    expect(SQL_0221).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL_0221).toContain("-- ROLLBACK-SQL-END");
    expect(SQL_0221).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql(SQL_0221)).toContain("DROP COLUMN extra_search_queries");

    const db = baseDb(FILE_0221);
    seedAnalysis(db, "analysis-before-0221");
    runSql(db, SQL_0221);
    expect(columns(db, "market_sizing_analysis")).toContain("extra_search_queries");
    const oldRow = db
      .query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = 'analysis-before-0221'")
      .get() as { status: string; extra_search_queries: string | null };
    expect(oldRow).toEqual({ status: "completed", extra_search_queries: null });
    expect(() =>
      db.run(
        `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, extra_search_queries)
				 VALUES ('analysis-new','ind-0221','pending','test',?,?)`,
        [NOW, JSON.stringify(["keyword one", "keyword two"])],
      ),
    ).not.toThrow();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    runSql(db, rollbackSql(SQL_0221));
    expect(columns(db, "market_sizing_analysis")).not.toContain("extra_search_queries");
    expect(count(db, "market_sizing_analysis")).toBe(2);
  });
});
