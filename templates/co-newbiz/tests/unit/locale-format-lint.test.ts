// Formatting-locale lint (ADR-0230 / design 2026-12-17-locale-formatting-batch-c):
// hard-coded "ko-KR"/"en-US" tags and bare toLocale*String() calls are forbidden
// outside i18n/ and the search-language allowlist. The baseline may only shrink.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ALLOWLISTED_MODULES,
  findLocaleFormatFindings,
  isExemptPath,
  lintLocaleFormat,
  loadBaseline,
} from "../../scripts/co-newbiz/locale-format-lint.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");

describe("locale-format lint", () => {
  test("no locale tags or browser-default formatting outside the baseline", () => {
    const result = lintLocaleFormat();
    expect(result.violations).toEqual([]);
  });

  test("baseline references only files that exist in the scanned tree", () => {
    const baseline = loadBaseline();
    const vanished = Object.keys(baseline).filter((file) => !existsSync(join(PROJECT_ROOT, file)));
    expect(vanished).toEqual([]);
  });

  test("detects hard-coded locale tags and bare toLocale* calls", () => {
    const src = `
      const tag = "ko-KR";
      const date = new Date().toLocaleDateString();
      const other = value.toLocaleString(undefined, { maximumFractionDigits: 1 });
    `;
    const findings = findLocaleFormatFindings(src, "app/web-next/components/Fixture.tsx");
    expect(findings.map((f) => f.kind)).toEqual(["locale-tag", "browser-default-format", "browser-default-format"]);
    expect(findings.map((f) => f.line)).toEqual([2, 3, 4]);
  });

  test("detects en-US tags in template strings but not comments", () => {
    const src = `
      // "en-US" in a comment is inert
      const a = \`en-US\`;
      /* "ko-KR" */
    `;
    const findings = findLocaleFormatFindings(src, "app/web-next/lib/fixture.ts");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: "locale-tag", line: 3 });
  });

  test("explicit locale formatting and Intl helpers are not flagged", () => {
    const src = `
      import { formatNumber, formatPct, localeCollator } from "./format.ts";
      const a = formatNumber(1234, "ko");
      const b = formatPct(0.07, { locale: "en" });
      const c = new Intl.Collator(intlTag(locale)).compare("a", "b");
      const d = value.toLocaleString(locale, { maximumFractionDigits: 1 });
    `;
    expect(findLocaleFormatFindings(src, "app/web-next/lib/fixture.ts")).toEqual([]);
  });

  test("i18n/ and allowlisted search-language modules are exempt", () => {
    for (const modulePath of Object.keys(ALLOWLISTED_MODULES)) {
      expect(isExemptPath(modulePath)).toBe(true);
      expect(findLocaleFormatFindings(`const x = "ko-KR";`, modulePath)).toEqual([]);
    }
    expect(isExemptPath("app/web-next/i18n/config.ts")).toBe(true);
    expect(findLocaleFormatFindings(`const x = "en-US";`, "app/web-next/i18n/fixture.ts")).toEqual([]);
  });

  test("baseline comparison only fails on new or grown entries", () => {
    const baseline = loadBaseline();
    const result = lintLocaleFormat(baseline);
    expect(result.violations.filter((v) => v.includes("exceeds baseline"))).toEqual([]);
    const synthetic = { ...baseline, "app/web-next/lib/nonexistent.ts": 1 };
    expect(lintLocaleFormat(synthetic).violations).toEqual(result.violations);
  });
});
