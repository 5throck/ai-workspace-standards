// @version 1.0.0
// Training scenario engine vertical slice: apply BF/GF showcase, accounts and
// credentials, provenance/ledger, ledger-driven remove, idempotent remove,
// re-apply, reset, FK checks and audit (temp DB, training profile, offline).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-engine-"));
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
const { verifyPassword } = await import("../../scripts/lib/auth.ts");
const { issueSession } = await import("../../db/lib/accounts.ts");
const { evaluateProcess } = await import("../../app/web-next/lib/process-flow.ts");
const { listCommitteeSessions } = await import("../../app/web-next/lib/committee-session.ts");
const { computeTrainingPlan } = await import("../../app/web-next/lib/training/plan.ts");
const { applyTrainingScenario, removeTrainingScenario, resetTrainingScenario } = await import(
  "../../app/web-next/lib/training/engine.ts"
);
const { canonicalRowRef, isSeededRow } = await import("../../app/web-next/lib/training/row-ref.ts");
const { buildGateIntegrityKpis } = await import("../../app/web-next/lib/gate-integrity-kpis.ts");
const { listDdWorkspace } = await import("../../app/web-next/lib/dd-checklist-tailor.ts");

const ACTOR = "train-admin-1";
let db: Database;
const KPI_PERIOD = {
  from: "2020-01-01T00:00:00.000Z",
  to: "2030-01-01T00:00:00.000Z",
  now: new Date().toISOString(),
};
function kpiSnapshot(database: Database) {
  const res = buildGateIntegrityKpis(database, KPI_PERIOD);
  return res.kpis.map((k) => ({
    id: k.id,
    status: k.status,
    value: k.value,
    numerator: k.numerator,
    denominator: k.denominator,
    rate: k.rate,
    breached: k.breach.breached,
    reasons: k.breach.reasons,
  }));
}
let baselineKpis: ReturnType<typeof kpiSnapshot> = [];

function n(sql: string, ...params: (string | number)[]): number {
  return Number((db.query(sql).get(...params) as { n: number }).n);
}

function hasAudit(action: string, actor?: string): boolean {
  return (
    n(
      `SELECT COUNT(*) n FROM audit_log WHERE action = ? ${actor ? "AND actor_user_id = ?" : ""}`,
      ...(actor ? [action, actor] : [action]),
    ) > 0
  );
}

function assertNoCredentialStored(credentials: Array<{ temporary_password: string }>): void {
  const haystacks: string[] = [];
  for (const table of [
    "audit_log",
    "training_scenario_run",
    "training_scenario_owned_row",
    "training_scenario_account",
  ]) {
    const rows = db.query(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
    for (const r of rows) haystacks.push(JSON.stringify(r));
  }
  const users = db.query("SELECT * FROM app_user").all() as Array<Record<string, unknown>>;
  for (const u of users) haystacks.push(JSON.stringify(u));
  const joined = haystacks.join("\n");
  for (const c of credentials) {
    expect(c.temporary_password.length).toBeGreaterThanOrEqual(8);
    expect(joined.includes(c.temporary_password)).toBe(false);
  }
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
  baselineKpis = kpiSnapshot(db);
});

afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

let bfRunId = "";
let bfRunSeq = 0;
let bfProjectId = "";
let bfOppId = "";
let bfCredentials: Array<{ user_id: string; temporary_password: string; persona_key: string; role: string }> = [];

describe("training scenario engine", () => {
  test("apply bf-s1-s12 showcase: run, accounts, one-time credentials, gates, provenance, backup", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko" });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "bf-s1-s12",
      actor: ACTOR,
      planHash: plan.plan_hash,
      locale: "ko",
      backupDir: BACKUP_DIR,
    });
    bfRunId = res.run_id;
    bfRunSeq = res.run_seq;
    bfCredentials = res.credentials;
    const bfCopy = res.verification.deal_copies[0];
    if (!bfCopy) throw new Error("bf deal copy missing");
    bfProjectId = bfCopy.project_id;
    bfOppId = bfCopy.opportunity_id;
    expect(bfOppId).toBe(`trn-bf-r${res.run_seq}-opportunity`);
    expect(bfProjectId).toBe(`trn-bf-r${res.run_seq}-project`);

    // run row
    expect(res.run.status).toBe("active");
    expect(res.run.track).toBe("brownfield");
    expect(res.run.mode).toBe("showcase");
    expect(res.run.learners).toBe(1);
    expect(res.run.scenario_id).toBe("bf-s1-s12");
    expect(res.run.scenario_version).toBe("1.0.0");
    expect(res.run.requested_locale).toBe("ko");
    expect(res.run.plan_hash).toBe(plan.plan_hash);
    expect(res.run.applied_by).toBe(ACTOR);
    expect(res.run.applied_at).toBeTruthy();
    expect(res.run.backup_ref).toBeTruthy();
    expect(existsSync(res.run.backup_ref as string)).toBe(true);
    expect(res.run.backup_ref?.endsWith(".bak")).toBe(true);

    // counts + accounts + credentials
    expect(res.counts.rows_total).toBeGreaterThan(500);
    expect(res.counts.accounts_created).toBe(10);
    expect(res.credentials).toHaveLength(6);
    const credUserIds = res.credentials.map((c) => c.user_id).sort();
    expect(credUserIds).toEqual(
      [
        "trn-bf-s1-s12-admin",
        "trn-bf-s1-s12-analyst",
        "trn-bf-s1-s12-entity-reviewer",
        "trn-bf-s1-s12-group-reviewer",
        "trn-bf-s1-s12-lead",
        "trn-bf-s1-s12-viewer",
      ].sort(),
    );
    expect(new Set(res.credentials.map((c) => c.temporary_password)).size).toBe(6);
    assertNoCredentialStored(res.credentials);

    // accounts created active / forced-change, fixtures disabled
    const lead = db.query("SELECT * FROM app_user WHERE user_id = ?").get("trn-bf-s1-s12-lead") as {
      status: string;
      role: string;
      preferred_locale: string;
      must_change_password: number;
      password_salt: string;
      password_hash: string;
      password_iterations: number;
    };
    expect(lead.status).toBe("active");
    expect(lead.role).toBe("analyst");
    expect(lead.preferred_locale).toBe("ko");
    expect(lead.must_change_password).toBe(1);
    const leadCred = res.credentials.find((c) => c.user_id === "trn-bf-s1-s12-lead");
    expect(leadCred).toBeDefined();
    if (!leadCred) throw new Error("lead credentials missing");
    expect(
      await verifyPassword(leadCred.temporary_password, {
        salt: lead.password_salt,
        hash: lead.password_hash,
        iterations: lead.password_iterations,
      }),
    ).toBe(true);
    const adminUser = db.query("SELECT role, status FROM app_user WHERE user_id = ?").get("trn-bf-s1-s12-admin") as {
      role: string;
      status: string;
    };
    expect(adminUser).toEqual({ role: "admin", status: "active" });
    const viewerUser = db.query("SELECT role FROM app_user WHERE user_id = ?").get("trn-bf-s1-s12-viewer") as {
      role: string;
    };
    expect(viewerUser.role).toBe("viewer");
    for (const fixture of ["demo-seed", "demo-entity-reviewer", "demo-group-reviewer", "demo-admin"]) {
      const row = db.query("SELECT status, password_hash FROM app_user WHERE user_id = ?").get(fixture) as {
        status: string;
        password_hash: string;
      };
      expect(row.status).toBe("disabled");
      expect(row.password_hash).toBe("disabled");
    }

    // memberships + human role grants
    const memberships = db
      .query(
        "SELECT user_id, project_role FROM project_member WHERE project_id = ? AND revoked_at IS NULL ORDER BY user_id",
      )
      .all(bfProjectId) as Array<{ user_id: string; project_role: string }>;
    expect(memberships.find((m) => m.user_id === "trn-bf-s1-s12-lead")?.project_role).toBe("lead");
    expect(memberships.find((m) => m.user_id === "trn-bf-s1-s12-viewer")?.project_role).toBe("member");
    const entityGrants = db
      .query("SELECT user_id, role_key FROM app_user_human_role WHERE revoked_at IS NULL ORDER BY user_id, role_key")
      .all() as Array<{ user_id: string; role_key: string }>;
    expect(entityGrants).toEqual(
      expect.arrayContaining([
        { user_id: "trn-bf-s1-s12-entity-reviewer", role_key: "entity-ic-reviewer" },
        { user_id: "trn-bf-s1-s12-group-reviewer", role_key: "group-ic-reviewer" },
        { user_id: "demo-entity-reviewer", role_key: "entity-ic-reviewer" },
        { user_id: "demo-group-reviewer", role_key: "group-ic-reviewer" },
      ]),
    );

    // process predicates + gates
    const opp = evaluateProcess({ type: "opportunity", id: bfOppId });
    const proj = evaluateProcess({ type: "project", id: bfProjectId });
    expect(opp.track).toBe("brownfield");
    expect(opp.gateStatus).toEqual({ screening: "go", pre_fs: "go", target_screening: "go" });
    expect(opp.stages.find((s) => s.id === "S5")?.status).toBe("skipped");
    expect(proj.currentStage).toBeNull();
    expect(proj.blockers).toEqual([]);
    expect(proj.gateStatus).toEqual({ fs: "go", dd: "go", entity_ic: "go", group_ic: "go" });
    expect(res.verification.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // committee demo (BF) sessions exist on the opportunity and IC sessions on the project
    expect(listCommitteeSessions(bfOppId).length).toBeGreaterThanOrEqual(3);
    expect(listCommitteeSessions(bfProjectId, "project").length).toBeGreaterThanOrEqual(2);

    // provenance: gate decisions owned by ledger, decided_by fixture only, not learners
    expect(n("SELECT COUNT(*) n FROM gate_decision")).toBeGreaterThan(0);
    const unownedDecisions = n(
      `SELECT COUNT(*) n FROM gate_decision g
        WHERE NOT EXISTS (SELECT 1 FROM training_scenario_owned_row o
                           WHERE o.table_name = 'gate_decision' AND o.row_ref = g.id)`,
    );
    expect(unownedDecisions).toBe(0);
    const decidedBy = (
      db.query("SELECT DISTINCT decided_by FROM gate_decision").all() as Array<{ decided_by: string }>
    ).map((r) => r.decided_by);
    expect(decidedBy).not.toContain("trn-bf-s1-s12-lead");
    expect(decidedBy).not.toContain("trn-bf-s1-s12-entity-reviewer");
    expect(decidedBy.every((u) => u === "demo-seed")).toBe(true);
    const decisionId = (db.query("SELECT id FROM gate_decision LIMIT 1").get() as { id: string }).id;
    expect(isSeededRow(db, "gate_decision", canonicalRowRef([decisionId]))).toEqual({
      seeded: true,
      seeded_run_id: bfRunId,
    });
    // composite PK row_ref joins
    const leadRef = canonicalRowRef([bfProjectId, "trn-bf-s1-s12-lead"]);
    expect(isSeededRow(db, "project_member", leadRef).seeded).toBe(true);
    const unownedMemberships = n(
      `SELECT COUNT(*) n FROM project_member pm
        WHERE NOT EXISTS (SELECT 1 FROM training_scenario_owned_row o
                           WHERE o.table_name = 'project_member'
                             AND o.row_ref = pm.project_id || char(31) || pm.user_id)`,
    );
    expect(unownedMemberships).toBe(0);

    // ledger disposition active + audit apply
    expect(
      n("SELECT COUNT(*) n FROM training_scenario_owned_row WHERE run_id = ? AND disposition = 'active'", bfRunId),
    ).toBe(res.counts.rows_total);
    expect(hasAudit("training.scenario.apply", ACTOR)).toBe(true);

    // ADR-0238 audit attribution: seeded acts carry the applying admin as
    // actor, `training.seed.<original>` action and `<run_id>:` target prefix;
    // row actors stay fixture actors and no legacy fixture actor appears in audit.
    const seededAudits = db
      .query("SELECT action, actor_user_id, target FROM audit_log WHERE action LIKE 'training.seed.%'")
      .all() as Array<{ action: string; actor_user_id: string; target: string }>;
    expect(seededAudits.length).toBeGreaterThan(0);
    for (const a of seededAudits) {
      expect(a.actor_user_id).toBe(ACTOR);
      expect(a.target.startsWith(`${bfRunId}:`)).toBe(true);
    }
    const seededActions = new Set(seededAudits.map((a) => a.action));
    for (const expected of [
      "training.seed.gate_decision.record",
      "training.seed.gate_snapshot.record",
      "training.seed.gate_decision.countersign",
      "training.seed.condition.create",
      "training.seed.condition.clear",
      "training.seed.waiver.request",
      "training.seed.waiver.approve",
      "training.seed.committee_session.convene",
      "training.seed.committee_session.synthesized",
      "training.seed.dd_checklist_state.record",
    ]) {
      expect([expected, seededActions.has(expected)]).toEqual([expected, true]);
    }
    expect(n("SELECT COUNT(*) n FROM audit_log WHERE action = 'gate_decision.record'")).toBe(0);
    expect(
      n(
        "SELECT COUNT(*) n FROM audit_log WHERE actor_user_id IN ('demo-seed','demo-entity-reviewer','demo-group-reviewer','demo-admin')",
      ),
    ).toBe(0);
    // row actors remain the labeled fixture actors (not the applying admin or learner personas)
    const waiverRow = db
      .query("SELECT requested_by, approved_by FROM waiver WHERE approved_by IS NOT NULL LIMIT 1")
      .get() as {
      requested_by: string;
      approved_by: string;
    };
    expect(waiverRow.requested_by).toBe("demo-seed");
    expect(waiverRow.approved_by).toBe("demo-entity-reviewer");

    // seeded provenance flags on key read surfaces
    const waiverId = (db.query("SELECT id FROM waiver WHERE approved_by IS NOT NULL LIMIT 1").get() as { id: string })
      .id;
    expect(isSeededRow(db, "waiver", canonicalRowRef([waiverId]))).toEqual({
      seeded: true,
      seeded_run_id: bfRunId,
    });
    const sessions = listCommitteeSessions(bfOppId);
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    for (const session of sessions) {
      expect(session.seeded).toBe(true);
      expect(session.seeded_run_id).toBe(bfRunId);
    }
    const dd = listDdWorkspace(bfProjectId);
    const seededItems = dd.domains.flatMap((d) => d.items).filter((i) => i.state?.seeded);
    expect(seededItems.length).toBeGreaterThan(0);
    expect(seededItems.every((i) => i.state?.seeded_run_id === bfRunId)).toBe(true);

    // KPI exclusion: seeded DB KPIs equal the pre-apply baseline DB
    expect(kpiSnapshot(db)).toEqual(baselineKpis);
  }, 180_000);

  test("plan conflict: active run blocks a second apply with scenario_already_active", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko" });
    expect(plan.allowed).toBe(false);
    expect(plan.blockers.map((b) => b.code)).toContain("scenario_already_active");
    await expect(applyTrainingScenario({ scenarioId: "bf-s1-s12", actor: ACTOR })).rejects.toMatchObject({
      code: "scenario_already_active",
      status: 409,
    });
  });

  test("remove bf-s1-s12: revokes access first (revoked_retained), deletes mutable, retains immutable, FK clean, audit", async () => {
    // create live session state to prove revocation
    issueSession(db, { userId: "trn-bf-s1-s12-lead", now: new Date().toISOString() });
    expect(n("SELECT COUNT(*) n FROM session WHERE user_id = ? AND revoked_at IS NULL", "trn-bf-s1-s12-lead")).toBe(1);

    const beforeAudit = n("SELECT COUNT(*) n FROM audit_log");
    const res = removeTrainingScenario({ runId: bfRunId, actor: ACTOR });
    expect(res.status).toBe("removed");
    expect(res.noop).toBeUndefined();
    expect(res.fk_violations).toBe(0);
    expect(res.deleted_total).toBeGreaterThan(300);
    expect(res.retained.immutable_total).toBeGreaterThan(0);
    expect(res.retained.revoked_total).toBeGreaterThan(0);
    expect(res.retained.immutable_retained.gate_decision).toBeGreaterThan(0);
    expect(res.retained.immutable_retained.gate_decision_snapshot).toBeGreaterThan(0);
    expect(res.retained.immutable_retained.audit_log).toBeGreaterThan(0);
    expect(res.retained.revoked_retained.project_member).toBeGreaterThan(0);
    expect(res.retained.revoked_retained.app_user_human_role).toBeGreaterThan(0);
    expect(res.accounts_disabled.length).toBe(6);

    const run = db
      .query("SELECT status, removed_by, removed_at, retained_json FROM training_scenario_run WHERE id = ?")
      .get(bfRunId) as {
      status: string;
      removed_by: string;
      removed_at: string;
      retained_json: string;
    };
    expect(run.status).toBe("removed");
    expect(run.removed_by).toBe(ACTOR);
    expect(run.removed_at).toBeTruthy();
    expect(JSON.parse(run.retained_json).immutable_retained.gate_decision).toBeGreaterThan(0);

    // ledger dispositions: no active rows remain; counts match summary
    expect(
      n("SELECT COUNT(*) n FROM training_scenario_owned_row WHERE run_id = ? AND disposition = 'active'", bfRunId),
    ).toBe(0);
    expect(
      n("SELECT COUNT(*) n FROM training_scenario_owned_row WHERE run_id = ? AND disposition = 'deleted'", bfRunId),
    ).toBe(res.deleted_total);
    expect(
      n(
        "SELECT COUNT(*) n FROM training_scenario_owned_row WHERE run_id = ? AND disposition = 'immutable_retained'",
        bfRunId,
      ),
    ).toBe(res.retained.immutable_total);
    expect(
      n(
        "SELECT COUNT(*) n FROM training_scenario_owned_row WHERE run_id = ? AND disposition = 'revoked_retained'",
        bfRunId,
      ),
    ).toBe(res.retained.revoked_total);

    // access rows remain, revoked (never deleted)
    expect(n("SELECT COUNT(*) n FROM project_member WHERE project_id = ? AND revoked_at IS NULL", bfProjectId)).toBe(0);
    expect(n("SELECT COUNT(*) n FROM project_member WHERE project_id = ?", bfProjectId)).toBeGreaterThan(0);
    expect(n("SELECT COUNT(*) n FROM app_user_human_role WHERE revoked_at IS NULL")).toBe(0);
    expect(n("SELECT COUNT(*) n FROM app_user_human_role")).toBeGreaterThan(0);

    // accounts disabled, never deleted
    for (const userId of ["trn-bf-s1-s12-lead", "trn-bf-s1-s12-admin", "demo-seed"]) {
      const u = db.query("SELECT status FROM app_user WHERE user_id = ?").get(userId) as { status: string } | null;
      expect(u?.status).toBe("disabled");
    }
    expect(n("SELECT COUNT(*) n FROM session WHERE user_id = ? AND revoked_at IS NULL", "trn-bf-s1-s12-lead")).toBe(0);

    // immutable gate rows retained; carrier project tombstoned; FK check clean
    expect(n("SELECT COUNT(*) n FROM gate_decision")).toBeGreaterThan(0);
    const project = db
      .query("SELECT deleted_at, deleted_by, delete_reason FROM md_project WHERE id = ?")
      .get(bfProjectId) as {
      deleted_at: string | null;
      deleted_by: string | null;
      delete_reason: string | null;
    };
    expect(project.deleted_at).toBeTruthy();
    expect(project.deleted_by).toBe(ACTOR);
    expect(project.delete_reason).toContain("bf-s1-s12");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // audit trail
    expect(hasAudit("training.scenario.remove", ACTOR)).toBe(true);
    expect(hasAudit("account_disable", ACTOR)).toBe(true);
    expect(hasAudit("grant.revoke", ACTOR)).toBe(true);
    expect(hasAudit("membership_revoke", ACTOR)).toBe(true);
    expect(n("SELECT COUNT(*) n FROM audit_log")).toBeGreaterThan(beforeAudit);

    // idempotent remove (runId and scenarioId) is a no-op without new audit rows
    const auditAfter = n("SELECT COUNT(*) n FROM audit_log");
    const noop = removeTrainingScenario({ runId: bfRunId, actor: ACTOR });
    expect(noop.noop).toBe(true);
    expect(noop.deleted_total).toBe(0);
    const noopByScenario = removeTrainingScenario({ scenarioId: "bf-s1-s12", actor: ACTOR });
    expect(noopByScenario.noop).toBe(true);
    expect(n("SELECT COUNT(*) n FROM audit_log")).toBe(auditAfter);
  }, 180_000);

  test("re-apply bf-s1-s12 creates a new run-scoped namespace; reset replaces atomically", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "bf-s1-s12", locale: "ko" });
    expect(plan.allowed).toBe(true);
    expect(plan.accounts.reset_count).toBe(6);
    expect(plan.accounts.create_count).toBe(0);
    const oldRunId = bfRunId;
    const oldProjectId = bfProjectId;
    const oldRetainedSample = db
      .query(
        "SELECT disposition FROM training_scenario_owned_row WHERE run_id = ? AND table_name = 'gate_decision' LIMIT 1",
      )
      .get(oldRunId) as { disposition: string };
    expect(oldRetainedSample.disposition).toBe("immutable_retained");

    const res = await applyTrainingScenario({
      scenarioId: "bf-s1-s12",
      actor: ACTOR,
      planHash: plan.plan_hash,
    });
    expect(res.run_seq).toBeGreaterThan(bfRunSeq);
    expect(res.run.replaces_run_id).toBe(oldRunId);
    expect(res.run.status).toBe("active");
    expect(res.counts.accounts_created).toBe(0);
    expect(res.counts.accounts_reset).toBe(6);
    expect(res.credentials).toHaveLength(6);
    const firstPasswords = new Map(bfCredentials.map((c) => [c.user_id, c.temporary_password]));
    for (const c of res.credentials) {
      expect(c.temporary_password).not.toBe(firstPasswords.get(c.user_id));
    }
    assertNoCredentialStored(res.credentials);
    const newCopy = res.verification.deal_copies[0];
    if (!newCopy) throw new Error("re-applied bf deal copy missing");
    const newProjectId = newCopy.project_id;
    expect(newProjectId).toBe(`trn-bf-r${res.run_seq}-project`);
    expect(newProjectId).not.toBe(oldProjectId);
    // old run's project stays tombstoned; the new run has its own project/opportunity rows
    const oldProject = db.query("SELECT deleted_at FROM md_project WHERE id = ?").get(oldProjectId) as {
      deleted_at: string | null;
    };
    expect(oldProject.deleted_at).toBeTruthy();
    const newProject = db.query("SELECT deleted_at FROM md_project WHERE id = ?").get(newProjectId) as {
      deleted_at: string | null;
    };
    expect(newProject.deleted_at).toBeNull();
    expect(
      (db.query("SELECT status FROM training_scenario_run WHERE id = ?").get(oldRunId) as { status: string }).status,
    ).toBe("removed");
    expect(
      (
        db
          .query(
            "SELECT disposition FROM training_scenario_owned_row WHERE run_id = ? AND table_name = 'gate_decision' LIMIT 1",
          )
          .get(oldRunId) as { disposition: string }
      ).disposition,
    ).toBe("immutable_retained");
    expect(n("SELECT COUNT(*) n FROM app_user_human_role WHERE revoked_at IS NULL")).toBeGreaterThan(0);
    expect(n("SELECT COUNT(*) n FROM app_user WHERE user_id = 'trn-bf-s1-s12-lead' AND status = 'active'")).toBe(1);
    expect(evaluateProcess({ type: "project", id: newProjectId }).currentStage).toBeNull();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // reset: remove + apply in one transaction, new run namespace replaces the active run
    const reset = await resetTrainingScenario({ runId: res.run_id, actor: ACTOR, locale: "en" });
    expect(reset.run.status).toBe("active");
    expect(reset.run.requested_locale).toBe("en");
    expect(reset.run.replaces_run_id).toBe(res.run_id);
    expect(reset.run_seq).toBeGreaterThan(res.run_seq);
    expect(reset.replaces_run_id).toBe(res.run_id);
    expect(reset.removed.status).toBe("removed");
    expect(reset.credentials).toHaveLength(6);
    assertNoCredentialStored(reset.credentials);
    const resetCopy = reset.verification.deal_copies[0];
    if (!resetCopy) throw new Error("reset bf deal copy missing");
    expect(resetCopy.project_id).toBe(`trn-bf-r${reset.run_seq}-project`);
    expect(
      (db.query("SELECT status FROM training_scenario_run WHERE id = ?").get(res.run_id) as { status: string }).status,
    ).toBe("removed");
    expect(
      (db.query("SELECT status FROM training_scenario_run WHERE id = ?").get(reset.run_id) as { status: string })
        .status,
    ).toBe("active");
    const lead = db
      .query("SELECT preferred_locale, status FROM app_user WHERE user_id = 'trn-bf-s1-s12-lead'")
      .get() as {
      preferred_locale: string;
      status: string;
    };
    expect(lead).toEqual({ preferred_locale: "en", status: "active" });
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // leave BF active for the cross-track test
    bfRunId = reset.run_id;
    bfRunSeq = reset.run_seq;
    bfProjectId = resetCopy.project_id;
    bfOppId = resetCopy.opportunity_id;
  }, 240_000);

  test("apply gf-s1-s12 while BF is active, remove GF without harming BF, then remove BF", async () => {
    const plan = computeTrainingPlan(db, { scenarioId: "gf-s1-s12", locale: "ko" });
    expect(plan.allowed).toBe(true);
    const res = await applyTrainingScenario({
      scenarioId: "gf-s1-s12",
      actor: ACTOR,
      planHash: plan.plan_hash,
    });
    expect(res.run.track).toBe("greenfield");
    expect(res.run.status).toBe("active");
    expect(res.credentials).toHaveLength(6);
    assertNoCredentialStored(res.credentials);
    const gfCopy = res.verification.deal_copies[0];
    if (!gfCopy) throw new Error("gf deal copy missing");
    expect(gfCopy.project_id).toBe(`trn-gf-r${res.run_seq}-project`);
    const opp = evaluateProcess({ type: "opportunity", id: gfCopy.opportunity_id });
    const proj = evaluateProcess({ type: "project", id: gfCopy.project_id });
    expect(opp.track).toBe("greenfield");
    expect(opp.gateStatus).toEqual({ screening: "go", pre_fs: "go" });
    expect(opp.stages.find((s) => s.id === "S6")?.status).toBe("skipped");
    expect(opp.stages.find((s) => s.id === "S7")?.status).toBe("skipped");
    expect(proj.currentStage).toBeNull();
    expect(proj.blockers).toEqual([]);
    expect(proj.gateStatus).toEqual({ fs: "go", dd: "go", entity_ic: "go", group_ic: "go" });
    expect(res.verification.fk_violations).toBe(0);
    // GF committees: route-steering on the opportunity + project IC sessions
    expect(listCommitteeSessions(gfCopy.opportunity_id).length).toBeGreaterThanOrEqual(1);
    expect(listCommitteeSessions(gfCopy.project_id, "project").length).toBeGreaterThanOrEqual(2);

    const gfRemove = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(gfRemove.status).toBe("removed");
    expect(gfRemove.fk_violations).toBe(0);
    // BF remains active and its project is not tombstoned
    expect(
      (db.query("SELECT status FROM training_scenario_run WHERE id = ?").get(bfRunId) as { status: string }).status,
    ).toBe("active");
    expect(
      (
        db.query("SELECT deleted_at FROM md_project WHERE id = ?").get(bfProjectId) as {
          deleted_at: string | null;
        }
      ).deleted_at,
    ).toBeNull();
    expect(
      (db.query("SELECT status FROM app_user WHERE user_id = 'trn-bf-s1-s12-lead'").get() as { status: string }).status,
    ).toBe("active");
    expect(evaluateProcess({ type: "project", id: bfProjectId }).currentStage).toBeNull();

    // GF re-apply after removal works with a new run-scoped namespace, even while BF stays active
    const gfPlan2 = computeTrainingPlan(db, { scenarioId: "gf-s1-s12", locale: "ko" });
    expect(gfPlan2.allowed).toBe(true);
    const gfAgain = await applyTrainingScenario({
      scenarioId: "gf-s1-s12",
      actor: ACTOR,
      planHash: gfPlan2.plan_hash,
    });
    expect(gfAgain.run_seq).toBeGreaterThan(res.run_seq);
    expect(gfAgain.run.replaces_run_id).toBe(res.run_id);
    expect(gfAgain.run.status).toBe("active");
    const gfAgainCopy = gfAgain.verification.deal_copies[0];
    if (!gfAgainCopy) throw new Error("re-applied gf deal copy missing");
    expect(gfAgainCopy.project_id).not.toBe(gfCopy.project_id);
    expect(evaluateProcess({ type: "project", id: gfAgainCopy.project_id }).currentStage).toBeNull();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    const gfRemove2 = removeTrainingScenario({ runId: gfAgain.run_id, actor: ACTOR });
    expect(gfRemove2.status).toBe("removed");
    expect(gfRemove2.fk_violations).toBe(0);

    const bfRemove = removeTrainingScenario({ runId: bfRunId, actor: ACTOR });
    expect(bfRemove.status).toBe("removed");
    expect(bfRemove.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 240_000);
});
