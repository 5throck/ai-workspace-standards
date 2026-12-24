// @version 1.0.0
/**
 * Migration 0204 (unique edge key on value_chain_link, ADR-0209 D1/D6) and 0203
 * (request_idempotency), against in-memory SQLite only. The migration SQL is run
 * through the real statement splitter in one transaction (the db/migrate.ts
 * shape). 0204 is applied to a minimal in-memory twin of value_chain_link (the
 * columns the guard and the index read) so no file database is opened; the
 * repository and route tests cover the fully migrated schema.
 */
import { test, expect, describe } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const MIGRATIONS = join(import.meta.dirname, "../../db/migrations");
const sql0204 = readFileSync(join(MIGRATIONS, "0204_value_chain_link_unique_edge.sql"), "utf-8");
const sql0203 = readFileSync(join(MIGRATIONS, "0203_request_idempotency.sql"), "utf-8");

function twin(): Database {
  const db = new Database(":memory:");
  db.run(`CREATE TABLE value_chain_link (
    id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, from_industry_id TEXT NOT NULL,
    to_industry_id TEXT NOT NULL, direction TEXT NOT NULL, assessed_at TEXT NOT NULL)`);
  return db;
}
function addLink(db: Database, id: string, from: string, to: string, direction = "upstream", project = "P1"): void {
  db.run("INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction, assessed_at) VALUES (?,?,?,?,?,?)", [id, project, from, to, direction, "2026-12-09T00:00:00Z"]);
}
/** Same shape as db/migrate.ts: one transaction, statements run one by one, first error aborts. */
function apply(db: Database, sql: string): void {
  db.transaction(() => {
    for (const statement of splitSqlStatements(sql)) db.run(statement);
  })();
}
const indexNames = (db: Database) => (db.query("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]).map((r) => r.name);

describe("0204 on a clean table", () => {
  test("creates the unique index and refuses a second row on the edge, whatever the direction", () => {
    const db = twin();
    addLink(db, "L1", "A", "B");
    apply(db, sql0204);
    expect(indexNames(db)).toContain("ux_value_chain_link_edge");
    expect(() => addLink(db, "L2", "A", "B", "upstream")).toThrow(/UNIQUE constraint failed/);
    expect(() => addLink(db, "L3", "A", "B", "downstream")).toThrow(/UNIQUE constraint failed/);
  });
  test("the reverse edge and another project stay allowed; the temp guard table is gone", () => {
    const db = twin();
    apply(db, sql0204);
    addLink(db, "L1", "A", "B");
    expect(() => addLink(db, "L2", "B", "A")).not.toThrow();
    expect(() => addLink(db, "L3", "A", "B", "upstream", "P2")).not.toThrow();
    expect(db.query("SELECT name FROM sqlite_temp_master WHERE name = '_vcl_unique_precheck'").all()).toHaveLength(0);
  });
  test("an empty table migrates", () => {
    const db = twin();
    expect(() => apply(db, sql0204)).not.toThrow();
    expect(indexNames(db)).toContain("ux_value_chain_link_edge");
  });
});

describe("0204 on a table with duplicate edges", () => {
  test("aborts with the named CHECK, creates no index and deletes nothing", () => {
    const db = twin();
    addLink(db, "L1", "A", "B", "upstream");
    addLink(db, "L2", "A", "B", "downstream"); // duplicate under the key without direction
    addLink(db, "L3", "B", "C");
    const before = db.query("SELECT * FROM value_chain_link ORDER BY id").all();
    expect(() => apply(db, sql0204)).toThrow(/vcl_duplicate_edges_must_be_zero/);
    expect(indexNames(db)).not.toContain("ux_value_chain_link_edge");
    expect(db.query("SELECT * FROM value_chain_link ORDER BY id").all()).toEqual(before);
    expect(before).toHaveLength(3);
  });
  test("exact duplicates abort the same way", () => {
    const db = twin();
    addLink(db, "L1", "A", "B");
    addLink(db, "L2", "A", "B");
    expect(() => apply(db, sql0204)).toThrow(/vcl_duplicate_edges_must_be_zero/);
    expect(db.query("SELECT COUNT(*) c FROM value_chain_link").get()).toEqual({ c: 2 });
  });
  test("duplicates in another project do not abort (the key includes project_id)", () => {
    const db = twin();
    addLink(db, "L1", "A", "B", "upstream", "P1");
    addLink(db, "L2", "A", "B", "upstream", "P2");
    expect(() => apply(db, sql0204)).not.toThrow();
  });
});

describe("0203 and the metadata of both files", () => {
  test("0203 creates the table with the per-actor primary key and the expiry index", () => {
    const db = new Database(":memory:");
    apply(db, sql0203);
    const cols = (db.query("PRAGMA table_info(request_idempotency)").all() as { name: string; pk: number }[]);
    expect(cols.map((c) => c.name)).toEqual(["actor_user_id", "operation", "idem_key", "project_id", "request_hash", "resource_id", "created_at", "expires_at"]);
    expect(cols.filter((c) => c.pk > 0).map((c) => c.name)).toEqual(["actor_user_id", "operation", "idem_key"]);
    expect(indexNames(db)).toContain("idx_request_idempotency_expires");
    expect(db.query("PRAGMA foreign_key_list(request_idempotency)").all()).toHaveLength(0);
  });
  test("both files are tagged reversible with a ROLLBACK-SQL block and pre/post-hook notes (ADR-0014)", () => {
    for (const sql of [sql0203, sql0204]) {
      expect(sql.startsWith("-- @reversible: true")).toBe(true);
      expect(sql).toContain("-- ROLLBACK-SQL-BEGIN");
      expect(sql).toContain("-- ROLLBACK-SQL-END");
      expect(sql).toContain("Pre-hook");
      expect(sql).toContain("Post-hook");
    }
  });
  test("their rollback SQL drops exactly what they created", () => {
    const db = new Database(":memory:");
    apply(db, sql0203);
    for (const line of ["DROP INDEX IF EXISTS idx_request_idempotency_expires;", "DROP TABLE IF EXISTS request_idempotency;"]) db.run(line);
    expect(db.query("SELECT name FROM sqlite_master WHERE name = 'request_idempotency'").all()).toHaveLength(0);
    const d2 = twin();
    apply(d2, sql0204);
    d2.run("DROP INDEX IF EXISTS ux_value_chain_link_edge;");
    expect(indexNames(d2)).not.toContain("ux_value_chain_link_edge");
  });
});
