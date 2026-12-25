// @version 1.0.0
/**
 * Migration 0207 (design 2026-12-12-comp-parity-cost-direction-design §5.2,
 * ADR-0027 amendment) — comp_benchmark rebuilt with per-side headcounts.
 *
 * Applies every migration BEFORE 0207 to a scratch :memory: database, seeds
 * legacy rows under the pre-0207 single-`headcount` schema, then applies 0207 and
 * proves: the table carries acquirer_headcount + target_headcount and no
 * `headcount`; the deterministic backfill reads the legacy headcount as the
 * TARGET side with acquirer_headcount = 0 and recomputes annual_cost_delta, and
 * that SQL delta equals the lib delta on the same fixture; the per-side k >= 5
 * CHECKs (floor from `policies/group/neb-policy.md` §2.6 — ADR-0174 records
 * only the 0143 CHECK rebuild) and the combined-population CHECK are enforced on
 * insert; the anonymized view is recreated, exposes both headcounts and no
 * medians; and the foreign keys stay clean. The ROLLBACK-SQL block's window
 * guard is executed, not just read.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import { harmonizationAnnualCostDelta } from "../../app/web-next/lib/comp-harmonization.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const TARGET = files.find((f) => f.startsWith("0207_")) ?? "";
if (!TARGET) throw new Error("migration 0207 (comp_benchmark per-side headcounts) is missing from db/migrations");
const MIGRATION_SQL = readFileSync(join(DIR, TARGET), "utf-8");

// Statement-by-statement like runMigrations (ADR-0163): bun:sqlite's
// multi-statement db.run() swallows errors raised by non-final statements, so
// the CHECK-guarded statements must be driven the way the real runner drives them.
const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};

function applyBefore(db: Database): void {
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of files) {
    if (f >= TARGET) break;
    runSql(db, readFileSync(join(DIR, f), "utf-8"));
  }
}

const seedProject = (db: Database) =>
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES ('p1','P-1','2026-01-01')");

/** Pre-0207 shape: one ambiguous `headcount`, stored annual_cost_delta produced by the old formula. */
const seedLegacy = (
  db: Database,
  id: string,
  headcount: number,
  targetMedian: number,
  acquirerMedian: number,
  storedDelta = 0,
) =>
  db.run(
    `INSERT INTO comp_benchmark (id, project_id, job_family, grade, headcount, target_median, acquirer_median, gap_pct, annual_cost_delta, evidence_ref)
     VALUES (?, 'p1', '생산운영', 'P4', ?, ?, ?, 0, ?, NULL)`,
    [id, headcount, targetMedian, acquirerMedian, storedDelta],
  );

/** Post-0207 insert helper, two sides explicit. */
const insertRow = (db: Database, id: string, acquirerHeads: number, targetHeads: number) =>
  db.run(
    `INSERT INTO comp_benchmark (id, project_id, job_family, grade, acquirer_headcount, target_headcount, target_median, acquirer_median, gap_pct, annual_cost_delta)
     VALUES (?, 'p1', '생산운영', 'P4', ?, ?, 78000000, 70000000, 10.26, 64000000)`,
    [id, acquirerHeads, targetHeads],
  );

function migrated(): Database {
  const db = new Database(":memory:");
  applyBefore(db);
  seedProject(db);
  db.transaction(() => runSql(db, MIGRATION_SQL))();
  return db;
}

const columnNames = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

describe("migration 0207 — comp_benchmark per-side headcounts", () => {
  test("the table carries both headcounts and no longer carries the single headcount", () => {
    const db = migrated();
    const cols = columnNames(db, "comp_benchmark");
    expect(cols).toContain("acquirer_headcount");
    expect(cols).toContain("target_headcount");
    expect(cols).not.toContain("headcount");
    // Every other column survives in place.
    expect(cols).toEqual([
      "id",
      "project_id",
      "job_family",
      "grade",
      "acquirer_headcount",
      "target_headcount",
      "target_median",
      "acquirer_median",
      "gap_pct",
      "annual_cost_delta",
      "evidence_ref",
    ]);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // The project index is recreated against the rebuilt table.
    const indexes = (db.query("PRAGMA index_list(comp_benchmark)").all() as { name: string }[]).map((i) => i.name);
    expect(indexes).toContain("idx_comp_benchmark_project");
    // The FK to md_project survives the rebuild.
    expect((db.query("PRAGMA foreign_key_list(comp_benchmark)").all() as { table: string }[])[0]?.table).toBe(
      "md_project",
    );
  });

  test("legacy rows backfill as target-side with acquirer_headcount = 0", () => {
    const db = new Database(":memory:");
    applyBefore(db);
    seedProject(db);
    seedLegacy(db, "legacy-acq-higher", 8, 70_000_000, 78_000_000, 0);
    seedLegacy(db, "legacy-tgt-higher", 12, 85_000_000, 78_000_000, 84_000_000);
    db.transaction(() => runSql(db, MIGRATION_SQL))();

    const rows = db
      .query("SELECT id, acquirer_headcount, target_headcount, annual_cost_delta FROM comp_benchmark ORDER BY id")
      .all() as { id: string; acquirer_headcount: number; target_headcount: number; annual_cost_delta: number }[];
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.acquirer_headcount).toBe(0);
    expect(rows.find((r) => r.id === "legacy-acq-higher")).toEqual({
      id: "legacy-acq-higher",
      acquirer_headcount: 0,
      target_headcount: 8,
      // The stored 0 the old formula wrote is REPLACED: (78 − 70) × 8 = 64M.
      annual_cost_delta: 64_000_000,
    });
    expect(rows.find((r) => r.id === "legacy-tgt-higher")).toEqual({
      id: "legacy-tgt-higher",
      acquirer_headcount: 0,
      target_headcount: 12,
      // The design's stated consequence (§5.3): under the target-side reading a
      // target-higher legacy row recomputes to 0 — the acquiree already sits at
      // the floor — and stays flagged for re-entry rather than silently keeping
      // the 84M the old formula stored.
      annual_cost_delta: 0,
    });
    // The recomputed column is an integer, not a float artifact of the ROUND().
    for (const r of rows) {
      expect(typeof r.annual_cost_delta).toBe("number");
      expect(Number.isInteger(r.annual_cost_delta)).toBe(true);
    }
  });

  test("the SQL backfill delta equals the lib delta on the same fixture", () => {
    const cases: Array<[number, number, number]> = [
      [8, 70_000_000, 78_000_000],
      [12, 85_000_000, 78_000_000],
      [5, 78_000_000, 78_000_000],
      [37, 51_234_567, 96_765_432],
    ];
    const db = new Database(":memory:");
    applyBefore(db);
    seedProject(db);
    cases.forEach(([heads, target, acquirer], i) => {
      seedLegacy(db, `c${i}`, heads, target, acquirer);
    });
    db.transaction(() => runSql(db, MIGRATION_SQL))();

    cases.forEach(([heads, target, acquirer], i) => {
      const stored = db
        .query("SELECT acquirer_headcount, target_headcount, annual_cost_delta FROM comp_benchmark WHERE id = ?")
        .get(`c${i}`) as {
        acquirer_headcount: number;
        target_headcount: number;
        annual_cost_delta: number;
      };
      expect(stored.annual_cost_delta).toBe(
        harmonizationAnnualCostDelta(target, acquirer, stored.acquirer_headcount, stored.target_headcount),
      );
      expect(stored.annual_cost_delta).toBe(harmonizationAnnualCostDelta(target, acquirer, 0, heads));
    });
  });

  test("per-side k-anonymity: 1..4 on either side is rejected, 5 is accepted", () => {
    const db = migrated();
    expect(() => insertRow(db, "a1", 1, 8)).toThrow(/CHECK/);
    expect(() => insertRow(db, "a4", 4, 8)).toThrow(/CHECK/);
    expect(() => insertRow(db, "t1", 8, 1)).toThrow(/CHECK/);
    expect(() => insertRow(db, "t4", 8, 4)).toThrow(/CHECK/);
    insertRow(db, "ok55", 5, 5);
    insertRow(db, "ok5-8", 5, 8);
    // The schema admits the acquiree-only special case (legacy backfill shape)...
    insertRow(db, "legacy-shape", 0, 5);
    expect((db.query("SELECT COUNT(*) c FROM comp_benchmark").get() as { c: number }).c).toBe(3);
  });

  test("the combined-population CHECK rejects an all-zero row", () => {
    const db = migrated();
    expect(() => insertRow(db, "zero", 0, 0)).toThrow(/CHECK/);
  });

  test("v_comp_anonymized is recreated with both headcounts and no medians", () => {
    const db = new Database(":memory:");
    applyBefore(db);
    seedProject(db);
    seedLegacy(db, "v1", 8, 70_000_000, 78_000_000);
    db.transaction(() => runSql(db, MIGRATION_SQL))();
    const cols = columnNames(db, "v_comp_anonymized");
    expect(cols).toContain("acquirer_headcount");
    expect(cols).toContain("target_headcount");
    expect(cols).not.toContain("target_median");
    expect(cols).not.toContain("acquirer_median");
    expect(cols).not.toContain("headcount");
    expect(db.query("SELECT id, acquirer_headcount, target_headcount FROM v_comp_anonymized").all()).toEqual([
      { id: "v1", acquirer_headcount: 0, target_headcount: 8 },
    ]);
  });

  test("no row is lost or duplicated by the rebuild", () => {
    const db = new Database(":memory:");
    applyBefore(db);
    seedProject(db);
    for (let i = 0; i < 25; i++) seedLegacy(db, `r${i}`, 5 + i, 70_000_000 + i, 78_000_000);
    const before = (db.query("SELECT COUNT(*) c FROM comp_benchmark").get() as { c: number }).c;
    db.transaction(() => runSql(db, MIGRATION_SQL))();
    expect((db.query("SELECT COUNT(*) c FROM comp_benchmark").get() as { c: number }).c).toBe(before);
    expect((db.query("SELECT COUNT(DISTINCT id) c FROM comp_benchmark").get() as { c: number }).c).toBe(before);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});

// The rollback block is executable SQL inside comments (the 0206 convention). The
// window guard is the part that matters: in-place rollback stays legal only while
// the table holds exactly the backfilled legacy rows.
function rollbackSql(): string {
  const lines = MIGRATION_SQL.split("\n");
  const start = lines.findIndex((l) => l.includes("ROLLBACK-SQL-BEGIN"));
  const end = lines.findIndex((l) => l.includes("ROLLBACK-SQL-END"));
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return lines
    .slice(start + 1, end)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
}

describe("migration 0207 — reversible with a window guard (ADR-0014)", () => {
  test("the file is tagged conditional and carries the pre/post hook notes", () => {
    expect(MIGRATION_SQL.startsWith("-- 0207_comp_benchmark_per_side_headcount.sql")).toBe(true);
    expect(MIGRATION_SQL).toContain("-- @reversible: conditional");
    expect(MIGRATION_SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(MIGRATION_SQL).toContain("-- ROLLBACK-SQL-END");
    expect(MIGRATION_SQL).toContain("Pre-hook");
    expect(MIGRATION_SQL).toContain("Post-hook");
  });

  test("rollback restores the single-headcount table while only legacy rows exist", () => {
    const db = new Database(":memory:");
    applyBefore(db);
    seedProject(db);
    seedLegacy(db, "l1", 8, 70_000_000, 78_000_000);
    db.transaction(() => runSql(db, MIGRATION_SQL))();
    db.transaction(() => runSql(db, rollbackSql()))();
    expect(columnNames(db, "comp_benchmark")).toContain("headcount");
    expect(columnNames(db, "comp_benchmark")).not.toContain("acquirer_headcount");
    expect(db.query("SELECT id, headcount FROM comp_benchmark").all()).toEqual([{ id: "l1", headcount: 8 }]);
    expect(columnNames(db, "v_comp_anonymized")).toContain("headcount");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("the guard aborts the rollback once any row models an acquirer population", () => {
    const db = migrated();
    insertRow(db, "post-0207", 12, 8);
    expect(() => db.transaction(() => runSql(db, rollbackSql()))()).toThrow();
    // Nothing rolled back: the two-column table is still there.
    expect(columnNames(db, "comp_benchmark")).toContain("acquirer_headcount");
    expect((db.query("SELECT COUNT(*) c FROM comp_benchmark WHERE id = 'post-0207'").get() as { c: number }).c).toBe(1);
  });
});
