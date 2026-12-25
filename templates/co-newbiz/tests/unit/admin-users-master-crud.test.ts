// @version 1.0.0
/**
 * Admin console CRUD routes: user display-name edit (PUT /api/admin/users/:id set_display_name) and
 * master-data PUT/DELETE. Each needs auth (401), the admin role (403), valid input (400) and an audit row.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-admin-users-master-crud.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

const NOW = new Date().toISOString();

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

const PASSWORDS: Record<string, string> = {
  root: testPassword("root-12345"),
  alice: testPassword("alice-12345"),
  bob: testPassword("bob-123456"),
};
let adminCookie: string;
let analystCookie: string;
let viewerCookie: string;

beforeAll(async () => {
  declareTrustedEdge();
  for (const [userId, role] of [
    ["root", "admin"],
    ["alice", "analyst"],
    ["bob", "viewer"],
  ] as const) {
    await createUser(db, { userId, role, password: PASSWORDS[userId], createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  adminCookie = await loginCookie("root", testPassword("root-12345"));
  analystCookie = await loginCookie("alice", testPassword("alice-12345"));
  viewerCookie = await loginCookie("bob", testPassword("bob-123456"));
});

afterAll(async () => {
  clearTrustedEdge();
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

async function errCode(res: Response): Promise<string | undefined> {
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { error?: { code?: string } } | null;
  return body?.error?.code;
}
const get = (path: string, cookie: string) => req(path, { headers: { cookie } });

const json = (cookie: string | null, method: string, path: string, payload: unknown) =>
  req(path, { method, headers: cookie ? { cookie } : {}, body: JSON.stringify(payload) });
const auditCount = (action: string, target: string): number =>
  (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ? AND target = ?").get(action, target) as { n: number })
    .n;

describe("PUT /api/admin/users/:userId set_display_name", () => {
  const path = "/api/admin/users/alice";
  test("401 without a session", async () => {
    expect((await json(null, "PUT", path, { action: "set_display_name", display_name: "Alice K" })).status).toBe(401);
  });
  test("403 for analyst and viewer", async () => {
    for (const cookie of [analystCookie, viewerCookie]) {
      const res = await json(cookie, "PUT", path, { action: "set_display_name", display_name: "Alice K" });
      expect(res.status).toBe(403);
      expect(await errCode(res)).toBe("admin_required");
    }
  });
  test("400 for empty or over-long names", async () => {
    for (const display_name of ["", "   ", "x".repeat(61)]) {
      expect((await json(adminCookie, "PUT", path, { action: "set_display_name", display_name })).status).toBe(400);
    }
    expect((await json(adminCookie, "PUT", path, { action: "set_display_name" })).status).toBe(400);
  });
  test("404 for an unknown user", async () => {
    expect(
      (await json(adminCookie, "PUT", "/api/admin/users/nobody", { action: "set_display_name", display_name: "X" }))
        .status,
    ).toBe(404);
  });
  test("200 updates the name and writes an audit row", async () => {
    const res = await json(adminCookie, "PUT", path, { action: "set_display_name", display_name: "  Alice K  " });
    expect(res.status).toBe(200);
    const row = db.query("SELECT display_name FROM app_user WHERE user_id = 'alice'").get() as { display_name: string };
    expect(row.display_name).toBe("Alice K");
    expect(auditCount("account_set_display_name", "alice")).toBe(1);
  });
});

describe("master-data PUT / DELETE", () => {
  const MD = "/api/admin/master-data";
  test("setup: admin adds a currency code", async () => {
    expect(
      (await json(adminCookie, "POST", MD, { table: "md_currency", id: "CUR1", fields: { iso_code: "XQZ" } })).status,
    ).toBe(201);
  });
  test("401 without a session, 403 for non-admin", async () => {
    expect(
      (await json(null, "PUT", MD, { table: "md_currency", id: "CUR1", fields: { iso_code: "USD" } })).status,
    ).toBe(401);
    for (const method of ["PUT", "DELETE"]) {
      for (const cookie of [analystCookie, viewerCookie]) {
        const res = await json(cookie, method, MD, { table: "md_currency", id: "CUR1", fields: { iso_code: "USD" } });
        expect(res.status).toBe(403);
        expect(await errCode(res)).toBe("admin_required");
      }
    }
  });
  test("400 for unknown table, missing id, no editable fields, missing row", async () => {
    expect((await json(adminCookie, "PUT", MD, { table: "app_user", id: "x", fields: { a: 1 } })).status).toBe(400);
    expect((await json(adminCookie, "PUT", MD, { table: "md_currency", fields: { iso_code: "USD" } })).status).toBe(
      400,
    );
    expect(
      (await json(adminCookie, "PUT", MD, { table: "md_currency", id: "CUR1", fields: { bogus: "x" } })).status,
    ).toBe(400);
    expect(
      (await json(adminCookie, "PUT", MD, { table: "md_currency", id: "NOPE", fields: { iso_code: "USD" } })).status,
    ).toBe(400);
    expect((await json(adminCookie, "DELETE", MD, { table: "md_currency", id: "NOPE" })).status).toBe(400);
  });
  test("200 PUT updates the row and audits; DELETE removes it and audits", async () => {
    expect(
      (await json(adminCookie, "PUT", MD, { table: "md_currency", id: "CUR1", fields: { iso_code: "XQY" } })).status,
    ).toBe(200);
    expect(
      (db.query("SELECT iso_code FROM md_currency WHERE id = 'CUR1'").get() as { iso_code: string }).iso_code,
    ).toBe("XQY");
    expect(auditCount("master_data_update", "md_currency:CUR1")).toBe(1);
    expect((await json(adminCookie, "DELETE", MD, { table: "md_currency", id: "CUR1" })).status).toBe(200);
    expect(db.query("SELECT id FROM md_currency WHERE id = 'CUR1'").get()).toBeNull();
    expect(auditCount("master_data_delete", "md_currency:CUR1")).toBe(1);
  });
});

describe("POST /api/admin/users — CSPRNG initial password (D1/C-1)", () => {
  test("without a supplied password the initial_password is the CSPRNG shape and authenticates", async () => {
    const res = await json(adminCookie, "POST", "/api/admin/users", { user_id: "csp1", role: "viewer" });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { user_id: string; initial_password: string } };
    expect(body.data.user_id).toBe("csp1");
    expect(body.data.initial_password).toMatch(/^tmp-[a-z0-9]{8}!A$/);
    // The generated credential must actually log the account in.
    const login = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "csp1", password: body.data.initial_password }),
    });
    expect(login.status).toBe(200);
    expect(((await login.json()) as { data: { mustChangePassword: boolean } }).data.mustChangePassword).toBe(true);
  });

  test("an admin-supplied password (>= 8 chars) is honored verbatim (branch unchanged)", async () => {
    const res = await json(adminCookie, "POST", "/api/admin/users", {
      user_id: "csp2",
      role: "viewer",
      password: "admin-chosen-99",
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { initial_password: string } };
    expect(body.data.initial_password).toBe("admin-chosen-99");
  });
});

describe("PUT reset_password — CSPRNG temporary password (D1/C-1)", () => {
  test("without temporary_password the response carries the CSPRNG shape and authenticates", async () => {
    const res = await json(adminCookie, "PUT", "/api/admin/users/csp1", { action: "reset_password" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { temporary_password: string; must_change_password: boolean } };
    expect(body.data.must_change_password).toBe(true);
    expect(body.data.temporary_password).toMatch(/^tmp-[a-z0-9]{8}!A$/);
    const login = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "csp1", password: body.data.temporary_password }),
    });
    expect(login.status).toBe(200);
  });
});

describe("failed-login auditing via the login route (D3/SR2-min)", () => {
  // Since 17db86fd the throttle key is the trusted CF-Connecting-IP;
  // x-forwarded-for is never a key, so without the trusted-edge headers every
  // failure would land in the one shared fail-closed `untrusted-direct`
  // bucket. Each request carries the edge-secret header and a UNIQUE
  // cf-connecting-ip, so these deliberate failures record into their own
  // per-IP trusted-edge buckets and cannot collide with other suites
  // (bun test --isolate is not load-bearing for this file).
  let addr = 0;
  const login = (userId: string, password: string) =>
    req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId, password }),
      headers: {
        "content-type": "application/json",
        ...edgeHeaders({ "cf-connecting-ip": `10.98.${Math.floor(addr / 250)}.${(addr++ % 250) + 1}` }),
      },
    });

  test("three wrong-password attempts then a nonexistent-id attempt → four login_failed audit rows", async () => {
    await createUser(db, {
      userId: "crud-fail",
      role: "viewer",
      password: testPassword("crud-12345"),
      createdBy: "test",
      now: NOW,
    });
    approveUser(db, { userId: "crud-fail", approvedBy: "test", now: NOW });
    for (let i = 0; i < 3; i++) expect((await login("crud-fail", `wrong-${i}`)).status).toBe(401);
    const ghost = await login("crud-ghost", "whatever-123");
    expect(ghost.status).toBe(401);
    expect(((await ghost.json()) as { error: { code: string } }).error.code).toBe("invalid_credentials");

    const res = await get("/api/admin/audit-log?action=login_failed", adminCookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { actor_user_id: string; action: string; target: string; attempted_user_id: string | null }[];
    };
    const mine = body.data.filter((r) => r.target === "crud-fail" || r.target === "crud-ghost");
    expect(mine).toHaveLength(4);
    for (const row of mine) {
      expect(row.action).toBe("login_failed");
      expect(row.actor_user_id).toBe("(anonymous)");
      expect(row.attempted_user_id).toBe(row.target); // attempted id is data, never the actor
    }
    // The ?actor= filter still finds the failed rows through the attempted-id branch.
    const byActor = await get("/api/admin/audit-log?action=login_failed&actor=crud-ghost", adminCookie);
    expect(byActor.status).toBe(200);
    const filtered = (await byActor.json()) as { data: { actor_user_id: string; target: string }[] };
    expect(filtered.data).toHaveLength(1);
    expect(filtered.data[0].target).toBe("crud-ghost");
    expect(filtered.data[0].actor_user_id).toBe("(anonymous)");
    // The nonexistent id left an audit trail without creating an account.
    expect(db.query("SELECT 1 FROM app_user WHERE user_id = 'crud-ghost'").get()).toBeNull();
  });
});
