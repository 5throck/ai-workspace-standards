// @version 1.0.0
/**
 * Segment taxonomy (design 2026-12-14-s1-single-source-pinning §5.2.1, R-8,
 * D-9/D-26): pure versioned registry, labels/aliases, per-version resolution,
 * national_total synthetic segment, refusal on unknown labels/versions.
 */
import { test, expect, describe } from "bun:test";
import {
  SEGMENT_TAXONOMY,
  SEGMENT_TAXONOMY_VERSION,
  SEGMENT_TAXONOMY_VERSIONS,
  NATIONAL_TOTAL_SEGMENT_CODE,
  normalizeSegmentLabelText,
  parseSegmentTaxonomyVersion,
  resolveSegmentLabels,
} from "../../app/web-next/lib/segment-taxonomy.ts";

describe("segment taxonomy registry", () => {
  test("exposes a version and unique codes including legacy and national_total", () => {
    expect(typeof SEGMENT_TAXONOMY_VERSION).toBe("string");
    expect(SEGMENT_TAXONOMY_VERSION.length).toBeGreaterThan(0);
    const codes = SEGMENT_TAXONOMY.map((e) => e.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const expected of [
      "construction",
      "mining",
      "other",
      "primary_demand",
      "secondary_demand",
      "other_demand",
      "national_total",
    ]) {
      expect(codes).toContain(expected);
    }
    for (const e of SEGMENT_TAXONOMY) {
      expect(e.labels.ko.trim().length).toBeGreaterThan(0);
      expect(e.labels.en.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(e.aliases)).toBe(true);
      expect(typeof e.since).toBe("string");
    }
    expect(NATIONAL_TOTAL_SEGMENT_CODE).toBe("national_total");
    expect(SEGMENT_TAXONOMY_VERSIONS[SEGMENT_TAXONOMY_VERSION]).toBe(SEGMENT_TAXONOMY);
  });

  test("parseSegmentTaxonomyVersion accepts canonical and v-prefixed versions, refuses unknown", () => {
    expect(parseSegmentTaxonomyVersion("1.0.0")?.version).toBe("1.0.0");
    expect(parseSegmentTaxonomyVersion("v1.0.0")?.version).toBe("1.0.0");
    expect(parseSegmentTaxonomyVersion("1.0.0")?.entries).toBe(SEGMENT_TAXONOMY);
    expect(parseSegmentTaxonomyVersion(null)).toBeNull();
    expect(parseSegmentTaxonomyVersion("")).toBeNull();
    expect(parseSegmentTaxonomyVersion("9.9.9")).toBeNull();
  });
});

describe("resolveSegmentLabels", () => {
  test("resolves labels and aliases against an explicit version", () => {
    expect(resolveSegmentLabels("1.0.0", "건설")).toMatchObject({
      code: "construction",
      labels: { ko: "건설", en: "Construction" },
      version: "1.0.0",
    });
    expect(resolveSegmentLabels("1.0.0", "Construction")).toMatchObject({ code: "construction" });
    expect(resolveSegmentLabels("v1.0.0", "Mining")).toMatchObject({ code: "mining" });
    expect(resolveSegmentLabels("1.0.0", "primary demand")).toMatchObject({ code: "primary_demand" });
    expect(resolveSegmentLabels("1.0.0", "전국 합계")).toMatchObject({ code: "national_total" });
    expect(resolveSegmentLabels("1.0.0", "national_total")).toMatchObject({ code: "national_total" });
    const res = resolveSegmentLabels("1.0.0", "건설");
    expect("ruleId" in res && res.ruleId.length > 0).toBe(true);
  });

  test("null/empty version resolves against the current taxonomy", () => {
    expect(resolveSegmentLabels(null, "건설")).toMatchObject({
      code: "construction",
      version: SEGMENT_TAXONOMY_VERSION,
    });
    expect(resolveSegmentLabels(undefined, "other")).toMatchObject({ code: "other" });
  });

  test("unknown label is unmapped_segments; unknown version is unknown_version; never guessed", () => {
    expect(resolveSegmentLabels("1.0.0", "spaceships")).toEqual({ reason: "unmapped_segments" });
    expect(resolveSegmentLabels("1.0.0", "")).toEqual({ reason: "unmapped_segments" });
    expect(resolveSegmentLabels("2.0.0", "건설")).toEqual({ reason: "unknown_version" });
  });

  test("normalization is deterministic and punctuation-tolerant", () => {
    expect(normalizeSegmentLabelText("  Primary   Demand! ")).toBe("primary demand");
    const first = resolveSegmentLabels("1.0.0", "Other (demolition & renovation)");
    expect("code" in first && first.code).toBe("other");
    for (let i = 0; i < 5; i++) expect(resolveSegmentLabels("1.0.0", "Other (demolition & renovation)")).toEqual(first);
  });
});
