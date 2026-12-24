// ADR-0180 slice 1 — the shared market_sizing_version payload readers.
// The pipeline writes {methodology, matrix: {anchor, regions, …},
// stepSummaries}; the legacy/test shape is the top-level {anchor, regions,
// scope}. Both must read, malformed input must degrade to null — the whole
// entry-market flow was inert on real data until this module existed.
import { describe, expect, test } from "bun:test";
import {
  readSizingAnchorTotal,
  readSizingDeclaredScope,
  readSizingRegions,
} from "../../app/web-next/lib/sizing-payload.ts";

// The REAL pipeline shape (mirrors lib/market-sizing-pipeline.ts:1066 and the
// live db/data/co-newbiz.sqlite rows).
const NESTED = JSON.stringify({
  methodology: "systematic-market-sizing v1.2.0",
  matrix: {
    industryLabel: "t",
    anchor: { sources: [{ label: "s", estimate: 2, asOf: "2026-06" }], total: 2.4 },
    regions: [
      { code: "china", label: "중국", weight: 30, mix: { demo: 35, quarry: 25 } },
      { code: "we", label: "서유럽", weight: 18 },
      { bad: "row" },
    ],
    segments: [],
  },
  stepSummaries: [],
});

// The legacy top-level shape the ADR-0179 tests (and fixtures) use.
const TOPLEVEL = JSON.stringify({
  anchor: { sources: [], total: 800 },
  regions: [{ code: "we", label: "서유럽", weight: 100 }],
  scope: { regions: ["we", "ee"], segments: [], unit_basis: "usd_m_year" },
});

describe("readSizingAnchorTotal", () => {
  test("reads the nested pipeline shape (matrix.anchor.total)", () => {
    expect(readSizingAnchorTotal(NESTED)).toBe(2.4);
  });
  test("reads the legacy top-level shape", () => {
    expect(readSizingAnchorTotal(TOPLEVEL)).toBe(800);
  });
  test("null/empty/unparsable payloads yield null, never a throw", () => {
    for (const p of [
      null,
      undefined,
      "",
      "not json",
      "[1,2]",
      JSON.stringify({ matrix: "x" }),
      JSON.stringify({ anchor: { total: -5 } }),
      JSON.stringify({ anchor: { total: "2" } }),
    ]) {
      expect(readSizingAnchorTotal(p as string | null)).toBeNull();
    }
  });
});

describe("readSizingDeclaredScope", () => {
  test("top-level scope wins; matrix.scope is accepted for future scoped sizings", () => {
    expect(readSizingDeclaredScope(TOPLEVEL)).toEqual({
      regions: ["we", "ee"],
      segments: [],
      unit_basis: "usd_m_year",
    });
    const nestedScoped = JSON.stringify({
      matrix: { scope: { regions: ["we"], segments: ["seg-a"], unit_basis: null } },
    });
    expect(readSizingDeclaredScope(nestedScoped)).toEqual({ regions: ["we"], segments: ["seg-a"], unit_basis: null });
  });
  test("no scope anywhere (every live row today) yields null; malformed regions are not a scope", () => {
    expect(readSizingDeclaredScope(NESTED)).toBeNull();
    expect(readSizingDeclaredScope(JSON.stringify({ scope: { regions: [] } }))).toBeNull();
    expect(readSizingDeclaredScope(JSON.stringify({ scope: { regions: ["we", 3] } }))).toBeNull();
    expect(readSizingDeclaredScope(null)).toBeNull();
  });
});

describe("readSizingRegions", () => {
  test("reads matrix.regions, drops malformed rows, keeps the optional mix", () => {
    const regions = readSizingRegions(NESTED);
    expect(regions).toHaveLength(2);
    expect(regions[0]).toEqual({ code: "china", label: "중국", weight: 30, mix: { demo: 35, quarry: 25 } });
    expect(regions[1]).toEqual({ code: "we", label: "서유럽", weight: 18 });
  });
  test("top-level regions read too; missing regions yield []", () => {
    expect(readSizingRegions(TOPLEVEL)).toEqual([{ code: "we", label: "서유럽", weight: 100 }]);
    expect(readSizingRegions(null)).toEqual([]);
    expect(readSizingRegions(JSON.stringify({ regions: "x" }))).toEqual([]);
  });
});

// ── S1 single-source pinning metadata readers + dynamic/1-region axis ───────
import {
  readSizingMarketGeography,
  readSizingDomesticGrowthMode,
  readSizingSourcePinning,
  readSizingSectionScopes,
  readSizingGrowthCell,
  readSizingRegionBaseline2026Total,
  readSizingSegmentAxis,
  readSizingSegments,
  readSizingRegionTrends,
} from "../../app/web-next/lib/sizing-payload.ts";

describe("readSizing* pinning metadata helpers", () => {
  const pinnedPayload = JSON.stringify({
    methodology: "systematic-market-sizing v1.3.0",
    matrix: {
      marketGeography: "domestic",
      domesticGrowthMode: "national_uniform",
      anchor: { sources: [], total: 10 },
      regions: [{ code: "KR", label: "한국", weight: 100, mix: { national_total: 100 } }],
      segments: [{ code: "national_total", label: "전국 합계" }],
      baseline2026: { KR: { national_total: 10 } },
      cagrBase: { KR: { national_total: 0.08 } },
      sourcePinning: {
        state: "pinned",
        regionAxis: { source: "domestic_kr", taxonomy: "domestic_kr", taxonomyVersion: "1.0.0" },
        coherence: { status: "pass", gComp: 0.08, primaryCagr: 0.08 },
      },
      sectionScopes: { competitive: "domestic", demandPipeline: "domestic", regulatoryComparison: "domestic" },
    },
  });

  test("market geography / growth mode / section scopes read from matrix and top-level", () => {
    expect(readSizingMarketGeography(pinnedPayload)).toBe("domestic");
    expect(readSizingDomesticGrowthMode(pinnedPayload)).toBe("national_uniform");
    expect(readSizingSectionScopes(pinnedPayload)).toEqual({
      competitive: "domestic",
      demandPipeline: "domestic",
      regulatoryComparison: "domestic",
    });
    expect(readSizingMarketGeography(JSON.stringify({ marketGeography: "global", matrix: {} }))).toBe("global");
    expect(readSizingMarketGeography(null)).toBeNull();
    expect(readSizingMarketGeography("not json")).toBeNull();
    // legacy payload has no geography -> null (never inferred as domestic)
    expect(readSizingMarketGeography(NESTED)).toBeNull();
  });

  test("source pinning reads tolerantly; growth cell lookup is exact-key (no lowercase comparison)", () => {
    const sp = readSizingSourcePinning(pinnedPayload);
    expect(sp?.state).toBe("pinned");
    expect(sp?.regionAxis?.source).toBe("domestic_kr");
    expect(readSizingSourcePinning(NESTED)).toBeNull();
    expect(readSizingGrowthCell(pinnedPayload, "KR", "national_total")).toEqual({ cagr: 0.08, baseline: 10 });
    expect(readSizingGrowthCell(pinnedPayload, "kr", "national_total")).toBeNull();
    expect(readSizingRegionBaseline2026Total(pinnedPayload, "KR")).toBe(10);
  });

  test("domestic KR single-region axis reads as one region/one segment", () => {
    expect(readSizingRegions(pinnedPayload)).toEqual([
      { code: "KR", label: "한국", weight: 100, mix: { national_total: 100 } },
    ]);
    expect(readSizingSegments(pinnedPayload)).toEqual([{ code: "national_total", label: "전국 합계" }]);
    expect(readSizingSegmentAxis(pinnedPayload)).toEqual({ codes: ["national_total"], source: "matrix" });
    expect(readSizingRegionTrends(pinnedPayload, ["KR"])).toEqual([
      { region: "kr", segments: [{ code: "national_total", baseline: 10, cagr: 0.08 }] },
    ]);
  });

  test("dynamic axis region codes (S1-only) are preserved by the readers", () => {
    const dynamic = JSON.stringify({
      matrix: {
        marketGeography: "global",
        regions: [{ code: "emea", label: "EMEA", weight: 100 }],
        segments: [{ code: "seg_a", label: "A" }],
        baseline2026: { emea: { seg_a: 5 } },
        cagrBase: { emea: { seg_a: 0.07 } },
      },
    });
    expect(readSizingRegions(dynamic).map((r) => r.code)).toEqual(["emea"]);
    expect(readSizingGrowthCell(dynamic, "emea", "seg_a")).toEqual({ cagr: 0.07, baseline: 5 });
  });
});
