// @version 1.1.0
// Practice checkpoint scenarios: catalog, numbered per-learner accounts,
// per-learner independent deal copies (memberships scoped, no cross-learner
// access), scenario deal namespace isolation, apply/remove/re-apply and reset
// for the S4/S5/S8/S11 checkpoints (temp DB, training profile, offline).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-practice-"));
const DB_PATH = join(DIR, "training.sqlite");
const BACKUP_DIR = join(DIR, "backups");
const SAVED_DEPLOYMENT_PROFILE = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
process.env.CO_NEWBIZ_DB_PATH = DB_PATH;
process.env.CO_NEWBIZ_BACKUP_DIR = BACKUP_DIR;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_LLM_API_KEY = "";
process.env.CO_NEWBIZ_LLM_MODEL = "";
process.env.DART_API_KEY = "";
process.env.TAVILY_API_KEY = "";
process.env.ECOS_API_KEY = "";
process.env.KRX_API_KEY = "";
process.env.WEB_SEARCH_DDG_ENABLED = "false";

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { evaluateProcess } = await import("../../app/web-next/lib/process-flow.ts");
const { getProjectIfVisible } = await import("../../db/repositories/project.repository.ts");
const { computeTrainingPlan } = await import("../../app/web-next/lib/training/plan.ts");
const { applyTrainingScenario, removeTrainingScenario, resetTrainingScenario } = await import(
  "../../app/web-next/lib/training/engine.ts"
);
const { listScenarioDefs, runIdPrefix, scenarioDealCopies } = await import(
  "../../app/web-next/lib/training/catalog.ts"
);

const ACTOR = "train-admin-practice";
let db: Database;

function n(sql: string, ...params: (string | number)[]): number {
  return Number((db.query(sql).get(...params) as { n: number }).n);
}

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
  db = getDb(DB_PATH);
});

afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

function expectCopyIsolation(
  scenarioId: string,
  track: "brownfield" | "greenfield",
  runSeq: number,
  learners: number,
): void {
  const prefix = runIdPrefix(track, runSeq);
  const learnerPersonas = ["lead", "analyst", "viewer", "entity-reviewer", "group-reviewer"];
  for (let nn = 1; nn <= learners; nn++) {
    const pad = String(nn).padStart(2, "0");
    const ownProject = `${prefix}-l${pad}-project`;
    const ownOpp = `${prefix}-l${pad}-opportunity`;
    expect(db.query("SELECT 1 FROM md_project WHERE id = ?").get(ownProject)).toBeTruthy();
    expect(db.query("SELECT 1 FROM opportunity WHERE id = ?").get(ownOpp)).toBeTruthy();
    for (const persona of learnerPersonas) {
      const userId = `trn-${scenarioId}-${persona}-${pad}`;
      const owned = db
        .query("SELECT project_role FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
        .get(ownProject, userId) as { project_role: string } | null;
      expect(owned, `${userId} membership on ${ownProject}`).toBeTruthy();
      expect(owned?.project_role).toBe(persona === "lead" ? "lead" : "member");
      for (let other = 1; other <= learners; other++) {
        if (other === nn) continue;
        const otherProject = `${prefix}-l${String(other).padStart(2, "0")}-project`;
        const cross = db
          .query("SELECT 1 FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL")
          .get(otherProject, userId);
        expect(cross, `${userId} must not access ${otherProject}`).toBeNull();
      }
    }
  }
  if (learners >= 2) {
    expect(getProjectIfVisible(`trn-${scenarioId}-lead-01`, `${prefix}-l01-project`)).toBeTruthy();
    expect(getProjectIfVisible(`trn-${scenarioId}-lead-01`, `${prefix}-l02-project`)).toBeNull();
    expect(getProjectIfVisible(`trn-${scenarioId}-lead-02`, `${prefix}-l02-project`)).toBeTruthy();
    expect(getProjectIfVisible(`trn-${scenarioId}-lead-02`, `${prefix}-l01-project`)).toBeNull();
  }
}

describe("practice checkpoint scenarios", () => {
  test("catalog exposes showcase + all seven practice checkpoints with distinct idPrefix", () => {
    const defs = listScenarioDefs();
    const ids = defs.map((d) => d.id);
    for (const id of [
      "bf-s1-s12",
      "gf-s1-s12",
      "bf-practice-s4",
      "bf-practice-s8",
      "bf-practice-s11",
      "gf-practice-s4",
      "gf-practice-s5",
      "gf-practice-s8",
      "gf-practice-s11",
    ]) {
      expect(ids).toContain(id);
    }
    const bf4 = defs.find((d) => d.id === "bf-practice-s4")!;
    expect(bf4.mode).toBe("practice");
    expect(bf4.checkpoint).toBe("S4");
    expect(bf4.idPrefix).toBe("trn-bf-p4");
    const bf8 = defs.find((d) => d.id === "bf-practice-s8")!;
    expect(bf8.checkpoint).toBe("S8");
    expect(bf8.idPrefix).toBe("trn-bf-p8");
    expect(bf8.expectedGates.opportunity).toEqual({ screening: "go", pre_fs: "go", target_screening: "go" });
    expect(bf8.expectedGates.project).toEqual({});
    const gf4 = defs.find((d) => d.id === "gf-practice-s4")!;
    expect(gf4.track).toBe("greenfield");
    expect(gf4.idPrefix).toBe("trn-gf-p4");
    const gf5 = defs.find((d) => d.id === "gf-practice-s5")!;
    expect(gf5.checkpoint).toBe("S5");
    expect(gf5.idPrefix).toBe("trn-gf-p5");
    expect(gf5.expectedGates.opportunity).toEqual({ screening: "go" });
    const gf8 = defs.find((d) => d.id === "gf-practice-s8")!;
    expect(gf8.checkpoint).toBe("S8");
    expect(gf8.idPrefix).toBe("trn-gf-p8");
    expect(gf8.expectedGates.opportunity).toEqual({ screening: "go", pre_fs: "go" });
    const bf11 = defs.find((d) => d.id === "bf-practice-s11")!;
    expect(bf11.checkpoint).toBe("S11");
    expect(bf11.idPrefix).toBe("trn-bf-p11");
  });

  test("bf-practice-s4: 2 learners get independent deal copies, isolated accounts, remove/re-apply/reset", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-practice-s4", locale: "ko", learners: 2 });
    expect(plan.allowed).toBe(true);
    expect(plan.learners).toBe(2);
    expect(plan.scenario.mode).toBe("practice");
    const learnerPlans = plan.accounts.planned.filter((a) => a.account_kind === "learner");
    expect(learnerPlans).toHaveLength(10);
    expect(learnerPlans.map((a) => a.user_id).sort()).toEqual(
      [
        "trn-bf-practice-s4-lead-01",
        "trn-bf-practice-s4-lead-02",
        "trn-bf-practice-s4-analyst-01",
        "trn-bf-practice-s4-analyst-02",
        "trn-bf-practice-s4-viewer-01",
        "trn-bf-practice-s4-viewer-02",
        "trn-bf-practice-s4-entity-reviewer-01",
        "trn-bf-practice-s4-entity-reviewer-02",
        "trn-bf-practice-s4-group-reviewer-01",
        "trn-bf-practice-s4-group-reviewer-02",
      ].sort(),
    );
    expect(new Set(learnerPlans.map((a) => a.learner_no))).toEqual(new Set([1, 2]));
    expect(plan.accounts.planned.find((a) => a.account_kind === "admin")?.user_id).toBe("trn-bf-practice-s4-admin");

    const res = await applyTrainingScenario({
      scenarioId: "bf-practice-s4",
      actor: ACTOR,
      learners: 2,
      locale: "ko",
      planHash: plan.plan_hash,
      backupDir: BACKUP_DIR,
    });
    expect(res.run.mode).toBe("practice");
    expect(res.run.track).toBe("brownfield");
    expect(res.run.checkpoint).toBe("S4");
    expect(res.run.learners).toBe(2);
    expect(res.run.status).toBe("active");
    expect(res.credentials).toHaveLength(11); // 5 personas x 2 learners + training admin
    expect(new Set(res.credentials.map((c) => c.temporary_password)).size).toBe(11);
    expect(res.credentials.map((c) => c.user_id)).toContain("trn-bf-practice-s4-lead-02");
    expect(res.credentials.map((c) => c.user_id)).not.toContain("trn-bf-practice-s4-lead");
    const bfPrefix = runIdPrefix("brownfield", res.run_seq);
    expect(res.verification.deal_copies).toEqual([
      { learner_no: 1, opportunity_id: `${bfPrefix}-l01-opportunity`, project_id: `${bfPrefix}-l01-project` },
      { learner_no: 2, opportunity_id: `${bfPrefix}-l02-opportunity`, project_id: `${bfPrefix}-l02-project` },
    ]);

    // Scenario-prefixed per-learner deal namespaces: two independent copies, no shared base copy.
    expect(db.query("SELECT 1 FROM opportunity WHERE id = ?").get(`${bfPrefix}-opportunity`)).toBeNull();
    expectCopyIsolation("bf-practice-s4", "brownfield", res.run_seq, 2);
    for (const pad of ["01", "02"]) {
      expect(
        db.query("SELECT 1 FROM route_decision WHERE opportunity_id = ?").get(`${bfPrefix}-l${pad}-opportunity`),
      ).toBeNull();
      const opp = evaluateProcess({ type: "opportunity", id: `${bfPrefix}-l${pad}-opportunity` });
      expect(opp.track).toBeNull(); // route decision is the open S4 learner act
      expect(opp.gateStatus).toEqual({});
    }
    expect(res.verification.opportunity_gate_status).toEqual({});

    // Numbered account rows are isolated per learner; credentials are never stored.
    const accRows = db
      .query(
        "SELECT user_id, learner_no, persona_key FROM training_scenario_account WHERE run_id = ? AND account_kind = 'learner' ORDER BY user_id",
      )
      .all(res.run_id) as Array<{ user_id: string; learner_no: number; persona_key: string }>;
    expect(accRows).toHaveLength(10);
    expect(accRows.every((r) => r.learner_no === 1 || r.learner_no === 2)).toBe(true);
    const learnerRow = db
      .query("SELECT learner_no, scenario_id FROM training_scenario_account WHERE run_id = ? AND user_id = ?")
      .get(res.run_id, "trn-bf-practice-s4-lead-01") as { learner_no: number; scenario_id: string };
    expect(learnerRow).toEqual({ learner_no: 1, scenario_id: "bf-practice-s4" });
    const user01 = db
      .query("SELECT status, must_change_password FROM app_user WHERE user_id = ?")
      .get("trn-bf-practice-s4-lead-01") as { status: string; must_change_password: number };
    expect(user01).toEqual({ status: "active", must_change_password: 1 });
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      n("SELECT COUNT(*) n FROM audit_log WHERE action = 'training.scenario.apply' AND actor_user_id = ?", ACTOR),
    ).toBeGreaterThan(0);

    // Another track's S4 practice checkpoint uses its own namespace and can be active at the same time.
    const gfPlan = computeTrainingPlan(db, { scenarioId: "gf-practice-s4", locale: "ko", learners: 1 });
    expect(gfPlan.allowed).toBe(true);
    const gfRes = await applyTrainingScenario({
      scenarioId: "gf-practice-s4",
      actor: ACTOR,
      locale: "ko",
      planHash: gfPlan.plan_hash,
    });
    expect(gfRes.run.track).toBe("greenfield");
    expect(gfRes.credentials).toHaveLength(6);
    const gfPrefix = runIdPrefix("greenfield", gfRes.run_seq);
    expect(db.query("SELECT 1 FROM opportunity WHERE id = ?").get(`${gfPrefix}-l01-opportunity`)).toBeTruthy();
    expect(evaluateProcess({ type: "opportunity", id: `${gfPrefix}-l01-opportunity` }).gateStatus).toEqual({});
    const gfRemove = removeTrainingScenario({ runId: gfRes.run_id, actor: ACTOR });
    expect(gfRemove.status).toBe("removed");
    expect(evaluateProcess({ type: "opportunity", id: `${bfPrefix}-l01-opportunity` }).gateStatus).toEqual({});

    // Remove, then re-apply: accounts are reset (not created), retained rows reused, copies rebuilt.
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.accounts_disabled.length).toBe(11);
    expect(rem.fk_violations).toBe(0);
    expect(
      (
        db.query("SELECT status FROM app_user WHERE user_id = ?").get("trn-bf-practice-s4-lead-02") as {
          status: string;
        }
      ).status,
    ).toBe("disabled");
    expect(
      n("SELECT COUNT(*) n FROM app_user_human_role WHERE user_id LIKE 'trn-bf-practice-s4-%' AND revoked_at IS NULL"),
    ).toBe(0);
    expect(
      n(
        "SELECT COUNT(*) n FROM project_member WHERE project_id IN (?,?) AND revoked_at IS NULL",
        `${bfPrefix}-l01-project`,
        `${bfPrefix}-l02-project`,
      ),
    ).toBe(0);

    const replan = computeTrainingPlan(db, { scenarioId: "bf-practice-s4", locale: "ko", learners: 2 });
    expect(replan.allowed).toBe(true);
    expect(replan.accounts.create_count).toBe(0);
    expect(replan.accounts.reset_count).toBe(11);
    const again = await applyTrainingScenario({
      scenarioId: "bf-practice-s4",
      actor: ACTOR,
      learners: 2,
      locale: "ko",
      planHash: replan.plan_hash,
    });
    expect(again.run.replaces_run_id).toBe(res.run_id);
    expect(again.run.status).toBe("active");
    expect(again.credentials).toHaveLength(11);
    expect(
      (
        db.query("SELECT status FROM app_user WHERE user_id = ?").get("trn-bf-practice-s4-lead-02") as {
          status: string;
        }
      ).status,
    ).toBe("active");
    expectCopyIsolation("bf-practice-s4", "brownfield", again.run_seq, 2);

    // Reset replaces atomically with a new run and applies the requested locale to accounts.
    const reset = await resetTrainingScenario({ runId: again.run_id, actor: ACTOR, locale: "en", learners: 2 });
    expect(reset.run.status).toBe("active");
    expect(reset.run.requested_locale).toBe("en");
    expect(reset.replaces_run_id).toBe(again.run_id);
    expect(reset.removed.status).toBe("removed");
    expect(
      (
        db.query("SELECT preferred_locale FROM app_user WHERE user_id = ?").get("trn-bf-practice-s4-lead-01") as {
          preferred_locale: string;
        }
      ).preferred_locale,
    ).toBe("en");
    expectCopyIsolation("bf-practice-s4", "brownfield", reset.run_seq, 2);
    const finalRemove = removeTrainingScenario({ runId: reset.run_id, actor: ACTOR });
    expect(finalRemove.status).toBe("removed");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("gf-practice-s5: 3 learners isolated, screening gate GO, S5 assessment open; remove/re-apply", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "gf-practice-s5", locale: "ko", learners: 3 });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "gf-practice-s5",
      actor: ACTOR,
      learners: 3,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.checkpoint).toBe("S5");
    expect(res.run.learners).toBe(3);
    expect(res.credentials).toHaveLength(16); // 5 personas x 3 learners + admin
    expect(res.verification.deal_copies).toHaveLength(3);
    const gf5Prefix = runIdPrefix("greenfield", res.run_seq);
    expectCopyIsolation("gf-practice-s5", "greenfield", res.run_seq, 3);
    for (const pad of ["01", "02", "03"]) {
      const oppId = `${gf5Prefix}-l${pad}-opportunity`;
      const opp = evaluateProcess({ type: "opportunity", id: oppId });
      expect(opp.gateStatus).toEqual({ screening: "go" });
      expect(opp.track).toBe("greenfield");
      expect(opp.currentStage).toBe("S5");
      expect(db.query("SELECT 1 FROM route_decision WHERE opportunity_id = ?").get(oppId)).toBeTruthy();
      expect(db.query("SELECT 1 FROM greenfield_assessment WHERE opportunity_id = ?").get(oppId)).toBeNull();
    }
    expect(res.verification.opportunity_gate_status).toEqual({ screening: "go" });
    expect(res.verification.project_gate_status).toEqual({});
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // Remove, then re-apply with fewer learners: stale third copy stays tombstoned and inactive.
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(
      (
        db.query("SELECT deleted_at FROM md_project WHERE id = ?").get(`${gf5Prefix}-l03-project`) as {
          deleted_at: string | null;
        }
      ).deleted_at,
    ).toBeTruthy();
    const replan = computeTrainingPlan(db, { scenarioId: "gf-practice-s5", locale: "ko", learners: 2 });
    expect(replan.allowed).toBe(true);
    const again = await applyTrainingScenario({
      scenarioId: "gf-practice-s5",
      actor: ACTOR,
      learners: 2,
      locale: "ko",
      planHash: replan.plan_hash,
    });
    expect(again.run.replaces_run_id).toBe(res.run_id);
    expect(again.verification.deal_copies).toHaveLength(2);
    expectCopyIsolation("gf-practice-s5", "greenfield", again.run_seq, 2);
    expect(
      n(
        "SELECT COUNT(*) n FROM project_member WHERE project_id = ? AND revoked_at IS NULL",
        `${gf5Prefix}-l03-project`,
      ),
    ).toBe(0);
    // Historical immutable rows for the dropped copy may remain retained; it is inactive.
    expect(
      (
        db.query("SELECT deleted_at FROM md_project WHERE id = ?").get(`${gf5Prefix}-l03-project`) as {
          deleted_at: string | null;
        }
      ).deleted_at,
    ).toBeTruthy();
    expect(
      (
        db.query("SELECT status FROM app_user WHERE user_id = ?").get("trn-gf-practice-s5-lead-03") as {
          status: string;
        }
      ).status,
    ).toBe("disabled");
    const rem2 = removeTrainingScenario({ runId: again.run_id, actor: ACTOR });
    expect(rem2.status).toBe("removed");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("bf-practice-s8: gates through target_screening GO, project gates open, WACC unconfirmed, selection/adoption open", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-practice-s8", locale: "ko", learners: 2 });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "bf-practice-s8",
      actor: ACTOR,
      learners: 2,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.checkpoint).toBe("S8");
    expect(res.verification.deal_copies).toHaveLength(2);
    const bf8Prefix = runIdPrefix("brownfield", res.run_seq);
    expectCopyIsolation("bf-practice-s8", "brownfield", res.run_seq, 2);
    for (const pad of ["01", "02"]) {
      const oppId = `${bf8Prefix}-l${pad}-opportunity`;
      const projId = `${bf8Prefix}-l${pad}-project`;
      const opp = evaluateProcess({ type: "opportunity", id: oppId });
      expect(opp.gateStatus).toEqual({ screening: "go", pre_fs: "go", target_screening: "go" });
      expect(opp.track).toBe("brownfield");
      const proj = evaluateProcess({ type: "project", id: projId });
      expect(proj.gateStatus).toEqual({});
      expect(
        n(
          "SELECT COUNT(*) n FROM assumption a JOIN run r ON r.id = a.run_id WHERE r.project_id = ? AND a.assumption_key = 'wacc' AND a.kind = 'user'",
          projId,
        ),
      ).toBe(0);
      expect(
        n(
          "SELECT COUNT(*) n FROM process_run WHERE project_id = ? AND stage IN ('s8_target_select','s8_case_adopt')",
          projId,
        ),
      ).toBe(0);
      expect(n("SELECT COUNT(*) n FROM business_case_model WHERE project_id = ?", projId)).toBeGreaterThan(0);
    }
    expect(res.verification.opportunity_gate_status).toEqual({
      screening: "go",
      pre_fs: "go",
      target_screening: "go",
    });
    expect(res.verification.project_gate_status).toEqual({});
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("gf-practice-s8: gates through pre_fs GO, WACC unconfirmed, generated S8 case present", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "gf-practice-s8", locale: "ko", learners: 1 });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "gf-practice-s8",
      actor: ACTOR,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.checkpoint).toBe("S8");
    const gf8Prefix = runIdPrefix("greenfield", res.run_seq);
    const oppId = `${gf8Prefix}-l01-opportunity`;
    const projId = `${gf8Prefix}-l01-project`;
    const opp = evaluateProcess({ type: "opportunity", id: oppId });
    expect(opp.gateStatus).toEqual({ screening: "go", pre_fs: "go" });
    expect(opp.track).toBe("greenfield");
    const proj = evaluateProcess({ type: "project", id: projId });
    expect(proj.gateStatus).toEqual({});
    expect(
      n(
        "SELECT COUNT(*) n FROM assumption a JOIN run r ON r.id = a.run_id WHERE r.project_id = ? AND a.assumption_key = 'wacc' AND a.kind = 'user'",
        projId,
      ),
    ).toBe(0);
    expect(n("SELECT COUNT(*) n FROM business_case_model WHERE project_id = ?", projId)).toBeGreaterThan(0);
    expect(db.query("SELECT 1 FROM greenfield_assessment WHERE opportunity_id = ?").get(oppId)).toBeTruthy();
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("bf-practice-s11: gates seeded through dd, entity_ic/group_ic left open for learners", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-practice-s11", locale: "ko", learners: 1 });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "bf-practice-s11",
      actor: ACTOR,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.mode).toBe("practice");
    expect(res.run.checkpoint).toBe("S11");
    expect(res.credentials).toHaveLength(6);
    const bf11Prefix = runIdPrefix("brownfield", res.run_seq);
    const opp = evaluateProcess({ type: "opportunity", id: `${bf11Prefix}-l01-opportunity` });
    expect(opp.gateStatus).toEqual({ screening: "go", pre_fs: "go", target_screening: "go" });
    const proj = evaluateProcess({ type: "project", id: `${bf11Prefix}-l01-project` });
    expect(proj.gateStatus).toEqual({ fs: "go", dd: "go" });
    expect(res.verification.project_gate_status).toEqual({ fs: "go", dd: "go" });
    const entityDecision = db
      .query("SELECT 1 FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND gate = 'entity_ic'")
      .get(`${bf11Prefix}-l01-project`);
    expect(entityDecision).toBeNull();
    expect(db.query("SELECT 1 FROM opportunity WHERE id = ?").get("demo-s1-s12-opportunity")).toBeNull();

    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("gf-practice-s11: per-learner copy namespace and removal", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "gf-practice-s11", locale: "ko", learners: 1 });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "gf-practice-s11",
      actor: ACTOR,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.checkpoint).toBe("S11");
    const gf11Prefix = runIdPrefix("greenfield", res.run_seq);
    expect(res.verification.deal_copies).toEqual([
      { learner_no: 1, opportunity_id: `${gf11Prefix}-l01-opportunity`, project_id: `${gf11Prefix}-l01-project` },
    ]);
    expect(evaluateProcess({ type: "opportunity", id: `${gf11Prefix}-l01-opportunity` }).gateStatus).toEqual({
      screening: "go",
      pre_fs: "go",
    });
    expect(evaluateProcess({ type: "project", id: `${gf11Prefix}-l01-project` }).gateStatus).toEqual({
      fs: "go",
      dd: "go",
    });
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);

  test("practice capacity supports 20 learners with 20 isolated copies and rejects 21", async () => {
    const def = listScenarioDefs().find((d) => d.id === "bf-practice-s4")!;
    const copies = scenarioDealCopies(def, 20, 1);
    expect(copies).toHaveLength(20);
    expect(copies[0]?.idPrefix).toBe("trn-bf-r1-l01");
    expect(copies[19]?.idPrefix).toBe("trn-bf-r1-l20");
    expect(scenarioDealCopies(def, 50)).toHaveLength(20);

    const plan = computeTrainingPlan(db, { scenarioId: "bf-practice-s4", locale: "ko", learners: 20 });
    expect(plan.allowed).toBe(true);
    expect(plan.learners).toBe(20);
    expect(plan.accounts.planned.filter((a) => a.account_kind === "learner")).toHaveLength(100);
    expect(plan.accounts.planned.some((a) => a.user_id === "trn-bf-practice-s4-lead-20")).toBe(true);
    expect(() => computeTrainingPlan(db, { scenarioId: "bf-practice-s4", locale: "ko", learners: 21 })).toThrow(
      /between 1 and 20/,
    );
    expect(() => computeTrainingPlan(db, { scenarioId: "bf-practice-s4", locale: "ko", learners: 0 })).toThrow(
      /between 1 and 20/,
    );

    const res = await applyTrainingScenario({
      scenarioId: "bf-practice-s4",
      actor: ACTOR,
      learners: 20,
      locale: "ko",
      planHash: plan.plan_hash,
    });
    expect(res.run.learners).toBe(20);
    expect(res.verification.deal_copies).toHaveLength(20);
    expect(res.credentials).toHaveLength(101);
    expectCopyIsolation("bf-practice-s4", "brownfield", res.run_seq, 20);
    const rem = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(rem.status).toBe("removed");
    expect(rem.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 300_000);
});
