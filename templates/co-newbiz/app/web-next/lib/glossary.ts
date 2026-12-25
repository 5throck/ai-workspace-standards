// Port of app/server/glossary.ts's load/find logic (unchanged) — separated
// from the route handlers so both app/api/glossary/route.ts and
// app/api/glossary/[term]/route.ts share the same in-memory cache.
//
// Locale maps (design 2026-12-19-multilingual-coverage §10, ADR-0236):
// definition / why_it_matters are locale maps. definition_ko /
// why_it_matters_ko stay as derived compatibility fields for the current UI
// (one-release bridge; generated from the map's `ko` value).
import { GLOSSARY_TERMS } from "./glossary-data.generated.ts";
import { normalizeGlossaryTerm } from "./glossary-generate.ts";
import {
  resolveGlossaryTerm,
  resolveLocalizedValue,
  type GlossaryLocaleMap,
  type ResolvedGlossaryLocaleMeta,
  type ResolvedLocaleValue,
} from "./glossary-locale.ts";

export type GlossLocaleMap = GlossaryLocaleMap;
export type { ResolvedGlossaryLocaleMeta, ResolvedLocaleValue };
export { resolveGlossaryTerm, resolveLocalizedValue };

export interface GlossaryTerm {
  key: string;
  ko: string;
  en: string;
  definition: GlossLocaleMap;
  why_it_matters: GlossLocaleMap;
  /** Compatibility alias for definition.ko (derived projection field). */
  definition_ko: string;
  /** Compatibility alias for why_it_matters.ko (derived projection field). */
  why_it_matters_ko: string;
  category: string;
  aliases?: string[];
  /** Optional per-locale display aliases; `aliases` remains the search list. */
  aliases_localized?: Record<string, string[]>;
  related?: string[];
  used_in?: string[];
  owner?: string;
  source?: string;
  exclude_phrases?: string[];
  exclude_paths?: string[];
}

let cache: GlossaryTerm[] | null = null;

export function loadGlossary(): GlossaryTerm[] {
  if (cache) return cache;
  cache = [...GLOSSARY_TERMS];
  return cache;
}

export function addGlossaryTermToCache(term: GlossaryTerm): void {
  cache = [...loadGlossary().filter((t) => t.key.toLowerCase() !== term.key.toLowerCase()), term];
}

export function findTerm(query: string): GlossaryTerm | null {
  const terms = loadGlossary();
  const needle = query.trim().toLowerCase();
  return (
    terms.find((t) => t.key.toLowerCase() === needle) ??
    terms.find((t) => t.en.toLowerCase() === needle) ??
    terms.find((t) => t.ko === query.trim()) ??
    terms.find((t) => t.aliases?.some((a) => a.toLowerCase() === needle)) ??
    terms.find((t) =>
      Object.values(t.aliases_localized ?? {}).some((list) => list.some((a) => a.toLowerCase() === needle)),
    ) ??
    null
  );
}

/** Compatibility-normalized term (maps + derived `_ko` fields) for API output. */
export function projectGlossaryTerm(term: GlossaryTerm): GlossaryTerm {
  return normalizeGlossaryTerm(term as unknown as Record<string, unknown>) as unknown as GlossaryTerm;
}

/** Drop the in-memory cache so the next loadGlossary() re-reads the YAML files
 * (called after glossary-write.ts registers a new term). */
export function invalidateGlossaryCache(): void {
  cache = null;
}
