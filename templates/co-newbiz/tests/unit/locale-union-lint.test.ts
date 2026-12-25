// Closed-union lint (ADR-0230 decision 1, design 2026-12-16-llm-output-locale
// §11.4): new `"ko" | "en"` unions and literal `=== "ko"`/`=== "en"` locale
// comparisons are forbidden outside i18n/ and the allowlisted search-language
// modules. The baseline may only shrink.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ALLOWLISTED_MODULES,
  findLocaleUnionFindings,
  isExemptPath,
  lintLocaleUnions,
  loadBaseline,
} from "../../scripts/co-newbiz/locale-union-lint.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");

describe("closed-union lint", () => {
  test("no new closed unions or locale comparisons outside the baseline", () => {
    const result = lintLocaleUnions();
    expect(result.violations).toEqual([]);
  });

  test("baseline references only files that exist in the scanned tree", () => {
    const baseline = loadBaseline();
    const vanished = Object.keys(baseline).filter((file) => !existsSync(join(PROJECT_ROOT, file)));
    expect(vanished).toEqual([]);
  });

  test("detects a seeded closed union and locale comparison", () => {
    const src = `
      type Lang = "ko" | "en";
      function pick(locale: string) { return locale === "en"; }
      const filter: "ko" | "en" | "all" = "all";
    `;
    const findings = findLocaleUnionFindings(src, "app/web-next/components/Fixture.tsx");
    expect(findings.map((f) => f.kind)).toEqual(["closed-union", "locale-comparison", "closed-union"]);
    expect(findings.map((f) => f.line)).toEqual([2, 3, 4]);
  });

  test("single-quoted and reordered unions are detected", () => {
    const findings = findLocaleUnionFindings(`type L = 'en' | 'ko';`, "app/web-next/lib/fixture.ts");
    expect(findings.map((f) => f.kind)).toEqual(["closed-union"]);
  });

  test("unrelated unions and comparisons are not flagged", () => {
    const src = `
      type Status = "active" | "retired";
      type Direction = "ltr" | "rtl";
      const isActive = status === "active";
    `;
    expect(findLocaleUnionFindings(src, "app/web-next/lib/fixture.ts")).toEqual([]);
  });

  test("i18n/ and allowlisted search-language modules are exempt", () => {
    for (const modulePath of Object.keys(ALLOWLISTED_MODULES)) {
      expect(isExemptPath(modulePath)).toBe(true);
      expect(findLocaleUnionFindings(`type L = "ko" | "en";`, modulePath)).toEqual([]);
    }
    expect(isExemptPath("app/web-next/i18n/config.ts")).toBe(true);
    expect(findLocaleUnionFindings(`type L = "ko" | "en";`, "app/web-next/i18n/fixture.ts")).toEqual([]);
  });

  test("baseline comparison only fails on new or grown entries", () => {
    const baseline = loadBaseline();
    const result = lintLocaleUnions(baseline);
    // Every baselined file either matches or shrank; no violation mentions growth.
    expect(result.violations.filter((v) => v.includes("exceeds baseline"))).toEqual([]);
    const synthetic = { ...baseline, "app/web-next/lib/nonexistent.ts": 1 };
    const withMissing = lintLocaleUnions(synthetic);
    expect(withMissing.violations).toEqual(result.violations);
  });
});
