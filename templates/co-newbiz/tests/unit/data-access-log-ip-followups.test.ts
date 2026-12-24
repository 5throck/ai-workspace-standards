// Repository-layer data_access_log.ip propagation follow-ups (design 2026-12-22-audit-followups-design §1).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-data-access-log-ip-followups.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser, issueSession } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { SESSION_COOKIE } = await import("../../app/web-next/lib/auth.ts");
const { recordVentureScorecardCycle, getVentureScorecard } = await import(
  "../../db/repositories/venture-scorecard.repository.ts"
);
const { hypothesize, completeFourAxisReview } = await import(
  "../../db/repositories/deal-structure-hypothesis.repository.ts"
);
const { assert: assertDimension, review: reviewDimension } = await import(
  "../../db/repositories/dimension-input.repository.ts"
);
const { recordSiteAnnouncement } = await import("../../db/repositories/site-announcement.repository.ts");
const { bindIndustry, retireIndustry } = await import("../../db/repositories/project-industry.repository.ts");
const { addFinancingEntry, removeFinancingEntry } = await import("../../db/repositories/financing-plan.repository.ts");
const { recordKillCriteriaEvaluation } = await import("../../db/repositories/kill-criteria.repository.ts");
const { listVisibleProjects, getProjectIfVisible } = await import("../../db/repositories/project.repository.ts");
const { visibleProject, listVisibleProjectsFor } = await import("../../app/web-next/lib/project-visibility.ts");
const { promoteOpportunity } = await import("../../db/repositories/project.repository.ts");
const { ensurePlannedAccess } = await import("../../app/web-next/lib/training/accounts.ts");

const NOW = "2026-12-22T10:00:00.000Z";
const U = "ip-user";
const R = "ip-reviewer";
const ADMIN = "ip-admin";
const sessions: Record<string, string> = {};

function latestAccess(tableKey: string, where = "", ...params: unknown[]): Record<string, unknown> {
  const sql = `SELECT * FROM data_access_log WHERE table_key = ? ${where ? `AND ${where}` : ""} ORDER BY rowid DESC LIMIT 1`;
  return db.query(sql).get(tableKey, ...params) as Record<string, unknown>;
}
function insertAppUser(userId: string, role = "analyst"): void {
  db.run(
    "INSERT INTO app_user (id, user_id, role, status, password_salt, password_hash, password_iterations, must_change_password, created_at) VALUES (?,?,?,?,?,?,?,0,?)",
    [ulid(), userId, role, "active", "salt", "hash", 1, NOW],
  );
}
function makeProject(mnpi = false): string {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, `IP-${id.slice(-6)}`, NOW]);
  if (mnpi) {
    db.run(
      "INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, classified_by, classified_at) VALUES (?,?,?,?,?)",
      [id, "restricted", 1, "legal", NOW],
    );
  }
  return id;
}
function member(projectId: string, userId: string, role: "lead" | "member" = "member"): void {
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [projectId, userId, role, "ip-admin", NOW, "fixture"],
  );
}
function makeRun(projectId: string, user = U): string {
  const id = ulid();
  db.run("INSERT INTO run (id, project_id, input_hash, created_by, created_at) VALUES (?,?,?,?,?)", [
    id,
    projectId,
    `h-${id.slice(-6)}`,
    user,
    NOW,
  ]);
  return id;
}
let industrySeq = 0;
function makeIndustry(): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    id,
    String(900000 + ++industrySeq),
    "테스트 산업",
    "Test industry",
    NOW,
  ]);
  return id;
}
function makeGreenfieldProject(): { projectId: string; runId: string } {
  const opp = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opp,
    `ip-${opp.slice(-6)}`,
    "테스트",
    "selected",
    U,
    NOW,
  ]);
  db.run(
    "INSERT INTO route_decision (id, opportunity_id, track, sub_track, rationale, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,?,1)",
    [ulid(), opp, "greenfield", null, "test", U, NOW],
  );
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at, source_opportunity_id, track) VALUES (?,?,?,?,?)", [
    id,
    `IP-${id.slice(-8)}`,
    NOW,
    opp,
    "greenfield",
  ]);
  member(id, U, "lead");
  const runId = makeRun(id);
  return { projectId: id, runId };
}
function seedGreenfieldOpportunity(): string {
  const oppId = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    oppId,
    `opp-${oppId.slice(-6)}`,
    "산업",
    "selected",
    U,
    NOW,
  ]);
  db.run(
    "INSERT INTO route_decision (id, opportunity_id, track, rationale, alternatives_considered, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,?,1)",
    [ulid(), oppId, "greenfield", "test route", "M&A 검토", U, NOW],
  );
  db.run(
    `INSERT INTO greenfield_assessment (id, opportunity_id, entry_strategy, alternatives_considered, rationale, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), oppId, "직접 진출", "M&A 검토", "test", U, NOW, NOW],
  );
  db.run("UPDATE opportunity SET capability_gap_json = ? WHERE id = ?", [
    JSON.stringify({ rows: [{ id: "gap-1", capability: "g1", resolution: "hire" }], updatedAt: NOW }),
    oppId,
  ]);
  for (const gate of ["screening", "pre_fs"]) {
    db.run(
      "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), "opportunity", oppId, gate, "go", "test gate", U, NOW],
    );
  }
  return oppId;
}

const cookieFor = (token: string): string => `${SESSION_COOKIE}=${token}`;
let userCookie = "";
let reviewerCookie = "";
let adminCookie = "";
let projectId = "";
let runId = "";
let industryId = "";

beforeAll(async () => {
  for (const [id, role] of [
    [U, "analyst"],
    [R, "analyst"],
    [ADMIN, "admin"],
  ] as const) {
    await createUser(db, { userId: id, role, password: testPassword("ip-followups-123"), createdBy: "boot", now: NOW });
    await approveUser(db, { userId: id, approvedBy: "boot", now: NOW });
    db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [id]);
    sessions[id] = issueSession(db, { userId: id, now: new Date().toISOString() }).token;
  }
  userCookie = cookieFor(sessions[U]!);
  reviewerCookie = cookieFor(sessions[R]!);
  adminCookie = cookieFor(sessions[ADMIN]!);

  projectId = makeProject();
  member(projectId, U, "lead");
  member(projectId, R, "member");
  runId = makeRun(projectId);
  industryId = makeIndustry();
  insertAppUser("ip-grantee-a");
  insertAppUser("ip-grantee-b");
});

afterAll(() => {
  clearTrustedEdge();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("repository writers forward optional ip and default NULL", () => {
  test("venture repository writers: request-reachable forwards ip; six NULL writers keep NULL", () => {
    recordVentureScorecardCycle({
      runId,
      projectId,
      sourceProcedure: "portfolio-venture-monitoring",
      reviewCycle: "2026-Q3",
      rows: [
        {
          venture_class: "driving",
          section: "financial",
          measure_key: "capex_deployed_vs_tranche",
          target_value: "100",
          actual_value: "90",
          status: "deviation",
          evidence_ref: "doc:ip-1",
          observed_at: NOW,
        },
      ],
      actor: U,
      now: NOW,
      ip: "203.0.113.10",
    });
    expect(
      latestAccess("venture_scorecard", "record_ref = ?", `${projectId}:portfolio-venture-monitoring:2026-Q3`).ip,
    ).toBe("203.0.113.10");

    // getVentureScorecard has no request caller and keeps its signature (NULL).
    getVentureScorecard({ projectId, actor: U, now: NOW });
    expect(latestAccess("venture_scorecard", "action = 'read'").ip).toBeNull();
  });

  test("deal-structure, dimension-input, site-announcement, industry and financing writers forward ip", () => {
    const hypothesis = hypothesize({
      project_id: projectId,
      hypothesized_by: U,
      rationale: "why",
      tax_structure_note: "tax",
      liability_isolation_note: "liability",
      financing_leverage_note: "leverage",
      exit_structure_note: "exit",
      now: NOW,
      ip: "203.0.113.11",
    });
    expect(latestAccess("deal_structure_hypothesis", "record_ref = ?", `${projectId}:${hypothesis.id}`).ip).toBe(
      "203.0.113.11",
    );
    completeFourAxisReview({
      hypothesis_id: hypothesis.id,
      reviewed_by: R,
      artifact_ref: "deliverables/reports/review.pdf",
      now: NOW,
      ip: "203.0.113.12",
    });
    expect(
      latestAccess("deal_structure_hypothesis", "record_ref = ?", `${projectId}:${hypothesis.id}:four_axis_review`).ip,
    ).toBe("203.0.113.12");

    const assertion = assertDimension({
      project_id: projectId,
      run_id: runId,
      var_key: "target.has_external_market_presence",
      value: { kind: "bool", value: true },
      evidence_ref: "doc:dim-1",
      asserted_by: U,
      rationale: "why",
      now: NOW,
      ip: "203.0.113.13",
    });
    expect(
      latestAccess(
        "dimension_input",
        "record_ref = ?",
        `${projectId}:target.has_external_market_presence:${assertion.id}`,
      ).ip,
    ).toBe("203.0.113.13");
    reviewDimension({ input_id: assertion.id, reviewed_by: R, now: NOW, ip: "203.0.113.14" });
    expect(
      latestAccess(
        "dimension_input",
        "record_ref = ?",
        `${projectId}:target.has_external_market_presence:${assertion.id}:review`,
      ).ip,
    ).toBe("203.0.113.14");

    const announcement = recordSiteAnnouncement(db, {
      projectId,
      announcedOn: "2026-03-10",
      announcementKind: "public_announcement",
      evidenceRef: "https://example.com/announcement",
      recordedBy: U,
      now: NOW,
      ip: "203.0.113.15",
    });
    expect(
      latestAccess("site_announcement", "record_ref = ?", `${projectId}:public_announcement:${announcement.id}`).ip,
    ).toBe("203.0.113.15");

    const binding = bindIndustry({
      project_id: projectId,
      industry_id: industryId,
      bound_by: U,
      rationale: "primary",
      now: NOW,
      ip: "203.0.113.16",
    });
    expect(latestAccess("project_industry", "record_ref = ?", `${projectId}:${binding.id}`).ip).toBe("203.0.113.16");
    const retired = retireIndustry({
      project_id: projectId,
      industry_id: industryId,
      retired_by: U,
      rationale: "retire",
      now: NOW,
      ip: "203.0.113.17",
    });
    expect(latestAccess("project_industry", "record_ref = ?", `${projectId}:${retired.id}`).ip).toBe("203.0.113.17");

    const entry = addFinancingEntry({
      project_id: projectId,
      kind: "source",
      name: "equity",
      amount_krw_m: 100,
      created_by: U,
      now: NOW,
      ip: "203.0.113.18",
    });
    expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${entry.id}`).ip).toBe(
      "203.0.113.18",
    );
    // Additive trailing optional 5th argument; 4-argument callers still compile and store NULL.
    const entry2 = addFinancingEntry({
      project_id: projectId,
      kind: "use",
      name: "capex",
      amount_krw_m: 100,
      created_by: U,
      now: NOW,
    });
    expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${entry2.id}`).ip).toBeNull();
    expect(removeFinancingEntry(projectId, entry.id, U, db, "203.0.113.19")).toBe(true);
    expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${entry.id}`).ip).toBe(
      "203.0.113.19",
    );
    expect(removeFinancingEntry(projectId, entry2.id, U, db)).toBe(true);
    expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${entry2.id}`).ip).toBeNull();
  });

  test("kill-criteria evaluation site forwards ip when reachable via gate-snapshot options", () => {
    const res = recordKillCriteriaEvaluation(
      {
        runId,
        projectId,
        procedure: "greenfield-screening",
        evaluatedBy: U,
        now: NOW,
        ip: "203.0.113.20",
      },
      db,
    );
    expect(res.rowIds.length).toBeGreaterThanOrEqual(0);
    expect(
      latestAccess("kill_criteria_evaluation", "record_ref = ?", `${projectId}:${runId}:greenfield-screening`).ip,
    ).toBe("203.0.113.20");
    const run2 = makeRun(projectId);
    recordKillCriteriaEvaluation(
      { runId: run2, projectId, procedure: "greenfield-screening", evaluatedBy: U, now: NOW },
      db,
    );
    expect(
      latestAccess("kill_criteria_evaluation", "record_ref = ?", `${projectId}:${run2}:greenfield-screening`).ip,
    ).toBeNull();
  });

  test("project MNPI read logging uses VisibilityOptions.ip; library callers omitting ip stay NULL", () => {
    const mnpiProject = makeProject(true);
    member(mnpiProject, U, "lead");
    db.run("INSERT INTO insider_list (project_id, user_id, added_at, reason) VALUES (?,?,?,?)", [
      mnpiProject,
      U,
      NOW,
      "fixture",
    ]);

    const ctxWithIp = {
      userId: U,
      role: "analyst",
      via: "cookie",
      scopes: ["read", "write"],
      mustChangePassword: false,
      requestContext: {
        method: "GET",
        path: "/api/projects",
        identityKey: "id-mnpi",
        ip: "203.0.113.21",
        userAgent: "MNPI/1.0",
      },
    } as Parameters<typeof visibleProject>[0];
    expect(visibleProject(ctxWithIp, mnpiProject)).not.toBeNull();
    expect(latestAccess("project", "record_ref = ?", mnpiProject).ip).toBe("203.0.113.21");

    const ctxNoIp = { ...ctxWithIp, requestContext: undefined } as Parameters<typeof visibleProject>[0];
    expect(listVisibleProjectsFor(ctxNoIp).some((p) => p.id === mnpiProject)).toBe(true);
    expect(latestAccess("project", "record_ref = ?", mnpiProject).ip).toBeNull();

    expect(visibleProject(ctxWithIp, mnpiProject, { includeClosed: true })).not.toBeNull();
    expect(latestAccess("project", "record_ref = ?", mnpiProject).ip).toBe("203.0.113.21");

    // Direct repository/library caller omits ip → NULL.
    expect(getProjectIfVisible(U, mnpiProject)).not.toBeNull();
    expect(latestAccess("project", "record_ref = ?", mnpiProject).ip).toBeNull();
    expect(listVisibleProjects(U, { ip: "203.0.113.22" }).some((p) => p.id === mnpiProject)).toBe(true);
    expect(latestAccess("project", "record_ref = ?", mnpiProject).ip).toBe("203.0.113.22");
  });

  test("pipeline promotion option and training ensurePlannedAccess forward ip; omitted ip stays NULL", () => {
    const opp = seedGreenfieldOpportunity();
    const promoted = promoteOpportunity(opp, {
      promotedBy: U,
      needToKnowBasis: "ip test promotion",
      ip: "203.0.113.23",
    });
    expect(latestAccess("project_member", "record_ref = ?", `${promoted.project.id}:${U}`).ip).toBe("203.0.113.23");

    const def = { id: "ip-scenario", seed: { projectId } } as Parameters<typeof ensurePlannedAccess>[1]["def"];
    const plannedBase = {
      persona_key: "ip-persona",
      account_kind: "learner" as const,
      role: "analyst" as const,
      learner_no: null,
      display_name: "IP Persona",
      project_role: "member" as const,
      exists: false,
      existing_training_owned: false,
      action: "create" as const,
    };
    const out1 = ensurePlannedAccess(db, {
      def,
      runId,
      runSeq: 1,
      planned: [{ ...plannedBase, user_id: "ip-grantee-a" }],
      actor: U,
      now: NOW,
      copyProjectIds: [projectId],
      sharedProjectId: projectId,
      ip: "203.0.113.24",
    });
    expect(out1.membershipsGranted).toBe(1);
    expect(latestAccess("project_member", "record_ref = ?", `${projectId}:ip-grantee-a`).ip).toBe("203.0.113.24");

    const out2 = ensurePlannedAccess(db, {
      def,
      runId,
      runSeq: 1,
      planned: [{ ...plannedBase, user_id: "ip-grantee-b" }],
      actor: U,
      now: NOW,
      copyProjectIds: [projectId],
      sharedProjectId: projectId,
    });
    expect(out2.membershipsGranted).toBe(1);
    expect(latestAccess("project_member", "record_ref = ?", `${projectId}:ip-grantee-b`).ip).toBeNull();
  });
});

describe("route handlers pass the trusted normalized IP", () => {
  test("deal-structure POST actions store trusted edge IP and ignore spoofed X-Forwarded-For", async () => {
    declareTrustedEdge();
    try {
      const headers = edgeHeaders({
        cookie: userCookie,
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.30",
        "x-forwarded-for": "198.51.100.55",
      });
      const hyp = await nextRequest(`/api/projects/${projectId}/deal-structure`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "hypothesize",
          rationale: "route hypothesis",
          tax_structure_note: "tax",
          liability_isolation_note: "liability",
          financing_leverage_note: "leverage",
          exit_structure_note: "exit",
        }),
      });
      expect(hyp.status).toBe(201);
      const hypBody = (await hyp.json()) as { data: { id: string } };
      expect(latestAccess("deal_structure_hypothesis", "record_ref = ?", `${projectId}:${hypBody.data.id}`).ip).toBe(
        "203.0.113.30",
      );

      const complete = await nextRequest(`/api/projects/${projectId}/deal-structure`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "complete_four_axis",
          hypothesis_id: hypBody.data.id,
          artifact_ref: "doc:four-axis",
        }),
      });
      expect(complete.status).toBe(200);
      expect(
        latestAccess("deal_structure_hypothesis", "record_ref = ?", `${projectId}:${hypBody.data.id}:four_axis_review`)
          .ip,
      ).toBe("203.0.113.30");

      const add = await nextRequest(`/api/projects/${projectId}/deal-structure`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "add_financing_entry",
          kind: "source",
          name: "route-equity",
          amount_krw_m: 50,
        }),
      });
      expect(add.status).toBe(201);
      const addBody = (await add.json()) as { data: { id: string } };
      expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${addBody.data.id}`).ip).toBe(
        "203.0.113.30",
      );

      const remove = await nextRequest(`/api/projects/${projectId}/deal-structure`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "remove_financing_entry", entry_id: addBody.data.id }),
      });
      expect(remove.status).toBe(200);
      expect(latestAccess("financing_sources_uses", "record_ref = ?", `${projectId}:${addBody.data.id}`).ip).toBe(
        "203.0.113.30",
      );
    } finally {
      clearTrustedEdge();
    }
  });

  test("dimension-input assert and review routes, site-announcement and industries routes store trusted IP", async () => {
    declareTrustedEdge();
    try {
      const headers = edgeHeaders({
        cookie: userCookie,
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.40",
      });
      const asserted = await nextRequest(`/api/projects/${projectId}/dimension-inputs`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          var_key: "target.has_external_market_presence",
          value: true,
          evidence_ref: "doc:route-dim",
          rationale: "route dim",
        }),
      });
      expect(asserted.status).toBe(201);
      const assertedBody = (await asserted.json()) as { data: { id: string } };
      expect(
        latestAccess(
          "dimension_input",
          "record_ref = ?",
          `${projectId}:target.has_external_market_presence:${assertedBody.data.id}`,
        ).ip,
      ).toBe("203.0.113.40");

      const reviewed = await nextRequest(`/api/projects/${projectId}/dimension-inputs/${assertedBody.data.id}/review`, {
        method: "POST",
        headers: edgeHeaders({
          cookie: reviewerCookie,
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.41",
        }),
        body: JSON.stringify({}),
      });
      expect(reviewed.status).toBe(200);
      expect(
        latestAccess(
          "dimension_input",
          "record_ref = ?",
          `${projectId}:target.has_external_market_presence:${assertedBody.data.id}:review`,
        ).ip,
      ).toBe("203.0.113.41");

      const announcement = await nextRequest(`/api/projects/${projectId}/site-announcement`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          announced_on: "2026-03-10",
          announcement_kind: "public_announcement",
          evidence_ref: "https://example.com/route-announce",
        }),
      });
      expect(announcement.status).toBe(201);
      const announcementBody = (await announcement.json()) as { data: { id: string } };
      expect(
        latestAccess(
          "site_announcement",
          "record_ref = ?",
          `${projectId}:public_announcement:${announcementBody.data.id}`,
        ).ip,
      ).toBe("203.0.113.40");

      const bound = await nextRequest(`/api/projects/${projectId}/industries`, {
        method: "POST",
        headers,
        body: JSON.stringify({ industry_id: industryId, rationale: "route bind" }),
      });
      expect(bound.status).toBe(201);
      const boundBody = (await bound.json()) as { data: { binding: { id: string } } };
      expect(latestAccess("project_industry", "record_ref = ?", `${projectId}:${boundBody.data.binding.id}`).ip).toBe(
        "203.0.113.40",
      );

      const retired = await nextRequest(
        `/api/projects/${projectId}/industries?industry_id=${encodeURIComponent(industryId)}&rationale=route%20retire`,
        { method: "DELETE", headers },
      );
      expect(retired.status).toBe(200);
      const retiredBody = (await retired.json()) as { data: { binding: { id: string } } };
      expect(latestAccess("project_industry", "record_ref = ?", `${projectId}:${retiredBody.data.binding.id}`).ip).toBe(
        "203.0.113.40",
      );
    } finally {
      clearTrustedEdge();
    }
  });

  test("greenfield scorecard and greenfield-scope routes store trusted IP; untrusted stores NULL", async () => {
    const gf = makeGreenfieldProject();
    declareTrustedEdge();
    try {
      const headers = edgeHeaders({
        cookie: userCookie,
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.50",
        "x-forwarded-for": "198.51.100.99",
      });
      const score = await nextRequest(`/api/projects/${gf.projectId}/post-management/scorecard`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          review_cycle: "2026-Q4",
          measures: [
            {
              measure_key: "utilisation_pct",
              value: 80,
              target_value: 100,
              status: "deviation",
              evidence_ref: "doc:score-1",
            },
          ],
        }),
      });
      expect(score.status).toBe(201);
      expect(
        latestAccess("venture_scorecard", "record_ref = ?", `${gf.projectId}:portfolio-venture-monitoring:2026-Q4`).ip,
      ).toBe("203.0.113.50");

      const scope = await nextRequest(`/api/projects/${gf.projectId}/greenfield-scope`, {
        method: "POST",
        headers,
        body: JSON.stringify({ site_required: true, rationale: "route site scope" }),
      });
      expect(scope.status).toBe(201);
      const scopeRow = db
        .query(
          "SELECT ip FROM data_access_log WHERE table_key = 'dimension_input' AND record_ref LIKE ? ORDER BY rowid DESC LIMIT 1",
        )
        .get(`${gf.projectId}:project.site_required:%`) as { ip: string | null } | null;
      expect(scopeRow?.ip).toBe("203.0.113.50");
    } finally {
      clearTrustedEdge();
    }

    const gf2 = makeGreenfieldProject();
    const untrusted = await nextRequest(`/api/projects/${gf2.projectId}/post-management/scorecard`, {
      method: "POST",
      headers: {
        cookie: userCookie,
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.51",
        "x-forwarded-for": "198.51.100.100",
      },
      body: JSON.stringify({
        review_cycle: "2026-Q4",
        measures: [
          {
            measure_key: "utilisation_pct",
            value: 80,
            target_value: 100,
            status: "deviation",
            evidence_ref: "doc:score-2",
          },
        ],
      }),
    });
    expect(untrusted.status).toBe(201);
    expect(
      latestAccess("venture_scorecard", "record_ref = ?", `${gf2.projectId}:portfolio-venture-monitoring:2026-Q4`).ip,
    ).toBeNull();
  });
});
