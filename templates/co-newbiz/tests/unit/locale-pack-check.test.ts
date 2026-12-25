// @version 1.0.0
/**
 * locale-pack-check.ts unit tests — language-pack checklist semantics
 * (multilingual coverage design 2026-12-19 §4.4/§4.5): missing required items
 * are errors for active locales and warnings for preview locales.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildLocalePackReport } from "../../scripts/co-newbiz/locale-pack-check.ts";

function put(root: string, rel: string, content: string): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

const MASTER_CATALOG = JSON.stringify({
  a: "x {n}",
  notifications: { severity: "s", email: "e", digest: "d" },
  payload: { report: { title: "T" } },
  glossary: { appendix: { title: "G" } },
});

function makeFixture(status: "preview" | "active"): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "locale-pack-fixture-"));
  const entry = (code: string, st: string) => ({
    code,
    status: st,
    intlTag: `${code}-XX`,
    direction: "ltr",
    endonym: code,
    englishName: code,
    llmLanguageName: code,
    fallback: code === "ko" ? [] : ["ko"],
    eagerLocalization: false,
  });
  put(
    root,
    "app/web-next/i18n/locales.json",
    JSON.stringify({
      defaultLocale: "ko",
      masterLocale: "ko",
      locales: [entry("ko", "active"), entry("mr", status)],
    }),
  );
  put(root, "app/web-next/locales/ko.json", MASTER_CATALOG);
  put(
    root,
    "glossary/business.yaml",
    "terms:\n  Term:\n    ko: 용어\n    en: Term\n    definition:\n      ko: 정의\n    why_it_matters:\n      ko: 이유\n",
  );
  put(root, "docs/manuals/m.md", "# Manual\n");
  put(root, "docs/manuals/m_ko.md", "# 매뉴얼\n");
  put(root, "docs/wiki/ko/_Sidebar.md", "**[홈](Home.md)**\n");
  put(root, "docs/wiki/ko/_Footer.md", "footer\n");
  put(root, "docs/wiki/ko/_nav-spec.json", "{}\n");
  put(root, "docs/wiki/ko/Home.md", "---\nid: Home\nlang: ko\n---\n# 홈\n");
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe("buildLocalePackReport", () => {
  test("existing locales satisfy the package (ko/en/ja real repository)", () => {
    const report = buildLocalePackReport();
    expect(report.ok).toBe(true);
    const byCode = Object.fromEntries(report.locales.map((l) => [l.code, l]));
    expect(byCode.ko.errors).toEqual([]);
    expect(byCode.en.errors).toEqual([]);
    expect(byCode.ja.errors).toEqual([]);
    expect(byCode.ja.checks.catalog).toBe("pass");
    expect(byCode.ja.checks.glossary).toBe("pass");
    expect(byCode.ja.checks.wiki).toBe("pass");
    expect(byCode.ja.checks.manuals).toBe("pass");
    expect(byCode.ja.checks.reportFont).toBe("pass");
    expect(byCode.ja.checks.styleGuide).toBe("pass");
  });

  test("a preview locale with missing items reports warnings only", () => {
    const { root, cleanup } = makeFixture("preview");
    try {
      const report = buildLocalePackReport(root);
      expect(report.ok).toBe(true);
      const mr = report.locales.find((l) => l.code === "mr")!;
      expect(mr.status).toBe("preview");
      expect(mr.errors).toEqual([]);
      expect(mr.warnings.some((w) => w.includes("catalog"))).toBe(true);
      expect(mr.warnings.some((w) => w.includes("wiki tree"))).toBe(true);
      expect(mr.warnings.some((w) => w.includes("manual counterparts"))).toBe(true);
      expect(mr.warnings.some((w) => w.includes("reportFont"))).toBe(true);
      expect(mr.warnings.some((w) => w.includes("style-guide"))).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("flipping the same incomplete locale to active turns missing items into errors", () => {
    const { root, cleanup } = makeFixture("active");
    try {
      const report = buildLocalePackReport(root);
      expect(report.ok).toBe(false);
      const mr = report.locales.find((l) => l.code === "mr")!;
      expect(mr.errors.some((e) => e.includes("catalog"))).toBe(true);
      expect(mr.errors.some((e) => e.includes("glossary"))).toBe(true);
      expect(mr.errors.some((e) => e.includes("whole") || e.includes("wiki tree"))).toBe(true);
      expect(mr.errors.some((e) => e.includes("manual counterparts"))).toBe(true);
      expect(mr.errors.some((e) => e.includes("reportFont"))).toBe(true);
      expect(mr.errors.some((e) => e.includes("style-guide"))).toBe(true);
    } finally {
      cleanup();
    }
  });
});
