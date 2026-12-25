// @version 1.0.0
// Consumer unification regression (design 2026-12-15-s2-s1-version-linkage-design
// §4): pinned v13 vs industry latest v14 — S2~S8 consumers must read v13.
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s1-reference-consumers.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { resolveS1Reference } = await import("../../app/web-next/lib/s1-reference.ts");
const { buildGateContext } = await import("../../app/web-next/lib/gate-brief.ts");
const { computeTrackAdvisory } = await import("../../app/web-next/lib/track-advisory.ts");
const { resolveUniverseS1 } = await import("../../app/web-next/lib/brownfield-universe.ts");
const { resolveDerivedEntryMarket } = await import("../../db/repositories/entry-market.repository.ts");
const { buildSubjectMarketContext } = await import("../../app/web-next/lib/entry-market-context.ts");
const gen = await import("../../app/web-next/lib/business-case-generator.ts");

const NOW = "2026-12-15T00:00:00.000Z";
let db: ReturnType<typeof getDb>;
let industryId = "";
let v13 = "";
let v14 = "";
let oppId = "";
let projectId = "";

function makePayload(anchor: number, cagr: number): string {
  return JSON.stringify({
    methodology: "systematic-market-sizing v1.3.0",
    matrix: {
      anchor: { total: anchor, sources: [] },
      primarySource: {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: anchor, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: anchor, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
      },
      consistency: { bottomUpCagr: cagr },
      regions: [{ code: "we", label: "WE", weight: 100 }],
      segments: [{ code: "seg_a", label: "A" }],
      scope: { regions: ["we"], segments: ["seg_a"], unit_basis: "krw_m_year" },
    },
  });
}

beforeAll(() => {
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);

  industryId = "ind-consumers";
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99999",
    "소비자 산업",
    "Consumer Industry",
    NOW,
  ]);
  const analysisId = "ana-consumers";
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [analysisId, industryId, "completed", "test", NOW, NOW],
  );
  v13 = "ver-v13";
  v14 = "ver-v14";
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [v13, analysisId, 13, makePayload(10, 5), "test", "2026-01-01T00:00:00.000Z", "B"],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [v14, analysisId, 14, makePayload(20, 9), "test", "2026-02-01T00:00:00.000Z", "B"],
  );

  oppId = "opp-consumers";
  db.run(
    "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id, attractiveness_score, synergy_score) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [oppId, "소비자 기회", "소비자 산업", "selected", "test", NOW, industryId, analysisId, v13, 70, 50],
  );
  // Legacy inconsistent mirror (v14) + derivation chain (0.5 x 10 = 5).
  db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
    "em-consumers",
    oppId,
    v14,
    "test",
    NOW,
  ]);
  db.run(
    "INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of) VALUES (?,?,?,?,?,?,?)",
    ["step-consumers", "em-consumers", 0, "s1_anchor", 0.5, "test source", "2026-12"],
  );
  projectId = "prj-consumers";
  db.run(
    "INSERT INTO md_project (id, project_no, created_at, source_opportunity_id, track, origin) VALUES (?,?,?,?,?,?)",
    [projectId, "NP-CONS-1", NOW, oppId, "greenfield", "internal"],
  );
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S2~S8 consumers read the canonical opportunity pin (v13), never latest (v14)", () => {
  test("gate brief S1 block uses v13 figures and version label", () => {
    const ctx = buildGateContext(db, "opportunity", oppId, "screening");
    expect(ctx).toContain("$10.00B");
    expect(ctx).toContain("5.00%");
    expect(ctx).toContain("v13");
    expect(ctx).not.toContain("$20.00B");
  });

  test("track advisory market-growth signal uses v13 CAGR", () => {
    const adv = computeTrackAdvisory(db, oppId);
    const growth = adv.signals.find((s) => s.key === "market_growth");
    expect(growth?.label).toContain("5.00%");
    expect(growth?.label).not.toContain("9.00%");
  });

  test("brownfield universe wrapper resolves the pinned v13 row", () => {
    const r = resolveUniverseS1(db, oppId);
    expect(r.resolution).toBe("pinned");
    expect(r.row?.id).toBe(v13);
    expect(r.pinDiscarded).toBe(false);
  });

  test("subject-market consumers use v13 anchor and expose the mirror mismatch as inconsistent", () => {
    const ref = resolveS1Reference(db, oppId, { purpose: "subject_market" });
    expect(ref.version_id).toBe(v13);
    expect(ref.resolution).toBe("entry_market_mirror");
    expect(ref.inconsistent).toBe(true);

    const derived = resolveDerivedEntryMarket(db, oppId);
    expect(derived?.entry_market_krw_m).toBe(5);

    const subject = buildSubjectMarketContext(db, oppId);
    expect(subject?.derivedMarket).toBe(5);
  });

  test("S8 caseInputsForProject snapshots the v13 pin + derivation snapshot (no independent mirror pin)", () => {
    const inputs = gen.caseInputsBaseForProject(projectId);
    expect(inputs.marketSizeKrwM).toBe(5);
    expect(inputs.s1Reference?.version_id).toBe(v13);
    expect(inputs.entryMarketDerivationSnapshot?.s1_sizing_version_id).toBe(v13);
    expect(inputs.entryMarketDerivationSnapshot?.steps_count).toBe(1);
    expect(inputs.entryMarketDerivationSnapshot?.scope.market_geography).toBe(null);
  });
});
