// Client-safe glossary locale resolution (design 2026-12-19-multilingual-coverage
// §10, ADR-0236). Kept free of generated-data imports so client components
// (`app/glossary/page.tsx`, `components/GlossaryTerm.tsx`) can resolve locale
// maps without pulling the 118-term static projection into the browser bundle.
import { defaultLocaleConfig } from "../i18n/config.ts";
import { dedupTermNames } from "./labels.ts";

export type GlossaryLocaleMap = Record<string, string>;

export interface ResolvedLocaleValue {
  value: string;
  locale: string;
  /** True when the requested locale was not available and a fallback was served. */
  isFallback: boolean;
}

export interface ResolvedGlossaryLocaleMeta {
  requested: string;
  definition: ResolvedLocaleValue;
  why_it_matters: ResolvedLocaleValue;
}

export interface GlossaryLocalizableTerm {
  definition?: GlossaryLocaleMap;
  why_it_matters?: GlossaryLocaleMap;
  /** Compatibility fields for older payloads without locale maps. */
  definition_ko?: string;
  why_it_matters_ko?: string;
  aliases?: string[];
  aliases_localized?: Record<string, string[]>;
}

export interface LocalizedTermNames {
  primary: string;
  primaryLocale: string;
  secondary: string | null;
  secondaryLocale: string | null;
}

function normalizedLocale(requested: string): string {
  return typeof requested === "string" && defaultLocaleConfig.isLocale(requested)
    ? requested
    : defaultLocaleConfig.defaultLocale;
}

/**
 * Resolves one localized string through the registry fallback chain
 * (requested locale -> registry fallback[] -> master/default -> en -> ko).
 * Values are never fabricated: if no locale map entry exists the final result
 * is an empty value tagged with the last locale tried.
 */
export function resolveLocalizedValue(map: GlossaryLocaleMap | undefined, requested: string): ResolvedLocaleValue {
  const locale = normalizedLocale(requested);
  const entry = defaultLocaleConfig.getLocaleEntry(locale);
  const order: string[] = [];
  const push = (code: string | undefined) => {
    if (code && !order.includes(code)) order.push(code);
  };
  push(locale);
  for (const code of entry?.fallback ?? []) push(code);
  push(defaultLocaleConfig.defaultLocale);
  push(defaultLocaleConfig.masterLocale);
  push("en");
  push("ko");
  for (const code of order) {
    const value = map?.[code];
    if (typeof value === "string" && value.trim().length > 0) {
      return { value, locale: code, isFallback: code !== locale };
    }
  }
  return { value: "", locale, isFallback: false };
}

function mapOrLegacy(map: GlossaryLocaleMap | undefined, legacy: string | undefined): GlossaryLocaleMap | undefined {
  if (map && Object.keys(map).length > 0) return map;
  if (typeof legacy === "string" && legacy.trim().length > 0) return { ko: legacy };
  return map;
}

/** Resolves a term's definition and why-it-matters for a requested locale. */
export function resolveGlossaryTerm(term: GlossaryLocalizableTerm, requested: string): ResolvedGlossaryLocaleMeta {
  const locale = normalizedLocale(requested);
  return {
    requested: locale,
    definition: resolveLocalizedValue(mapOrLegacy(term.definition, term.definition_ko), locale),
    why_it_matters: resolveLocalizedValue(mapOrLegacy(term.why_it_matters, term.why_it_matters_ko), locale),
  };
}

/** Resolve display aliases for the requested locale, falling back to the search list. */
export function resolveLocalizedAliases(
  term: GlossaryLocalizableTerm,
  requested: string,
): { values: string[]; locale: string; isFallback: boolean } {
  const locale = normalizedLocale(requested);
  const entry = defaultLocaleConfig.getLocaleEntry(locale);
  const order: string[] = [];
  const push = (code: string | undefined) => {
    if (code && !order.includes(code)) order.push(code);
  };
  push(locale);
  for (const code of entry?.fallback ?? []) push(code);
  push(defaultLocaleConfig.defaultLocale);
  push(defaultLocaleConfig.masterLocale);
  push("en");
  push("ko");
  const map = term.aliases_localized;
  for (const code of order) {
    const values = map?.[code];
    if (Array.isArray(values) && values.some((v) => typeof v === "string" && v.trim().length > 0)) {
      return {
        values: values.filter((v) => typeof v === "string" && v.trim().length > 0),
        locale: code,
        isFallback: code !== locale,
      };
    }
  }
  const fallback = (term.aliases ?? []).filter((v) => typeof v === "string" && v.trim().length > 0);
  return {
    values: fallback,
    locale: defaultLocaleConfig.masterLocale,
    isFallback: fallback.length > 0 && locale !== defaultLocaleConfig.masterLocale,
  };
}

/**
 * Locale-first term name display matching the popover contract: Korean UI
 * leads with the Korean name and the English name as secondary; other UI
 * locales lead with the English name when present (falling back to Korean) and
 * show the Korean name as secondary. `dedupTermNames` prevents "WACC (WACC)".
 */
export function localizedTermNames(term: { ko?: string; en?: string }, requested: string): LocalizedTermNames {
  const locale = normalizedLocale(requested);
  const koName = (term.ko ?? "").trim();
  const enName = (term.en ?? "").trim();
  const names = dedupTermNames(koName, enName);
  const koFirst = locale === defaultLocaleConfig.masterLocale;
  if (koFirst) {
    if (!koName) {
      return {
        primary: names.primary,
        primaryLocale: enName ? "en" : locale,
        secondary: null,
        secondaryLocale: null,
      };
    }
    return {
      primary: koName,
      primaryLocale: "ko",
      secondary: names.secondary,
      secondaryLocale: names.secondary ? "en" : null,
    };
  }
  if (enName) {
    const secondary = koName && koName.toLowerCase() !== enName.toLowerCase() ? koName : null;
    return {
      primary: enName,
      primaryLocale: "en",
      secondary,
      secondaryLocale: secondary ? "ko" : null,
    };
  }
  if (koName) {
    return { primary: koName, primaryLocale: "ko", secondary: null, secondaryLocale: null };
  }
  return { primary: names.primary, primaryLocale: locale, secondary: null, secondaryLocale: null };
}
