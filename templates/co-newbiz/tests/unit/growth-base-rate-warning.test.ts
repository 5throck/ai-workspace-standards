// @version 1.0.0
/**
 * ADR-0018 growth base-rate p90 warning (T-20261209-005). A growth assumption
 * whose value exceeds the sourced p90 for its reference class returns an
 * advisory base_rate_warning carrying the p50/p90/source; a value inside the
 * band, a class with no sourced row, or no class at all never fabricates one.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-growth-base-rate.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { recordAssumption } = await import("../../db/lib/assumption.ts");
const { assessGrowthAgainstBaseRates } = await import("../../db/lib/growth-base-rate.ts");
const { recordBusinessCaseParams } = await import("../../app/web-next/lib/business-case-generator.ts");
const { createProject } = await import("../../db/repositories/project.repository.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = "2026-12-09T09:00:00.000Z";
const CLASS = "gf.market.growth";
let projectId: string;
let runId: string;

beforeAll(() => {
  projectId = createProject("NP-GBR-1").id;
  runId = ulid();
  db.run("INSERT INTO run (id, project_id, label, input_hash, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    runId,
    projectId,
    "growth test",
    "h",
    "analyst",
    NOW,
  ]);
  db.run(
    `INSERT INTO base_rate (id, reference_class_key, metric, unit, sample_size, p10, p50, p90, source, verified_on,
                            maintainer, evidence_kind, note, imported_by, imported_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      CLASS,
      "growth",
      "ratio",
      12,
      0.01,
      0.05,
      0.2,
      "internal PM-001",
      "2026-10-01",
      "risk-officer",
      "internal_post_mortem",
      null,
      "analyst",
      NOW,
    ],
  );
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

describe("base-rate p90 comparison", () => {
  test("above p90 yields the advisory warning with provenance", () => {
    const a = assessGrowthAgainstBaseRates(db, {
      referenceClassKey: CLASS,
      value: 0.35,
      assumptionKey: "bc.growth_override",
    });
    expect(a).toMatchObject({ status: "compared", warn: true, p90: 0.2, p50: 0.05 });
    expect(a.warning).toMatchObject({
      code: "base_rate_warning",
      severity: "advisory",
      value: 0.35,
      p90: 0.2,
      reference_class_key: CLASS,
      metric: "growth",
      source: "internal PM-001",
      verified_on: "2026-10-01",
    });
    expect(a.warning?.message).toMatch(/risk-officer sign-off/);
  });

  test("inside the band and no-sourced-row are distinguishable and never fabricate a warning", () => {
    expect(assessGrowthAgainstBaseRates(db, { referenceClassKey: CLASS, value: 0.1 })).toMatchObject({
      status: "compared",
      warn: false,
      p90: 0.2,
    });
    expect(assessGrowthAgainstBaseRates(db, { referenceClassKey: "gf.nope", value: 9 })).toMatchObject({
      status: "not_available",
      warn: false,
      warning: null,
    });
    // A different metric has no row -> not_available, not the growth band.
    expect(assessGrowthAgainstBaseRates(db, { referenceClassKey: CLASS, value: 9, metric: "capex" }).status).toBe(
      "not_available",
    );
  });
});

describe("assumption write wiring", () => {
  test("a p90-crossing growth write returns the warning and names it in the audit", () => {
    const row = recordAssumption(db, {
      runId,
      assumptionKey: "bc.growth_override",
      kind: "user",
      value: 0.35,
      asOf: "2026-12-09",
      actor: "analyst",
      now: NOW,
      referenceClassKey: CLASS,
    });
    expect(row.value).toBe(0.35);
    expect(row.baseRateWarning).toMatchObject({ code: "base_rate_warning", p90: 0.2 });

    const audit = db
      .query(
        "SELECT target FROM audit_log WHERE action = 'assumption_set' AND target LIKE '%base_rate_warning%' ORDER BY created_at DESC LIMIT 1",
      )
      .get() as { target: string } | undefined;
    expect(audit?.target ?? "").toContain(":bc.growth_override:user:base_rate_warning(p90=0.2)");
  });

  test("no reference class -> no comparison; non-growth keys are not checked", () => {
    const noClass = recordAssumption(db, {
      runId,
      assumptionKey: "bc.growth_override",
      kind: "user",
      value: 0.35,
      asOf: "2026-12-09",
      actor: "analyst",
      now: NOW,
    });
    expect(noClass.baseRateWarning).toBeNull();
    const nonGrowth = recordAssumption(db, {
      runId,
      assumptionKey: "bc.opex_ratio",
      kind: "user",
      value: 0.35,
      asOf: "2026-12-09",
      actor: "analyst",
      now: NOW,
      referenceClassKey: CLASS,
    });
    expect(nonGrowth.baseRateWarning).toBeNull();
  });

  test("the business-case params session surfaces the warning on its result", async () => {
    const result = await recordBusinessCaseParams(db as never, {
      projectId,
      params: { growth_override: 0.4 },
      rationale: "p90 crossing test",
      actor: "analyst",
      now: NOW,
      referenceClassKey: CLASS,
    });
    expect(result.written).toContain("bc.growth_override");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ code: "base_rate_warning", value: 0.4, p90: 0.2 });
  });
});
