// Route-level login audit origin attribution (design
// 2026-12-21-auth-audit-findings-remediation-design §4.1, finding #7).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-login-audit-origin.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { resetRouteGuardsForTest } = await import("../../app/web-next/lib/public-route-guards.ts");

const NOW = "2026-12-21T10:00:00.000Z";

const postLogin = (userId: string, password: string, headers: Record<string, string>) =>
  nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId, password }),
    headers: { "content-type": "application/json", ...headers },
  });

function rowsFor(action: string, attemptedId: string): Array<Record<string, unknown>> {
  return db
    .query("SELECT * FROM audit_log WHERE action = ? AND attempted_user_id = ? ORDER BY created_at, id")
    .all(action, attemptedId) as Array<Record<string, unknown>>;
}

beforeAll(async () => {
  resetRouteGuardsForTest();
  declareTrustedEdge();
  for (const [userId, status] of [
    ["lao-active", "active"],
    ["lao-disabled", "disabled"],
    ["lao-pending", "pending"],
  ] as const) {
    await createUser(db, {
      userId,
      role: "viewer",
      password: testPassword("login-origin-123"),
      createdBy: "boot",
      now: NOW,
    });
    if (status !== "pending") {
      await approveUser(db, { userId, approvedBy: "boot", now: NOW });
    }
    if (status === "disabled") db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = ?", [userId]);
  }
});

afterAll(() => {
  clearTrustedEdge();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("POST /api/auth/login audit origin", () => {
  test("trusted edge: failure and success rows carry the trusted IP (not spoofed XFF), UA and route", async () => {
    const headers = edgeHeaders({
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "198.51.100.9",
      "user-agent": "LoginOriginTest/1.0",
    });
    const failed = await postLogin("lao-ghost", "whatever", headers);
    expect(failed.status).toBe(401);
    const failedBody = (await failed.json()) as { error: { code: string; message: string } };
    expect(failedBody.error).toEqual({ code: "invalid_credentials", message: "Invalid credentials." });

    const failedRow = rowsFor("login_failed", "lao-ghost")[0];
    expect(failedRow.actor_user_id).toBe("(anonymous)");
    expect(failedRow.target).toBe("lao-ghost");
    expect(failedRow.ip).toBe("203.0.113.10");
    expect(failedRow.user_agent).toBe("LoginOriginTest/1.0");
    expect(failedRow.route).toBe("POST /api/auth/login");
    expect(failedRow.detail).toBe("unknown_user");

    const okRes = await postLogin(
      "lao-active",
      testPassword("login-origin-123"),
      edgeHeaders({
        "cf-connecting-ip": "203.0.113.11",
        "user-agent": "LoginOriginTest/2.0",
      }),
    );
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { data: { userId: string } };
    expect(okBody.data.userId).toBe("lao-active");
    const sessionId = db
      .query("SELECT id FROM session WHERE user_id = 'lao-active' ORDER BY created_at DESC, id DESC LIMIT 1")
      .get() as { id: string };
    const loginRow = db
      .query("SELECT * FROM audit_log WHERE action = 'login' AND target = ?")
      .get(sessionId.id) as Record<string, unknown>;
    expect(loginRow.actor_user_id).toBe("lao-active");
    expect(loginRow.ip).toBe("203.0.113.11");
    expect(loginRow.user_agent).toBe("LoginOriginTest/2.0");
    expect(loginRow.route).toBe("POST /api/auth/login");
    expect(loginRow.detail).toBeNull();
    expect(loginRow.attempted_user_id).toBeNull();
  });

  test("without trusted edge config/secret: ip is NULL (no attacker header recorded); route/UA still recorded", async () => {
    clearTrustedEdge();
    try {
      const res = await postLogin("lao-ghost-untrusted", "whatever", {
        "cf-connecting-ip": "203.0.113.99",
        "x-forwarded-for": "198.51.100.77",
        "user-agent": "Spoof/1.0",
      });
      expect(res.status).toBe(401);
      const row = rowsFor("login_failed", "lao-ghost-untrusted")[0];
      expect(row.ip).toBeNull();
      expect(row.user_agent).toBe("Spoof/1.0");
      expect(row.route).toBe("POST /api/auth/login");
      expect(row.actor_user_id).toBe("(anonymous)");
    } finally {
      declareTrustedEdge();
    }
  });

  test("disabled and pending responses keep their 403 shape and audit account_disabled/account_pending", async () => {
    const disabled = await postLogin(
      "lao-disabled",
      testPassword("login-origin-123"),
      edgeHeaders({
        "cf-connecting-ip": "203.0.113.21",
      }),
    );
    expect(disabled.status).toBe(403);
    const dBody = (await disabled.json()) as { error: { code: string; message: string } };
    expect(dBody.error).toEqual({ code: "disabled", message: "Login refused." });
    expect(rowsFor("login_failed", "lao-disabled")[0].detail).toBe("account_disabled");

    const pending = await postLogin(
      "lao-pending",
      testPassword("login-origin-123"),
      edgeHeaders({
        "cf-connecting-ip": "203.0.113.22",
      }),
    );
    expect(pending.status).toBe(403);
    const pBody = (await pending.json()) as { error: { code: string; message: string } };
    expect(pBody.error).toEqual({ code: "pending_approval", message: "Login refused." });
    expect(rowsFor("login_failed", "lao-pending")[0].detail).toBe("account_pending");
  });
});
