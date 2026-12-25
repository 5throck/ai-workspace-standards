// @version 1.0.0
// Localized glossary aliases — display aliases resolve through the registry
// fallback chain while the YAML `aliases` list stays the search list, and
// findTerm searches the localized aliases too.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
const ja = (await import(`${WEB}/locales/ja.json`)).default as Record<string, unknown>;
const { GlossaryDetailPanel } = (await import(`${WEB}/app/glossary/page.tsx`)) as {
  GlossaryDetailPanel: unknown;
};
const { resolveLocalizedAliases } = await import(`${WEB}/lib/glossary-locale.ts`);
const { findTerm, invalidateGlossaryCache } = await import(`${WEB}/lib/glossary.ts`);
const aliasesLocalized = JSON.parse(
  readFileSync(join(import.meta.dirname, "../..", "glossary/aliases-localized.json"), "utf8"),
) as Record<string, Record<string, string[]>>;

const TERM = {
  key: "Green Field",
  ko: "그린필드",
  en: "Green Field",
  category: "strategy",
  definition: { ko: "정의", en: "Definition", ja: "定義" },
  why_it_matters: { ko: "중요", en: "Why", ja: "理由" },
  definition_ko: "정의",
  why_it_matters_ko: "중요",
  aliases: ["신규 설립", "GF"],
  aliases_localized: { en: ["New establishment", "GF"], ja: ["新規設立", "GF"] },
};

function renderDetail(detail: typeof TERM, locale: "ko" | "en" | "ja"): string {
  const messages = locale === "ko" ? ko : locale === "en" ? en : ja;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(GlossaryDetailPanel, {
        detail,
        loading: false,
        onOpenTerm: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
}

describe("resolveLocalizedAliases", () => {
  test("returns the requested locale aliases and falls back along the registry chain", () => {
    expect(resolveLocalizedAliases(TERM, "en")).toEqual({
      values: ["New establishment", "GF"],
      locale: "en",
      isFallback: false,
    });
    expect(resolveLocalizedAliases(TERM, "ja")).toEqual({
      values: ["新規設立", "GF"],
      locale: "ja",
      isFallback: false,
    });
    const enOnly = { ...TERM, aliases_localized: { en: ["New establishment", "GF"] } };
    const fallback = resolveLocalizedAliases(enOnly, "ja");
    expect(fallback.values).toEqual(["New establishment", "GF"]);
    expect(fallback.locale).toBe("en");
    expect(fallback.isFallback).toBe(true);
    const legacy = { ...TERM, aliases_localized: undefined };
    expect(resolveLocalizedAliases(legacy, "en").values).toEqual(["신규 설립", "GF"]);
  });
});

describe("localized aliases data", () => {
  test("every term with aliases has en and ja display aliases with no Hangul leak", () => {
    const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
    for (const [term, locales] of Object.entries(aliasesLocalized)) {
      for (const locale of ["en", "ja"]) {
        expect(Array.isArray(locales[locale]), `${term}.${locale}`).toBe(true);
        expect(locales[locale].length, `${term}.${locale}`).toBeGreaterThan(0);
        for (const alias of locales[locale]) {
          expect(HANGUL.test(alias), `${term}.${locale}: ${alias}`).toBe(false);
        }
      }
    }
  });

  test("findTerm finds terms through localized aliases", () => {
    invalidateGlossaryCache();
    const found = findTerm("New establishment");
    expect(found?.key).toBe("Green Field");
  });
});

describe("GlossaryDetailPanel localized aliases", () => {
  test("renders en and ja aliases tagged with the served locale", () => {
    const htmlEn = renderDetail(TERM, "en");
    expect(htmlEn).toContain("New establishment, GF");
    expect(htmlEn).toContain('<p lang="en">New establishment, GF</p>');
    const htmlJa = renderDetail(TERM, "ja");
    expect(htmlJa).toContain("新規設立, GF");
    expect(htmlJa).toContain('<p lang="ja">新規設立, GF</p>');
  });
});
