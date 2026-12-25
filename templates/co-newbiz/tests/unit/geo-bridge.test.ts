// @version 1.0.0
/**
 * Geo bridge (design 2026-12-14-s1-single-source-pinning §6.6 (a), D-15, R-8,
 * F-9): fixed GEO_BUCKETS vocabulary, authored AXIS_CODE_COVERAGE registry,
 * two-layer per-version resolution; only exact/contained_in auto-resolve;
 * overlap/unknown/superset refuse; legacy 11-code translation with kr -> KR alias.
 */
import { test, expect, describe } from "bun:test";
import {
  GEO_BUCKETS,
  GEO_BRIDGE_VERSION,
  GEO_BRIDGE_REGISTRY_VERSION,
  GEO_RELATIONS,
  AXIS_CODE_COVERAGE,
  COUNTRY_GEO_BUCKETS,
  LEGACY_TARGET_SCOPE_CODES,
  resolveCountryRegion,
  resolveLegacyScopeCode,
} from "../../app/web-next/lib/geo-bridge.ts";
import { COUNTRY_TAXONOMY, COUNTRY_ISO_CODES } from "../../app/web-next/lib/country-taxonomy.ts";
import { REGION_TAXONOMY } from "../../app/web-next/lib/region-taxonomy.ts";

describe("geo bridge registries", () => {
  test("GEO_BUCKETS is the fixed ten-bucket vocabulary and version is exposed", () => {
    expect([...GEO_BUCKETS]).toEqual([
      "north_america",
      "latin_america",
      "europe",
      "middle_east",
      "africa",
      "cis",
      "east_asia",
      "south_asia",
      "southeast_asia",
      "oceania",
    ]);
    expect(typeof GEO_BRIDGE_VERSION).toBe("string");
    expect(GEO_BRIDGE_REGISTRY_VERSION).toContain(GEO_BRIDGE_VERSION);
  });

  test("every coverage entry uses valid buckets and relations; all taxonomy + legacy codes are covered", () => {
    for (const [code, coverage] of Object.entries(AXIS_CODE_COVERAGE)) {
      expect(coverage.axisCode).toBe(code);
      expect(coverage.coveredBuckets.length).toBeGreaterThan(0);
      for (const c of coverage.coveredBuckets) {
        expect(GEO_BUCKETS).toContain(c.bucket);
        expect(GEO_RELATIONS).toContain(c.relation);
      }
    }
    for (const e of REGION_TAXONOMY) expect(AXIS_CODE_COVERAGE[e.code]).toBeDefined();
    for (const code of LEGACY_TARGET_SCOPE_CODES) expect(AXIS_CODE_COVERAGE[code]).toBeDefined();
    const relations = new Set(
      Object.values(AXIS_CODE_COVERAGE).flatMap((c) => c.coveredBuckets.map((b) => b.relation)),
    );
    for (const rel of GEO_RELATIONS) expect(relations.has(rel)).toBe(true);
  });

  test("country -> bucket map covers the taxonomy (Antarctica deliberately unmapped) with valid buckets", () => {
    for (const bucket of Object.values(COUNTRY_GEO_BUCKETS)) expect(GEO_BUCKETS).toContain(bucket);
    for (const code of Object.keys(COUNTRY_GEO_BUCKETS)) expect(COUNTRY_ISO_CODES.has(code)).toBe(true);
    const unmapped = COUNTRY_TAXONOMY.map((e) => e.iso2).filter((iso) => !COUNTRY_GEO_BUCKETS[iso]);
    expect(unmapped).toEqual(["AQ"]);
  });
});

describe("resolveCountryRegion", () => {
  test("exact and contained_in auto-resolve (including the domestic KR axis)", () => {
    expect(resolveCountryRegion("KR", ["KR"])).toMatchObject({
      ok: true,
      isoCode: "KR",
      geoBucket: "east_asia",
      axisCode: "KR",
      axisCodes: ["KR"],
      matches: [{ axisCode: "KR", relation: "exact" }],
      registryVersion: GEO_BRIDGE_REGISTRY_VERSION,
      geoBridgeVersion: GEO_BRIDGE_VERSION,
    });
    expect(resolveCountryRegion("US", ["north_america"])).toMatchObject({
      ok: true,
      axisCode: "north_america",
      matches: [{ axisCode: "north_america", relation: "exact" }],
    });
    expect(resolveCountryRegion("DE", ["europe"])).toMatchObject({ ok: true, axisCode: "europe" });
    expect(resolveCountryRegion("JP", ["apac_ex_china"])).toMatchObject({
      ok: true,
      axisCode: "apac_ex_china",
      matches: [{ axisCode: "apac_ex_china", relation: "contained_in" }],
    });
    // A multi-axis version may resolve one country to more than one axis code.
    const multi = resolveCountryRegion("JP", ["apac_ex_china", "north_america"]);
    expect(multi).toMatchObject({ ok: true, axisCodes: ["apac_ex_china"] });
    if (multi.ok) expect(multi.refused).toContainEqual({ axisCode: "north_america", reason: "axis_not_covered" });
  });

  test("overlap and superset_of refuse — never guessed", () => {
    expect(resolveCountryRegion("DE", ["we"])).toMatchObject({
      ok: false,
      isoCode: "DE",
      reason: "region_overlap_unresolved",
    });
    expect(resolveCountryRegion("JP", ["china"])).toMatchObject({
      ok: false,
      isoCode: "JP",
      reason: "axis_superset_only",
    });
    expect(resolveCountryRegion("JP", ["KR"])).toMatchObject({
      ok: false,
      isoCode: "JP",
      reason: "axis_superset_only",
    });
  });

  test("unknown bucket, unknown country, missing coverage and uncovered axis refuse", () => {
    expect(resolveCountryRegion("AQ", ["north_america"])).toMatchObject({
      ok: false,
      isoCode: "AQ",
      reason: "unknown_geo_bucket",
      geoBucket: null,
    });
    expect(resolveCountryRegion("ZZ", ["north_america"])).toMatchObject({
      ok: false,
      isoCode: "ZZ",
      reason: "unknown_country",
    });
    expect(resolveCountryRegion("US", ["no_such_axis"])).toMatchObject({
      ok: false,
      reason: "axis_coverage_missing",
    });
    expect(resolveCountryRegion("US", ["europe"])).toMatchObject({
      ok: false,
      reason: "axis_not_covered",
    });
    expect(resolveCountryRegion("us", [])).toMatchObject({ ok: false, reason: "axis_not_covered" });
  });

  test("is deterministic", () => {
    const first = resolveCountryRegion("JP", ["apac_ex_china"]);
    for (let i = 0; i < 5; i++) expect(resolveCountryRegion("JP", ["apac_ex_china"])).toEqual(first);
  });
});

describe("resolveLegacyScopeCode", () => {
  test("kr -> KR emits the explicit alias record (D-19/F-10)", () => {
    const res = resolveLegacyScopeCode("kr", ["KR"]);
    expect(res).toMatchObject({
      ok: true,
      legacyCode: "kr",
      axisCode: "KR",
      axisCodes: ["KR"],
      aliases: [{ from: "kr", to: "KR", reason: "legacy_target_scope_code" }],
      matches: [{ axisCode: "KR", relation: "exact" }],
    });
  });

  test("legacy codes translate through buckets to axis codes", () => {
    expect(resolveLegacyScopeCode("na", ["north_america"])).toMatchObject({
      ok: true,
      axisCode: "north_america",
      matches: [{ axisCode: "north_america", relation: "exact" }],
    });
    expect(resolveLegacyScopeCode("me", ["mea"])).toMatchObject({
      ok: true,
      axisCode: "mea",
      matches: [{ axisCode: "mea", relation: "contained_in" }],
    });
    expect(resolveLegacyScopeCode("we", ["europe"])).toMatchObject({ ok: true, axisCode: "europe" });
    expect(resolveLegacyScopeCode("sa", ["latam_row"])).toMatchObject({
      ok: true,
      axisCode: "latam_row",
      matches: [{ axisCode: "latam_row", relation: "contained_in" }],
    });
    expect(resolveLegacyScopeCode("kr", ["kr"])).toMatchObject({ ok: true, axisCode: "kr" });
  });

  test("unknown legacy code, uncovered axis and unmappable worldwide refuse", () => {
    expect(resolveLegacyScopeCode("mars", ["europe"])).toMatchObject({
      ok: false,
      reason: "unknown_legacy_code",
    });
    expect(resolveLegacyScopeCode("ru", ["europe"])).toMatchObject({
      ok: false,
      reason: "axis_not_covered",
    });
    expect(resolveLegacyScopeCode("worldwide", ["europe"])).toMatchObject({
      ok: false,
      reason: "axis_not_covered",
    });
    expect(resolveLegacyScopeCode("na", ["no_such_axis"])).toMatchObject({
      ok: false,
      reason: "axis_coverage_missing",
    });
  });

  test("is deterministic", () => {
    const first = resolveLegacyScopeCode("me", ["mea", "europe"]);
    for (let i = 0; i < 5; i++) expect(resolveLegacyScopeCode("me", ["mea", "europe"])).toEqual(first);
  });
});
