// S1 step-5 forecast consistency warnings (design 2026-12-15-s1-search-source-acquisition
// D-14 / §8): forecast_incoherent and forecast_source_mismatch surface an amber
// notice near the external forecast, explaining the exclusion without claiming
// a gap exists. Horizon mismatch rendering stays untouched.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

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
const { ForecastConsistencyWarning, SectionScopeBadge } = (await import(
  `${WEB}/components/stages/market/PinningViews.tsx`
)) as {
  ForecastConsistencyWarning: unknown;
  SectionScopeBadge: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const lookup = (obj: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      obj,
    );

describe("ForecastConsistencyWarning — step 5 notices", () => {
  test("renders amber forecast_incoherent notice with expandable detail detail in ko/en", () => {
    const html = render(
      createElement(ForecastConsistencyWarning, {
        warnings: [{ code: "forecast_incoherent", detail: "implied CAGR mismatch vs primary", section: "consistency" }],
      }),
    );
    expect(html).toContain('data-testid="forecast-consistency-warning"');
    expect(html).toContain('data-testid="forecast-warning-forecast_incoherent"');
    expect(html).toContain("status-amber");
    expect(html).toContain("외부 전망 추출이 primary 출처의 CAGR과 모순되어 제외됨");
    expect(html).toContain("이 버전에는 외부 전망 격차가 없습니다");
    expect(html).toContain("<details");
    expect(html).toContain("상세 사유 보기");
    expect(html).toContain("implied CAGR mismatch vs primary");
    expect(html).toContain('title="implied CAGR mismatch vs primary"');

    const enHtml = render(
      createElement(ForecastConsistencyWarning, {
        warnings: [{ code: "forecast_incoherent", detail: "implied CAGR mismatch vs primary" }],
      }),
      "en",
    );
    expect(enHtml).toContain("Forecast extraction conflicted with the primary source CAGR and was excluded");
    expect(enHtml).toContain("This version has no external forecast gap.");
    expect(enHtml).toContain("View detail");
  });

  test("renders forecast_source_mismatch notice in ko/en", () => {
    const html = render(
      createElement(ForecastConsistencyWarning, {
        warnings: [{ code: "forecast_source_mismatch", detail: "not_primary_source" }],
      }),
    );
    expect(html).toContain('data-testid="forecast-warning-forecast_source_mismatch"');
    expect(html).toContain("외부 전망 추출이 primary 출처와 일치하지 않아 제외됨");
    expect(html).toContain("not_primary_source");
    const enHtml = render(
      createElement(ForecastConsistencyWarning, {
        warnings: [{ code: "forecast_source_mismatch", detail: "not_primary_source" }],
      }),
      "en",
    );
    expect(enHtml).toContain("Forecast extraction did not match the primary source identity and was excluded");
    expect(enHtml).toContain("This version has no external forecast gap.");
  });

  test("renders nothing for unrelated warnings (horizon_mismatch keeps its existing path)", () => {
    const html = render(
      createElement(ForecastConsistencyWarning, {
        warnings: [{ code: "horizon_mismatch", detail: "5y vs 10y" }],
      }),
    );
    expect(html).toBe("");
    expect(render(createElement(ForecastConsistencyWarning, { warnings: [] }))).toBe("");
  });

  test("SectionScopeBadge maps the new warning codes to translated labels", () => {
    const html = render(
      createElement(SectionScopeBadge, {
        scope: "global",
        section: "consistency",
        warnings: [
          { code: "forecast_incoherent", detail: "d", section: "consistency" },
          { code: "forecast_source_mismatch", detail: "d", section: "consistency" },
        ],
      }),
    );
    expect(html).toContain("외부 전망이 primary 출처 CAGR과 모순되어 제외됨");
    expect(html).toContain("외부 전망이 primary 출처와 일치하지 않아 제외됨");
    const enHtml = render(
      createElement(SectionScopeBadge, {
        scope: "global",
        section: "consistency",
        warnings: [{ code: "forecast_incoherent", detail: "d", section: "consistency" }],
      }),
      "en",
    );
    expect(enHtml).toContain("Forecast excluded because it conflicted with the primary source CAGR");
  });
});

describe("forecast warning wiring and i18n keys", () => {
  const srcOf = (rel: string) => readFileSync(new URL(`${WEB}/${rel}`, import.meta.url), "utf8");

  test("SizingGrowthTabs renders ForecastConsistencyWarning in step 5 near the external forecast", () => {
    const src = srcOf("components/stages/market/SizingGrowthTabs.tsx");
    expect(src).toContain("<ForecastConsistencyWarning warnings={matrix.consistency.warnings} />");
    const growth = src.slice(src.indexOf("StepSection n={5}"), src.indexOf("SizingQualitativeTab"));
    expect(growth).toContain("<ForecastConsistencyWarning");
    expect(growth).toContain("growth.horizonMismatch");
  });

  test("PinningViews maps forecast warning codes and keeps horizon_mismatch behavior", () => {
    const src = srcOf("components/stages/market/PinningViews.tsx");
    expect(src).toContain('code === "forecast_incoherent"');
    expect(src).toContain('code === "forecast_source_mismatch"');
    expect(src).toContain('w.code === "forecast_incoherent"');
    expect(src).toContain('w.code === "forecast_source_mismatch"');
    expect(src).toContain('code === "horizon_mismatch"');
  });

  test("all forecast warning keys exist non-empty in both locales with placeholders intact", () => {
    const keys = [
      "market.sizing.growth.forecastIncoherent",
      "market.sizing.growth.forecastIncoherentBody",
      "market.sizing.growth.forecastSourceMismatch",
      "market.sizing.growth.forecastSourceMismatchBody",
      "market.sizing.growth.forecastWarningDetails",
      "market.sizing.sectionScope.warning.forecastIncoherent",
      "market.sizing.sectionScope.warning.forecastSourceMismatch",
    ];
    for (const key of keys) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
    expect(lookup(ko, "market.sizing.growth.forecastIncoherentBody")).toContain("외부 전망 격차가 없습니다");
    expect(lookup(en, "market.sizing.growth.forecastIncoherentBody")).toContain("no external forecast gap");
    expect(lookup(en, "market.sizing.growth.forecastIncoherentBody")).not.toContain("gap is zero");
  });
});
