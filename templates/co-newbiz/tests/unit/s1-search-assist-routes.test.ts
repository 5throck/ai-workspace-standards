// @version 1.0.0
/**
 * WP5a — S1 search-assist route + rerun extra_queries tests (design
 * 2026-12-15-s1-search-source-acquisition D-9/D-10, §7.3):
 *  - auth required, viewer 403 (write), unknown analysis 404;
 *  - URL/keywords validation 400/422, SSRF-blocked 422;
 *  - response envelope {candidates, reference_prefill, quotes, warnings};
 *  - exactly one audit summary row, no raw URL/keywords, no DB writes except audit;
 *  - rate limit 429;
 *  - rerun extra_queries validation (max 3 / <=120 / control strip / dedupe),
 *    persistence into market_sizing_analysis.extra_search_queries, summary-only audit.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-search-assist-routes.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const LLM_ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
] as const;
const LLM_ENV_ORIGINALS = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
for (const k of LLM_ENV_KEYS) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { clearActiveRunsForTests } = await import("../../app/web-next/lib/market-sizing-active-runs.ts");
const { resetSearchAssistStateForTests, setSearchAssistDepsForTests } = await import(
  "../../app/web-next/lib/s1-search-assist.ts"
);

const NOW = new Date().toISOString();
const QUOTE =
  "The domestic fuel cell market was valued at 12.5 billion USD in 2026 and is expected to grow 7% annually.";
let analystCookie = "";
let viewerCookie = "";
let currentAnalysisId = "";

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  for (const [userId, role] of [
    ["s1asst", "analyst"],
    ["s1asstv", "viewer"],
  ] as const) {
    await createUser(db, { userId, role, password: testPassword("s1-asst-123456"), createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await login("s1asst", testPassword("s1-asst-123456"));
  viewerCookie = await login("s1asstv", testPassword("s1-asst-123456"));
});

function newAnalysis(geography: "domestic" | "global"): string {
  const id = ulid();
  const ind = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    ind,
    `K${ind.slice(-8)}`,
    "수소 연료전지",
    "fuel cell",
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography) VALUES (?,?,?,?,?,?)",
    [id, ind, "data_source_required", "test", NOW, geography],
  );
  return id;
}

afterEach(() => {
  resetSearchAssistStateForTests();
  clearActiveRunsForTests();
});

afterAll(() => {
  resetSearchAssistStateForTests();
  clearActiveRunsForTests();
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function post(path: string, body: unknown, cookie: string | null = analystCookie) {
  return nextRequest(path, {
    method: "POST",
    headers: cookie ? { cookie } : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const jsonOf = async (res: Response) =>
  (await res
    .clone()
    .json()
    .catch(() => ({}))) as {
    data?: any;
    meta?: any;
    error?: { code?: string; message?: string; details?: any };
  };

const assistAudits = (id: string) =>
  db
    .query(
      "SELECT actor_user_id AS actor, action, target FROM audit_log WHERE action = 'market_sizing_analysis.search_assist' AND target LIKE ?",
    )
    .all(`${id}%`) as Array<{ actor: string; action: string; target: string }>;

const countRows = (sql: string): number => (db.query(sql).get() as { n: number }).n;

describe("POST /analyses/[id]/search-assist", () => {
  beforeEach(() => {
    resetSearchAssistStateForTests();
    currentAnalysisId = newAnalysis("domestic");
  });

  test("requires authentication (401) and analyst+ write role (viewer 403)", async () => {
    const noAuth = await post(
      `/api/market-overview/analyses/${currentAnalysisId}/search-assist`,
      { mode: "keywords", keywords: ["fuel cell"] },
      null,
    );
    expect(noAuth.status).toBe(401);
    const viewer = await post(
      `/api/market-overview/analyses/${currentAnalysisId}/search-assist`,
      { mode: "keywords", keywords: ["fuel cell"] },
      viewerCookie,
    );
    expect(viewer.status).toBe(403);
    const body = await jsonOf(viewer);
    expect(body.error?.code).toBe("role_required");
  });

  test("unknown analysis returns 404", async () => {
    setSearchAssistDepsForTests({ fetch: async (url) => okFetch(url, QUOTE) });
    const res = await post("/api/market-overview/analyses/no-such-analysis/search-assist", {
      mode: "url",
      url: "https://example.com/report",
    });
    expect(res.status).toBe(404);
  });

  test("validates request mode/url/keywords (400/422) without audit", async () => {
    const badBody = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, { mode: "other" });
    expect(badBody.status).toBe(400);
    const badUrl = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "url",
      url: "ftp://example.com/x",
    });
    expect(badUrl.status).toBe(400);
    const badKeywords = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "keywords",
      keywords: ["a", "b", "c", "d"],
    });
    expect(badKeywords.status).toBe(422);
    expect(assistAudits(currentAnalysisId)).toHaveLength(0);
  });

  test("SSRF-blocked URL returns 422 envelope", async () => {
    setSearchAssistDepsForTests({
      fetch: async (url) => ({
        url,
        finalUrl: url,
        status: "failed",
        kind: "html",
        text: "",
        tablesText: "",
        links: [],
        fetchedAt: NOW,
        charCount: 0,
        reason: "ssrf_blocked",
        untrusted: true,
      }),
    });
    const res = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "url",
      url: "https://169.254.169.254/latest/meta-data",
    });
    expect(res.status).toBe(422);
    const body = await jsonOf(res);
    expect(body.error?.code).toBe("ssrf_blocked");
    expect(body.data).toBeNull();
  });

  test("URL mode returns candidates/prefill/quotes/warnings and writes only one summary audit", async () => {
    setSearchAssistDepsForTests({
      fetch: async (url) => okFetch(url, `${QUOTE} Published by Example Research.`),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.com/report?token=secret#frag",
            quote: QUOTE,
            size_b: 12.5,
            year: 2026,
            cagr: 0.07,
            market_geography: "domestic",
            market_geography_evidence: "domestic fuel cell market",
            publisher: "Example Research",
            published_at: "2026-11-01",
          },
        ],
      }),
    });
    const beforeRefs = countRows("SELECT COUNT(*) AS n FROM market_external_reference");
    const beforeVersions = countRows("SELECT COUNT(*) AS n FROM market_sizing_version");
    const beforeStatus = (
      db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(currentAnalysisId) as { status: string }
    ).status;

    const res = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "url",
      url: "https://example.com/report?token=secret#frag",
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.error).toBeNull();
    expect(Object.keys(body.data).sort()).toEqual(["candidates", "quotes", "reference_prefill", "warnings"]);
    expect(body.data.candidates[0]).toMatchObject({
      url: "https://example.com/report?token=secret#frag",
      quoteVerified: true,
    });
    expect(body.data.reference_prefill).toMatchObject({
      source_url: "https://example.com/report?token=secret#frag",
      market_geography: "domestic",
      base_size_b: 12.5,
      base_year: 2026,
      external_cagr_pct: 7,
    });
    expect(body.data.quotes).toHaveLength(1);
    expect(Array.isArray(body.data.warnings)).toBe(true);

    // No DB writes other than the audit row; analysis status/versions unchanged.
    expect(countRows("SELECT COUNT(*) AS n FROM market_external_reference")).toBe(beforeRefs);
    expect(countRows("SELECT COUNT(*) AS n FROM market_sizing_version")).toBe(beforeVersions);
    expect(
      (db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(currentAnalysisId) as { status: string })
        .status,
    ).toBe(beforeStatus);
    const audits = assistAudits(currentAnalysisId);
    expect(audits).toHaveLength(1);
    expect(audits[0].actor).toBe("s1asst");
    expect(audits[0].action).toBe("market_sizing_analysis.search_assist");
    expect(audits[0].target).not.toContain("token=secret");
    expect(audits[0].target).not.toContain("example.com");
    expect(audits[0].target).toContain("#search-assist:url:n1:");
  });

  test("keywords mode returns candidates and audits only keyword count/hash (no raw keywords)", async () => {
    setSearchAssistDepsForTests({
      research: async () => ({
        sources: [{ title: "Report", url: "https://example.org/report", snippet: QUOTE.slice(0, 100) }],
        quotaExceeded: false,
        providers: [{ name: "tavily", status: "ok", resultCount: 1 }],
        queryDiags: [],
      }),
      fetch: async (url) => okFetch(url, `${QUOTE} Additional context.`),
      askExtract: async () => ({
        items: [
          {
            excerpt_index: 0,
            url: "https://example.org/report",
            quote: QUOTE,
            size_b: 12.5,
            year: 2026,
            market_geography: "domestic",
          },
        ],
      }),
    });
    const res = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "keywords",
      keywords: ["  sensitive\u0000keyword  ", "second query"],
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.data.candidates).toHaveLength(1);
    expect(body.data.reference_prefill.base_size_b).toBe(12.5);
    const audits = assistAudits(currentAnalysisId);
    expect(audits).toHaveLength(1);
    expect(audits[0].target).not.toContain("sensitive");
    expect(audits[0].target).not.toContain("second query");
    expect(audits[0].target).toContain("#search-assist:keywords:n2:");
  });

  test("rate limit returns 429 after 10 requests from one user", async () => {
    setSearchAssistDepsForTests({
      fetch: async (url) => ({
        url,
        finalUrl: url,
        status: "failed",
        kind: "html",
        text: "",
        tablesText: "",
        links: [],
        fetchedAt: NOW,
        charCount: 0,
        reason: "inaccessible",
        untrusted: true,
      }),
    });
    for (let i = 0; i < 10; i++) {
      const res = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
        mode: "url",
        url: `https://example.com/r${i}`,
      });
      expect(res.status).toBe(200);
    }
    const blocked = await post(`/api/market-overview/analyses/${currentAnalysisId}/search-assist`, {
      mode: "url",
      url: "https://example.com/r11",
    });
    expect(blocked.status).toBe(429);
    const body = await jsonOf(blocked);
    expect(body.error?.code).toBe("rate_limited");
  });
});

function okFetch(url: string, text: string) {
  return {
    url,
    finalUrl: url,
    status: "ok" as const,
    httpStatus: 200,
    kind: "html" as const,
    title: "Fuel cell market report",
    text,
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: text.length,
    untrusted: true as const,
  };
}

describe("POST /analyses/[id]/rerun extra_queries", () => {
  test("validates extra_queries shape (max 3, <=120 chars, control chars, dedupe) -> 400", async () => {
    const aid = newAnalysis("domestic");
    for (const extra_queries of [["a", "b", "c", "d"], ["x".repeat(121)], "not-array", [123], ["<<<bad>>>"]]) {
      const res = await post(`/api/market-overview/analyses/${aid}/rerun`, { extra_queries });
      expect(res.status).toBe(400);
      const body = await jsonOf(res);
      expect(body.error?.code).toBe("invalid_extra_queries");
    }
    const row = db.query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      extra_search_queries: string | null;
    };
    expect(row).toEqual({ status: "data_source_required", extra_search_queries: null });
    const rerunAudits = db
      .query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.rerun' AND target = ?")
      .get(aid) as { n: number };
    expect(rerunAudits.n).toBe(0);
  });

  test("persists stripped/deduped extra_queries as JSON and audits a count+hash summary only", async () => {
    const aid = newAnalysis("domestic");
    const res = await post(`/api/market-overview/analyses/${aid}/rerun`, {
      extra_queries: ["  수소\u0000연료전지  시장  ", "수소 연료전지 시장", "fuel cell market"],
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.meta.rerun).toBe(true);
    expect(body.data.analysis_id).toBe(aid);
    const row = db.query("SELECT status, extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      extra_search_queries: string | null;
    };
    expect(row.status).toBe("in_progress");
    expect(JSON.parse(row.extra_search_queries ?? "null")).toEqual(["수소 연료전지 시장", "fuel cell market"]);
    const audits = db
      .query(
        "SELECT target, actor_user_id AS actor FROM audit_log WHERE action = 'market_sizing_analysis.extra_queries' AND target LIKE ?",
      )
      .all(`${aid}%`) as Array<{ target: string; actor: string }>;
    expect(audits).toHaveLength(1);
    expect(audits[0].actor).toBe("s1asst");
    expect(audits[0].target).toContain("#extra_queries:n2:");
    expect(audits[0].target).not.toContain("수소");
    expect(audits[0].target).not.toContain("fuel cell");
    // existing rerun audit row is preserved
    const rerunCount = db
      .query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.rerun' AND target = ?")
      .get(aid) as { n: number };
    expect(rerunCount.n).toBe(1);
    // wait for background pipeline failure (LLM unconfigured) to settle; keywords stay for retry.
    await new Promise((r) => setTimeout(r, 50));
    const after = db.query("SELECT extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      extra_search_queries: string | null;
    };
    expect(JSON.parse(after.extra_search_queries ?? "null")).toEqual(["수소 연료전지 시장", "fuel cell market"]);
  });

  test("omitting extra_queries preserves existing stored value; [] clears it", async () => {
    const aid = newAnalysis("domestic");
    db.run("UPDATE market_sizing_analysis SET extra_search_queries = ? WHERE id = ?", [
      JSON.stringify(["stored keyword"]),
      aid,
    ]);
    const res = await post(`/api/market-overview/analyses/${aid}/rerun`, {});
    expect(res.status).toBe(200);
    const row = db.query("SELECT extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      extra_search_queries: string | null;
    };
    expect(JSON.parse(row.extra_search_queries ?? "null")).toEqual(["stored keyword"]);

    const aid2 = newAnalysis("domestic");
    db.run("UPDATE market_sizing_analysis SET extra_search_queries = ? WHERE id = ?", [
      JSON.stringify(["to clear"]),
      aid2,
    ]);
    const res2 = await post(`/api/market-overview/analyses/${aid2}/rerun`, { extra_queries: [] });
    expect(res2.status).toBe(200);
    const row2 = db.query("SELECT extra_search_queries FROM market_sizing_analysis WHERE id = ?").get(aid2) as {
      extra_search_queries: string | null;
    };
    expect(row2.extra_search_queries).toBeNull();
  });

  test("viewer cannot set extra_queries on rerun (403 preserved)", async () => {
    const aid = newAnalysis("domestic");
    const res = await post(`/api/market-overview/analyses/${aid}/rerun`, { extra_queries: ["kw"] }, viewerCookie);
    expect(res.status).toBe(403);
  });
});

describe("TC8139 publisher series pilot", () => {
  const origin = "https://www.marketsandmarkets.com";
  const root = `${origin}/Market-Reports/operational-technology-ot-security-market-18524133.html`;
  const geography = `${origin}/Market-Reports/geography/operational-technology-ot-security-market`;
  const publicOverview =
    "Canada OT Security Market was valued at USD 1532.4 million in 2026. Forecast horizon: 2026–2031.";
  const canadaTable =
    "Segment | 2026 | 2027 | 2028 | 2029 | 2030 | 2031\nTotal | 2182.4 | 2521.0 | 2938.4 | 3426.0 | 3986.9 | 4658.0";

  test("reads publisher-linked country evidence and keeps competing native figures without analysis writes", async () => {
    const analysisId = newAnalysis("global");
    const path = `/api/market-overview/analyses/${analysisId}/search-assist/publisher-series`;
    const savedAnalysis = db.query("SELECT * FROM market_sizing_analysis WHERE id = ?").get(analysisId);
    const versionCount = countRows("SELECT COUNT(*) AS n FROM market_sizing_version");
    const refsCount = countRows("SELECT COUNT(*) AS n FROM market_external_reference");
    const fetched: string[] = [];
    setSearchAssistDepsForTests({
      fetch: async (url, options) => {
        expect(options?.respectRobots).toBe(true);
        fetched.push(url);
        const source = {
          ...okFetch(url, "Operational technology security market forecast horizon: 2026–2031."),
          title: "Operational Technology (OT) Security Market Report",
        };
        const slug = new URL(url).pathname.split("/").at(-1)?.toLowerCase();
        if (url === root) {
          return {
            ...source,
            text: "World Operational Technology (OT) Security Market 2026–2031. USD 27.39 billion in 2026.",
            links: [
              { href: `${geography}/Thailand`, text: "Thailand" },
              { href: `${geography}/thailand`, text: "Thailand alias" },
              {
                href: `${origin}/Market-Reports/middle-east-ot-security-market-9688084.html`,
                text: "Different edition",
              },
              {
                href: "https://other.example/Market-Reports/operational-technology-ot-security-market-18524133.html",
                text: "External",
              },
            ],
          };
        }
        if (slug === "canada") return { ...source, text: publicOverview, tablesText: canadaTable };
        if (slug === "india") return { ...source, finalUrl: `${geography}/China` };
        if (slug === "france")
          return { ...source, text: "Forecast horizon: 2025–2030. Related releases 2026 and 2031." };
        if (slug === "south-africa")
          return { ...source, status: "failed" as const, reason: "robots_disallowed" as const };
        if (slug === "thailand")
          return { ...source, text: "Thailand OT Security Market 2026–2031. USD 438 million in 2026." };
        return source;
      },
    });
    expect((await post(path, { url: root }, viewerCookie)).status).toBe(403);
    expect((await post(path, { url: `${origin}/Market-Reports/unrelated.html` })).status).toBe(422);
    const res = await post(path, { url: root });
    expect(res.status).toBe(200);
    const data = (await jsonOf(res)).data;
    expect(data.reference_prefill).toEqual({});
    expect(data.publisher_series.status).toBe("partial");
    expect(
      data.publisher_series.pages.find((page: { url: string }) => page.url === `${geography}/Canada`),
    ).toMatchObject({
      status: "evidence_found",
      overview_excerpts: [expect.stringContaining("1532.4")],
      tables: [expect.objectContaining({ rows: [expect.stringContaining("2182.4")] })],
    });
    expect(data.publisher_series.pages.find((page: { url: string }) => page.url === `${geography}/India`)?.status).toBe(
      "edition_unconfirmed",
    );
    expect(
      data.publisher_series.pages.find((page: { url: string }) => page.url === `${geography}/France`)?.status,
    ).toBe("edition_unconfirmed");
    expect(
      data.publisher_series.pages.find((page: { url: string }) => page.url === `${geography}/South-Africa`)?.status,
    ).toBe("unavailable");
    expect(fetched.filter((url) => url.toLowerCase().endsWith("/thailand"))).toHaveLength(1);
    expect(fetched.every((url) => url === root || url.startsWith(`${geography}/`))).toBe(true);
    expect(db.query("SELECT * FROM market_sizing_analysis WHERE id = ?").get(analysisId)).toEqual(savedAnalysis);
    expect(countRows("SELECT COUNT(*) AS n FROM market_sizing_version")).toBe(versionCount);
    expect(countRows("SELECT COUNT(*) AS n FROM market_external_reference")).toBe(refsCount);
    expect(assistAudits(analysisId)).toHaveLength(1);
    expect(assistAudits(analysisId)[0].target).not.toContain(root);
  });
});

test("publisher evidence draft requires human approval of the exact model and preserves active reference and older version", async () => {
  const analysisId = newAnalysis("global");
  const id = ulid();
  const root =
    "https://www.marketsandmarkets.com/Market-Reports/operational-technology-ot-security-market-18524133.html";
  const endpoint = `/api/market-overview/analyses/${analysisId}/search-assist/publisher-series`;
  const seed = `/api/market-overview/analyses/${analysisId}/seed`;
  const basePayload = JSON.stringify({
    matrix: {
      industryLabel: "OT security",
      provenance: "llm-estimate",
      marketGeography: "global",
      regions: [{ code: "worldwide", label: "World", weight: 100, mix: { generation: 55, other: 45 } }],
      segments: [
        { code: "generation", label: "Generation" },
        { code: "other", label: "Other" },
      ],
      anchor: { total: 10, sources: [] },
      baseline2026: { worldwide: { generation: 5.5, other: 4.5 } },
      cagrBase: { worldwide: { generation: 0.1, other: 0.1 } },
      chainGrade: { grade: "A", statisticalHops: 0, hops: [] },
      chainDirection: { position: "mid", relatedIndustries: [] },
      qualitative: { opportunityFactors: [], riskFactors: [] },
      consistency: { bottomUpCagr: 10, topDownCagr: 10, tolerance: "Test fixture" },
      limitations: [],
      crossValidation: [],
    },
  });
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [id, analysisId, 20, basePayload, "s1asst", NOW],
  );
  const { appendExternalReference, resolveExternalReference } = await import(
    "../../app/web-next/lib/market-calibration.ts"
  );
  const { industry_id } = db.query("SELECT industry_id FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
    industry_id: string;
  };
  const active = appendExternalReference(db, {
    industry_id,
    source_label: "Existing active reference",
    target_year: 2031,
    external_cagr_pct: 10,
    captured_from: "user",
    created_by: "s1asst",
    market_geography: "global",
  });

  setSearchAssistDepsForTests({
    fetch: async (url) => ({
      ...okFetch(url, "World OT security market was valued at USD 10 billion in 2026, forecast horizon 2026–2031."),
      title: "Operational Technology (OT) Security Market",
    }),
  });
  const first = await jsonOf(await post(endpoint, { url: root }));
  const second = await jsonOf(await post(endpoint, { url: root }));
  const runId = first.data.run.id;
  expect(second.data.run.id).toBe(runId);
  const review = `${endpoint}/${runId}/review`;
  const latest = await jsonOf(await nextRequest(`${endpoint}?run_id=${runId}`, { headers: { cookie: analystCookie } }));
  expect(latest.data.run.base_version_no).toBe(20);
  expect(latest.data.drafts).toEqual([]);
  const model = {
    base_version_no: 20,
    publisher_evidence_run_id: runId,
    anchor_source_key: "world",
    global_cagr: 0.1,
    sources: [
      {
        key: "world",
        label: "Publisher",
        url: root,
        disposition: "adopted",
        scope: "Global OT security",
        reason: "Source verified",
        estimate_usd_b: 10,
        estimate_year: 2026,
      },
    ],
    segments: [
      { code: "generation", label: "Generation", share_pct: 55, forecast_cagr: 0.1 },
      { code: "other", label: "Other", share_pct: 45, forecast_cagr: 0.1 },
    ],
    regions: [
      {
        code: "north",
        label: "North",
        allocation: "fixed",
        scope_countries: ["US", "CA"],
        base_terms: [{ source_key: "world", year: 2026, usd_b: 4, operation: "add" }],
        forecast_terms: [{ source_key: "world", year: 2031, usd_b: 4 * 1.1 ** 5, operation: "add" }],
        forecast_year: 2031,
        rationale: "Published North subtotal",
      },
      {
        code: "rest",
        label: "Unallocated",
        allocation: "relative",
        residual: true,
        base_terms: [{ source_key: "world", year: 2026, usd_b: 6, operation: "add" }],
        forecast_terms: [{ source_key: "world", year: 2031, usd_b: 6 * 1.1 ** 5, operation: "add" }],
        forecast_year: 2031,
        rationale: "Source complement",
      },
    ],
  };
  expect((await jsonOf(await post(seed, { sourced_regional_model: model }))).error?.code).toBe(
    "publisher_evidence_review_required",
  );

  const draft = await jsonOf(await post(review, { sourced_regional_model: model }));
  expect(draft.error).toBeNull();
  expect(draft.data.draft.preview.baseline_usd_b).toBe(10);
  expect(draft.data.draft.preview.reconciliation.world.base_usd_b).toBe(10);
  expect(draft.data.draft.preview.reconciliation.regions.matched).toBe(true);
  expect(draft.data.draft.preview.reconciliation.segments.matched).toBe(true);
  expect(draft.data.draft.decision).toBeNull();
  const draftRetry = await jsonOf(await post(review, { sourced_regional_model: model }));
  expect(draftRetry.data.draft.id).toBe(draft.data.draft.id);

  const decision = {
    draft_id: draft.data.draft.id,
    model_digest: draft.data.draft.model_digest,
    decision: "approved",
    reason: "Reviewed the linked evidence and regional scope limitations.",
    acknowledge_evidence_limits: true,
  };
  const patch = (value: object) =>
    nextRequest(review, {
      method: "PATCH",
      headers: { cookie: analystCookie },
      body: JSON.stringify(value),
    });
  const { isHumanOnly } = await import("../../app/web-next/lib/mcp/in-process-port.ts");
  expect(isHumanOnly("PATCH", review, {})).toBe(true);
  expect((await jsonOf(await patch({ ...decision, model_digest: "0".repeat(64) }))).error?.code).toBe(
    "review_digest_mismatch",
  );
  expect((await jsonOf(await patch(decision))).data.draft.decision).toBe("approved");

  const changed = { ...model, global_cagr: 0.12 };
  expect((await jsonOf(await post(seed, { sourced_regional_model: changed }))).error?.code).toBe(
    "publisher_evidence_review_required",
  );
  const published = await jsonOf(await post(seed, { sourced_regional_model: model }));
  expect(published.data.version_no).toBe(21);
  expect(published.data.reconciliation.normalization_year).toBe(2030);
  expect(published.data.reconciliation.world.forecast_usd_b).toBeCloseTo(10 * 1.1 ** 4, 8);
  expect((await jsonOf(await post(seed, { sourced_regional_model: model }))).error?.code).toBe("stale_base_version");
  expect(db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(id)).toEqual({ payload: basePayload });
  const saved = db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(published.data.version_id) as {
    payload: string;
  };
  expect(JSON.parse(saved.payload).matrix.publisherEvidenceReview.run_id).toBe(runId);
  expect(resolveExternalReference(db, industry_id)).toEqual(active);
});
