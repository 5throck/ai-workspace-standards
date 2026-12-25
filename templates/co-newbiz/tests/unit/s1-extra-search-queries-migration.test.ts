// @version 1.0.0
/**
 * WP5a — migration 0221 (`market_sizing_analysis.extra_search_queries`) and
 * pipeline integration for Phase 3 extra_queries (design
 * 2026-12-15-s1-search-source-acquisition D-9/D-10, §7.3):
 *  - additive nullable column, existing rows unaffected, rollback SQL works;
 *  - pipeline reads stored keywords, merges them into round-1 queries with
 *    origin "extra_query" (and records that origin in failure diagnostics);
 *  - keywords remain stored on failure (retry) and clear after a successful save.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { Database } from "bun:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

// ── Part A: migration 0221 apply / rollback (scratch SQLite) ─────────────────

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const ALL = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const FILE_0221 = "0221_s1_extra_search_queries.sql";
const SQL_0221 = readFileSync(join(DIR, FILE_0221), "utf-8");
const MIGRATION_NOW = "2026-12-15T00:00:00.000Z";

const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};
const applyFile = (db: Database, f: string) => {
  const sql = readFileSync(join(DIR, f), "utf-8");
  if (sql.startsWith("-- @notransaction")) {
    runSql(db, sql);
    db.exec("PRAGMA foreign_keys = ON");
  } else {
    db.transaction(() => runSql(db, sql))();
  }
};
const rollbackSql = (sql: string): string => {
  const start = sql.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = sql.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return sql
    .slice(start, end)
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
};
const columns = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const count = (db: Database, table: string) =>
  (db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

function baseDb(beforePrefix: string): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of ALL.filter((f) => f < beforePrefix)) applyFile(db, f);
  return db;
}

function seedAnalysis(db: Database, id = "analysis-old"): void {
  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-0221','99021','산업','Industry',?)",
    [MIGRATION_NOW],
  );
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at)
		 VALUES (?,?,'completed',8,'1.1.0','test',?)`,
    [id, "ind-0221", MIGRATION_NOW],
  );
}

describe("migration 0221 extra_search_queries", () => {
  test("reversible header, nullable column, existing rows untouched, rollback drops column only", () => {
    expect(SQL_0221).toContain("-- @version 1.0.0");
    expect(SQL_0221).toContain("@reversible: true");
    expect(SQL_0221).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL_0221).toContain("-- ROLLBACK-SQL-END");
    expect(SQL_0221).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql(SQL_0221)).toContain("DROP COLUMN extra_search_queries");

    const db = baseDb(FILE_0221);
    seedAnalysis(db, "analysis-before-0221");
    const beforeRows = count(db, "market_sizing_analysis");
    runSql(db, SQL_0221);
    expect(columns(db, "market_sizing_analysis")).toContain("extra_search_queries");
    const oldRow = db
      .query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = 'analysis-before-0221'")
      .get() as { status: string; extra_search_queries: string | null };
    expect(oldRow).toEqual({ status: "completed", extra_search_queries: null });
    expect(count(db, "market_sizing_analysis")).toBe(beforeRows);

    const keywords = ["연료전지 시장", "fuel cell market"];
    expect(() =>
      db.run(
        `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, extra_search_queries)
				 VALUES ('analysis-keywords','ind-0221','pending','test',?,?)`,
        [MIGRATION_NOW, JSON.stringify(keywords)],
      ),
    ).not.toThrow();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    runSql(db, rollbackSql(SQL_0221));
    expect(columns(db, "market_sizing_analysis")).not.toContain("extra_search_queries");
    expect(count(db, "market_sizing_analysis")).toBe(beforeRows + 1);
  });
});

// ── Part B: pipeline extra_search_queries integration (temp DB) ──────────────

const ROOT = join(import.meta.dirname, "..", "..");
const TEST_DB_PATH = testDataPath("test-s1-extra-search-queries.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const ENV_KEYS = [
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "CHROME_PATH",
  "S1_SEARCH_LLM_EXPANSION_ENABLED",
  "S1_TAVILY_ADVANCED_ENABLED",
  "S1_SEARCH_MAX_ROUNDS",
] as const;
const ENV_ORIGINALS = ENV_KEYS.map((k) => [k, process.env[k]] as const);
process.env.TAVILY_API_KEY = "testkey";
process.env.WEB_SEARCH_DDG_ENABLED = "false";
delete process.env.BRAVE_SEARCH_API_KEY;
delete process.env.SERPER_API_KEY;
delete process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
delete process.env.CHROME_PATH;
delete process.env.S1_SEARCH_LLM_EXPANSION_ENABLED;
delete process.env.S1_TAVILY_ADVANCED_ENABLED;
delete process.env.S1_SEARCH_MAX_ROUNDS;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const SOURCE_URL = "https://example.com/kr-market-report";
const SOURCE_SNIPPET = "시장 규모 검증 발췌: 2026년 100B CAGR 8.0% South Korea market size";

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => true,
  completeOrFallback: (
    messages: unknown,
    _fallback: unknown,
    opts?: { maxTokens?: number; agent?: { key?: string; purpose?: string } },
  ) => {
    const text = JSON.stringify(messages);
    if (opts?.maxTokens === 400) return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    if (opts?.agent?.purpose === "S1 데이터 출처 검색 — 질의 확장") {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ queries: [] }) });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      if (text.includes("published by the primary source")) {
        return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items: [] }) });
      }
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          items: [
            {
              excerpt_index: 0,
              url: SOURCE_URL,
              source_label: "KR SIA 2026",
              size_b: 100,
              year: 2026,
              cagr: 0.08,
              source_type: "trade_association",
              market_geography_evidence: "South Korea market size",
              segment_split: [
                { label: "Construction", share_pct: 40, cagr: 0.07 },
                { label: "Mining", share_pct: 60, cagr: 0.09 },
              ],
            },
          ],
        }),
      });
    }
    if (text.includes("Analyze where this industry sits in the value chain")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          position: "midstream",
          note: "x",
          relatedIndustries: [],
          segments: [
            { code: "construction", label: "건설" },
            { code: "mining", label: "광산" },
          ],
        }),
      });
    }
    if (text.includes("Analyze the competitive structure of this market")) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ structure: "경쟁적", players: [] }) });
    }
    if (text.includes("Provide estimates from 3 source perspectives")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          sources: [
            {
              label: "KR SIA 2026",
              estimate: 100,
              year: 2026,
              cagr: 0.08,
              status: "consensus",
              source_type: "trade_association",
              market_geography_evidence: "South Korea market size",
              segment_split: [
                { label: "Construction", share_pct: 40, cagr: 0.07 },
                { label: "Mining", share_pct: 60, cagr: 0.09 },
              ],
            },
          ],
        }),
      });
    }
    if (text.includes("Estimate the weight of each region and the segment mix")) {
      const codes = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
      const regions = codes.map((code) => ({
        code,
        weight: 16,
        mix: { construction: 50, mining: 50 },
        adjustment: "충분히 구체적인 배분 근거 문장입니다",
      }));
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ regions }) });
    }
    if (text.includes("publicly reported future market forecast")) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ available: false }) });
    }
    return Promise.resolve({ source: "llm" as const, text: JSON.stringify({}) });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const pipeline = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const wr = await import("../../app/web-next/lib/web-research.ts");
const activeRuns = await import("../../app/web-next/lib/market-sizing-active-runs.ts");
import type * as wrT from "../../app/web-next/lib/web-research.ts";

const NOW = new Date().toISOString();
let searchCalls: string[] = [];
let providerEmpty = false;

function fakeProvider(): wrT.SearchProvider {
  return {
    name: "tavily",
    unavailable: () => null,
    search: async (query): Promise<wrT.ProviderOutcome> => {
      searchCalls.push(query);
      if (providerEmpty) return { sources: [], status: "empty" };
      return {
        sources: [{ title: "KR report", url: SOURCE_URL, snippet: SOURCE_SNIPPET }],
        status: "ok",
      };
    },
  };
}

let industryId = "";

beforeAll(() => {
  industryId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    `K${industryId.slice(-8)}`,
    "수소 연료전지",
    "fuel cell",
    NOW,
  ]);
});

beforeEach(() => {
  searchCalls = [];
  providerEmpty = false;
  activeRuns.clearActiveRunsForTests();
  pipeline.resetQuantSearchQueryCountForTests();
  wr.setWebResearchOverrideForTests(null);
  wr.resetWebResearchStateForTests();
  wr.setWebProvidersForTests([fakeProvider()]);
});

afterEach(() => {
  activeRuns.clearActiveRunsForTests();
  wr.setWebProvidersForTests(null);
  wr.resetWebResearchStateForTests();
});

afterAll(() => {
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  wr.setWebProvidersForTests(null);
  resetDb();
  for (const [k, v] of ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function newAnalysis(extra: string[] | null): string {
  const aid = ulid();
  db.run(
    `INSERT INTO market_sizing_analysis
       (id, industry_id, status, created_by, created_at, market_geography, extra_search_queries)
     VALUES (?,?,?,?,?,?,?)`,
    [aid, industryId, "in_progress", "test", NOW, "domestic", extra ? JSON.stringify(extra) : null],
  );
  return aid;
}

function failedFetch(url: string) {
  return Promise.resolve({
    url,
    finalUrl: url,
    status: "failed" as const,
    kind: "html" as const,
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: 0,
    reason: "inaccessible" as const,
    untrusted: true as const,
  });
}

describe("pipeline extra_search_queries (migration 0221 column)", () => {
  test("failure path merges keywords into round 1 with origin extra_query and keeps the column for retry", async () => {
    providerEmpty = true;
    const aid = newAnalysis(["연료전지 시장 전망", "fuel cell market outlook"]);
    await expect(pipeline.runSizingPipeline(db, aid, { fetch: failedFetch })).rejects.toThrow(/data_source_required/);
    expect(searchCalls).toContain("연료전지 시장 전망");
    expect(searchCalls).toContain("fuel cell market outlook");
    const failure = db
      .query(
        "SELECT detail_json FROM market_sizing_run_failure WHERE analysis_id = ? AND code = 'data_source_required' ORDER BY created_at DESC LIMIT 1",
      )
      .get(aid) as { detail_json: string } | null;
    expect(failure).not.toBeNull();
    const search = (JSON.parse(failure!.detail_json) as { search: Record<string, unknown> }).search;
    const rounds = search.rounds as Array<{ round: number; queries: Array<{ query: string; origin: string }> }>;
    const round1 = rounds.find((r) => r.round === 1);
    expect(round1).toBeDefined();
    const extraSeeds = round1!.queries.filter((q) => q.origin === "extra_query");
    expect(extraSeeds.map((q) => q.query)).toEqual(
      expect.arrayContaining(["연료전지 시장 전망", "fuel cell market outlook"]),
    );
    const row = db.query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      extra_search_queries: string | null;
    };
    expect(row.status).toBe("data_source_required");
    expect(JSON.parse(row.extra_search_queries ?? "null")).toEqual(["연료전지 시장 전망", "fuel cell market outlook"]);
  });

  test("success path uses keywords in round 1 and clears the column after saving a version", async () => {
    const aid = newAnalysis(["custom market query", "second custom query"]);
    await expect(pipeline.runSizingPipeline(db, aid, { fetch: failedFetch })).resolves.toBeUndefined();
    expect(searchCalls).toContain("custom market query");
    expect(searchCalls).toContain("second custom query");
    const versionCount = db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ?").get(aid) as {
      n: number;
    };
    expect(versionCount.n).toBeGreaterThanOrEqual(1);
    const row = db.query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      extra_search_queries: string | null;
    };
    expect(row.status).toBe("completed");
    expect(row.extra_search_queries).toBeNull();
  });

  test("legacy-style analysis without stored keywords runs unchanged (no extra_query origin)", async () => {
    providerEmpty = true;
    const aid = newAnalysis(null);
    await expect(pipeline.runSizingPipeline(db, aid, { fetch: failedFetch })).rejects.toThrow(/data_source_required/);
    const failure = db
      .query(
        "SELECT detail_json FROM market_sizing_run_failure WHERE analysis_id = ? AND code = 'data_source_required' ORDER BY created_at DESC LIMIT 1",
      )
      .get(aid) as { detail_json: string } | null;
    const search = (JSON.parse(failure!.detail_json) as { search: Record<string, unknown> }).search;
    const rounds = search.rounds as Array<{ round: number; queries: Array<{ origin: string }> }>;
    expect(rounds.flatMap((r) => r.queries).some((q) => q.origin === "extra_query")).toBe(false);
  });
});
