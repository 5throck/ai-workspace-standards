// @version 1.0.0
/**
 * Country taxonomy (design 2026-12-14-s1-single-source-pinning §6.4, D-13/D-14):
 * one pure registry over the officially assigned ISO 3166-1 alpha-2 set (249),
 * deterministic label normalization with matched rule id, explicit refusals
 * (no_alias / ambiguous / not_country / iso_not_in_master), never guessing.
 */
import { test, expect, describe } from "bun:test";
import {
  COUNTRY_TAXONOMY,
  COUNTRY_TAXONOMY_VERSION,
  COUNTRY_ISO_CODES,
  normalizeCountryLabel,
  isKnownCountryIso2,
  getCountryTaxonomyEntry,
} from "../../app/web-next/lib/country-taxonomy.ts";

describe("country taxonomy registry", () => {
  test("covers the full officially assigned ISO 3166-1 alpha-2 set (249) with unique uppercase codes", () => {
    expect(typeof COUNTRY_TAXONOMY_VERSION).toBe("string");
    expect(COUNTRY_TAXONOMY.length).toBe(249);
    const codes = new Set<string>();
    for (const e of COUNTRY_TAXONOMY) {
      expect(e.iso2).toMatch(/^[A-Z]{2}$/);
      expect(codes.has(e.iso2)).toBe(false);
      codes.add(e.iso2);
      expect(e.nameEn.trim().length).toBeGreaterThan(0);
      expect(e.nameKo.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(e.aliases)).toBe(true);
    }
    expect(COUNTRY_ISO_CODES.size).toBe(249);
  });

  test("includes KR and the legacy seed countries; never includes EU/UK/XK/SEA", () => {
    for (const iso of ["KR", "US", "CN", "JP", "GB", "HK", "TW", "IN", "DE", "FR", "SG", "VN", "PL", "SE"]) {
      expect(COUNTRY_ISO_CODES.has(iso)).toBe(true);
      expect(isKnownCountryIso2(iso)).toBe(true);
    }
    for (const nonCountry of ["EU", "UK", "XK", "SEA"]) {
      expect(COUNTRY_ISO_CODES.has(nonCountry)).toBe(false);
      expect(isKnownCountryIso2(nonCountry)).toBe(false);
    }
    expect(getCountryTaxonomyEntry("KR")?.nameKo).toBe("대한민국");
  });
});

describe("normalizeCountryLabel — unique matches", () => {
  test("maps Korea aliases and records the matched rule id", () => {
    for (const raw of ["KR", "South Korea", "Korea, Republic of", "Republic of Korea", "대한민국", "한국"]) {
      const res = normalizeCountryLabel(raw);
      expect("iso2" in res).toBe(true);
      if ("iso2" in res) {
        expect(res.iso2).toBe("KR");
        expect(res.ruleId.length).toBeGreaterThan(0);
      }
    }
    expect(normalizeCountryLabel("South Korea")).toEqual({ iso2: "KR", ruleId: "alias:south_korea" });
    expect(normalizeCountryLabel("대한민국")).toEqual({ iso2: "KR", ruleId: "name_ko:대한민국" });
  });

  test("maps US/UK/examples from the design and common aliases", () => {
    expect(normalizeCountryLabel("USA")).toMatchObject({ iso2: "US" });
    expect(normalizeCountryLabel("United States")).toMatchObject({ iso2: "US" });
    expect(normalizeCountryLabel("United States of America")).toEqual({
      iso2: "US",
      ruleId: "name_en:united_states_of_america",
    });
    expect(normalizeCountryLabel("UK")).toMatchObject({ iso2: "GB" });
    expect(normalizeCountryLabel("United Kingdom")).toMatchObject({ iso2: "GB" });
    expect(normalizeCountryLabel("China")).toMatchObject({ iso2: "CN" });
    expect(normalizeCountryLabel("Japan")).toMatchObject({ iso2: "JP" });
    expect(normalizeCountryLabel("Taiwan")).toMatchObject({ iso2: "TW" });
    expect(normalizeCountryLabel("Hong Kong")).toMatchObject({ iso2: "HK" });
  });

  test("folds case, punctuation and diacritics deterministically", () => {
    expect(normalizeCountryLabel("Côte d'Ivoire")).toMatchObject({ iso2: "CI" });
    expect(normalizeCountryLabel("Cote d Ivoire")).toMatchObject({ iso2: "CI" });
    expect(normalizeCountryLabel("Türkiye")).toMatchObject({ iso2: "TR" });
    expect(normalizeCountryLabel("Turkey")).toMatchObject({ iso2: "TR" });
    expect(normalizeCountryLabel("Czech Republic")).toMatchObject({ iso2: "CZ" });
    expect(normalizeCountryLabel("Czechia")).toMatchObject({ iso2: "CZ" });
    const first = normalizeCountryLabel("  south   korea ");
    for (let i = 0; i < 5; i++) expect(normalizeCountryLabel("  south   korea ")).toEqual(first);
  });
});

describe("normalizeCountryLabel — refusals (never guesses)", () => {
  test("aggregate/region labels and non-ISO lookalikes are not_country", () => {
    for (const raw of [
      "EMEA",
      "CIS",
      "Europe",
      "RoW",
      "EU",
      "Greater China",
      "SEA",
      "Southeast Asia",
      "APAC",
      "XK",
      "Kosovo",
    ]) {
      expect(normalizeCountryLabel(raw)).toEqual({ reason: "not_country" });
    }
  });

  test("labels matching two countries are ambiguous", () => {
    expect(normalizeCountryLabel("Korea")).toEqual({ reason: "ambiguous" });
    expect(normalizeCountryLabel("Congo")).toEqual({ reason: "ambiguous" });
    expect(normalizeCountryLabel("Virgin Islands")).toEqual({ reason: "ambiguous" });
  });

  test("unmatched labels return no_alias", () => {
    expect(normalizeCountryLabel("Atlantis")).toEqual({ reason: "no_alias" });
    expect(normalizeCountryLabel("")).toEqual({ reason: "no_alias" });
    expect(normalizeCountryLabel("   ")).toEqual({ reason: "no_alias" });
  });

  test("iso_not_in_master when the matched ISO is absent from the supplied md_country master set", () => {
    expect(normalizeCountryLabel("US", new Set(["KR"]))).toEqual({ reason: "iso_not_in_master" });
    expect(normalizeCountryLabel("US", ["US", "KR"])).toEqual({ iso2: "US", ruleId: "iso:US" });
    expect(normalizeCountryLabel("daehan", COUNTRY_ISO_CODES)).toEqual({ reason: "no_alias" });
    expect(normalizeCountryLabel("대한민국", COUNTRY_ISO_CODES)).toEqual({ iso2: "KR", ruleId: "name_ko:대한민국" });
  });
});
