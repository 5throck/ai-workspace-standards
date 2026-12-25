// Audit origin context writer + login-event actor attribution
// (design 2026-12-21-auth-audit-findings-remediation-design §2, §4).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { Database } from "bun:sqlite";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-auth-audit-origin.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { ANONYMOUS_ACTOR, appendAudit, sanitizeAuditText } = await import("../../db/lib/access-control.ts");
const { createUser, approveUser, authenticate, MAX_FAILED_ATTEMPTS } = await import("../../db/lib/accounts.ts");

const NOW = "2026-12-21T10:00:00.000Z";

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const hasControl = (s: string | null): boolean =>
  s !== null &&
  [...s].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 || ch === "\u2028" || ch === "\u2029";
  });

function lastAudit(action: string, target?: string): Record<string, unknown> {
  const row = target
    ? db
        .query("SELECT * FROM audit_log WHERE action = ? AND target = ? ORDER BY created_at DESC, id DESC")
        .get(action, target)
    : db.query("SELECT * FROM audit_log WHERE action = ? ORDER BY created_at DESC, id DESC").get(action);
  return row as Record<string, unknown>;
}

describe("appendAudit origin columns and sanitization", () => {
  test("writes all nine columns and sanitizes/bounds text and IP", () => {
    const longUa = `UA\r\nline2\u0000\u2028${"x".repeat(400)}`;
    const longRoute = `POST /api/auth/login\r\n${"y".repeat(400)}`;
    const longDetail = `unknown_user\n${"z".repeat(300)}`;
    const longAttempt = `attacker\r\nFAKE: actor=admin${"a".repeat(300)}`;
    appendAudit(db, {
      actor: ANONYMOUS_ACTOR,
      action: "origin_probe",
      target: "t1",
      now: NOW,
      ip: "203.0.113.5",
      userAgent: longUa,
      route: longRoute,
      detail: longDetail,
      attemptedUserId: longAttempt,
    });
    const row = db.query("SELECT * FROM audit_log WHERE action = 'origin_probe' AND target = 't1'").get() as Record<
      string,
      string | null
    >;
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.ip).toBe("203.0.113.5");
    expect(row.user_agent?.length).toBeLessThanOrEqual(256);
    expect(hasControl(row.user_agent)).toBe(false);
    expect(row.route?.length).toBeLessThanOrEqual(256);
    expect(row.route?.startsWith("POST /api/auth/login ")).toBe(true);
    expect(row.detail?.length).toBeLessThanOrEqual(128);
    expect(hasControl(row.detail)).toBe(false);
    expect(row.attempted_user_id?.length).toBeLessThanOrEqual(128);
    expect(hasControl(row.attempted_user_id)).toBe(false);
    expect(row.attempted_user_id?.startsWith("attacker FAKE: actor=admin")).toBe(true);
  });

  test("rejects invalid IPs and stores omitted origin fields as NULL", () => {
    for (const [i, badIp] of ["not-an-ip", "1.2.3.4, 5.6.7.8", "999.1.1.1"].entries()) {
      appendAudit(db, {
        actor: "u",
        action: "origin_bad_ip",
        target: `bad-${i}`,
        now: NOW,
        ip: badIp,
      });
      const row = db
        .query("SELECT ip, user_agent, route, detail, attempted_user_id FROM audit_log WHERE target = ?")
        .get(`bad-${i}`) as Record<string, unknown>;
      expect(row).toEqual({ ip: null, user_agent: null, route: null, detail: null, attempted_user_id: null });
    }
  });

  test("sanitizeAuditText strips controls, collapses runs, trims and slices", () => {
    expect(sanitizeAuditText(" a\r\nb\u0000c\u2028d ", 100)).toBe("a b c d");
    expect(sanitizeAuditText("x".repeat(200), 128)?.length).toBe(128);
    expect(sanitizeAuditText("   \n\t ", 10)).toBeNull();
    expect(sanitizeAuditText(null, 10)).toBeNull();
  });

  test("sanitizeAuditText strips C1 controls and bidi embedding/override/isolate characters", () => {
    // C1 controls (U+0080-U+009F), bidi embeddings/overrides (U+202A-U+202E)
    // and isolates (U+2066-U+2069) collapse to a single space with controls.
    const raw = "ab\u0085cd\u009Fef\u202Agh\u202Eij\u2066kl\u2069mn";
    expect(sanitizeAuditText(raw, 100)).toBe("ab cd ef gh ij kl mn");
    expect(sanitizeAuditText("\u202Eevil\u2067", 100)).toBe("evil");
    // Valid printable text is unchanged.
    expect(sanitizeAuditText("Valid UA/1.0 (한글)", 100)).toBe("Valid UA/1.0 (한글)");
  });

  test("appendAudit strips C1/bidi characters in user_agent, route, detail and attempted_user_id", () => {
    appendAudit(db, {
      actor: "u",
      action: "origin_bidi_probe",
      target: "bidi",
      now: NOW,
      userAgent: "UA\u0085\u202Eagent",
      route: "GET /api/\u2066x",
      detail: "detail\u202A\u009F",
      attemptedUserId: "att\u2069empt",
    });
    const row = db.query("SELECT * FROM audit_log WHERE action = 'origin_bidi_probe'").get() as Record<
      string,
      string | null
    >;
    expect(row.user_agent).toBe("UA agent");
    expect(row.route).toBe("GET /api/ x");
    expect(row.detail).toBe("detail");
    expect(row.attempted_user_id).toBe("att empt");
    for (const key of ["user_agent", "route", "detail", "attempted_user_id"]) {
      const value = row[key] ?? "";
      for (const ch of value) {
        const code = ch.codePointAt(0) ?? 0;
        expect(code >= 0x80 && code <= 0x9f).toBe(false);
        expect(code >= 0x202a && code <= 0x202e).toBe(false);
        expect(code >= 0x2066 && code <= 0x2069).toBe(false);
      }
    }
  });

  test("legacy fallback: a 5-column stub audit_log still accepts appendAudit with origin fields", () => {
    const stub = new Database(":memory:");
    stub.run(
      "CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)",
    );
    const id = appendAudit(stub, {
      actor: "u",
      action: "legacy_probe",
      target: "t",
      now: NOW,
      ip: "203.0.113.5",
      userAgent: "UA",
      route: "GET /x",
      detail: "d",
      attemptedUserId: "a",
    });
    const row = stub.query("SELECT * FROM audit_log WHERE id = ?").get(id) as Record<string, unknown>;
    expect(row).toEqual({
      id,
      actor_user_id: "u",
      action: "legacy_probe",
      target: "t",
      created_at: NOW,
    });
    stub.close();
  });
});

describe("authenticate() login audit attribution", () => {
  beforeAll(async () => {
    await createUser(db, {
      userId: "aud-origin-plain",
      role: "viewer",
      password: testPassword("origin-12345"),
      createdBy: "boot",
      now: NOW,
    });
    await approveUser(db, { userId: "aud-origin-plain", approvedBy: "root", now: NOW });
  });

  test("without origin: failure rows use (anonymous), sanitized attempted id, NULL origin; detail distinguishes causes", async () => {
    await authenticate(db, { userId: "aud-ghost-origin", password: "whatever-123", now: NOW });
    let row = lastAudit("login_failed", "aud-ghost-origin");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.attempted_user_id).toBe("aud-ghost-origin");
    expect(row.detail).toBe("unknown_user");
    expect(row.ip).toBeNull();
    expect(row.user_agent).toBeNull();
    expect(row.route).toBeNull();

    await authenticate(db, { userId: "aud-origin-plain", password: "wrong-pw", now: NOW });
    row = lastAudit("login_failed", "aud-origin-plain");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.detail).toBe("wrong_password");

    await createUser(db, {
      userId: "aud-origin-disabled",
      role: "viewer",
      password: testPassword("origin-12345"),
      createdBy: "boot",
      now: NOW,
    });
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = 'aud-origin-disabled'");
    await authenticate(db, { userId: "aud-origin-disabled", password: testPassword("origin-12345"), now: NOW });
    row = lastAudit("login_failed", "aud-origin-disabled");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.detail).toBe("account_disabled");

    await createUser(db, {
      userId: "aud-origin-pending",
      role: "viewer",
      password: testPassword("origin-12345"),
      createdBy: "boot",
      now: NOW,
    });
    await authenticate(db, { userId: "aud-origin-pending", password: testPassword("origin-12345"), now: NOW });
    row = lastAudit("login_failed", "aud-origin-pending");
    expect(row.actor_user_id).toBe("(anonymous)");
    expect(row.detail).toBe("account_pending");
  });

  test("lockout arm audits account_locked (lockout_threshold) and login_failed (wrong_password) as anonymous", async () => {
    await createUser(db, {
      userId: "aud-origin-lock",
      role: "viewer",
      password: testPassword("origin-12345"),
      createdBy: "boot",
      now: NOW,
    });
    await approveUser(db, { userId: "aud-origin-lock", approvedBy: "root", now: NOW });
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      await authenticate(db, { userId: "aud-origin-lock", password: `wrong-${i}`, now: NOW });
    }
    await authenticate(db, { userId: "aud-origin-lock", password: "wrong-final", now: NOW });
    const locked = lastAudit("account_locked", "aud-origin-lock");
    expect(locked.actor_user_id).toBe("(anonymous)");
    expect(locked.detail).toBe("lockout_threshold");
    expect(locked.attempted_user_id).toBe("aud-origin-lock");
    const failedRows = db
      .query(
        "SELECT detail, actor_user_id FROM audit_log WHERE action = 'login_failed' AND attempted_user_id = 'aud-origin-lock'",
      )
      .all() as Array<{ detail: string; actor_user_id: string }>;
    expect(failedRows).toHaveLength(MAX_FAILED_ATTEMPTS);
    for (const r of failedRows) {
      expect(r.actor_user_id).toBe("(anonymous)");
      expect(r.detail).toBe("wrong_password");
    }
  });

  test("hostile attempted ids are data only, sanitized, bounded and never the actor", async () => {
    const payload = "attacker\r\nFAKE: actor=admin";
    const script = "<script>alert(1)</script>";
    const longId = "L".repeat(200);
    await authenticate(db, { userId: payload, password: "x", now: NOW });
    await authenticate(db, { userId: script, password: "x", now: NOW });
    await authenticate(db, { userId: longId, password: "x", now: NOW });
    const rows = db
      .query(
        "SELECT actor_user_id, target, attempted_user_id, detail FROM audit_log WHERE action = 'login_failed' AND detail = 'unknown_user'",
      )
      .all() as Array<{ actor_user_id: string; target: string; attempted_user_id: string; detail: string }>;
    for (const r of rows) {
      expect(r.actor_user_id).toBe("(anonymous)");
      expect(hasControl(r.target)).toBe(false);
      expect(r.target.length).toBeLessThanOrEqual(128);
      expect(r.attempted_user_id).toBe(r.target);
    }
    const payloadRow = rows.find((r) => r.attempted_user_id.includes("FAKE: actor=admin"));
    expect(payloadRow?.attempted_user_id).toBe("attacker FAKE: actor=admin");
    expect(rows.some((r) => r.attempted_user_id === script)).toBe(true);
    expect(rows.some((r) => r.attempted_user_id.length === 128)).toBe(true);
  });

  test("origin values are recorded on login_failed, account_locked and login; success actor is the verified id", async () => {
    const origin = { ip: "203.0.113.9", userAgent: "AuditAgent/1.0", route: "POST /api/auth/login" };
    await authenticate(db, { userId: "aud-origin-ghost", password: "x", now: NOW, origin });
    const failed = lastAudit("login_failed", "aud-origin-ghost");
    expect(failed).toMatchObject({
      actor_user_id: "(anonymous)",
      ip: "203.0.113.9",
      user_agent: "AuditAgent/1.0",
      route: "POST /api/auth/login",
      detail: "unknown_user",
    });

    const res = await authenticate(db, {
      userId: "aud-origin-plain",
      password: testPassword("origin-12345"),
      now: NOW,
      origin,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const login = db
      .query("SELECT * FROM audit_log WHERE action = 'login' AND actor_user_id = ? ORDER BY created_at DESC, id DESC")
      .get("aud-origin-plain") as Record<string, unknown>;
    expect(login.actor_user_id).toBe("aud-origin-plain");
    expect(login.ip).toBe("203.0.113.9");
    expect(login.user_agent).toBe("AuditAgent/1.0");
    expect(login.route).toBe("POST /api/auth/login");
    expect(login.detail).toBeNull();
    expect(login.attempted_user_id).toBeNull();
  });
});
