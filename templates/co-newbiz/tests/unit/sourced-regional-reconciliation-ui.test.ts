import { describe, expect, test } from "bun:test";

const WEB = "../../app/web-next";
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
const { SizingRegionalModelInputs } = (await import(
  `${WEB}/components/stages/market/SizingRegionalModelInputs.tsx`
)) as { SizingRegionalModelInputs: unknown };

const provenance = (kind: string) => ({ kind });
const matrix = {
  sourcedRegionalModel: {
    sources: [{ key: "world", label: "World publisher" }],
    regions: [
      {
        code: "north",
        label: "North",
        allocation: "fixed",
        base_terms: [{ source_key: "world", year: 2026, usd_b: 40, operation: "add" }],
        forecast_terms: [{ source_key: "world", year: 2031, usd_b: 70.493, operation: "add" }],
        forecast_year: 2031,
        rationale: "Reported regional margin",
      },
    ],
  },
  sourcedRegionalReconciliation: {
    normalization_year: 2031,
    periods: 5,
    tolerance: { relative: 0.001, absolute_usd_b: 0.0001 },
    world: {
      base_usd_b: 100,
      forecast_usd_b: 161.051,
      cagr: 0.1,
      source_key: "world",
      base_provenance: provenance("source_terms"),
      forecast_provenance: provenance("source_terms"),
    },
    regions: {
      base_sum_usd_b: 100,
      forecast_sum_usd_b: 161.051,
      base_delta_usd_b: 0,
      forecast_delta_usd_b: 0,
      matched: true,
      entries: [
        {
          code: "north",
          label: "North",
          base_usd_b: 40,
          forecast_usd_b: 70.493,
          growth_cagr: 0.12,
          base_provenance: provenance("direct_observation"),
          forecast_provenance: provenance("direct_observation"),
          growth_provenance: provenance("direct_observation"),
        },
      ],
    },
    segments: {
      base_sum_usd_b: 100,
      forecast_sum_usd_b: 161.051,
      base_delta_usd_b: 0,
      forecast_delta_usd_b: 0,
      matched: true,
      entries: [
        {
          code: "gen",
          label: "Generation",
          share_pct: 60,
          base_usd_b: 60,
          forecast_usd_b: 96.63,
          forecast_cagr: 0.1,
          base_provenance: provenance("source_terms"),
          forecast_provenance: provenance("source_terms"),
          growth_provenance: provenance("source_terms"),
        },
      ],
    },
    cells: [
      {
        region_code: "north",
        segment_code: "gen",
        base_usd_b: 25,
        forecast_usd_b: 45,
        cagr: 0.1247,
        fixed: true,
        provenance: provenance("ras_estimate"),
      },
    ],
    adjustments: [
      {
        kind: "tolerance_adjustment",
        detail: "Adjusted residual region rest by 0.000001 USD B.",
        adjusted: true,
        reason: "Within tolerance.",
      },
    ],
  },
};

describe("SizingRegionalModelInputs reconciliation display", () => {
  test("renders reconciliation summary, provenance labels and adjustments", () => {
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(SizingRegionalModelInputs, { matrix }),
      ),
    );
    expect(html).toContain("권역·세그먼트 합계 검증과 출처");
    expect(html).toContain("161.05");
    expect(html).toContain("직접 관측값");
    expect(html).toContain("출처 산식");
    expect(html).toContain("조정 및 허용 오차 기록");
    expect(html).toContain("Adjusted residual region rest");
  });
});
