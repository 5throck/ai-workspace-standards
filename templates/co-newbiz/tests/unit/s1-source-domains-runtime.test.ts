// @version 1.0.0
/**
 * Runtime registry wiring: search-assist keyword research loads the active
 * DB-backed source-domain registry (with JSON fallback on a bare DB), so a
 * deactivated seed domain stops being hinted and an admin-added domain is
 * hinted without a server restart.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  resetSearchAssistRateLimitForTests,
  resetSearchAssistStateForTests,
  runSearchAssist,
  setSearchAssistDepsForTests,
} from "../../app/web-next/lib/s1-search-assist.ts";
import {
  createSourceDomain,
  invalidateSourceDomainRegistryCache,
  updateSourceDomain,
} from "../../app/web-next/lib/s1-source-domains-store.ts";

const NOW = "2026-12-16T00:00:00.000Z";
const MIGRATION_SQL = readFileSync(
  join(import.meta.dirname, "..", "..", "db", "migrations", "0223_s1_source_domains.sql"),
  "utf-8",
);

function makeDb(opts: { withRegistryTable: boolean }): Database {
  const db = new Database(":memory:");
  db.run("CREATE TABLE md_industry (id TEXT PRIMARY KEY, name_ko TEXT, name_en TEXT, ksic_code TEXT)");
  db.run(
    "CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY, industry_id TEXT, market_geography TEXT, country_iso TEXT)",
  );
  db.run("CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT)");
  db.run(
    "INSERT INTO md_industry (id, name_ko, name_en, ksic_code) VALUES ('ind-1','수소 연료전지','fuel cell','311')",
  );
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, market_geography, country_iso) VALUES ('an-dom','ind-1','domestic',NULL)",
  );
  if (opts.withRegistryTable) {
    for (const statement of splitSqlStatements(MIGRATION_SQL)) db.run(statement);
  }
  return db;
}

interface CapturedOpts {
  domainHints?: string[];
  registryFallback?: { domains: string[]; baseQuery?: string };
}

function stubResearch(captured: CapturedOpts[]) {
  setSearchAssistDepsForTests({
    research: async (_queries, _limit, opts) => {
      captured.push({
        ...(opts.domainHints ? { domainHints: opts.domainHints } : {}),
        ...(opts.registryFallback ? { registryFallback: opts.registryFallback } : {}),
      });
      return {
        sources: [],
        quotaExceeded: false,
        providers: [{ name: "tavily", status: "empty", resultCount: 0 }],
        queryDiags: [],
      };
    },
  });
}

afterEach(() => {
  setSearchAssistDepsForTests(null);
  resetSearchAssistStateForTests();
  invalidateSourceDomainRegistryCache();
});

describe("search-assist uses the DB-backed source-domain registry", () => {
  test("deactivated seed domain stops being hinted and an added admin domain is hinted", async () => {
    const db = makeDb({ withRegistryTable: true });
    const captured: CapturedOpts[] = [];
    stubResearch(captured);

    // Baseline: shipped kdi seed is hinted.
    const before = await runSearchAssist(db, {
      analysisId: "an-dom",
      userId: "runtime-user-1",
      body: { mode: "keywords", keywords: ["fuel cell"] },
    });
    expect(before.status).toBe(200);
    expect(captured[0]?.domainHints).toContain("kdi.re.kr");

    // Admin deactivates kdi and adds a new domestic research domain.
    updateSourceDomain(db, "kdi", { active: false }, "admin-1", { now: NOW });
    createSourceDomain(
      db,
      {
        id: "acme-research",
        name_ko: "애크미 리서치",
        name_en: "Acme Research",
        domains: ["acme-research.com"],
        category: "research_institute",
        markets: ["domestic"],
        priority: 1,
        active: true,
      },
      "admin-1",
      { now: NOW },
    );

    const after = await runSearchAssist(db, {
      analysisId: "an-dom",
      userId: "runtime-user-2",
      body: { mode: "keywords", keywords: ["fuel cell"] },
    });
    expect(after.status).toBe(200);
    const second = captured[1];
    expect(second?.domainHints).toBeDefined();
    expect(second?.domainHints).not.toContain("kdi.re.kr");
    expect(second?.domainHints).toContain("acme-research.com");
    expect(second?.registryFallback?.domains).not.toContain("kdi.re.kr");
    expect(second?.registryFallback?.domains).toContain("acme-research.com");
    db.close();
  });

  test("bare DB without the registry table falls back to the shipped JSON registry", async () => {
    const db = makeDb({ withRegistryTable: false });
    const captured: CapturedOpts[] = [];
    stubResearch(captured);
    const res = await runSearchAssist(db, {
      analysisId: "an-dom",
      userId: "runtime-user-bare",
      body: { mode: "keywords", keywords: ["fuel cell"] },
    });
    expect(res.status).toBe(200);
    expect(captured[0]?.domainHints).toContain("kdi.re.kr");
    expect(captured[0]?.registryFallback?.domains.length).toBeGreaterThan(0);
    resetSearchAssistRateLimitForTests();
    db.close();
  });
});
