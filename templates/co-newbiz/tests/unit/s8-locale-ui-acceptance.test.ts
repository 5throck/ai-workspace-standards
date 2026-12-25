// S8 localized read-path badge acceptance (design 2026-12-19-multilingual-
// coverage §8 S8, §13): en render of fallback / machine-translated / stale
// chips via LocalizedContentStatus, and static wiring of the badge into every
// S8 component that consumes overlaid API responses.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const WEB = join(import.meta.dirname, "../../app/web-next");
const { renderToStaticMarkup } = require(`${WEB}/node_modules/react-dom/server.js`) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = require(`${WEB}/node_modules/react/index.js`) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = require(`${WEB}/node_modules/next-intl`) as { NextIntlClientProvider: unknown };
const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8")) as Record<string, unknown>;
const { LocalizedContentStatus } = require(`${WEB}/components/LocalizedContentStatus.tsx`) as {
  LocalizedContentStatus: unknown;
};

function renderEn(props: Record<string, unknown>): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "Asia/Seoul" },
      createElement(LocalizedContentStatus, props),
    ),
  );
}

describe("S8 LocalizedContentStatus en render acceptance", () => {
  test("business-case fallback shows Korean fallback + machine translated chips", () => {
    const html = renderEn({
      localization: {
        requested: "en",
        served: { "/name": "ko", "/note": "en" },
        fallbacks: ["/name"],
        stale: [],
        provenance: { "/name": "generated", "/note": "machine_translated" },
      },
    });
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).toContain("Machine-translated");
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("stale and legacy notices render in en", () => {
    const html = renderEn({
      localization: {
        requested: "en",
        served: { "/rationale": "en" },
        fallbacks: [],
        stale: ["/rationale"],
        provenance: { "/rationale": "machine_translated" },
      },
      legacyProse: { legacy: true, fields: ["/rationale"], language: "ko" },
      onRerun: () => {},
    });
    expect(html).toContain("Out of date — source changed");
    expect(html).toContain("Korean (legacy text)");
    expect(html).toContain("Regenerate in this language");
  });

  test("S8 components wire the shared badge", () => {
    for (const rel of [
      "components/stages/BusinessCaseStage.tsx",
      "components/TargetCheckPanel.tsx",
      "components/business-case/GoalsPanel.tsx",
      "components/business-case/GoalAttainment.tsx",
      "components/business-case/TargetCostingPanel.tsx",
      "components/wacc/WaccPanel.tsx",
      "components/FinancialAnalysisPanel.tsx",
    ]) {
      const source = readFileSync(join(WEB, rel), "utf8");
      expect(source, rel).toContain("LocalizedContentStatus");
    }
  });

  test("S8 UI passes the active locale to deterministic client helpers", () => {
    for (const [rel, needle] of [
      ["components/wacc/BetaPanel.tsx", "statusMessage(collection, locale)"],
      ["components/wacc/BetaPanel.tsx", "indexOptionLabel(o.label, collection?.listing_market, locale)"],
      ["components/business-case/ParamsPanel.tsx", "s5ParamLinkage("],
      ["components/business-case/ValuationMethodology.tsx", "s5ParamLinkage("],
      ["components/business-case/S5ConnectBlock.tsx", "s5SourceLineParts(link, pin?.pin ?? null, data.params, locale)"],
      ["components/TargetCheckPanel.tsx", "formatTargetValue(e.target_value, e.unit, locale)"],
      ["components/business-case/GoalAttainment.tsx", "formatTargetValue(row.target_value, row.unit, locale)"],
      ["components/business-case/GoalsPanel.tsx", "formatTargetValue(r.target_value, r.unit, locale)"],
    ] as const) {
      expect(readFileSync(join(WEB, rel), "utf8"), `${rel}: ${needle}`).toContain(needle);
    }
  });
});
