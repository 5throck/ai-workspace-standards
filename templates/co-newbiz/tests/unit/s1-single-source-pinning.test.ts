// @version 1.0.0
/**
 * S1 single-source pinning core (design 2026-12-14 s1-single-source-pinning,
 * revised 2026-12-15; D-1–D-10, R-1–R-8, DEC-20261214-09).
 * Pure selection, anchor reverse projection, composition coherence gate,
 * level band, decision table and compareCandidates order.
 */
import { describe, expect, test } from "bun:test";
import {
  COHERENCE_TOLERANCE_PP,
  LEGACY_REFERENCE_FAILURE_CODE,
  PERIOD_BACKWARD_YEARS,
  PERIOD_FORWARD_YEARS,
  checkPrimarySourceCoherence,
  compareCandidates,
  compositionCagr,
  isLegacyIncompleteReference,
  legacyIncompleteReferenceFields,
  levelBandFor,
  periodHorizonBreach,
  periodTooFarDetail,
  resolveAnchor2026,
  selectPrimarySource,
  type PrimarySourceCandidate,
} from "../../app/web-next/lib/market-pinning.ts";
import { checkMatrixConsistencyDetailed, checkSectionScope } from "../../app/web-next/lib/market-sizing.ts";
import { normalizeJurisdictionToken, normalizeJurisdictions } from "../../app/web-next/lib/section-scope.ts";
import { REGION_TAXONOMY_VERSION, normalizeRegionLabel } from "../../app/web-next/lib/region-taxonomy.ts";
import {
  NATIONAL_TOTAL_SEGMENT_CODE,
  SEGMENT_TAXONOMY_VERSION,
  resolveSegmentLabels,
} from "../../app/web-next/lib/segment-taxonomy.ts";
import { GEO_BUCKETS, resolveCountryRegion, resolveLegacyScopeCode } from "../../app/web-next/lib/geo-bridge.ts";

const cand = (over: Partial<PrimarySourceCandidate> = {}): PrimarySourceCandidate => ({
  label: "SIA 2026",
  url: "https://example.com/sia",
  origin: "pool",
  sizeB: 100,
  year: 2026,
  marketGeographyDeclared: "global",
  basis: "revenue",
  sizeMetric: "size",
  currency: "USD",
  nominal: true,
  web: true,
  capturedFrom: "web_research",
  evidenceClass: "verified",
  poolIndex: 0,
  ...over,
});

describe("selectPrimarySource — nearest one, never an average", () => {
  test("picks the single nearest eligible source; never averages or median-fabricates", () => {
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ label: "A", sizeB: 0.84, poolIndex: 0 }), cand({ label: "B", sizeB: 1.56, poolIndex: 1 })],
    });
    expect(res.selected?.label).toBe("A");
    expect(res.selected?.toAnchor2026.anchorTotal).toBe(0.84);
    expect(res.skipped.find((s) => s.label === "B")?.reason).toBe("outranked");
  });

  test("reverse projection: y_P=2025, c_P=8%, S_P=$1.08B → 2026 anchor $1.1664B", () => {
    const a = resolveAnchor2026({ sizeB: 1.08, year: 2025, cagr: 0.08 });
    expect(a?.method).toBe("projected");
    expect(a?.anchorTotal).toBeCloseTo(1.08 * 1.08, 10);
    // y_P > 2026 → back-cast flag (R-3(d))
    const b = resolveAnchor2026({ sizeB: 1.2, year: 2028, cagr: 0.05 });
    expect(b?.backCast).toBe(true);
    expect(b?.anchorTotal).toBeCloseTo(1.2 / 1.05 ** 2, 10);
    // y_P ≠ 2026 without c_P → H-P2 ineligible
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2025, cagr: null }), cand({ label: "B", sizeB: 2, poolIndex: 1 })],
    });
    expect(res.selected?.label).toBe("B");
    expect(res.skipped.find((s) => s.label === "SIA 2026")?.reason).toBe("reverse_projection_impossible");
  });

  test("period horizon: 2026 uncapped, forward +5 (≤2031), backward -4 (≥2022); details name direction/limit", () => {
    expect(PERIOD_FORWARD_YEARS).toBe(5);
    expect(PERIOD_BACKWARD_YEARS).toBe(4);
    expect(periodHorizonBreach(2026)).toBeNull();
    expect(periodHorizonBreach(2031)).toBeNull();
    expect(periodHorizonBreach(2032)).toBe("forward");
    expect(periodHorizonBreach(2022)).toBeNull();
    expect(periodHorizonBreach(2021)).toBe("backward");
    expect(periodTooFarDetail(2032)).toBe("2032 vs 2026 (+5y max)");
    expect(periodTooFarDetail(2021)).toBe("2021 vs 2026 (-4y max)");
    // 2031 + own CAGR → allowed (back-cast); 2031 without CAGR → reverse_projection_impossible
    const a2031 = resolveAnchor2026({ sizeB: 110, year: 2031, cagr: 0.05 });
    expect(a2031?.method).toBe("projected");
    expect(a2031?.backCast).toBe(true);
    expect(a2031?.anchorTotal).toBeCloseTo(110 / 1.05 ** 5, 10);
    const ok2031 = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2031, cagr: 0.05 })],
    });
    expect(ok2031.selected).not.toBeNull();
    expect(ok2031.selected?.toAnchor2026.backCast).toBe(true);
    const noCagr2031 = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2031, cagr: null })],
    });
    expect(noCagr2031.selected).toBeNull();
    expect(noCagr2031.skipped[0].reason).toBe("reverse_projection_impossible");
    // 2032 → period_too_far with forward limit detail
    const farForward = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2032, cagr: 0.05 })],
    });
    expect(farForward.selected).toBeNull();
    expect(farForward.skipped[0].reason).toBe("period_too_far");
    expect(farForward.skipped[0].detail).toContain("2032 vs 2026 (+5y max)");
    // 2022 + CAGR → allowed; 2022 without CAGR → reverse_projection_impossible
    const ok2022 = selectPrimarySource({ marketGeography: "global", candidates: [cand({ year: 2022, cagr: 0.05 })] });
    expect(ok2022.selected).not.toBeNull();
    const noCagr2022 = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2022, cagr: null })],
    });
    expect(noCagr2022.selected).toBeNull();
    expect(noCagr2022.skipped[0].reason).toBe("reverse_projection_impossible");
    // 2021 → period_too_far with backward limit detail
    const farBack = selectPrimarySource({ marketGeography: "global", candidates: [cand({ year: 2021, cagr: 0.05 })] });
    expect(farBack.selected).toBeNull();
    expect(farBack.skipped[0].reason).toBe("period_too_far");
    expect(farBack.skipped[0].detail).toContain("2021 vs 2026 (-4y max)");
    // 2026 without CAGR → same_year allowed
    const same = selectPrimarySource({ marketGeography: "global", candidates: [cand({ year: 2026, cagr: null })] });
    expect(same.selected).not.toBeNull();
    expect(same.selected?.toAnchor2026.method).toBe("same_year");
    const missing = selectPrimarySource({ marketGeography: "global", candidates: [cand({ year: null as never })] });
    expect(missing.skipped[0].reason).toBe("no_year");
    const noSize = selectPrimarySource({ marketGeography: "global", candidates: [cand({ sizeB: null })] });
    expect(noSize.skipped[0].reason).toBe("no_size");
  });

  test("R0 user recorded reference wins, and an ineligible user reference blocks (D-7)", () => {
    const userRef = cand({
      label: "User ref",
      origin: "recorded_reference",
      capturedFrom: "user",
      sizeB: 100,
      referenceId: "ref-1",
    });
    const pool = cand({ label: "Pool", sizeB: 101, poolIndex: 1 });
    const res = selectPrimarySource({ marketGeography: "global", candidates: [pool, userRef] });
    expect(res.selected?.label).toBe("User ref");
    expect(res.selected?.rankKeys.recordedReference).toBe(0);

    // user reference with wrong scope blocks instead of silently falling to the pool
    const badRef = cand({
      label: "User wrong scope",
      origin: "recorded_reference",
      capturedFrom: "user",
      marketGeographyDeclared: "domestic",
      referenceId: "ref-2",
    });
    const blocked = selectPrimarySource({ marketGeography: "global", candidates: [pool, badRef] });
    expect(blocked.selected).toBeNull();
    expect(blocked.externalCandidateCount).toBe(2);
    expect(blocked.userReferenceConflict?.code).toBe("reference_scope_mismatch");
    expect(blocked.userReferenceConflict?.referenceId).toBe("ref-2");
    // waiver exit lets the selector proceed
    const waived = selectPrimarySource({
      marketGeography: "global",
      candidates: [pool, badRef],
      ignoreUserReferenceConflict: true,
    });
    expect(waived.selected?.label).toBe("Pool");
    // auto-captured reference (web_research/llm_prior) is an ordinary pool candidate
    const autoRef = cand({
      label: "Auto ref",
      origin: "pool",
      capturedFrom: "web_research",
      sizeB: null,
      referenceId: "ref-3",
      poolIndex: 2,
    });
    const auto = selectPrimarySource({ marketGeography: "global", candidates: [pool, autoRef] });
    expect(auto.selected?.label).toBe("Pool");
    expect(auto.skipped.find((s) => s.label === "Auto ref")?.reason).toBe("no_size");
  });

  test("user reference incomplete (CAGR-only, no size) → reference_incomplete", () => {
    const bad = cand({
      label: "CAGR only",
      origin: "recorded_reference",
      capturedFrom: "user",
      sizeB: null,
      referenceId: "ref-cagr",
    });
    const res = selectPrimarySource({ marketGeography: "global", candidates: [bad] });
    expect(res.selected).toBeNull();
    expect(res.userReferenceConflict?.code).toBe("reference_incomplete");
  });

  test("zero eligible → selected null, never a $1.0B fabricate; distinguishes empty pool", () => {
    const empty = selectPrimarySource({ marketGeography: "global", candidates: [] });
    expect(empty.selected).toBeNull();
    expect(empty.poolEmpty).toBe(true);
    const allFail = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ sizeB: null }), cand({ label: "B", sizeB: null, poolIndex: 1 })],
    });
    expect(allFail.selected).toBeNull();
    expect(allFail.poolEmpty).toBe(false);
  });

  test("deterministic: same pool → same pick; label tie-break alphabetical", () => {
    const pool = [cand({ label: "B report", poolIndex: 0 }), cand({ label: "A report", poolIndex: 0 })];
    expect(selectPrimarySource({ marketGeography: "global", candidates: pool }).selected?.label).toBe("A report");
    expect(selectPrimarySource({ marketGeography: "global", candidates: pool }).selected).toEqual(
      selectPrimarySource({ marketGeography: "global", candidates: pool }).selected,
    );
  });
});

describe("R3 peer-median definition distance + compareCandidates order (R-7 / D-3 / D-4)", () => {
  test("peer median uses same scope, hard-field matching, dedup-collapsed, 2026-expressible pool; n<3 unassessable", () => {
    const two = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ label: "A", sizeB: 100 }), cand({ label: "B", sizeB: 1000, poolIndex: 1 })],
    });
    expect(two.definitionMedian).toBeNull();
    expect(two.peerPoolSize).toBe(2);
    expect(two.selected?.rankKeys.definitionFit).toBe("unassessable_small_pool");
  });

  test("outlier tier 3× median keeps eligibility and sorts last via R1 consensus tier", () => {
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [
        cand({ label: "A", sizeB: 100, poolIndex: 0 }),
        cand({ label: "B", sizeB: 101, poolIndex: 1 }),
        cand({ label: "C", sizeB: 102, poolIndex: 2 }),
        cand({ label: "OUT", sizeB: 500, year: 2026, poolIndex: 3, sourceType: "generic_web" }),
      ],
    });
    expect(res.selected?.label).toBe("B");
    const res2 = selectPrimarySource({
      marketGeography: "global",
      candidates: [
        cand({ label: "B", sizeB: 100, poolIndex: 0, sourceType: "company_filing" }),
        cand({ label: "A", sizeB: 100, poolIndex: 1, sourceType: "company_filing" }),
        cand({ label: "C", sizeB: 100, poolIndex: 2, sourceType: "company_filing" }),
        cand({ label: "OUT", sizeB: 900, poolIndex: 3, sourceType: "company_filing" }),
      ],
    });
    const out = res2.ranked.find((r) => r.candidate.label === "OUT");
    expect(out?.consensusTier).toBe(2);
    expect(out?.rankKeys.consensusTier).toBe(2);
    // outlier is not necessarily selected but remains in ranked (eligibility kept)
    expect(out).toBeDefined();
  });

  test("definition gap |size2026 − m|/m; H-P4 soft limit 0.50 rejects only with n ≥ 3", () => {
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [
        cand({ label: "D1", sizeB: 100, poolIndex: 0 }),
        cand({ label: "D2", sizeB: 100, poolIndex: 1 }),
        cand({ label: "FAR", sizeB: 300, poolIndex: 2 }),
      ],
    });
    // peer median = 100 → FAR gap 2.0 > 0.50 rejected
    expect(res.skipped.find((s) => s.label === "FAR")?.reason).toBe("definition_far");
    expect(res.definitionFitMethod).toBe("peer_median_dedup_2026_expressible");
  });

  test("compareCandidates order pinned: R0 → R2 → R3 → R4 → R1 → R5 → label; R1 after R3/R4", () => {
    const base = { publicationTier: 4, consensusTier: 2, identityOrder: 5, recordedReference: 1 };
    const sort = (arr: Array<typeof base & { label: string; periodDistance: number; definitionGap: number }>) =>
      [...arr].sort(compareCandidates).map((x) => x.label);
    const order = sort([
      { ...base, label: "north", periodDistance: 0, definitionGap: 0.01 },
      { ...base, label: "r0", periodDistance: 5, definitionGap: 0.9, recordedReference: 0 },
      { ...base, label: "p1", periodDistance: 1, definitionGap: 0.01 },
      { ...base, label: "p0-def", periodDistance: 0, definitionGap: 0.2 },
      { ...base, label: "def-a", periodDistance: 0, definitionGap: 0.01, publicationTier: 0 },
      { ...base, label: "tier-cons", periodDistance: 0, definitionGap: 0.01, publicationTier: 4, consensusTier: 0 },
    ]);
    expect(order[0]).toBe("r0"); // R0
    expect(order[1]).toBe("def-a"); // R2 tie → R3 tie → R4 publication tier 0 beats 4
    expect(order[2]).toBe("tier-cons"); // R2/R3/R4 tie → R1 consensusTier 0 beats 2
    expect(order.slice(2, 4)).toEqual(["tier-cons", "north"]);
    // R3 is skipped when null (unassessable_small_pool) → next key (R4) decides
    const skipped = [
      ...[
        {
          label: "no-def",
          recordedReference: 1,
          periodDistance: 0,
          publicationTier: 1,
          consensusTier: 2,
          identityOrder: 0,
          definitionGap: null as unknown as number,
        },
        {
          label: "has-def",
          recordedReference: 1,
          periodDistance: 0,
          publicationTier: 3,
          consensusTier: 0,
          identityOrder: 1,
          definitionGap: 0.5,
        },
      ],
    ].sort(compareCandidates);
    expect(skipped[0].label).toBe("no-def"); // R3 skipped → R4 publication tier 1 wins
  });
});

describe("composition gate g_comp (D-1, R-1/R-2/R-3) + v13 regression", () => {
  const v13Composition = {
    anchorTotal: 1.2,
    shares: { a: 0.5, b: 0.5 },
    cagrs: { a: 0.08, b: 0.08 },
  };

  test("v13 regression: c_P=11%, composed 8% at 2035 → 3.0pp > 1.5pp; F=P blocks, F≠P degrades", () => {
    expect(compositionCagr(v13Composition, 2035)).toBeCloseTo(0.08, 10);
    const fp = checkPrimarySourceCoherence({
      anchorTotal: 1.2,
      primaryCagr: 0.11,
      primaryYear: 2026,
      primarySizeB: 1.2,
      futureSizes: [{ year: 2035, sizeB: 14.73 }],
      composition: v13Composition,
      compositionOrigin: "primary",
    });
    expect(fp.status).toBe("fail");
    expect(fp.gapPpPerYear).toBeCloseTo(3.0, 4);
    expect(fp.tolerancePp).toBe(COHERENCE_TOLERANCE_PP);
    expect(fp.gComp).toBeCloseTo(0.08, 10);
    expect(fp.gImplied).toBeCloseTo((14.73 / 1.2) ** (1 / 9) - 1, 10);
    expect(fp.violations[0].code).toBe("SOURCE_COHERENCE");
    expect(fp.blocked).toBe(true);
    expect(fp.degraded).toBe(false);

    const fdiff = checkPrimarySourceCoherence({
      anchorTotal: 1.2,
      primaryCagr: 0.11,
      primaryYear: 2026,
      primarySizeB: 1.2,
      futureSizes: [{ year: 2035, sizeB: 14.73 }],
      composition: v13Composition,
      compositionOrigin: "segment_source",
    });
    expect(fdiff.status).toBe("fail");
    expect(fdiff.blocked).toBe(false);
    expect(fdiff.degraded).toBe(true);
    expect(fdiff.coherence.compositionOrigin).toBe("segment_source");
  });

  test("same basis + same segment CAGR → g_comp = c_P passes by composition identity", () => {
    const r = checkPrimarySourceCoherence({
      anchorTotal: 100,
      primaryCagr: 0.08,
      primaryYear: 2026,
      primarySizeB: 100,
      futureSizes: [{ year: 2030, sizeB: 100 * 1.08 ** 4 }],
      composition: { anchorTotal: 100, shares: { a: 0.4, b: 0.6 }, cagrs: { a: 0.08, b: 0.08 } },
      compositionOrigin: "primary",
    });
    expect(r.status).toBe("pass");
    expect(r.gapPpPerYear).toBeCloseTo(0, 6);
    expect(r.violations.length).toBe(0);
  });

  test("level band: c_P-dependent asymmetric; equals (1.015)^n−1 only at c_P=0; floor −100%", () => {
    for (const n of [1, 4, 9]) {
      const band = levelBandFor(0.08, n);
      expect(band.upperPct).toBeCloseTo(((1.08 + 0.015) / 1.08) ** n - 1, 12);
      expect(band.lowerPct).toBeCloseTo(((1.08 - 0.015) / 1.08) ** n - 1, 12);
      expect(band.upperPct).not.toBeCloseTo(1.015 ** n - 1, 6);
      if (n > 1) expect(band.upperPct).toBeGreaterThan(Math.abs(band.lowerPct));
    }
    const zero = levelBandFor(0, 4);
    expect(zero.upperPct).toBeCloseTo(1.015 ** 4 - 1, 12);
    expect(zero.lowerPct).toBeCloseTo(0.985 ** 4 - 1, 12);
    const floor = levelBandFor(-0.99, 4);
    expect(floor.clampedFloor).toBe(true);
    expect(floor.lowerPct).toBe(-1);
  });

  test("gate decision table (R-3): (a) two-point implied; (b) cagr_only not_applicable; (c) multiple years; (d) back-cast; (e) F≠P degraded; (f) states", () => {
    // (a) no c_P, y_P=2026, future S_P(T) → two-point implied CAGR used as c_P
    const a = checkPrimarySourceCoherence({
      anchorTotal: 1.2,
      primaryCagr: null,
      primaryYear: 2026,
      primarySizeB: 1.2,
      futureSizes: [{ year: 2030, sizeB: 1.2 * 1.1 ** 4 }],
      composition: { anchorTotal: 1.2, shares: { x: 1 }, cagrs: { x: 0.1 } },
      compositionOrigin: "primary",
    });
    expect(a.status).toBe("pass");
    expect(a.primaryCagr).toBeCloseTo(0.1, 10);
    expect(a.basis).toBe("composition");
    // (b) c_P only — no future S_P(T) → not_applicable cagr_only (never pass)
    const b = checkPrimarySourceCoherence({
      anchorTotal: 10,
      primaryCagr: 0.08,
      primaryYear: 2026,
      primarySizeB: 10,
      futureSizes: [],
      composition: { anchorTotal: 10, shares: { x: 1 }, cagrs: { x: 0.2 } },
      compositionOrigin: "primary",
    });
    expect(b.status).toBe("not_applicable");
    expect(b.basis).toBe("cagr_only");
    expect(b.violations.length).toBe(0);
    // (c) multiple years → reference targetYear preferred else largest T
    const c = checkPrimarySourceCoherence({
      anchorTotal: 10,
      primaryCagr: 0.08,
      primaryYear: 2026,
      primarySizeB: 10,
      futureSizes: [
        { year: 2028, sizeB: 10 * 1.08 ** 2 },
        { year: 2032, sizeB: 10 * 1.08 ** 6 },
      ],
      preferredTargetYear: 2028,
      composition: { anchorTotal: 10, shares: { x: 1 }, cagrs: { x: 0.08 } },
      compositionOrigin: "primary",
    });
    expect(c.checkYear).toBe(2028);
    expect(c.alternateYears?.[0].year).toBe(2032);
    const cLargest = checkPrimarySourceCoherence({
      anchorTotal: 10,
      primaryCagr: 0.08,
      primaryYear: 2026,
      primarySizeB: 10,
      futureSizes: [
        { year: 2028, sizeB: 10 * 1.08 ** 2 },
        { year: 2032, sizeB: 10 * 1.08 ** 6 },
      ],
      composition: { anchorTotal: 10, shares: { x: 1 }, cagrs: { x: 0.08 } },
      compositionOrigin: "primary",
    });
    expect(cLargest.checkYear).toBe(2032);
    // (d) y_P > 2026 within window back-casts (2031 is the +5 boundary)
    const d = resolveAnchor2026({ sizeB: 110, year: 2028, cagr: 0.05 });
    expect(d?.backCast).toBe(true);
    expect(d?.method).toBe("projected");
    const at2031 = resolveAnchor2026({ sizeB: 110, year: 2031, cagr: 0.05 });
    expect(at2031?.method).toBe("projected");
    expect(at2031?.backCast).toBe(true);
    const tooFar = resolveAnchor2026({ sizeB: 110, year: 2032, cagr: 0.05 });
    expect(tooFar).toBeNull();
    // (e)/(f) state unions exist in payload types; blocked/degraded flags are covered above.
  });
});

describe("legacy incomplete reference helpers (D-3)", () => {
  test("complete row → [] / false; DataM shape → all three missing fields", () => {
    expect(legacyIncompleteReferenceFields({ base_year: 2026, base_size_b: 10, market_geography: "global" })).toEqual(
      [],
    );
    expect(isLegacyIncompleteReference({ base_year: 2026, base_size_b: 10, market_geography: "domestic" })).toBe(false);
    const datam = { base_year: null, base_size_b: null, market_geography: null };
    expect(legacyIncompleteReferenceFields(datam)).toEqual(["base_year", "base_size_b", "market_geography"]);
    expect(isLegacyIncompleteReference(datam)).toBe(true);
    expect(LEGACY_REFERENCE_FAILURE_CODE).toBe("reference_legacy_incomplete");
  });

  test("single-field omissions, base_size_b=0, and unspecified geography are missing", () => {
    expect(legacyIncompleteReferenceFields({ base_size_b: 10, market_geography: "global" })).toEqual(["base_year"]);
    expect(legacyIncompleteReferenceFields({ base_year: 2026, market_geography: "global" })).toEqual(["base_size_b"]);
    expect(legacyIncompleteReferenceFields({ base_year: 2026, base_size_b: 10, market_geography: null })).toEqual([
      "market_geography",
    ]);
    expect(legacyIncompleteReferenceFields({ base_year: 2026, base_size_b: 0, market_geography: "global" })).toEqual([
      "base_size_b",
    ]);
    expect(
      legacyIncompleteReferenceFields({ base_year: 2026, base_size_b: 10, market_geography: "unspecified" }),
    ).toEqual(["market_geography"]);
    expect(
      legacyIncompleteReferenceFields({ base_year: Number.NaN, base_size_b: -1, market_geography: "both" }),
    ).toEqual(["base_year", "base_size_b", "market_geography"]);
  });
});

describe("payload records: R-6/R-8 surface checks", () => {
  test("region axis weight contract: adopted source's split weights sum to 1; taxonomy version exported", () => {
    expect(typeof REGION_TAXONOMY_VERSION).toBe("string");
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [
        cand({
          label: "R source",
          sizeB: 100,
          regionSplit: {
            China: 24,
            "North America": 31,
            Europe: 17,
            "Asia-Pacific (ex-China)": 18,
            "Middle East & Africa": 6,
            "Latin America & Rest of World": 4,
          },
          regionSplitBasis: "revenue",
          regionSplitMap: "labels→codes",
        }),
      ],
    });
    expect(res.selected?.label).toBe("R source");
    const mapped = Object.entries(res.selected!.candidate.regionSplit!).map(([k, v]) => {
      const r = normalizeRegionLabel(k);
      return { code: "code" in r ? r.code : null, v };
    });
    expect(mapped.every((m) => m.code !== null)).toBe(true);
    const sum = mapped.reduce((a, m) => a + m.v, 0);
    expect(sum).toBeCloseTo(100, 6);
    // EMEA is NOT split into europe + mea
    expect("code" in normalizeRegionLabel("EMEA")).toBe(false);
  });

  test("segment taxonomy version resolution + national_total synthetic segment (R-8/D-26)", () => {
    const cur = resolveSegmentLabels(SEGMENT_TAXONOMY_VERSION, "Construction");
    expect("code" in cur && cur.code).toBe("construction");
    expect("code" in resolveSegmentLabels("9.9.9", "Construction")).toBe(false);
    const nat = resolveSegmentLabels(SEGMENT_TAXONOMY_VERSION, NATIONAL_TOTAL_SEGMENT_CODE);
    expect("code" in nat && nat.code).toBe("national_total");
  });

  test("geo-bridge vocabulary + 2-layer relation: exact/contained_in resolve, overlap/unknown refuse", () => {
    expect(GEO_BUCKETS).toContain("east_asia");
    const kr = resolveCountryRegion("KR", ["KR"]);
    expect(kr.ok).toBe(true);
    const jpInApac = resolveCountryRegion("JP", ["apac_ex_china"]);
    expect(jpInApac.ok).toBe(true);
    const overlap = resolveCountryRegion("DE", ["we"]);
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.reason).toBe("region_overlap_unresolved");
    const legacyKr = resolveLegacyScopeCode("kr", ["KR"]);
    expect(legacyKr.ok).toBe(true);
    if (legacyKr.ok) expect(legacyKr.aliases[0]).toMatchObject({ from: "kr", to: "KR" });
  });

  test("jurisdiction→jurisdictions normalization (R-12)", () => {
    expect(normalizeJurisdictions({ jurisdiction: "South Korea" })).toEqual(["KR"]);
    expect(normalizeJurisdictions({ jurisdictions: ["KR", "US", "KR"] })).toEqual(["KR", "US"]);
    expect(normalizeJurisdictionToken("대한민국")).toBe("KR");
  });

  test("F-4 CAGR_RANGE carve-out: sourced external cell warns, derived cell still violates", () => {
    const base = {
      anchor: { total: 2, sources: [] },
      regions: [{ code: "north_america", label: "NA", weight: 100, mix: { seg_a: 100 }, adjustment: "" }],
      baseline2026: { north_america: { seg_a: 2 } },
      segments: [{ code: "seg_a", label: "A" }],
    };
    const sourced = checkMatrixConsistencyDetailed({
      ...base,
      cagrBase: { north_america: { seg_a: 0.4 } },
      cagrSourceStatus: { north_america: { seg_a: "sourced_external" } },
    });
    expect(sourced.violations.some((v) => v.code === "CAGR_RANGE")).toBe(false);
    expect(sourced.warnings.some((w) => w.code === "cagr_range_sourced")).toBe(true);
    const derived = checkMatrixConsistencyDetailed({
      ...base,
      cagrBase: { north_america: { seg_a: 0.4 } },
    });
    expect(derived.violations.some((v) => v.code === "CAGR_RANGE")).toBe(true);
  });

  test("checkSectionScope is importable from market-sizing and returns SECTION_SCOPE violations", () => {
    const v = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { demandPipeline: "domestic", regulatoryComparison: "domestic" },
      demandPipeline: [{ project: "해외 프로젝트", scope: "domestic", jurisdiction: "US" }],
    });
    expect(v.some((x) => x.code === "SECTION_SCOPE")).toBe(true);
  });
});
