// Migration 0234 — audit origin context columns + partial attempted-user index
// (design 2026-12-21-auth-audit-findings-remediation-design §1).
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const SQL = readFileSync(join(import.meta.dirname, "../../db/migrations/0234_audit_origin_context.sql"), "utf8");
const TMP = mkdtempSync(join(tmpdir(), "migration-0234-"));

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

function legacyAuditDb(): Database {
  const db = new Database(":memory:");
  db.run(
    `CREATE TABLE audit_log (
       id TEXT PRIMARY KEY NOT NULL,
       actor_user_id TEXT NOT NULL,
       action TEXT NOT NULL,
       target TEXT NOT NULL,
       created_at TEXT NOT NULL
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
  db.run("INSERT INTO audit_log VALUES ('A-OLD','root','probe','t','2026-12-01T00:00:00.000Z')");
  return db;
}

afterAll(() => {
  resetDb();
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true });
});

describe("migration 0234 audit origin context", () => {
  test("declares a reversible additive header and rollback for the index and five columns", () => {
    expect(SQL).toContain("@version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    const rollback = rollbackBlock();
    expect(rollback).toContain("DROP INDEX IF EXISTS idx_audit_log_attempted_user");
    for (const col of ["ip", "user_agent", "route", "detail", "attempted_user_id"]) {
      expect(rollback).toMatch(new RegExp(`ALTER TABLE audit_log DROP COLUMN ${col}\\b`));
    }
  });

  test("applies additively, preserves rows and triggers, and rollback drops only the additions", () => {
    const db = legacyAuditDb();
    for (const stmt of splitSqlStatements(SQL)) db.run(stmt);

    const cols = db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string; notnull: number }>;
    const byName = new Map(cols.map((c) => [c.name, c]));
    for (const col of ["ip", "user_agent", "route", "detail", "attempted_user_id"]) {
      expect(byName.has(col)).toBe(true);
      expect(byName.get(col)?.notnull).toBe(0);
    }
    const old = db.query("SELECT * FROM audit_log WHERE id = 'A-OLD'").get() as Record<string, unknown>;
    expect(old).toMatchObject({
      actor_user_id: "root",
      action: "probe",
      target: "t",
      ip: null,
      user_agent: null,
      route: null,
      detail: null,
      attempted_user_id: null,
    });

    db.run(
      `INSERT INTO audit_log
         (id, actor_user_id, action, target, created_at, ip, user_agent, route, detail, attempted_user_id)
       VALUES ('A-NEW','(anonymous)','login_failed','ghost','2026-12-21T00:00:00.000Z',
               '203.0.113.5','UA/1.0','POST /api/auth/login','unknown_user','ghost')`,
    );
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(2);

    const index = db
      .query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_attempted_user'")
      .get() as { name: string; sql: string } | null;
    expect(index?.name).toBe("idx_audit_log_attempted_user");
    expect(index?.sql).toContain("WHERE attempted_user_id IS NOT NULL");

    expect(() => db.run("DELETE FROM audit_log WHERE id = 'A-OLD'")).toThrow(/append-only/);
    expect(() => db.run("UPDATE audit_log SET actor_user_id = 'x' WHERE id = 'A-OLD'")).toThrow(/append-only/);

    for (const stmt of splitSqlStatements(rollbackBlock())) db.run(stmt);
    expect(
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_attempted_user'").get(),
    ).toBeNull();
    const colsAfter = (db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(colsAfter).toEqual(["id", "actor_user_id", "action", "target", "created_at"]);
    expect(db.query("SELECT id, actor_user_id, target FROM audit_log WHERE id = 'A-OLD'").get() as unknown).toEqual({
      id: "A-OLD",
      actor_user_id: "root",
      target: "t",
    });
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(2);
    db.close();
  });

  test("integration: runMigrations on a fresh temp DB applies 0234 with clean foreign keys", () => {
    const path = join(TMP, "fresh.sqlite");
    resetDb();
    const applied = runMigrations(path);
    expect(applied.applied.some((f) => f.startsWith("0234_audit_origin_context.sql"))).toBe(true);
    const db = getDb(path);
    const cols = (db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string }>).map((c) => c.name);
    for (const col of ["ip", "user_agent", "route", "detail", "attempted_user_id"]) expect(cols).toContain(col);
    expect(
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_attempted_user'").get(),
    ).not.toBeNull();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});
