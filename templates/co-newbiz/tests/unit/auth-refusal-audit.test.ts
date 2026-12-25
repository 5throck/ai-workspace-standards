// Central auth-gate refusal auditing (design
// 2026-12-21-auth-audit-findings-remediation-design §3, finding #6).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-auth-refusal-audit.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const {
  authenticate,
  requireAdmin,
  requireBusinessActor,
  humanOnlyDenied,
  classifyBearerRejectionSafe,
  SESSION_COOKIE,
  CSRF_COOKIE,
} = await import("../../app/web-next/lib/auth.ts");
const {
  recordAuthDenial,
  isAuthDenialThrottled,
  resetAuthRefusalAuditForTests,
  AUTH_DENIAL_AUDIT_WINDOW_MS,
  AUTH_DENIAL_AUDIT_MAX_KEYS,
} = await import("../../app/web-next/lib/auth-refusal-audit.ts");
const { createUser, approveUser, issueSession } = await import("../../db/lib/accounts.ts");
const { issueApiToken, revokeApiToken } = await import("../../db/lib/api-tokens.ts");

const NOW = "2026-12-21T10:00:00.000Z";

const sessions: Record<string, string> = {};
const tokens: Record<string, string> = {};

function mkReq(path: string, init: { method?: string; headers?: Record<string, string> } = {}): Request {
  return new Request(`http://localhost${path}`, { method: init.method ?? "GET", headers: init.headers ?? {} });
}
const cookieHeader = (token: string, extra = ""): Record<string, string> => ({
  cookie: `${SESSION_COOKIE}=${token}${extra ? `; ${extra}` : ""}`,
});
const lastRow = (): Record<string, unknown> =>
  db.query("SELECT * FROM audit_log ORDER BY rowid DESC LIMIT 1").get() as Record<string, unknown>;
const countRows = (action: string, target?: string): number =>
  target
    ? (
        db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ? AND target = ?").get(action, target) as {
          n: number;
        }
      ).n
    : (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(action) as { n: number }).n;

async function makeUser(userId: string, role: "admin" | "analyst" | "viewer", keepMustChange = false): Promise<void> {
  await createUser(db, { userId, role, password: testPassword("refusal-12345"), createdBy: "boot", now: NOW });
  await approveUser(db, { userId, approvedBy: "boot", now: NOW });
  if (!keepMustChange) db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [userId]);
}

beforeAll(async () => {
  await makeUser("rf-admin", "admin");
  await makeUser("rf-analyst", "analyst");
  await makeUser("rf-viewer", "viewer");
  await makeUser("rf-mustchange", "analyst", true);
  await makeUser("rf-token-disabled", "analyst");
  const nowIso = new Date().toISOString();
  for (const uid of ["rf-admin", "rf-analyst", "rf-viewer", "rf-mustchange"]) {
    sessions[uid] = issueSession(db, { userId: uid, now: nowIso }).token;
  }
  tokens.read = issueApiToken(db, {
    userId: "rf-analyst",
    label: "read",
    scopes: ["read"],
    now: NOW,
  }).token;
  tokens.write = issueApiToken(db, {
    userId: "rf-analyst",
    label: "write",
    scopes: ["write"],
    now: NOW,
  }).token;
});

beforeEach(() => {
  resetAuthRefusalAuditForTests();
});

afterAll(() => {
  clearTrustedEdge();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("the ten refusal branches each write one auth_denied.<code> row", () => {
  test("unauthorized — no credentials → (anonymous), no_credentials, pathname target", async () => {
    const res = authenticate(mkReq("/api/admin/audit-log?secret=QUERY-STRING"));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.response.status).toBe(401);
    const body = (await res.response.json()) as { error: { code: string; message: string } };
    expect(body.error).toEqual({
      code: "unauthorized",
      message: "Authentication required (session cookie or Bearer token).",
    });
    const row = lastRow();
    expect(row.action).toBe("auth_denied.unauthorized");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.target).toBe("/api/admin/audit-log");
    expect(row.route).toBe("GET /api/admin/audit-log");
    expect(row.detail).toBe("no_credentials");
    expect(row.ip).toBeNull();
  });

  test("unauthorized — malformed cookie → invalid_session", async () => {
    const res = authenticate(mkReq("/api/projects/p1", { headers: { cookie: `${SESSION_COOKIE}=bogus` } }));
    expect(res.ok).toBe(false);
    const row = lastRow();
    expect(row.action).toBe("auth_denied.unauthorized");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.detail).toBe("invalid_session");
    expect(row.target).toBe("/api/projects/p1");
  });

  test("unauthorized — empty or malformed-percent session cookie → invalid_session with identical 401", async () => {
    const expected = {
      code: "unauthorized",
      message: "Authentication required (session cookie or Bearer token).",
    };
    for (const cookie of [`${SESSION_COOKIE}=`, `${SESSION_COOKIE}=%E0%A4%A`]) {
      resetAuthRefusalAuditForTests();
      const res = authenticate(mkReq("/api/projects/p1", { headers: { cookie } }));
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.response.status).toBe(401);
      const body = (await res.response.json()) as { data: unknown; error: typeof expected };
      expect(body.data).toBeNull();
      expect(body.error).toEqual(expected);
      const row = lastRow();
      expect(row.action).toBe("auth_denied.unauthorized");
      expect(row.detail).toBe("invalid_session");
    }
  });

  test("absent session cookie → no_credentials with identical 401", async () => {
    resetAuthRefusalAuditForTests();
    const res = authenticate(mkReq("/api/projects/p1"));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.response.status).toBe(401);
    expect(lastRow().detail).toBe("no_credentials");
  });

  test("malformed CSRF cookie with a valid session still yields csrf_missing", async () => {
    resetAuthRefusalAuditForTests();
    const res = authenticate(
      mkReq("/api/projects/p1/conditions", {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${sessions["rf-analyst"]}; ${CSRF_COOKIE}=%E0%A4%A`,
          "x-csrf-token": "anything",
        },
      }),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.response.status).toBe(403);
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("csrf_missing");
    expect(lastRow().detail).toBe("csrf_cookie_missing");
  });

  test("insufficient_scope — bearer read token on POST", async () => {
    const res = authenticate(
      mkReq("/api/projects/p1/conditions", {
        method: "POST",
        headers: { authorization: `Bearer ${tokens.read}` },
      }),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("insufficient_scope");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.insufficient_scope");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("bearer_read_scope_mutation");
    expect(row.route).toBe("POST /api/projects/p1/conditions");
  });

  test("csrf_rejected — foreign Origin on cookie mutation", async () => {
    const res = authenticate(
      mkReq("/api/projects/p1/conditions", {
        method: "POST",
        headers: { ...cookieHeader(sessions["rf-analyst"]), host: "api.test", origin: "http://evil.test" },
      }),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("csrf_rejected");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.csrf_rejected");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("origin_mismatch");
  });

  test("csrf_missing — no CSRF cookie", async () => {
    const res = authenticate(
      mkReq("/api/projects/p1/conditions", {
        method: "POST",
        headers: cookieHeader(sessions["rf-analyst"]),
      }),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("csrf_missing");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.csrf_missing");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("csrf_cookie_missing");
  });

  test("csrf_token_mismatch — CSRF header differs from cookie", async () => {
    const res = authenticate(
      mkReq("/api/projects/p1/conditions", {
        method: "POST",
        headers: {
          ...cookieHeader(sessions["rf-analyst"], `${CSRF_COOKIE}=csrf-cookie-value`),
          "x-csrf-token": "csrf-header-value",
        },
      }),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("csrf_token_mismatch");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.csrf_token_mismatch");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("csrf_header_mismatch_or_absent");
  });

  test("must_change_password — session outside the allowlist", async () => {
    const res = authenticate(mkReq("/api/projects/p1", { headers: cookieHeader(sessions["rf-mustchange"]!) }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const body = (await res.response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("must_change_password");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.must_change_password");
    expect(row.actor_user_id).toBe("rf-mustchange");
    expect(row.detail).toBe("password_change_required");
  });

  test("human_only — bearer identity through humanOnlyDenied", async () => {
    const auth = authenticate(mkReq("/api/projects/p1", { headers: { authorization: `Bearer ${tokens.write}` } }));
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const denied = humanOnlyDenied(auth.auth, "human only");
    expect(denied?.status).toBe(403);
    const body = (await denied!.json()) as { error: { code: string } };
    expect(body.error.code).toBe("human_only");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.human_only");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("bearer_or_agent_identity");
  });

  test("admin_required — analyst through requireAdmin", async () => {
    const auth = authenticate(mkReq("/api/admin/audit-log?x=1", { headers: cookieHeader(sessions["rf-analyst"]!) }));
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const denied = requireAdmin(auth.auth);
    expect(denied?.status).toBe(403);
    const body = (await denied!.json()) as { error: { code: string } };
    expect(body.error.code).toBe("admin_required");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.admin_required");
    expect(row.actor_user_id).toBe("rf-analyst");
    expect(row.detail).toBe("role_not_admin");
    expect(row.target).toBe("/api/admin/audit-log");
    expect(row.route).toBe("GET /api/admin/audit-log");
  });

  test("role_forbidden — admin through requireBusinessActor", async () => {
    const auth = authenticate(mkReq("/api/projects/p1", { headers: cookieHeader(sessions["rf-admin"]!) }));
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const denied = requireBusinessActor(auth.auth, "read");
    expect(denied?.status).toBe(403);
    const body = (await denied!.json()) as { error: { code: string } };
    expect(body.error.code).toBe("role_forbidden");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.role_forbidden");
    expect(row.actor_user_id).toBe("rf-admin");
    expect(row.detail).toBe("admin_business_separation");
  });

  test("role_required — viewer write through requireBusinessActor", async () => {
    const auth = authenticate(mkReq("/api/projects/p1", { headers: cookieHeader(sessions["rf-viewer"]!) }));
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const denied = requireBusinessActor(auth.auth, "write");
    expect(denied?.status).toBe(403);
    const body = (await denied!.json()) as { error: { code: string } };
    expect(body.error.code).toBe("role_required");
    const row = lastRow();
    expect(row.action).toBe("auth_denied.role_required");
    expect(row.actor_user_id).toBe("rf-viewer");
    expect(row.detail).toBe("viewer_write_denied");
  });
});

describe("origin metadata and secret hygiene", () => {
  test("trusted edge stores ip; untrusted edge stores NULL; UA stored; query string excluded", async () => {
    declareTrustedEdge();
    try {
      authenticate(
        mkReq("/api/admin/audit-log?secret=QUERY-ONLY", {
          headers: edgeHeaders({
            "cf-connecting-ip": "203.0.113.55",
            "x-forwarded-for": "198.51.100.1",
            "user-agent": "GateTest/1.0",
          }),
        }),
      );
      const row = lastRow();
      expect(row.ip).toBe("203.0.113.55");
      expect(row.user_agent).toBe("GateTest/1.0");
      expect(row.route).toBe("GET /api/admin/audit-log");
      expect(row.target).toBe("/api/admin/audit-log");
    } finally {
      clearTrustedEdge();
    }
    resetAuthRefusalAuditForTests();
    authenticate(
      mkReq("/api/admin/audit-log", {
        headers: {
          "cf-connecting-ip": "203.0.113.56",
          "x-forwarded-for": "198.51.100.2",
          "user-agent": "GateTest/2.0",
        },
      }),
    );
    const row = lastRow();
    expect(row.ip).toBeNull();
    expect(row.user_agent).toBe("GateTest/2.0");
  });

  test("no cookie, CSRF, bearer token or session value reaches any audit_log column", async () => {
    const cookieMarker = "SECRET-COOKIE-MARKER-11a";
    const csrfCookieMarker = "SECRET-CSRF-COOKIE-22b";
    const csrfHeaderMarker = "SECRET-CSRF-HEADER-33c";
    const bearerMarker = "SECRET-BEARER-MARKER-44d";
    const markers = [
      cookieMarker,
      csrfCookieMarker,
      csrfHeaderMarker,
      bearerMarker,
      sessions["rf-analyst"]!,
      tokens.read!,
    ];
    authenticate(mkReq("/api/projects/p1", { headers: { cookie: `${SESSION_COOKIE}=${cookieMarker}` } }));
    authenticate(
      mkReq("/api/projects/p1", {
        headers: {
          ...cookieHeader(sessions["rf-analyst"]!, `${CSRF_COOKIE}=${csrfCookieMarker}`),
          "x-csrf-token": csrfHeaderMarker,
          method: "POST",
        },
        method: "POST",
      }),
    );
    authenticate(mkReq("/api/projects/p1", { headers: { authorization: `Bearer ${bearerMarker}` } }));
    const all = db.query("SELECT * FROM audit_log").all() as Array<Record<string, unknown>>;
    const dump = JSON.stringify(all);
    for (const m of markers) expect(dump).not.toContain(m);
  });
});

describe("dedupe / throttle", () => {
  test("two identical refusals within 60 s write one row; different code/prefix write separate rows", () => {
    const context = { method: "GET", path: "/api/dedupe/a", identityKey: "id-A", ip: null, userAgent: null };
    const before = countRows("auth_denied.unauthorized", "/api/dedupe/a");
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 1_000_000,
    });
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 1_010_000,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe/a")).toBe(before + 1);

    recordAuthDenial(db, { code: "admin_required", actor: "u", context, detail: "role_not_admin", nowMs: 1_020_000 });
    expect(countRows("auth_denied.admin_required", "/api/dedupe/a")).toBe(1);

    const otherPrefix = { ...context, path: "/api/dedupe2/b" };
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context: otherPrefix,
      detail: "no_credentials",
      nowMs: 1_030_000,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe2/b")).toBe(1);
  });

  test("authenticated actors behind a shared identity bucket do not suppress each other's rows", () => {
    const context = { method: "GET", path: "/api/dedupe-actor/a", identityKey: "id-SHARED", ip: null, userAgent: null };
    recordAuthDenial(db, {
      code: "admin_required",
      actor: "actor-1",
      context,
      detail: "role_not_admin",
      nowMs: 1_500_000,
    });
    recordAuthDenial(db, {
      code: "admin_required",
      actor: "actor-1",
      context,
      detail: "role_not_admin",
      nowMs: 1_510_000,
    });
    expect(countRows("auth_denied.admin_required", "/api/dedupe-actor/a")).toBe(1);

    recordAuthDenial(db, {
      code: "admin_required",
      actor: "actor-2",
      context,
      detail: "role_not_admin",
      nowMs: 1_520_000,
    });
    expect(countRows("auth_denied.admin_required", "/api/dedupe-actor/a")).toBe(2);

    // Anonymous actor keeps the legacy key shape (identity bucket + prefix + code).
    const anonContext = { ...context, path: "/api/dedupe-anon/a" };
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context: anonContext,
      detail: "no_credentials",
      nowMs: 1_530_000,
    });
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context: anonContext,
      detail: "no_credentials",
      nowMs: 1_540_000,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe-anon/a")).toBe(1);
  });

  test("same key after the window writes a second row", () => {
    const context = { method: "GET", path: "/api/dedupe/window", identityKey: "id-W", ip: null, userAgent: null };
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 2_000_000,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe/window")).toBe(1);
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 2_000_000 + AUTH_DENIAL_AUDIT_WINDOW_MS - 1,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe/window")).toBe(1);
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 2_000_000 + AUTH_DENIAL_AUDIT_WINDOW_MS,
    });
    expect(countRows("auth_denied.unauthorized", "/api/dedupe/window")).toBe(2);
  });

  test("map cap evicts the oldest key and stays bounded; reset clears state", () => {
    const mem = new Database(":memory:");
    mem.run(
      `CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT,
        ip TEXT, user_agent TEXT, route TEXT, detail TEXT, attempted_user_id TEXT)`,
    );
    const base = { method: "GET", path: "/api/cap", ip: null, userAgent: null };
    const fire = (i: number) =>
      recordAuthDenial(mem, {
        code: "unauthorized",
        actor: "(anonymous)",
        context: { ...base, identityKey: `k${i}` },
        detail: "no_credentials",
        nowMs: 5_000_000,
      });
    mem.transaction(() => {
      for (let i = 0; i < AUTH_DENIAL_AUDIT_MAX_KEYS; i++) fire(i);
    })();
    const count = () => (mem.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
    expect(count()).toBe(AUTH_DENIAL_AUDIT_MAX_KEYS);

    fire(AUTH_DENIAL_AUDIT_MAX_KEYS);
    expect(count()).toBe(AUTH_DENIAL_AUDIT_MAX_KEYS + 1);
    // k0 was the oldest insertion and was evicted → a replay is not deduped
    // (and making room for it evicts the next-oldest, k1).
    fire(0);
    expect(count()).toBe(AUTH_DENIAL_AUDIT_MAX_KEYS + 2);
    // k4999 is still inside its window and in the map → replay is skipped.
    fire(4999);
    expect(count()).toBe(AUTH_DENIAL_AUDIT_MAX_KEYS + 2);

    resetAuthRefusalAuditForTests();
    fire(4999);
    expect(count()).toBe(AUTH_DENIAL_AUDIT_MAX_KEYS + 3);
    mem.close();
  });
});

describe("target length and control-character hardening", () => {
  test("a pathname longer than 300 chars is capped at 256 and control characters are stripped", () => {
    const longPath = `/api/${"a".repeat(300)}\n${"b".repeat(50)}`;
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context: { method: "GET", path: longPath, identityKey: "id-long", ip: null, userAgent: null },
      detail: "no_credentials",
      nowMs: 3_000_000,
    });
    const row = lastRow();
    const target = String(row.target);
    expect(target.length).toBeLessThanOrEqual(256);
    expect(target.startsWith("/api/")).toBe(true);
    const hasControl = [...target].some((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c <= 0x1f || c === 0x7f || c === 0x2028 || c === 0x2029;
    });
    expect(hasControl).toBe(false);
    expect(target).not.toContain("\n");
  });
});

describe("failure path", () => {
  test("audit insert failure returns the unchanged 401 body and logs structured JSON without secrets", async () => {
    const marker = "SECRET-FAIL-MARKER-99z";
    const originalError = console.error;
    const logged: string[] = [];
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    };
    db.run(
      `CREATE TRIGGER abort_auth_denied BEFORE INSERT ON audit_log
       WHEN NEW.action LIKE 'auth_denied.%'
       BEGIN SELECT RAISE(ABORT, 'forced audit failure'); END`,
    );
    try {
      const res = authenticate(
        mkReq("/api/admin/audit-log", {
          headers: { authorization: `Bearer ${marker}`, "user-agent": "FailCase/1.0" },
        }),
      );
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.response.status).toBe(401);
      const body = (await res.response.json()) as { error: { code: string; message: string } };
      expect(body.error).toEqual({
        code: "unauthorized",
        message: "Authentication required (session cookie or Bearer token).",
      });
    } finally {
      db.run("DROP TRIGGER IF EXISTS abort_auth_denied");
      console.error = originalError;
    }
    expect(logged.length).toBeGreaterThan(0);
    const line = logged.find((l) => l.includes("auth_refusal_audit_failed"));
    expect(line).toBeDefined();
    const parsed = JSON.parse(line!) as Record<string, unknown>;
    expect(parsed.event).toBe("auth_refusal_audit_failed");
    expect(parsed.action).toBe("auth_denied.unauthorized");
    expect(parsed.code).toBe("unauthorized");
    expect(parsed.route).toBe("GET /api/admin/audit-log");
    expect(JSON.stringify(parsed)).not.toContain(marker);
    expect(JSON.stringify(parsed)).not.toContain("FailCase/1.0");
  });
});

describe("invalid bearer token rejection details", () => {
  test("revoked, expired, inactive account, unknown and OAuth-kind tokens all return identical 401 with classified detail", async () => {
    // Fixtures for each token state.
    const revoked = issueApiToken(db, { userId: "rf-analyst", label: "revoked", scopes: ["read"], now: NOW });
    revokeApiToken(db, { tokenId: revoked.id, revokedBy: "boot", now: NOW });
    const expired = issueApiToken(db, {
      userId: "rf-analyst",
      label: "expired",
      scopes: ["read"],
      now: NOW,
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    const inactive = issueApiToken(db, {
      userId: "rf-token-disabled",
      label: "inactive",
      scopes: ["read"],
      now: NOW,
    });
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = 'rf-token-disabled'");
    const unknown = "cnb_pat_unknown_random_token_value_0123456789";
    const oauthToken = "oauth_unknown_access_token_value_9876543210";
    db.run(
      `INSERT INTO api_token (id, user_id, token_hash, label, scopes, created_at, kind, audience)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        "oauth-token-rf",
        "rf-analyst",
        createHash("sha256").update(oauthToken).digest("hex"),
        "oauth",
        "read",
        NOW,
        "oauth_access",
        "/api/mcp",
      ],
    );

    const cases: Array<[string, string]> = [
      [revoked.token, "token_revoked"],
      [expired.token, "token_expired"],
      [inactive.token, "token_inactive_account"],
      [unknown, "token_unknown"],
      [oauthToken, "token_not_personal"],
    ];
    const bodies: Array<Record<string, unknown>> = [];
    for (const [token, detail] of cases) {
      resetAuthRefusalAuditForTests();
      const res = authenticate(mkReq("/api/projects/p1", { headers: { authorization: `Bearer ${token}` } }));
      expect(res.ok).toBe(false);
      if (res.ok) continue;
      expect(res.response.status).toBe(401);
      bodies.push((await res.response.json()) as Record<string, unknown>);
      const row = lastRow();
      expect(row.action).toBe("auth_denied.unauthorized");
      expect(row.actor_user_id).toBe("(anonymous)");
      expect(row.detail).toBe(detail);
      expect(row.target).toBe("/api/projects/p1");
      expect(row.route).toBe("GET /api/projects/p1");
      // Token material never lands in the audit row.
      expect(JSON.stringify(row)).not.toContain(token);
    }
    // The envelope is identical for every token state (meta.as_of differs by
    // wall-clock time, so compare the data/error payloads).
    for (const body of bodies) {
      expect(body.data).toBeNull();
      expect(body.error).toEqual({
        code: "unauthorized",
        message: "Authentication required (session cookie or Bearer token).",
      });
    }
    expect(bodies).toHaveLength(cases.length);
  });

  test("classifier failure falls back to token_rejected instead of throwing", () => {
    const brokenDb = {
      query() {
        throw new Error("forced classifier failure");
      },
    } as unknown as Database;
    expect(classifyBearerRejectionSafe(brokenDb, "cnb_pat_anything")).toBe("token_rejected");
    // The real classifier still returns a specific detail on a healthy DB.
    expect(classifyBearerRejectionSafe(db, "cnb_pat_unknown_random_token_value_0123456789")).toBe("token_unknown");
  });

  test("isAuthDenialThrottled is read-only: expired entries return false and nothing is mutated", () => {
    resetAuthRefusalAuditForTests();
    const context = { method: "GET", path: "/api/throttle/a", identityKey: "id-th", ip: null, userAgent: null };
    expect(isAuthDenialThrottled({ code: "unauthorized", actor: "(anonymous)", context, nowMs: 10_000 })).toBe(false);
    recordAuthDenial(db, {
      code: "unauthorized",
      actor: "(anonymous)",
      context,
      detail: "no_credentials",
      nowMs: 10_000,
    });
    expect(isAuthDenialThrottled({ code: "unauthorized", actor: "(anonymous)", context, nowMs: 10_000 })).toBe(true);
    expect(
      isAuthDenialThrottled({
        code: "unauthorized",
        actor: "(anonymous)",
        context,
        nowMs: 10_000 + AUTH_DENIAL_AUDIT_WINDOW_MS - 1,
      }),
    ).toBe(true);
    expect(
      isAuthDenialThrottled({
        code: "unauthorized",
        actor: "(anonymous)",
        context,
        nowMs: 10_000 + AUTH_DENIAL_AUDIT_WINDOW_MS,
      }),
    ).toBe(false);
    // Different code is not throttled.
    expect(isAuthDenialThrottled({ code: "admin_required", actor: "(anonymous)", context, nowMs: 10_000 })).toBe(false);
  });

  test("repeat invalid-bearer requests inside the window reuse the deduped row and skip the classifier", async () => {
    resetAuthRefusalAuditForTests();
    const token = "cnb_pat_unknown_repeat_throttle_token_0123456789";
    const path = "/api/throttle-bearer/repeat";
    const first = authenticate(mkReq(path, { headers: { authorization: `Bearer ${token}` } }));
    expect(first.ok).toBe(false);
    const firstRow = lastRow();
    expect(firstRow.action).toBe("auth_denied.unauthorized");
    expect(firstRow.detail).toBe("token_unknown");
    expect(countRows("auth_denied.unauthorized", path)).toBe(1);

    // Force the classifier's query (LEFT JOIN app_user) to throw: if the
    // throttle pre-check skips classifyBearerRejectionSafe, the second 401
    // stays token_unknown-free and no extra row is written.
    const originalQuery = db.query.bind(db);
    let classifierQueries = 0;
    (db as unknown as { query: typeof db.query }).query = ((sql: string) => {
      if (/LEFT JOIN app_user/.test(sql)) {
        classifierQueries += 1;
        throw new Error("forced classifier failure");
      }
      return originalQuery(sql);
    }) as typeof db.query;
    try {
      const second = authenticate(mkReq(path, { headers: { authorization: `Bearer ${token}` } }));
      expect(second.ok).toBe(false);
      if (second.ok) return;
      expect(second.response.status).toBe(401);
      const body = (await second.response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("unauthorized");
      expect(classifierQueries).toBe(0);
      expect(countRows("auth_denied.unauthorized", path)).toBe(1);
    } finally {
      (db as unknown as { query: typeof db.query }).query = originalQuery;
    }
  });

  test("classifier failure on a not-yet-throttled invalid bearer returns 401 token_rejected (fail-safe)", async () => {
    resetAuthRefusalAuditForTests();
    const token = "cnb_pat_unknown_classifier_fail_token_0123456789";
    const path = "/api/throttle-bearer/classifier-fail";
    const originalQuery = db.query.bind(db);
    (db as unknown as { query: typeof db.query }).query = ((sql: string) => {
      if (/LEFT JOIN app_user/.test(sql)) throw new Error("forced classifier failure");
      return originalQuery(sql);
    }) as typeof db.query;
    try {
      const res = authenticate(mkReq(path, { headers: { authorization: `Bearer ${token}` } }));
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.response.status).toBe(401);
      const row = lastRow();
      expect(row.action).toBe("auth_denied.unauthorized");
      expect(row.detail).toBe("token_rejected");
    } finally {
      (db as unknown as { query: typeof db.query }).query = originalQuery;
    }
  });

  test("synthetic AuthContext without requestContext skips refusal auditing", () => {
    const before = countRows("auth_denied.admin_required");
    const denied = requireAdmin({
      userId: "synthetic",
      role: "analyst",
      via: "cookie",
      scopes: [],
      mustChangePassword: false,
    });
    expect(denied?.status).toBe(403);
    expect(countRows("auth_denied.admin_required")).toBe(before);
  });
});
