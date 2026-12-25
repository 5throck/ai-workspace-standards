// @version 1.7.0
/**
 * API tests — exercising the real app/web-next Route Handlers via
 * nextRequest() against a scratch SQLite file (deleted after), not mocked
 * handlers. Every assertion here was first verified with a throwaway smoke
 * run before being encoded.
 *
 * ADR-0094 surface alignment: the project-keyed REST tree (/api/projects/**
 * plus /api/assumptions, /api/runs, /api/simulations, /api/watch, the
 * scorecard routes and the deal-review/PMI surfaces) was deliberately
 * deleted — the lifecycle is opportunity-keyed now (see
 * /api/opportunities/**). The describes exercising those routes were
 * removed with them. What survives here is the live surface's own guard
 * set: the auth/password lifecycle, bearer-token scopes, CSRF, the
 * must-change-password gate, glossary/procedure reads, the analysis series
 * catalog, the admin console's privilege split, and the role-gated
 * opportunity writes (the live analogue of the old deny-by-default suite).
 */

import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-api.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

// ADR-0069/0070 Phase 6 test port: nextRequest() dispatches to app/web-next's
// Next.js Route Handlers. See tests/unit/helpers/next-route-dispatch.ts.
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
function loginBody(userId: string, password: string, headers?: Record<string, string>) {
  return { method: "POST", body: JSON.stringify({ userId, password }), ...(headers ? { headers } : {}) };
}
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", loginBody(userId, password));
  const setCookie = res.headers.getSetCookie()[0] ?? "";
  return setCookie.split(";")[0];
}

let rootCookie: string;
let aliceCookie: string;
let bobCookie: string;

beforeAll(async () => {
  declareTrustedEdge();
  await createUser(db, {
    userId: "root",
    role: "admin",
    password: testPassword("root-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "root", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "alice",
    role: "analyst",
    password: testPassword("alice-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "alice", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "bob",
    role: "analyst",
    password: testPassword("bob-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "bob", approvedBy: "test", now: NOW });
  // createUser flags must_change_password=1 (the initial password is a
  // known value). These seeds use fixed credentials and the flag itself is
  // exercised separately in the must-change-password describe below —
  // clear it so the seeded sessions start unrestricted.
  db.run("UPDATE app_user SET must_change_password = 0");

  rootCookie = await loginCookie("root", testPassword("root-12345"));
  aliceCookie = await loginCookie("alice", testPassword("alice-12345"));
  bobCookie = await loginCookie("bob", testPassword("bob-123456"));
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

describe("auth", () => {
  // Owner decision 2026-11-02 (access tightening, Option A): self-registration
  // is CLOSED by default — a default viewer gets full business READ, so an open
  // register endpoint exposed the whole deal pipeline to anyone reaching the
  // login page. CO_NEWBIZ_ALLOW_REGISTER=1 deliberately re-opens it.
  test("self-registration is closed by default — 403 registration_disabled, no account created", async () => {
    const res = await req("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ userId: "carol", password: testPassword("carol-12345") }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("registration_disabled");
    const created = db.query("SELECT COUNT(*) n FROM app_user WHERE user_id = 'carol'").get() as { n: number };
    expect(created.n).toBe(0);
  });

  test("CO_NEWBIZ_ALLOW_REGISTER=1 deliberately re-opens registration — still lands as a pending viewer", async () => {
    process.env.CO_NEWBIZ_ALLOW_REGISTER = "1";
    try {
      const res = await req("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ userId: "carol", password: testPassword("carol-12345") }),
      });
      expect(res.status).toBe(201);
      expect((await res.json()).data.status).toBe("pending");
    } finally {
      delete process.env.CO_NEWBIZ_ALLOW_REGISTER;
    }
  });

  test("pending account cannot log in", async () => {
    // Both failed logins below record into the shared per-process throttle
    // map keyed by the trusted CF-Connecting-IP (x-forwarded-for is not a key
    // since 17db86fd), so each carries a UNIQUE cf-connecting-ip behind the
    // trusted-edge headers — the failures land in their own per-IP buckets
    // instead of the shared `untrusted-direct` bucket other suites' requests
    // fall into (bun test --isolate is not load-bearing for this file).
    const res = await req(
      "/api/auth/login",
      loginBody("carol", testPassword("carol-12345"), edgeHeaders({ "cf-connecting-ip": "203.0.113.1" })),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("pending_approval");
  });

  test("wrong password does not leak existence", async () => {
    const res = await req(
      "/api/auth/login",
      loginBody("alice", "wrong-password", edgeHeaders({ "cf-connecting-ip": "203.0.113.2" })),
    );
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("invalid_credentials");
  });

  test("/api/auth/me resolves the cookie session", async () => {
    const res = await req("/api/auth/me", { headers: { cookie: aliceCookie } });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ userId: "alice", role: "analyst" });
  });

  test("unauthenticated request is rejected", async () => {
    const res = await req("/api/auth/me");
    expect(res.status).toBe(401);
  });
});

describe("bearer API tokens", () => {
  let readToken: string;

  test("a token is returned once, on issue, with the cnb_pat_ prefix", async () => {
    const res = await req("/api/tokens", {
      method: "POST",
      headers: { cookie: bobCookie },
      body: JSON.stringify({ label: "mcp", scopes: ["read"] }),
    });
    const body = (await res.json()).data;
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.token).toMatch(/^cnb_pat_[0-9a-f]{64}$/);
    readToken = body.token;
  });

  test("a read-scoped token can read an authenticated surface", async () => {
    const res = await req("/api/series", { headers: { authorization: `Bearer ${readToken}` } });
    expect(res.status).toBe(200);
  });

  test("a bearer token cannot mint tokens (session-only issuance)", async () => {
    const res = await req("/api/tokens", {
      method: "POST",
      headers: { authorization: `Bearer ${readToken}` },
      body: JSON.stringify({ label: "x" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("session_required");
  });
});

describe("must-change-password gate", () => {
  let resetCookie: string;

  test("admin resets a password, forcing the change flow", async () => {
    const res = await req("/api/auth/password-reset", {
      method: "POST",
      headers: { cookie: rootCookie },
      body: JSON.stringify({ userId: "bob", tempPassword: testPassword("temp-98765") }),
    });
    expect(res.status).toBe(200);
    resetCookie = await loginCookie("bob", testPassword("temp-98765"));
  });

  test("every other route is gated until the password changes", async () => {
    const res = await req("/api/series", { headers: { cookie: resetCookie } });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("must_change_password");
  });

  test("password-change lifts the gate and issues a fresh session", async () => {
    const changeRes = await req("/api/auth/password-change", {
      method: "POST",
      headers: { cookie: resetCookie },
      body: JSON.stringify({ currentPassword: testPassword("temp-98765"), newPassword: testPassword("bob-678901") }),
    });
    expect(changeRes.status).toBe(200);
    const freshCookie = await loginCookie("bob", testPassword("bob-678901"));
    const meRes = await req("/api/auth/me", { headers: { cookie: freshCookie } });
    expect((await meRes.json()).data.mustChangePassword).toBe(false);
    bobCookie = freshCookie; // subsequent describes use the post-reset credential
  });
});

describe("CSRF", () => {
  test("a cross-origin cookie POST is rejected", async () => {
    const res = await req("/api/tokens", {
      method: "POST",
      headers: { cookie: aliceCookie, origin: "http://evil.example", host: "localhost:8787" },
      body: JSON.stringify({ label: "csrf-probe" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("csrf_rejected");
  });
});

describe("glossary and procedures", () => {
  test("glossary lookup by key", async () => {
    const res = await req("/api/glossary/WACC", { headers: { cookie: aliceCookie } });
    expect(res.status).toBe(200);
    expect((await res.json()).data.ko.length).toBeGreaterThan(0);
  });

  test("glossary lookup by Korean alias", async () => {
    const res = await req(`/api/glossary/${encodeURIComponent("표준화물선환산톤수")}`, {
      headers: { cookie: aliceCookie },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.key).toBe("CGT");
  });

  test("glossary lookup returns locale maps, compat fields, and additive _locale resolution", async () => {
    const enRes = await req("/api/glossary/WACC?locale=en", { headers: { cookie: aliceCookie } });
    expect(enRes.status).toBe(200);
    const en = (await enRes.json()).data;
    expect(en.definition.en).toContain("discount rate");
    expect(en.definition.ja.length).toBeGreaterThan(0);
    expect(en.definition_ko).toBe(en.definition.ko);
    expect(en.why_it_matters_ko).toBe(en.why_it_matters.ko);
    expect(en._locale.requested).toBe("en");
    expect(en._locale.definition).toEqual({ value: en.definition.en, locale: "en", isFallback: false });

    const jaRes = await req("/api/glossary/WACC?locale=ja", { headers: { cookie: aliceCookie } });
    expect(jaRes.status).toBe(200);
    const ja = (await jaRes.json()).data;
    expect(ja._locale.requested).toBe("ja");
    expect(ja._locale.definition.locale).toBe("ja");
    expect(ja._locale.definition.value).toBe(ja.definition.ja);
  });

  test("procedure resolve returns merged steps with source layers", async () => {
    const res = await req("/api/procedures/resolve?procedure=brownfield-screening", {
      headers: { cookie: aliceCookie },
    });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.steps.length).toBeGreaterThan(0);
    expect(body.data).toHaveProperty("layersApplied");
  });

  test("an unknown procedure is 404", async () => {
    const res = await req("/api/procedures/resolve?procedure=no-such-proc", { headers: { cookie: aliceCookie } });
    expect(res.status).toBe(404);
  });
});

describe("notifications", () => {
  test("notifications endpoint returns unread counts and read mutations are caller-scoped", async () => {
    const projectId = ulid();
    db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [
      projectId,
      `NOTIF-${projectId.slice(-4)}`,
      NOW,
    ]);
    const aliceNotif = ulid();
    const bobNotif = ulid();
    db.run(
      "INSERT INTO notification (id, user_id, project_id, trigger_type, severity, payload, channel, bundle, sent_at) VALUES (?,?,?,?,?,?,?,?,?)",
      [aliceNotif, "alice", projectId, "staleness", "warning", "alice payload", "in_app", "immediate", NOW],
    );
    db.run(
      "INSERT INTO notification (id, user_id, project_id, trigger_type, severity, payload, channel, bundle, sent_at) VALUES (?,?,?,?,?,?,?,?,?)",
      [bobNotif, "bob", projectId, "staleness", "warning", "bob payload", "in_app", "immediate", NOW],
    );

    const res = await req("/api/notifications", { headers: { cookie: aliceCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.meta.unread_count).toBeGreaterThanOrEqual(1);
    expect(body.data.find((n: { id: string }) => n.id === aliceNotif)).toMatchObject({ read_at: null });

    const read = await req(`/api/notifications/${aliceNotif}/read`, {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: JSON.stringify({}),
    });
    expect(read.status).toBe(200);
    expect((await read.json()).data.read_at).toBeTruthy();

    const cross = await req(`/api/notifications/${bobNotif}/read`, {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: JSON.stringify({}),
    });
    expect(cross.status).toBe(404);

    const all = await req("/api/notifications/read-all", {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: JSON.stringify({}),
    });
    expect(all.status).toBe(200);
    expect((await all.json()).meta.unread_count).toBe(0);
  });
});

describe("projects", () => {
  test("project list includes derived market-data stale signal without storing it", async () => {
    const projectId = ulid();
    const industryId = ulid();
    const sourceId = ulid();
    const unitId = ulid();
    db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [
      projectId,
      `STALE-${projectId.slice(-4)}`,
      NOW,
    ]);
    db.run(
      "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
      [projectId, "alice", "lead", "root", NOW, "api stale test"],
    );
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      industryId,
      `K${projectId.slice(-4)}`,
      "테스트 산업",
      "Test Industry",
      NOW,
    ]);
    db.run(
      "INSERT INTO project_industry (id, project_id, industry_id, bound_by, bound_at, rationale) VALUES (?,?,?,?,?,?)",
      [ulid(), projectId, industryId, "alice", NOW, "test binding"],
    );
    db.run("INSERT INTO md_source (id, code, reliability_grade, created_at) VALUES (?,?,?,?)", [
      sourceId,
      `SRC${projectId.slice(-4)}`,
      "A",
      NOW,
    ]);
    db.run("INSERT INTO md_unit (id, code, dimension, si_coefficient, created_at) VALUES (?,?,?,?,?)", [
      unitId,
      `U${projectId.slice(-4)}`,
      "currency",
      1,
      NOW,
    ]);
    db.run(
      "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES (?,?,?,?,?,?)",
      [`Y2020-${projectId.slice(-4)}`, "year", "2020-01-01", "2020-12-31", 2020, NOW],
    );
    db.run(
      "INSERT INTO fact_industry (id, industry_id, period_id, metric_key, value, revision_no, source_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), industryId, `Y2020-${projectId.slice(-4)}`, "market_tam_krw", 100, 1, sourceId, NOW],
    );

    const res = await req("/api/projects", { headers: { cookie: aliceCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    const row = body.data.find((p: { id: string }) => p.id === projectId);
    expect(row).toMatchObject({ is_stale: true });
    expect(row.stale_reasons.some((r: string) => r.includes("TAM"))).toBe(true);
    expect(
      db.query("SELECT COUNT(*) AS c FROM pragma_table_info('md_project') WHERE name = 'is_stale'").get(),
    ).toMatchObject({ c: 0 });
  });
});

describe("analysis — series catalog, observations, changes (live 5.7B surface)", () => {
  const SERIES_ID = "TEST.SHIP.CGT";

  beforeAll(() => {
    const unitId = ulid();
    const sourceId = ulid();
    db.run("INSERT INTO md_unit (id, code, dimension, si_coefficient, created_at) VALUES (?,?,?,?,?)", [
      unitId,
      "TEST.UNIT",
      "dimensionless",
      1,
      NOW,
    ]);
    db.run("INSERT INTO md_source (id, code, reliability_grade, created_at) VALUES (?,?,?,?)", [
      sourceId,
      "TESTSRC",
      "A",
      NOW,
    ]);
    for (const [periodId, fiscalYear] of [
      ["2025", 2025],
      ["2026", 2026],
    ] as const) {
      db.run(
        "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES (?,?,?,?,?,?)",
        [periodId, "year", `${fiscalYear}-01-01`, `${fiscalYear}-12-31`, fiscalYear, NOW],
      );
    }
    for (const [periodId, revisionNo, value] of [
      ["2025", 1, 100.0],
      ["2025", 2, 110.0],
      ["2026", 1, 120.0],
    ] as const) {
      db.run(
        "INSERT INTO fact_market_observation (series_id, period_id, revision_no, value, unit_id, source_id, content_hash, fetched_at) VALUES (?,?,?,?,?,?,?,?)",
        [SERIES_ID, periodId, revisionNo, value, unitId, sourceId, `hash-${periodId}-${revisionNo}`, NOW],
      );
    }
    db.run(
      "INSERT INTO data_change_log (id, series_id, detected_at, change_type, old_value, new_value) VALUES (?,?,?,?,?,?)",
      [ulid(), SERIES_ID, NOW, "revised", 100, 110],
    );
  });

  test("series catalog aggregates observations per series", async () => {
    const res = await req("/api/series", { headers: { cookie: aliceCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.meta.count).toBe(1);
    expect(body.data[0]).toMatchObject({
      series_id: SERIES_ID,
      observation_count: 3,
      min_period_id: "2025",
      max_period_id: "2026",
    });
  });

  test("?q= filters the catalog by substring", async () => {
    const res = await req("/api/series?q=nomatch", { headers: { cookie: aliceCookie } });
    expect((await res.json()).data).toHaveLength(0);
  });

  test("observations default to the latest revision per period", async () => {
    const res = await req(`/api/series/${SERIES_ID}/observations`, { headers: { cookie: aliceCookie } });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.data.find((r: { period_id: string }) => r.period_id === "2025")).toMatchObject({
      revision_no: 2,
      value: 110,
    });
  });

  test("?all_revisions=1 returns every revision row", async () => {
    const res = await req(`/api/series/${SERIES_ID}/observations?all_revisions=1`, {
      headers: { cookie: aliceCookie },
    });
    expect((await res.json()).data).toHaveLength(3);
  });

  test("observations meta.source carries the shared source of the returned rows", async () => {
    const res = await req(`/api/series/${SERIES_ID}/observations`, { headers: { cookie: aliceCookie } });
    const body = await res.json();
    const expected = (
      db.query("SELECT source_id FROM fact_market_observation WHERE series_id = ? LIMIT 1").get(SERIES_ID) as {
        source_id: string;
      }
    ).source_id;
    expect(body.meta.source).toBe(expected);
  });

  test("data-changes scan returns the seeded revision", async () => {
    const res = await req(`/api/data-changes?series_id=${SERIES_ID}`, { headers: { cookie: aliceCookie } });
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ change_type: "revised", old_value: 100, new_value: 110 });
  });
});

describe("opportunities — role-gated writes over an open read surface (ADR-0094)", () => {
  // The S2 funnel is pre-project intelligence: every authenticated user can
  // read it; writes require analyst+. This is the live analogue of the old
  // project-surface deny-by-default suite — role separation (FR-SEC-02) now
  // lives here and in the admin console.
  let viewerCookie: string;

  beforeAll(async () => {
    await createUser(db, {
      userId: "dave",
      role: "viewer",
      password: testPassword("dave-123456"),
      createdBy: "test",
      now: NOW,
    });
    approveUser(db, { userId: "dave", approvedBy: "test", now: NOW });
    // createUser flags must_change_password=1; clear it so the viewer session
    // exercises the role gates, not the change-password gate.
    db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = 'dave'");
    viewerCookie = await loginCookie("dave", testPassword("dave-123456"));
  });

  test("unauthenticated reads are rejected", async () => {
    expect((await req("/api/opportunities")).status).toBe(401);
  });

  test("every authenticated non-admin role can read the funnel; admin is rejected (ADR-0146)", async () => {
    expect((await req("/api/opportunities", { headers: { cookie: viewerCookie } })).status).toBe(200);
    const adminRes = await req("/api/opportunities", { headers: { cookie: rootCookie } });
    expect(adminRes.status).toBe(403);
    expect(((await adminRes.json()) as { error: { code: string } }).error.code).toBe("role_forbidden");
  });

  test("a viewer cannot create an opportunity — 403 role gate", async () => {
    const res = await req("/api/opportunities", {
      method: "POST",
      headers: { cookie: viewerCookie },
      body: JSON.stringify({ name: "viewer attempt" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("role_required");
  });

  test("an analyst registers an opportunity; an invalid score is 400", async () => {
    const ok = await req("/api/opportunities", {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: JSON.stringify({ name: "Marine crankshaft JV", status: "identified" }),
    });
    expect(ok.status).toBe(201);

    const bad = await req("/api/opportunities", {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: JSON.stringify({ name: "bad score", attractiveness_score: 101 }),
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_request");
  });

  test("gate decisions carry the same viewer role gate", async () => {
    const oppId = (
      (await (await req("/api/opportunities", { headers: { cookie: aliceCookie } })).json()).data as { id: string }[]
    )[0].id;
    const res = await req(`/api/opportunities/${oppId}/gate-decisions`, {
      method: "POST",
      headers: { cookie: viewerCookie },
      body: JSON.stringify({ gate: "screening", decision: "go", rationale: "viewer attempt" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("role_required");
  });
});

describe("admin console", () => {
  test("user list carries no hash material", async () => {
    const res = await req("/api/admin/users", { headers: { cookie: rootCookie } });
    const users = (await res.json()).data;
    expect(users.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(users)).not.toContain("password");
  });

  test("a non-admin is refused admin routes", async () => {
    const res = await req("/api/admin/users", { headers: { cookie: aliceCookie } });
    expect(res.status).toBe(403);
  });

  test("audit log is readable", async () => {
    const res = await req("/api/admin/audit-log?limit=5", { headers: { cookie: rootCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.length).toBeGreaterThan(0);
  });

  test("audit log has no delete route at any privilege level (FR-SEC-07)", async () => {
    const res = await req("/api/admin/audit-log", { method: "DELETE", headers: { cookie: rootCookie } });
    // 405, not 404 (ADR-0069/0070 Phase 6 port): Next.js's routing
    // convention for "this path exists but has no handler for this verb"
    // is 405 Method Not Allowed. Either status conveys FR-SEC-07's actual
    // guarantee identically — no DELETE capability exists on this path.
    expect(res.status).toBe(405);
  });

  test("data-sources report presence only, never the key value", async () => {
    db.run("INSERT INTO md_source (id, code, reliability_grade, created_at) VALUES (?,?,?,?)", [
      ulid(),
      "DART",
      "A",
      NOW,
    ]);
    const res = await req("/api/admin/data-sources", { headers: { cookie: rootCookie } });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data[0]).toHaveProperty("key_present");
    expect(body.data[0]).not.toHaveProperty("key_value");
  });

  test("data-sources lists every adapter and reads keys from a temp root .env", async () => {
    const { mkdtempSync, writeFileSync, rmSync: rm } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { resetRootEnvForTests } = await import("../../app/web-next/lib/root-env.ts");
    const { SOURCE_ADAPTERS } = await import("../../scripts/co-newbiz/source-adapters.ts");
    const dir = mkdtempSync(join(tmpdir(), "ds-env-"));
    const saved = { k: process.env.KOSIS_API_KEY, l: process.env.LAW_API_OC };
    delete process.env.KOSIS_API_KEY;
    delete process.env.LAW_API_OC;
    process.env.LAW_API_OC = "from-process";
    writeFileSync(join(dir, ".env"), "KOSIS_API_KEY=temp-secret-value\nLAW_API_OC=ignored\n");
    resetRootEnvForTests(dir);
    try {
      const res = await req("/api/admin/data-sources", { headers: { cookie: rootCookie } });
      const text = await res.text();
      expect(text).not.toContain("temp-secret-value");
      expect(text).not.toContain("from-process");
      const data = JSON.parse(text).data as { code: string; key_present: boolean; key_source: string | null }[];
      expect(data.map((d) => d.code).sort()).toEqual(Object.keys(SOURCE_ADAPTERS).sort());
      expect(data.find((d) => d.code === "kosis")).toMatchObject({ key_present: true, key_source: "root_env" });
      expect(data.find((d) => d.code === "law")).toMatchObject({ key_present: true, key_source: "process_env" });
    } finally {
      resetRootEnvForTests(null);
      rm(dir, { recursive: true, force: true });
      if (saved.k === undefined) delete process.env.KOSIS_API_KEY;
      else process.env.KOSIS_API_KEY = saved.k;
      if (saved.l === undefined) delete process.env.LAW_API_OC;
      else process.env.LAW_API_OC = saved.l;
    }
  });

  test("retention policy can be upserted", async () => {
    const res = await req("/api/admin/retention", {
      method: "POST",
      headers: { cookie: rootCookie },
      body: JSON.stringify({ table_key: "notification", basis: "sent_at", retention_months: 6 }),
    });
    expect(res.status).toBe(201);
  });
});
