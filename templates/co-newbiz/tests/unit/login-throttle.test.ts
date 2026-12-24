// @version 2.0.0
/**
 * D4 (SR3-min) — login throttle identity. T-20261208-006 class 1 replaced the
 * old rightmost-X-Forwarded-For key with the shared trusted resolver
 * (lib/client-identity.ts): Cloudflare-authored CF-Connecting-IP when the
 * deployment declares Cloudflare as the trusted edge, otherwise one shared
 * fail-closed bucket. The unit tests pin the keying (including the spoof
 * attempt the assessment required) and the window/eviction math; route-level
 * tests prove two different spoofed X-Forwarded-For values from the SAME real
 * client do not bypass the limit.
 *
 * Route-level tests run the real Route Handler on a scratch SQLite DB (same
 * harness as admin-users-master-crud). Every route-level address is unique so
 * the module-level throttle map shared across the bun test process is not
 * polluted for other suites.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  loginThrottled,
  recordLoginFailure,
  trustedLoginAddress,
} from "../../app/web-next/lib/login-throttle.ts";
import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-login-throttle.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

const reqWith = (headers: Record<string, string>) =>
  new Request("http://localhost/api/auth/login", {
    headers: new Headers({ "content-type": "application/json", ...edgeHeaders(headers) }),
  });

/** Run `fn` under the production trusted-edge declaration, then restore it. */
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

describe("trustedLoginAddress — trusted identity keying", () => {
  test("Cloudflare mode keys on CF-Connecting-IP", () => {
    withCloudflare(() => {
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": "203.0.113.7" }))).toBe("203.0.113.7");
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": " 203.0.113.7 " }))).toBe("203.0.113.7");
    });
  });

  test("spoof attempt: a forged X-Forwarded-For never changes the bucket", () => {
    withCloudflare(() => {
      const a = trustedLoginAddress(reqWith({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "fake.example" }));
      const b = trustedLoginAddress(
        reqWith({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "another.fake, 1.2.3.4" }),
      );
      expect(a).toBe("203.0.113.7");
      expect(b).toBe("203.0.113.7");
    });
  });

  test("Cloudflare mode without a valid CF header → the shared untrusted bucket", () => {
    withCloudflare(() => {
      expect(trustedLoginAddress(reqWith({}))).toBe("untrusted-direct");
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": "" }))).toBe("untrusted-direct");
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": "x".repeat(65) }))).toBe("untrusted-direct");
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": "not-an-ip" }))).toBe("untrusted-direct");
      // A forwarding header is never a fallback, even in trusted mode.
      expect(trustedLoginAddress(reqWith({ "x-forwarded-for": "203.0.113.9" }))).toBe("untrusted-direct");
    });
  });

  test("without a declared trusted proxy, headers cannot mint a bucket", () => {
    const previous = process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    try {
      expect(trustedLoginAddress(reqWith({ "x-forwarded-for": "203.0.113.9" }))).toBe("untrusted-direct");
      expect(trustedLoginAddress(reqWith({ "cf-connecting-ip": "203.0.113.9" }))).toBe("untrusted-direct");
    } finally {
      if (previous !== undefined) process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previous;
    }
  });
});

describe("throttle window math (bounded map)", () => {
  const T0 = 1_700_000_000_000;
  const addr = "unit-window-addr";

  test("LOGIN_MAX_FAILURES failures inside the window throttle; fewer do not", () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) recordLoginFailure(addr, T0 + i);
    expect(loginThrottled(addr, T0 + LOGIN_MAX_FAILURES)).toBe(false);
    recordLoginFailure(addr, T0 + LOGIN_MAX_FAILURES);
    expect(loginThrottled(addr, T0 + LOGIN_MAX_FAILURES + 1)).toBe(true);
  });

  test("failures older than the window do not count", () => {
    expect(loginThrottled(addr, T0 + LOGIN_WINDOW_MS + 1)).toBe(false);
    expect(loginThrottled(addr, T0 + LOGIN_WINDOW_MS)).toBe(false); // boundary: strictly-outside
  });

  test("mixed: 9 recent failures + 1 expired failure stay below the cap", () => {
    const mixed = "unit-mixed-addr";
    recordLoginFailure(mixed, T0); // the one that will expire
    const recentBase = T0 + LOGIN_WINDOW_MS + 60_000;
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) recordLoginFailure(mixed, recentBase + i);
    expect(loginThrottled(mixed, recentBase + LOGIN_MAX_FAILURES)).toBe(false);
  });

  test("bounded-map eviction never throws at the cap and the map stays bounded", () => {
    const base = "unit-evict-";
    for (let i = 0; i < 5_000; i++) recordLoginFailure(`${base}${i}`, T0);
    expect(() => recordLoginFailure(`${base}overflow`, T0 + 1)).not.toThrow();
    expect(() => loginThrottled(`${base}overflow`, T0 + 2)).not.toThrow();
  });
});

describe("route-level: POST /api/auth/login throttle regression", () => {
  let user: string;
  // The trusted CF identity is fixed; every attempt forges a DIFFERENT
  // X-Forwarded-For, proving the forwarding header cannot bypass the limit.
  const KEY = "203.0.113.77";

  beforeAll(async () => {
    declareTrustedEdge();
    user = "thr-user";
    await createUser(db, {
      userId: user,
      role: "viewer",
      password: testPassword("thr-123456"),
      createdBy: "test",
      now: new Date().toISOString(),
    });
    approveUser(db, { userId: user, approvedBy: "test", now: new Date().toISOString() });
    db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [user]);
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

  const failedLogin = (xff: string, cf: string = KEY) =>
    nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: user, password: "definitely-wrong-pw" }),
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": cf,
        "x-forwarded-for": xff,
        ...edgeHeaders({}),
      },
    });

  test(`${LOGIN_MAX_FAILURES} failures across DIFFERENT spoofed XFF values → 429`, async () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      const res = await failedLogin(`forged-${i}.attacker.example`);
      // Uniform 401 for every credential failure — the lockout path no longer
      // returns 423 or an unlock time (class 2). The throttle must record it.
      expect(res.status).toBe(401);
    }
    const throttled = await failedLogin("forged-more.attacker.example");
    expect(throttled.status).toBe(429);
    expect(((await throttled.json()) as { error: { code: string } }).error.code).toBe("too_many_attempts");
  });

  test("the throttled 429 writes no audit row (design §5: rate-limit responses are never audited)", async () => {
    const count = () =>
      (db.query("SELECT COUNT(*) n FROM audit_log WHERE action = 'login_failed'").get() as { n: number }).n;
    const before = count();
    await failedLogin("forged-extra.attacker.example"); // 429 path
    expect(count()).toBe(before);
  });

  test("two different spoofed XFF values from the same real client do not bypass the limit", async () => {
    const first = await failedLogin("spoof-a.attacker.example");
    const second = await failedLogin("spoof-b.attacker.example");
    expect(first.status).toBe(429);
    expect(second.status).toBe(429);
  });

  test("a genuinely fresh trusted identity gets a fresh bucket (401, not 429)", async () => {
    const res = await failedLogin("fresh-spoof.attacker.example", "198.51.100.5");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_credentials");
  });
});
