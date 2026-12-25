// S1 single-source pinning S2 consumption + country data API (design
// 2026-12-14-s1-single-source-pinning §6.6, §7.6, §10.4, §11, D-P11-13, D-16,
// D-P17). Covers: S1-only region roundtrip through target-scope PUT/read/
// parse/normalize/draft, country selection validation + storage, country-data
// GET auth/redaction/coverage, draft country options/coverage/growth proposal
// (country cagr, region fallback, unresolved regions), domestic KR restriction,
// and country_tags / market_geography persistence on entry_market_step.
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe, mock } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s1-s2-consumption.sqlite");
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

const realLlm = { ...(await import("../../app/web-next/lib/llm.ts")) };
mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlm,
  isLlmConfigured: () => false,
}));

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { normalizeTargetScopeInput, parseTargetScopeJson, resolveTargetScopeForAxis, TargetScopeValidationError } =
  await import("../../app/web-next/lib/target-scope.ts");
const { readTargetScope, writeTargetScope } = await import("../../db/repositories/entry-market.repository.ts");
const { readCountryMarketData, buildCountryOptions, computeCoverage } = await import(
  "../../app/web-next/lib/country-market-data.ts"
);
const draftRoute = await import("../../app/web-next/app/api/opportunities/[id]/entry-market-derivation/draft/route.ts");
const countryDataRoute = await import(
  "../../app/web-next/app/api/market-overview/industry/[industryId]/country-data/route.ts"
);
const { readSizingRegions } = await import("../../app/web-next/lib/sizing-payload.ts");

const NOW = new Date().toISOString();
const ANALYST = "s2-analyst";
let cookie = "";
const json = JSON.stringify;

async function login(userId: string, pw: string) {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: json({ userId, password: pw }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

/** D-9 read guard: test fixtures carry a verified web primarySource so the
 *  stored version is externally grounded (otherwise hidden from active reads). */
function withGroundedPrimary(payload: unknown): string {
  const text = typeof payload === "string" ? payload : json(payload);
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const matrix = parsed?.matrix;
    if (matrix && typeof matrix === "object" && !Array.isArray(matrix)) {
      const m = matrix as Record<string, unknown>;
      if (!("primarySource" in m)) {
        const anchor = (m.anchor as { total?: number } | undefined) ?? {};
        const size = typeof anchor.total === "number" ? anchor.total : 10;
        m.primarySource = {
          label: "Verified web source",
          url: "https://example.com/verified",
          origin: "pool",
          raw: { sizeB: size, year: 2026, sourceType: "generic_web" },
          toAnchor2026: { anchorTotal: size, method: "same_year", factor: 1 },
          rankKeys: {
            recordedReference: 1,
            consensusTier: 0,
            periodDistance: 0,
            definitionFit: "unassessable_small_pool",
            publicationTier: 4,
            identityOrder: 0,
          },
        };
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return text;
  }
}

function seedIndustryVersion(opts: { industryId: string; versionNo?: number; payload: unknown }): {
  analysisId: string;
  versionId: string;
  industryId: string;
} {
  const { industryId, versionNo = 1, payload } = opts;
  db.run("INSERT OR IGNORE INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    industryId,
    "Test Industry " + industryId,
    "Test Industry " + industryId,
    NOW,
  ]);
  const analysisId = "ana-" + industryId;
  db.run(
    "INSERT OR IGNORE INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)",
    [analysisId, industryId, "completed", ANALYST, NOW],
  );
  const versionId = "ver-" + industryId + "-" + versionNo;
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [versionId, analysisId, versionNo, withGroundedPrimary(payload), ANALYST, NOW, "C"],
  );
  return { analysisId, versionId, industryId };
}

function makeOpp(industryId: string, versionId: string): string {
  const oppId = ulid();
  db.run(
    "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id) VALUES (?,?,?,?,?,?,?,?,?)",
    [oppId, "opp", "scope", "identified", ANALYST, NOW, industryId, "ana-" + industryId, versionId],
  );
  return oppId;
}

function insertObs(input: {
  industryId: string;
  analysisId: string;
  versionId: string;
  iso: string;
  metric: "size" | "share" | "cagr";
  value: number;
  unitCode?: string;
  basis?: string;
  year?: number;
  geography?: "domestic" | "global";
  valueStatus?: "stated" | "derived";
  derivation?: string | null;
  sourceLabel?: string;
  sourceUrl?: string | null;
  rawCountryLabel?: string;
  labelMap?: string;
}) {
  db.run(
    `INSERT INTO fact_market_country_observation
     (id, industry_id, analysis_id, matrix_version_id, iso_code, metric, value, unit_code, basis, year,
      market_geography, value_status, derivation, source_label, source_url, captured_from, source_type,
      source_year, raw_country_label, label_map, label_map_version, capture_batch, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      input.industryId,
      input.analysisId,
      input.versionId,
      input.iso,
      input.metric,
      input.value,
      input.unitCode ?? (input.metric === "cagr" ? "pct" : "usd_b"),
      input.basis ?? "revenue",
      input.year ?? 2026,
      input.geography ?? "global",
      input.valueStatus ?? "stated",
      input.derivation ?? null,
      input.sourceLabel ?? "Source A",
      input.sourceUrl === undefined ? "https://example.com/report" : input.sourceUrl,
      "web_research",
      "report",
      2025,
      input.rawCountryLabel ?? input.iso,
      input.labelMap ?? `iso:${input.iso}`,
      "1.0.0",
      "batch-1",
      NOW,
    ],
  );
}

const putScope = (id: string, body: unknown) =>
  nextRequest(`/api/opportunities/${id}/target-scope`, { method: "PUT", headers: { cookie }, body: json(body) });
const getScope = (id: string) =>
  nextRequest(`/api/opportunities/${id}/target-scope`, { method: "GET", headers: { cookie } });
const postDraft = (id: string, body?: unknown) =>
  nextRequest(`/api/opportunities/${id}/entry-market-derivation/draft`, {
    method: "POST",
    headers: { cookie },
    body: body === undefined ? undefined : json(body),
  });
const getCountryData = (industryId: string, query: string, headers: Record<string, string> = { cookie }) =>
  nextRequest(`/api/market-overview/industry/${industryId}/country-data${query}`, { method: "GET", headers });

const axisPayload = (
  regions: string[],
  opts: { geography?: "domestic" | "global" | null; segments?: string[] } = {},
) => ({
  methodology: "systematic-market-sizing v1.3.0",
  matrix: {
    anchor: { total: 10, sources: [] },
    regions: regions.map((code) => ({ code, label: code, weight: 100 / regions.length })),
    segments: (opts.segments ?? ["seg_a"]).map((code) => ({ code, label: code })),
    baseline2026: Object.fromEntries(regions.map((r) => [r, { seg_a: 10 / regions.length }])),
    cagrBase: Object.fromEntries(regions.map((r) => [r, { seg_a: 0.05 }])),
    ...(opts.geography === undefined ? {} : { marketGeography: opts.geography }),
  },
});

beforeAll(async () => {
  await createUser(db, {
    userId: ANALYST,
    role: "analyst",
    password: testPassword("s2-analyst-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login(ANALYST, testPassword("s2-analyst-123"));
});
afterAll(() => {
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  mock.module("../../app/web-next/lib/llm.ts", () => ({ ...realLlm }));
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S1-only region code round-trip (D-P13)", () => {
  const payload = axisPayload(["emea"], { geography: "global" });

  test("PUT -> read -> parse/normalize all accept the S1-only axis code", async () => {
    const seeded = seedIndustryVersion({ industryId: "ind-s1only", payload });
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    const res = await putScope(opp, { regions: ["emea"], segments: ["seg_a"] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { scope: { regions: string[]; countries: string[] } } };
    expect(body.data.scope.regions).toEqual(["emea"]);
    expect(body.data.scope.countries).toEqual([]);
    expect(readTargetScope(db, opp)?.regions).toEqual(["emea"]);
    const get = await getScope(opp);
    expect(get.status).toBe(200);
    const getBody = (await get.json()) as {
      data: { scope: { regions: string[] }; matrix_regions: Array<{ code: string }> };
    };
    expect(getBody.data.scope.regions).toEqual(["emea"]);
    expect(getBody.data.matrix_regions.map((r) => r.code)).toEqual(["emea"]);

    expect(
      normalizeTargetScopeInput({ regions: ["emea"], segments: [], unit_basis: "usd_m_year" }, { axisCodes: ["emea"] }),
    ).toMatchObject({ regions: ["emea"], countries: [] });
    expect(
      parseTargetScopeJson(
        json({ regions: ["emea"], segments: [], unit_basis: "usd_m_year", set_by: "u", set_at: NOW }),
        { axisCodes: ["emea"] },
      )?.regions,
    ).toEqual(["emea"]);
    // without the axis, the same S1-only code is not a legacy code
    expect(() => normalizeTargetScopeInput({ regions: ["emea"], segments: [], unit_basis: "usd_m_year" })).toThrow(
      TargetScopeValidationError,
    );
  });

  test("legacy 11-code scope remains valid; unmapped stored legacy code is preserved as unresolved", async () => {
    const seeded = seedIndustryVersion({ industryId: "ind-legacy11", payload });
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    const res = await putScope(opp, { regions: ["we", "na"], segments: [] });
    expect(res.status).toBe(200);
    // axis emea has no mapping for 'we': read-time resolver preserves it unresolved.
    const resolved = resolveTargetScopeForAxis({ regions: ["we"], countries: [] }, ["emea"], undefined, {
      marketGeography: "global",
    });
    expect(resolved.unresolvedRegions).toEqual(["we"]);
    expect(resolved.effectiveRegions).toEqual([]);
    // legacy code maps through the bridge when the axis matches
    const mapped = resolveTargetScopeForAxis({ regions: ["kr"], countries: [] }, ["KR"], undefined, {
      marketGeography: "domestic",
    });
    expect(mapped.effectiveRegions).toEqual(["KR"]);
    expect(mapped.legacyRegionAliases).toContainEqual({ from: "kr", to: "KR", reason: "legacy_target_scope_code" });
    // no readable axis keeps today's 11-code behavior
    const noAxis = resolveTargetScopeForAxis({ regions: ["we"], countries: [] }, []);
    expect(noAxis.effectiveRegions).toEqual(["we"]);
    expect(noAxis.unresolvedRegions).toEqual([]);
  });

  test("unlinked target scope keeps legacy 11-code behavior", async () => {
    const opp = ulid();
    db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
      opp,
      "unlinked",
      "scope",
      "identified",
      ANALYST,
      NOW,
    ]);
    expect((await putScope(opp, { regions: ["we"], segments: [] })).status).toBe(200);
    expect(readTargetScope(db, opp)?.regions).toEqual(["we"]);
  });
});

describe("target-scope countries storage + validation (§6.6 (a)/(c))", () => {
  const payload = axisPayload(["north_america", "europe"], { geography: "global" });

  function seedCountries(industryId: string) {
    const seeded = seedIndustryVersion({ industryId, payload });
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "US",
      metric: "size",
      value: 3.1,
    });
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "JP",
      metric: "size",
      value: 1.0,
    });
    return { ...seeded, opp };
  }

  test("countries-only scope (regions=[]) stores target_scope_country and reads back", async () => {
    const { opp } = seedCountries("ind-ctry-a");
    const res = await putScope(opp, { regions: [], countries: ["US"], segments: ["seg_a"] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { scope: { regions: string[]; countries: string[] } } };
    expect(body.data.scope.regions).toEqual([]);
    expect(body.data.scope.countries).toEqual(["US"]);
    const stored = readTargetScope(db, opp);
    expect(stored?.countries).toEqual(["US"]);
    const cRows = db
      .query(
        "SELECT code FROM target_scope_country WHERE scope_id = (SELECT id FROM opportunity_target_scope WHERE opportunity_id = ?)",
      )
      .all(opp) as Array<{ code: string }>;
    expect(cRows.map((r) => r.code)).toEqual(["US"]);
    // the frozen JSON is never written by new writes
    const jsonCol = db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = ?").get(opp) as {
      j: string | null;
    };
    expect(jsonCol.j).toBeNull();
  });

  test("rejects lowercase, not backed, unmapped, outside region, worldwide+country, collision", async () => {
    const { opp } = seedCountries("ind-ctry-b");
    const expectCode = async (body: unknown, code: string) => {
      const res = await putScope(opp, body);
      expect(res.status, code).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code, code).toBe(code);
    };
    await expectCode({ regions: [], countries: ["us"], segments: [] }, "invalid_country_code");
    await expectCode({ regions: [], countries: ["CN"], segments: [] }, "country_not_backed_by_sizing_data");
    await expectCode({ regions: [], countries: ["JP"], segments: [] }, "country_unmapped");
    await expectCode({ regions: ["europe"], countries: ["US"], segments: [] }, "country_not_in_region");
    await expectCode({ regions: ["worldwide"], countries: ["US"], segments: [] }, "invalid_request");
    await expectCode({ regions: ["cn"], countries: ["CN"], segments: [] }, "region_country_namespace_collision");
    await expectCode({ regions: [], countries: [], segments: [] }, "scope_required");
  });

  test("KR namespace: regions=['KR'] + countries=['KR'] allowed with explicit alias; countries cross-check direct path agrees", () => {
    expect(() =>
      normalizeTargetScopeInput(
        { regions: ["KR"], countries: ["KR"], segments: [], unit_basis: "krw_m_year" },
        {
          axisCodes: ["KR"],
          marketGeography: "domestic",
          countryInfo: { backed: ["KR"] },
        },
      ),
    ).not.toThrow();
    const normalized = normalizeTargetScopeInput(
      { regions: ["KR"], countries: ["KR"], segments: [], unit_basis: "krw_m_year" },
      { axisCodes: ["KR"], marketGeography: "domestic", countryInfo: { backed: ["KR"] } },
    );
    expect(normalized.regions).toEqual(["KR"]);
    expect(normalized.countries).toEqual(["KR"]);
    expect(() =>
      normalizeTargetScopeInput(
        { regions: ["cn"], countries: ["CN"], segments: [], unit_basis: "usd_m_year" },
        { axisCodes: ["cn"], countryInfo: { backed: ["CN"] } },
      ),
    ).toThrow(TargetScopeValidationError);
    expect(() =>
      writeTargetScope(
        db,
        "missing-opportunity",
        { regions: [], countries: ["US"], segments: [], unit_basis: "usd_m_year" },
        ANALYST,
        NOW,
      ),
    ).toThrow();
  });

  test("QRY legacy country read fallback: frozen JSON countries read when target_scope_country has no rows", () => {
    const seeded = seedIndustryVersion({ industryId: "ind-ctry-fallback", payload });
    const opp = ulid();
    db.run(
      "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id, target_scope_json) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        opp,
        "legacy",
        "scope",
        "identified",
        ANALYST,
        NOW,
        seeded.industryId,
        seeded.analysisId,
        seeded.versionId,
        json({
          regions: ["north_america"],
          countries: ["US"],
          segments: [],
          unit_basis: "usd_m_year",
          set_by: "u",
          set_at: NOW,
        }),
      ],
    );
    db.run("INSERT INTO opportunity_target_scope (id, opportunity_id, unit_basis, set_by, set_at) VALUES (?,?,?,?,?)", [
      "scope-legacy",
      opp,
      "usd_m_year",
      "u",
      NOW,
    ]);
    db.run("INSERT INTO target_scope_region (id, scope_id, code, position) VALUES (?,?,?,?)", [
      ulid(),
      "scope-legacy",
      "north_america",
      0,
    ]);
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "US",
      metric: "size",
      value: 3.1,
    });
    const scope = readTargetScope(db, opp);
    expect(scope?.countries).toEqual(["US"]);
  });

  test("domestic connected S1 allows only KR region/country, rejects others with 400", async () => {
    const seeded = seedIndustryVersion({
      industryId: "ind-domestic-scope",
      payload: axisPayload(["KR"], { geography: "domestic" }),
    });
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "KR",
      metric: "size",
      value: 10,
      unitCode: "krw_b",
      geography: "domestic",
    });
    const bad = await putScope(opp, { regions: ["we"], segments: [] });
    expect(bad.status).toBe(400);
    const bad2 = await putScope(opp, { regions: ["KR"], countries: ["US"], segments: [] });
    expect(bad2.status).toBe(400);
    const ok = await putScope(opp, { regions: ["KR"], countries: ["KR"], segments: ["seg_a"] });
    expect(ok.status).toBe(200);
    expect(readTargetScope(db, opp)).toMatchObject({ regions: ["KR"], countries: ["KR"] });
  });
});

describe("country-data GET route + read seam (§6.6 (b), §10.4)", () => {
  const industryId = "ind-country-api";
  const seeded = seedIndustryVersion({
    industryId,
    payload: {
      methodology: "systematic-market-sizing v1.3.0",
      matrix: {
        marketGeography: "global",
        anchor: { total: 10, sources: [] },
        regions: [{ code: "north_america", label: "North America", weight: 100 }],
        segments: [{ code: "seg_a", label: "A" }],
        baseline2026: { north_america: { seg_a: 10 } },
        cagrBase: { north_america: { seg_a: 0.05 } },
      },
    },
  });

  test("no country rows => state none, rows [], coverage null", async () => {
    const res = await getCountryData(industryId, `?version_id=${seeded.versionId}&region=north_america`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        state: string;
        rows: unknown[];
        coverage: unknown;
        market_geography: string;
      };
    };
    expect(body.data.state).toBe("none");
    expect(body.data.rows).toEqual([]);
    expect(body.data.coverage).toBeNull();
    expect(body.data.market_geography).toBe("global");
  });

  test("auth: unauthenticated 401, unknown industry/version 404", async () => {
    const unauth = await nextRequest(
      `/api/market-overview/industry/${industryId}/country-data?version_id=${seeded.versionId}`,
      {
        method: "GET",
        headers: {},
      },
    );
    expect(unauth.status).toBe(401);
    const noIndustry = await getCountryData("ind-nope", `?version_id=${seeded.versionId}`);
    expect(noIndustry.status).toBe(404);
    const noVersion = await getCountryData(industryId, "?version_id=ver-nope");
    expect(noVersion.status).toBe(404);
  });

  test("partial coverage: default no rollup; opt-in partial; rows carry stated/derived + redaction", async () => {
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "US",
      metric: "size",
      value: 3.1,
      valueStatus: "stated",
      sourceUrl: "ftp://insecure.example/x",
    });
    insertObs({
      industryId: seeded.industryId,
      analysisId: seeded.analysisId,
      versionId: seeded.versionId,
      iso: "US",
      metric: "cagr",
      value: 8.5,
      unitCode: "pct",
      valueStatus: "derived",
      derivation: "projected from 2024 and 2026",
    });
    db.run(
      `INSERT INTO market_country_label_unresolved (id, industry_id, analysis_id, matrix_version_id, source_label, raw_country_label, capture_batch, reason, payload_json, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        seeded.industryId,
        seeded.analysisId,
        seeded.versionId,
        "Src",
        "Greater China",
        "batch-1",
        "not_country",
        '{"value":99}',
        NOW,
      ],
    );
    const res = await getCountryData(industryId, `?version_id=${seeded.versionId}&region=north_america`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: any };
    expect(body.data.state).toBe("available");
    expect(body.data.coverage).toMatchObject({
      rollup: "none",
      covered: ["US"],
      coverage_basis: "registry_relative",
    });
    expect(body.data.coverage.missing).toContain("CA");
    expect(typeof body.data.coverage.coverage_pct).toBe("number");
    expect(typeof body.data.coverage.registry_version).toBe("string");
    const sizeRow = body.data.rows.find((r: any) => r.metric === "size");
    expect(sizeRow).toMatchObject({ iso_code: "US", value: 3.1, value_status: "stated" });
    expect(sizeRow.unit).toMatchObject({ code: "usd_b", currency: "USD" });
    expect(sizeRow.provenance.source_url).toBeNull(); // non-http(s) scheme redacted
    expect(sizeRow.id).toBeUndefined();
    expect(sizeRow.analysis_id).toBeUndefined();
    expect(sizeRow.matrix_version_id).toBeUndefined();
    expect(body.data.rows.find((r: any) => r.metric === "cagr")).toMatchObject({
      value_status: "derived",
      derivation: "projected from 2024 and 2026",
    });
    expect(body.data.unresolved).toEqual([{ raw_country_label: "Greater China", reason: "not_country" }]);
    expect(body.data.unresolved[0].payload_json).toBeUndefined();

    const optIn = await getCountryData(
      industryId,
      `?version_id=${seeded.versionId}&region=north_america&allow_partial_rollup=true`,
    );
    const optBody = (await optIn.json()) as { data: any };
    expect(optBody.data.coverage.rollup).toBe("partial");

    const filtered = await getCountryData(
      industryId,
      `?version_id=${seeded.versionId}&iso_code=US&metric=cagr&year=2026`,
    );
    const fBody = (await filtered.json()) as { data: any };
    expect(fBody.data.rows).toHaveLength(1);
    expect(fBody.data.rows[0].metric).toBe("cagr");
  });

  test("complete requires set coverage AND reconciliation to published region total", () => {
    // direct pure computeCoverage semantics (F-5/D-16)
    const setOnly = computeCoverage({
      storedIsoCodes: ["BM", "CA", "GL", "PM", "US"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 2,
      publishedRegionTotalB: 10,
      allowPartialRollup: true,
    });
    expect(setOnly.rollup).toBe("partial");
    const complete = computeCoverage({
      storedIsoCodes: ["BM", "CA", "GL", "PM", "US"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 10,
      publishedRegionTotalB: 10,
      allowPartialRollup: true,
    });
    expect(complete.rollup).toBe("complete");
    expect(complete.coverage_basis).toBe("registry_relative");
    expect(complete.registry_version.length).toBeGreaterThan(0);
  });

  test("country options only include stored+backed countries and carry stated/derived", () => {
    const data = readCountryMarketData(db, {
      industryId: seeded.industryId,
      sizingVersionId: seeded.versionId,
      metric: "size",
    });
    expect(data.state).toBe("available");
    const options = buildCountryOptions(
      readCountryMarketData(db, { industryId: seeded.industryId, sizingVersionId: seeded.versionId }).rows,
      readSizingRegions(
        json({
          matrix: {
            regions: [{ code: "north_america", label: "NA", weight: 100 }],
            segments: [{ code: "seg_a", label: "A" }],
          },
        }),
      ).map((r) => r.code),
    );
    expect(options.map((o) => o.iso_code)).toEqual(["US"]);
    expect(options[0].has_size).toBe(true);
    expect(options[0].has_cagr).toBe(true);
  });
});

describe("S2 draft: region axis, country options, coverage, growth proposal", () => {
  const industryId = "ind-draft-s2";
  const seeded = seedIndustryVersion({
    industryId,
    payload: {
      methodology: "systematic-market-sizing v1.3.0",
      matrix: {
        marketGeography: "global",
        anchor: { total: 10, sources: [] },
        regions: [
          { code: "north_america", label: "North America", weight: 60 },
          { code: "emea", label: "EMEA", weight: 40 },
        ],
        segments: [{ code: "seg_a", label: "A" }],
        baseline2026: { north_america: { seg_a: 6 }, emea: { seg_a: 4 } },
        cagrBase: { north_america: { seg_a: 0.06 }, emea: { seg_a: 0.08 } },
      },
    },
  });
  insertObs({
    industryId: seeded.industryId,
    analysisId: seeded.analysisId,
    versionId: seeded.versionId,
    iso: "US",
    metric: "size",
    value: 3.1,
  });
  insertObs({
    industryId: seeded.industryId,
    analysisId: seeded.analysisId,
    versionId: seeded.versionId,
    iso: "US",
    metric: "cagr",
    value: 8.5,
    unitCode: "pct",
    valueStatus: "derived",
  });
  insertObs({
    industryId: seeded.industryId,
    analysisId: seeded.analysisId,
    versionId: seeded.versionId,
    iso: "CA",
    metric: "size",
    value: 1.2,
    valueStatus: "stated",
  });

  test("S1-only region code round-trips through draft response resolved_regions", async () => {
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    expect((await putScope(opp, { regions: ["emea"], segments: ["seg_a"] })).status).toBe(200);
    const res = await postDraft(opp, { allow_partial_rollup: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: any };
    expect(body.data.resolved_regions).toEqual(["emea"]);
    expect(body.data.unresolved_regions).toEqual([]);
    expect(body.data.market_geography).toBe("global");
    expect(body.data.scope_notice).toBeNull();
    expect(body.data.country_options.map((o: any) => o.iso_code).sort()).toEqual(["CA", "US"]);
    expect(body.data.country_options.find((o: any) => o.iso_code === "US").cagr).toMatchObject({
      value: 8.5,
      value_status: "derived",
    });
  });

  test("country selection sets country_tags and rejects unbacked countries with 400", async () => {
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    const bad = await postDraft(opp, { regions: [], countries: ["JP"], segments: ["seg_a"] });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("country_not_backed_by_sizing_data");
    const res = await postDraft(opp, {
      regions: [],
      countries: ["US"],
      segments: ["seg_a"],
      allow_partial_rollup: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: any };
    expect(body.data.resolved_regions).toEqual(["north_america"]);
    expect(body.data.country_values.map((v: any) => v.iso_code)).toEqual(["US"]);
    expect(body.data.coverage).toMatchObject({ rollup: "partial", coverage_basis: "registry_relative" });
    expect(body.data.coverage.covered).toEqual(["CA", "US"]);
    expect(body.data.coverage.missing).toContain("BM");
  });

  test("legacy region alias is explicit and unmapped legacy code is preserved unresolved", async () => {
    const domestic = seedIndustryVersion({
      industryId: "ind-draft-dom",
      payload: axisPayload(["KR"], { geography: "domestic" }),
    });
    const opp = makeOpp(domestic.industryId, domestic.versionId);
    insertObs({
      industryId: domestic.industryId,
      analysisId: domestic.analysisId,
      versionId: domestic.versionId,
      iso: "KR",
      metric: "size",
      value: 10,
      unitCode: "krw_b",
      geography: "domestic",
    });
    expect((await putScope(opp, { regions: ["kr"], segments: ["seg_a"] })).status).toBe(200);
    // stored legacy 'kr' (allowed by the shared validator) resolves to KR with explicit alias
    const res = await postDraft(opp, { regions: ["kr"], segments: ["seg_a"] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: any };
    expect(body.data.resolved_regions).toEqual(["KR"]);
    expect(body.data.legacy_region_aliases).toContainEqual({
      from: "kr",
      to: "KR",
      reason: "legacy_target_scope_code",
    });
    expect(body.data.market_geography).toBe("domestic");
    // non-KR rejected on a domestic linked version
    const badScope = await putScope(opp, { regions: ["we"], segments: [] });
    expect(badScope.status).toBe(400);
    // draft with out-of-scope region also rejected by reachability validation
    const badDraft = await postDraft(opp, { regions: ["we"], segments: [] });
    expect(badDraft.status).toBe(400);

    // Unmapped legacy code on a global axis: preserved in unresolved_regions, excluded
    const opp2 = makeOpp(seeded.industryId, seeded.versionId);
    const unresolvedRes = await postDraft(opp2, { regions: ["we"], segments: ["seg_a"] });
    expect(unresolvedRes.status).toBe(200);
    const ub = (await unresolvedRes.json()) as { data: any };
    expect(ub.data.unresolved_regions).toEqual(["we"]);
    expect(ub.data.resolved_regions).toEqual([]);
  });

  test("deriveGrowthProposal: country cagr path, region fallback label, unresolved exclusion", () => {
    const fn = draftRoute.deriveGrowthProposal;
    const scope = { regions: ["north_america"], countries: ["US"], segments: ["seg_a"] };
    const withCagr = fn(
      {
        resolvedRegions: ["north_america"],
        unresolvedRegions: [],
        countryOptions: [
          {
            iso_code: "US",
            cagr: { value: 8.5, unit: { code: "pct" }, value_status: "derived", provenance: { source_label: "S" } },
            size: { value: 3.1 },
          },
        ],
        growthCells: [{ region: "north_america", segment: "seg_a", cagr: 0.06 }],
      },
      scope,
    );
    expect(withCagr).toMatchObject({
      growth_rate: 0.085,
      source_level: "country",
      country_iso: "US",
      value_status: "derived",
    });
    expect(withCagr?.basis).toContain("US");
    expect(withCagr?.basis).toContain("derived");

    const regionFallback = fn(
      {
        resolvedRegions: ["north_america"],
        unresolvedRegions: [],
        countryOptions: [{ iso_code: "US", cagr: null, size: { value: 3.1 } }],
        growthCells: [{ region: "north_america", segment: "seg_a", cagr: 0.06 }],
      },
      scope,
    );
    expect(regionFallback).toMatchObject({
      growth_rate: 0.06,
      source_level: "region",
      fallback: "country_cagr_missing",
      country_iso: "US",
      region: "north_america",
      segment: "seg_a",
    });

    const unresolved = fn(
      {
        resolvedRegions: [],
        unresolvedRegions: ["emea"],
        countryOptions: [],
        growthCells: [{ region: "emea", segment: "seg_a", cagr: 0.08 }],
      },
      { regions: ["emea"], countries: [], segments: ["seg_a"] },
    );
    expect(unresolved).toBeNull();
  });

  test("country_tags + market_geography persist on entry_market_step", async () => {
    const opp = makeOpp(seeded.industryId, seeded.versionId);
    const put = await nextRequest(`/api/opportunities/${opp}/entry-market-derivation`, {
      method: "PUT",
      headers: { cookie },
      body: json({
        steps: [
          {
            base: "s1_anchor",
            factor: 0.5,
            source: "country share",
            as_of: "2026-06",
            region_tags: ["north_america"],
            segment_tags: ["seg_a"],
            country_tags: ["US"],
          },
        ],
      }),
    });
    expect(put.status).toBe(200);
    const row = db
      .query(
        "SELECT country_tags_json, market_geography FROM entry_market_step WHERE entry_market_id = (SELECT id FROM entry_market WHERE opportunity_id = ?)",
      )
      .get(opp) as { country_tags_json: string | null; market_geography: string | null };
    expect(JSON.parse(row.country_tags_json ?? "[]")).toEqual(["US"]);
    expect(row.market_geography).toBe("global");
    const get = await nextRequest(`/api/opportunities/${opp}/entry-market-derivation`, {
      method: "GET",
      headers: { cookie },
    });
    const body = (await get.json()) as { data: any };
    expect(body.data.derivation.steps[0].country_tags).toEqual(["US"]);
    expect(body.data.market_geography).toBe("global");
  });
});
