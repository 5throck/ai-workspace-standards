// @version 1.0.0
// S1 search locale routing (design 2026-12-15-s1-search-source-acquisition D-1).
import { describe, expect, test } from "bun:test";
import {
  COUNTRY_LOCALE,
  DOMESTIC_LOCALE,
  GLOBAL_DEFAULT_LOCALE,
  isRecognizedCountryIso,
  localeDiagnosticFromProfile,
  localeDiagnosticsForMarket,
  localeForMarket,
  normalizeCountryIso,
} from "../../app/web-next/lib/s1-search-locale.ts";

describe("localeForMarket", () => {
  test("domestic always maps to kr/ko, even with a countryIso", () => {
    expect(localeForMarket({ marketGeography: "domestic" })).toEqual({
      gl: "kr",
      hl: "ko",
      acceptLanguage: "ko,en;q=0.8",
      playwrightLocale: "ko-KR",
      queryLanguage: "ko",
      localeFallback: false,
    });
    expect(localeForMarket({ marketGeography: "domestic", countryIso: "US" })).toEqual(DOMESTIC_LOCALE);
    expect(localeForMarket({ marketGeography: "domestic", countryIso: "zz" }).localeFallback).toBe(false);
  });

  test("global without countryIso defaults to us/en", () => {
    expect(localeForMarket({ marketGeography: "global" })).toEqual(GLOBAL_DEFAULT_LOCALE);
    expect(localeForMarket({ marketGeography: "global", countryIso: null })).toEqual(GLOBAL_DEFAULT_LOCALE);
    expect(localeForMarket({ marketGeography: "global", countryIso: "  " })).toEqual(GLOBAL_DEFAULT_LOCALE);
  });

  test("global recognized ISO-2 maps country-specific provider codes", () => {
    const jp = localeForMarket({ marketGeography: "global", countryIso: "JP" });
    expect(jp).toMatchObject({ gl: "jp", hl: "ja", playwrightLocale: "ja-JP", localeFallback: false });
    expect(jp.acceptLanguage).toContain("ja-JP");
    expect(jp.queryLanguage).toBe("en");

    const de = localeForMarket({ marketGeography: "global", countryIso: "de" });
    expect(de).toMatchObject({ gl: "de", hl: "de", playwrightLocale: "de-DE", localeFallback: false });

    const cn = localeForMarket({ marketGeography: "global", countryIso: "CN" });
    expect(cn).toMatchObject({ gl: "cn", hl: "zh-cn", playwrightLocale: "zh-CN", localeFallback: false });

    const gb = localeForMarket({ marketGeography: "global", countryIso: "uk" });
    expect(gb).toMatchObject({ gl: "gb", hl: "en", playwrightLocale: "en-GB", localeFallback: false });
  });

  test("unknown countryIso falls back to us/en with localeFallback flag", () => {
    expect(localeForMarket({ marketGeography: "global", countryIso: "zz" })).toEqual({
      ...GLOBAL_DEFAULT_LOCALE,
      localeFallback: true,
    });
    expect(localeForMarket({ marketGeography: "global", countryIso: "Atlantis" }).localeFallback).toBe(true);
    expect(localeForMarket({ marketGeography: "global", countryIso: "1" }).localeFallback).toBe(true);
  });

  test("COUNTRY_LOCALE is exposed data and helpers normalize codes", () => {
    expect(Object.keys(COUNTRY_LOCALE)).toContain("jp");
    expect(Object.keys(COUNTRY_LOCALE)).toContain("de");
    expect(normalizeCountryIso(" UK ")).toBe("gb");
    expect(normalizeCountryIso(null)).toBeNull();
    expect(isRecognizedCountryIso("jp")).toBe(true);
    expect(isRecognizedCountryIso("zz")).toBe(false);
  });

  test("locale diagnostics carry locale_fallback", () => {
    expect(localeDiagnosticsForMarket({ marketGeography: "domestic" })).toEqual({
      gl: "kr",
      hl: "ko",
      locale_fallback: false,
    });
    expect(localeDiagnosticsForMarket({ marketGeography: "global", countryIso: "zz" })).toEqual({
      gl: "us",
      hl: "en",
      locale_fallback: true,
    });
    expect(localeDiagnosticFromProfile({ ...GLOBAL_DEFAULT_LOCALE, localeFallback: true })).toEqual({
      gl: "us",
      hl: "en",
      locale_fallback: true,
    });
  });
});
