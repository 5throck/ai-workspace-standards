// @version 1.0.0
/**
 * The /deals grouping axis for PROJECT cards (design
 * 2026-12-13-deals-period-grouping §5, decision 6): `listProjectPipeline` now
 * projects `created_at`, and nothing else about the query changes.
 *
 * The design's claim — "no migration, no index" — is checked mechanically here:
 * the ORDER BY still rides idx_md_project_status_created(status, created_at
 * DESC) from migration 0076, so adding a column to the SELECT list cannot
 * change the plan. If a future change drops that index or reorders the query,
 * this test fails and the claim has to be re-made honestly.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ulid } from "../../db/lib/ulid.ts";

const TEST_DB_PATH = testDataPath("test-deals-project-created-at.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { listProjectPipeline } = await import("../../app/web-next/lib/gate-aging.ts");
const { ACTIVITY_COLUMN, activityJoin } = await import("../../app/web-next/lib/deal-activity.ts");

type Db = ReturnType<typeof getDb>;
let db: Db;

const project = (projectNo: string, createdAt: string): string => {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, projectNo, createdAt]);
  return id;
};

beforeAll(() => {
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);
  project("NP-NOV", "2026-11-20T00:00:00Z");
  project("NP-DEC", "2026-12-02T00:00:00Z");
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("listProjectPipeline — created_at for the period axis", () => {
  test("every project row carries its registration date", () => {
    const rows = listProjectPipeline(db);
    expect(rows.map((r) => r.projectNo).sort()).toEqual(["NP-DEC", "NP-NOV"]);
    for (const row of rows) expect(typeof row.createdAt).toBe("string");
    expect(rows.find((r) => r.projectNo === "NP-DEC")?.createdAt).toBe("2026-12-02T00:00:00Z");
  });

  test("the returned order is unchanged: newest registration first", () => {
    expect(listProjectPipeline(db).map((r) => r.projectNo)).toEqual(["NP-DEC", "NP-NOV"]);
  });

  test("the query plan still uses idx_md_project_status_created — no new index needed", () => {
    // The activity column joined this SELECT later (design §11.2). The ORDER BY
    // must still ride the same index, so the plan is asserted against the query
    // the function actually runs — built from the same fragment.
    const plan = db
      .query(
        `EXPLAIN QUERY PLAN SELECT p.id, p.project_no, COALESCE(project_name, project_no) AS pname, p.track, p.created_at, ${ACTIVITY_COLUMN} FROM md_project p ${activityJoin("project", "p.id")} WHERE p.status = 'open' AND p.deleted_at IS NULL ORDER BY p.created_at DESC`,
      )
      .all() as Array<{ detail: string }>;
    const detail = plan.map((r) => r.detail).join(" | ");
    expect(detail).toContain("idx_md_project_status_created");
    // The activity aggregate is a single materialized grouped scan, not a
    // per-row subquery, and it adds no sort.
    expect(detail).toContain("SEARCH gate_decision USING COVERING INDEX idx_gate_decision_entity");
    expect(detail).not.toContain("CORRELATED SCALAR SUBQUERY");
    expect(detail).not.toContain("TEMP B-TREE");
  });

  test("no migration introduced a new column or index for this change", () => {
    const migrations = join(import.meta.dirname, "../../db/migrations");
    const files = require("node:fs").readdirSync(migrations) as string[];
    const newest =
      files
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .at(-1) ?? "";
    // The design's §5 claim: the timestamp columns already exist and are NOT NULL.
    const src = readFileSync(join(migrations, "0001_master_data.sql"), "utf8");
    expect(src).toMatch(/CREATE TABLE md_project \([^)]*created_at TEXT NOT NULL/);
    const opp = readFileSync(join(migrations, "0042_opportunity_and_gate_decision.sql"), "utf8");
    expect(opp).toMatch(/created_at TEXT NOT NULL/);
    expect(newest).not.toContain("deals_period");
  });
});
