// @version 1.0.0
// Training scenario ledger migration 0230 shape + row_ref helper parity + plan/guard unit checks.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-rowref-"));
const DB_PATH = join(DIR, "training.sqlite");
const SAVED_DEPLOYMENT_PROFILE = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
process.env.CO_NEWBIZ_DB_PATH = DB_PATH;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";

const MIGRATION_PATH = join(import.meta.dirname, "..", "..", "db", "migrations", "0230_training_scenarios.sql");
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, "utf8");

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { RETENTION_EXCLUDED_TABLES } = await import("../../db/lib/retention-registry.ts");
const { canonicalRowRef, rowRefSql, pkColumns } = await import("../../app/web-next/lib/training/row-ref.ts");
const { computeTrainingPlan } = await import("../../app/web-next/lib/training/plan.ts");
const { applyTrainingScenario } = await import("../../app/web-next/lib/training/engine.ts");
const { TrainingProfileRequiredError } = await import("../../app/web-next/lib/training/profile.ts");

beforeEach(() => {
  process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "training";
});

afterEach(() => {
  if (SAVED_DEPLOYMENT_PROFILE === undefined) delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
  else process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = SAVED_DEPLOYMENT_PROFILE;
});

beforeAll(() => {
  resetDb();
  runMigrations(DB_PATH);
  getDb(DB_PATH);
});

afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

describe("migration 0230 training scenario ledger", () => {
  test("is additive and reversible with rollback SQL", () => {
    expect(MIGRATION_SQL).toContain("@reversible: true");
    expect(MIGRATION_SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(MIGRATION_SQL).toContain("DROP TABLE IF EXISTS training_scenario_account");
    expect(MIGRATION_SQL).toContain("DROP TABLE IF EXISTS training_scenario_owned_row");
    expect(MIGRATION_SQL).toContain("DROP TABLE IF EXISTS training_scenario_run");
  });

  test("creates the three ledger tables, columns, indexes and partial unique active index", () => {
    const db = getDb(DB_PATH) as Database;
    const tables = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'training_scenario_%'").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(tables.sort()).toEqual([
      "training_scenario_account",
      "training_scenario_owned_row",
      "training_scenario_run",
    ]);
    const cols = (table: string) =>
      (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    expect(cols("training_scenario_run")).toEqual([
      "id",
      "run_seq",
      "scenario_id",
      "scenario_version",
      "track",
      "learners",
      "mode",
      "checkpoint",
      "status",
      "manifest_hash",
      "plan_hash",
      "requested_locale",
      "applied_by",
      "applied_at",
      "removed_by",
      "removed_at",
      "backup_ref",
      "counts_json",
      "retained_json",
      "replaces_run_id",
      "created_at",
      "updated_at",
    ]);
    expect(cols("training_scenario_owned_row")).toContain("row_ref");
    expect(cols("training_scenario_owned_row")).toContain("pk_json");
    expect(cols("training_scenario_owned_row")).toContain("disposition");
    expect(cols("training_scenario_account")).toContain("account_kind");
    expect(cols("training_scenario_account")).toContain("learner_no");

    const indexes = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE '%training%'").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(indexes).toContain("ux_training_run_active");
    expect(indexes).toContain("idx_training_run_status_scenario");
    expect(indexes).toContain("idx_training_run_track_status");
    expect(indexes).toContain("idx_training_owned_reverse");
    expect(indexes).toContain("idx_training_owned_module");
    expect(indexes).toContain("idx_training_account_user");
    const partial = db
      .query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'ux_training_run_active'")
      .get() as { sql: string };
    expect(partial.sql.toLowerCase()).toContain("where status = 'active'");
  });

  test("ledger tables are registered as retention-excluded and validate table_name on insert", () => {
    expect(RETENTION_EXCLUDED_TABLES.training_scenario_run).toContain("ADR-0238");
    expect(RETENTION_EXCLUDED_TABLES.training_scenario_owned_row).toContain("ADR-0238");
    expect(RETENTION_EXCLUDED_TABLES.training_scenario_account).toContain("ADR-0238");
    const db = getDb(DB_PATH) as Database;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO md_locale (code, status, synced_at) VALUES ('ko','active',?)
       ON CONFLICT(code) DO UPDATE SET status='active'`,
      [now],
    );
    db.run(
      `INSERT INTO training_scenario_run (id, run_seq, scenario_id, scenario_version, track, learners, mode, status,
         manifest_hash, plan_hash, requested_locale, applied_by, applied_at, counts_json, created_at, updated_at)
       VALUES ('run-shape-1', 9001, 'bf-s1-s12', '1.0.0', 'brownfield', 1, 'showcase', 'active', 'm', 'p', 'ko', 'admin', ?, '{}', ?, ?)`,
      [now, now, now],
    );
    expect(() =>
      db.run(
        `INSERT INTO training_scenario_owned_row
           (run_id, table_name, pk_json, row_ref, module_id, disposition, created_at, updated_at)
         VALUES ('run-shape-1', 'table_that_does_not_exist', '{"id":"x"}', 'x', 'm', 'active', ?, ?)`,
        [now, now],
      ),
    ).toThrow(/must name an existing table/i);
    // partial unique active index: a second active run for the same scenario is rejected
    expect(() =>
      db.run(
        `INSERT INTO training_scenario_run (id, run_seq, scenario_id, scenario_version, track, learners, mode, status,
           manifest_hash, plan_hash, requested_locale, applied_by, applied_at, counts_json, created_at, updated_at)
         VALUES ('run-shape-2', 9002, 'bf-s1-s12', '1.0.0', 'brownfield', 1, 'showcase', 'active', 'm', 'p', 'ko', 'admin', ?, '{}', ?, ?)`,
        [now, now, now],
      ),
    ).toThrow(/UNIQUE/i);
    db.run("DELETE FROM training_scenario_owned_row WHERE run_id = 'run-shape-1'");
    db.run("DELETE FROM training_scenario_run WHERE id = 'run-shape-1'");
  });
});

describe("row_ref canonical helper", () => {
  test("single and composite keys", () => {
    expect(canonicalRowRef(["abc"])).toBe("abc");
    expect(canonicalRowRef(["p1", "u1"])).toBe("p1\u001fu1");
    expect(rowRefSql("o", "gate_decision", ["id"])).toBe("o.id");
    expect(rowRefSql("pm", "project_member", ["project_id", "user_id"])).toBe(
      "pm.project_id || char(31) || pm.user_id",
    );
    expect(() => rowRefSql("", "gate_decision", [])).toThrow();
    expect(() => canonicalRowRef([])).toThrow();
  });

  test("PK columns come from PRAGMA table_info pk order", () => {
    const db = getDb(DB_PATH) as Database;
    expect(pkColumns(db, "gate_decision")).toEqual(["id"]);
    expect(pkColumns(db, "project_member")).toEqual(["project_id", "user_id"]);
    expect(pkColumns(db, "localized_content")).toEqual(["id"]);
  });
});

describe("plan hash stability, dry-run purity and profile guard", () => {
  test("plan is pure and hash-stable; locales are validated against md_locale", () => {
    const db = getDb(DB_PATH);
    const before = {
      runs: (db.query("SELECT COUNT(*) n FROM training_scenario_run").get() as { n: number }).n,
      ledger: (db.query("SELECT COUNT(*) n FROM training_scenario_owned_row").get() as { n: number }).n,
      audit: (db.query("SELECT COUNT(*) n FROM audit_log").get() as { n: number }).n,
    };
    const p1 = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko", learners: 3 });
    const p2 = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko" });
    expect(p1.plan_hash).toBe(p2.plan_hash);
    expect(p1.learners).toBe(1); // showcase forced to 1
    expect(p1.allowed).toBe(true);
    expect(p1.blockers).toEqual([]);
    expect(p1.accounts.count).toBe(10);
    expect(p1.accounts.create_count).toBe(10);
    expect(p1.accounts.planned.map((a) => a.user_id)).toEqual(
      expect.arrayContaining([
        "trn-bf-s1-s12-lead",
        "trn-bf-s1-s12-admin",
        "trn-bf-s1-s12-viewer",
        "trn-bf-s1-s12-entity-reviewer",
        "trn-bf-s1-s12-group-reviewer",
      ]),
    );
    const unregistered = computeTrainingPlan(db, { scenarioId: "gf-s1-s12", locale: "xx" });
    expect(unregistered.locale_registered).toBe(false);
    expect(unregistered.blockers.map((b) => b.code)).toContain("locale_not_registered");
    const after = {
      runs: (db.query("SELECT COUNT(*) n FROM training_scenario_run").get() as { n: number }).n,
      ledger: (db.query("SELECT COUNT(*) n FROM training_scenario_owned_row").get() as { n: number }).n,
      audit: (db.query("SELECT COUNT(*) n FROM audit_log").get() as { n: number }).n,
    };
    expect(after).toEqual(before);
  });

  test("standard profile refuses apply/remove/reset with training_profile_required and plan shows blocker", async () => {
    const saved = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
    process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "standard";
    try {
      const db = getDb(DB_PATH);
      const plan = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko" });
      expect(plan.allowed).toBe(false);
      expect(plan.blockers.map((b) => b.code)).toContain("training_profile_required");
      await expect(
        applyTrainingScenario({ scenarioId: "bf-s1-s12", actor: "admin", planHash: plan.plan_hash }),
      ).rejects.toMatchObject({ code: "training_profile_required", status: 403 });
      const { removeTrainingScenario, resetTrainingScenario } = await import(
        "../../app/web-next/lib/training/engine.ts"
      );
      expect(() => removeTrainingScenario({ runId: "missing", actor: "admin" })).toThrow(
        /training_profile|CO_NEWBIZ_DEPLOYMENT_PROFILE|training profile/i,
      );
      expect(() => {
        try {
          removeTrainingScenario({ runId: "missing", actor: "admin" });
        } catch (e) {
          throw e;
        }
      }).toThrow();
      await expect(resetTrainingScenario({ runId: "missing", actor: "admin" })).rejects.toBeInstanceOf(
        TrainingProfileRequiredError,
      );
      // refused before any DB mutation
      expect((db.query("SELECT COUNT(*) n FROM training_scenario_run").get() as { n: number }).n).toBe(0);
    } finally {
      process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = saved ?? "training";
    }
  });

  test("account collision against a real account refuses apply without touching it", async () => {
    const db = getDb(DB_PATH);
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO app_user (id, user_id, display_name, role, status, password_salt, password_hash,
                             password_iterations, must_change_password, created_at)
       VALUES ('real-user-id-1', 'trn-gf-s1-s12-lead', 'Real Person', 'analyst', 'active', 's', 'h', 1, 0, ?)`,
      [now],
    );
    const plan = computeTrainingPlan(db, { scenarioId: "gf-s1-s12", locale: "ko" });
    expect(plan.allowed).toBe(false);
    const collision = plan.blockers.find((b) => b.code === "account_collision");
    expect(collision).toBeTruthy();
    expect(collision?.details?.user_ids).toEqual(["trn-gf-s1-s12-lead"]);
    await expect(
      applyTrainingScenario({ scenarioId: "gf-s1-s12", actor: "admin", planHash: plan.plan_hash }),
    ).rejects.toMatchObject({ code: "account_collision", status: 409 });
    const real = db.query("SELECT display_name, status FROM app_user WHERE user_id = 'trn-gf-s1-s12-lead'").get() as {
      display_name: string;
      status: string;
    };
    expect(real).toEqual({ display_name: "Real Person", status: "active" });
    expect(db.query("SELECT COUNT(*) n FROM training_scenario_run").get()).toEqual({ n: 0 });
    db.run("DELETE FROM app_user WHERE user_id = 'trn-gf-s1-s12-lead'");
  });
});
