// data_access_log.ip population and admin audit-log origin fields
// (design 2026-12-21-auth-audit-findings-remediation-design §5, §4.3).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-data-access-log-ip.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { grantProjectMembership, setMnpiFlag, appendAudit } = await import("../../db/lib/access-control.ts");
const { issueSession } = await import("../../db/lib/accounts.ts");
const { SESSION_COOKIE } = await import("../../app/web-next/lib/auth.ts");
const { listOverridesHandler } = await import("../../app/web-next/lib/kill-override-http.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = "2026-12-21T10:00:00.000Z";

function makeProject(id: string): void {
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, `NP-${id}`, NOW]);
  db.run(
    "INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, classified_by, classified_at) VALUES (?,?,?,?,?)",
    [id, "internal", 0, "dal-admin", NOW],
  );
}
function makeUserRow(userId: string, role = "analyst"): void {
  db.run(
    "INSERT INTO app_user (id, user_id, role, status, password_salt, password_hash, password_iterations, must_change_password, created_at) VALUES (?,?,?,?,?,?,?,0,?)",
    [ulid(), userId, role, "active", "salt", "hash", 1, NOW],
  );
}
function latestAccessRow(tableKey: string, recordRef?: string): Record<string, unknown> {
  const row = recordRef
    ? db
        .query("SELECT * FROM data_access_log WHERE table_key = ? AND record_ref = ? ORDER BY rowid DESC LIMIT 1")
        .get(tableKey, recordRef)
    : db.query("SELECT * FROM data_access_log WHERE table_key = ? ORDER BY rowid DESC LIMIT 1").get(tableKey);
  return row as Record<string, unknown>;
}
const cookieFor = (token: string): string => `${SESSION_COOKIE}=${token}`;

const routeUser = "dal-route-user";
let routeCookie: string;
const adminUser = "dal-admin";
let adminCookie: string;
let routeProject: string;
let oppTrusted: string;
let oppUntrusted: string;

function seedGreenfieldOpportunity(): string {
  const oppId = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    oppId,
    `opp-${oppId.slice(-6)}`,
    "산업 테스트",
    "selected",
    routeUser,
    NOW,
  ]);
  db.run(
    "INSERT INTO route_decision (id, opportunity_id, track, rationale, alternatives_considered, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,?,1)",
    [ulid(), oppId, "greenfield", "test route", "M&A 대안 검토 후 제외", routeUser, NOW],
  );
  db.run(
    `INSERT INTO greenfield_assessment (id, opportunity_id, entry_strategy, alternatives_considered, rationale, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), oppId, "직접 진출", "M&A 대안 검토", "test", routeUser, NOW, NOW],
  );
  db.run("UPDATE opportunity SET capability_gap_json = ? WHERE id = ?", [
    JSON.stringify({ rows: [{ id: "gap-1", capability: "g1", resolution: "hire" }], updatedAt: NOW }),
    oppId,
  ]);
  for (const gate of ["screening", "pre_fs"]) {
    db.run(
      "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), "opportunity", oppId, gate, "go", "test gate", routeUser, NOW],
    );
  }
  return oppId;
}

beforeAll(async () => {
  makeUserRow(routeUser, "analyst");
  makeUserRow(adminUser, "admin");
  makeUserRow("dal-setter", "analyst");
  makeUserRow("dal-grantee", "analyst");
  makeUserRow("dal-other", "analyst");
  routeCookie = cookieFor(issueSession(db, { userId: routeUser, now: new Date().toISOString() }).token);
  adminCookie = cookieFor(issueSession(db, { userId: adminUser, now: new Date().toISOString() }).token);

  makeProject("p-dal");
  makeProject("p-route");
  routeProject = "p-route";
  grantProjectMembership(db, {
    projectId: routeProject,
    userId: routeUser,
    projectRole: "lead",
    grantedBy: "dal-admin",
    needToKnowBasis: "route access",
    now: NOW,
  });
  oppTrusted = seedGreenfieldOpportunity();
  oppUntrusted = seedGreenfieldOpportunity();
});

afterAll(() => {
  clearTrustedEdge();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("grantProjectMembership / setMnpiFlag ip plumbing", () => {
  test("grantProjectMembership writes ip when supplied and NULL when omitted", () => {
    grantProjectMembership(db, {
      projectId: "p-dal",
      userId: "dal-grantee",
      projectRole: "member",
      grantedBy: "dal-setter",
      needToKnowBasis: "need to know",
      now: NOW,
      ip: "203.0.113.5",
    });
    expect(latestAccessRow("project_member", "p-dal:dal-grantee").ip).toBe("203.0.113.5");

    grantProjectMembership(db, {
      projectId: "p-dal",
      userId: "dal-other",
      projectRole: "member",
      grantedBy: "dal-setter",
      needToKnowBasis: "need to know",
      now: NOW,
    });
    expect(latestAccessRow("project_member", "p-dal:dal-other").ip).toBeNull();
  });

  test("setMnpiFlag writes ip when supplied and NULL when omitted", () => {
    grantProjectMembership(db, {
      projectId: "p-dal",
      userId: "dal-setter",
      projectRole: "lead",
      grantedBy: "dal-admin",
      needToKnowBasis: "setter access",
      now: NOW,
    });
    setMnpiFlag(db, {
      projectId: "p-dal",
      mnpiFlag: 1,
      setBy: "dal-setter",
      reason: "sensitive",
      now: NOW,
      ip: "203.0.113.6",
    });
    expect(latestAccessRow("project_classification", "p-dal:mnpi_flag=1").ip).toBe("203.0.113.6");

    setMnpiFlag(db, {
      projectId: "p-dal",
      mnpiFlag: 0,
      setBy: "dal-setter",
      reason: "downgrade",
      now: NOW,
    });
    expect(latestAccessRow("project_classification", "p-dal:mnpi_flag=0").ip).toBeNull();
  });
});

describe("route-level data_access_log.ip", () => {
  test("GET /api/projects/:id/conditions stores trusted edge IP, ignores XFF, and stores NULL untrusted", async () => {
    declareTrustedEdge();
    try {
      const trusted = await nextRequest(`/api/projects/${routeProject}/conditions`, {
        headers: edgeHeaders({
          cookie: routeCookie,
          "cf-connecting-ip": "203.0.113.77",
          "x-forwarded-for": "198.51.100.9",
        }),
      });
      expect(trusted.status).toBe(200);
      expect(latestAccessRow("condition_precedent", routeProject).ip).toBe("203.0.113.77");
    } finally {
      clearTrustedEdge();
    }
    const untrusted = await nextRequest(`/api/projects/${routeProject}/conditions`, {
      headers: { cookie: routeCookie, "cf-connecting-ip": "203.0.113.78", "x-forwarded-for": "198.51.100.10" },
    });
    expect(untrusted.status).toBe(200);
    expect(latestAccessRow("condition_precedent", routeProject).ip).toBeNull();
  });

  test("kill-override list handler stores trusted IP and NULL untrusted", async () => {
    declareTrustedEdge();
    try {
      const req = new Request(`http://localhost/api/projects/${routeProject}/kill-overrides`, {
        headers: edgeHeaders({
          cookie: routeCookie,
          "cf-connecting-ip": "203.0.113.81",
          "x-forwarded-for": "198.51.100.11",
        }),
      });
      const res = await listOverridesHandler(req, "project", routeProject);
      expect(res.status).toBe(200);
      expect(latestAccessRow("kill_criteria_override", routeProject).ip).toBe("203.0.113.81");
    } finally {
      clearTrustedEdge();
    }
    const req = new Request(`http://localhost/api/projects/${routeProject}/kill-overrides`, {
      headers: { cookie: routeCookie, "cf-connecting-ip": "203.0.113.82" },
    });
    const res = await listOverridesHandler(req, "project", routeProject);
    expect(res.status).toBe(200);
    expect(latestAccessRow("kill_criteria_override", routeProject).ip).toBeNull();
  });

  test("POST /api/opportunities/:id/promote forwards the trusted IP into membership data_access_log", async () => {
    declareTrustedEdge();
    try {
      const res = await nextRequest(`/api/opportunities/${oppTrusted}/promote`, {
        method: "POST",
        body: JSON.stringify({ needToKnowBasis: "promotion basis" }),
        headers: edgeHeaders({
          "content-type": "application/json",
          cookie: routeCookie,
          "cf-connecting-ip": "203.0.113.91",
          "x-forwarded-for": "198.51.100.12",
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: { project_id: string } };
      const row = latestAccessRow("project_member", `${body.data.project_id}:${routeUser}`);
      expect(row.ip).toBe("203.0.113.91");
    } finally {
      clearTrustedEdge();
    }
    const res = await nextRequest(`/api/opportunities/${oppUntrusted}/promote`, {
      method: "POST",
      body: JSON.stringify({ needToKnowBasis: "promotion basis" }),
      headers: { "content-type": "application/json", cookie: routeCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { project_id: string } };
    expect(latestAccessRow("project_member", `${body.data.project_id}:${routeUser}`).ip).toBeNull();
  });
});

describe("GET /api/admin/audit-log additive origin fields and filters", () => {
  test("returns nullable origin columns and matches ?actor= against attempted_user_id", async () => {
    appendAudit(db, {
      actor: "(anonymous)",
      action: "login_failed",
      target: "attempted-user-1",
      now: "2026-12-21T10:00:01.000Z",
      ip: "203.0.113.5",
      userAgent: "UA/1",
      route: "POST /api/auth/login",
      detail: "unknown_user",
      attemptedUserId: "attempted-user-1",
    });
    appendAudit(db, {
      actor: "dal-admin",
      action: "login",
      target: "session-1",
      now: "2026-12-21T10:00:02.000Z",
    });

    const res = await nextRequest("/api/admin/audit-log?action=login_failed&actor=attempted-user-1", {
      headers: { cookie: adminCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      actor_user_id: "(anonymous)",
      action: "login_failed",
      target: "attempted-user-1",
      ip: "203.0.113.5",
      user_agent: "UA/1",
      route: "POST /api/auth/login",
      detail: "unknown_user",
      attempted_user_id: "attempted-user-1",
    });

    const nulls = await nextRequest("/api/admin/audit-log?action=login&limit=1", {
      headers: { cookie: adminCookie },
    });
    const nullBody = (await nulls.json()) as { data: Array<Record<string, unknown>>; meta: { limit: number } };
    expect(nullBody.meta.limit).toBe(1);
    expect(nullBody.data).toHaveLength(1);
    const row = nullBody.data[0] as Record<string, unknown>;
    expect(row.action).toBe("login");
    for (const key of ["ip", "user_agent", "route", "detail", "attempted_user_id"]) {
      expect(row).toHaveProperty(key);
      expect(row[key]).toBeNull();
    }

    const before = await nextRequest("/api/admin/audit-log?action=login&before=2026-12-21T10:00:02.000Z", {
      headers: { cookie: adminCookie },
    });
    const beforeBody = (await before.json()) as { data: Array<Record<string, unknown>> };
    // `before` is strict (<): the 10:00:02 login row is excluded; the
    // 10:00:01 login_failed row matches the `login` action prefix.
    expect(beforeBody.data).toHaveLength(1);
    expect(beforeBody.data[0]).toMatchObject({ action: "login_failed", target: "attempted-user-1" });
  });
});
