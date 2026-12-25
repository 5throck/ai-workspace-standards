// @version 1.0.0
// S1 reference resolver pure/DB boundary tests (design
// 2026-12-15-s2-s1-version-linkage-design §4, D-1/D-5).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s1-reference.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { resolveS1Reference, latestCompletedS1, s1Staleness, compareS1Versions } = await import(
  "../../app/web-next/lib/s1-reference.ts"
);

const NOW = "2026-12-15T00:00:00.000Z";
let db: ReturnType<typeof getDb>;
let seq = 0;

function payload(
  opts: {
    anchor?: number;
    cagr?: number;
    geography?: "domestic" | "global";
    unit?: string;
    segments?: string[];
    regions?: string[];
  } = {},
): string {
  return JSON.stringify({
    methodology: "systematic-market-sizing v1.3.0",
    matrix: {
      anchor: { total: opts.anchor ?? 10, sources: [] },
      primarySource: {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: opts.anchor ?? 10, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: opts.anchor ?? 10, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
      },
      consistency: { bottomUpCagr: opts.cagr ?? 5 },
      regions: (opts.regions ?? ["we", "na"]).map((code) => ({ code, label: code, weight: 50 })),
      segments: (opts.segments ?? ["seg_a"]).map((code) => ({ code, label: code })),
      ...(opts.geography ? { marketGeography: opts.geography } : {}),
      ...(opts.unit
        ? {
            scope: {
              regions: opts.regions ?? ["we", "na"],
              segments: opts.segments ?? ["seg_a"],
              unit_basis: opts.unit,
            },
          }
        : {}),
    },
  });
}

function seedIndustry(name = `ind-${++seq}`): string {
  const id = `ind-${seq}`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    id,
    String(9000 + seq),
    name,
    name,
    NOW,
  ]);
  return id;
}

function seedAnalysis(industryId: string, status: "completed" | "in_progress" = "completed"): string {
  const id = `ana-${++seq}`;
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [id, industryId, status, "test", NOW, status === "completed" ? NOW : null],
  );
  return id;
}

function seedVersion(opts: {
  analysisId: string;
  versionNo?: number;
  payload?: string;
  createdAt?: string;
  grade?: string | null;
  hops?: number | null;
}): string {
  const id = `ver-${++seq}`;
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade, chain_hops) VALUES (?,?,?,?,?,?,?,?)",
    [
      id,
      opts.analysisId,
      opts.versionNo ?? 1,
      opts.payload ?? payload(),
      "test",
      opts.createdAt ?? NOW,
      opts.grade ?? "B",
      opts.hops ?? 1,
    ],
  );
  return id;
}

function makeOpp(
  opts: {
    industryId?: string | null;
    marketScope?: string | null;
    pin?: string | null;
    analysisId?: string | null;
  } = {},
): string {
  const id = `opp-${++seq}`;
  db.run(
    "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id) VALUES (?,?,?,?,?,?,?,?,?)",
    [
      id,
      "opp",
      opts.marketScope ?? null,
      "identified",
      "test",
      NOW,
      opts.industryId ?? null,
      opts.analysisId ?? null,
      opts.pin ?? null,
    ],
  );
  return id;
}

beforeAll(() => {
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("latestCompletedS1", () => {
  test("uses created_at DESC, version_no DESC — a new analysis v1 beats an old analysis v13", () => {
    const ind = seedIndustry();
    const oldAnalysis = seedAnalysis(ind);
    seedVersion({ analysisId: oldAnalysis, versionNo: 13, createdAt: "2026-01-01T00:00:00.000Z" });
    const newAnalysis = seedAnalysis(ind);
    const newest = seedVersion({ analysisId: newAnalysis, versionNo: 1, createdAt: "2026-02-01T00:00:00.000Z" });
    expect(latestCompletedS1(db, ind)?.version_id).toBe(newest);
  });

  test("excludes non-completed analyses and returns null when none", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind, "in_progress");
    seedVersion({ analysisId: a, versionNo: 1 });
    expect(latestCompletedS1(db, ind)).toBeNull();
  });
});

describe("resolveS1Reference", () => {
  test("artifact pin wins over the canonical opportunity pin", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1, payload: payload({ anchor: 11 }) });
    const v2 = seedVersion({ analysisId: a, versionNo: 2, payload: payload({ anchor: 22 }) });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    const ref = resolveS1Reference(db, opp, {
      purpose: "industry_market",
      artifactPinVersionId: v2,
    });
    expect(ref.resolution).toBe("artifact_pin");
    expect(ref.version_id).toBe(v2);
    expect(ref.derived).toBe(false);
  });

  test("canonical opportunity pin resolves as opportunity_pin; unpinned is unset unless allowDerivedLatest", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1 });
    const pinned = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    const refPinned = resolveS1Reference(db, pinned, { purpose: "industry_market" });
    expect(refPinned.resolution).toBe("opportunity_pin");
    expect(refPinned.version_id).toBe(v1);

    const unpinned = makeOpp({ industryId: ind });
    expect(resolveS1Reference(db, unpinned, { purpose: "industry_market" }).resolution).toBe("unset");
    const derived = resolveS1Reference(db, unpinned, { purpose: "industry_market", allowDerivedLatest: true });
    expect(derived.resolution).toBe("derived_latest");
    expect(derived.derived).toBe(true);
    expect(derived.version_id).toBe(v1);
  });

  test("subject_market reads the canonical pin and reports mirror mismatch as inconsistent without choosing the mirror", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1, payload: payload({ anchor: 10 }) });
    const v2 = seedVersion({ analysisId: a, versionNo: 2, payload: payload({ anchor: 20 }) });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      `em-${++seq}`,
      opp,
      v2,
      "test",
      NOW,
    ]);
    const ref = resolveS1Reference(db, opp, { purpose: "subject_market" });
    expect(ref.resolution).toBe("entry_market_mirror");
    expect(ref.version_id).toBe(v1);
    expect(ref.inconsistent).toBe(true);
    expect(ref.entry_market_mirror_version_id).toBe(v2);

    db.run("UPDATE entry_market SET sizing_version_id = ? WHERE opportunity_id = ?", [v1, opp]);
    const aligned = resolveS1Reference(db, opp, { purpose: "subject_market" });
    expect(aligned.resolution).toBe("entry_market_mirror");
    expect(aligned.inconsistent).toBe(false);
  });

  test("subject_market without an entry_market row uses the canonical pin directly", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1 });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    const ref = resolveS1Reference(db, opp, { purpose: "subject_market" });
    expect(ref.resolution).toBe("opportunity_pin");
    expect(ref.version_id).toBe(v1);
    expect(ref.inconsistent).toBe(false);
  });

  test("incomplete pin sets pin_discarded and falls through", () => {
    const ind = seedIndustry();
    const completedA = seedAnalysis(ind);
    const latest = seedVersion({ analysisId: completedA, versionNo: 1 });
    const inProgressA = seedAnalysis(ind, "in_progress");
    const badPin = seedVersion({ analysisId: inProgressA, versionNo: 1 });
    const opp = makeOpp({ industryId: ind, pin: badPin, analysisId: inProgressA });
    const noLatest = resolveS1Reference(db, opp, { purpose: "industry_market" });
    expect(noLatest.resolution).toBe("unset");
    expect(noLatest.pin_discarded).toBe(true);
    const withLatest = resolveS1Reference(db, opp, { purpose: "industry_market", allowDerivedLatest: true });
    expect(withLatest.resolution).toBe("derived_latest");
    expect(withLatest.version_id).toBe(latest);
    expect(withLatest.pin_discarded).toBe(true);
  });

  test("name fallback only applies when industry_id is NULL (never shadows the FK)", () => {
    // The 0126 trigger derives industry_id when the name matches at write
    // time; a legacy row stays FK-null when the industry is renamed/added later.
    const legacy = makeOpp({ marketScope: "NameFallback Industry" });
    const ind = seedIndustry("NameFallback Industry");
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1 });
    const ref = resolveS1Reference(db, legacy, { purpose: "industry_market" });
    expect(ref.resolution).toBe("name_fallback");
    expect(ref.version_id).toBe(v1);
    expect(ref.derived).toBe(true);

    const withFk = makeOpp({ industryId: ind, marketScope: "NameFallback Industry" });
    expect(resolveS1Reference(db, withFk, { purpose: "industry_market" }).resolution).toBe("unset");
  });
});

describe("compareS1Versions", () => {
  const meta = {
    old: {
      version_id: "v1",
      analysis_id: "a1",
      version_no: 1,
      data_confidence_grade: "B",
      chain_hops: 1,
      market_geography: "global" as const,
      unit_basis: "usd_m_year",
    },
    new: {
      version_id: "v2",
      analysis_id: "a1",
      version_no: 2,
      data_confidence_grade: "B",
      chain_hops: 1,
      market_geography: "global" as const,
      unit_basis: "usd_m_year",
    },
  };

  test("identical figures/meta with only a version change is not material", () => {
    const diff = compareS1Versions(payload({ anchor: 10, cagr: 5 }), payload({ anchor: 10, cagr: 5 }), meta);
    expect(diff.version_id.changed).toBe(true);
    expect(diff.material).toBe(false);
  });

  test("detects anchor, CAGR, geography, confidence, unit basis and segment-axis changes", () => {
    const base = payload({ anchor: 10, cagr: 5, geography: "global", unit: "usd_m_year" });
    const anchorDiff = compareS1Versions(
      base,
      payload({ anchor: 12, cagr: 5, geography: "global", unit: "usd_m_year" }),
      meta,
    );
    expect(anchorDiff.anchor_total_usd_b.changed).toBe(true);
    expect(anchorDiff.anchor_total_usd_b.delta).toBe(2);
    expect(anchorDiff.material).toBe(true);

    const cagrDiff = compareS1Versions(
      base,
      payload({ anchor: 10, cagr: 8, geography: "global", unit: "usd_m_year" }),
      meta,
    );
    expect(cagrDiff.cagr_pct.changed).toBe(true);
    expect(cagrDiff.material).toBe(true);

    const geoDiff = compareS1Versions(
      base,
      payload({ anchor: 10, cagr: 5, geography: "domestic", unit: "usd_m_year" }),
      { old: meta.old, new: { ...meta.new, market_geography: "domestic" } },
    );
    expect(geoDiff.market_geography.changed).toBe(true);
    expect(geoDiff.material).toBe(true);

    const confDiff = compareS1Versions(base, base, {
      old: meta.old,
      new: { ...meta.new, data_confidence_grade: "C" },
    });
    expect(confDiff.confidence_grade.changed).toBe(true);
    expect(confDiff.material).toBe(true);

    const unitDiff = compareS1Versions(
      base,
      payload({ anchor: 10, cagr: 5, geography: "global", unit: "krw_m_year" }),
      { old: meta.old, new: { ...meta.new, unit_basis: "krw_m_year" } },
    );
    expect(unitDiff.unit_basis.changed).toBe(true);
    expect(unitDiff.material).toBe(true);

    const segDiff = compareS1Versions(
      base,
      payload({ anchor: 10, cagr: 5, geography: "global", unit: "usd_m_year", segments: ["seg_b"] }),
      meta,
    );
    expect(segDiff.segment_axis.changed).toBe(true);
    expect(segDiff.material).toBe(true);
  });
});

describe("s1Staleness", () => {
  test("legacy null baseline reports legacy without stale determination", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1 });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    const st = s1Staleness(db, opp, null);
    expect(st.legacy).toBe(true);
    expect(st.stale).toBe(false);
    expect(st.latest_version_id).toBe(v1);
  });

  test("pinned older than latest is stale with impact diff and material flag", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({
      analysisId: a,
      versionNo: 1,
      payload: payload({ anchor: 10, cagr: 5 }),
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const v2 = seedVersion({
      analysisId: a,
      versionNo: 2,
      payload: payload({ anchor: 20, cagr: 8 }),
      createdAt: "2026-02-01T00:00:00.000Z",
    });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    const st = s1Staleness(db, opp, v1);
    expect(st.legacy).toBe(false);
    expect(st.stale).toBe(true);
    expect(st.material).toBe(true);
    expect(st.latest_version_id).toBe(v2);
    expect(st.impact_diff?.anchor_total_usd_b.delta).toBe(10);
  });

  test("derivation snapshot mismatch reports derivation_stale with reasons", () => {
    const ind = seedIndustry();
    const a = seedAnalysis(ind);
    const v1 = seedVersion({ analysisId: a, versionNo: 1, payload: payload({ anchor: 10 }) });
    const opp = makeOpp({ industryId: ind, pin: v1, analysisId: a });
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      `em-${++seq}`,
      opp,
      v1,
      "test",
      NOW,
    ]);
    const emId = (db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opp) as { id: string }).id;
    db.run(
      "INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of, market_geography) VALUES (?,?,?,?,?,?,?,?)",
      [`step-${++seq}`, emId, 0, "s1_anchor", 0.5, "src", "2026-12", "global"],
    );
    const st = s1Staleness(db, opp, v1, {
      hash: "wrong-hash",
      s1VersionId: v1,
      scope: { market_geography: "domestic", segment_axis: ["seg_x"], target_scope: null },
    });
    expect(st.derivation_stale).toBe(true);
    expect(st.derivation_stale_reasons).toContain("steps_changed");
    expect(st.derivation_stale_reasons).toContain("market_geography_changed");
    expect(st.derivation_stale_reasons).toContain("segment_axis_changed");
  });
});
