// S1 analysis create / queued dependent / rerun capture the requester's
// resolved output locale into market_sizing_analysis.output_locale at request
// time (ADR-0230 §4.2, design 2026-12-16-llm-output-locale §4.2).
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-output-locale-capture.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
const PREV_PROVIDER = process.env.CO_NEWBIZ_LLM_PROVIDER;
const PREV_API_KEY = process.env.CO_NEWBIZ_LLM_API_KEY;
const PREV_MODEL = process.env.CO_NEWBIZ_LLM_MODEL;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_LLM_API_KEY = "";
process.env.CO_NEWBIZ_LLM_MODEL = "";
for (const k of ["TAVILY_API_KEY", "BRAVE_SEARCH_API_KEY", "SERPER_API_KEY"]) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { setIndustryNameEnTranslator } = await import("../../app/web-next/lib/industry-name-en-suggest.ts");
setIndustryNameEnTranslator(async () => null);

const NOW = new Date().toISOString();
let cookie = "";
let seq = 0;

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function seedIndustry(name: string): string {
  const id = `ind-loc-${++seq}`.padEnd(26, "x");
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, name, name, NOW]);
  return id;
}

function seedAnalysis(
  industryId: string,
  status: string,
  opts: { outputLocale?: string | null; after?: string | null } = {},
): string {
  const id = `ana-loc-${++seq}`.padEnd(26, "x");
  db.run(
    `INSERT INTO market_sizing_analysis
       (id, industry_id, status, created_by, created_at, started_at, market_geography, after_analysis_id, output_locale)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      id,
      industryId,
      status,
      "s1-locale",
      NOW,
      status === "in_progress" ? NOW : null,
      "global",
      opts.after ?? null,
      opts.outputLocale === undefined ? null : opts.outputLocale,
    ],
  );
  return id;
}

const localeOf = (analysisId: string): string | null =>
  (
    db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    }
  ).output_locale;

beforeAll(async () => {
  await createUser(db, {
    userId: "s1-locale",
    role: "analyst",
    password: testPassword("s1-locale-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s1-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s1-locale", testPassword("s1-locale-12345"));
});

afterAll(async () => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  if (PREV_PROVIDER === undefined) delete process.env.CO_NEWBIZ_LLM_PROVIDER;
  else process.env.CO_NEWBIZ_LLM_PROVIDER = PREV_PROVIDER;
  if (PREV_API_KEY === undefined) delete process.env.CO_NEWBIZ_LLM_API_KEY;
  else process.env.CO_NEWBIZ_LLM_API_KEY = PREV_API_KEY;
  if (PREV_MODEL === undefined) delete process.env.CO_NEWBIZ_LLM_MODEL;
  else process.env.CO_NEWBIZ_LLM_MODEL = PREV_MODEL;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

describe("S1 output_locale capture at request time", () => {
  test("queued dependent creation persists the explicit body locale", async () => {
    const rootInd = seedIndustry("Locale root industry");
    const rootAna = seedAnalysis(rootInd, "in_progress");
    const res = await nextRequest("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: "Locale dependent industry",
        after_analysis_id: rootAna,
        linked_relation: "전방",
        market_geography: "global",
        locale: "en",
      }),
    });
    expect(res.status).toBe(202);
    const body = (await res.json()) as { data: { analysis_id: string; deferred: boolean } };
    expect(body.data.deferred).toBe(true);
    expect(localeOf(body.data.analysis_id)).toBe("en");
  });

  test("creation with no explicit locale uses the stored profile preference", async () => {
    const rootInd = seedIndustry("Locale root profile");
    const rootAna = seedAnalysis(rootInd, "in_progress");
    db.run("UPDATE app_user SET preferred_locale = 'en' WHERE user_id = 's1-locale'");
    try {
      const res = await nextRequest("/api/market-overview/analyses", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name_ko: "Locale dependent profile industry",
          after_analysis_id: rootAna,
          linked_relation: "전방",
          market_geography: "global",
        }),
      });
      expect(res.status).toBe(202);
      const body = (await res.json()) as { data: { analysis_id: string } };
      expect(localeOf(body.data.analysis_id)).toBe("en");
    } finally {
      db.run("UPDATE app_user SET preferred_locale = NULL WHERE user_id = 's1-locale'");
    }
  });

  test("rerun updates output_locale from the requester (request state, not version)", async () => {
    const ind = seedIndustry("Locale rerun industry");
    const ana = seedAnalysis(ind, "completed", { outputLocale: "ko" });
    const res = await nextRequest(`/api/market-overview/analyses/${ana}/rerun`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "accept-language": "ko" },
      body: JSON.stringify({ locale: "en" }),
    });
    expect(res.status).toBe(200);
    expect(localeOf(ana)).toBe("en");
  });

  test("rerun uses Accept-Language when no explicit locale is given", async () => {
    const ind = seedIndustry("Locale rerun header industry");
    const ana = seedAnalysis(ind, "failed", { outputLocale: "ko" });
    const res = await nextRequest(`/api/market-overview/analyses/${ana}/rerun`, {
      method: "POST",
      headers: { cookie, "accept-language": "en-US,en;q=0.9" },
    });
    expect(res.status).toBe(200);
    expect(localeOf(ana)).toBe("en");
  });
});
