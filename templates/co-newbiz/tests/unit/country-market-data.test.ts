// Country market data read seam pure helpers (design §6.6 (b), D-16, F-5).
// Integration with the DB read route lives in s1-s2-consumption.test.ts.
import { describe, expect, test } from "bun:test";
import {
  buildCountryOptions,
  computeCoverage,
  currenciesComparable,
  registryCountriesForAxis,
} from "../../app/web-next/lib/country-market-data.ts";

const row = (over: Record<string, unknown> = {}) => ({
  iso_code: "US",
  metric: "size" as const,
  value: 3.1,
  unit: { code: "usd_b", currency: "USD", scale: 1e9 },
  basis: "revenue",
  year: 2026,
  value_status: "stated" as const,
  derivation: null,
  provenance: {
    source_label: "Source A",
    source_url: "https://example.com",
    captured_from: "web_research",
    source_type: "report",
    source_year: 2025,
  },
  raw_country_label: "United States",
  label_map: "alias:united_states",
  ...over,
});

describe("computeCoverage (registry_relative, D-16)", () => {
  test("default rollup is none; opt-in partial labels partial; complete needs set + reconciliation", () => {
    const registry = registryCountriesForAxis("north_america");
    expect(registry).toContain("US");
    expect(registry).toContain("CA");
    const partialCovered = ["US"];
    expect(
      computeCoverage({
        storedIsoCodes: partialCovered,
        regionCode: "north_america",
        axisCodes: ["north_america"],
        rollupSizeB: 3.1,
        publishedRegionTotalB: 10,
      }).rollup,
    ).toBe("none");
    const partial = computeCoverage({
      storedIsoCodes: partialCovered,
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 3.1,
      publishedRegionTotalB: 10,
      allowPartialRollup: true,
    });
    expect(partial.rollup).toBe("partial");
    expect(partial.covered).toEqual(["US"]);
    expect(partial.missing).toContain("CA");
    expect(partial.coverage_basis).toBe("registry_relative");
    expect(partial.coverage_pct).toBeGreaterThan(0);
    expect(partial.registry_version.length).toBeGreaterThan(0);

    // set complete but sum does not reconcile -> partial, not complete
    const sumMismatch = computeCoverage({
      storedIsoCodes: registry,
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 2,
      publishedRegionTotalB: 10,
      allowPartialRollup: true,
    });
    expect(sumMismatch.rollup).toBe("partial");
    const complete = computeCoverage({
      storedIsoCodes: registry,
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 10,
      publishedRegionTotalB: 10,
      allowPartialRollup: true,
    });
    expect(complete.rollup).toBe("complete");
  });
});

describe("buildCountryOptions", () => {
  test("only mapped countries; carries size/cagr and stated/derived labels; empty rows => []", () => {
    expect(buildCountryOptions([], ["north_america"])).toEqual([]);
    const options = buildCountryOptions(
      [
        row(),
        row({
          metric: "cagr",
          value: 8.5,
          unit: { code: "pct", currency: null, scale: 0.01 },
          value_status: "derived",
          derivation: "x",
        }),
        row({ iso_code: "JP", raw_country_label: "Japan" }),
      ],
      ["north_america"],
    );
    expect(options.map((o) => o.iso_code)).toEqual(["US"]);
    expect(options[0]).toMatchObject({
      iso_code: "US",
      s1_region_code: "north_america",
      has_size: true,
      has_cagr: true,
    });
    expect(options[0].size?.value_status).toBe("stated");
    expect(options[0].cagr?.value_status).toBe("derived");
    expect(options[0].cagr?.derivation).toBe("x");
  });

  test("cross-currency compare needs a single currency (R-17)", () => {
    expect(currenciesComparable(["USD", "USD", null])).toBe(true);
    expect(currenciesComparable(["USD", "KRW"])).toBe(false);
  });
});
