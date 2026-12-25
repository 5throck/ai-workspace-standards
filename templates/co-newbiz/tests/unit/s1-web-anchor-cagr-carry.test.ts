/**
 * S1 web anchor CAGR carry (design 2026-12-15-s1-web-anchor-cagr-carry).
 *
 * A web anchor candidate whose stated base year is not 2026 can only be
 * projected to the 2026 anchor with its own CAGR. The extraction step therefore
 * has to carry a stated CAGR (as a fraction) without ever rejecting an item that
 * lacks one. Pure functions only — no LLM, no DB.
 */
import { describe, expect, test } from "bun:test";
import {
  resolveAnchor2026,
  selectPrimarySource,
  type PrimarySourceCandidate,
} from "../../app/web-next/lib/market-pinning.ts";

const { EXCERPT_VALUE_BOUNDS, cagrAsFraction, validateExcerptItems, validateExcerptItemsDetailed } = await import(
  "../../app/web-next/lib/market-sizing-pipeline.ts"
);

const URL_GMI = "https://www.gminsights.com/industry-analysis/example-market";
const SNIPPET =
  "The market was valued at USD 21.40 billion in 2025 and USD 22.35 billion in 2026, advancing at a 4.6% CAGR (2026–2035).";
const EXCERPTS = [{ title: "GMI example market", url: URL_GMI, snippet: SNIPPET }];
// Same call shape as the anchor extraction: size/year required, cagr optional.
const NUMERIC = ["size_b", "year"];
const OPTS = { optionalNumeric: ["cagr"] };

const item = (over: Record<string, unknown> = {}) => ({
  source_label: "GMI",
  url: URL_GMI,
  excerpt_index: 0,
  size_b: 21.4,
  year: 2025,
  ...over,
});

describe("anchor extraction carries a stated CAGR as a fraction", () => {
  test("(a) an in-bounds fractional cagr is kept in values", () => {
    const out = validateExcerptItems(
      { items: [item({ cagr: 0.046 })] }.items,
      EXCERPTS,
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(out).toHaveLength(1);
    expect(out[0].values.cagr).toBe(0.046);
    expect(out[0].values.year).toBe(2025);
  });

  test("(a2) a percent-notation cagr (4.6) is rescaled to 0.046, and still passes snippet grounding", () => {
    const out = validateExcerptItems([item({ cagr: 4.6 })], EXCERPTS, NUMERIC, EXCERPT_VALUE_BOUNDS, OPTS);
    expect(out).toHaveLength(1);
    expect(out[0].values.cagr).toBe(0.046);
  });

  test("(b) an item without cagr is still accepted (cagr is optional, not required)", () => {
    const { items, rejected } = validateExcerptItemsDetailed([item()], EXCERPTS, NUMERIC, EXCERPT_VALUE_BOUNDS, OPTS);
    expect(items).toHaveLength(1);
    expect(items[0].values.cagr).toBeUndefined();
    expect(rejected).toEqual([]);
  });

  test("(c) an out-of-bounds cagr is dropped but the item survives", () => {
    for (const bad of [150, 0, -0.05, 0.0001]) {
      const { items } = validateExcerptItemsDetailed(
        [item({ cagr: bad })],
        EXCERPTS,
        NUMERIC,
        EXCERPT_VALUE_BOUNDS,
        OPTS,
      );
      expect(items).toHaveLength(1);
      expect(items[0].values.cagr).toBeUndefined();
      expect(items[0].values.size_b).toBe(21.4);
    }
  });

  test("(c2) a cagr that is not in the snippet still rejects the item (existing grounding rule, unchanged)", () => {
    const { items, rejected } = validateExcerptItemsDetailed(
      [item({ cagr: 0.123 })],
      EXCERPTS,
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(items).toHaveLength(0);
    expect(rejected[0]?.reason).toBe("number_not_in_source");
  });

  test("cagrAsFraction: fractions untouched, (0.99, 99] treated as percent, rest left for the bounds check", () => {
    expect(cagrAsFraction(0.046)).toBe(0.046);
    expect(cagrAsFraction(0.99)).toBe(0.99);
    expect(cagrAsFraction(4.6)).toBe(0.046);
    expect(cagrAsFraction(12.25)).toBe(0.1225);
    expect(cagrAsFraction(99)).toBe(0.99);
    expect(cagrAsFraction(150)).toBe(150);
    expect(cagrAsFraction("4.6")).toBe("4.6");
    expect(cagrAsFraction(Number.NaN)).toBeNaN();
  });
});

describe("a carried cagr lets a non-2026 web candidate through selectPrimarySource", () => {
  const poolCand = (over: Partial<PrimarySourceCandidate> = {}): PrimarySourceCandidate => ({
    label: "GMI",
    url: URL_GMI,
    origin: "pool",
    sizeB: 21.4,
    year: 2025,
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

  test("(d) year 2025 + extracted cagr is eligible and projected to 2026", () => {
    const [extracted] = validateExcerptItems([item({ cagr: 4.6 })], EXCERPTS, NUMERIC, EXCERPT_VALUE_BOUNDS, OPTS);
    // Mirrors the pool-candidate mapping in the pipeline: values.cagr -> candidate.cagr.
    const cand = poolCand({ sizeB: extracted.values.size_b, year: extracted.values.year, cagr: extracted.values.cagr });
    const res = selectPrimarySource({ marketGeography: "global", candidates: [cand] });
    expect(res.skipped.find((s) => s.reason === "reverse_projection_impossible")).toBeUndefined();
    expect(res.selected?.toAnchor2026.method).toBe("projected");
    expect(res.selected?.toAnchor2026.anchorTotal).toBeCloseTo(21.4 * 1.046, 6);
  });

  test("(d2) the same 2025 candidate without cagr is the failure mode this fix removes", () => {
    const res = selectPrimarySource({ marketGeography: "global", candidates: [poolCand({ cagr: null })] });
    expect(res.selected).toBeNull();
    expect(res.skipped[0]?.reason).toBe("reverse_projection_impossible");
    expect(resolveAnchor2026({ sizeB: 21.4, year: 2025, cagr: null })).toBeNull();
  });

  test("a stated 2026 value is used as-is (same_year, no cagr needed)", () => {
    const [extracted] = validateExcerptItems(
      [item({ size_b: 22.35, year: 2026 })],
      EXCERPTS,
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [poolCand({ sizeB: extracted.values.size_b, year: extracted.values.year })],
    });
    expect(res.selected?.toAnchor2026.method).toBe("same_year");
  });
});
