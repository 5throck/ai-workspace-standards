/**
 * S1 CAGR period guard (design 2026-12-16-s1-cagr-period-guard).
 *
 * A one-year growth rate ("from $44.32 billion in 2025 to $53.45 billion in
 * 2026 at a CAGR of 20.6%") must not be stored as the source's multi-year CAGR.
 * The CAGR is dropped (size kept) and reported as a typed warning; a
 * multi-year CAGR and an unknown period are untouched. Pure functions only.
 */
import { describe, expect, test } from "bun:test";
import { assessCagrPeriodFromText, guardCagrPeriod } from "../../app/web-next/lib/cagr-period-guard.ts";
import { renderPrompt } from "../../app/web-next/lib/prompts.ts";

const { EXCERPT_VALUE_BOUNDS, cagrAsFraction, validateExcerptItemsDetailed } = await import(
  "../../app/web-next/lib/market-sizing-pipeline.ts"
);
const { effectiveReferenceCagr } = await import("../../app/web-next/lib/market-calibration.ts");

const URL_RM = "https://www.researchandmarkets.com/reports/6035243/drones-market-report";
const ONE_YEAR_QUOTE =
  "It will grow from $44.32 billion in 2025 to $53.45 billion in 2026 at a compound annual growth rate (CAGR) of 20.6%";
const MULTI_QUOTE =
  "The drones market is projected to reach $53.45 billion in 2026 at a CAGR of 20.3% from 2026 to 2030.";
const UNKNOWN_QUOTE = "The drones market was valued at $53.45 billion in 2026 and is growing at a CAGR of 20.3%.";

const item = (quote: string, over: Record<string, unknown> = {}) => ({
  source_label: "Research and Markets",
  url: URL_RM,
  excerpt_index: 0,
  size_b: 53.45,
  year: 2026,
  quote,
  ...over,
});
const excerpts = (snippet: string) => [{ title: "Drones market report", url: URL_RM, snippet }];
const NUMERIC = ["size_b", "year"];
const OPTS = { optionalNumeric: ["cagr"] };

describe("assessCagrPeriodFromText", () => {
  test("one-year 'from X in 2025 to Y in 2026' is single_year", () => {
    expect(assessCagrPeriodFromText(ONE_YEAR_QUOTE, 0.206)).toMatchObject({
      kind: "single_year",
      fromYear: 2025,
      toYear: 2026,
    });
  });

  test("'CAGR of 20.3% from 2026 to 2030' is multi_year", () => {
    expect(assessCagrPeriodFromText(MULTI_QUOTE, 0.203)).toMatchObject({
      kind: "multi_year",
      fromYear: 2026,
      toYear: 2030,
    });
  });

  test("dash, short-dash, between and en-dash ranges are multi_year", () => {
    expect(assessCagrPeriodFromText("a CAGR of 4.6% (2026-2035)", 0.046).kind).toBe("multi_year");
    expect(assessCagrPeriodFromText("a 4.6% CAGR over 2026-35", 0.046).kind).toBe("multi_year");
    expect(assessCagrPeriodFromText("CAGR of 4.6% between 2026 and 2031", 0.046).kind).toBe("multi_year");
    expect(assessCagrPeriodFromText("advancing at a 4.6% CAGR (2026–2035)", 0.046).kind).toBe("multi_year");
  });

  test("no period near the CAGR, or CAGR figure absent, is unknown", () => {
    expect(assessCagrPeriodFromText(UNKNOWN_QUOTE, 0.203).kind).toBe("unknown");
    expect(assessCagrPeriodFromText(ONE_YEAR_QUOTE, 0.5).kind).toBe("unknown");
    expect(assessCagrPeriodFromText("", 0.1).kind).toBe("unknown");
  });

  test("a forecast-period CAGR next to a one-year range is judged by its own figure", () => {
    const text =
      "from $44.32 billion in 2025 to $53.45 billion in 2026 at a CAGR of 20.6%, and a CAGR of 20.3% over 2026-2030";
    expect(assessCagrPeriodFromText(text, 0.203).kind).toBe("multi_year");
  });
});

describe("guardCagrPeriod", () => {
  test("drops a provable single year; keeps multi-year and unknown", () => {
    expect(guardCagrPeriod({ cagrFrac: 0.206, text: ONE_YEAR_QUOTE })).toMatchObject({
      code: "cagr_single_year_period",
      droppedCagrPct: 20.6,
      fromYear: 2025,
      toYear: 2026,
      source: "quote",
    });
    expect(guardCagrPeriod({ cagrFrac: 0.203, text: MULTI_QUOTE })).toBeNull();
    expect(guardCagrPeriod({ cagrFrac: 0.203, text: UNKNOWN_QUOTE })).toBeNull();
  });

  test("item base/target years one apart drop the CAGR only when the text names no period", () => {
    expect(guardCagrPeriod({ cagrFrac: 0.203, text: UNKNOWN_QUOTE, baseYear: 2026, targetYear: 2027 })).toMatchObject({
      source: "item_years",
    });
    expect(guardCagrPeriod({ cagrFrac: 0.203, text: MULTI_QUOTE, baseYear: 2026, targetYear: 2027 })).toBeNull();
    expect(guardCagrPeriod({ cagrFrac: 0.203, text: UNKNOWN_QUOTE, baseYear: 2026, targetYear: 2030 })).toBeNull();
  });
});

describe("extraction validation applies the guard", () => {
  test("the exact Research and Markets quote: cagr dropped, size kept, drop recorded", () => {
    const { items, rejected } = validateExcerptItemsDetailed(
      [item(ONE_YEAR_QUOTE, { cagr: 0.206 })],
      excerpts(`Drones. ${ONE_YEAR_QUOTE}. Market size 53.45 billion 2026.`),
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(rejected).toHaveLength(0);
    expect(items).toHaveLength(1);
    expect(items[0].values.size_b).toBe(53.45);
    expect(items[0].values.cagr).toBeUndefined();
    expect(items[0].cagrPeriodDrop).toMatchObject({ code: "cagr_single_year_period", droppedCagrPct: 20.6 });
  });

  test("percent notation (20.6) goes through cagrAsFraction and is still guarded", () => {
    expect(cagrAsFraction(20.6)).toBe(0.206);
    const { items } = validateExcerptItemsDetailed(
      [item(ONE_YEAR_QUOTE, { cagr: 20.6 })],
      excerpts(ONE_YEAR_QUOTE),
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(items[0].values.cagr).toBeUndefined();
    expect(items[0].cagrPeriodDrop?.droppedCagrPct).toBe(20.6);
  });

  test("a legitimate multi-year CAGR is still accepted", () => {
    const { items } = validateExcerptItemsDetailed(
      [item(MULTI_QUOTE, { cagr: 0.203 })],
      excerpts(MULTI_QUOTE),
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(items[0].values.cagr).toBe(0.203);
    expect(items[0].cagrPeriodDrop).toBeUndefined();
  });

  test("unknown period is not rejected and not invented: the CAGR is kept as extracted", () => {
    const { items } = validateExcerptItemsDetailed(
      [item(UNKNOWN_QUOTE, { cagr: 0.203 })],
      excerpts(UNKNOWN_QUOTE),
      NUMERIC,
      EXCERPT_VALUE_BOUNDS,
      OPTS,
    );
    expect(items[0].values.cagr).toBe(0.203);
  });

  test("forecast item: target_year one year after base year drops a cagr with no stated period", () => {
    const fcQuote = "The market will reach $60.0 billion in 2027, with a CAGR of 20.3%.";
    const { items } = validateExcerptItemsDetailed(
      [item(fcQuote, { size_b: 60, target_year: 2027, year: 2026, cagr: 0.203 })],
      excerpts(fcQuote),
      ["target_year", "size_b"],
      EXCERPT_VALUE_BOUNDS,
      { optionalNumeric: ["cagr", "year"] },
    );
    expect(items[0].values.target_year).toBe(2027);
    expect(items[0].values.size_b).toBe(60);
    expect(items[0].values.cagr).toBeUndefined();
    expect(items[0].cagrPeriodDrop?.source).toBe("item_years");
  });

  test("downstream: a dropped CAGR leaves the reference without a stated basis", () => {
    const view = effectiveReferenceCagr({
      external_cagr_pct: null,
      external_size_b: 60,
      target_year: 2030,
      base_year: 2026,
      base_size_b: 53.45,
    } as never);
    expect(view.basis).toBe("implied");
    const none = effectiveReferenceCagr({ external_cagr_pct: null, external_size_b: 0, target_year: 0 } as never);
    expect(none.basis).toBe("none");
  });
});

describe("CAGR period rules live in the prompt registry (no prompt text in code)", () => {
  test("s1.search_excerpt_extract carries the CAGR-period rules", () => {
    const system = renderPrompt("s1.search_excerpt_extract", { outputLocale: "ko" }).messages[0].content;
    expect(system).toContain("multi-year forecast-period CAGR");
    expect(system).toContain("target-year size");
    expect(system).toContain("Never report a one-year growth rate");
    expect(system).toContain("leave cagr out");
  });

  test("the pipeline source holds none of those instruction sentences", async () => {
    const src = await Bun.file(new URL("../../app/web-next/lib/market-sizing-pipeline.ts", import.meta.url)).text();
    expect(src).not.toContain("Prefer the forecast-period CAGR");
    expect(src).not.toContain("Never record a one-year growth");
  });
});
