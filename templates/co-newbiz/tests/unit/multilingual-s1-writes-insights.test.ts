// S1 closures for the multilingual wave (ADR-0230, design
// 2026-12-19-multilingual-coverage §8 S1): insights route overlays version
// narrative instead of bypassing localization; seed / competitive /
// corrections write paths carry meta.outputLocale and capture output_locale.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-multilingual-s1-writes.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
const LLM_ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"] as const;
const LLM_ENV_ORIGINALS = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const k of LLM_ENV_KEYS) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const NOW = new Date().toISOString();
let cookie = "";
let seq = 0;

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function groundedMatrix() {
  return {
    industryLabel: "테스트 산업",
    provenance: "llm-estimate",
    marketGeography: "global",
    primarySource: {
      label: "Verified web source",
      url: "https://example.com/verified",
      origin: "pool",
      raw: { sizeB: 4, year: 2026, sourceType: "generic_web" },
      toAnchor2026: { anchorTotal: 4, method: "same_year", factor: 1 },
    },
    segments: [
      { code: "seg_a", label: "Segment A" },
      { code: "seg_b", label: "Segment B" },
    ],
    anchor: {
      sources: [{ label: "Verified web source", estimate: 4, status: "consensus", note: "anchor note" }],
      total: 4,
    },
    regions: [
      {
        code: "china",
        label: "China",
        weight: 50,
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "Prior note EN",
        valueOrigin: "llm",
      },
      {
        code: "apac_ex_china",
        label: "APAC ex China",
        weight: 50,
        mix: { seg_a: 50, seg_b: 50 },
        adjustment: "Prior note EN",
        valueOrigin: "llm",
      },
    ],
    baseline2026: {
      china: { seg_a: 1, seg_b: 1 },
      apac_ex_china: { seg_a: 1, seg_b: 1 },
    },
    cagrBase: {
      china: { seg_a: 0.05, seg_b: 0.05 },
      apac_ex_china: { seg_a: 0.05, seg_b: 0.05 },
    },
    chainGrade: { grade: "C", statisticalHops: 0, note: "chain grade note" },
    chainDirection: {
      position: "midstream",
      note: "value chain note KR",
      relatedIndustries: [{ relation: "forward", name: "Related", note: "related note KR" }],
    },
    qualitative: { opportunityFactors: ["opportunity factor KR"], riskFactors: ["risk factor KR"] },
    consistency: { bottomUpCagr: 5, topDownCagr: 5, tolerance: "tolerance KR" },
    crossValidation: [],
    limitations: ["limitation KR"],
    externalForecast: {
      sourceLabel: "External",
      targetYear: 2030,
      marketSize: 5,
      gapAnalysis: "external gap analysis KR",
      newDrivers: ["new driver KR"],
    },
  };
}

function seedAnalysis(status = "completed"): { analysisId: string; versionId: string; industryId: string } {
  const n = ++seq;
  const industryId = `ind-s1w-${n}`.padEnd(26, "x");
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    "테스트 산업",
    "test industry",
    NOW,
  ]);
  const analysisId = `ana-s1w-${n}`.padEnd(26, "x");
  db.run(
    `INSERT INTO market_sizing_analysis
      (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography, output_locale)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      analysisId,
      industryId,
      status,
      status === "completed" ? 8 : 0,
      "v1",
      "test",
      NOW,
      status === "completed" ? NOW : null,
      "global",
      "ko",
    ],
  );
  const versionId = `ver-s1w-${n}`.padEnd(26, "x");
  const payload = {
    methodology: "systematic-market-sizing v1.3.0",
    meta: { outputLocale: "ko" },
    stepSummaries: [
      { step: 3, summary: "Step 3 summary", source: "llm", pendingInputs: [] },
      { step: 4, summary: "Step 4 summary", source: "llm", pendingInputs: [] },
      { step: 5, summary: "Step 5 summary", source: "llm", pendingInputs: [] },
    ],
    matrix: groundedMatrix(),
  };
  db.run(
    `INSERT INTO market_sizing_version
      (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [versionId, analysisId, 1, JSON.stringify(payload), "v1", "test", NOW, "C", 0, "basis"],
  );
  return { analysisId, versionId, industryId };
}

function localized(entityType: string, entityId: string, fieldPath: string, locale: string, content: string): void {
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,NULL,NULL,'test-localizer',?,NULL,NULL)`,
    [ulid(), entityType, entityId, fieldPath, locale, content, `s-${fieldPath}`, `o-${fieldPath}`, NOW],
  );
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s1-writes-locale",
    role: "analyst",
    password: testPassword("s1-writes-locale-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s1-writes-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s1-writes-locale", testPassword("s1-writes-locale-123"));
});

afterAll(() => {
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S1 insights route overlay", () => {
  test("GET /api/market-overview/insights overlays market_sizing_version narrative", async () => {
    const { versionId, industryId } = seedAnalysis();
    localized("market_sizing_version", versionId, "/matrix/externalForecast/gapAnalysis", "en", "English gap analysis");
    localized("market_sizing_version", versionId, "/matrix/externalForecast/newDrivers/0", "en", "English new driver");
    localized("market_sizing_version", versionId, "/matrix/qualitative/opportunityFactors/0", "en", "English factor");
    localized("market_sizing_version", versionId, "/matrix/chainDirection/note", "en", "English chain note");

    const res = await nextRequest("/api/market-overview/insights?locale=en", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { insights: Array<Record<string, any>> } };
    const insight = body.data.insights.find((i) => i.industry_id === industryId);
    expect(insight?.external_forecast?.gap_analysis).toBe("English gap analysis");
    expect(insight?.external_forecast?.new_drivers?.[0]).toBe("English new driver");
    expect(insight?.opportunity_factors?.[0]).toBe("English factor");
    expect(insight?.chain_direction?.note).toBe("English chain note");
    expect(insight?.risk_factors?.[0]).toBe("risk factor KR");
    const meta = insight?._localization as {
      requested: string;
      served: Record<string, string>;
      fallbacks: string[];
    };
    expect(meta.requested).toBe("en");
    expect(meta.served["/matrix/externalForecast/gapAnalysis"]).toBe("en");
    expect(meta.served["/matrix/chainDirection/note"]).toBe("en");
    expect(meta.fallbacks).toContain("/matrix/qualitative/riskFactors/0");
  });
});

describe("S1 write paths capture meta.outputLocale and analysis output_locale", () => {
  test("seed writes meta.outputLocale and updates output_locale", async () => {
    const { analysisId } = seedAnalysis("in_progress");
    const res = await nextRequest(`/api/market-overview/analyses/${analysisId}/seed?locale=en`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(groundedMatrix()),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { version_id: string } };
    const payload = JSON.parse(
      (
        db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(body.data.version_id) as {
          payload: string;
        }
      ).payload,
    ) as { meta?: { outputLocale?: string } };
    expect(payload.meta?.outputLocale).toBe("en");
    const analysis = db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    };
    expect(analysis.output_locale).toBe("en");
    const sourceRows = db
      .query(
        "SELECT COUNT(*) AS c FROM localized_content WHERE entity_type = 'market_sizing_version' AND entity_id = ? AND locale = 'en'",
      )
      .get(body.data.version_id) as { c: number };
    expect(sourceRows.c).toBeGreaterThan(0);
  });

  test("competitive writes meta.outputLocale and updates output_locale", async () => {
    const { analysisId } = seedAnalysis();
    const res = await nextRequest(`/api/market-overview/analyses/${analysisId}/competitive?locale=en`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        structure: "Fragmented market",
        players: [{ name: "Player A", tier: "leader", note: "Strong service", share_pct: 20 }],
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { version_id: string } };
    const payload = JSON.parse(
      (
        db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(body.data.version_id) as {
          payload: string;
        }
      ).payload,
    ) as { meta?: { outputLocale?: string } };
    expect(payload.meta?.outputLocale).toBe("en");
    const analysis = db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    };
    expect(analysis.output_locale).toBe("en");
  });

  test("corrections writes English deterministic prose, meta.outputLocale and updates output_locale", async () => {
    const { analysisId } = seedAnalysis();
    const res = await nextRequest(`/api/market-overview/analyses/${analysisId}/corrections?locale=en`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        base_version_no: 1,
        reason: "Confirmed market share is higher",
        changes: [{ kind: "weight", region: "china", to: 60 }],
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { version_id: string; version_no: number; changelog: string } };
    expect(body.data.version_no).toBe(2);
    expect(body.data.changelog).toContain("human corrections");
    expect(body.data.changelog).not.toMatch(/[\uAC00-\uD7A3]/);
    const row = db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(body.data.version_id) as {
      payload: string;
    };
    const payload = JSON.parse(row.payload) as {
      meta?: { outputLocale?: string };
      matrix: { regions: Array<{ code: string; adjustment?: string }> };
      stepSummaries: Array<{ step: number; summary: string }>;
    };
    expect(payload.meta?.outputLocale).toBe("en");
    const china = payload.matrix.regions.find((r) => r.code === "china");
    expect(china?.adjustment).toContain("Human correction:");
    const step5 = payload.stepSummaries.find((s) => s.step === 5);
    expect(step5?.summary).toContain("Human correction v2");
    expect(step5?.summary).not.toMatch(/[\uAC00-\uD7A3]/);
    const analysis = db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    };
    expect(analysis.output_locale).toBe("en");
  });
});
