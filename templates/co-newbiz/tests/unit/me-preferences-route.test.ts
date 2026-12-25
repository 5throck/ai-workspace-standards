// PUT /api/me/preferences (ADR-0230, design 2026-12-16-llm-output-locale
// §4.1/§4.2) and the LocaleSwitcher's best-effort persistence.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-me-preferences.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { resolveRequestLocale } = await import("../../app/web-next/lib/request-locale.ts");

const NOW = new Date().toISOString();
let analystCookie = "";
let viewerCookie = "";
let analystBearer = "";

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "pref-analyst",
    role: "analyst",
    password: testPassword("pref-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "pref-analyst", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "pref-viewer",
    role: "viewer",
    password: testPassword("pref-viewer-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "pref-viewer", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("pref-analyst", testPassword("pref-analyst-123"));
  viewerCookie = await loginCookie("pref-viewer", testPassword("pref-viewer-123"));
  analystBearer = issueApiToken(db, {
    userId: "pref-analyst",
    label: "pref",
    scopes: ["read", "write"],
    now: NOW,
  }).token;
});

afterAll(async () => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

function put(body: unknown, cookie = analystCookie) {
  return nextRequest("/api/me/preferences", {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const prefOf = (userId: string): string | null =>
  (
    db.query("SELECT preferred_locale FROM app_user WHERE user_id = ?").get(userId) as {
      preferred_locale: string | null;
    }
  ).preferred_locale;

describe("PUT /api/me/preferences", () => {
  test("unauthenticated request → 401 and nothing changes", async () => {
    const res = await nextRequest("/api/me/preferences", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preferredLocale: "en" }),
    });
    expect(res.status).toBe(401);
    expect(prefOf("pref-analyst")).toBeNull();
  });

  test("stores a supported locale, responds with it, audits, and feeds resolveRequestLocale", async () => {
    const res = await put({ preferredLocale: "en" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { preferredLocale: string | null }; error: unknown };
    expect(body.error).toBeNull();
    expect(body.data.preferredLocale).toBe("en");
    expect(prefOf("pref-analyst")).toBe("en");
    const audits = db
      .query(
        "SELECT actor_user_id, action, target FROM audit_log WHERE action = 'user.preferences_update' ORDER BY created_at",
      )
      .all() as Array<{ actor_user_id: string; action: string; target: string }>;
    expect(audits.at(-1)).toEqual({
      actor_user_id: "pref-analyst",
      action: "user.preferences_update",
      target: "pref-analyst#preferred_locale:null->en",
    });
    // Non-browser request (no cookie/header/explicit) inherits the stored profile.
    const req = new Request("http://localhost/api/market-overview/analyses", { method: "POST" });
    expect(await resolveRequestLocale(req, { userId: "pref-analyst" })).toBe("en");
  });

  test("accepts the locale alias", async () => {
    const res = await put({ locale: "ko" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { preferredLocale: string } }).data.preferredLocale).toBe("ko");
    expect(prefOf("pref-analyst")).toBe("ko");
  });

  test("null clears the preference", async () => {
    await put({ preferredLocale: "en" });
    const res = await put({ preferredLocale: null });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { preferredLocale: string | null } }).data.preferredLocale).toBeNull();
    expect(prefOf("pref-analyst")).toBeNull();
  });

  test("invalid locale → 400 invalid_locale and no write", async () => {
    await put({ preferredLocale: "en" });
    for (const bad of ["xx", "", 42, ["en"]]) {
      const res = await put({ preferredLocale: bad });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_locale");
      expect(prefOf("pref-analyst")).toBe("en");
    }
  });

  test("missing preferredLocale → 400 invalid_request; invalid JSON → 400 invalid_json", async () => {
    const missing = await put({});
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("invalid_request");
    const badJson = await put("{not-json");
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { error: { code: string } }).error.code).toBe("invalid_json");
  });

  test("accepts the active ja locale and its stored profile resolves ja", async () => {
    const res = await put({ preferredLocale: "ja" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { preferredLocale: string } }).data.preferredLocale).toBe("ja");
    expect(prefOf("pref-analyst")).toBe("ja");
    const req = new Request("http://localhost/api/market-overview/analyses", { method: "POST" });
    expect(await resolveRequestLocale(req, { userId: "pref-analyst" })).toBe("ja");
    await put({ preferredLocale: "en" });
  });

  test("viewer and write-scoped bearer callers may set their own preference", async () => {
    const viewerRes = await put({ preferredLocale: "en" }, viewerCookie);
    expect(viewerRes.status).toBe(200);
    expect(prefOf("pref-viewer")).toBe("en");

    const bearerRes = await nextRequest("/api/me/preferences", {
      method: "PUT",
      headers: { authorization: `Bearer ${analystBearer}`, "content-type": "application/json" },
      body: JSON.stringify({ preferredLocale: "en" }),
    });
    expect(bearerRes.status).toBe(200);
    expect(prefOf("pref-analyst")).toBe("en");
  });
});

describe("LocaleSwitcher persistence (source convention)", () => {
  test("still writes the cookie, then persists the preference best-effort without blocking refresh", () => {
    const src = readFileSync(join(PROJECT_ROOT, "app/web-next/components/LocaleSwitcher.tsx"), "utf8");
    expect(src).toContain("document.cookie = `${LOCALE_COOKIE}=${next}");
    expect(src).toContain('void api.put("/api/me/preferences", { preferredLocale: next }).catch(() => {});');
    const cookieIdx = src.indexOf("document.cookie = `${LOCALE_COOKIE}=${next}");
    const putIdx = src.indexOf('api.put("/api/me/preferences", { preferredLocale: next })');
    const refreshIdx = src.indexOf("router.refresh();", putIdx);
    expect(cookieIdx).toBeGreaterThan(-1);
    expect(putIdx).toBeGreaterThan(cookieIdx);
    expect(refreshIdx).toBeGreaterThan(putIdx);
  });
});
