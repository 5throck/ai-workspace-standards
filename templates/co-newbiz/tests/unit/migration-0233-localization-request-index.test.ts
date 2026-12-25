// Migration 0233 — partial expression index for localization request status
// lookups (design 2026-12-21-localization-request-workflow §4).
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const SQL = readFileSync(join(import.meta.dirname, "../../db/migrations/0233_localization_request_index.sql"), "utf8");

function rollbackBlock(): string {
  const begin = SQL.indexOf("-- ROLLBACK-SQL-BEGIN");
  const start = SQL.indexOf("\n", begin) + 1;
  const end = SQL.indexOf("-- ROLLBACK-SQL-END");
  return SQL.slice(start, end)
    .split("\n")
    .map((line) => line.replace(/^--\s?/, ""))
    .join("\n");
}

describe("migration 0233 localization request index", () => {
  test("declares a reversible add-only partial expression index and rollback", () => {
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("CREATE INDEX IF NOT EXISTS idx_execution_job_localize_entity");
    expect(SQL).toContain("WHERE kind = 'localize_artifact'");
    expect(SQL).toContain("DROP INDEX IF EXISTS idx_execution_job_localize_entity");
  });

  test("applies to an execution_job table and the rollback drops only the index", () => {
    const db = new Database(":memory:");
    db.run(`CREATE TABLE execution_job (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    db.run(
      'INSERT INTO execution_job VALUES (\'j1\',\'localize_artifact\',\'{"entityType":"opportunity","entityId":"o1","targetLocale":"en"}\',\'2026-12-21T00:00:00.000Z\')',
    );
    for (const stmt of splitSqlStatements(SQL)) db.run(stmt);
    const index = db
      .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_execution_job_localize_entity'")
      .get() as { name: string } | null;
    expect(index?.name).toBe("idx_execution_job_localize_entity");
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(1);
    // The indexed lookup works and preserves existing rows.
    const hit = db
      .query(
        `SELECT id FROM execution_job
         WHERE kind = 'localize_artifact'
           AND json_extract(payload_json, '$.entityType') = 'opportunity'
           AND json_extract(payload_json, '$.entityId') = 'o1'
           AND COALESCE(json_extract(payload_json, '$.targetLocale'), json_extract(payload_json, '$.target_locale')) = 'en'`,
      )
      .all() as Array<{ id: string }>;
    expect(hit.map((r) => r.id)).toEqual(["j1"]);

    for (const stmt of splitSqlStatements(rollbackBlock())) db.run(stmt);
    expect(
      db
        .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_execution_job_localize_entity'")
        .get(),
    ).toBeNull();
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(1);
    db.close();
  });
});
