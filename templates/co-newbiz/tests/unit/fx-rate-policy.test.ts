// @version 1.0.0
/**
 * ADR-0041 FX rate-type policy + per-run rate snapshot (T-20261209-004,
 * migration 0205). Proves:
 *   - fx_policy declares a rate type per item category (seeded, overridable);
 *   - a run's applied rate is persisted with source + rate_type;
 *   - a LATER reference-rate change does not rewrite the earlier run's row
 *     (run immutability, ADR-0005) — the reproduction property the ADR asks for.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-fx-rate-policy.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const fxp = await import("../../db/lib/fx-rate-policy.ts");
const NOW = "2026-12-09T09:00:00.000Z";
const PROJECT_ID = "proj-fx-1";

let runOld: string;
let runNew: string;

beforeAll(() => {
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [PROJECT_ID, "NP-FX-1", NOW]);
  db.run("INSERT INTO run (id, project_id, label, input_hash, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    "run-fx-old",
    PROJECT_ID,
    "old",
    "h1",
    "analyst",
    NOW,
  ]);
  db.run("INSERT INTO run (id, project_id, label, input_hash, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    "run-fx-new",
    PROJECT_ID,
    "new",
    "h2",
    "analyst",
    NOW,
  ]);
  runOld = "run-fx-old";
  runNew = "run-fx-new";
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

describe("fx_policy rate type per item category", () => {
  test("migration 0205 seeds one policy row per category (0215 adds market_sizing)", () => {
    const rows = db.query("SELECT scope, rate_type FROM fx_policy ORDER BY scope").all();
    expect(rows).toEqual([
      { scope: "balance_sheet", rate_type: "period_end" },
      { scope: "consideration", rate_type: "transaction_date" },
      { scope: "market_sizing", rate_type: "transaction_date" },
      { scope: "pl", rate_type: "period_average" },
    ]);
  });

  test("resolves ADR-0041 defaults / the declared policy row", () => {
    expect(fxp.resolveFxRateType(db, "pl")).toMatchObject({ rate_type: "period_average", source: "policy" });
    expect(fxp.resolveFxRateType(db, "balance_sheet")).toMatchObject({ rate_type: "period_end", source: "policy" });
    expect(fxp.resolveFxRateType(db, "consideration")).toMatchObject({
      rate_type: "transaction_date",
      source: "policy",
    });
    expect(() => fxp.resolveFxRateType(db, "planet")).toThrow(fxp.FxPolicyError);
  });

  test("a declared policy row overrides the category default", () => {
    db.run("UPDATE fx_policy SET rate_type = 'transaction_date' WHERE scope = 'balance_sheet'");
    expect(fxp.resolveFxRateType(db, "balance_sheet")).toMatchObject({
      rate_type: "transaction_date",
      source: "policy",
    });
    db.run("UPDATE fx_policy SET rate_type = 'period_end' WHERE scope = 'balance_sheet'");
  });
});

describe("per-run rate snapshot", () => {
  test("a later reference-rate change does not rewrite the earlier run's applied rate", () => {
    const old = fxp.recordFxRateSnapshot(db, {
      runId: runOld,
      currency: "usd",
      rateType: "transaction_date",
      rate: 1400,
      source: "default",
      sourceRef: "entry_market_fx:opp-1",
      actor: "analyst",
      now: NOW,
    });
    expect(old).toMatchObject({ currency: "USD", rate: 1400, rate_type: "transaction_date", source: "default" });

    // The person later confirms a different reference rate on a NEW run.
    fxp.recordFxRateSnapshot(db, {
      runId: runNew,
      currency: "USD",
      rateType: "transaction_date",
      rate: 1500,
      source: "person",
      actor: "analyst",
      now: NOW,
    });

    expect(fxp.getFxRateSnapshot(db, runOld, "USD", "transaction_date")).toMatchObject({
      rate: 1400,
      source: "default",
    });
    expect(fxp.getFxRateSnapshot(db, runNew, "USD", "transaction_date")).toMatchObject({
      rate: 1500,
      source: "person",
    });
  });

  test("the identical write is idempotent; a different rate on the same run is refused", () => {
    const again = fxp.recordFxRateSnapshot(db, {
      runId: runOld,
      currency: "USD",
      rateType: "transaction_date",
      rate: 1400,
      source: "default",
      actor: "analyst",
      now: NOW,
    });
    expect(again.rate).toBe(1400);
    expect(fxp.listFxRateSnapshotsForRun(db, runOld)).toHaveLength(1);

    expect(() =>
      fxp.recordFxRateSnapshot(db, {
        runId: runOld,
        currency: "USD",
        rateType: "transaction_date",
        rate: 1500,
        source: "person",
        actor: "analyst",
        now: NOW,
      }),
    ).toThrow(/immutable/);
    expect(fxp.getFxRateSnapshot(db, runOld, "USD", "transaction_date")?.rate).toBe(1400);
  });

  test("scope-aware write resolves the rate type from fx_policy and audits", () => {
    const row = fxp.recordFxRateSnapshotForScope(db, {
      runId: runNew,
      currency: "EUR",
      scope: "balance_sheet",
      rate: 1550,
      source: "person",
      actor: "analyst",
      now: NOW,
    });
    expect(row.rate_type).toBe("period_end");
    const audit = db
      .query("SELECT action, target FROM audit_log WHERE action = 'fx_rate_snapshotted' AND target LIKE ?")
      .get(`%${runNew}:EUR:period_end%`);
    expect(audit).toMatchObject({ action: "fx_rate_snapshotted" });
  });

  test("an unsourced rate is never recorded", () => {
    expect(() =>
      fxp.recordFxRateSnapshot(db, {
        runId: runNew,
        currency: "GBP",
        rateType: "transaction_date",
        rate: 1700,
        source: "  ",
        actor: "analyst",
        now: NOW,
      }),
    ).toThrow(/source is required/);
  });
});
