/**
 * UI tripwire for the region-degeneracy flags (design
 * 2026-12-11-region-degeneracy-detection, test case 4 — legacy-matrix render
 * compat).
 *
 * `MatrixRegion.valueOrigin` / `degenerateWith` are optional: every stored
 * matrix from before the feature lacks both fields, and the UI must keep
 * rendering those rows exactly as before (no flag, no crash). The flags
 * therefore read the fields through optional chaining, and a future edit that
 * drops one `?.` would throw on every pre-feature matrix while passing the
 * rest of the suite (the pipeline tests feed matrices that carry the fields).
 * Following the i18n-paired-tag-tripwire pattern, this pins the exact
 * optional-chaining shapes at the two UI surfaces — the RegionTable chip
 * guard and the YearlyShareAreaChart degenerate filter — so the guard cannot
 * silently disappear.
 *
 * Rendering seam note: both surfaces live in modules that import the EChart
 * wrapper / echarts theme at module level (the client-only chart stack the
 * market-growth-banner-render suite deliberately keeps out of its harness),
 * so the renderToStaticMarkup harness does not reuse here — the source
 * assertion is the pin, same trade-off as that suite's mount-seam section.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

describe("region-degeneracy UI tripwire (legacy-matrix guards)", () => {
  test("RegionTable flag guard keeps optional chaining on degenerateWith/valueOrigin", () => {
    const source = readFileSync(
      new URL("../../app/web-next/components/stages/market/SizingCharts.tsx", import.meta.url),
      "utf8",
    );
    // the chip renders only when a field is present — no bare `.length` / `.includes` on it
    expect(source).toMatch(/r\.degenerateWith\?\.length \|\| r\.valueOrigin === "fallback"/);
    // and the tie-vs-fallback discriminator reads the optional field, not a cast
    expect(source).toMatch(/r\.degenerateWith\?\.length \? t\("degenerateTieFlag"\) : t\("fallbackValueFlag"\)/);
  });

  test("YearlyShareAreaChart degenerate filter keeps optional chaining", () => {
    const source = readFileSync(
      new URL("../../app/web-next/components/stages/market/SizingScenarioCharts.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toMatch(/matrix\.regions\.filter\(\(r\) => r\.degenerateWith\?\.length\)/);
  });
});
