// S8 deterministic helper locale tests (design 2026-12-19-multilingual-coverage
// §8 S8): business-targets basis/reason text, s5-linkage-labels and
// beta-collection-view render from catalogs in the requested locale while the
// ko default output stays unchanged.
import { describe, expect, test } from "bun:test";
import { evaluateTargets, evaluateTargetsForCase } from "../../app/web-next/lib/business-targets.ts";
import { s5ParamLinkage, s5ScopeNoteKeys, s5SourceLineParts } from "../../app/web-next/lib/s5-linkage-labels.ts";
import {
  formatSeriesStat,
  indexOptionLabel,
  indexPairingNote,
  parseBetaSeriesResponse,
  runDisabledReason,
  seriesRange,
  statusMessage,
} from "../../app/web-next/lib/beta-collection-view.ts";
import {
  attainmentView,
  bannerText,
  goalsBannerState,
  sourceView,
} from "../../app/web-next/lib/business-goals-view.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const stat = (count: number) => ({
  count,
  first_date: count ? "2026-01-01" : null,
  last_date: count ? "2026-04-01" : null,
});

describe("business-targets basis locale", () => {
  test("evaluateTargetsForCase and evaluateTargets render en/ja without Hangul", () => {
    const target = {
      row: {
        id: "bt-1",
        metric_key: "npv",
        label: null,
        direction: "gte" as const,
        target_value: 100,
        created_at: "2026-01-01T00:00:00.000Z",
      },
      source: "project" as const,
      shadowed: [],
      overridden: null,
      rationale: "English goal rationale",
      source_name: "Goal",
    };
    const caseView = {
      id: "case-1",
      kind: "valuation",
      name: "Base",
      horizon_years: 5,
      scenario: "base" as const,
      variant: "market_forward" as const,
      target_id: null,
      target_name: null,
      source: "generated" as const,
      recommended: true,
      adopted: true,
      created_by: "test",
      created_at: "2026-01-01T00:00:00.000Z",
      archived_at: null,
      archived_by: null,
      lines: [],
      simulations: [
        { id: "sim-1", model_id: "case-1", scenario: "base", percentile: "p50", npv_krw_m: 100, irr: 0.1, note: null },
      ],
    };
    const en = evaluateTargetsForCase([target], caseView as never, "base", undefined, "en")[0];
    expect(en.actual_basis).toContain("This case");
    expect(en.actual_basis).not.toMatch(HANGUL);
    const ja = evaluateTargetsForCase([target], caseView as never, "base", undefined, "ja")[0];
    // ja preview catalog falls back to en -> still no Hangul.
    expect(ja.actual_basis).not.toMatch(HANGUL);

    const noCase = evaluateTargets([target], null, null, "adopted", "en")[0];
    expect(noCase.actual_basis).toContain("No Business Case to judge");
    expect(noCase.actual_basis).not.toMatch(HANGUL);
    expect(noCase._localization?.fallbacks).toContain("/rationale");
    // ko default stays byte-identical to the legacy wording.
    const ko = evaluateTargets([target], null, null)[0];
    expect(ko.actual_basis).toContain("판정할 Business Case 없음");
  });

  test("goal/banner/source view helpers render en without Hangul", () => {
    expect(bannerText(goalsBannerState({ project: 1, affiliate: 0, group: 0 }, true), "en").message).not.toMatch(
      HANGUL,
    );
    expect(attainmentView("met", "en").label).not.toMatch(HANGUL);
    expect(sourceView("project", "en").label).not.toMatch(HANGUL);
  });
});

describe("s5-linkage-labels locale", () => {
  const ctx = { basis: "s5_pnl" as const, run: { drawCount: 500 }, s8Iterations: 2000, planCapexZero: true };

  test("every parameter cell renders catalog text in en and keeps ko defaults", () => {
    for (const key of ["capture", "opex", "capex", "initial", "sigma", "iterations", "ramp"] as const) {
      const en = s5ParamLinkage(key, ctx, "en");
      expect(en.detail, key).not.toMatch(HANGUL);
      expect(en.text, key).not.toMatch(HANGUL);
      const ko = s5ParamLinkage(key, ctx);
      expect(ko.text).toContain("S5");
    }
    expect(s5ParamLinkage("iterations", ctx, "en").detail).toContain("S5 runs 500 / S8 2,000");
    expect(s5ParamLinkage("capture", ctx, "ja").detail).not.toMatch(HANGUL);
  });

  test("source line parts format numbers with the requested locale", () => {
    const ratios = { opexRatio: 0.25, capexRatio: 0.1, initialInvestmentRatio: 0.05 };
    const ko = s5SourceLineParts("ratio", null, ratios);
    const en = s5SourceLineParts("ratio", null, ratios, "en");
    expect(ko.params.opex).toBe("25.00%");
    expect(en.params.opex).toBe("25.00%");
    expect(en.key).toBe("components.s5Linkage.sourceRatio");
    expect(s5ScopeNoteKeys("s5_pnl").length).toBe(3);
  });
});

describe("beta-collection-view locale", () => {
  test("status, statistics, index labels and pairing notes render en without Hangul", () => {
    const statuses = ["none", "no_stock", "no_index", "insufficient", "ready"] as const;
    for (const status of statuses) {
      const en = statusMessage({ status, aligned: stat(12), min_rows: 63, index_market: "KOSDAQ" }, "en");
      expect(en, status).not.toMatch(HANGUL);
      const ko = statusMessage({ status, aligned: stat(12), min_rows: 63, index_market: "KOSDAQ" });
      expect(ko.length, status).toBeGreaterThan(0);
    }
    expect(statusMessage({ status: "ready", aligned: stat(80), min_rows: 63 }, "en")).toBe("80 days available");
    expect(formatSeriesStat("Stock", stat(5), "en")).toBe("Stock: 5 days (2026-01-01 ~ 2026-04-01)");
    expect(seriesRange(stat(5), "en")).toContain("5 days");
    expect(indexOptionLabel("KOSDAQ", "KOSDAQ", "en")).toBe("KOSDAQ index (listing-market basis)");
    expect(
      indexPairingNote({ index_market: "KOSPI", listing_market: "KOSDAQ", index_fallback: true }, false, "en"),
    ).toContain("fell back");
    expect(runDisabledReason(0, "ready", "en")).toContain("Load the collected data first");
    expect(parseBetaSeriesResponse(true, null, "en")).toEqual({
      ok: false,
      message: "Could not load the collected data.",
    });
  });
});
