// Migration 0235 — tamper-evident audit_log chain columns, partial index,
// singleton head table and triggers (design 2026-12-22-audit-followups-design §4.1, ADR-0240).
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const SQL = readFileSync(join(import.meta.dirname, "../../db/migrations/0235_audit_log_chain.sql"), "utf8");
const TMP = mkdtempSync(join(tmpdir(), "migration-0235-"));

const { getDb, resetDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");

function rollbackBlock(): string {
  const begin = SQL.indexOf("-- ROLLBACK-SQL-BEGIN");
  const start = SQL.indexOf("\n", begin) + 1;
  const end = SQL.indexOf("-- ROLLBACK-SQL-END");
  return SQL.slice(start, end)
    .split("\n")
    .map((line) => line.replace(/^--\s?/, ""))
    .join("\n");
}

/** Pre-0235 schema stub: the 10 origin columns plus the append-only triggers. */
function legacyOriginDb(): Database {
  const db = new Database(":memory:");
  db.run(
    `CREATE TABLE audit_log (
       id TEXT PRIMARY KEY NOT NULL,
       actor_user_id TEXT NOT NULL,
       action TEXT NOT NULL,
       target TEXT NOT NULL,
       created_at TEXT NOT NULL,
       ip TEXT,
       user_agent TEXT,
       route TEXT,
       detail TEXT,
       attempted_user_id TEXT
     )`,
  );
  db.run(
    `CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
     BEGIN SELECT RAISE(ABORT, 'audit_log is append-only (FR-SEC-07, ADR-0012)'); END`,
  );
  db.run(
    `CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
     BEGIN SELECT RAISE(ABORT, 'audit_log is append-only (FR-SEC-07, ADR-0012)'); END`,
  );
  db.run(
    "INSERT INTO audit_log (id, actor_user_id, action, target, created_at) VALUES ('A-OLD-1','root','probe','t1','2026-12-01T00:00:00.000Z')",
  );
  db.run(
    "INSERT INTO audit_log (id, actor_user_id, action, target, created_at) VALUES ('A-OLD-2','root','probe','t2','2026-12-01T00:00:01.000Z')",
  );
  return db;
}

afterAll(() => {
  resetDb();
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true });
});

describe("migration 0235 audit_log chain", () => {
  test("declares a reversible additive header and rollback for triggers, table, index and columns", () => {
    expect(SQL).toContain("@version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    const rollback = rollbackBlock();
    expect(rollback).toContain("DROP TRIGGER IF EXISTS audit_log_chain_head_singleton");
    expect(rollback).toContain("DROP TRIGGER IF EXISTS audit_log_chain_head_no_delete");
    expect(rollback).toContain("DROP TABLE IF EXISTS audit_log_chain_head");
    expect(rollback).toContain("DROP INDEX IF EXISTS idx_audit_log_chain_seq");
    for (const col of ["row_hash", "prev_hash", "chain_seq"]) {
      expect(rollback).toMatch(new RegExp(`ALTER TABLE audit_log DROP COLUMN ${col}\\b`));
    }
  });

  test("applies additively, preserves legacy rows NULL, seeds the head and keeps append-only triggers", () => {
    const db = legacyOriginDb();
    for (const stmt of splitSqlStatements(SQL)) db.run(stmt);

    const cols = db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string; notnull: number }>;
    const byName = new Map(cols.map((c) => [c.name, c]));
    for (const col of ["chain_seq", "prev_hash", "row_hash"]) {
      expect(byName.has(col)).toBe(true);
      expect(byName.get(col)?.notnull).toBe(0);
    }
    // Existing rows untouched: chain columns NULL, no backfill.
    const oldRows = db.query("SELECT * FROM audit_log ORDER BY id").all() as Array<Record<string, unknown>>;
    expect(oldRows).toHaveLength(2);
    for (const r of oldRows) {
      expect(r.chain_seq).toBeNull();
      expect(r.prev_hash).toBeNull();
      expect(r.row_hash).toBeNull();
    }

    const head = db.query("SELECT * FROM audit_log_chain_head WHERE id = 1").get() as Record<string, unknown>;
    expect(head).toEqual({
      id: 1,
      last_seq: 0,
      last_hash: "GENESIS",
      legacy_prefix_rows: 2,
      updated_at: null,
    });

    const index = db
      .query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_chain_seq'")
      .get() as { name: string; sql: string } | null;
    expect(index?.name).toBe("idx_audit_log_chain_seq");
    expect(index?.sql).toContain("WHERE chain_seq IS NOT NULL");
    expect(index?.sql.toLowerCase()).toContain("unique");

    // Unique partial index rejects duplicate chain_seq but allows multiple NULLs.
    db.run(
      `INSERT INTO audit_log (id, actor_user_id, action, target, created_at, chain_seq, prev_hash, row_hash)
       VALUES ('A-NEW-1','u','chained','t1','2026-12-22T00:00:00.000Z',1,'GENESIS','sha256:aaa')`,
    );
    expect(() =>
      db.run(
        `INSERT INTO audit_log (id, actor_user_id, action, target, created_at, chain_seq, prev_hash, row_hash)
         VALUES ('A-NEW-2','u','chained','t2','2026-12-22T00:00:01.000Z',1,'sha256:aaa','sha256:bbb')`,
      ),
    ).toThrow();

    // Existing append-only triggers remain effective.
    expect(() => db.run("DELETE FROM audit_log WHERE id = 'A-OLD-1'")).toThrow(/append-only/);
    expect(() => db.run("UPDATE audit_log SET actor_user_id = 'x' WHERE id = 'A-OLD-1'")).toThrow(/append-only/);

    // Head table is a non-deletable singleton.
    expect(() => db.run("DELETE FROM audit_log_chain_head WHERE id = 1")).toThrow(/not deletable/);
    expect(() =>
      db.run(
        "INSERT INTO audit_log_chain_head (id, last_seq, last_hash, legacy_prefix_rows) VALUES (2, 0, 'GENESIS', 0)",
      ),
    ).toThrow(/singleton|CHECK constraint/i);
    db.close();
  });

  test("rollback drops triggers, head table, index and the three columns only", () => {
    const db = legacyOriginDb();
    for (const stmt of splitSqlStatements(SQL)) db.run(stmt);
    for (const stmt of splitSqlStatements(rollbackBlock())) db.run(stmt);

    const objects = db
      .query(
        `SELECT name FROM sqlite_master WHERE name IN
          ('audit_log_chain_head','idx_audit_log_chain_seq','audit_log_chain_head_no_delete','audit_log_chain_head_singleton')`,
      )
      .all() as Array<{ name: string }>;
    expect(objects).toEqual([]);
    const colsAfter = (db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(colsAfter).toEqual([
      "id",
      "actor_user_id",
      "action",
      "target",
      "created_at",
      "ip",
      "user_agent",
      "route",
      "detail",
      "attempted_user_id",
    ]);
    // Legacy rows and append-only triggers survive the rollback.
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(2);
    expect(() => db.run("DELETE FROM audit_log WHERE id = 'A-OLD-1'")).toThrow(/append-only/);
    db.close();
  });

  test("integration: runMigrations on a fresh temp DB applies 0235 with an empty chain head", () => {
    const path = join(TMP, "fresh.sqlite");
    resetDb();
    const applied = runMigrations(path);
    expect(applied.applied.some((f) => f.startsWith("0235_audit_log_chain.sql"))).toBe(true);
    const db = getDb(path);
    const cols = (db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string }>).map((c) => c.name);
    for (const col of ["chain_seq", "prev_hash", "row_hash"]) expect(cols).toContain(col);
    expect(
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_chain_seq'").get(),
    ).not.toBeNull();
    const head = db.query("SELECT * FROM audit_log_chain_head WHERE id = 1").get() as Record<string, unknown>;
    expect(head.last_seq).toBe(0);
    expect(head.last_hash).toBe("GENESIS");
    expect(head.legacy_prefix_rows).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(() => db.run("DELETE FROM audit_log_chain_head WHERE id = 1")).toThrow(/not deletable/);
  });
});
