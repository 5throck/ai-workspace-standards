// @version 1.0.0
/**
 * ADR-0021 policy-change pipeline (T-20261209-003): POST
 * /api/admin/policy-changes records ONE policy_change plus N policy_impact
 * rows in a transaction, fires the notification path and audits the write.
 * The tables existed since migration 0011 with no writer; this exercises the
 * real Route Handler through nextRequest() on a scratch SQLite.
 */
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "policy-change-api-"));
const TEST_DB_PATH = join(TMP, "policy-change.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { recordPolicyChange, PolicyChangeValidationError } = await import("../../db/lib/policy-change.ts");

const NOW = new Date("2026-12-09T09:00:00.000Z").toISOString();
const POLICY_ID = "pol-test-1";
const ROUTE = "/api/admin/policy-changes";

let adminCookie: string;
let analystCookie: string;
let viewerCookie: string;

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  expect(res.status).toBe(200);
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function post(body: unknown, cookie: string | null): Promise<Response> {
  return nextRequest(ROUTE, {
    method: "POST",
    body: JSON.stringify(body),
    headers: cookie ? { cookie } : {},
  });
}

beforeAll(async () => {
  db.run(
    "INSERT INTO policy (id, scope, entity_id, region_code, name, version, effective_from, superseded_by, doc_path) VALUES (?,?,?,?,?,?,?,?,?)",
    [
      POLICY_ID,
      "shared",
      null,
      null,
      "Group investment policy",
      "v1",
      "2026-01-01",
      null,
      "policies/group/neb-policy.md",
    ],
  );
  for (const [userId, role, password] of [
    ["pc-admin", "admin", testPassword("pc-admin-123")],
    ["pc-analyst", "analyst", testPassword("pc-analyst-1")],
    ["pc-viewer", "viewer", testPassword("pc-viewer-1")],
  ] as const) {
    await createUser(db, { userId, role, password, createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id IN ('pc-admin','pc-analyst','pc-viewer')");
  adminCookie = await loginCookie("pc-admin", testPassword("pc-admin-123"));
  analystCookie = await loginCookie("pc-analyst", testPassword("pc-analyst-1"));
  viewerCookie = await loginCookie("pc-viewer", testPassword("pc-viewer-1"));
});

afterAll(() => {
  resetDb();
  rmSync(TMP, { recursive: true, force: true });
});

describe("POST /api/admin/policy-changes", () => {
  test("401 unauthenticated, 403 analyst/viewer (C-4 admin gate on /api/admin/**)", async () => {
    expect((await post({}, null)).status).toBe(401);
    for (const cookie of [viewerCookie, analystCookie]) {
      const res = await post({ policy_id: POLICY_ID, to_version: "v2", summary: "x", impacts: [] }, cookie);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("admin_required");
    }
  });

  test("writes one policy_change + N policy_impact, notifies and audits", async () => {
    const body = {
      policy_id: POLICY_ID,
      from_version: "v1",
      to_version: "v2",
      summary: "Tighten the partner-screening threshold",
      adr_ref: "ADR-0021",
      impacts: [
        { target_type: "procedure", target_id: "greenfield-fs", impact: "step 4 wording", action: "revise" },
        { target_type: "checklist", target_id: "legal-regulatory-checklist", status: "pending" },
        { target_type: "glossary", target_id: "partner-screening" },
      ],
    };
    const res = await post(body, adminCookie);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data).toMatchObject({ policy_id: POLICY_ID, impact_count: 3 });
    expect(json.data.policy_change_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);

    const change = db
      .query(
        "SELECT policy_id, from_version, to_version, summary, adr_ref, detected_at, applied_at FROM policy_change WHERE id = ?",
      )
      .get(json.data.policy_change_id);
    expect(change).toMatchObject({
      policy_id: POLICY_ID,
      from_version: "v1",
      to_version: "v2",
      summary: "Tighten the partner-screening threshold",
      adr_ref: "ADR-0021",
      applied_at: null,
    });

    const impacts = db
      .query("SELECT target_type, target_id, status FROM policy_impact WHERE policy_change_id = ? ORDER BY target_type")
      .all(json.data.policy_change_id);
    expect(impacts).toHaveLength(3);
    expect(impacts).toContainEqual({ target_type: "procedure", target_id: "greenfield-fs", status: "pending" });
    expect(impacts).toContainEqual({
      target_type: "checklist",
      target_id: "legal-regulatory-checklist",
      status: "pending",
    });

    // Notification path fired in the same write.
    const notification = db
      .query("SELECT trigger_type, severity, user_id, project_id, source_ref FROM notification WHERE id = ?")
      .get(json.data.notification_id);
    expect(notification).toMatchObject({
      trigger_type: "regulation_change",
      severity: "ops",
      user_id: "system",
      project_id: null,
      source_ref: `policy_change:${json.data.policy_change_id}`,
    });

    const audit = db
      .query(
        "SELECT actor_user_id, action, target FROM audit_log WHERE action = 'policy_change_recorded' ORDER BY created_at DESC LIMIT 1",
      )
      .get();
    expect(audit).toMatchObject({ actor_user_id: "pc-admin" });
    expect((audit as { target: string }).target).toContain("impacts=3");

    // Retroactivity NOT applied: no pin rows are touched by this path.
    expect((db.query("SELECT COUNT(*) AS n FROM project_policy_pin").get() as { n: number }).n).toBe(0);
  });

  test("unknown policy -> 400 policy_not_found, nothing written", async () => {
    const before = (db.query("SELECT COUNT(*) AS n FROM policy_change").get() as { n: number }).n;
    const res = await post({ policy_id: "nope", to_version: "v2", summary: "s", impacts: [] }, adminCookie);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("policy_not_found");
    expect((db.query("SELECT COUNT(*) AS n FROM policy_change").get() as { n: number }).n).toBe(before);
  });

  test("invalid impact target_type -> 400, nothing written", async () => {
    const before = (db.query("SELECT COUNT(*) AS n FROM policy_change").get() as { n: number }).n;
    const res = await post(
      { policy_id: POLICY_ID, to_version: "v3", summary: "s", impacts: [{ target_type: "planet", target_id: "x" }] },
      adminCookie,
    );
    expect(res.status).toBe(400);
    expect((db.query("SELECT COUNT(*) AS n FROM policy_change").get() as { n: number }).n).toBe(before);
  });

  test("lib resolves by doc_path and rejects a missing summary", () => {
    const r = recordPolicyChange(
      db,
      { doc_path: "policies/group/neb-policy.md", to_version: "v4", summary: "by doc path", impacts: [] },
      { actor: "pc-admin", now: NOW },
    );
    expect(r.policy_id).toBe(POLICY_ID);
    expect(() =>
      recordPolicyChange(
        db,
        { policy_id: POLICY_ID, to_version: "v5", summary: " ", impacts: [] },
        { actor: "pc-admin", now: NOW },
      ),
    ).toThrow(PolicyChangeValidationError);
  });
});
