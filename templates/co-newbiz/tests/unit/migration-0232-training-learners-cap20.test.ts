// @version 1.0.0
// Migration 0232 (training practice learner capacity 1..20) — table-rebuild parity,
// CHECK widening, index/FK preservation and rollback rehearsal (ADR-0238 revision 2026-12-21).
import { afterAll, describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const F232 = files.find((f) => f.startsWith("0232_")) ?? "";
const SQL232 = readFileSync(join(DIR, F232), "utf-8");
const TMP = mkdtempSync(join(tmpdir(), "migration-0232-"));
const NOW = "2026-12-21T00:00:00.000Z";

const { getDb, resetDb } = await import("../../db/client.ts");
const { runMigrations, splitSqlStatements } = await import("../../db/migrate.ts");

function buildBefore232(name: string): Database {
  const path = join(TMP, `${name}.sqlite`);
  resetDb();
  const db = getDb(path);
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of files.filter((x) => x >= F232)) {
    db.run("INSERT INTO schema_migrations VALUES (?, ?, ?)", [f, f, NOW]);
  }
  runMigrations(path);
  db.run("INSERT OR IGNORE INTO md_locale (code, status, synced_at) VALUES ('ko', 'active', ?)", [NOW]);
  return db;
}

function seed(db: Database): void {
  db.run(
    `INSERT INTO training_scenario_run
       (id, run_seq, scenario_id, scenario_version, track, learners, mode, status, manifest_hash, plan_hash,
        requested_locale, applied_by, applied_at, counts_json, created_at, updated_at)
     VALUES ('run-1', 1, 'bf-practice-s4', '1.0.0', 'brownfield', 8, 'practice', 'removed', 'm', 'p',
             'ko', 'admin', ?, '{}', ?, ?)`,
    [NOW, NOW, NOW],
  );
  db.run(
    `INSERT INTO training_scenario_run
       (id, run_seq, scenario_id, scenario_version, track, learners, mode, status, manifest_hash, plan_hash,
        requested_locale, applied_by, applied_at, replaces_run_id, counts_json, created_at, updated_at)
     VALUES ('run-2', 2, 'bf-practice-s4', '1.0.0', 'brownfield', 8, 'practice', 'active', 'm', 'p',
             'ko', 'admin', ?, 'run-1', '{}', ?, ?)`,
    [NOW, NOW, NOW],
  );
  db.run(
    `INSERT INTO training_scenario_owned_row
       (run_id, table_name, pk_json, row_ref, module_id, disposition, created_at, updated_at)
     VALUES ('run-2', 'md_locale', '{"code":"ko"}', 'ko', 'global-base', 'active', ?, ?)`,
    [NOW, NOW],
  );
}

const dumpRuns = (db: Database) =>
  db.query("SELECT * FROM training_scenario_run ORDER BY run_seq").all() as Array<Record<string, unknown>>;
const dumpOwned = (db: Database) =>
  db.query("SELECT * FROM training_scenario_owned_row ORDER BY run_id, table_name, row_ref").all() as Array<
    Record<string, unknown>
  >;

function rollbackStatements(): string[] {
  const block = SQL232.split("-- ROLLBACK-SQL-BEGIN")[1]?.split("-- ROLLBACK-SQL-END")[0] ?? "";
  const uncommented = block
    .split("\n")
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
  return splitSqlStatements(uncommented);
}

afterAll(() => {
  resetDb();
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true });
});

describe("migration 0232 training learners cap 20", () => {
  test("filename follows 0231 and header carries ADR-0014 markers, guard and ADR-0238", () => {
    expect(F232).toBe("0232_training_learners_cap20.sql");
    expect(files.some((f) => f.startsWith("0231_"))).toBe(true);
    expect(SQL232.startsWith("-- @notransaction")).toBe(true);
    expect(SQL232).toContain("-- @reversible: true");
    expect(SQL232).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL232).toContain("-- ROLLBACK-SQL-END");
    expect(SQL232).toContain("ADR-0238");
    expect(SQL232).toContain("SELECT COUNT(*) FROM training_scenario_run WHERE learners > 8");
    expect(SQL232).toContain("CHECK (learners BETWEEN 1 AND 20)");
  });

  test("rebuild preserves rows, FKs and indexes; accepts 20, rejects 21 and 0", () => {
    const db = buildBefore232("rebuild");
    seed(db);
    const beforeRuns = dumpRuns(db);
    const beforeOwned = dumpOwned(db);
    for (const s of splitSqlStatements(SQL232)) db.run(s);

    expect(dumpRuns(db)).toEqual(beforeRuns);
    expect(dumpOwned(db)).toEqual(beforeOwned);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect((db.query("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check).toBe("ok");

    const indexes = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'training_scenario_run'").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(indexes).toContain("ux_training_run_active");
    expect(indexes).toContain("idx_training_run_status_scenario");
    expect(indexes).toContain("idx_training_run_track_status");
    const activeSql = (
      db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'ux_training_run_active'").get() as {
        sql: string;
      }
    ).sql;
    expect(activeSql).toContain("WHERE status = 'active'");

    const insertRun = (id: string, seq: number, learners: number, status = "removed") =>
      db.run(
        `INSERT INTO training_scenario_run
           (id, run_seq, scenario_id, scenario_version, track, learners, mode, status, manifest_hash, plan_hash,
            requested_locale, applied_by, applied_at, counts_json, created_at, updated_at)
         VALUES (?, ?, 'bf-practice-s8', '1.0.0', 'brownfield', ?, 'practice', ?, 'm', 'p', 'ko', 'admin', ?, '{}', ?, ?)`,
        [id, seq, learners, status, NOW, NOW, NOW],
      );
    expect(() => insertRun("run-20", 20, 20)).not.toThrow();
    expect(() => insertRun("run-21", 21, 21)).toThrow(/CHECK constraint failed/i);
    expect(() => insertRun("run-0", 22, 0)).toThrow(/CHECK constraint failed/i);
  });

  test("rollback SQL restores CHECK 1..8 while preserving rows and indexes", () => {
    const db = buildBefore232("rollback");
    seed(db);
    for (const s of splitSqlStatements(SQL232)) db.run(s);
    // drop rows > 8 first, as the GUARD requires; current seeded rows are <= 8
    const beforeRuns = dumpRuns(db);
    for (const s of rollbackStatements()) db.run(s);
    expect(dumpRuns(db)).toEqual(beforeRuns);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    const schema = (
      db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'training_scenario_run'").get() as {
        sql: string;
      }
    ).sql;
    expect(schema).toContain("CHECK (learners BETWEEN 1 AND 8)");
    const indexes = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'training_scenario_run'").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(indexes).toContain("ux_training_run_active");
    expect(indexes).toContain("idx_training_run_status_scenario");
    expect(indexes).toContain("idx_training_run_track_status");
  });
});
