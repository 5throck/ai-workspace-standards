// @version 1.0.0
/**
 * The two-decimal percentage rule (docs/guidelines/number-format.md, user decision
 * 2026-12-14) OUTSIDE the S1 market-sizing surface — the S1 half is pinned by
 * percent-format-standard.test.ts. This file pins one surface per swept area so a
 * future edit cannot quietly reintroduce a call-site precision:
 *
 *  - WACC / beta       — DerivationTable (rendered) + the credit cross-check "%p" line
 *  - admin console     — the governance KPI table (rendered)
 *  - business case     — ValuationMethodology / ParamsPanel / TargetCostingPanel (source)
 *  - DD + project pages — debtor/customer-CoC/comp-parity/PMI/backtest pages (source)
 *
 * Unit care is the reason a static pin alone is not enough: a fraction (0.0584)
 * passed with unit "percent" prints 0.06%, and a percent-point figure (5.84)
 * passed with unit "ratio" prints 584.00%. Each area's prior convention is
 * asserted below next to the site it governs.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { formatPct } from "../../app/web-next/lib/format.ts";

const WEB = "../../app/web-next";
const read = (p: string) => readFileSync(new URL(`../../app/web-next/${p}`, import.meta.url), "utf8");

// ── the helper's unit contract, stated with the two conventions this sweep found ──
describe("formatPct — the two stored conventions", () => {
  test("a fraction takes unit ratio; a pre-scaled figure takes unit percent", () => {
    // Ratio convention: WACC components, target_margin, gap_ratio, covenant headroom,
    // financial-analysis ratios, governance review rates.
    expect(formatPct(0.095)).toBe("9.50%");
    expect(formatPct(0.25)).toBe("25.00%");
    // Percent convention: concentration_pct, gap_pct, agreement_pct, deviation_pct,
    // credit-spread reference rows, bond coupons, IR instrument rates.
    expect(formatPct(18.5, { unit: "percent" })).toBe("18.50%");
    expect(formatPct(100, { unit: "percent" })).toBe("100.00%");
  });

  test("the two units are never interchangeable — the same number shifts 100×", () => {
    expect(formatPct(5.84, { unit: "percent" })).toBe("5.84%");
    expect(formatPct(0.0584)).toBe("5.84%");
    expect(formatPct(5.84)).toBe("584.00%");
  });
});

// ── render helpers (house pattern: credit-rating-evidence-render.test.ts) ──
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const { AuthProvider } = (await import(`${WEB}/lib/auth-client.tsx`)) as { AuthProvider: unknown };
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;

const render = (el: unknown) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(AuthProvider, null, el),
    ),
  );

// ── WACC / beta ──
const { assembleDerivation } = (await import("../../db/lib/wacc-components.ts")) as {
  assembleDerivation: (input: Record<string, number>) => unknown;
};
const { DerivationTable } = (await import(`${WEB}/components/wacc/DerivationTable.tsx`)) as {
  DerivationTable: unknown;
};
const { ReviewAuditPanel } = (await import(`${WEB}/components/admin/console/GovernanceSections.tsx`)) as {
  ReviewAuditPanel: unknown;
};

describe("WACC derivation table — every step result is a ratio at two decimals", () => {
  test("the cost-of-equity step prints 9.50%, not 9.5% or 0.10%", () => {
    // Components are ratios (0.035 = 3.5%), the convention every WACC field uses.
    const derivation = assembleDerivation({
      "wacc.risk_free": 0.035,
      "wacc.erp": 0.05,
      "wacc.beta_levered": 1.2,
      "wacc.size_premium": 0,
      "wacc.cost_of_debt": 0.05,
      "wacc.tax_rate": 0.25,
      "wacc.target_de": 0.5,
    });
    const html = render(createElement(DerivationTable, { derivation }));
    expect(html).toContain("9.50%");
    expect(html).not.toMatch(/\d\.\d%/); // never a one-decimal percentage
  });
});

describe("WACC evidence — a percentage-point difference carries two decimals and %p", () => {
  const src = read("components/wacc/CreditRatingEvidence.tsx");
  test("the cross-check gap goes through formatPct/percent, not toFixed(1)", () => {
    // warn_gap_pp is already percentage points (2 = 2%p) — unit "percent".
    expect(src).toContain('formatPct(crosscheck.warnGapPp, { unit: "percent", suffix: "" })');
    expect(src).not.toContain("warnGapPp.toFixed(");
  });
  test("BetaPanel axis ticks and the idiosyncratic share use the helper", () => {
    const beta = read("components/wacc/BetaPanel.tsx");
    expect(beta).toContain("formatter: (v: number) => formatPct(v)");
    expect(beta).not.toContain("* 100).toFixed(");
    // The longer tick labels are paid for with fewer ticks, never with less precision.
    expect(beta).toContain("splitNumber: 4");
  });
});

// ── admin console ──
describe("admin governance KPIs — review-agreement rates are ratios at two decimals", () => {
  const rate = (key: string, sampled: number, agreed: number) => ({
    key,
    sampled,
    agreed,
    rate: sampled === 0 ? null : agreed / sampled,
  });

  test("a 1/3 agreement rate renders 33.33%, and an empty sample renders an em dash", () => {
    const ctx = {
      section: "governance",
      reviewAudit: {
        overall: rate("overall", 3, 1),
        by_domain: [rate("functional", 4, 3)],
        by_quarter: [rate("2026-Q4", 0, 0)],
        suggested_sample_rate: 0.25,
        note: null,
      },
    };
    const html = render(createElement(ReviewAuditPanel, { ctx }));
    expect(html).toContain("33.33%");
    expect(html).toContain("75.00%");
    expect(html).toContain("25.00%"); // the recommended sample rate in the intro sentence
    expect(html).not.toMatch(/\d\.\d%/);
  });
});

// ── business case, DD and the project pages: the source-level pins ──
const SWEPT: Array<[file: string, unit: "ratio" | "percent", why: string]> = [
  ["components/business-case/ValuationMethodology.tsx", "ratio", "growth / sigma / IRR / WACC are fractions"],
  ["components/business-case/ParamsPanel.tsx", "ratio", "growth override, market share, opex/capex ratios"],
  ["components/business-case/TargetCostingPanel.tsx", "ratio", "target_margin and gap_ratio are [0,1) ratios"],
  ["components/FinancialAnalysisPanel.tsx", "ratio", "revenue_growth, operating_margin, debt_ratio, ROE"],
  ["app/projects/[id]/customer-coc/page.tsx", "percent", "concentration_pct is stored 0..100"],
  ["app/projects/[id]/comp-parity/page.tsx", "percent", "gap_pct is a percent-point difference"],
  ["app/projects/[id]/agent-runs/page.tsx", "percent", "agreement_pct is stored 0..100"],
  ["app/projects/[id]/debt/page.tsx", "percent", "instrument rate is percent; headroom is a fraction"],
  ["app/projects/[id]/backtest/page.tsx", "percent", "*_deviation_pct is stored in percentage points"],
  ["components/wacc/WaccPanel.tsx", "ratio", "WACC components are fractions, reference rows are percent"],
  ["components/wacc/DerivationTable.tsx", "ratio", "derivation step results are fractions"],
  ["components/admin/console/GovernanceSections.tsx", "ratio", "review agreement rates are fractions"],
];

describe("swept surfaces route every percentage through the shared helper", () => {
  for (const [file, unit, why] of SWEPT) {
    test(`${file} (${unit} convention — ${why})`, () => {
      const src = read(file);
      expect(src).toContain("formatPct");
      // No call-site precision in front of a percentage: `(x * 100).toFixed(n)`
      // and bare `${x.toFixed(n)}%` are the two shapes the rule removes.
      expect(src).not.toMatch(/\([^()]*\*\s*100\)\.toFixed\(/);
      expect(src).not.toMatch(/toFixed\(\d\)\}%/);
    });
  }

  test("the pmi page delegates its basis-point display to the one lib helper", () => {
    // The page has no percentage arithmetic of its own: `bpToPercent`
    // (lib/post-management-view.ts, backed by `formatBp`) owns the bp -> percent
    // step and states `unit: "percent"` there, so the screen cannot drift.
    const src = read("app/projects/[id]/pmi/page.tsx");
    expect(src).toContain('import { bpToPercent } from "../../../../lib/post-management-view.ts"');
    expect(src).not.toMatch(/\*\s*100/);
    expect(src).not.toMatch(/toFixed\(/);
    const helper = read("lib/post-management-view.ts");
    expect(helper).toContain("formatBp(bp)");
  });

  test("the pre-scaled fields declare unit percent rather than a silent ×100", () => {
    for (const file of [
      "app/projects/[id]/customer-coc/page.tsx",
      "app/projects/[id]/comp-parity/page.tsx",
      "app/projects/[id]/agent-runs/page.tsx",
      "app/projects/[id]/backtest/page.tsx",
    ]) {
      expect(read(file)).toContain('unit: "percent"');
    }
  });
});
