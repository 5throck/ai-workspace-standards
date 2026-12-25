// S2–S4 localized read-path badge acceptance (design 2026-12-19-multilingual-
// coverage §8 S2-S4, §13): en render of fallback / machine-translated / stale
// chips via LocalizedContentStatus, and static wiring of the badge into every
// S2–S4 component that consumes overlaid API responses.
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

describe("S2–S4 LocalizedContentStatus en render acceptance", () => {
  test("S2 opportunity fallback shows Korean fallback + machine translated chips", () => {
    const html = renderEn({
      localization: {
        requested: "en",
        served: { "/rationale": "ko", "/synergy_rationale": "en" },
        fallbacks: ["/rationale"],
        stale: [],
        provenance: { "/rationale": "generated", "/synergy_rationale": "machine_translated" },
      },
    });
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).toContain("Machine-translated");
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("S3/S4 stale and legacy notices render in en", () => {
    const html = renderEn({
      localization: {
        requested: "en",
        served: { "/evidence_note": "en" },
        fallbacks: [],
        stale: ["/evidence_note"],
        provenance: { "/evidence_note": "machine_translated" },
      },
      legacyProse: { legacy: true, fields: ["/rationale"], language: "ko" },
      onRerun: () => {},
    });
    expect(html).toContain("Out of date — source changed");
    expect(html).toContain("Korean (legacy text)");
    expect(html).toContain("Regenerate in this language");
  });

  test("S2–S4 components wire the shared badge", () => {
    for (const rel of [
      "app/opportunities/[id]/page.tsx",
      "components/stages/OpportunityFunnelStage.tsx",
      "components/EntryMarketFlow.tsx",
      "components/stages/synergy/SynergyLinkageTab.tsx",
      "components/stages/synergy/SynergyCapabilityTab.tsx",
      "components/stages/route-decision/DecisionTab.tsx",
      "components/stages/route-decision/DecisionHistory.tsx",
      "components/stages/route-decision/EvalTab.tsx",
    ]) {
      const source = readFileSync(join(WEB, rel), "utf8");
      expect(source, rel).toContain("LocalizedContentStatus");
    }
  });
});
