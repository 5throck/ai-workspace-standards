// @version 1.0.0
/**
 * Region taxonomy (design 2026-12-14-s1-single-source-pinning §5.2, D-5, F-8):
 * pure, versioned registry seeded with the six legacy codes + the domestic KR
 * single-region axis; deterministic normalization; EMEA is never split.
 */
import { test, expect, describe } from "bun:test";
import {
  REGION_TAXONOMY,
  REGION_TAXONOMY_VERSION,
  LEGACY_REGION_CODES,
  REGION_LABELS_KO,
  REGION_LABELS_EN,
  normalizeRegionLabel,
  getRegionTaxonomyEntry,
} from "../../app/web-next/lib/region-taxonomy.ts";

describe("region taxonomy registry", () => {
  test("exposes a version and the six legacy codes plus KR", () => {
    expect(typeof REGION_TAXONOMY_VERSION).toBe("string");
    expect(REGION_TAXONOMY_VERSION.length).toBeGreaterThan(0);
    expect(REGION_TAXONOMY.map((e) => e.code)).toEqual([
      "china",
      "apac_ex_china",
      "north_america",
      "europe",
      "mea",
      "latam_row",
      "KR",
    ]);
    expect([...LEGACY_REGION_CODES]).toEqual(["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"]);
  });

  test("every entry carries code, labelKey, ko/en labels, aliases, kind, status, since", () => {
    const codes = new Set<string>();
    for (const e of REGION_TAXONOMY) {
      expect(codes.has(e.code)).toBe(false);
      codes.add(e.code);
      expect(e.labelKey).toBe(`market.sizing.region.${e.code.toLowerCase()}`);
      expect(e.labels.ko.trim().length).toBeGreaterThan(0);
      expect(e.labels.en.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(e.aliases)).toBe(true);
      expect(["legacy", "adopted"]).toContain(e.kind);
      expect(["active", "superseded"]).toContain(e.status);
      expect(typeof e.since).toBe("string");
    }
    expect(getRegionTaxonomyEntry("KR")?.kind).toBe("adopted");
    for (const code of LEGACY_REGION_CODES) expect(getRegionTaxonomyEntry(code)?.kind).toBe("legacy");
    expect(REGION_LABELS_KO.KR).toBe("한국");
    expect(REGION_LABELS_EN.china).toBe("China");
  });

  test("no two regions share the same normalized alias token", () => {
    const seen = new Map<string, string>();
    for (const e of REGION_TAXONOMY) {
      for (const token of [e.code, e.labels.en, e.labels.ko, ...e.aliases]) {
        // Normalize through the public normalizer and ensure a unique code wins.
        const res = normalizeRegionLabel(token);
        expect("code" in res).toBe(true);
        if ("code" in res) {
          expect(res.code).toBe(e.code);
          seen.set(token, res.code);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe("normalizeRegionLabel", () => {
  test("normalizes KR aliases and the six legacy codes/labels", () => {
    for (const raw of ["KR", "kr", "Korea", "South Korea", "한국", "대한민국"]) {
      expect(normalizeRegionLabel(raw)).toMatchObject({ code: "KR" });
    }
    expect(normalizeRegionLabel("China")).toMatchObject({ code: "china" });
    expect(normalizeRegionLabel("중국")).toMatchObject({ code: "china" });
    expect(normalizeRegionLabel("NA")).toMatchObject({ code: "north_america" });
    expect(normalizeRegionLabel("North America")).toMatchObject({ code: "north_america" });
    expect(normalizeRegionLabel("North-America")).toMatchObject({ code: "north_america" });
    expect(normalizeRegionLabel("Europe")).toMatchObject({ code: "europe" });
    expect(normalizeRegionLabel("중동·아프리카")).toMatchObject({ code: "mea" });
    expect(normalizeRegionLabel("Latin America")).toMatchObject({ code: "latam_row" });
    expect(normalizeRegionLabel("Asia-Pacific ex-China")).toMatchObject({ code: "apac_ex_china" });
  });

  test("EMEA has no alias and is refused — it is never split into europe + mea", () => {
    expect(normalizeRegionLabel("EMEA")).toEqual({ reason: "no_alias" });
    expect(normalizeRegionLabel("emea")).toEqual({ reason: "no_alias" });
  });

  test("unknown labels are refused with no_alias, never guessed", () => {
    expect(normalizeRegionLabel("Mars")).toEqual({ reason: "no_alias" });
    expect(normalizeRegionLabel("")).toEqual({ reason: "no_alias" });
    expect(normalizeRegionLabel("   ")).toEqual({ reason: "no_alias" });
  });

  test("is deterministic and returns a matching rule id", () => {
    const first = normalizeRegionLabel("APAC");
    expect("code" in first).toBe(true);
    for (let i = 0; i < 5; i++) expect(normalizeRegionLabel("APAC")).toEqual(first);
    if ("ruleId" in first) expect(first.ruleId.length).toBeGreaterThan(0);
  });
});
