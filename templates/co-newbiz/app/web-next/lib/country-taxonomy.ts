// Country taxonomy — one pure, versioned registry for ISO 3166-1 alpha-2
// country labels and the deterministic normalizer (design
// 2026-12-14-s1-single-source-pinning §6.4, D-13).
//
// Boundaries this module keeps:
//   - Pure: no DB, no I/O, no clock, no randomness.
//   - Normal key is uppercase ISO 3166-1 alpha-2 ONLY. No sub-national or
//     regional code (EU/EMEA/SEA/XK) is a country; aggregate/region labels are
//     refused as `not_country`, never guessed.
//   - Only a UNIQUE normalized match is adopted; two matches -> `ambiguous`.
//   - The matched rule id is returned for the audit `label_map` column — not
//     just "it matched" but which rule matched.
//   - `iso_not_in_master` is returned when the caller passes the md_country
//     master set and the matched ISO is absent from it. With the full ISO seed
//     (migration 0216, ~249 rows) this should not happen on the normal path.
//   - The full officially-assigned ISO 3166-1 alpha-2 set (249) is also the
//     manifest the seed migration is checked against; EU, UK (GB is the
//     country), XK and SEA are deliberately never entries.

import rawCountries from "./country-taxonomy.data.json";

export const COUNTRY_TAXONOMY_VERSION = "1.0.0";

export interface CountryTaxonomyEntry {
  iso2: string;
  nameEn: string;
  nameKo: string;
  aliases: string[];
}

type RawCountry = readonly [iso2: string, nameEn: string, nameKo: string, ...aliases: string[]];

// Officially assigned ISO 3166-1 alpha-2 codes (249), in code order.
const RAW_COUNTRIES = rawCountries as unknown as readonly RawCountry[];

export const COUNTRY_TAXONOMY: readonly CountryTaxonomyEntry[] = RAW_COUNTRIES.map(
  ([iso2, nameEn, nameKo, ...aliases]) => ({ iso2, nameEn, nameKo, aliases }),
);

/** Alias for consumers that import the registry as an explicit entries list. */
export const COUNTRY_TAXONOMY_ENTRIES = COUNTRY_TAXONOMY;

/** Fast membership test against the officially-assigned ISO set. */
export const COUNTRY_ISO_CODES: ReadonlySet<string> = new Set(COUNTRY_TAXONOMY.map((e) => e.iso2));

export function isKnownCountryIso2(code: string): boolean {
  return COUNTRY_ISO_CODES.has(code);
}

// Explicit non-country labels: aggregates, regions, blocs, and non-officially-
// assigned lookalikes (EU, EMEA, CIS, RoW, SEA, XK/Kosovo...). These are
// refused as `not_country`; they are never guessed into a country.
const NOT_COUNTRY_LABELS: readonly string[] = [
  "eu",
  "european union",
  "europe",
  "emea",
  "cis",
  "row",
  "rest of world",
  "rest of world row",
  "sea",
  "southeast asia",
  "south east asia",
  "se asia",
  "apac",
  "asia pacific",
  "asia",
  "north america",
  "south america",
  "latin america",
  "latam",
  "middle east",
  "mena",
  "africa",
  "sub saharan africa",
  "north africa",
  "greater china",
  "asean",
  "worldwide",
  "global",
  "nordics",
  "nordic",
  "caribbean",
  "oceania",
  "central america",
  "eastern europe",
  "western europe",
  "scandinavia",
  "dach",
  "gcc",
  "brics",
  "eurozone",
  "eea",
  "xk",
  "kosovo",
  "emerging markets",
  "developed markets",
];

export function normalizeCountryLabelText(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9\u3131-\u318e\uac00-\ud7a3]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const slug = (normalized: string): string => normalized.replace(/\s+/g, "_");

interface CountryRule {
  iso2: string;
  ruleId: string;
  priority: number;
}

function buildRuleIndex(entries: readonly CountryTaxonomyEntry[]): Map<string, CountryRule[]> {
  const index = new Map<string, CountryRule[]>();
  const add = (token: string, iso2: string, ruleId: string, priority: number) => {
    if (!token) return;
    const list = index.get(token) ?? [];
    list.push({ iso2, ruleId, priority });
    index.set(token, list);
  };
  for (const e of entries) {
    add(normalizeCountryLabelText(e.iso2), e.iso2, `iso:${e.iso2}`, 0);
    add(normalizeCountryLabelText(e.nameEn), e.iso2, `name_en:${slug(normalizeCountryLabelText(e.nameEn))}`, 1);
    add(normalizeCountryLabelText(e.nameKo), e.iso2, `name_ko:${slug(normalizeCountryLabelText(e.nameKo))}`, 2);
    for (const alias of e.aliases) {
      const n = normalizeCountryLabelText(alias);
      add(n, e.iso2, `alias:${slug(n)}`, 3);
    }
  }
  return index;
}

const COUNTRY_RULE_INDEX = buildRuleIndex(COUNTRY_TAXONOMY);
const NOT_COUNTRY_TOKEN_SET = new Set(NOT_COUNTRY_LABELS.map(normalizeCountryLabelText));

export type CountryLabelRefusal = "no_alias" | "ambiguous" | "not_country" | "iso_not_in_master";

export type CountryLabelResolution = { iso2: string; ruleId: string } | { reason: CountryLabelRefusal };

/**
 * Deterministic country label normalizer (design §6.4).
 *
 * @param raw raw source label (free text, any language)
 * @param masterIsoCodes optional md_country iso_code set; when supplied, a
 *   unique taxonomy match absent from the master returns `iso_not_in_master`.
 */
export function normalizeCountryLabel(
  raw: string,
  masterIsoCodes?: ReadonlySet<string> | readonly string[],
): CountryLabelResolution {
  if (typeof raw !== "string") return { reason: "no_alias" };
  const token = normalizeCountryLabelText(raw);
  if (!token) return { reason: "no_alias" };
  if (NOT_COUNTRY_TOKEN_SET.has(token)) return { reason: "not_country" };
  const hits = COUNTRY_RULE_INDEX.get(token);
  if (!hits || hits.length === 0) return { reason: "no_alias" };
  const codes = new Set(hits.map((h) => h.iso2));
  if (codes.size > 1) return { reason: "ambiguous" };
  const best = [...hits].sort((a, b) => a.priority - b.priority || a.ruleId.localeCompare(b.ruleId))[0];
  if (masterIsoCodes) {
    const master = masterIsoCodes instanceof Set ? masterIsoCodes : new Set(masterIsoCodes);
    if (!master.has(best.iso2)) return { reason: "iso_not_in_master" };
  }
  return { iso2: best.iso2, ruleId: best.ruleId };
}

/** Lookup a taxonomy entry by ISO alpha-2 (uppercase required). */
export function getCountryTaxonomyEntry(iso2: string): CountryTaxonomyEntry | undefined {
  return COUNTRY_TAXONOMY.find((e) => e.iso2 === iso2);
}
