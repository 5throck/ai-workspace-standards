// S1 search market context + locale routing (design 2026-12-15-s1-search-source-acquisition, D-1).
// Pure module: no IO, no DB, no LLM imports.

export type MarketGeography = "domestic" | "global";

/** Search-query language (provider `hl` / query template language). This is
 * NOT a UI locale: search templates exist only for ko/en today and stay
 * separate from app/web-next/i18n/locales.json by design (ADR-0230 §3.2). */
export const SEARCH_LANGUAGES = ["ko", "en"] as const;
export type SearchLanguage = (typeof SEARCH_LANGUAGES)[number];

export function isSearchLanguage(value: unknown): value is SearchLanguage {
  return typeof value === "string" && (SEARCH_LANGUAGES as readonly string[]).includes(value);
}

/** Search language → market geography mapping used by reference search. */
export function marketGeographyForSearchLanguage(lang: SearchLanguage): MarketGeography {
  return lang === "ko" ? "domestic" : "global";
}

export interface SearchMarketContext {
  marketGeography: MarketGeography;
  /** ISO-2 target country for a global market (optional). Ignored for domestic. Defaults to 'us'. */
  countryIso?: string | null;
  industryName: string;
  industryNameEn?: string | null;
  /** Synonyms / abbreviations (optional, max 6 used by query templates). */
  aliases?: string[];
  ksicCode?: string | null;
  /** Analysis base year (default 2026) — single source for query year tokens. */
  baseYear?: number;
  /** Phase 3: human-entered keywords (max 3). */
  extraQueries?: string[];
}

export interface SearchLocaleProfile {
  /** Serper gl, Brave country. */
  gl: string;
  /** Serper hl, Brave search_lang. */
  hl: string;
  /** DuckDuckGo Accept-Language (also Playwright extraHTTPHeaders). */
  acceptLanguage: string;
  /** Playwright browser context locale. */
  playwrightLocale: string;
  /** Query template language. Phase 1 supports ko/en templates only. */
  queryLanguage: SearchLanguage;
  /** True when a supplied countryIso was not recognized and the us/en default was used. */
  localeFallback?: boolean;
}

export interface CountryLocaleProfile {
  gl: string;
  hl: string;
  acceptLanguage: string;
  playwrightLocale: string;
}

const country = (gl: string, hl: string, playwrightLocale: string, acceptLanguage: string): CountryLocaleProfile => ({
  gl,
  hl,
  playwrightLocale,
  acceptLanguage,
});

/**
 * Recognized ISO-2 country → provider locale codes. Unlisted countries fall back to us/en with
 * `localeFallback: true`. Values are lowercase ISO-2 keys; callers may pass uppercase.
 */
export const COUNTRY_LOCALE: Record<string, CountryLocaleProfile> = {
  ae: country("ae", "en", "en-AE", "en-AE,en;q=0.9,ar;q=0.7"),
  au: country("au", "en", "en-AU", "en-AU,en;q=0.9"),
  br: country("br", "pt", "pt-BR", "pt-BR,pt;q=0.9,en;q=0.7"),
  ca: country("ca", "en", "en-CA", "en-CA,en;q=0.9,fr;q=0.7"),
  ch: country("ch", "de", "de-CH", "de-CH,de;q=0.9,en;q=0.7"),
  cn: country("cn", "zh-cn", "zh-CN", "zh-CN,zh;q=0.9,en;q=0.8"),
  de: country("de", "de", "de-DE", "de-DE,de;q=0.9,en;q=0.8"),
  es: country("es", "es", "es-ES", "es-ES,es;q=0.9,en;q=0.7"),
  fr: country("fr", "fr", "fr-FR", "fr-FR,fr;q=0.9,en;q=0.8"),
  gb: country("gb", "en", "en-GB", "en-GB,en;q=0.9"),
  hk: country("hk", "zh-hk", "zh-HK", "zh-HK,zh;q=0.9,en;q=0.8"),
  id: country("id", "id", "id-ID", "id-ID,id;q=0.9,en;q=0.7"),
  in: country("in", "en", "en-IN", "en-IN,en;q=0.9"),
  it: country("it", "it", "it-IT", "it-IT,it;q=0.9,en;q=0.7"),
  jp: country("jp", "ja", "ja-JP", "ja-JP,ja;q=0.9,en;q=0.8"),
  kr: country("kr", "ko", "ko-KR", "ko,en;q=0.8"),
  mx: country("mx", "es", "es-MX", "es-MX,es;q=0.9,en;q=0.7"),
  my: country("my", "en", "en-MY", "en-MY,en;q=0.9,ms;q=0.7"),
  nl: country("nl", "nl", "nl-NL", "nl-NL,nl;q=0.9,en;q=0.7"),
  nz: country("nz", "en", "en-NZ", "en-NZ,en;q=0.9"),
  ph: country("ph", "en", "en-PH", "en-PH,en;q=0.9"),
  pl: country("pl", "pl", "pl-PL", "pl-PL,pl;q=0.9,en;q=0.7"),
  ru: country("ru", "ru", "ru-RU", "ru-RU,ru;q=0.9,en;q=0.7"),
  sa: country("sa", "en", "en-SA", "en-SA,en;q=0.9,ar;q=0.7"),
  se: country("se", "sv", "sv-SE", "sv-SE,sv;q=0.9,en;q=0.7"),
  sg: country("sg", "en", "en-SG", "en-SG,en;q=0.9"),
  th: country("th", "th", "th-TH", "th-TH,th;q=0.9,en;q=0.7"),
  tr: country("tr", "tr", "tr-TR", "tr-TR,tr;q=0.9,en;q=0.7"),
  tw: country("tw", "zh-tw", "zh-TW", "zh-TW,zh;q=0.9,en;q=0.8"),
  us: country("us", "en", "en-US", "en-US,en;q=0.9"),
  vn: country("vn", "vi", "vi-VN", "vi-VN,vi;q=0.9,en;q=0.7"),
  za: country("za", "en", "en-ZA", "en-ZA,en;q=0.9"),
};

/** Domestic default — preserves the pre-D-1 behavior (kr/ko) for existing callers. */
export const DOMESTIC_LOCALE: SearchLocaleProfile = {
  gl: "kr",
  hl: "ko",
  acceptLanguage: "ko,en;q=0.8",
  playwrightLocale: "ko-KR",
  queryLanguage: "ko",
  localeFallback: false,
};

/** Global default when no countryIso is given. */
export const GLOBAL_DEFAULT_LOCALE: SearchLocaleProfile = {
  gl: "us",
  hl: "en",
  acceptLanguage: "en-US,en;q=0.9",
  playwrightLocale: "en-US",
  queryLanguage: "en",
  localeFallback: false,
};

const ISO2 = /^[a-z]{2}$/;

/** Normalize a user/dataset country code to a lowercase ISO-2 key (UK → GB). */
export function normalizeCountryIso(countryIso: string | null | undefined): string | null {
  if (!countryIso) return null;
  const raw = countryIso.trim().toLowerCase();
  if (!raw) return null;
  const iso = raw === "uk" ? "gb" : raw;
  return ISO2.test(iso) ? iso : raw;
}

export function isRecognizedCountryIso(countryIso: string | null | undefined): boolean {
  const iso = normalizeCountryIso(countryIso);
  return iso !== null && Object.hasOwn(COUNTRY_LOCALE, iso);
}

/**
 * Resolve the provider locale profile for a market context.
 * - domestic → kr/ko (always).
 * - global → mapped countryIso, else us/en defaults; an unrecognized supplied countryIso
 *   returns the us/en default with `localeFallback: true`.
 */
export function localeForMarket(ctx: Pick<SearchMarketContext, "marketGeography" | "countryIso">): SearchLocaleProfile {
  if (ctx.marketGeography === "domestic") return { ...DOMESTIC_LOCALE };
  const iso = normalizeCountryIso(ctx.countryIso);
  if (!iso) return { ...GLOBAL_DEFAULT_LOCALE };
  const mapped = Object.hasOwn(COUNTRY_LOCALE, iso) ? COUNTRY_LOCALE[iso] : undefined;
  if (!mapped) return { ...GLOBAL_DEFAULT_LOCALE, localeFallback: true };
  return {
    gl: mapped.gl,
    hl: mapped.hl,
    acceptLanguage: mapped.acceptLanguage,
    playwrightLocale: mapped.playwrightLocale,
    queryLanguage: isSearchLanguage(mapped.hl) ? mapped.hl : "en",
    localeFallback: false,
  };
}

export interface LocaleDiagnosticValue {
  gl: string;
  hl: string;
  locale_fallback: boolean;
}

/** Compact locale shape stored in diagnostics (design §5.1). */
export function localeDiagnosticFromProfile(profile: SearchLocaleProfile): LocaleDiagnosticValue {
  return { gl: profile.gl, hl: profile.hl, locale_fallback: profile.localeFallback === true };
}

export function localeDiagnosticsForMarket(
  ctx: Pick<SearchMarketContext, "marketGeography" | "countryIso">,
): LocaleDiagnosticValue {
  return localeDiagnosticFromProfile(localeForMarket(ctx));
}
