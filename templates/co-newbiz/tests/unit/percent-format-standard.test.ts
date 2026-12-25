// Project percentage display standard (user decision, 2026-12-14) — EVERY
// percentage the product shows carries TWO decimals: a CAGR, a growth rate, a
// region weight, a segment mix, a market share, a gap, a "%p" deviation, a
// calibration rate, a scenario band. `lib/format.ts` owns the number; this file
// pins the helper AND the S1 surfaces that must not drift, so a future tab
// cannot quietly round to another precision.
//
// The same underlying value is deliberately asserted twice — once where it is a
// share (the allocation table) and once where it is a "%p" comparison (the
// region-prior difference column) — because the suffix is the only thing that
// may differ between them.
import { describe, expect, test } from "bun:test";
import { PCT_DECIMALS, PCT_EMPTY, formatPct, pctPoints } from "../../app/web-next/lib/format.ts";

const WEB = "../../app/web-next";

describe("formatPct — one rule, two decimals", () => {
  test("the exported precision is 2 and the empty rendering is an em dash", () => {
    expect(PCT_DECIMALS).toBe(2);
    expect(PCT_EMPTY).toBe("—");
  });

  test("a share-valued number and a CAGR-valued ratio both print two decimals", () => {
    // 16.6667 is already a percentage ("percent" unit); 0.0584 is a fraction.
    expect(formatPct(16.6667, { unit: "percent" })).toBe("16.67%");
    expect(formatPct(0.0584)).toBe("5.84%");
    // The trailing zero is part of the rule — a CAGR never prints "5.8%".
    expect(formatPct(0.05)).toBe("5.00%");
  });

  test("percentage points keep the %p suffix at the same precision", () => {
    expect(pctPoints(3.4, { unit: "percent", signed: true })).toBe("+3.40%p");
    expect(pctPoints(-1.2345, { unit: "percent", signed: true })).toBe("-1.23%p");
    // Same precision, different suffix: the suffix is what distinguishes a
    // difference from a rate, never the decimals.
    for (const v of [0, 0.0584, 16.6667, -3.4]) {
      expect(pctPoints(v, { unit: "percent" })).toBe(formatPct(v, { unit: "percent", suffix: "%p" }));
    }
  });

  test("null, undefined, NaN and Infinity read as the em dash, never as NaN%", () => {
    expect(formatPct(null)).toBe("—");
    expect(formatPct(undefined)).toBe("—");
    expect(formatPct(Number.NaN)).toBe("—");
    expect(formatPct(Number.POSITIVE_INFINITY)).toBe("—");
    expect(pctPoints(null)).toBe("—");
  });

  test("a value that rounds to zero never prints a negative sign or float noise", () => {
    expect(formatPct(-0.00001)).toBe("0.00%");
    // 0.0584 * 100 is 5.839999999999999 in binary floating point.
    expect(formatPct(0.0584)).not.toContain("999");
    expect(formatPct(1 / 3)).toBe("33.33%");
  });

  test("signed comparisons prefix a plus only on positive values", () => {
    expect(formatPct(3.4, { unit: "percent", signed: true })).toBe("+3.40%");
    expect(formatPct(0, { unit: "percent", signed: true })).toBe("0.00%");
    expect(formatPct(-3.4, { unit: "percent", signed: true })).toBe("-3.40%");
  });
});

// ── the S1 surfaces — the reported defect was two tabs disagreeing ──

const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
const { RegionTable } = (await import(`${WEB}/components/stages/market/SizingCharts.tsx`)) as {
  RegionTable: unknown;
};
const { growthAxisPct, growthTooltipPct } = (await import(
  `${WEB}/components/stages/market/SizingCharts.growth.tsx`
)) as {
  growthAxisPct: (v: unknown) => string;
  growthTooltipPct: (v: unknown) => string;
};

/** The smallest matrix the allocation table needs: one region, one segment, one prior. */
const MATRIX = {
  industryLabel: "테스트 산업",
  provenance: "frozen-research",
  anchor: {
    sources: [],
    total: 12,
    regionPrior: {
      state: "selected",
      selected: { label: "IRENA 2024", estimate: 12, year: 2024, share: { china: 15.5 } },
      skipped: [],
      pool: { evidenceSources: 1, withSplit: 1, admissible: 1 },
      thresholds: {
        perRegionPp: 5,
        totalVariationPp: 10,
        conflictPp: 10,
        periodYears: 3,
        definitionGapPct: 20,
      },
      asOf: "2026-12-14",
    },
  },
  regions: [
    {
      code: "china",
      label: "중국",
      weight: 16.6667,
      mix: { seg_a: 5.84 },
      adjustment: "",
      priorWeight: 15.5,
      weightDeviationPp: 3.4,
    },
  ],
  segments: [{ code: "seg_a", label: "세그먼트A" }],
  baseline2026: { china: { seg_a: 100 } },
  cagrBase: { china: { seg_a: 0.06 } },
  consistency: { bottomUpCagr: 6, topDownCagr: 6, tolerance: "" },
};

const renderTable = (): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(RegionTable, { matrix: MATRIX }),
    ),
  );

describe("S1 allocation table and growth chart agree on the same rule", () => {
  test("the allocation table prints weights, mixes and prior values at two decimals", () => {
    const html = renderTable();
    expect(html).toContain("16.67%"); // region weight (share)
    expect(html).toContain("5.84%"); // segment mix (share)
    expect(html).toContain("15.50%"); // external prior (share)
    expect(html).toContain("100.00%"); // allocation total row
    // The same 16.6667 shown as a difference carries "%p" — same digits, other suffix.
    expect(html).toContain("+3.40%p");
  });

  test("the growth chart's axis formatter and tooltip formatter are one function", () => {
    expect(growthAxisPct).toBe(growthTooltipPct);
    expect(growthAxisPct(0.0584)).toBe("5.84%");
    expect(growthTooltipPct(0.0584)).toBe("5.84%");
    expect(growthAxisPct(0.166667)).toBe("16.67%");
    // Axis ticks and tooltips of a percentage chart can never disagree again.
    for (const v of [0, 0.0584, 0.166667, -0.031]) {
      expect(growthAxisPct(v)).toBe(growthTooltipPct(v));
    }
  });

  test("the same value as a share and as a delta keeps each suffix, one precision", () => {
    const html = renderTable();
    expect(html).toContain("16.67%"); // share
    expect(pctPoints(16.6667, { unit: "percent" })).toBe("16.67%p");
    // Neither form may fall back to the source's 16.6667 raw digits.
    expect(html).not.toContain("16.6667");
    expect(pctPoints(16.6667, { unit: "percent" })).not.toContain("16.6667");
  });
});

// ── the rest of the product — library formatters, a stage surface, the API ──
//
// The rule is product-wide, so the same two decimals are pinned OUTSIDE S1: the
// non-UI formatters in `lib/` that feed report text, gate briefs and evidence
// notes; one stage screen that prints a probability and its sensitivity shares;
// and a source scan over `app/api/`, whose routes build prompt text by hand.
//
// The `unit` convention is the part worth pinning: a stored RATIO (0.0584) and a
// stored PERCENT (5.84) print the same string only when the caller picks the
// right one, and a wrong pick is a silent 100× error.

const { formatBp, formatPct: formatPctLib } = (await import(`${WEB}/lib/format.ts`)) as {
  formatBp: (v: number | null | undefined) => string;
  formatPct: (v: number | null | undefined, o?: unknown) => string;
};
const { formatPctOrNa } = (await import(`${WEB}/lib/synthetic-value.ts`)) as {
  formatPctOrNa: (v: number | null | undefined) => string;
};
const { formatTargetValue } = (await import(`${WEB}/lib/business-targets-format.ts`)) as {
  formatTargetValue: (v: number, u: "pct" | "krw_m" | "years" | "none", l?: string) => string;
};
const { formatWaccValue } = (await import(`${WEB}/lib/company-page-format.ts`)) as {
  formatWaccValue: (v: number | null, u: "ratio" | "multiple") => string;
};
const { formatRate } = (await import(`${WEB}/lib/gate-integrity-kpis-view.ts`)) as {
  formatRate: (v: number | null) => string;
};
const { formatRange } = (await import(`${WEB}/lib/synergy-market-summary.ts`)) as {
  formatRange: (min: number | null, max: number | null, signed?: boolean) => string | null;
};
const { retentionText } = (await import(`${WEB}/lib/post-management-view.ts`)) as {
  retentionText: (pct: number | null, locale?: string) => string;
};
const { shareUnsourcedLabel } = (await import(`${WEB}/lib/share-guard.ts`)) as {
  shareUnsourcedLabel: (rate: number) => string;
};

describe("lib/ — non-UI formatters carry the same two decimals", () => {
  test("ratio-fed helpers scale ×100 and percent-fed helpers format as given", () => {
    // ratio convention (the default) — a stored fraction
    expect(formatPctLib(0.0584)).toBe("5.84%");
    expect(formatBp(9200)).toBe("92.00%"); // basis points are hundredths of a percent
    expect(formatWaccValue(0.0285, "ratio")).toBe("2.85%");
    expect(formatTargetValue(0.0584, "pct")).toBe("5.84%"); // a bc target is a RATIO
    expect(formatPctOrNa(12.34)).toBe("12.34%"); // this helper's input is already a percent
    // percent convention — a stored `*_pct` field
    expect(retentionText(87.5)).toBe("87.50%");
    expect(formatRange(5.84, 7.1)).toBe("5.84–7.10"); // the caller appends "%" or "%p"
  });

  test("a percentage-point range keeps the caller's unit but the same digits", () => {
    expect(formatRange(1.4487, 2, true)).toBe("+1.45–+2.00");
    expect(`${formatRange(1.4487, 2, true)}%p`).toBe("+1.45–+2.00%p");
  });

  test("a missing value is the em dash, never 0%", () => {
    expect(formatBp(null)).toBe("—");
    expect(formatPctOrNa(Number.NaN)).toBe("산정 불가"); // this helper's own absence word
    expect(formatWaccValue(null, "ratio")).toBe("N/A");
    expect(formatRate(null)).toBe("-");
    expect(formatPctLib(undefined)).toBe("—");
  });

  test("a mid-sentence threshold is not a different precision from the measurement beside it", () => {
    // The financial rubric prints a measured rate and its threshold in one sentence;
    // a one-decimal threshold beside a two-decimal measurement is the defect this pins.
    const draft = draftFinancialVerdict(
      "revenue_5y",
      {
        available: true,
        years: ["2023", "2024", "2025"],
        series: [
          {
            key: "revenue",
            label: "매출액",
            points: [
              { year: "2023", value: 100 },
              { year: "2024", value: 110 },
              { year: "2025", value: 121 },
            ],
          },
        ],
        ratios: [
          { year: "2024", revenueGrowth: 0.1 },
          { year: "2025", revenueGrowth: 0.1 },
        ],
        missingAccounts: [],
        notes: [],
      } as never,
      null,
    );
    expect(draft.note).toContain("+10.00%"); // the measurement
    expect(draft.note).toContain("충족 ≥+5.00%"); // the threshold, same precision
    expect(draft.note).not.toMatch(/\+10\.0%|≥\+5%/u);
  });
});

const { S8InvestUncertaintyBlock } = (await import(`${WEB}/components/stages/S8InvestUncertaintyBlock.tsx`)) as {
  S8InvestUncertaintyBlock: unknown;
};

/** The smallest confirmed-run view the block renders: one cap breach, two sensitivities. */
const UNCERTAINTY_VIEW = {
  hasRun: true,
  opportunityId: "opp-1",
  run: {
    id: "run-1",
    hash: "abcdef1234567890",
    confirmedBy: "analyst",
    confirmedAt: "2026-12-14T09:00:00Z",
    drawCount: 500,
  },
  total: { p50: 120000, p95: 180000 },
  exceed: { envelopeKrwM: 150000, probability: 0.1234 },
  topSensitivities: [
    { key: "capex", label: "설비투자", share: 0.5834, swingKrwM: 4200 },
    { key: "opex", label: "운영비", share: 0.4166, swingKrwM: 3100 },
  ],
  npv: { state: "in_effect", stale: false, reason: null, label: "", includes: true },
  disclaimer: "S5 투자 시뮬레이션 요약",
  infoLine: null,
};

describe("components/stages/ — a stage surface prints two decimals", () => {
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(S8InvestUncertaintyBlock, { view: UNCERTAINTY_VIEW }),
    ),
  );

  test("the budget-cap probability and the sensitivity shares both use the standard", () => {
    expect(html).toContain("12.34%"); // P(exceed) — a ratio
    expect(html).toContain("58.34%"); // sensitivity share — a ratio
    expect(html).toContain("41.66%");
  });

  test("no figure on the block falls back to a one- or zero-decimal percentage", () => {
    expect(html).not.toContain("12.3%");
    expect(html).not.toContain("58.3%");
    // Every percentage token the block prints carries exactly two decimals.
    for (const m of html.match(/\d+(?:\.\d+)?%/gu) ?? []) {
      expect(m).toMatch(/^\d+\.\d\d%$/u);
    }
  });
});

const { readdirSync, readFileSync } = (await import("node:fs")) as typeof import("node:fs");
const { join, dirname } = (await import("node:path")) as typeof import("node:path");
const { draftFinancialVerdict } = (await import(`${WEB}/lib/brownfield-financial-rubric.ts`)) as {
  draftFinancialVerdict: (ref: string, a: unknown, t: unknown) => { status: string; note: string };
};
/** `app/web-next/app/api` — the dirname of this file is tests/unit. */
const API_DIR = join(dirname(import.meta.dir), "..", "app", "web-next", "app", "api");

describe("app/api/ — a route builds its percentage text through the helper", () => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".ts")) files.push(p);
    }
  };
  walk(API_DIR);

  const offendersOf = (pattern: RegExp): string[] =>
    files.filter((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .some((line) => pattern.test(line)),
    );

  test("no API route formats a percentage with an inline precision literal", () => {
    // A `toFixed(1|2)` whose result is immediately followed by the percent sign.
    // Money (`$...toFixed(2)}B`) and multiples (`toFixed(2)}x`) are not percentages.
    expect(offendersOf(/toFixed\(\s*[012]\s*\)\s*\}?\s*%/u)).toEqual([]);
  });

  test("no API route multiplies a ratio into a percentage template by hand", () => {
    expect(offendersOf(/\(\s*[A-Za-z_.]+(?:\?\.)?[^()]*\*\s*100\s*\)\s*\.toFixed/u)).toEqual([]);
  });
});
