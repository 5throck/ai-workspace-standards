// @version 1.0.0
/**
 * Flow Console dry-run locale/compare UI + pm.flow_suggest applicability
 * rendering (ADR-0230 / design §10). Pure helper tests + ko/en static render
 * tests for the compare controls and the suggestion panel.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import {
  comparePairError,
  comparePartnerFor,
  defaultComparePair,
  dryRunLocaleOptions,
  effectiveOverrideTemplate,
  hasHangulOverride,
  isDirty,
} from "../../app/web-next/app/flows/dry-run/dry-run-ui-lib.ts";

const ROOT = join(import.meta.dirname, "../..");
const WEB = "../../app/web-next";
const ko = require(`${WEB}/locales/ko.json`) as Record<string, any>;
const en = require(`${WEB}/locales/en.json`) as Record<string, any>;

describe("dry-run locale compare helpers", () => {
  test("default pair is ko vs en and locale options cover active/preview locales", () => {
    expect(defaultComparePair()).toEqual(["ko", "en"]);
    const codes = dryRunLocaleOptions().map((o) => o.code);
    expect(codes).toEqual(["ko", "en", "ja"]);
    expect(dryRunLocaleOptions().every((o) => o.label.includes(o.code))).toBe(true);
    expect(comparePartnerFor("ko")).toBe("en");
    expect(comparePartnerFor("en")).toBe("ko");
  });

  test("pair validation mirrors the server (invalid + same rejected)", () => {
    expect(comparePairError("ko", "en")).toBeNull();
    expect(comparePairError("ko", "ko")).toBe("same");
    expect(comparePairError("ko", "zz")).toBe("invalid");
    expect(comparePairError("zz", "en")).toBe("invalid");
  });

  test("template override helper and dirty check include the template axis", () => {
    expect(effectiveOverrideTemplate("", "BASE")).toBeNull();
    expect(effectiveOverrideTemplate("  BASE ", "BASE")).toBeNull();
    expect(effectiveOverrideTemplate("CHANGED", "BASE")).toBe("CHANGED");
    expect(effectiveOverrideTemplate("ONLY", null)).toBe("ONLY");
    const saved = {
      override_system: null,
      override_agent_key: null,
      base_system: "sys",
      override_template: null,
      base_template: "tmpl",
    };
    expect(isDirty({ system: "sys", agentKey: "", template: "tmpl" }, saved)).toBe(false);
    expect(isDirty({ system: "sys", agentKey: "", template: "changed" }, saved)).toBe(true);
    expect(
      isDirty({ system: "sys", agentKey: "", template: "changed" }, { ...saved, override_template: "changed" }),
    ).toBe(false);
  });

  test("Hangul override detection", () => {
    expect(hasHangulOverride("English only")).toBe(false);
    expect(hasHangulOverride("한국어")).toBe(true);
    expect(hasHangulOverride(null)).toBe(false);
  });
});

describe("dry-run locale/compare UI render (ko + en)", () => {
  const { renderToStaticMarkup } = require(`${WEB}/node_modules/react-dom/server.js`) as {
    renderToStaticMarkup: (el: unknown) => string;
  };
  const { createElement } = require(`${WEB}/node_modules/react/index.js`) as {
    createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
  };
  const { NextIntlClientProvider } = require(`${WEB}/node_modules/next-intl`) as { NextIntlClientProvider: unknown };
  const { LocaleCompareControls } = require(`${WEB}/app/flows/dry-run/locale-compare.tsx`) as {
    LocaleCompareControls: unknown;
  };
  const { SuggestionResult } = require(`${WEB}/app/flows/dry-run/suggestion-panel.tsx`) as {
    SuggestionResult: unknown;
  };

  function render(locale: "ko" | "en", el: unknown) {
    return renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale, messages: locale === "ko" ? ko : en, timeZone: "Asia/Seoul" },
        el,
      ),
    );
  }

  for (const locale of ["ko", "en"] as const) {
    const cat = (locale === "ko" ? ko : en).pages.flows.dryRunSession as Record<string, any>;
    test(`${locale}: compare controls render toggle, output locale and pair selects + error states`, () => {
      const options = dryRunLocaleOptions();
      const single = render(
        locale,
        createElement(LocaleCompareControls, {
          compareOn: false,
          localeA: "ko",
          localeB: "en",
          options,
          onToggle: () => {},
          onChangeA: () => {},
          onChangeB: () => {},
        }),
      );
      expect(single).toContain(cat.compareToggle);
      expect(single).toContain(cat.outputLocaleLabel);
      expect(single).not.toContain(cat.compareLocaleBLabel);
      expect(single).toContain("한국어 (ko)");
      expect(single).toContain("English (en)");
      expect(single).not.toContain("pages.flows.dryRunSession");

      const compare = render(
        locale,
        createElement(LocaleCompareControls, {
          compareOn: true,
          localeA: "ko",
          localeB: "en",
          options,
          onToggle: () => {},
          onChangeA: () => {},
          onChangeB: () => {},
        }),
      );
      expect(compare).toContain(cat.compareLocaleALabel);
      expect(compare).toContain(cat.compareLocaleBLabel);
      expect(compare).toContain(cat.compareHint);
      expect(compare).not.toContain(cat.compareSameLocale);

      const same = render(
        locale,
        createElement(LocaleCompareControls, {
          compareOn: true,
          localeA: "en",
          localeB: "en",
          options,
          onToggle: () => {},
          onChangeA: () => {},
          onChangeB: () => {},
        }),
      );
      expect(same).toContain(cat.compareSameLocale);
      expect(same).toContain('role="alert"');
    });

    test(`${locale}: suggestion panel shows violations and hides Apply for a failing proposal`, () => {
      const failing = {
        proposalOnly: true,
        available: true,
        reason: null,
        promptKey: "s2.discover",
        outputLocale: locale,
        proposal: {
          type: "prompt_improvement",
          improvedSystem: "# Task\nIncomplete",
          candidateAgents: [],
          rationale: "Reason text",
          applicable: false,
          violations: ["improvedSystem is missing required section marker(s): # Evidence boundary."],
        },
        evidence: { recentFailures: 0, failures: [], note: null },
      };
      const state = {
        suggestion: failing,
        busy: false,
        errorText: null,
        request: async () => {},
        discard: () => {},
      };
      const html = render(locale, createElement(SuggestionResult, { state, current: "BASE", onApplyPrompt: () => {} }));
      expect(html).toContain(cat.proposalNotApplicableChip);
      expect(html).toContain(cat.proposalViolationsHeading);
      expect(html).toContain("missing required section marker");
      expect(html).toContain(cat.proposalNotApplicableNote);
      expect(html).not.toContain(`>${cat.acceptOverrideCta}</button>`);
      expect(html).toContain(cat.discardCta);

      const passing = {
        ...failing,
        proposal: {
          type: "prompt_improvement",
          improvedSystem:
            "# Evidence boundary\nGood\n# Task\nDo\n# Output contract\nOut\n# Language\nLang\n# Proposal-only disclaimer\nProp",
          candidateAgents: [],
          rationale: "Reason text",
          applicable: true,
          violations: [],
        },
      };
      const passHtml = render(
        locale,
        createElement(SuggestionResult, {
          state: { ...state, suggestion: passing },
          current: "BASE",
          onApplyPrompt: () => {},
        }),
      );
      expect(passHtml).toContain(`>${cat.acceptOverrideCta}</button>`);
      expect(passHtml).not.toContain(cat.proposalViolationsHeading);
      expect(passHtml).not.toContain(cat.proposalNotApplicableChip);
    });
  }
});

describe("dry-run session page source pins (ADR-0230 §10)", () => {
  const page = readFileSync(join(ROOT, "app/web-next/app/flows/dry-run/[sessionId]/page.tsx"), "utf8");
  test("wires locale compare controls, Hangul warning, template editor and compare payload", () => {
    expect(page).toContain("<LocaleCompareControls");
    expect(page).toContain("compareLocales: compareOn ? [localeA, localeB] : null");
    expect(page).toContain("outputLocale: localeA");
    expect(page).toContain('t("hangulOverrideWarning")');
    expect(page).toContain('t("hangulExportBlocked")');
    expect(page).toContain('t("templateLabel")');
    expect(page).toContain('t("compareLegTitle"');
    expect(page).toContain("session.compare_locale");
  });
});
