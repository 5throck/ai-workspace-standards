// S9–S12 localized read-path badge acceptance (design 2026-12-19-multilingual-
// coverage §8 S9–S12, §13): en render of fallback / machine-translated /
// stale chips via LocalizedContentStatus, human_edited text never labelled
// machine-translated, and static wiring of the badge into the S9–S12 screens
// that consume overlaid API responses.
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

describe("S9–S12 LocalizedContentStatus en render acceptance", () => {
  test("fallback and machine-translated chips render in en without Hangul", () => {
    const html = renderEn({
      localization: {
        requested: "en",
        served: { "/description": "ko", "/note": "en" },
        fallbacks: ["/description"],
        stale: [],
        provenance: { "/description": "generated", "/note": "machine_translated" },
      },
    });
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).toContain("Machine-translated");
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("class-3 human_edited metadata shows the language fallback but never claims machine translation", () => {
    const html = renderEn({
      localization: {
        requested: "ja",
        served: { "/rationale": "en" },
        fallbacks: ["/rationale"],
        stale: [],
        provenance: { "/rationale": "human_edited" },
      },
    });
    expect(html).toContain("Shown in English — Japanese not available yet");
    expect(html).not.toContain("Machine-translated");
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

  test("S9–S12 screens wire the shared localized status badge", () => {
    for (const rel of [
      "components/stages/DdStage.tsx",
      "app/projects/[id]/interviews/page.tsx",
      "app/projects/[id]/risk-heatmap/page.tsx",
      "components/stages/DealStructureStage.tsx",
      "app/projects/[id]/incentives/page.tsx",
      "app/projects/[id]/sites/page.tsx",
      "app/projects/[id]/permits/page.tsx",
      "components/stages/IcReviewStage.tsx",
      "components/GateDecisionPanel.tsx",
      "components/stages/IcReviewStepsPanel.tsx",
      "components/stages/PostManagementPanel.tsx",
      "components/stages/PortfolioStage.tsx",
      "app/projects/[id]/milestones/page.tsx",
      "app/projects/[id]/partnership/page.tsx",
    ]) {
      const source = readFileSync(join(WEB, rel), "utf8");
      expect(source, rel).toContain("LocalizedContentStatus");
    }
  });
});
