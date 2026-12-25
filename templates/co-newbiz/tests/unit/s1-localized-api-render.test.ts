// Server-side rendering of deterministic S1 prose codes at the API/MCP output
// boundary (design 2026-12-16-llm-output-locale §8): GET analysis detail
// renders ProseRef codes and JSON-encoded changelog/confidence_basis columns in
// the resolved request locale, while the stored payload stays untouched.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-localized-api-render.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { encodeProseRef, prose } = await import("../../app/web-next/lib/localization/prose.ts");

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

beforeAll(async () => {
  await createUser(db, {
    userId: "api-render",
    role: "analyst",
    password: testPassword("api-render-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "api-render", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("api-render", testPassword("api-render-12345"));
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function seed(): { analysisId: string; versionId: string; storedPayload: string } {
  const n = ++seq;
  const industryId = `ind-api-render-${n}`.padEnd(26, "x");
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    "S1 렌더 산업",
    "s1 render industry",
    NOW,
  ]);
  const analysisId = `ana-api-render-${n}`.padEnd(26, "x");
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography, output_locale)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [analysisId, industryId, "completed", 8, "v1", "api-render", NOW, NOW, "global", "en"],
  );
  const versionId = `ver-api-render-${n}`.padEnd(26, "x");
  const payload = {
    methodology: "systematic-market-sizing v1.3.0",
    meta: { outputLocale: "en" },
    stepSummaries: [
      {
        step: 2,
        summary: "English model summary",
        source: "llm",
        summaryCodes: [prose("payload.s1.step2.single_source_suffix")],
        pendingInputs: [prose("payload.s1.pending.hops")],
      },
    ],
    matrix: {
      industryLabel: "S",
      provenance: "llm-estimate",
      primarySource: {
        label: "S",
        url: "https://example.com/s",
        origin: "pool",
        raw: { sizeB: 1, year: 2026, sourceType: "web_research" },
        toAnchor2026: { anchorTotal: 1, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 0,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: 0,
          publicationTier: 0,
          identityOrder: 0,
        },
      },
      anchor: { sources: [], total: 1 },
      regions: [
        {
          code: "china",
          label: "중국",
          weight: 100,
          mix: { seg: 100 },
          adjustment: prose("payload.s1.region_note.domestic.single_region", { mode: "none" }),
        },
      ],
      baseline2026: { china: { seg: 1 } },
      cagrBase: { china: { seg: 0.05 } },
      segments: [{ code: "seg", label: "S" }],
      chainGrade: { grade: "C", statisticalHops: 0, note: prose("payload.s1.chain_grade.note") },
      chainDirection: { position: "midstream", note: "Value-chain note", relatedIndustries: [] },
      qualitative: { opportunityFactors: ["Opportunity"], riskFactors: ["Risk"] },
      competitive: { structure: "Competitive structure", players: [] },
      consistency: {
        bottomUpCagr: 5,
        topDownCagr: 5,
        tolerance: prose("payload.s1.tolerance.same_source"),
        warnings: [
          {
            code: "cagr_single_year_period",
            detail: prose("payload.s1.warning.cagr_single_year_period", {
              label: "L",
              droppedCagrPct: 5,
              fromYear: 2025,
              toYear: 2026,
            }),
            section: "consistency",
          },
        ],
      },
      crossValidation: [],
      limitations: [prose("payload.s1.limitations.anchor_unset")],
    },
  };
  const storedPayload = JSON.stringify(payload);
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      versionId,
      analysisId,
      1,
      storedPayload,
      encodeProseRef(prose("payload.s1.changelog.first")),
      "test",
      NOW,
      "U",
      0,
      encodeProseRef(
        prose("payload.s1.confidence_basis.no_chain", { provenance: "llm-estimate", grade: "U", synthesized: "" }),
      ),
    ],
  );
  return { analysisId, versionId, storedPayload };
}

describe("GET analysis detail — deterministic prose rendered server-side", () => {
  test("renders ProseRef codes and encoded columns in the viewer locale (en) and resolves ?locale=ko", async () => {
    const { analysisId, versionId, storedPayload } = seed();
    const enRes = await nextRequest(`/api/market-overview/analyses/${analysisId}`, {
      headers: { cookie, "accept-language": "en-US,en;q=0.9" },
    });
    expect(enRes.status).toBe(200);
    const enBody = (await enRes.json()) as { data: { versions: Array<any> } };
    const v = enBody.data.versions[0];
    expect(v.version_no).toBe(1);
    expect(v.payload.matrix.consistency.tolerance).toBe(
      "Single same-source input · internal consistency check only (not independent verification)",
    );
    expect(v.payload.stepSummaries[0].summaryCodes ?? v.payload.stepSummaries[0].summary).toBeTruthy();
    expect(JSON.stringify(v.payload)).not.toContain('"payload.s1.');
    expect(v.payload.matrix.consistency.warnings[0].detail).toContain("CAGR 5% covers only 2025-2026");
    expect(v.changelog).toBe("Initial analysis (8-step LLM pipeline — estimates, before analyst confirmation)");
    expect(v.confidence_basis).toContain("no_chain_recorded");
    // MCP/API consumers render code objects; the stored immutable row is unchanged.
    expect(JSON.parse(storedPayload).matrix.consistency.tolerance).toEqual({
      code: "payload.s1.tolerance.same_source",
      params: {},
    });
    const dbRow = db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(versionId) as {
      payload: string;
    };
    expect(dbRow.payload).toBe(storedPayload);

    const koRes = await nextRequest(`/api/market-overview/analyses/${analysisId}?locale=ko`, {
      headers: { cookie, "accept-language": "en-US,en;q=0.9" },
    });
    const koBody = (await koRes.json()) as { data: { versions: Array<any> } };
    expect(koBody.data.versions[0].payload.matrix.consistency.tolerance).toContain("같은 출처 단일 입력");
    expect(koBody.data.versions[0].changelog).toContain("최초 분석");
  });

  test("legacy pre-change payload reports legacyProse, recognizes fixed constants and keeps stored Korean prose", async () => {
    const { analysisId } = seed();
    const row = db.query("SELECT id, payload FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
      id: string;
      payload: string;
    };
    const parsed = JSON.parse(row.payload) as any;
    delete parsed.meta;
    parsed.matrix.consistency.tolerance = "같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)";
    parsed.matrix.limitations = ["예전 형식의 한계 설명"];
    parsed.stepSummaries[0].summary = "예전 형식의 요약";
    db.run("UPDATE market_sizing_version SET payload = ? WHERE id = ?", [JSON.stringify(parsed), row.id]);
    const res = await nextRequest(`/api/market-overview/analyses/${analysisId}?locale=en`, {
      headers: { cookie },
    });
    const body = (await res.json()) as { data: { versions: Array<any> } };
    const v = body.data.versions[0];
    expect(v.legacyProse).toMatchObject({ legacy: true, language: "ko" });
    expect(v.legacyProse.fields).toContain("/matrix/limitations/0");
    expect(v.legacyProse.fields).toContain("/stepSummaries/0/summary");
    // Recognized fixed constant is a code, not legacy prose; rendered in en.
    expect(v.legacyProse.fields).not.toContain("/matrix/consistency/tolerance");
    expect(v.payload.matrix.consistency.tolerance).toBe(
      "Single same-source input · internal consistency check only (not independent verification)",
    );
    // Other legacy prose stays stored (rendered as stored by the UI).
    expect(v.payload.matrix.limitations[0]).toBe("예전 형식의 한계 설명");
  });

  test("legacy fixed constants in stored prose are recognized and rendered in the viewer locale", async () => {
    const { analysisId } = seed();
    const row = db.query("SELECT id, payload FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
      id: string;
      payload: string;
    };
    const parsed = JSON.parse(row.payload) as any;
    parsed.matrix.consistency.tolerance = "같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)";
    db.run("UPDATE market_sizing_version SET payload = ? WHERE id = ?", [JSON.stringify(parsed), row.id]);
    const res = await nextRequest(`/api/market-overview/analyses/${analysisId}?locale=en`, {
      headers: { cookie },
    });
    const body = (await res.json()) as { data: { versions: Array<any> } };
    expect(body.data.versions[0].payload.matrix.consistency.tolerance).toBe(
      "Single same-source input · internal consistency check only (not independent verification)",
    );
  });
});
