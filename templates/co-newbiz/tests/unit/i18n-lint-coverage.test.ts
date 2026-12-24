// Batch E (design 2026-12-17-locale-e-guard-hardening): i18n-lint widened
// scope (db/lib, scripts/co-newbiz/jobs, mcp, proxy, JS/MJS), registry-
// derived LOCALES, English literal JSX attribute heuristic and shrink-only
// baseline updates.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  LOCALES,
  collectScannedFiles,
  findEnglishUiLiterals,
  isEnglishNaturalLanguageLiteral,
  lintEnglishUiLiterals,
  lintI18nStrings,
  loadEnglishBaseline,
  scanEnglishUiLiterals,
  scanKoreanLines,
  shrinkOnlyRefusal,
} from "../../scripts/co-newbiz/i18n-lint.ts";
import { locales as registryLocales } from "../../app/web-next/i18n/config.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");

describe("widened scan roots and registry-derived locales", () => {
  test("LOCALES comes from i18n/locales.json, not a hard-coded ko/en list", () => {
    expect(LOCALES).toEqual([...registryLocales]);
    expect(LOCALES).toContain("en");
    expect(LOCALES).toContain("ko");
  });

  test("collectScannedFiles includes db/lib, jobs, mcp and proxy.ts", () => {
    const files = collectScannedFiles(PROJECT_ROOT);
    expect(files).toContain("app/web-next/proxy.ts");
    expect(files).toContain("db/lib/notify/email.ts");
    expect(files).toContain("db/lib/retention-registry.ts");
    expect(files).toContain("scripts/co-newbiz/jobs/notify-deliver.ts");
    expect(files).toContain("mcp/co-newbiz/tools/stage-tools.ts");
    // Generated and test files stay excluded.
    expect(files.some((f) => f.endsWith(".generated.ts"))).toBe(false);
    expect(files.some((f) => /\.(test|spec)\./.test(f))).toBe(false);
  });

  test("scanKoreanLines covers a widened-root Korean file and the baseline is green", () => {
    const scan = scanKoreanLines(PROJECT_ROOT);
    expect(scan.byFile["db/lib/retention-registry.ts"]?.length).toBeGreaterThan(0);
    expect(scan.byFile["mcp/co-newbiz/tools/stage-tools.ts"]).toBeDefined();
    expect(lintI18nStrings(PROJECT_ROOT).violations).toEqual([]);
  });
});

describe("English literal JSX attribute heuristic", () => {
  const FIXTURE = [
    "export function Fixture({ label }: { label: string }) {",
    "  return (",
    '    <div title="Delete project" aria-label="Close dialog">',
    '      <input placeholder="Enter name" alt="Company logo" />',
    '      <span title="ID" aria-label="https://example.com" placeholder="user@example.com" alt="low|high" />',
    '      <span title="metric_key" aria-label="CEO-01" placeholder="doc:… / src:…" alt="" />',
    '      <input title={label} aria-label={t("close")} />',
    '      <div data-i18n-exempt="user-data" title="Proper Name From Evidence" />',
    "    </div>",
    "  );",
    "}",
  ].join("\n");

  test("flags literal English title/aria-label/placeholder/alt", () => {
    const findings = findEnglishUiLiterals(FIXTURE, "app/web-next/components/Fixture.tsx");
    expect(findings.map((f) => [f.attribute, f.text, f.line])).toEqual([
      ["title", "Delete project", 3],
      ["aria-label", "Close dialog", 3],
      ["placeholder", "Enter name", 4],
      ["alt", "Company logo", 4],
    ]);
  });

  test("ignores expressions, technical placeholders, empty values, data-i18n-exempt and non-TSX files", () => {
    expect(findEnglishUiLiterals(FIXTURE, "app/web-next/components/Fixture.tsx")).toHaveLength(4);
    expect(findEnglishUiLiterals('const x = <div title="Delete project" />;', "app/web-next/lib/fixture.ts")).toEqual(
      [],
    );
    const exempt = '<div data-i18n-exempt="user-data" title="Verbatim evidence title" />';
    expect(findEnglishUiLiterals(exempt, "app/web-next/components/Exempt.tsx")).toEqual([]);
  });

  test("natural-language classifier rejects URLs, emails, enum chains and identifiers", () => {
    expect(isEnglishNaturalLanguageLiteral("Delete project")).toBe(true);
    expect(isEnglishNaturalLanguageLiteral("Close")).toBe(true);
    expect(isEnglishNaturalLanguageLiteral("https://example.com")).toBe(false);
    expect(isEnglishNaturalLanguageLiteral("user@example.com")).toBe(false);
    expect(isEnglishNaturalLanguageLiteral("metric_key")).toBe(false);
    expect(isEnglishNaturalLanguageLiteral("low|moderate|high")).toBe(false);
    expect(isEnglishNaturalLanguageLiteral("검토")).toBe(false);
    expect(isEnglishNaturalLanguageLiteral("ID")).toBe(false);
  });

  test("real tree passes against the shrink-only English baseline and baseline keys exist", () => {
    const result = lintEnglishUiLiterals(PROJECT_ROOT);
    expect(result.violations).toEqual([]);
    expect(scanEnglishUiLiterals(PROJECT_ROOT).findings.length).toBeGreaterThanOrEqual(0);
    for (const file of Object.keys(loadEnglishBaseline())) {
      expect(existsSync(join(PROJECT_ROOT, file)), file).toBe(true);
    }
  });
});

describe("shrink-only baseline updates", () => {
  test("refuses adding a file or raising a count; allows lowering and pruning", () => {
    expect(shrinkOnlyRefusal({ "a.ts": 2 }, { "a.ts": 1, "b.ts": 1 })).toEqual([
      "b.ts: refusing to add a new baseline entry (1)",
    ]);
    expect(shrinkOnlyRefusal({ "a.ts": 2 }, { "a.ts": 3 })).toEqual(["a.ts: refusing to raise baseline 2 -> 3"]);
    expect(shrinkOnlyRefusal({ "a.ts": 2, "gone.ts": 1 }, { "a.ts": 1 })).toEqual([]);
  });
});
