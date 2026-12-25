/**
 * partner_dd_finding route validation — the POST/PUT routes must accept and
 * reject exactly the table CHECK vocabulary from migration 0031:
 *   severity   IN ('red', 'amber', 'green')
 *   workstream IN ('financial_distress', 'ip_chain', 'general')
 * A value the CHECK rejects must return the route's normal 400 invalid_request,
 * never reach SQLite as a constraint 500, and the old high|medium|low severity
 * vocabulary is refused. DEC-20261215-07.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-partner-dd-findings.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = "2026-12-15T09:00:00Z";
const ANALYST = "partner-dd-analyst";
const VIEWER = "partner-dd-viewer";
let analystCookie = "";
let viewerCookie = "";
let projectId = "";
let partnerId = "";

const SEVERITIES = ["red", "amber", "green"] as const;
const WORKSTREAMS = ["financial_distress", "ip_chain", "general"] as const;

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
const json = (cookie: string, body: unknown, method = "POST") => ({
  method,
  headers: { cookie, "content-type": "application/json" },
  body: JSON.stringify(body),
});
const findingsPath = () => `/api/projects/${projectId}/partners/${partnerId}/findings`;
const findingCount = () =>
  (db.query("SELECT COUNT(*) AS n FROM partner_dd_finding WHERE project_id = ?").get(projectId) as { n: number }).n;

beforeAll(async () => {
  await createUser(db, {
    userId: ANALYST,
    role: "analyst",
    password: testPassword("partner-dd-1234"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: VIEWER,
    role: "viewer",
    password: testPassword("partner-view-1234"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: VIEWER, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");

  const login = async (userId: string, password: string): Promise<string> => {
    const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
    return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
  };
  analystCookie = await login(ANALYST, testPassword("partner-dd-1234"));
  viewerCookie = await login(VIEWER, testPassword("partner-view-1234"));

  projectId = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [
    projectId,
    `PDD-${projectId.slice(-8)}`,
    NOW,
  ]);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [projectId, ANALYST, "lead", "test", NOW, "partner dd test"],
  );
  partnerId = ulid();
  db.run("INSERT INTO partner_candidate (id, project_id, name, partner_type) VALUES (?,?,?,?)", [
    partnerId,
    projectId,
    "Acme Holdings",
    "jv",
  ]);
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("POST partner DD findings — DB CHECK vocabulary", () => {
  test("each allowed severity red|amber|green is stored", async () => {
    for (const severity of SEVERITIES) {
      const res = await req(
        findingsPath(),
        json(analystCookie, { workstream: "financial_distress", severity, description: `finding ${severity}` }),
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as { data: { id: string; severity: string; workstream: string } };
      expect(body.data.severity).toBe(severity);
      const row = db.query("SELECT severity, workstream FROM partner_dd_finding WHERE id = ?").get(body.data.id) as {
        severity: string;
        workstream: string;
      };
      expect(row).toEqual({ severity, workstream: "financial_distress" });
    }
  });

  test("each allowed workstream financial_distress|ip_chain|general is stored", async () => {
    for (const workstream of WORKSTREAMS) {
      const res = await req(
        findingsPath(),
        json(analystCookie, { workstream, severity: "red", description: `workstream ${workstream}` }),
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as { data: { id: string; severity: string; workstream: string } };
      expect(body.data.workstream).toBe(workstream);
      expect(body.data.severity).toBe("red");
      const row = db.query("SELECT workstream FROM partner_dd_finding WHERE id = ?").get(body.data.id) as {
        workstream: string;
      };
      expect(row.workstream).toBe(workstream);
    }
    // The kill-criteria tripwires read severity='red' on these workstreams.
    const redCount = db
      .query(
        "SELECT COUNT(*) AS n FROM partner_dd_finding WHERE project_id = ? AND severity = 'red' AND workstream IN ('ip_chain','financial_distress')",
      )
      .get(projectId) as { n: number };
    // 1 red from the severity loop (financial_distress) + red financial_distress + red ip_chain.
    expect(redCount.n).toBe(3);
  });

  test("old high|medium|low vocabulary is refused with 400 invalid_request and nothing is stored", async () => {
    const before = findingCount();
    for (const severity of ["high", "medium", "low"]) {
      const res = await req(
        findingsPath(),
        json(analystCookie, { workstream: "financial_distress", severity, description: `old ${severity}` }),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("invalid_request");
      expect(body.error.message).toBe("severity must be one of: red | amber | green.");
    }
    expect(findingCount()).toBe(before);
  });

  test("a workstream outside the CHECK vocabulary is refused with 400 invalid_request and nothing is stored", async () => {
    const before = findingCount();
    for (const workstream of ["legal", "재무"]) {
      const res = await req(
        findingsPath(),
        json(analystCookie, { workstream, severity: "amber", description: "bad workstream" }),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("invalid_request");
      expect(body.error.message).toBe("workstream must be one of: financial_distress | ip_chain | general.");
    }
    expect(findingCount()).toBe(before);
  });

  test("viewer role stays forbidden before vocabulary validation", async () => {
    const res = await req(
      findingsPath(),
      json(viewerCookie, { workstream: "general", severity: "red", description: "viewer attempt" }),
    );
    expect(res.status).toBe(403);
  });
});

describe("PUT partner DD findings — DB CHECK vocabulary", () => {
  let findingId = "";

  test("each allowed severity is accepted on update", async () => {
    const create = await req(
      findingsPath(),
      json(analystCookie, { workstream: "general", severity: "amber", description: "update target" }),
    );
    expect(create.status).toBe(201);
    findingId = ((await create.json()) as { data: { id: string } }).data.id;

    for (const severity of SEVERITIES) {
      const res = await req(`${findingsPath()}/${findingId}`, json(analystCookie, { severity }, "PUT"));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: { severity: string } };
      expect(body.data.severity).toBe(severity);
    }
    const res = await req(
      `${findingsPath()}/${findingId}`,
      json(analystCookie, { workstream: "ip_chain", severity: "red" }, "PUT"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { workstream: string; severity: string } };
    expect(body.data).toMatchObject({ workstream: "ip_chain", severity: "red" });
  });

  test("old severity vocabulary is refused with 400 invalid_request and the row is unchanged", async () => {
    for (const severity of ["high", "medium", "low"]) {
      const res = await req(`${findingsPath()}/${findingId}`, json(analystCookie, { severity }, "PUT"));
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("invalid_request");
      expect(body.error.message).toBe("severity must be one of: red | amber | green.");
    }
    const row = db.query("SELECT workstream, severity FROM partner_dd_finding WHERE id = ?").get(findingId) as {
      workstream: string;
      severity: string;
    };
    expect(row).toEqual({ workstream: "ip_chain", severity: "red" });
  });

  test("a workstream outside the CHECK vocabulary is refused with 400 invalid_request and the row is unchanged", async () => {
    const res = await req(`${findingsPath()}/${findingId}`, json(analystCookie, { workstream: "legal" }, "PUT"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.message).toBe("workstream must be one of: financial_distress | ip_chain | general.");
    const row = db.query("SELECT workstream FROM partner_dd_finding WHERE id = ?").get(findingId) as {
      workstream: string;
    };
    expect(row.workstream).toBe("ip_chain");
  });
});
