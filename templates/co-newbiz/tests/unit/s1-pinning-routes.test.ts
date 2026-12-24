// @version 1.0.0
/**
 * S1 market scope endpoints + pinning routes + failure store + waivers
 * (design §7.1/§7.3/§8.2/§8.3/§10.1/§10.3, D-8, D-17–D-20, R-10/R-11/R-13/R-14/R-15).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-pinning-routes.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const LLM_ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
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
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { resolveAnalysisGeography } = await import("../../app/web-next/lib/market-geography.ts");
const { findActiveWaiver, createWaiver } = await import("../../app/web-next/lib/market-waiver.ts");
const { LEGACY_REFERENCE_FAILURE_CODE } = await import("../../app/web-next/lib/market-pinning.ts");

const NOW = new Date().toISOString();
let cookie = "";
let viewerCookie = "";
let bearer = "";
let industryId = "";

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  for (const [userId, role, pw] of [
    ["s1ana", "analyst", testPassword("s1-ana-123456")],
    ["s1vic", "viewer", testPassword("s1-vic-123456")],
  ] as const) {
    await createUser(db, { userId, role, password: pw, createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s1ana", testPassword("s1-ana-123456"));
  viewerCookie = await login("s1vic", testPassword("s1-vic-123456"));
  bearer = issueApiToken(db, { userId: "s1ana", scopes: ["read", "write"], label: "test", now: NOW }).token;
  industryId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99801",
    "S1 핀닝 테스트 산업",
    "s1 pinning test",
    NOW,
  ]);
});

afterAll(() => {
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, method: string, body?: unknown, asCookie = cookie) =>
  nextRequest(path, {
    method,
    headers: { cookie: asCookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const jsonOf = async (res: Response) =>
  (await res
    .clone()
    .json()
    .catch(() => ({}))) as {
    data?: any;
    meta?: any;
    error?: { code?: string; details?: any; message?: string };
  };

function newAnalysis(marketGeography?: string): string {
  const aid = ulid();
  if (marketGeography === undefined) {
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      aid,
      industryId,
      "completed",
      "test",
      NOW,
    ]);
  } else {
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography) VALUES (?,?,?,?,?,?)",
      [aid, industryId, "completed", "test", NOW, marketGeography],
    );
  }
  return aid;
}

function extraIndustry(label: string): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, label, label, NOW]);
  return id;
}

function newAnalysisState(
  marketGeography: string | null,
  status: string,
  rerunInProgress = 0,
  indId = industryId,
): string {
  const aid = ulid();
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, rerun_in_progress)
     VALUES (?,?,?,?,?,?,?)`,
    [aid, indId, status, "test", NOW, marketGeography, rerunInProgress],
  );
  return aid;
}

function insertLegacyReference(
  indId: string,
  over: { id?: string; label?: string; targetYear?: number; cagr?: number; size?: number | null } = {},
): { id: string; label: string } {
  const id = over.id ?? `mer-legacy-${ulid()}`;
  const label = over.label ?? "DataM Intelligence";
  db.run(
    `INSERT INTO market_external_reference
       (id, industry_id, version_no, source_label, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, market_geography, base_year, base_size_b)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      indId,
      1,
      label,
      over.targetYear ?? 2035,
      over.cagr ?? 11.0,
      over.size === undefined ? 14.73 : over.size,
      "user",
      "test",
      NOW,
      null,
      null,
      null,
    ],
  );
  return { id, label };
}

type AnalysisSnapshot = {
  status: string;
  rerun_in_progress: number;
  error_message: string | null;
  started_at: string | null;
  current_step: number | null;
  market_geography: string | null;
};
const analysisSnapshot = (aid: string): AnalysisSnapshot =>
  db
    .query(
      "SELECT status, rerun_in_progress, error_message, started_at, current_step, market_geography FROM market_sizing_analysis WHERE id = ?",
    )
    .get(aid) as AnalysisSnapshot;

const pinnedMatrix = (over: Record<string, unknown> = {}): Record<string, any> => ({
  industryLabel: "핀닝 테스트",
  provenance: "llm-estimate",
  marketGeography: "global",
  primarySource: {
    label: "SIA 2026",
    url: "https://example.com/sia-2026",
    origin: "pool",
    raw: { sizeB: 2.2, year: 2026, cagr: 0.08 },
    toAnchor2026: { anchorTotal: 2.2, method: "same_year", factor: 1 },
    rankKeys: {
      recordedReference: 1,
      consensusTier: 0,
      periodDistance: 0,
      definitionFit: 0,
      publicationTier: 1,
      identityOrder: 0,
    },
    definitionFitMethod: "peer_median_dedup_2026_expressible",
  },
  sourcePinning: {
    state: "pinned",
    selected: { label: "SIA 2026", url: null, origin: "pool" },
    skipped: [],
    regionAxis: { source: "primary", taxonomy: "legacy_6", taxonomyVersion: "1.0.0" },
    segmentAxis: { source: "primary", taxonomy: "segment_taxonomy", taxonomyVersion: "1.0.0" },
    segmentSource: null,
    coherence: {
      status: "pass",
      checkYear: 2030,
      primaryCagr: 0.08,
      primarySizeAtY: 2.2 * 1.08 ** 4,
      gComp: 0.08,
      projectionOrigin: "primary",
      compositionOrigin: "primary",
    },
    waiver: null,
    waived: false,
    countryCapture: {
      status: "not_applicable",
      capturedRows: 0,
      mappedLabels: 0,
      unresolvedLabels: 0,
      reconciliation: "not_applicable",
    },
    asOf: NOW,
  },
  sectionScopes: { competitive: "global", demandPipeline: "global", regulatoryComparison: "global" },
  segments: [{ code: "seg_a", label: "세그먼트A" }],
  anchor: { sources: [], total: 2.2 },
  regions: [{ code: "north_america", label: "북미", weight: 100, mix: { seg_a: 100 }, adjustment: "single" }],
  baseline2026: { north_america: { seg_a: 2.2 } },
  cagrBase: { north_america: { seg_a: 0.08 } },
  chainGrade: { grade: "C", statisticalHops: 0, note: "x" },
  chainDirection: { position: "midstream", note: "x", relatedIndustries: [] },
  qualitative: { opportunityFactors: ["a"], riskFactors: ["b"] },
  competitive: { scope: "global", structure: "x", players: [] },
  demandPipeline: [],
  regulatoryComparison: [],
  consistency: { bottomUpCagr: 8, topDownCagr: 8, tolerance: "x" },
  crossValidation: [],
  limitations: [],
  ...over,
});

const seed = (aid: string, matrix: Record<string, unknown>) =>
  call(`/api/market-overview/analyses/${aid}/seed`, "POST", matrix);

const failureRows = (aid: string) =>
  db.query("SELECT * FROM market_sizing_run_failure WHERE analysis_id = ? ORDER BY created_at").all(aid) as Array<{
    id: string;
    code: string;
    route: string;
    version_attempt: number;
    detail_json: string;
  }>;

describe("analyses POST — market_geography required (D-17/D-20)", () => {
  test("missing → 400 market_geography_required; both/array → 400 invalid_market_geography; valid stored", async () => {
    const base = { name_ko: `검증 산업 ${ulid()}` };
    const missing = await call("/api/market-overview/analyses", "POST", base);
    expect(missing.status).toBe(400);
    expect((await jsonOf(missing)).error?.code).toBe("market_geography_required");
    const both = await call("/api/market-overview/analyses", "POST", { ...base, market_geography: "both" });
    expect(both.status).toBe(400);
    expect((await jsonOf(both)).error?.code).toBe("invalid_market_geography");
    const arr = await call("/api/market-overview/analyses", "POST", { ...base, market_geography: ["domestic"] });
    expect(arr.status).toBe(400);
    expect((await jsonOf(arr)).error?.code).toBe("invalid_market_geography");
    const okRes = await call("/api/market-overview/analyses", "POST", { ...base, market_geography: "domestic" });
    expect(okRes.status).toBe(201);
    const aid = (await jsonOf(okRes)).data.analysis_id as string;
    const row = db.query("SELECT market_geography FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      market_geography: string;
    };
    expect(row.market_geography).toBe("domestic");
  });
});

describe("rerun — geography inheritance / change confirmation (R-14)", () => {
  test("change without confirm/flag → 400; valid change updates row + scope_changed audit", async () => {
    const aid = newAnalysis("global");
    const res1 = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {
      market_geography_change: "domestic",
    });
    expect(res1.status).toBe(400);
    expect((await jsonOf(res1)).error?.code).toBe("scope_change_requires_confirmation");
    const res2 = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {
      market_geography_change: "domestic",
      confirm_scope_change: true,
      reason: "국내 시장으로 재정의",
    });
    expect(res2.status).toBe(200);
    const row = db.query("SELECT market_geography FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      market_geography: string;
    };
    expect(row.market_geography).toBe("domestic");
    const audits = db
      .query("SELECT target FROM audit_log WHERE action = 'market_sizing_analysis.scope_changed' AND target LIKE ?")
      .all(`${aid}%`) as Array<{ target: string }>;
    expect(audits[0].target).toBe(`${aid}#market-geography:global->domestic`);
    const both = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", { market_geography_change: "both" });
    expect(both.status).toBe(400);
    expect((await jsonOf(both)).error?.code).toBe("invalid_market_geography");
  });

  test("legacy NULL + explicit global persists with declared_at/by + scope_declared_explicit (no confirm/reason)", async () => {
    const aid = newAnalysis(undefined);
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", { market_geography: "global" });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.data.market_geography).toBe("global");
    const row = db
      .query(
        "SELECT market_geography, market_geography_declared_at, market_geography_declared_by FROM market_sizing_analysis WHERE id = ?",
      )
      .get(aid) as {
      market_geography: string;
      market_geography_declared_at: string | null;
      market_geography_declared_by: string | null;
    };
    expect(row.market_geography).toBe("global");
    expect(row.market_geography_declared_at).toBeTruthy();
    expect(row.market_geography_declared_by).toBe("s1ana");
    const audits = db
      .query(
        "SELECT target, actor_user_id AS actor FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared_explicit' AND target LIKE ?",
      )
      .all(`${aid}%`) as Array<{ target: string; actor: string }>;
    expect(audits.length).toBe(1);
    expect(audits[0].target).toBe(`${aid}#market-geography:null->global`);
    expect(audits[0].actor).toBe("s1ana");
    const changed = db
      .query(
        "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.scope_changed' AND target LIKE ?",
      )
      .get(`${aid}%`) as { n: number };
    expect(changed.n).toBe(0);
  });

  test("legacy NULL + explicit domestic persists domestic and audits null->domestic", async () => {
    const aid = newAnalysis(undefined);
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", { market_geography: "domestic" });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.data.market_geography).toBe("domestic");
    const row = db
      .query("SELECT market_geography, market_geography_declared_by FROM market_sizing_analysis WHERE id = ?")
      .get(aid) as { market_geography: string; market_geography_declared_by: string };
    expect(row.market_geography).toBe("domestic");
    expect(row.market_geography_declared_by).toBe("s1ana");
    const audits = db
      .query(
        "SELECT target FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared_explicit' AND target LIKE ?",
      )
      .all(`${aid}%`) as Array<{ target: string }>;
    expect(audits.map((a) => a.target)).toEqual([`${aid}#market-geography:null->domestic`]);
  });

  test("legacy NULL + omitted geography stays backward-compatible (NULL, no scope_declared_explicit)", async () => {
    const aid = newAnalysis(undefined);
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.data.market_geography).toBeNull();
    const row = db.query("SELECT market_geography FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      market_geography: string | null;
    };
    expect(row.market_geography).toBeNull();
    const audits = db
      .query(
        "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared_explicit' AND target LIKE ?",
      )
      .get(`${aid}%`) as { n: number };
    expect(audits.n).toBe(0);
  });

  test("stored geography: same/omitted writes nothing; stored mismatch still requires confirmation", async () => {
    const aid = newAnalysis("domestic");
    const omitted = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(omitted.status).toBe(200);
    expect((await jsonOf(omitted)).data.market_geography).toBe("domestic");
    const same = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", { market_geography: "domestic" });
    expect(same.status).toBe(200);
    expect((await jsonOf(same)).data.market_geography).toBe("domestic");
    const audits = db
      .query(
        "SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action IN ('market_sizing_analysis.scope_changed', 'market_sizing_analysis.scope_declared_explicit')",
      )
      .get(`${aid}%`) as { n: number };
    expect(audits.n).toBe(0);
    const row = db.query("SELECT market_geography FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      market_geography: string;
    };
    expect(row.market_geography).toBe("domestic");
  });

  test("early-return reuse: in_progress/pending/rerun_in_progress return stored geography or 409 mismatch", async () => {
    // in_progress, stored global
    const running = newAnalysisState("global", "in_progress", 0, extraIndustry("재사용 진행 산업"));
    const runOmitted = await call(`/api/market-overview/analyses/${running}/rerun`, "POST", {});
    expect(runOmitted.status).toBe(200);
    const runBody = await jsonOf(runOmitted);
    expect(runBody.data).toMatchObject({ analysis_id: running, reused: true, market_geography: "global" });
    expect(runBody.meta.alreadyRunning).toBe(true);
    const runSame = await call(`/api/market-overview/analyses/${running}/rerun`, "POST", {
      market_geography: "global",
    });
    expect(runSame.status).toBe(200);
    const runMismatch = await call(`/api/market-overview/analyses/${running}/rerun`, "POST", {
      market_geography: "domestic",
    });
    expect(runMismatch.status).toBe(409);
    const rm = await jsonOf(runMismatch);
    expect(rm.error?.code).toBe("active_analysis_geography_mismatch");
    expect(rm.error?.details).toEqual({
      analysis_id: running,
      stored_market_geography: "global",
      requested_market_geography: "domestic",
      status: "in_progress",
    });

    // pending, stored domestic
    const pending = newAnalysisState("domestic", "pending", 0, extraIndustry("재사용 대기 산업"));
    const pendOmitted = await call(`/api/market-overview/analyses/${pending}/rerun`, "POST", {});
    expect(pendOmitted.status).toBe(200);
    const pendBody = await jsonOf(pendOmitted);
    expect(pendBody.data).toMatchObject({ analysis_id: pending, reused: true, market_geography: "domestic" });
    expect(pendBody.meta.alreadyQueued).toBe(true);
    const pendMismatch = await call(`/api/market-overview/analyses/${pending}/rerun`, "POST", {
      market_geography: "global",
    });
    expect(pendMismatch.status).toBe(409);
    expect((await jsonOf(pendMismatch)).error?.details).toEqual({
      analysis_id: pending,
      stored_market_geography: "domestic",
      requested_market_geography: "global",
      status: "pending",
    });

    // completed + rerun_in_progress=1, stored domestic
    const protecting = newAnalysisState("domestic", "completed", 1, extraIndustry("재사용 보호 산업"));
    const protOmitted = await call(`/api/market-overview/analyses/${protecting}/rerun`, "POST", {});
    expect(protOmitted.status).toBe(200);
    const protBody = await jsonOf(protOmitted);
    expect(protBody.data).toMatchObject({ analysis_id: protecting, reused: true, market_geography: "domestic" });
    expect(protBody.meta.alreadyRunning).toBe(true);
    const protMismatch = await call(`/api/market-overview/analyses/${protecting}/rerun`, "POST", {
      market_geography: "global",
    });
    expect(protMismatch.status).toBe(409);
    expect((await jsonOf(protMismatch)).error?.details).toEqual({
      analysis_id: protecting,
      stored_market_geography: "domestic",
      requested_market_geography: "global",
      status: "completed",
    });

    // active legacy NULL + explicit geography → 409 mismatch (never silently ignore)
    const legacyRunning = newAnalysisState(null, "in_progress", 0, extraIndustry("재사용 레거시 산업"));
    const legacyExplicit = await call(`/api/market-overview/analyses/${legacyRunning}/rerun`, "POST", {
      market_geography: "global",
    });
    expect(legacyExplicit.status).toBe(409);
    expect((await jsonOf(legacyExplicit)).error?.details).toEqual({
      analysis_id: legacyRunning,
      stored_market_geography: null,
      requested_market_geography: "global",
      status: "in_progress",
    });
    const legacyRow = db
      .query("SELECT market_geography FROM market_sizing_analysis WHERE id = ?")
      .get(legacyRunning) as { market_geography: string | null };
    expect(legacyRow.market_geography).toBeNull();
    const legacyOmitted = await call(`/api/market-overview/analyses/${legacyRunning}/rerun`, "POST", {});
    expect(legacyOmitted.status).toBe(200);
    expect((await jsonOf(legacyOmitted)).data.market_geography).toBeNull();

    for (const id of [running, pending, protecting, legacyRunning]) {
      const audits = db
        .query(
          "SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action IN ('market_sizing_analysis.scope_changed', 'market_sizing_analysis.scope_declared_explicit')",
        )
        .get(`${id}%`) as { n: number };
      expect(audits.n).toBe(0);
    }
  });
});

describe("GET analyses/[id] — market_geography (D-17)", () => {
  test("returns stored market_geography (and null for legacy)", async () => {
    const stored = newAnalysis("domestic");
    const storedRes = await call(`/api/market-overview/analyses/${stored}`, "GET");
    expect(storedRes.status).toBe(200);
    expect((await jsonOf(storedRes)).data.market_geography).toBe("domestic");
    const legacy = newAnalysis(undefined);
    const legacyRes = await call(`/api/market-overview/analyses/${legacy}`, "GET");
    expect(legacyRes.status).toBe(200);
    expect((await jsonOf(legacyRes)).data.market_geography).toBeNull();
  });
});

describe("external-reference — market_geography, base fields, coherence (R-14/§10.1)", () => {
  test("PUT validation codes, reference_incoherent 422, stored view fields; GET filter + unspecified", async () => {
    const path = `/api/market-overview/industry/${industryId}/external-reference`;
    const missingGeo = await call(path, "PUT", { source_label: "R", target_year: 2030, external_cagr_pct: 8 });
    expect(missingGeo.status).toBe(400);
    expect((await jsonOf(missingGeo)).error?.code).toBe("market_geography_required");
    const both = await call(path, "PUT", {
      source_label: "R",
      market_geography: "both",
      target_year: 2030,
      external_cagr_pct: 8,
    });
    expect(both.status).toBe(400);
    expect((await jsonOf(both)).error?.code).toBe("invalid_market_geography");
    const arr = await call(path, "PUT", {
      source_label: "R",
      market_geography: ["global"],
      target_year: 2030,
      external_cagr_pct: 8,
    });
    expect(arr.status).toBe(400);
    expect((await jsonOf(arr)).error?.code).toBe("invalid_market_geography");
    const srcReq = await call(path, "PUT", { market_geography: "global", target_year: 2030, external_cagr_pct: 8 });
    expect(srcReq.status).toBe(400);
    expect((await jsonOf(srcReq)).error?.code).toBe("source_required");
    const yearReq = await call(path, "PUT", {
      source_label: "R",
      market_geography: "global",
      target_year: 2026,
      external_cagr_pct: 8,
    });
    expect(yearReq.status).toBe(400);
    expect((await jsonOf(yearReq)).error?.code).toBe("year_required");
    const sizeReq = await call(path, "PUT", { source_label: "R", market_geography: "global", target_year: 2030 });
    expect(sizeReq.status).toBe(400);
    expect((await jsonOf(sizeReq)).error?.code).toBe("size_or_cagr_required");
    const baseYear = await call(path, "PUT", {
      source_label: "R",
      market_geography: "global",
      target_year: 2030,
      base_year: 2027,
      base_size_b: 1,
      external_cagr_pct: 8,
    });
    expect(baseYear.status).toBe(400);
    expect((await jsonOf(baseYear)).error?.code).toBe("invalid_base_year");
    const incoherent = await call(path, "PUT", {
      source_label: "R",
      market_geography: "global",
      target_year: 2030,
      external_cagr_pct: 5,
      base_year: 2026,
      base_size_b: 1,
      external_size_b: 5,
    });
    expect(incoherent.status).toBe(422);
    expect((await jsonOf(incoherent)).error?.code).toBe("reference_incoherent");
    // valid with base fields
    const sizeAt2030 = 1 * 1.08 ** 4;
    const valid = await call(path, "PUT", {
      source_label: "SIA base ref",
      market_geography: "global",
      target_year: 2030,
      external_cagr_pct: 8,
      base_year: 2026,
      base_size_b: 1,
      external_size_b: sizeAt2030,
    });
    expect(valid.status).toBe(201);
    const ref = (await jsonOf(valid)).data.reference;
    expect(ref.market_geography).toBe("global");
    expect(ref.base_year).toBe(2026);
    expect(ref.primaryEligible).toBe(true);
    expect(ref.legacy_incomplete).toBe(false);
    expect(ref.missing_fields).toEqual([]);
    // CAGR-only reference (no base year/size) is legacy incomplete
    const cagrOnly = await call(path, "PUT", {
      source_label: "CAGR only",
      market_geography: "global",
      target_year: 2030,
      external_cagr_pct: 7,
    });
    expect(cagrOnly.status).toBe(201);
    const co = (await jsonOf(cagrOnly)).data.reference;
    expect(co.primaryEligible).toBe(false);
    expect(co.legacy_incomplete).toBe(true);
    expect(co.missing_fields).toEqual(["base_year", "base_size_b"]);
    expect(co.reason).toBe(LEGACY_REFERENCE_FAILURE_CODE);
    // GET filter: global returns active; domestic returns null
    const g = await call(`${path}?market_geography=global`, "GET");
    const gRef = (await jsonOf(g)).data.reference;
    expect(gRef.source_label).toBe("CAGR only");
    expect(gRef.legacy_incomplete).toBe(true);
    expect(gRef.missing_fields).toEqual(["base_year", "base_size_b"]);
    expect((await jsonOf(g)).data.latest.legacy_incomplete).toBe(true);
    const d = await call(`${path}?market_geography=domestic`, "GET");
    expect((await jsonOf(d)).data.reference).toBeNull();
    const gBoth = await call(`${path}?market_geography=both`, "GET");
    expect(gBoth.status).toBe(400);
    expect((await jsonOf(gBoth)).error?.code).toBe("invalid_market_geography");
    // legacy NULL geography presented as "unspecified"
    const legacyId = "mer-legacy-unspec";
    db.run(
      `INSERT INTO market_external_reference (id, industry_id, version_no, source_label, target_year, external_cagr_pct, captured_from, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [legacyId, industryId, 99, "Legacy unspecified", 2030, 6, "user", "test", NOW],
    );
    const legacyGet = await call(path, "GET");
    const lg = (await jsonOf(legacyGet)).data;
    expect(lg.reference.market_geography).toBe("unspecified");
    expect(lg.reference.legacy_incomplete).toBe(true);
    expect(lg.reference.missing_fields).toEqual(["base_year", "base_size_b", "market_geography"]);
    expect(lg.latest.legacy_incomplete).toBe(true);
  });
});

describe("legacy analysis scope declaration (D-18/R-10)", () => {
  test("NULL market_geography reads global and declares once + one audit row", () => {
    const aid = newAnalysis(undefined);
    expect(resolveAnalysisGeography(db, aid, { now: NOW }).geography).toBe("global");
    expect(resolveAnalysisGeography(db, aid, { now: NOW }).declaredLegacy).toBe(true);
    const row = db
      .query(
        "SELECT market_geography_declared_at, market_geography_declared_by FROM market_sizing_analysis WHERE id = ?",
      )
      .get(aid) as { market_geography_declared_at: string; market_geography_declared_by: string };
    expect(row.market_geography_declared_at).toBe(NOW);
    expect(row.market_geography_declared_by).toBe("legacy_default_global");
    const audits = db
      .query(
        "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared' AND target = ?",
      )
      .get(`${aid}#market-geography:legacy_default_global`) as { n: number };
    expect(audits.n).toBe(1);
    resolveAnalysisGeography(db, aid, { now: new Date(Date.now() + 1000).toISOString() });
    expect(
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared' AND target = ?",
          )
          .get(`${aid}#market-geography:legacy_default_global`) as { n: number }
      ).n,
    ).toBe(1);
  });
});

describe("seed gates — SECTION_SCOPE / SOURCE_COHERENCE F=P block / F≠P degraded (D-1/D-6/D-23/R-15)", () => {
  test("pinned coherent seed → 201; legacy seed unaffected", async () => {
    const aid = newAnalysis("global");
    const res = await seed(aid, pinnedMatrix());
    expect(res.status).toBe(201);
    expect(failureRows(aid).length).toBe(0);
  });

  test("SECTION_SCOPE hard block → 422 envelope with warnings/sections/remedy + failure row route=seed", async () => {
    const aid = newAnalysis("global");
    const matrix = pinnedMatrix({
      demandPipeline: [{ project: "한국 단독", scope: "global", jurisdiction: "KR" }],
    });
    const res = await seed(aid, matrix);
    expect(res.status).toBe(422);
    const body = await jsonOf(res);
    expect(body.error?.code).toBe("matrix_inconsistent");
    expect(body.error?.details.violations.some((v: any) => v.code === "SECTION_SCOPE")).toBe(true);
    expect(Array.isArray(body.error?.details.warnings)).toBe(true);
    expect(body.error?.details.sections).toContain("demandPipeline");
    expect(typeof body.error?.details.remedy).toBe("string");
    const rows = failureRows(aid);
    expect(rows.length).toBe(1);
    expect(rows[0].route).toBe("seed");
    expect(rows[0].code).toBe("SECTION_SCOPE");
    expect(rows[0].version_attempt).toBe(1);
  });

  test("SOURCE_COHERENCE F=P fail → 422 + failure row; F≠P fail → 201 degraded", async () => {
    const aid = newAnalysis("global");
    const bad = pinnedMatrix();
    bad.sourcePinning.coherence = {
      ...bad.sourcePinning.coherence,
      status: "fail",
      primaryCagr: 0.11,
      primarySizeAtY: 2.2 * 1.11 ** 4,
      compositionOrigin: "primary",
    };
    const res = await seed(aid, bad);
    expect(res.status).toBe(422);
    const body = await jsonOf(res);
    expect(body.error?.details.violations.some((v: any) => v.code === "SOURCE_COHERENCE")).toBe(true);
    const rows = failureRows(aid);
    expect(rows[0].code).toBe("SOURCE_COHERENCE");
    expect(rows[0].route).toBe("seed");

    const aid2 = newAnalysis("global");
    const degraded = pinnedMatrix();
    degraded.sourcePinning.coherence = {
      ...degraded.sourcePinning.coherence,
      status: "fail",
      primaryCagr: 0.11,
      primarySizeAtY: 2.2 * 1.11 ** 4,
      compositionOrigin: "segment_source",
    };
    const res2 = await seed(aid2, degraded);
    expect(res2.status).toBe(201);
    const versions = db.query("SELECT payload FROM market_sizing_version WHERE analysis_id = ?").all(aid2) as Array<{
      payload: string;
    }>;
    const stored = JSON.parse(versions[0].payload).matrix;
    expect(stored.sourcePinning.state).toBe("degraded");
    expect(stored.sourcePinning.degradation.code).toBe("segment_source_divergence");
  });
});

describe("corrections two modes + preview contract (D-8/R-13/R-15)", () => {
  async function seededPinned(): Promise<{ aid: string; matrix: Record<string, any> }> {
    const aid = newAnalysis("global");
    const res = await seed(aid, pinnedMatrix());
    expect(res.status).toBe(201);
    return { aid, matrix: pinnedMatrix() };
  }

  test("keep pinning anchor change → 422 PIN_ANCHOR_MISMATCH, failure row route=corrections; preview 200 no row", async () => {
    const { aid } = await seededPinned();
    const body = {
      base_version_no: 1,
      reason: "앵커 변경 시도",
      changes: [{ kind: "anchor", to: 3 }],
    };
    const preview = await call(`/api/market-overview/analyses/${aid}/corrections/preview`, "POST", body);
    expect(preview.status).toBe(200);
    const pbody = await jsonOf(preview);
    expect(pbody.meta.consistent).toBe(false);
    expect(pbody.data.consistency.some((v: any) => v.code === "PIN_ANCHOR_MISMATCH")).toBe(true);
    expect(Array.isArray(pbody.data.warnings)).toBe(true);
    expect(Array.isArray(pbody.data.sections)).toBe(true);
    expect(failureRows(aid).length).toBe(0);

    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", body);
    expect(res.status).toBe(422);
    const err = await jsonOf(res);
    expect(err.error?.code).toBe("matrix_inconsistent");
    expect(err.error?.details.violations.some((v: any) => v.code === "PIN_ANCHOR_MISMATCH")).toBe(true);
    expect(err.error?.details.base_version_no).toBe(1);
    expect(Array.isArray(err.error?.details.warnings)).toBe(true);
    const rows = failureRows(aid);
    expect(rows.length).toBe(1);
    expect(rows[0].route).toBe("corrections");
    expect(rows[0].code).toBe("PIN_ANCHOR_MISMATCH");
    expect(rows[0].version_attempt).toBe(2);
    expect(
      (db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ?").get(aid) as { n: number }).n,
    ).toBe(1);
  });

  test("unpin requires mandatory reason (400); valid unpin 201 state=unpinned, coherence not_applicable, audit; no failure row", async () => {
    const { aid } = await seededPinned();
    const missingReason = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "",
      mode: "unpin",
      confirm: true,
      changes: [{ kind: "anchor", to: 3 }],
    });
    expect(missingReason.status).toBe(400);
    expect((await jsonOf(missingReason)).error?.code).toBe("unpin_reason_required");
    const noConfirm = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "고정 해제 사유",
      mode: "unpin",
      changes: [{ kind: "anchor", to: 3 }],
    });
    expect(noConfirm.status).toBe(400);
    const res = await call(`/api/market-overview/analyses/${aid}/corrections`, "POST", {
      base_version_no: 1,
      reason: "고정 해제 사유 — 출처 재선정 예정",
      mode: "unpin",
      confirm: true,
      changes: [{ kind: "anchor", to: 3 }],
    });
    expect(res.status).toBe(201);
    const versions = db
      .query("SELECT version_no, payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no")
      .all(aid) as Array<{ version_no: number; payload: string }>;
    expect(versions.length).toBe(2);
    const m = JSON.parse(versions[1].payload).matrix;
    expect(m.sourcePinning.state).toBe("unpinned");
    expect(m.sourcePinning.coherence.status).toBe("not_applicable");
    expect(m.sourcePinning.coherence.status).not.toBe("pass");
    expect(m.sourcePinning.coherence.reason).toContain("고정 해제");
    const audits = db
      .query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_sizing_analysis.unpinned' AND target LIKE ?")
      .get(`${aid}:v2%`) as { n: number };
    expect(audits.n).toBe(1);
    expect(failureRows(aid).length).toBe(0);
  });
});

describe("waivers — uniform record route, human-only, append-only (R-11/§8.3)", () => {
  test("validation codes, human-only 403, create 201, list, audit, expiry matching", async () => {
    const aid = newAnalysis("global");
    const path = `/api/market-overview/analyses/${aid}/waivers`;
    const badScope = await call(path, "POST", {
      scope: "bogus",
      reason: "r",
      decId: "DEC-20261214-09",
      subjectKey: "k",
    });
    expect(badScope.status).toBe(400);
    expect((await jsonOf(badScope)).error?.code).toBe("invalid_waiver_scope");
    const noReason = await call(path, "POST", {
      scope: "source_coherence",
      reason: "",
      decId: "DEC-20261214-09",
      subjectKey: "k",
    });
    expect(noReason.status).toBe(400);
    expect((await jsonOf(noReason)).error?.code).toBe("waiver_reason_required");
    const badDec = await call(path, "POST", {
      scope: "source_coherence",
      reason: "r",
      decId: "nope",
      subjectKey: "k",
    });
    expect(badDec.status).toBe(400);
    expect((await jsonOf(badDec)).error?.code).toBe("dec_id_required");
    // bearer caller (non-human) → 403 human_only
    const bearerRes = await nextRequest(path, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
      body: JSON.stringify({
        scope: "source_coherence",
        reason: "r",
        decId: "DEC-20261214-09",
        subjectKey: "k",
      }),
    });
    expect(bearerRes.status).toBe(403);
    expect((await jsonOf(bearerRes)).error?.code).toBe("human_only");
    // viewer → 403 role_required
    const viewerRes = await call(
      path,
      "POST",
      { scope: "source_coherence", reason: "r", decId: "DEC-20261214-09", subjectKey: "k" },
      viewerCookie,
    );
    expect(viewerRes.status).toBe(403);

    const created = await call(path, "POST", {
      scope: "source_coherence",
      reason: "사람 검토로 예외 승인",
      decId: "DEC-20261214-09",
      subjectKey: "SIA 2026",
    });
    expect(created.status).toBe(201);
    const w = (await jsonOf(created)).data.waiver;
    expect(w).toMatchObject({
      actor: "s1ana",
      reason: "사람 검토로 예외 승인",
      decId: "DEC-20261214-09",
      scope: "source_coherence",
    });
    expect(typeof w.at).toBe("string");
    const audits = db
      .query("SELECT target FROM audit_log WHERE action = 'market_sizing_waiver.record' AND target LIKE ?")
      .all(`${aid}%`) as Array<{ target: string }>;
    expect(audits[0].target).toBe(`${aid}#waiver:source_coherence:SIA 2026`);
    const list = await call(path, "GET");
    expect((await jsonOf(list)).data.waivers.length).toBe(1);
    // active waiver matches; expired waiver does not
    const active = findActiveWaiver(db, {
      industryId,
      analysisId: aid,
      scope: "source_coherence",
      subjectKey: "SIA 2026",
      now: new Date(Date.now() + 1000).toISOString(),
    });
    expect(active?.id).toBe(w.id);
    const expired = await call(path, "POST", {
      scope: "reference_conflict",
      reason: "만료 waiver",
      decId: "DEC-20261214-09",
      subjectKey: "old-ref",
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    expect(expired.status).toBe(201);
    expect(
      findActiveWaiver(db, {
        industryId,
        analysisId: aid,
        scope: "reference_conflict",
        subjectKey: "old-ref",
        now: new Date().toISOString(),
      }),
    ).toBeNull();
  });
});

describe("legacy incomplete reference — rerun pre-block, waiver, supersede (D-4/D-5/D-6)", () => {
  test("rerun pre-blocks 409 reference_legacy_incomplete with details and no writes", async () => {
    const ind = extraIndustry("레거시 차단 산업");
    const ref = insertLegacyReference(ind);
    const aid = newAnalysisState(null, "completed", 0, ind);
    const dependent = newAnalysisState(null, "pending", 0, ind);
    db.run("UPDATE market_sizing_analysis SET after_analysis_id = ? WHERE id = ?", [aid, dependent]);
    const beforeAnalysis = analysisSnapshot(aid);
    const auditsBefore = (
      db
        .query("SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action = 'market_sizing_analysis.rerun'")
        .get(`${aid}%`) as { n: number }
    ).n;
    const scopeAuditsBefore = (
      db
        .query(
          "SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action IN ('market_sizing_analysis.scope_declared_explicit','market_sizing_analysis.scope_changed')",
        )
        .get(`${aid}%`) as { n: number }
    ).n;

    // Omitted geography inherits legacy NULL → global in the block detail.
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(res.status).toBe(409);
    const body = await jsonOf(res);
    expect(body.error?.code).toBe(LEGACY_REFERENCE_FAILURE_CODE);
    expect(body.error?.details).toEqual({
      reference_id: ref.id,
      reference_label: ref.label,
      missing_fields: ["base_year", "base_size_b", "market_geography"],
      geography: "global",
    });
    expect(analysisSnapshot(aid)).toEqual(beforeAnalysis);
    const depRow = db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(dependent) as {
      status: string;
    };
    expect(depRow.status).toBe("pending");
    expect(
      (
        db
          .query("SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action = 'market_sizing_analysis.rerun'")
          .get(`${aid}%`) as { n: number }
      ).n,
    ).toBe(auditsBefore);
    expect(
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM audit_log WHERE target LIKE ? AND action IN ('market_sizing_analysis.scope_declared_explicit','market_sizing_analysis.scope_changed')",
          )
          .get(`${aid}%`) as { n: number }
      ).n,
    ).toBe(scopeAuditsBefore);
    expect(failureRows(aid).length).toBe(0);

    // Explicit requested geography is reflected in details and still writes nothing.
    const requested = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {
      market_geography: "domestic",
    });
    expect(requested.status).toBe(409);
    expect((await jsonOf(requested)).error?.details).toEqual({
      reference_id: ref.id,
      reference_label: ref.label,
      missing_fields: ["base_year", "base_size_b", "market_geography"],
      geography: "domestic",
    });
    expect(analysisSnapshot(aid)).toEqual(beforeAnalysis);
    const refRow = db
      .query(
        "SELECT superseded_at, base_year, base_size_b, market_geography FROM market_external_reference WHERE id = ?",
      )
      .get(ref.id) as {
      superseded_at: string | null;
      base_year: number | null;
      base_size_b: number | null;
      market_geography: string | null;
    };
    expect(refRow).toEqual({ superseded_at: null, base_year: null, base_size_b: null, market_geography: null });
  });

  test("matching reference_conflict waiver (label subject) allows the rerun", async () => {
    const ind = extraIndustry("레거시 waiver 산업");
    const ref = insertLegacyReference(ind, { label: "DataM waiver label" });
    const aid = newAnalysisState("global", "failed", 0, ind);
    createWaiver(db, {
      industryId: ind,
      analysisId: null,
      scope: "reference_conflict",
      subjectKey: ref.label,
      actor: "s1ana",
      reason: "사람이 레거시 참조 예외 승인",
      decId: "DEC-20261215-03",
      at: NOW,
    });
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.data.analysis_id).toBe(aid);
    expect(body.meta.rerun).toBe(true);
  });

  test("DELETE supersede returns legacy view fields, is idempotent, keeps version, and unblocks rerun", async () => {
    const ind = extraIndustry("레거시 폐기 산업");
    const ref = insertLegacyReference(ind, { label: "DataM retire me" });
    const aid = newAnalysisState("global", "completed", 0, ind);
    const versionId = `msv-${ulid()}`;
    const payload = JSON.stringify({ matrix: { preserved: true } });
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [versionId, aid, 1, payload, "test", NOW],
    );
    const blocked = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(blocked.status).toBe(409);

    const path = `/api/market-overview/industry/${ind}/external-reference`;
    const del = await call(path, "DELETE", { id: ref.id });
    expect(del.status).toBe(200);
    const delRef = (await jsonOf(del)).data.reference;
    expect(delRef.id).toBe(ref.id);
    expect(delRef.superseded_at).toBeTruthy();
    expect(delRef.legacy_incomplete).toBe(true);
    expect(delRef.missing_fields).toEqual(["base_year", "base_size_b", "market_geography"]);
    const supersedeAudit = () =>
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'market_external_reference.supersede' AND target = ?",
          )
          .get(ind) as { n: number }
      ).n;
    expect(supersedeAudit()).toBe(1);
    const storedRow = db
      .query(
        "SELECT superseded_at, base_year, base_size_b, market_geography FROM market_external_reference WHERE id = ?",
      )
      .get(ref.id) as {
      superseded_at: string | null;
      base_year: number | null;
      base_size_b: number | null;
      market_geography: string | null;
    };
    expect(storedRow.superseded_at).toBeTruthy();
    expect(storedRow.base_year).toBeNull();
    expect(storedRow.base_size_b).toBeNull();
    expect(storedRow.market_geography).toBeNull();
    const versionRow = db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(versionId) as {
      payload: string;
    };
    expect(versionRow.payload).toBe(payload);

    const repeat = await call(path, "DELETE", { id: ref.id });
    expect(repeat.status).toBe(200);
    expect(supersedeAudit()).toBe(1);

    const allowed = await call(`/api/market-overview/analyses/${aid}/rerun`, "POST", {});
    expect(allowed.status).toBe(200);
  });
});
