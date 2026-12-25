// POST /api/synergy/analyses/[id]/rescore — ADR-0182 legacy-scheme conversion.
// A legacy 4-factor stored payload, when rescoured, gains the capability
// coverage factor (current scheme), appends a NEW version (append-only), and
// follows the rerun rule for the opportunity recommendation: a changed score
// invalidates the person's confirmation, the same score keeps it.
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { ulid } from "../../db/lib/ulid.ts";

const TEST_DB_PATH = testDataPath("test-synergy-rescore.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
// Hermetic: the rescore rerun must not dial the real LLM from the dev .env —
// with `bun test --isolate` this file runs in a fresh env and the rerun made
// a real ~5s LLM call that timed out. Same guard the other route suites set.
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const NOW = "2026-10-18T00:00:00Z";
let cookie = "";
let oppId = "";
let synId = "";
// DEC-20261104-06 — additional S1 markets seeded per bottomUpCagr case (item B
// conversion seam, observed end-to-end through the rescored factors): -100
// (the degenerate defect), 6.9 (healthy), 1500 (range-sanity garbage), 0.8
// (sub-1 pct point the old heuristic misread as a fraction).
let sidNeg = "";
let sidHealthy = "";
let sidGarbage = "";
let sidSubOne = "";

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "rescore-test",
    role: "analyst",
    password: testPassword("rescore-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "rescore-test", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await loginCookie("rescore-test", testPassword("rescore-12345"));

  // completed S1 market the rescore reads (same query as the pipeline)
  const indId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    indId,
    "휴머노이드 로봇",
    "Humanoid robot",
    NOW,
  ]);
  const msId = ulid();
  const msVerId = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [msId, indId, "completed", "test", NOW, NOW],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [
      msVerId,
      msId,
      1,
      JSON.stringify({
        matrix: {
          consistency: { bottomUpCagr: 12 },
          chainDirection: { relatedIndustries: [] },
          primarySource: {
            label: "Verified web source",
            url: "https://example.com/verified",
            origin: "pool",
            raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
          },
        },
      }),
      "test",
      NOW,
    ],
  );

  // opportunity with a judged capability register (coverage 50, essential 100 → blended 75)
  oppId = ulid();
  const gapJson = JSON.stringify({
    rows: [
      { id: "g1", capability: "정밀 감속기", necessity: "essential", held: { status: "leading", evidence: "보유" } },
      { id: "g2", capability: "유통 채널", necessity: "", held: { status: "none", evidence: "없음" } },
    ],
    updatedAt: NOW,
  });
  db.run(
    "INSERT INTO opportunity (id, name, status, market_scope, synergy_score, synergy_rationale, synergy_score_confirmed_at, synergy_score_confirmed_by, capability_gap_json, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [
      oppId,
      "재계산 기회",
      "assessed",
      "휴머노이드 로봇",
      50,
      "구 확정 근거",
      NOW,
      "test-owner",
      gapJson,
      "test",
      NOW,
      indId,
      msId,
      msVerId,
    ],
  );

  // legacy 4-factor analysis (no capability_coverage factor) linked to it
  synId = ulid();
  db.run(
    "INSERT INTO synergy_analysis (id, company_id, status, current_step, created_by, created_at, opportunity_id) VALUES (?,?,?,?,?,?,?)",
    [synId, "md-synergy-registry-sentinel", "completed", 5, "test", NOW, oppId],
  );
  const legacyPayload = JSON.stringify({
    synergyScore: 47,
    synergyRationale: "구 체계 산출",
    synergyScoreFactors: [
      {
        key: "market_attractiveness",
        label: "시장 매력도",
        value: 28,
        weight: 0.35,
        baseWeight: 0.35,
        note: "구 체계",
      },
      { key: "industry_match", label: "산업·역량 교집합", value: 17, weight: 0.3, baseWeight: 0.3, note: "구 체계" },
      { key: "financial_capacity", label: "재무 여력", value: 77, weight: 0.2, baseWeight: 0.2, note: "구 체계" },
      { key: "scope_match", label: "기회-시장 일치도", value: 100, weight: 0.15, baseWeight: 0.15, note: "구 체계" },
    ],
    scoreAdjustment: null,
    financialStrengths: ["정밀 가공"],
    marketLinkage: {
      marketSummaries: [],
      synergyAreas: [
        {
          area: "정밀 감속기 공동 개발",
          synergyType: "기술·역량",
          rationale: "r",
          opportunity: "o",
          risk: "k",
          sources: [],
        },
      ],
    },
  });
  db.run(
    "INSERT INTO synergy_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [ulid(), synId, 1, legacyPayload, "test", NOW],
  );

  // DEC-20261104-06 — one market+opportunity+legacy analysis per bottomUpCagr
  // case; the opportunity's market_scope exact-matches its industry so the
  // rescore's pickMarket selects it from the shared completed-markets list.
  const seedCagrCase = (industryName: string, bottomUpCagr: number): string => {
    const indId = ulid();
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      indId,
      industryName,
      industryName,
      NOW,
    ]);
    const msId = ulid();
    const msVerId = ulid();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
      [msId, indId, "completed", "test", NOW, NOW],
    );
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [
        msVerId,
        msId,
        1,
        JSON.stringify({
          matrix: {
            consistency: { bottomUpCagr },
            chainDirection: { relatedIndustries: [] },
            primarySource: {
              label: "Verified web source",
              url: "https://example.com/verified",
              origin: "pool",
              raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
            },
          },
        }),
        "test",
        NOW,
      ],
    );
    const oid = ulid();
    db.run(
      "INSERT INTO opportunity (id, name, status, market_scope, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id) VALUES (?,?,?,?,?,?,?,?,?)",
      [oid, `${industryName} 기회`, "assessed", industryName, "test", NOW, indId, msId, msVerId],
    );
    const sid = ulid();
    db.run(
      "INSERT INTO synergy_analysis (id, company_id, status, current_step, created_by, created_at, opportunity_id) VALUES (?,?,?,?,?,?,?)",
      [sid, "md-synergy-registry-sentinel", "completed", 5, "test", NOW, oid],
    );
    db.run(
      "INSERT INTO synergy_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [
        ulid(),
        sid,
        1,
        JSON.stringify({
          synergyScore: 40,
          synergyScoreFactors: [],
          financialStrengths: [],
          marketLinkage: { synergyAreas: [] },
        }),
        "test",
        NOW,
      ],
    );
    return sid;
  };
  sidNeg = seedCagrCase("성장 정체 부품 산업", -100);
  sidHealthy = seedCagrCase("저성장 성숙 산업", 6.9);
  sidGarbage = seedCagrCase("이상치 성장률 산업", 1500);
  sidSubOne = seedCagrCase("초저성장 산업", 0.8);
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("POST /api/synergy/analyses/[id]/rescore (legacy → current scheme)", () => {
  test("401 anonymous / 404 unknown analysis", async () => {
    expect((await nextRequest(`/api/synergy/analyses/x/rescore`, { method: "POST", body: "{}" })).status).toBe(401);
    expect(
      (await nextRequest(`/api/synergy/analyses/x/rescore`, { method: "POST", headers: { cookie }, body: "{}" }))
        .status,
    ).toBe(404);
  });

  test("400 for an analysis without an opportunity", async () => {
    const freeId = ulid();
    db.run(
      "INSERT INTO synergy_analysis (id, company_id, status, current_step, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [freeId, "md-synergy-registry-sentinel", "completed", 5, "test", NOW],
    );
    db.run(
      "INSERT INTO synergy_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [ulid(), freeId, 1, JSON.stringify({ synergyScore: 40 }), "test", NOW],
    );
    const res = await nextRequest(`/api/synergy/analyses/${freeId}/rescore`, {
      method: "POST",
      headers: { cookie },
      body: "{}",
    });
    expect(res.status).toBe(400);
  });

  test("converts the legacy payload: new version carries the capability factor and the recommendation follows the rerun rule", async () => {
    const res = await nextRequest(`/api/synergy/analyses/${synId}/rescore`, {
      method: "POST",
      headers: { cookie },
      body: "{}",
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.versionNo).toBe(2);

    // The appended version is the current scheme: capability_coverage present,
    // weights renormalized to 1, and the old four are recomputed — not copied.
    const stored = JSON.parse(
      db.query("SELECT payload FROM synergy_version WHERE analysis_id = ? AND version_no = 2").get(synId).payload,
    );
    const keys = stored.synergyScoreFactors.map((f: { key: string }) => f.key);
    expect(keys).toContain("capability_coverage");
    const wsum = stored.synergyScoreFactors
      .filter((f: { value: unknown }) => f.value !== null)
      .reduce((s: number, f: { weight: number }) => s + f.weight, 0);
    expect(wsum).toBeCloseTo(1, 5);
    expect(stored.capabilityCoverage).not.toBeNull();
    expect([typeof stored.synergyScore, stored.synergyScore === null ? "null" : "number"]).toContain("number");

    // The opportunity recommendation was re-recorded from the new payload, and
    // the person's 50 confirmation is invalidated iff the score changed.
    const opp = db
      .query("SELECT synergy_score, synergy_score_confirmed_at FROM opportunity WHERE id = ?")
      .get(oppId) as { synergy_score: number; synergy_score_confirmed_at: string | null };
    expect(opp.synergy_score).toBe(stored.synergyScore);
    if (stored.synergyScore !== 50) expect(opp.synergy_score_confirmed_at).toBeNull();
    else expect(opp.synergy_score_confirmed_at).not.toBeNull();
  });

  test("the scoreEval tab exposes the conversion only for legacy payloads", () => {
    const tabs = readFileSync("app/web-next/components/stages/synergy/SynergyTabs.tsx", "utf8");
    expect(tabs).toContain('t("recomputeUnderTheCurrentScheme")'); // i18n: stages.s3.*
    expect(tabs).toContain('!storedFactors.some((f) => f?.key === "capability_coverage")');
    const route = readFileSync("app/web-next/app/api/synergy/analyses/[id]/rescore/route.ts", "utf8");
    expect(route).toContain("requireBusinessActor");
  });
});

// DEC-20261104-06 — the bottomUpCagr unit contract observed END-TO-END: the
// stored pct-point value passes the toCagrFraction seam (unconditional /100 +
// range sanity) and the market_attractiveness guard excludes non-positive or
// out-of-range growth instead of clamping to a fabricated 0/100.
describe("bottomUpCagr unit conversion → market factor (item B + C)", () => {
  const INVALID_NOTE = "성장률 비정상/비양수 — 시장 매력도 팩터 미반영";

  const rescoredFactors = async (sid: string) => {
    const res = await nextRequest(`/api/synergy/analyses/${sid}/rescore`, {
      method: "POST",
      headers: { cookie },
      body: "{}",
    });
    expect(res.status).toBe(201);
    const stored = JSON.parse(
      db.query("SELECT payload FROM synergy_version WHERE analysis_id = ? AND version_no = 2").get(sid).payload,
    ) as {
      synergyScore: number | null;
      synergyScoreFactors: Array<{ key: string; value: number | null; weight: number; note: string }>;
    };
    return { stored, mkt: stored.synergyScoreFactors.find((f) => f.key === "market_attractiveness")! };
  };

  test("stored bottomUpCagr -100 (pct) → fraction -1.0 → factor EXCLUDED with the fail-closed note", async () => {
    const { stored, mkt } = await rescoredFactors(sidNeg);
    expect(mkt.value).toBeNull();
    expect(mkt.weight).toBe(0);
    expect(mkt.note).toBe(INVALID_NOTE);
    // with only scope_match usable (< MIN_FACTORS) the score fails closed too
    expect(stored.synergyScore).toBeNull();
  });

  test("stored bottomUpCagr 6.9 (pct) → fraction 0.069 → scores on the existing curve (≈43.1)", async () => {
    const { stored, mkt } = await rescoredFactors(sidHealthy);
    expect(mkt.value).toBeCloseTo((6.9 / 100 / 0.08) * 50, 1); // 43.125 — below-midpoint segment
    expect(mkt.note).toContain("성장률 6.90%");
    // usable: market 43.125 (w .3) + scope 100 (w .1, direct match) → renormalized 57.34 → 57
    expect(stored.synergyScore).toBe(57);
  });

  test("stored bottomUpCagr 1500 (pct) → fraction 15 > 1 → range sanity nulls it → factor excluded (old heuristic scored 100/100)", async () => {
    const { stored, mkt } = await rescoredFactors(sidGarbage);
    expect(mkt.value).toBeNull();
    expect(mkt.note).toBe(INVALID_NOTE);
    expect(stored.synergyScore).toBeNull();
  });

  test("stored bottomUpCagr 0.8 (pct) → 0.008, no longer passed through as a 'fraction' (old: 100/100)", async () => {
    const { mkt } = await rescoredFactors(sidSubOne);
    expect(mkt.value).toBeCloseTo((0.8 / 100 / 0.08) * 50, 5); // 5 — not the old clamp(500)→100
    expect(mkt.note).toContain("성장률 0.80%");
  });

  test("item B wiring — the >1 heuristic is gone and toCagrFraction is called at both seams", () => {
    for (const f of ["app/web-next/lib/synergy-pipeline.ts", "app/web-next/lib/synergy-rescore.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toContain("cagrPct > 1");
      expect(src).toContain("toCagrFraction(");
    }
  });
});
