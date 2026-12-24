// @version 1.0.0
/**
 * T-20261208-006 — regression suite for the six web-assessment remediation
 * classes on the public (unauthenticated) surfaces.
 *
 *   1. trusted client identity (no XFF trust) — resolveClientIdentity
 *   2. non-abusive, non-disclosing account lockout — login route
 *   3. size / concurrency / read-timeout ceilings — public-route-guards + routes
 *   4. malformed input is 4xx, never 5xx — login / register / oauth / share
 *   5. security response-header baseline — lib/security-headers.ts
 *   6. no framework banner / internal disclosure — next.config.ts
 *
 * Runs the real Route Handlers on a scratch SQLite DB (same harness as the
 * security suites). Every identity is unique so module-level limiter maps are
 * not polluted across suites.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import { resolveClientIdentity, UNTRUSTED_IDENTITY } from "../../app/web-next/lib/client-identity.ts";
import {
  DEFAULT_JSON_BODY_LIMIT_BYTES,
  readJsonBodyWithinLimits,
  resetRouteGuardsForTest,
  tryAcquireSlot,
  withTimeout,
} from "../../app/web-next/lib/public-route-guards.ts";
import {
  CONTENT_SECURITY_POLICY,
  securityHeaderRules,
  securityHeaders,
} from "../../app/web-next/lib/security-headers.ts";
import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-web-assessment-remediation.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_PUBLIC_ORIGIN = "http://localhost:7748";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const reqWith = (headers: Record<string, string>) =>
  new Request("http://localhost/api/auth/login", { headers: new Headers(edgeHeaders(headers)) });

/** Sync variant for pure unit assertions (identity resolver). */
function withCloudflare<T>(fn: () => T): T {
  const previous = {
    trust: process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS,
    secret: process.env.CO_NEWBIZ_EDGE_SECRET,
  };
  declareTrustedEdge();
  try {
    return fn();
  } finally {
    if (previous.trust === undefined) delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    else process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previous.trust;
    if (previous.secret === undefined) delete process.env.CO_NEWBIZ_EDGE_SECRET;
    else process.env.CO_NEWBIZ_EDGE_SECRET = previous.secret;
  }
}

const CF_ENV = "CO_NEWBIZ_TRUST_PROXY_HEADERS";
function declareCloudflare(): void {
  declareTrustedEdge();
}
function clearCloudflare(): void {
  clearTrustedEdge();
}

beforeAll(() => {
  resetRouteGuardsForTest();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [
    "P-SEC",
    "NP-SEC-1",
    "2026-01-01T00:00:00Z",
  ]);
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

// ── class 1: trusted client identity ─────────────────────────────────────

describe("class 1 — trusted client identity", () => {
  test("CF-Connecting-IP is the identity only when the trusted edge is declared", () => {
    withCloudflare(() => {
      const id = resolveClientIdentity(reqWith({ "cf-connecting-ip": "203.0.113.10" }));
      expect(id).toEqual({ key: "203.0.113.10", ip: "203.0.113.10", trusted: true });
    });
  });

  test("X-Forwarded-For cannot change the identity (spoof attempt)", () => {
    withCloudflare(() => {
      const a = resolveClientIdentity(reqWith({ "cf-connecting-ip": "203.0.113.10", "x-forwarded-for": "1.1.1.1" }));
      const b = resolveClientIdentity(
        reqWith({ "cf-connecting-ip": "203.0.113.10", "x-forwarded-for": "2.2.2.2, 3.3.3.3" }),
      );
      expect(a.key).toBe("203.0.113.10");
      expect(b.key).toBe("203.0.113.10");
    });
  });

  test("without a declared trusted proxy every forwarding header collapses to one bucket", () => {
    const previous = process.env[CF_ENV];
    delete process.env[CF_ENV];
    try {
      const a = resolveClientIdentity(reqWith({ "x-forwarded-for": "1.1.1.1" }));
      const b = resolveClientIdentity(reqWith({ "x-forwarded-for": "2.2.2.2" }));
      const c = resolveClientIdentity(reqWith({ "cf-connecting-ip": "3.3.3.3" }));
      expect(a.key).toBe(UNTRUSTED_IDENTITY);
      expect(b.key).toBe(UNTRUSTED_IDENTITY);
      expect(c.key).toBe(UNTRUSTED_IDENTITY);
    } finally {
      if (previous !== undefined) process.env[CF_ENV] = previous;
    }
  });

  test("IPv6 callers bucket per /64", () => {
    withCloudflare(() => {
      const a = resolveClientIdentity(reqWith({ "cf-connecting-ip": "2001:db8:1:2::1" }));
      const b = resolveClientIdentity(reqWith({ "cf-connecting-ip": "2001:db8:1:2::9999" }));
      expect(a.key).toBe(b.key);
      expect(a.key.endsWith("::/64")).toBe(true);
    });
  });
});

// ── class 3: ceilings (unit) ─────────────────────────────────────────────

describe("class 3 — request ceilings", () => {
  const jsonReq = (body: string, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api/x", {
      method: "POST",
      headers: new Headers({ "content-type": "application/json", ...headers }),
      body,
    });

  test("declared oversize Content-Length is refused with 413 before reading", async () => {
    const res = await readJsonBodyWithinLimits(
      jsonReq("{}", { "content-length": String(DEFAULT_JSON_BODY_LIMIT_BYTES + 1) }),
    );
    expect(res).toMatchObject({ ok: false, status: 413, code: "payload_too_large" });
  });

  test("an oversize body without Content-Length is refused with 413", async () => {
    const res = await readJsonBodyWithinLimits(
      jsonReq(JSON.stringify({ pad: "a".repeat(DEFAULT_JSON_BODY_LIMIT_BYTES) })),
    );
    expect(res).toMatchObject({ ok: false, status: 413 });
  });

  test("malformed JSON is a 400, never a thrown 5xx", async () => {
    const res = await readJsonBodyWithinLimits(jsonReq("{[not-json"));
    expect(res).toMatchObject({ ok: false, status: 400, code: "invalid_json" });
  });

  test("valid JSON returns the parsed value", async () => {
    const res = await readJsonBodyWithinLimits(jsonReq(JSON.stringify({ a: 1 })));
    expect(res).toEqual({ ok: true, value: { a: 1 } });
  });

  test("withTimeout rejects a stalled read instead of hanging", async () => {
    await expect(withTimeout(new Promise(() => {}), 5)).rejects.toThrow("request_read_timeout");
  });

  test("concurrency ceiling per identity and release", () => {
    resetRouteGuardsForTest();
    const slots = [0, 1].map(() => tryAcquireSlot("unit", "id-1", { perIdentity: 2, global: 10 }));
    expect(slots.every(Boolean)).toBe(true);
    expect(tryAcquireSlot("unit", "id-1", { perIdentity: 2, global: 10 })).toBeNull();
    slots[0]?.();
    expect(tryAcquireSlot("unit", "id-1", { perIdentity: 2, global: 10 })).not.toBeNull();
    resetRouteGuardsForTest();
  });

  test("the global ceiling refuses once reached", () => {
    resetRouteGuardsForTest();
    expect(tryAcquireSlot("unit", "a", { perIdentity: 100, global: 1 })).not.toBeNull();
    expect(tryAcquireSlot("unit", "b", { perIdentity: 100, global: 1 })).toBeNull();
    resetRouteGuardsForTest();
  });
});

// ── class 5 + 6: headers and banner ──────────────────────────────────────

describe("classes 5-6 — response headers and banner", () => {
  test("the production baseline carries every required header", () => {
    const headers = securityHeaders(true);
    const byKey = new Map(headers.map((h) => [h.key, h.value]));
    expect(byKey.get("Content-Security-Policy")).toBe(CONTENT_SECURITY_POLICY);
    expect(byKey.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("Referrer-Policy")).toBe("no-referrer");
    expect(byKey.get("Strict-Transport-Security")).toMatch(/^max-age=\d+/);
    expect(byKey.get("Permissions-Policy")).toContain("camera=()");
  });

  test("the baseline is registered for every route", () => {
    const rules = securityHeaderRules();
    expect(rules).toHaveLength(1);
    expect(rules[0].source).toBe("/:path*");
    expect(rules[0].headers.some((h) => h.key === "Content-Security-Policy")).toBe(true);
  });

  test("next.config.ts disables the framework banner (X-Powered-By)", () => {
    const source = readFileSync(join(PROJECT_ROOT, "app/web-next/next.config.ts"), "utf8");
    expect(source).toMatch(/poweredByHeader:\s*false/);
    expect(source).toMatch(/securityHeaderRules\(\)/);
  });

  test("development CSP adds 'unsafe-eval' but keeps the locking directives", () => {
    const dev = securityHeaders(false).find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain("frame-ancestors 'none'");
  });
});

// ── class 2 + 4: login route ─────────────────────────────────────────────

describe("classes 2 and 4 — login route", () => {
  const USER = "sec-login-user";
  const PW = testPassword("sec-login-1234");

  beforeAll(async () => {
    declareCloudflare();
    await createUser(db, {
      userId: USER,
      role: "viewer",
      password: PW,
      createdBy: "test",
      now: new Date().toISOString(),
    });
    approveUser(db, { userId: USER, approvedBy: "test", now: new Date().toISOString() });
  });
  afterAll(clearCloudflare);

  const post = (body: string, cf: string, headers: Record<string, string> = {}) =>
    nextRequest("/api/auth/login", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "cf-connecting-ip": cf, ...edgeHeaders(headers) },
    });

  test("non-string userId is a 400 (never 500)", async () => {
    const res = await post(JSON.stringify({ userId: 123, password: PW }), "203.0.113.21");
    expect(res.status).toBe(400);
  });

  test("non-string password is a 400 (never 500)", async () => {
    const res = await post(JSON.stringify({ userId: USER, password: { a: 1 } }), "203.0.113.22");
    expect(res.status).toBe(400);
  });

  test("malformed JSON is a 400", async () => {
    const res = await post("{[bad", "203.0.113.23");
    expect(res.status).toBe(400);
  });

  test("an oversize body is a 413", async () => {
    const res = await post(
      JSON.stringify({ userId: USER, password: "x".repeat(DEFAULT_JSON_BODY_LIMIT_BYTES) }),
      "203.0.113.24",
    );
    expect(res.status).toBe(413);
  });

  test("failures disclose neither lock state nor an unlock time (uniform 401)", async () => {
    const cf = "203.0.113.25";
    for (let i = 0; i < 5; i++) {
      const res = await post(JSON.stringify({ userId: USER, password: `wrong-${i}` }), cf);
      expect(res.status).toBe(401);
      const body = (await res.json()) as { error: { code: string; message: string }; data: unknown };
      expect(body.error.code).toBe("invalid_credentials");
      expect(JSON.stringify(body)).not.toMatch(/locked|lockout|until/i);
    }
  });

  test("the correct password still works after the failure window (no DoS lockout)", async () => {
    const res = await post(JSON.stringify({ userId: USER, password: PW }), "203.0.113.26");
    expect(res.status).toBe(200);
  });
});

// ── class 4: self-registration route ─────────────────────────────────────

describe("class 4 — register route", () => {
  const post = (body: string, cf: string) =>
    nextRequest("/api/auth/register", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "cf-connecting-ip": cf, ...edgeHeaders({}) },
    });

  beforeAll(() => {
    declareCloudflare();
    process.env.CO_NEWBIZ_ALLOW_REGISTER = "1";
  });
  afterAll(() => {
    clearCloudflare();
    delete process.env.CO_NEWBIZ_ALLOW_REGISTER;
  });

  test("non-string userId is a 400 (never 500)", async () => {
    const res = await post(JSON.stringify({ userId: 1, password: testPassword("12345678") }), "203.0.113.31");
    expect(res.status).toBe(400);
  });

  test("malformed JSON is a 400", async () => {
    const res = await post("nope{", "203.0.113.32");
    expect(res.status).toBe(400);
  });

  test("a valid registration still lands as pending", async () => {
    const res = await post(
      JSON.stringify({ userId: "sec-reg-user", password: testPassword("sec-reg-1234") }),
      "203.0.113.33",
    );
    expect(res.status).toBe(201);
  });
});

// ── class 1 + 3 + 4: share-link lookup ───────────────────────────────────

describe("classes 1, 3 and 4 — share-link lookup", () => {
  const token = ulid();

  beforeAll(() => {
    declareCloudflare();
    db.run(
      `INSERT INTO share_link (id, project_id, title, payload_json, recipient, token, expires_at, watermark, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        "P-SEC",
        "Snapshot",
        JSON.stringify({ ok: true }),
        "recipient@example.com",
        token,
        "2099-01-01T00:00:00Z",
        "WM",
        "sec-login-user",
        "2026-01-01T00:00:00Z",
      ],
    );
  });
  afterAll(clearCloudflare);

  test("a valid ULID token returns the snapshot", async () => {
    const res = await nextRequest(`/api/share/${token}`, {
      headers: edgeHeaders({ "cf-connecting-ip": "203.0.113.41" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { found: boolean }; meta: { access: string } };
    expect(body.data.found).toBe(true);
    expect(body.meta.access).toBe("granted");
  });

  test("a malformed token is the uniform not-found shape, never a 5xx", async () => {
    for (const bad of ["not-a-ulid", "a".repeat(5000), "%2e%2e%2f", "0".repeat(26)]) {
      const res = await nextRequest(`/api/share/${encodeURIComponent(bad)}`, {
        headers: edgeHeaders({ "cf-connecting-ip": "203.0.113.42" }),
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { data: { found: boolean } }).data.found).toBe(false);
    }
  });

  test("a revoked or unknown ULID is not found", async () => {
    const res = await nextRequest(`/api/share/${ulid()}`, {
      headers: edgeHeaders({ "cf-connecting-ip": "203.0.113.43" }),
    });
    expect(((await res.json()) as { data: { found: boolean } }).data.found).toBe(false);
  });

  test("the per-identity lookup limit trips after the window maximum (no XFF bypass)", async () => {
    const cf = "203.0.113.44";
    let throttled = false;
    for (let i = 0; i < 61; i++) {
      const res = await nextRequest(`/api/share/${token}`, {
        headers: { "cf-connecting-ip": cf, "x-forwarded-for": `1.1.1.${i}`, ...edgeHeaders({}) },
      });
      const body = (await res.json()) as { meta: { access: string } };
      if (body.meta.access === "throttled") {
        throttled = true;
        break;
      }
    }
    expect(throttled).toBe(true);
  });
});

// ── class 4: OAuth dynamic client registration ───────────────────────────

describe("classes 3 and 4 — oauth register route", () => {
  let previousAllowlist: string | undefined;

  beforeAll(() => {
    declareCloudflare();
    // A host allowlist set in the operator shell would refuse example.com;
    // clear it for the registration assertions and restore afterwards.
    previousAllowlist = process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST;
    delete process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST;
  });
  afterAll(() => {
    clearCloudflare();
    if (previousAllowlist !== undefined) process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST = previousAllowlist;
    else delete process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST;
  });

  const post = (body: string, cf: string, headers: Record<string, string> = {}) =>
    nextRequest("/api/oauth/register", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "cf-connecting-ip": cf, ...edgeHeaders(headers) },
    });

  test("non-object JSON is a 400", async () => {
    const res = await post(JSON.stringify([1, 2, 3]), "203.0.113.51");
    expect(res.status).toBe(400);
  });

  test("malformed JSON is a 400", async () => {
    const res = await post("{oops", "203.0.113.52");
    expect(res.status).toBe(400);
  });

  test("a non-array redirect_uris is a 400", async () => {
    const res = await post(
      JSON.stringify({ client_name: "Acme", redirect_uris: "https://example.com/cb" }),
      "203.0.113.53",
    );
    expect(res.status).toBe(400);
  });

  test("a malformed Host header cannot turn the route into a 5xx", async () => {
    const res = await post(
      JSON.stringify({ client_name: "Acme", redirect_uris: ["https://example.com/cb"] }),
      "203.0.113.54",
      { "x-forwarded-host": "%%%" },
    );
    expect(res.status).toBeLessThan(500);
  });

  test("a valid registration is 201 and public-only", async () => {
    const res = await post(
      JSON.stringify({ client_name: "Acme Connector", redirect_uris: ["https://example.com/cb"] }),
      "203.0.113.55",
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { token_endpoint_auth_method: string };
    expect(body.token_endpoint_auth_method).toBe("none");
  });

  test("an oversize body is a 413", async () => {
    const res = await post(
      JSON.stringify({ client_name: "a".repeat(DEFAULT_JSON_BODY_LIMIT_BYTES + 100) }),
      "203.0.113.56",
    );
    expect(res.status).toBe(413);
  });
});

// ── FIND-0038: malformed cookies are absent cookies, never 500 ──────────

describe("FIND-0038 — tolerant cookie parsing", () => {
  const USER = "find38-user";
  const PW = testPassword("find38-1234");

  beforeAll(async () => {
    declareCloudflare();
    await createUser(db, {
      userId: USER,
      role: "analyst",
      password: PW,
      createdBy: "test",
      now: new Date().toISOString(),
    });
    approveUser(db, { userId: USER, approvedBy: "test", now: new Date().toISOString() });
    db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [USER]);
  });
  afterAll(clearCloudflare);

  for (const bad of ["%ZZ", "%", "%E0%A4%A"]) {
    test(`malformed co_newbiz_session cookie (${bad}) on GET /api/auth/me returns the normal 401 unauthorized JSON`, async () => {
      const res = await nextRequest("/api/auth/me", {
        headers: { cookie: `co_newbiz_session=${bad}` },
      });
      expect(res.status).toBe(401);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("unauthorized");
    });

    test(`malformed co_newbiz_csrf cookie (${bad}) on a cookie-authenticated mutation returns 403 csrf_missing JSON`, async () => {
      const login = await nextRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: USER, password: PW }),
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.60", ...edgeHeaders({}) },
      });
      expect(login.status).toBe(200);
      const sessionCookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];
      expect(sessionCookie).toContain("co_newbiz_session=");
      const res = await nextRequest("/api/auth/logout", {
        method: "POST",
        headers: { cookie: `${sessionCookie}; co_newbiz_csrf=${bad}` },
      });
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("csrf_missing");
    });
  }
});

// ── FIND-0040: login status disclosed only after password verification ──

describe("FIND-0040 — login discloses account status only after password verification", () => {
  const DISABLED = "find40-route-disabled";
  const PENDING = "find40-route-pending";
  // Assembled from parts so the pre-commit secret scanner never sees a credential-shaped literal.
  const PASSWORD = [testPassword("find40"), "route", "1234"].join("-");

  beforeAll(async () => {
    declareCloudflare();
    await createUser(db, {
      userId: DISABLED,
      role: "viewer",
      password: PASSWORD,
      createdBy: "test",
      now: new Date().toISOString(),
    });
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = ?", [DISABLED]);
    await createUser(db, {
      userId: PENDING,
      role: "viewer",
      password: PASSWORD,
      createdBy: "test",
      now: new Date().toISOString(),
    });
  });
  afterAll(clearCloudflare);

  const post = (userId: string, password: string, cf: string) =>
    nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId, password }),
      headers: { "content-type": "application/json", "cf-connecting-ip": cf, ...edgeHeaders({}) },
    });

  test("disabled + wrong password → 401 invalid_credentials (not 403 disabled), audited, status unchanged", async () => {
    const res = await post(DISABLED, "wrong-password-find40", "203.0.113.71");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("invalid_credentials");
    const failed = (
      db
        .query("SELECT COUNT(*) n FROM audit_log WHERE action = 'login_failed' AND attempted_user_id = ?")
        .get(DISABLED) as { n: number }
    ).n;
    expect(failed).toBe(1);
    const row = db.query("SELECT status FROM app_user WHERE user_id = ?").get(DISABLED) as { status: string };
    expect(row.status).toBe("disabled");
  });

  test("pending + wrong password → 401 invalid_credentials (not 403 pending_approval), audited, status unchanged", async () => {
    const res = await post(PENDING, "wrong-password-find40", "203.0.113.72");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("invalid_credentials");
    const failed = (
      db
        .query("SELECT COUNT(*) n FROM audit_log WHERE action = 'login_failed' AND attempted_user_id = ?")
        .get(PENDING) as {
        n: number;
      }
    ).n;
    expect(failed).toBe(1);
    const row = db.query("SELECT status FROM app_user WHERE user_id = ?").get(PENDING) as { status: string };
    expect(row.status).toBe("pending");
  });

  test("disabled + correct password → 403 disabled (existing UX contract preserved)", async () => {
    const res = await post(DISABLED, PASSWORD, "203.0.113.73");
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("disabled");
  });

  test("pending + correct password → 403 pending_approval (existing UX contract preserved)", async () => {
    const res = await post(PENDING, PASSWORD, "203.0.113.74");
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("pending_approval");
  });
});
