// Request output-locale resolution (ADR-0230 decision 4, design
// 2026-12-16-llm-output-locale §4.1/§4.2): explicit body/query -> cookie ->
// stored profile -> Accept-Language -> default, plus the scheduled-run rule.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-request-locale.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { resolveRequestLocale, lookupPreferredLocale } = await import("../../app/web-next/lib/request-locale.ts");
const { scheduledOutputLocale, normalizeOutputLocale, analysisStoredOutputLocale } = await import(
  "../../app/web-next/lib/output-locale.ts"
);
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

const NOW = new Date().toISOString();

beforeAll(async () => {
  await createUser(db, {
    userId: "locale-alice",
    role: "analyst",
    password: testPassword("locale-alice-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "locale-alice", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET preferred_locale = 'en' WHERE user_id = 'locale-alice'");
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

function req(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init);
}

describe("resolveRequestLocale precedence", () => {
  test("explicit locale in the body wins over cookie, profile and Accept-Language", async () => {
    const r = req("/api/example", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "NEXT_LOCALE=ko",
        "accept-language": "ko-KR,ko;q=0.9",
      },
      body: JSON.stringify({ locale: "en" }),
    });
    expect(await resolveRequestLocale(r, { userId: "locale-alice" })).toBe("en");
  });

  test("explicit locale in the query wins when the body has none", async () => {
    const r = req("/api/example?locale=en", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "NEXT_LOCALE=ko" },
      body: JSON.stringify({ name: "x" }),
    });
    expect(await resolveRequestLocale(r, { userId: "locale-alice" })).toBe("en");
  });

  test("invalid body locale is ignored and falls through to a valid query locale", async () => {
    const r = req("/api/example?locale=en", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: "xx-not-a-locale" }),
    });
    expect(await resolveRequestLocale(r, null)).toBe("en");
  });

  test("cookie wins over stored profile and Accept-Language when explicit is absent", async () => {
    const r = req("/api/example", {
      headers: {
        cookie: "other=1; NEXT_LOCALE=ko",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    expect(await resolveRequestLocale(r, { userId: "locale-alice" })).toBe("ko");
  });

  test("stored app_user.preferred_locale wins over Accept-Language", async () => {
    const r = req("/api/example", { headers: { "accept-language": "ko-KR,ko;q=0.9" } });
    expect(await resolveRequestLocale(r, { userId: "locale-alice" })).toBe("en");
  });

  test("Accept-Language is used when no explicit, cookie or profile exists", async () => {
    const r = req("/api/example", { headers: { "accept-language": "en-US,en;q=0.9" } });
    expect(await resolveRequestLocale(r, { userId: "locale-nobody" })).toBe("en");
  });

  test("defaultLocale is the final fallback", async () => {
    expect(await resolveRequestLocale(req("/api/example"))).toBe("ko");
    expect(await resolveRequestLocale(req("/api/example"), null, { explicit: "xx" })).toBe("ko");
  });

  test("unauthenticated callers skip the profile lookup gracefully (no logging, no throw)", async () => {
    const r = req("/api/example", { headers: { "accept-language": "en" } });
    expect(await resolveRequestLocale(r)).toBe("en");
    expect(await resolveRequestLocale(r, { userId: "" })).toBe("en");
    expect(lookupPreferredLocale("missing-user")).toBeNull();
  });

  test("resolves without consuming the original request body", async () => {
    const r = req("/api/example", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: "en", name: "kept" }),
    });
    expect(await resolveRequestLocale(r)).toBe("en");
    expect(await r.json()).toEqual({ locale: "en", name: "kept" });
  });

  test("active ja resolves through explicit ?locale=, cookie and Accept-Language", async () => {
    expect(await resolveRequestLocale(req("/api/example?locale=ja"))).toBe("ja");
    const cookieReq = req("/api/example", { headers: { cookie: "NEXT_LOCALE=ja" } });
    expect(await resolveRequestLocale(cookieReq)).toBe("ja");
    const acceptReq = req("/api/example", { headers: { "accept-language": "ja-JP,ja;q=0.9" } });
    expect(await resolveRequestLocale(acceptReq)).toBe("ja");
  });

  test("stored active preferred_locale ja wins over Accept-Language", async () => {
    db.run("UPDATE app_user SET preferred_locale = 'ja' WHERE user_id = 'locale-alice'");
    try {
      expect(await resolveRequestLocale(req("/api/example"), { userId: "locale-alice" })).toBe("ja");
      const enHeader = req("/api/example", { headers: { "accept-language": "en-US,en;q=0.9" } });
      expect(await resolveRequestLocale(enHeader, { userId: "locale-alice" })).toBe("ja");
    } finally {
      db.run("UPDATE app_user SET preferred_locale = 'en' WHERE user_id = 'locale-alice'");
    }
  });

  test("pre-parsed explicit option is used instead of re-reading the body", async () => {
    const r = req("/api/example", { method: "POST", body: JSON.stringify({}) });
    expect(await resolveRequestLocale(r, null, { explicit: "en" })).toBe("en");
  });
});

describe("scheduled / catch-up output locale rule (§4.2)", () => {
  test("reuses the previous source locale when supported, else defaultLocale", () => {
    expect(scheduledOutputLocale("en")).toBe("en");
    expect(scheduledOutputLocale("ko")).toBe("ko");
    expect(scheduledOutputLocale(null)).toBe("ko");
    expect(scheduledOutputLocale(undefined)).toBe("ko");
    expect(scheduledOutputLocale("xx")).toBe("ko");
  });

  test("normalizeOutputLocale only accepts resolvable registry codes", () => {
    expect(normalizeOutputLocale("en")).toBe("en");
    expect(normalizeOutputLocale("xx")).toBeNull();
    expect(normalizeOutputLocale(12)).toBeNull();
  });

  test("analysisStoredOutputLocale reads the analysis row and fails open to null", () => {
    const indId = "ind-locale-1";
    const anaId = "ana-locale-1";
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      indId,
      "Locale industry",
      "Locale industry",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, output_locale) VALUES (?,?,?,?,?,?)",
      [anaId, indId, "completed", "test", NOW, "en"],
    );
    expect(analysisStoredOutputLocale(db, anaId)).toBe("en");
    expect(analysisStoredOutputLocale(db, "ana-missing")).toBeNull();
  });
});
