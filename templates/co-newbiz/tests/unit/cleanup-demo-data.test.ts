// @version 1.0.0
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getDb, resetDb } from "../../db/client.ts";
import { seedS1ToS12Demo } from "../../scripts/co-newbiz/seed-s1-s12-demo.ts";
import {
  cleanupDemoData,
  DELETE_ACTOR,
  DEMO_IDS,
  TOMBSTONE_BY,
  TOMBSTONE_REASON,
} from "../../scripts/co-newbiz/cleanup-demo-data.ts";

let dir: string | null = null;

afterEach(() => {
  resetDb();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function freshPath(): string {
  dir = mkdtempSync(join(tmpdir(), "co-newbiz-demo-cleanup-"));
  return join(dir, "test.sqlite");
}

function insertNonDemoSentinel(dbPath: string): void {
  const db = getDb(dbPath);
  const now = "2026-01-01T00:00:00.000Z";
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    "real-industry",
    "실제 비데모 산업",
    "Real non-demo industry",
    now,
  ]);
  db.run("INSERT INTO md_project (id, project_no, created_at, project_name) VALUES (?,?,?,?)", [
    "real-project",
    "PRJ-REAL",
    now,
    "실제 비데모 프로젝트",
  ]);
  db.run(
    `INSERT INTO opportunity (id, name, status, created_by, created_at)
     VALUES ('real-opportunity', '실제 비데모 기회', 'selected', 'real-user', ?)`,
    [now],
  );
  db.run(
    `INSERT INTO project_milestone (id, project_id, title, category, due_date, owner, source, created_by, created_at)
     VALUES ('real-milestone', 'real-project', '실제 마일스톤', 'contract', '2027-01-01', 'real-user', 'manual', 'real-user', ?)`,
    [now],
  );
}

function count(dbPath: string, sql: string, ...params: (string | number)[]): number {
  resetDb();
  const db = getDb(dbPath);
  const row = db.query(sql).get(...params) as { n: number };
  return row.n;
}

describe("S1-S12 demo cleanup script", () => {
  test("dry-run is read-only; apply removes demo chain when no append-only S1 reference exists", () => {
    const dbPath = freshPath();
    seedS1ToS12Demo(dbPath, { gateDecisions: false });
    insertNonDemoSentinel(dbPath);
    resetDb();

    const dry = cleanupDemoData({ dbPath });
    expect(dry.applied).toBe(false);
    expect(dry.noop).toBe(false);
    expect(dry.tombstone.needsUpdate).toBe(true);
    expect(dry.deletesByTable.opportunity).toBe(1);
    expect(dry.deletesByTable["md_industry"]).toBe(1);
    expect(dry.deletesByTable["market_sizing_version"]).toBe(1);
    expect(dry.deletesByTable["market_sizing_analysis"]).toBe(1);
    expect(dry.totalDeletes).toBeGreaterThan(0);
    // dry-run wrote nothing
    expect(count(dbPath, "SELECT COUNT(*) AS n FROM opportunity WHERE id = ?", DEMO_IDS.opportunity)).toBe(1);
    expect(
      count(dbPath, "SELECT COUNT(*) AS n FROM md_project WHERE id = ? AND deleted_at IS NULL", DEMO_IDS.project),
    ).toBe(1);
    expect(count(dbPath, "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'demo_cleanup'")).toBe(0);

    resetDb();
    const before = getDb(dbPath);
    const auditBefore = (before.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
    resetDb();

    const applied = cleanupDemoData({ dbPath, apply: true });
    expect(applied.applied).toBe(true);
    expect(applied.noop).toBe(false);
    expect(applied.auditId).not.toBeNull();
    expect(applied.foreignKeyViolations).toBe(0);

    resetDb();
    const db = getDb(dbPath);
    const project = db
      .query(
        "SELECT deleted_at, deleted_by, delete_reason, source_opportunity_id, company_id FROM md_project WHERE id = ?",
      )
      .get(DEMO_IDS.project) as {
      deleted_at: string | null;
      deleted_by: string | null;
      delete_reason: string | null;
      source_opportunity_id: string | null;
      company_id: string | null;
    };
    expect(project.deleted_at).not.toBeNull();
    expect(project.deleted_by).toBe(TOMBSTONE_BY);
    expect(project.delete_reason).toBe(TOMBSTONE_REASON);
    expect(project.source_opportunity_id).toBeNull();
    expect(project.company_id).toBeNull();

    for (const [table, id] of [
      ["opportunity", DEMO_IDS.opportunity],
      ["md_industry", DEMO_IDS.industry],
      ["md_company", DEMO_IDS.company],
      ["market_sizing_analysis", DEMO_IDS.analysis],
      ["market_sizing_version", DEMO_IDS.version],
    ] as const) {
      expect((db.query(`SELECT COUNT(*) AS n FROM "${table}" WHERE id = ?`).get(id) as { n: number }).n).toBe(0);
    }
    expect(
      (db.query("SELECT COUNT(*) AS n FROM opportunity WHERE id = ?").get(DEMO_IDS.killedOpportunity) as { n: number })
        .n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM project_variable_snapshot WHERE project_id = ?").get(DEMO_IDS.project) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db
          .query("SELECT COUNT(*) AS n FROM project_checklist_item_state WHERE project_id = ?")
          .get(DEMO_IDS.project) as { n: number }
      ).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM brownfield_target WHERE opportunity_id = ?").get(DEMO_IDS.opportunity) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM synergy_analysis WHERE opportunity_id = ?").get(DEMO_IDS.opportunity) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM business_case_model WHERE project_id = ?").get(DEMO_IDS.project) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM governance_doc WHERE id = ?").get(DEMO_IDS.governanceDoc) as { n: number })
        .n,
    ).toBe(0);

    // non-demo data unaffected
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM md_project WHERE id = 'real-project' AND deleted_at IS NULL").get() as {
          n: number;
        }
      ).n,
    ).toBe(1);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM opportunity WHERE id = 'real-opportunity'").get() as { n: number }).n,
    ).toBe(1);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM md_industry WHERE id = 'real-industry'").get() as { n: number }).n,
    ).toBe(1);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM project_milestone WHERE project_id = 'real-project'").get() as { n: number })
        .n,
    ).toBe(1);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM md_company WHERE id = 'md-synergy-registry-sentinel'").get() as {
          n: number;
        }
      ).n,
    ).toBe(1);

    // one cleanup audit row; audit_log append-only preserved
    const auditAfter = (db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
    expect(auditAfter).toBe(auditBefore + 1);
    const cleanupAudit = db
      .query("SELECT actor_user_id, target FROM audit_log WHERE action = 'demo_cleanup'")
      .all() as {
      actor_user_id: string;
      target: string;
    }[];
    expect(cleanupAudit.length).toBe(1);
    expect(cleanupAudit[0].actor_user_id).toBe(DELETE_ACTOR);
    expect(cleanupAudit[0].target).toContain(DEMO_IDS.project);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    resetDb();

    // second run is an idempotent no-op (no new audit row)
    const second = cleanupDemoData({ dbPath, apply: true });
    expect(second.noop).toBe(true);
    expect(second.totalDeletes).toBe(0);
    expect(second.auditId).toBeNull();
    expect(count(dbPath, "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'demo_cleanup'")).toBe(1);
  });

  test("full gate contract: immutable gate rows preserved, FK check clean, second run no-op", () => {
    const dbPath = freshPath();
    seedS1ToS12Demo(dbPath);
    insertNonDemoSentinel(dbPath);
    resetDb();

    const before = getDb(dbPath);
    const protectedCounts = {
      audit_log: (before.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n,
      gate_decision: (before.query("SELECT COUNT(*) AS n FROM gate_decision").get() as { n: number }).n,
      gate_decision_snapshot: (before.query("SELECT COUNT(*) AS n FROM gate_decision_snapshot").get() as { n: number })
        .n,
      gate_brief_record: (before.query("SELECT COUNT(*) AS n FROM gate_brief_record").get() as { n: number }).n,
      gate_decision_s1_reference: (
        before.query("SELECT COUNT(*) AS n FROM gate_decision_s1_reference").get() as { n: number }
      ).n,
      condition_precedent: (before.query("SELECT COUNT(*) AS n FROM condition_precedent").get() as { n: number }).n,
    };
    const demoGateDecisionIds = (
      before.query("SELECT id FROM gate_decision WHERE entity_id LIKE 'demo-s1-s12%' ORDER BY id").all() as {
        id: string;
      }[]
    ).map((r) => r.id);
    resetDb();

    const applied = cleanupDemoData({ dbPath, apply: true });
    expect(applied.applied).toBe(true);
    expect(applied.foreignKeyViolations).toBe(0);
    expect(applied.deletesByTable.opportunity).toBe(2); // demo opportunity + killed opportunity
    expect(applied.deletesByTable["md_company"]).toBe(1);
    // gdsr is append-only and references the demo S1 version -> analysis/version/industry preserved
    expect(applied.preservedFkParents["market_sizing_version"]).toBe(1);
    expect(applied.preservedFkParents["market_sizing_analysis"]).toBe(1);
    expect(applied.preservedFkParents["md_industry"]).toBe(1);

    resetDb();
    const db = getDb(dbPath);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM opportunity WHERE id LIKE 'demo-s1-s12%'").get() as { n: number }).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM project_variable_snapshot WHERE project_id = ?").get(DEMO_IDS.project) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db
          .query("SELECT COUNT(*) AS n FROM md_project WHERE id = ? AND deleted_at IS NOT NULL")
          .get(DEMO_IDS.project) as { n: number }
      ).n,
    ).toBe(1);

    // append-only tables intact (counts unchanged; cleanup audit adds exactly one audit row)
    for (const table of [
      "gate_decision",
      "gate_decision_snapshot",
      "gate_brief_record",
      "gate_decision_s1_reference",
      "condition_precedent",
    ] as const) {
      const n = (db.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n;
      expect(n).toBe(protectedCounts[table]);
    }
    const auditAfter = (db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
    expect(auditAfter).toBe(protectedCounts.audit_log + 1);
    const keptGateIds = (
      db.query("SELECT id FROM gate_decision WHERE entity_id LIKE 'demo-s1-s12%' ORDER BY id").all() as { id: string }[]
    ).map((r) => r.id);
    expect(keptGateIds).toEqual(demoGateDecisionIds);
    expect((db.query("SELECT COUNT(*) AS n FROM gate_decision_snapshot").get() as { n: number }).n).toBe(
      protectedCounts.gate_decision_snapshot,
    );
    // gdsr keeps its S1 version reference resolvable
    expect(
      (db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE id = ?").get(DEMO_IDS.version) as { n: number })
        .n,
    ).toBe(1);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // non-demo data unaffected
    expect((db.query("SELECT COUNT(*) AS n FROM md_project WHERE id = 'real-project'").get() as { n: number }).n).toBe(
      1,
    );
    expect(
      (db.query("SELECT COUNT(*) AS n FROM opportunity WHERE id = 'real-opportunity'").get() as { n: number }).n,
    ).toBe(1);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM project_milestone WHERE project_id = 'real-project'").get() as { n: number })
        .n,
    ).toBe(1);
    resetDb();

    const second = cleanupDemoData({ dbPath, apply: true });
    expect(second.noop).toBe(true);
    expect(second.totalDeletes).toBe(0);
    expect(second.tombstone.needsUpdate).toBe(false);
    expect(second.auditId).toBeNull();
    expect(count(dbPath, "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'demo_cleanup'")).toBe(1);
    expect(count(dbPath, "SELECT COUNT(*) AS n FROM gate_decision")).toBe(protectedCounts.gate_decision);
  });

  test("refuses a database without the exact demo-s1-s12-* ids", () => {
    const dbPath = freshPath();
    seedS1ToS12Demo(dbPath, { gateDecisions: false });
    resetDb();
    const db = getDb(dbPath);
    // remove the exact marker rows to simulate a non-demo/foreign target DB
    db.run("PRAGMA foreign_keys = OFF");
    db.run("DELETE FROM md_project WHERE id = ?", [DEMO_IDS.project]);
    db.run("PRAGMA foreign_keys = ON");
    resetDb();
    expect(() => cleanupDemoData({ dbPath })).toThrow(/does not contain the exact demo project id/);
  });
});
