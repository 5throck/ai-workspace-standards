// S2–S4 multilingual localization wave regression (ADR-0230, design
// 2026-12-19-multilingual-coverage §8 S2-S4): read overlays over
// localized_content for opportunity, capability gap, entry-market aggregate
// and steps, synergy linkage items, route decisions and scores, plus explicit
// ja data-row support while the ja UI catalog is preview-only.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-multilingual-s2-s4-routes.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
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

function insertLocalized(
  entityType: string,
  entityId: string,
  fieldPath: string,
  locale: string,
  content: string,
  provenance = "machine_translated",
): void {
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,0,?,'fresh',?,?,NULL,NULL,'test-localizer',?,NULL,NULL)`,
    [
      ulid(),
      entityType,
      entityId,
      fieldPath,
      locale,
      content,
      provenance,
      `src-${fieldPath}-${locale}`,
      `out-${fieldPath}-${locale}`,
      NOW,
    ],
  );
}

function groundedPayload() {
  return {
    methodology: "systematic-market-sizing v1.3.0",
    meta: { outputLocale: "ko" },
    stepSummaries: [{ step: 1, summary: "시장 요약", source: "llm", pendingInputs: [] }],
    matrix: {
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
      anchor: {
        total: 4,
        sources: [
          {
            label: "Verified web source",
            estimate: 4,
            status: "consensus",
            note: "근거",
            sourceUrl: "https://example.com/verified",
          },
        ],
      },
      segments: [{ code: "seg_a", label: "세그먼트A" }],
      regions: [{ code: "china", label: "중국", weight: 100, mix: { seg_a: 100 }, adjustment: "근거" }],
      baseline2026: { china: { seg_a: 4 } },
      cagrBase: { china: { seg_a: 0.05 } },
      chainGrade: { grade: "C", statisticalHops: 0, note: "테스트" },
      chainDirection: {
        position: "midstream",
        note: "value chain note KR",
        relatedIndustries: [{ relation: "전방", name: "Related", note: "related note KR" }],
      },
      competitive: { structure: "competitive structure KR", players: [] },
      qualitative: { opportunityFactors: ["기회 요인 KR"], riskFactors: ["위험 요인 KR"] },
      consistency: { bottomUpCagr: 5, topDownCagr: 5, tolerance: "tolerance KR", warnings: [] },
      externalForecast: {
        sourceLabel: "External",
        targetYear: 2030,
        marketSize: 5,
        gapAnalysis: "external gap analysis KR",
        newDrivers: ["new driver KR"],
      },
      crossValidation: [],
      limitations: ["한계 KR"],
    },
  };
}

interface OppFixture {
  industryId: string;
  analysisId: string;
  versionId: string;
  oppId: string;
}

function seedOpportunity(opts: { capabilityGap?: unknown; sketch?: unknown } = {}): OppFixture {
  const n = ++seq;
  const industryId = `ind-s2s4-${n}`.padEnd(26, "x");
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    "테스트 산업",
    "test industry",
    NOW,
  ]);
  const analysisId = `ana-s2s4-${n}`.padEnd(26, "x");
  db.run(
    `INSERT INTO market_sizing_analysis
      (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography, output_locale)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [analysisId, industryId, "completed", 8, "v1", "test", NOW, NOW, "global", "ko"],
  );
  const versionId = `ver-s2s4-${n}`.padEnd(26, "x");
  const payload = groundedPayload();
  db.run(
    `INSERT INTO market_sizing_version
      (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [versionId, analysisId, 1, JSON.stringify(payload), "v1", "test", NOW, "C", 0, "basis"],
  );
  const oppId = `opp-s2s4-${n}`.padEnd(26, "x");
  db.run(
    `INSERT INTO opportunity
      (id, project_id, name, market_scope, industry_id, value_chain_node, market_size_krw_m, growth_rate,
       attractiveness_score, synergy_score, synergy_rationale, status, rationale, capability_gap_json, sketch_json,
       sizing_analysis_id, sizing_version_id, created_by, created_at)
     VALUES (?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      oppId,
      "테스트 기회",
      industryId,
      industryId,
      "midstream",
      4,
      0.05,
      70,
      60,
      "시너지 근거 KR",
      "selected",
      "기회 근거 KR",
      opts.capabilityGap ? JSON.stringify(opts.capabilityGap) : null,
      opts.sketch ? JSON.stringify(opts.sketch) : null,
      analysisId,
      versionId,
      "test",
      NOW,
    ],
  );
  return { industryId, analysisId, versionId, oppId };
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s2s4-locale",
    role: "analyst",
    password: testPassword("s2s4-locale-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s2s4-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s2s4-locale", testPassword("s2s4-locale-123"));
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S2 opportunity narrative overlays", () => {
  test("GET /api/opportunities overlays rationale and synergy_rationale with _localization", async () => {
    const { oppId } = seedOpportunity();
    insertLocalized("opportunity", oppId, "/rationale", "en", "English opportunity rationale");
    insertLocalized("opportunity", oppId, "/synergy_rationale", "en", "English synergy rationale");
    const res = await nextRequest("/api/opportunities?locale=en", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, any>> };
    const row = body.data.find((r) => r.id === oppId);
    expect(row?.rationale).toBe("English opportunity rationale");
    expect(row?.synergy_rationale).toBe("English synergy rationale");
    expect(row?._localization?.requested).toBe("en");
    expect(row?._localization?.served["/rationale"]).toBe("en");
  });

  test("GET /api/opportunities/:id overlays and reports source fallback", async () => {
    const { oppId } = seedOpportunity();
    insertLocalized("opportunity", oppId, "/rationale", "en", "English detail rationale");
    const res = await nextRequest(`/api/opportunities/${oppId}?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, any> };
    expect(body.data.rationale).toBe("English detail rationale");
    expect(body.data.synergy_rationale).toBe("시너지 근거 KR");
    expect(body.data._localization?.served["/rationale"]).toBe("en");
    expect(body.data._localization?.fallbacks).toContain("/synergy_rationale");
  });

  test("ja data rows overlay through the same read path", async () => {
    const { oppId } = seedOpportunity();
    insertLocalized("opportunity", oppId, "/rationale", "ja", "日本語の機会根拠");
    const res = await nextRequest(`/api/opportunities/${oppId}?locale=ja`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, any> };
    expect(body.data.rationale).toBe("日本語の機会根拠");
    expect(body.data._localization?.served["/rationale"]).toBe("ja");
  });
});

describe("S2/S3 capability gap overlay and deterministic prose", () => {
  test("GET capability-gap localizes stored register rows and seeded notes without Hangul in en", async () => {
    const gap = {
      rows: [
        {
          id: ulid(),
          capability: "정밀 가공",
          source: "manual",
          requiredNote: "필수 공정",
          necessity: "essential",
          necessityScopeNote: "",
          held: { status: "none", holders: [], evidence: "근거" },
          resolution: null,
          note: "보완 필요",
          requiredLevel: "높음",
          currentLevel: "중간",
          attainability: {
            closingCostKrwM: null,
            monthsToAttain: null,
            grade: null,
            rationale: "외부 조달 가능",
            evidence: [],
            draftedBy: null,
            confirmedBy: null,
            confirmedAt: null,
          },
        },
      ],
      updatedAt: NOW,
    };
    const { oppId } = seedOpportunity({ capabilityGap: gap, sketch: { requiredCapabilities: ["추가 역량"] } });
    const rowId = gap.rows[0]!.id;
    insertLocalized("opportunity_capability_gap", oppId, "/rows/0/capability", "en", "Precision machining");
    insertLocalized("opportunity_capability_gap", oppId, "/rows/0/requiredNote", "en", "Required process");
    insertLocalized("opportunity_capability_gap", oppId, "/rows/0/note", "en", "Needs improvement");
    insertLocalized("opportunity_capability_gap", oppId, "/rows/0/attainability/rationale", "en", "External sourcing");
    const res = await nextRequest(`/api/opportunities/${oppId}/capability-gap?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, any> };
    const storedRow = body.data.rows.find((r: { id: string }) => r.id === rowId);
    expect(storedRow?.capability).toBe("Precision machining");
    expect(storedRow?.requiredNote).toBe("Required process");
    expect(storedRow?.note).toBe("Needs improvement");
    expect(storedRow?.attainability?.rationale).toBe("External sourcing");
    const seeded = body.data.rows.find((r: { source: string }) => r.source === "s2_sketch");
    expect(seeded?.requiredNote).toBe("Derived from the requiredCapabilities of the S2 business model sketch");
    expect(body.data.internalAssessmentNote).toContain("Internal (own-company only) capability assessment");
    expect(body.data._localization?.requested).toBe("en");
    expect(body.data._localization?.fallbacks).toContain("/rows/0/requiredLevel");
    // Seed notes and translated stored fields contain no untranslated Korean.
    expect(body.data.internalAssessmentNote).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(seeded?.requiredNote).not.toMatch(/[\uAC00-\uD7A3]/);
  });
});

describe("S2 entry-market aggregate and step overlays", () => {
  test("GET entry-market-derivation overlays market_brief and step notes", async () => {
    const { oppId, versionId } = seedOpportunity();
    const emId = ulid();
    db.run(
      `INSERT INTO entry_market (id, opportunity_id, sizing_version_id, market_brief, currency, growth_rate, set_by, set_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [emId, oppId, versionId, "진입 시장 개요 KR", "USD", 0.1, "test", NOW],
    );
    const stepId = ulid();
    db.run(
      `INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of, note)
       VALUES (?,?,?,?,?,?,?,?)`,
      [stepId, emId, 0, "s1_anchor", 0.5, "web", "2026", "지역 비중 근거 KR"],
    );
    insertLocalized("entry_market", emId, "/market_brief", "en", "English entry market brief");
    insertLocalized("entry_market_step", stepId, "/note", "en", "English step note");
    const res = await nextRequest(`/api/opportunities/${oppId}/entry-market-derivation?locale=en`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, any> };
    expect(body.data.market_brief).toBe("English entry market brief");
    expect(body.data.derivation?.steps?.[0]?.note).toBe("English step note");
    expect(body.data.derivation?.steps?.[0]?._localization?.served["/note"]).toBe("en");
    expect(body.data._localization?.served["/market_brief"]).toBe("en");
  });
});

describe("S3 synergy linkage item overlay", () => {
  test("GET synergy analysis localizes human-curated linkage rows", async () => {
    const { oppId } = seedOpportunity();
    const companyId = ulid();
    db.run("INSERT INTO md_company (id, name_ko, dart_corp_code, created_at) VALUES (?,?,?,?)", [
      companyId,
      "테스트 회사",
      null,
      NOW,
    ]);
    const analysisId = ulid();
    db.run(
      `INSERT INTO synergy_analysis (id, company_id, status, current_step, created_by, created_at, opportunity_id)
       VALUES (?,?,?,?,?,?,?)`,
      [analysisId, companyId, "completed", 5, "test", NOW, oppId],
    );
    const versionId = ulid();
    db.run(
      `INSERT INTO synergy_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [
        versionId,
        analysisId,
        1,
        JSON.stringify({
          meta: { outputLocale: "ko" },
          marketLinkage: { synergyAreas: [], marketSummaries: [] },
          shortList: [],
          stepSummaries: [],
        }),
        "v1",
        "test",
        NOW,
      ],
    );
    const itemId = ulid();
    db.run(
      `INSERT INTO synergy_linkage_item (id, analysis_id, area, synergy_type, rationale, opportunity, risk, sources_json, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [itemId, analysisId, "공급망 시너지", "cost", "물류 공유 근거", "원가 절감", "통합 비용", null, "test", NOW],
    );
    insertLocalized("synergy_linkage_item", itemId, "/area", "en", "Supply-chain synergy");
    insertLocalized("synergy_linkage_item", itemId, "/rationale", "en", "Shared logistics rationale");
    insertLocalized("synergy_linkage_item", itemId, "/opportunity", "en", "Cost savings");
    insertLocalized("synergy_linkage_item", itemId, "/risk", "en", "Integration cost");
    const res = await nextRequest(`/api/synergy/analyses/${analysisId}?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { versions: Array<{ payload: any }> } };
    const areas = body.data.versions[0]!.payload.marketLinkage.synergyAreas as Array<Record<string, any>>;
    const human = areas.find((a) => a.origin === "human");
    expect(human?.area).toBe("Supply-chain synergy");
    expect(human?.rationale).toBe("Shared logistics rationale");
    expect(human?.opportunity).toBe("Cost savings");
    expect(human?.risk).toBe("Integration cost");
    expect(human?._localization?.served["/area"]).toBe("en");
  });
});

describe("S4 route decision and score overlays", () => {
  test("GET route-decision localizes rationale, alternatives and score evidence notes", async () => {
    const { oppId } = seedOpportunity();
    const decisionId = ulid();
    db.run(
      `INSERT INTO route_decision
        (id, opportunity_id, track, sub_track, rationale, alternatives_considered, decided_by, decided_at,
         intent, override_flagged, staging_recommended, total_score, status, is_current, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        decisionId,
        oppId,
        "greenfield",
        "intra_venture",
        "직접 진출 근거 KR",
        "JV 검토 KR",
        "test",
        NOW,
        "integration",
        0,
        null,
        2.6,
        "final",
        1,
        NOW,
      ],
    );
    const scoreId = ulid();
    db.run(
      `INSERT INTO route_decision_score (id, decision_id, intent, criterion, score, evidence_note, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [scoreId, decisionId, "integration", "control_need", 3, "통제 필요성 근거 KR", NOW],
    );
    insertLocalized("route_decision", decisionId, "/rationale", "en", "Direct entry rationale EN");
    insertLocalized("route_decision", decisionId, "/alternatives_considered", "en", "JV considered EN");
    insertLocalized("route_decision_score", scoreId, "/evidence_note", "ja", "統制必要度の根拠");
    const res = await nextRequest(`/api/opportunities/${oppId}/route-decision?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { decisions: Array<Record<string, any>> } };
    const decision = body.data.decisions[0]!;
    expect(decision.rationale).toBe("Direct entry rationale EN");
    expect(decision.alternatives_considered).toBe("JV considered EN");
    expect(decision._localization?.served["/rationale"]).toBe("en");
    // ja row exists but requested en -> fallback to source ko (en fallback chain does not include ja)
    expect(decision.scores[0].evidence_note).toBe("통제 필요성 근거 KR");
    expect(decision.scores[0]._localization?.fallbacks).toContain("/evidence_note");

    const jaRes = await nextRequest(`/api/opportunities/${oppId}/route-decision?locale=ja`, { headers: { cookie } });
    expect(jaRes.status).toBe(200);
    const jaBody = (await jaRes.json()) as { data: { decisions: Array<Record<string, any>> } };
    expect(jaBody.data.decisions[0]!.scores[0].evidence_note).toBe("統制必要度の根拠");
    expect(jaBody.data.decisions[0]!.scores[0]._localization?.served["/evidence_note"]).toBe("ja");
  });
});
