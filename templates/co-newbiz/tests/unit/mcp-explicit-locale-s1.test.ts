// MCP explicit locale regression: a Korean-profile user calls S1 analysis
// creation with locale: en through both MCP transports (stdio HTTP REST
// client and in-process HTTP/OAuth port). The explicit locale is stored as
// output_locale = 'en'; omitting it keeps the stored profile preference ('ko').
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-mcp-explicit-locale-s1.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
const PREV_PROVIDER = process.env.CO_NEWBIZ_LLM_PROVIDER;
const PREV_API_KEY = process.env.CO_NEWBIZ_LLM_API_KEY;
const PREV_MODEL = process.env.CO_NEWBIZ_LLM_MODEL;
const PREV_API_BASE = process.env.CO_NEWBIZ_API_BASE_URL;
const PREV_API_TOKEN = process.env.CO_NEWBIZ_API_TOKEN;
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

const { nextFetch } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { InProcessRestPort } = await import("../../app/web-next/lib/mcp/in-process-port.ts");
const { callTool } = await import("../../mcp/co-newbiz/registry.ts");
const { dispatch } = await import("../../mcp/co-newbiz/index.ts");
const { setIndustryNameEnTranslator } = await import("../../app/web-next/lib/industry-name-en-suggest.ts");

const NOW = new Date().toISOString();
const USER = "mcp-locale-ko-profile";
const INDUSTRY_PREFIX = "mcp-locale-root";
let seq = 0;
let server: ReturnType<typeof Bun.serve>;
let apiToken = "";

setIndustryNameEnTranslator(async () => null);

function seedRoot(): string {
  const n = ++seq;
  const industryId = `ind-mcploc-${String(n).padStart(6, "0")}`;
  const analysisId = `ana-mcploc-${String(n).padStart(6, "0")}`;
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    `${INDUSTRY_PREFIX} ${n}`,
    `${INDUSTRY_PREFIX} ${n}`,
    NOW,
  ]);
  db.run(
    `INSERT INTO market_sizing_analysis
       (id, industry_id, status, current_step, methodology_version, created_by, created_at, started_at, market_geography)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [analysisId, industryId, "in_progress", 0, "1.1.0", USER, NOW, NOW, "global"],
  );
  return analysisId;
}

function bodyFor(rootAnalysisId: string) {
  const n = seq + 1;
  return {
    name_ko: `MCP locale target ${n}`,
    after_analysis_id: rootAnalysisId,
    linked_relation: "전방",
    market_geography: "global",
  };
}

const localeOf = (analysisId: string): string | null =>
  (
    db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    }
  ).output_locale;

async function createInProcess(locale?: string) {
  const principal = {
    userId: USER,
    role: "analyst",
    scopes: ["read", "write", "propose"] as const,
    mustChangePassword: false,
    tokenId: "t",
    clientId: "c",
  };
  const root = seedRoot();
  const args: Record<string, unknown> = { body: bodyFor(root) };
  if (locale) args.locale = locale;
  const res = (await callTool(
    "http",
    { port: new InProcessRestPort(principal), scopes: ["read", "write", "propose"] },
    "generate_market_sizing_draft",
    args,
  )) as { data?: { analysis_id?: string }; error?: { code?: string } | null };
  expect(res.error ?? null).toBeNull();
  const analysisId = res.data?.analysis_id ?? "";
  expect(analysisId).not.toBe("");
  return localeOf(analysisId);
}

async function createStdio(locale?: string) {
  process.env.CO_NEWBIZ_API_BASE_URL = `http://localhost:${server.port}`;
  process.env.CO_NEWBIZ_API_TOKEN = apiToken;
  const root = seedRoot();
  const args: Record<string, unknown> = { body: bodyFor(root) };
  if (locale) args.locale = locale;
  const res = (await dispatch("generate_market_sizing_draft", args)) as {
    data?: { analysis_id?: string };
    error?: { code?: string } | null;
  };
  expect(res.error ?? null).toBeNull();
  const analysisId = res.data?.analysis_id ?? "";
  expect(analysisId).not.toBe("");
  return localeOf(analysisId);
}

beforeAll(async () => {
  server = Bun.serve({ port: 0, fetch: nextFetch });
  await createUser(db, {
    userId: USER,
    role: "analyst",
    password: testPassword("mcp-locale-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: USER, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0, preferred_locale = 'ko' WHERE user_id = ?", [USER]);
  apiToken = issueApiToken(db, {
    userId: USER,
    label: "mcp-locale-test",
    scopes: ["read", "write"],
    now: NOW,
  }).token;
});

afterAll(async () => {
  server.stop(true);
  resetDb();
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  restore("CO_NEWBIZ_DB_PATH", PREV_DB);
  restore("CO_NEWBIZ_LLM_PROVIDER", PREV_PROVIDER);
  restore("CO_NEWBIZ_LLM_API_KEY", PREV_API_KEY);
  restore("CO_NEWBIZ_LLM_MODEL", PREV_MODEL);
  restore("CO_NEWBIZ_API_BASE_URL", PREV_API_BASE);
  restore("CO_NEWBIZ_API_TOKEN", PREV_API_TOKEN);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

describe("MCP explicit locale beats the Korean profile on S1 analysis creation", () => {
  test("in-process HTTP port: locale en stores en; omitted locale stores ko", async () => {
    expect(await createInProcess("en")).toBe("en");
    expect(await createInProcess()).toBe("ko");
  });

  test("stdio HTTP REST client: locale en stores en; omitted locale stores ko", async () => {
    expect(await createStdio("en")).toBe("en");
    expect(await createStdio()).toBe("ko");
  });
});
