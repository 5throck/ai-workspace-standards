// Registry-driven library locale filter and counterpart label keys
// (multilingual coverage design 2026-12-19 §9.4). Pure module with no
// generated-projection import so the client /library page can use it without
// bundling LIBRARY_CONTENT. Adding a locale is a registry entry + catalog keys
// (pages.library.lang<Code>, pages.library.viewIn<EnglishName>) — no code edit.
import { localeEntries, getLocaleEntry, type Locale } from "../i18n/config.ts";

export type LibraryLangFilter = "all" | Locale;

export interface LibraryLocaleOption {
  value: LibraryLangFilter;
  /** Catalog key under pages.library. */
  key: string;
  /** Endonym / neutral fallback when a catalog key is absent (preview locale). */
  fallback: string;
}

/** `all` plus one option per non-retired registry locale, in registry order. */
export function libraryLocaleOptions(): LibraryLocaleOption[] {
  return [
    { value: "all", key: "langAll", fallback: "All" },
    ...localeEntries
      .filter((entry) => entry.status !== "retired")
      .map((entry) => ({
        value: entry.code as LibraryLangFilter,
        key: `lang${entry.code.charAt(0).toUpperCase()}${entry.code.slice(1)}`,
        fallback: entry.endonym,
      })),
  ];
}

/** Counterpart toggle label catalog key (`viewIn<EnglishName>`) + endonym fallback. */
export function counterpartViewLabel(lang: string): { key: string; fallback: string } {
  const entry = getLocaleEntry(lang);
  if (!entry) return { key: "", fallback: lang };
  return { key: `viewIn${entry.englishName}`, fallback: entry.endonym };
}
