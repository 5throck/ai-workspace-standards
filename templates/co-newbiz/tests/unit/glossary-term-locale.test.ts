// @version 2.0.0
// Glossary locale matrix (design 2026-12-19-multilingual-coverage §10,
// ADR-0236): the popover and detail panel resolve definition / why_it_matters
// locale maps through the registry fallback chain (ko/en/ja), tag the body with
// the served locale's lang attribute, order term names locale-first, and show
// the general fallback badge only when the served locale differs (never the
// old Korean-only claim when the served fallback is English).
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
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
const { GlossaryTermPopover } = (await import(`${WEB}/components/GlossaryTerm.tsx`)) as {
  GlossaryTermPopover: unknown;
};
const { GlossaryDetailPanel } = (await import(`${WEB}/app/glossary/page.tsx`)) as {
  GlossaryDetailPanel: unknown;
};

interface TermData {
  key: string;
  ko: string;
  en: string;
  category: string;
  definition?: Record<string, string>;
  why_it_matters?: Record<string, string>;
  definition_ko?: string;
  why_it_matters_ko?: string;
  aliases?: string[];
  related?: string[];
  used_in?: string[];
  owner?: string;
}

const KO_DEF = "부채와 자본의 조달비용을 가중평균한 할인율.";
const KO_WHY = "할인율의 기준이 된다.";
const EN_DEF = "The discount rate formed by the weighted average of debt and equity funding costs.";
const EN_WHY = "It is the basis for the discount rate.";
const JA_DEF = "負債と資本の調達コストを加重平均した割引率です。";
const JA_WHY = "割引率の基準になります。";

const WACC: TermData = {
  key: "WACC",
  ko: "가중평균자본비용",
  en: "WACC",
  category: "financial",
  definition: { ko: KO_DEF, en: EN_DEF, ja: JA_DEF },
  why_it_matters: { ko: KO_WHY, en: EN_WHY, ja: JA_WHY },
  definition_ko: KO_DEF,
  why_it_matters_ko: KO_WHY,
};

const KO_ONLY: TermData = {
  ...WACC,
  definition: { ko: KO_DEF },
  why_it_matters: { ko: KO_WHY },
};

const EN_NO_JA: TermData = {
  ...WACC,
  definition: { ko: KO_DEF, en: EN_DEF },
  why_it_matters: { ko: KO_WHY, en: EN_WHY },
};

const SAME_NAME: TermData = {
  key: "DSCR",
  ko: "DSCR",
  en: "DSCR",
  category: "financial",
  definition: { ko: "원리금 상환 능력 비율.", en: "Debt service coverage ratio.", ja: "元利金返済能力比率。" },
  why_it_matters: {
    ko: "대출 약정의 기준 지표다.",
    en: "It is the covenant benchmark.",
    ja: "ローン契約の基準指標です。",
  },
  definition_ko: "원리금 상환 능력 비율.",
  why_it_matters_ko: "대출 약정의 기준 지표다.",
};

type Locale = "ko" | "en" | "ja";
const messagesFor = (locale: Locale) => (locale === "ko" ? ko : en);

function renderPopover(data: TermData, locale: Locale): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: messagesFor(locale), now: new Date(), timeZone: "Asia/Seoul" },
      createElement(GlossaryTermPopover, { data }),
    ),
  );
}

function renderDetail(detail: TermData, locale: Locale): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: messagesFor(locale), now: new Date(), timeZone: "Asia/Seoul" },
      createElement(GlossaryDetailPanel, {
        detail,
        loading: false,
        onOpenTerm: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
}

function fallbackCopy(locale: "ko" | "en"): string {
  const catalog = (locale === "ko" ? ko : en) as {
    common: { localeFallback: { fallback: string } };
  };
  return catalog.common.localeFallback.fallback;
}

describe("GlossaryTermPopover locale matrix", () => {
  test("en: English definition and why, lang=en, English name first, no fallback badge", () => {
    const html = renderPopover(WACC, "en");
    expect(html).toContain(EN_DEF);
    expect(html).toContain(EN_WHY);
    expect(html).toContain(`<p lang="en">${EN_DEF}</p>`);
    expect(html).toContain('class="glossary-why" lang="en"');
    expect(html).not.toContain(KO_DEF);
    expect(html).not.toContain('data-locale-badge="fallback"');
    expect(html).toContain("WACC");
    expect(html).toContain('<span lang="ko">가중평균자본비용</span>');
    expect(html).not.toContain("가중평균자본비용 (WACC)");
  });

  test("ko: Korean definition and why, lang=ko, Korean name first, no fallback badge", () => {
    const html = renderPopover(WACC, "ko");
    expect(html).toContain(KO_DEF);
    expect(html).toContain(KO_WHY);
    expect(html).toContain(`<p lang="ko">${KO_DEF}</p>`);
    expect(html).not.toContain('data-locale-badge="fallback"');
    expect(html).toContain("가중평균자본비용");
    expect(html).toContain('<span lang="en">WACC</span>');
    expect(html).not.toContain(EN_DEF);
  });

  test("ja: Japanese definition and why, lang=ja, no fallback badge", () => {
    const html = renderPopover(WACC, "ja");
    expect(html).toContain(JA_DEF);
    expect(html).toContain(JA_WHY);
    expect(html).toContain(`<p lang="ja">${JA_DEF}</p>`);
    expect(html).toContain('class="glossary-why" lang="ja"');
    expect(html).not.toContain('data-locale-badge="fallback"');
    expect(html).not.toContain(EN_DEF);
    expect(html).not.toContain(KO_DEF);
  });

  test("en with a Korean-only map falls back to Korean with an accurate notice and lang=ko", () => {
    const html = renderPopover(KO_ONLY, "en");
    expect(html).toContain(KO_DEF);
    expect(html).toContain(`<p lang="ko">${KO_DEF}</p>`);
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).not.toContain("English definition is not available — showing Korean.");
  });

  test("ja missing ja falls back to English (lang=en), not Korean", () => {
    const html = renderPopover(EN_NO_JA, "ja");
    expect(html).toContain(EN_DEF);
    expect(html).toContain(`<p lang="en">${EN_DEF}</p>`);
    expect(html).not.toContain(KO_DEF);
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).not.toContain("Shown in Korean");
  });

  test("legacy payloads without locale maps use the compatibility _ko fields", () => {
    const legacy: TermData = { ...WACC, definition: undefined, why_it_matters: undefined };
    const html = renderPopover(legacy, "en");
    expect(html).toContain(KO_DEF);
    expect(html).toContain('data-locale-badge="fallback"');
  });

  test("identical Korean and English names render once (no 'DSCR (DSCR)')", () => {
    for (const locale of ["ko", "en", "ja"] as const) {
      const html = renderPopover(SAME_NAME, locale);
      expect(html).toContain("DSCR");
      expect(html).not.toContain("DSCR (DSCR)");
      expect(html).not.toContain("DSCR (");
    }
  });

  test("en with no English name falls back to the Korean term and still shows the notice", () => {
    const html = renderPopover({ ...KO_ONLY, en: "" }, "en");
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).toContain("가중평균자본비용");
  });

  test("catalogs carry a general fallback notice with both placeholders; en copy is Hangul-free", () => {
    expect(fallbackCopy("ko")).toContain("{served}");
    expect(fallbackCopy("ko")).toContain("{requested}");
    expect(fallbackCopy("en")).toContain("{served}");
    expect(fallbackCopy("en")).toContain("{requested}");
    expect(fallbackCopy("en")).not.toMatch(/[\uAC00-\uD7A3]/);
  });
});

describe("GlossaryDetailPanel locale matrix", () => {
  test("en: localized heading, category badge, definition and why in lang=en", () => {
    const html = renderDetail(WACC, "en");
    expect(html).toContain(">WACC</h2>");
    expect(html).toContain('<span lang="ko">가중평균자본비용</span>');
    expect(html).toContain("Financial");
    expect(html).toContain(`<p lang="en">${EN_DEF}</p>`);
    expect(html).toContain(`<p lang="en">${EN_WHY}</p>`);
    expect(html).not.toContain('data-locale-badge="fallback"');
  });

  test("ko: Korean heading, localized category, Korean definition and why", () => {
    const html = renderDetail(WACC, "ko");
    expect(html).toContain("가중평균자본비용");
    expect(html).toContain("재무");
    expect(html).toContain(`<p lang="ko">${KO_DEF}</p>`);
    expect(html).not.toContain('data-locale-badge="fallback"');
  });

  test("ja: Japanese definition and why tagged lang=ja, no fallback badge", () => {
    const html = renderDetail(WACC, "ja");
    expect(html).toContain(`<p lang="ja">${JA_DEF}</p>`);
    expect(html).toContain(`<p lang="ja">${JA_WHY}</p>`);
    expect(html).not.toContain('data-locale-badge="fallback"');
    expect(html).not.toContain(EN_DEF);
  });

  test("en fallback to Korean shows the general badge and never the old Korean-only claim", () => {
    const html = renderDetail(KO_ONLY, "en");
    expect(html).toContain(`<p lang="ko">${KO_DEF}</p>`);
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).not.toContain("English definition is not available — showing Korean.");
  });

  test("ja fallback to English tags lang=en and shows the general badge", () => {
    const html = renderDetail(EN_NO_JA, "ja");
    expect(html).toContain(`<p lang="en">${EN_DEF}</p>`);
    expect(html).toContain('data-locale-badge="fallback"');
    expect(html).not.toContain(KO_DEF);
  });
});
