// Locale registry SSOT checks (ADR-0230 decision 1, design
// 2026-12-16-llm-output-locale §3, §11.4; ADR-0236 / design
// 2026-12-19-multilingual-coverage §4.1 preview semantics & typography). The
// registry JSON is the single source for locales, default/master locale,
// direction, Intl tag, switcher entries, typography hints and LLM language names.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LOCALE_COOKIE,
  activeLocaleEntries,
  activeLocales,
  createLocaleConfig,
  defaultLocale,
  defaultLocaleConfig,
  eagerLocalizationLocales,
  getLocaleEntry,
  intlTag,
  isActiveLocale,
  isLocale,
  localeDirection,
  localeEntries,
  locales,
  masterLocale,
  pickLocalizedValue,
  previewLocaleEntries,
  typography,
  typographyStyle,
} from "../../app/web-next/i18n/config.ts";
import { cronstrueLocale } from "../../app/web-next/lib/schedule/cron-locale.ts";
import registryJson from "../../app/web-next/i18n/locales.json";
import type { LocaleRegistry } from "../../app/web-next/i18n/config.ts";

describe("i18n/locales.json registry SSOT", () => {
  const registry = registryJson as LocaleRegistry;

  test("declares ko, en and ja active with typography metadata", () => {
    expect(typeof registry.$comment).toBe("string");
    expect(registry.$comment).toContain("ADR-0230");
    expect(registry.defaultLocale).toBe("ko");
    expect(registry.masterLocale).toBe("ko");
    expect(registry.locales.map((entry) => entry.code)).toEqual(["ko", "en", "ja"]);
    expect(registry.locales[0]).toEqual({
      code: "ko",
      status: "active",
      intlTag: "ko-KR",
      direction: "ltr",
      endonym: "한국어",
      englishName: "Korean",
      llmLanguageName: "Korean",
      fallback: [],
      eagerLocalization: false,
      typography: { script: "hangul", wordBreak: "keep-all", lineBreak: "strict" },
    });
    expect(registry.locales[1]).toEqual({
      code: "en",
      status: "active",
      intlTag: "en-US",
      direction: "ltr",
      endonym: "English",
      englishName: "English",
      llmLanguageName: "English",
      fallback: ["ko"],
      eagerLocalization: false,
      typography: { script: "latin", wordBreak: "normal", lineBreak: "auto" },
    });
    expect(registry.locales[2]).toEqual({
      code: "ja",
      status: "active",
      intlTag: "ja-JP",
      direction: "ltr",
      endonym: "日本語",
      englishName: "Japanese",
      llmLanguageName: "Japanese",
      fallback: ["en", "ko"],
      eagerLocalization: false,
      typography: {
        script: "japanese",
        wordBreak: "normal",
        lineBreak: "strict",
        fontStack: ['"Noto Sans JP"', '"Hiragino Sans"', '"Hiragino Kaku Gothic ProN"', '"Yu Gothic"', "sans-serif"],
        reportFont: {
          family: "Noto Sans JP",
          regular: "NotoSansJP-Regular.ttf",
          bold: "NotoSansJP-Bold.ttf",
          license: "OFL",
        },
      },
    });
  });

  test("config exports derive from the JSON with active/preview semantics", () => {
    expect(locales).toEqual(["ko", "en", "ja"]);
    expect(activeLocales).toEqual(["ko", "en", "ja"]);
    expect(localeEntries).toEqual(registry.locales);
    expect(activeLocaleEntries.map((entry) => entry.endonym)).toEqual(["한국어", "English", "日本語"]);
    expect(previewLocaleEntries).toEqual([]);
    // Request-only policy: no locale is eagerly localized on source writes.
    expect(eagerLocalizationLocales).toEqual([]);
    expect(defaultLocale).toBe("ko");
    expect(masterLocale).toBe("ko");
    expect(LOCALE_COOKIE).toBe("NEXT_LOCALE");
    expect(localeDirection("ko")).toBe("ltr");
    expect(localeDirection("en")).toBe("ltr");
    expect(localeDirection("ja")).toBe("ltr");
    expect(intlTag("ko")).toBe("ko-KR");
    expect(intlTag("en")).toBe("en-US");
    expect(intlTag("ja")).toBe("ja-JP");
    expect(getLocaleEntry("ko")?.llmLanguageName).toBe("Korean");
    expect(getLocaleEntry("en")?.llmLanguageName).toBe("English");
    expect(getLocaleEntry("ja")?.llmLanguageName).toBe("Japanese");
    expect(isActiveLocale("ko")).toBe(true);
    expect(isActiveLocale("en")).toBe(true);
    expect(isActiveLocale("ja")).toBe(true);
    expect(typography("ja")?.lineBreak).toBe("strict");
    expect(typography("ja")?.reportFont?.family).toBe("Noto Sans JP");
    const style = typographyStyle("ja");
    expect(style["--font-sans"]).toContain('"Noto Sans JP"');
    expect(style["--font-sans"]).toContain('"Yu Gothic"');
    expect(style["--font-sans"]).toContain("sans-serif");
    expect(style["lineBreak"]).toBe("strict");
    expect(style["wordBreak"]).toBe("normal");
    expect(typographyStyle("ko")["wordBreak"]).toBe("keep-all");
  });

  test("isLocale validates against non-retired registry entries; isActiveLocale only active", () => {
    expect(isLocale("ko")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("ja")).toBe(true);
    expect(isActiveLocale("ja")).toBe(true);
    expect(isLocale("")).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(isLocale(42)).toBe(false);
    expect(defaultLocaleConfig.masterLocale).toBe("ko");
  });

  test("pickLocalizedValue follows the registry fallback chain and default", () => {
    const pair = { ko: "한국어", en: "English" };
    expect(pickLocalizedValue("ko", pair)).toBe("한국어");
    expect(pickLocalizedValue("en", pair)).toBe("English");
    expect(pickLocalizedValue("xx", pair)).toBe("한국어");
    expect(pickLocalizedValue(null, pair)).toBe("한국어");
    expect(pickLocalizedValue("en-GB", pair)).toBe("English");
    // ja preview has no value in the pair map, so it follows fallback en -> ko.
    expect(pickLocalizedValue("ja", pair)).toBe("English");
    expect(pickLocalizedValue("ja", { ...pair, ja: "日本語" })).toBe("日本語");
  });

  test("a preview locale is skipped as a fallback target for other locales", () => {
    const pair = { ko: "한국어", fr: "Français" };
    // en falls back to ko, never to an injected preview entry even if listed.
    const injected = createLocaleConfig({
      ...registry,
      locales: [
        ...registry.locales.map((entry) => (entry.code === "en" ? { ...entry, fallback: ["fr", "ko"] } : entry)),
        {
          code: "fr",
          status: "preview",
          intlTag: "fr-FR",
          direction: "ltr",
          endonym: "Français",
          englishName: "French",
          llmLanguageName: "French",
          fallback: ["en", "ko"],
          eagerLocalization: false,
        },
      ],
    });
    expect(pickLocalizedValue("en", pair, injected)).toBe("한국어");
    expect(injected.previewLocaleEntries.map((e) => e.code)).toEqual(["fr"]);
    expect(injected.activeLocales).toEqual(["ko", "en", "ja"]);
  });

  test("cronstrueLocale maps UI locales through the registry (ko/en unchanged, unknown → default)", () => {
    expect(cronstrueLocale("ko")).toBe("ko");
    expect(cronstrueLocale("en")).toBe("en");
    expect(cronstrueLocale("en-GB")).toBe("en");
    expect(cronstrueLocale("xx")).toBe("ko");
  });

  test("registry file is referenced by the switcher through config, not a closed union", () => {
    const switcher = readFileSync(
      join(import.meta.dirname, "../../app/web-next/components/LocaleSwitcher.tsx"),
      "utf8",
    );
    expect(switcher).toContain("activeLocaleEntries");
    expect(switcher).toContain("endonym");
    expect(switcher).not.toContain("previewLocaleEntries");
    expect(switcher).not.toContain('"ko" | "en"');
  });

  test("root layout renders dynamic lang/dir/data-locale and registry typography", () => {
    const layout = readFileSync(join(import.meta.dirname, "../../app/web-next/app/layout.tsx"), "utf8");
    expect(layout).toContain("data-locale={locale}");
    expect(layout).toContain("intlTag(locale)");
    expect(layout).toContain("localeDirection(locale)");
    expect(layout).toContain("typographyStyle(locale)");
  });
});
