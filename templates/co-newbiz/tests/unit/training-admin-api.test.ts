// @version 1.0.0
// Admin training APIs: auth/RBAC, no-store, plan/apply/remove/reset, re-auth
// rate limit, request validation and training-account user-route guards.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-api-"));
const DB_PATH = join(DIR, "training.sqlite");
const SAVED_DEPLOYMENT_PROFILE = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
process.env.CO_NEWBIZ_DB_PATH = DB_PATH;
process.env.CO_NEWBIZ_BACKUP_DIR = join(DIR, "backups");
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.TAVILY_API_KEY = "";
process.env.DART_API_KEY = "";
process.env.ECOS_API_KEY = "";
process.env.KRX_API_KEY = "";
process.env.WEB_SEARCH_DDG_ENABLED = "false";

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");

let adminCookie = "";
let analystCookie = "";
let limitAdminCookie = "";
const ADMIN_PW = testPassword("root-12345");
const LIMIT_ADMIN_PW = testPassword("limit-12345");

const req = (path: string, init?: RequestInit) => nextRequest(path, init);

async function login(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  expect(res.status).toBe(200);
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function n(sql: string, ...params: (string | number)[]): number {
  const row = (getDb() as import("bun:sqlite").Database).query(sql).get(...params) as { n: number } | null;
  return Number(row!.n);
}

beforeEach(() => {
  process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "training";
});

afterEach(() => {
  if (SAVED_DEPLOYMENT_PROFILE === undefined) delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
  else process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = SAVED_DEPLOYMENT_PROFILE;
});

beforeAll(async () => {
  resetDb();
  runMigrations(DB_PATH);
  const db = getDb() as import("bun:sqlite").Database;
  const now = new Date().toISOString();
  for (const [userId, role, password] of [
    ["root", "admin", ADMIN_PW],
    ["limit-admin", "admin", LIMIT_ADMIN_PW],
    ["alice", "analyst", testPassword("alice-12345")],
  ] as const) {
    await createUser(db, { userId, role, password, createdBy: "test", now });
    approveUser(db, { userId, approvedBy: "test", now });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  adminCookie = await login("root", ADMIN_PW);
  limitAdminCookie = await login("limit-admin", LIMIT_ADMIN_PW);
  analystCookie = await login("alice", testPassword("alice-12345"));
});

afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

let planHash = "";
let activeRunId = "";

describe("admin training APIs", () => {
  test("GET scenarios is admin-only, no-store, and returns catalog + history", async () => {
    const anon = await req("/api/admin/training/scenarios");
    expect(anon.status).toBe(401);
    const analyst = await req("/api/admin/training/scenarios", { headers: { cookie: analystCookie } });
    expect(analyst.status).toBe(403);
    const res = await req("/api/admin/training/scenarios", { headers: { cookie: adminCookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as {
      data: {
        profile: string;
        scenarios: Array<{ id: string; active_run: { id: string } | null }>;
        recent_runs: unknown[];
        accounts_summary: unknown[];
      };
    };
    expect(body.data.profile).toBe("training");
    expect(body.data.scenarios.map((s) => s.id).sort()).toEqual([
      "bf-practice-s11",
      "bf-practice-s4",
      "bf-practice-s8",
      "bf-s1-s12",
      "gf-practice-s11",
      "gf-practice-s4",
      "gf-practice-s5",
      "gf-practice-s8",
      "gf-s1-s12",
    ]);
    expect(body.data.scenarios.every((s) => s.active_run === null)).toBe(true);
    expect(Array.isArray(body.data.recent_runs)).toBe(true);
    expect(Array.isArray(body.data.accounts_summary)).toBe(true);
  });

  test("POST plan is admin-only, dry-run, and validates scenario", async () => {
    const anon = await req("/api/admin/training/plan", {
      method: "POST",
      body: JSON.stringify({ scenarioId: "bf-s1-s12" }),
    });
    expect(anon.status).toBe(401);
    const analyst = await req("/api/admin/training/plan", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ scenarioId: "bf-s1-s12" }),
    });
    expect(analyst.status).toBe(403);
    const res = await req("/api/admin/training/plan", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ scenarioId: "bf-s1-s12", locale: "ko", learners: 1 }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as { data: { plan_hash: string; allowed: boolean; blockers: unknown[] } };
    expect(body.data.allowed).toBe(true);
    expect(body.data.blockers).toEqual([]);
    planHash = body.data.plan_hash;
    expect(n("SELECT COUNT(*) n FROM training_scenario_run")).toBe(0);
    const unknown = await req("/api/admin/training/plan", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ scenarioId: "nope" }),
    });
    expect(unknown.status).toBe(404);
    const err = (await unknown.json()) as { error: { code: string } };
    expect(err.error.code).toBe("scenario_not_found");
  });

  test("apply validation, re-auth failure audit and rate limit (5 failures / 15 min)", async () => {
    const base = { scenarioId: "bf-s1-s12", locale: "ko", learners: 1, planHash, password: ADMIN_PW };
    const mismatch = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ ...base, confirm_scenario_id: "wrong" }),
    });
    expect(mismatch.status).toBe(400);
    expect(((await mismatch.json()) as { error: { code: string } }).error.code).toBe("confirmation_mismatch");

    const stale = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ ...base, planHash: "0".repeat(64), confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("plan_stale");

    const badPw = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ ...base, password: "wrong-password", confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(badPw.status).toBe(403);
    expect(((await badPw.json()) as { error: { code: string } }).error.code).toBe("reauth_failed");
    expect(
      n("SELECT COUNT(*) n FROM audit_log WHERE action = 'training.reauth_failed' AND actor_user_id = 'root'"),
    ).toBe(1);

    // separate admin account for the rate-limit sequence
    for (let i = 0; i < 5; i++) {
      const r = await req("/api/admin/training/apply", {
        method: "POST",
        headers: { cookie: limitAdminCookie },
        body: JSON.stringify({ ...base, password: "wrong-password", confirm_scenario_id: "bf-s1-s12" }),
      });
      expect(r.status).toBe(403);
    }
    const blocked = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: limitAdminCookie },
      body: JSON.stringify({ ...base, password: LIMIT_ADMIN_PW, confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe("reauth_rate_limited");
    expect(
      n("SELECT COUNT(*) n FROM audit_log WHERE action = 'training.reauth_failed' AND actor_user_id = 'limit-admin'"),
    ).toBe(5);
  }, 120_000);

  test("apply returns one-time credentials once with no-store; conflict and account guards work", async () => {
    const res = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({
        scenarioId: "bf-s1-s12",
        locale: "ko",
        learners: 1,
        planHash,
        confirm_scenario_id: "bf-s1-s12",
        password: ADMIN_PW,
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as {
      data: {
        run_id: string;
        run: { status: string; requested_locale: string };
        credentials: Array<{ user_id: string; temporary_password: string }>;
      };
    };
    activeRunId = body.data.run_id;
    expect(body.data.run.status).toBe("active");
    expect(body.data.credentials).toHaveLength(6);
    expect(
      body.data.credentials.every((c) => typeof c.temporary_password === "string" && c.temporary_password.length >= 8),
    ).toBe(true);
    // never stored in audit/run/ledger/account tables
    const stored = JSON.stringify({
      audit: (getDb() as import("bun:sqlite").Database).query("SELECT * FROM audit_log").all(),
      runs: (getDb() as import("bun:sqlite").Database).query("SELECT * FROM training_scenario_run").all(),
      accounts: (getDb() as import("bun:sqlite").Database).query("SELECT * FROM training_scenario_account").all(),
    });
    for (const c of body.data.credentials) expect(stored.includes(c.temporary_password)).toBe(false);
    expect(
      n("SELECT COUNT(*) n FROM audit_log WHERE action = 'training.scenario.apply' AND actor_user_id = 'root'"),
    ).toBe(1);

    // second plan/apply on active scenario -> 409 scenario_already_active
    const plan2Res = await req("/api/admin/training/plan", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ scenarioId: "bf-s1-s12", locale: "ko" }),
    });
    const plan2 = (await plan2Res.json()) as { data: { plan_hash: string; allowed: boolean } };
    expect(plan2.data.allowed).toBe(false);
    const again = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({
        scenarioId: "bf-s1-s12",
        locale: "ko",
        planHash: plan2.data.plan_hash,
        confirm_scenario_id: "bf-s1-s12",
        password: ADMIN_PW,
      }),
    });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe("scenario_already_active");

    // user route guards: training accounts can be disabled but never deleted or re-roled
    const del = await req("/api/admin/users/trn-bf-s1-s12-lead", {
      method: "PUT",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ action: "delete" }),
    });
    expect(del.status).toBe(409);
    expect(((await del.json()) as { error: { code: string } }).error.code).toBe("training_account_disable_only");
    const roleChange = await req("/api/admin/users/trn-bf-s1-s12-lead", {
      method: "PUT",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ action: "set_role", role: "viewer" }),
    });
    expect(roleChange.status).toBe(400);
    expect(((await roleChange.json()) as { error: { code: string } }).error.code).toBe("training_account_role_fixed");
  }, 180_000);

  test("remove requires confirmation/re-auth, is no-store and idempotent", async () => {
    const wrongConfirm = await req("/api/admin/training/remove", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ runId: activeRunId, password: ADMIN_PW, confirm_scenario_id: "nope" }),
    });
    expect(wrongConfirm.status).toBe(400);
    const wrongPw = await req("/api/admin/training/remove", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ runId: activeRunId, password: "wrong-password", confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(wrongPw.status).toBe(403);
    expect(((await wrongPw.json()) as { error: { code: string } }).error.code).toBe("reauth_failed");

    const res = await req("/api/admin/training/remove", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ runId: activeRunId, password: ADMIN_PW, confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as {
      data: {
        status: string;
        deleted_total: number;
        fk_violations: number;
        credentials?: unknown;
        retained: { immutable_total: number };
      };
    };
    expect(body.data.status).toBe("removed");
    expect(body.data.deleted_total).toBeGreaterThan(0);
    expect(body.data.fk_violations).toBe(0);
    expect(body.data.credentials).toBeUndefined();
    expect(body.data.retained.immutable_total).toBeGreaterThan(0);

    const noop = await req("/api/admin/training/remove", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ runId: activeRunId, password: ADMIN_PW, confirm_scenario_id: "bf-s1-s12" }),
    });
    expect(noop.status).toBe(200);
    const noopBody = (await noop.json()) as { data: { noop: boolean; deleted_total: number } };
    expect(noopBody.data.noop).toBe(true);
    expect(noopBody.data.deleted_total).toBe(0);
    expect(
      n("SELECT COUNT(*) n FROM audit_log WHERE action = 'training.scenario.remove' AND actor_user_id = 'root'"),
    ).toBe(1);
  }, 180_000);

  test("re-apply + reset via API returns new credentials once and replaces the old run", async () => {
    const planRes = await req("/api/admin/training/plan", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({ scenarioId: "bf-s1-s12", locale: "ko" }),
    });
    const plan = (await planRes.json()) as { data: { plan_hash: string; allowed: boolean } };
    expect(plan.data.allowed).toBe(true);
    const applied = await req("/api/admin/training/apply", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({
        scenarioId: "bf-s1-s12",
        locale: "ko",
        planHash: plan.data.plan_hash,
        confirm_scenario_id: "bf-s1-s12",
        password: ADMIN_PW,
      }),
    });
    expect(applied.status).toBe(200);
    const appliedBody = (await applied.json()) as { data: { run_id: string } };
    const newRunId = appliedBody.data.run_id;

    const reset = await req("/api/admin/training/reset", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({
        runId: newRunId,
        locale: "en",
        password: ADMIN_PW,
        confirm_scenario_id: "bf-s1-s12",
      }),
    });
    expect(reset.status).toBe(200);
    expect(reset.headers.get("cache-control")).toContain("no-store");
    const resetBody = (await reset.json()) as {
      data: {
        run_id: string;
        replaces_run_id: string;
        run: { status: string; requested_locale: string };
        credentials: Array<{ temporary_password: string }>;
      };
    };
    expect(resetBody.data.replaces_run_id).toBe(newRunId);
    expect(resetBody.data.run.status).toBe("active");
    expect(resetBody.data.run.requested_locale).toBe("en");
    expect(resetBody.data.credentials).toHaveLength(6);
    expect(resetBody.data.run_id).not.toBe(newRunId);
    expect(n("SELECT COUNT(*) n FROM training_scenario_run WHERE id = ? AND status = 'removed'", newRunId)).toBe(1);
    expect((getDb() as import("bun:sqlite").Database).query("PRAGMA foreign_key_check").all()).toEqual([]);

    // cleanup
    const cleanup = await req("/api/admin/training/remove", {
      method: "POST",
      headers: { cookie: adminCookie },
      body: JSON.stringify({
        runId: resetBody.data.run_id,
        password: ADMIN_PW,
        confirm_scenario_id: "bf-s1-s12",
      }),
    });
    expect(cleanup.status).toBe(200);
  }, 240_000);
});
