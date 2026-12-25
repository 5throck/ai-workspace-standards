// @version 1.0.0
/**
 * Training wiki viewer static contract: read-only client viewer, API-only
 * content path, locale switcher + back link, no hardcoded Hangul UI strings,
 * and catalog parity for the new pages.wiki.training chrome in ko/en.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const ROOT = join(import.meta.dirname, "../..");
const VIEWER = readFileSync(join(ROOT, "app/web-next/app/wiki/training/[locale]/[...slug]/page.tsx"), "utf-8");
const INDEX = readFileSync(join(ROOT, "app/web-next/app/wiki/training/page.tsx"), "utf-8");
const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

type Catalog = Record<string, unknown>;
function at(catalog: Catalog, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (acc, part) => (acc !== null && typeof acc === "object" ? (acc as Catalog)[part] : undefined),
      catalog,
    );
}
function leafPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (node && typeof node === "object") {
    return Object.entries(node as Catalog).flatMap(([k, v]) => leafPaths(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

describe("training wiki viewer page", () => {
  test("exists, is a client viewer and renders with shared safe renderer and i18n", () => {
    expect(existsSync(join(ROOT, "app/web-next/app/wiki/training/[locale]/[...slug]/page.tsx"))).toBe(true);
    expect(VIEWER.startsWith('"use client";')).toBe(true);
    expect(VIEWER).toContain('from "next/link"');
    expect(VIEWER).toContain('from "next/navigation"');
    expect(VIEWER).toContain('from "next-intl"');
    expect(VIEWER).toContain('useTranslations("pages.wiki")');
    expect(VIEWER).toContain("renderWikiMarkdown");
    expect(VIEWER).toContain(`/api/wiki/training/\${encodeURIComponent(locale)}/\${slugPath}`);
    expect(VIEWER).toContain("trainingDocLocaleLinks(slug)");
    expect(VIEWER).toContain('href="/wiki"');
    expect(VIEWER).toContain("err.status === 404");
    expect(VIEWER).not.toContain("node:fs");
    expect(VIEWER).not.toMatch(HANGUL);
  });

  test("/wiki/training redirects to the Korean master readme", () => {
    expect(INDEX).toContain('redirect("/wiki/training/ko/readme")');
  });

  test("viewer chrome catalog keys exist in both ko and en with mirrored structure", () => {
    const koKeys = leafPaths(at(ko as Catalog, "pages.wiki.training"), "pages.wiki.training").sort();
    const enKeys = leafPaths(at(en as Catalog, "pages.wiki.training"), "pages.wiki.training").sort();
    expect(koKeys.length).toBeGreaterThanOrEqual(9);
    expect(enKeys).toEqual(koKeys);
    for (const key of koKeys) {
      expect(typeof at(ko as Catalog, key), `ko missing ${key}`).toBe("string");
      expect((at(ko as Catalog, key) as string).length).toBeGreaterThan(0);
      expect(typeof at(en as Catalog, key), `en missing ${key}`).toBe("string");
      expect((at(en as Catalog, key) as string).length).toBeGreaterThan(0);
    }
    // Admin docs-note link labels added alongside the viewer.
    for (const key of ["admin.training.docsSetupLink", "admin.training.docsGuidelinesLink"]) {
      for (const [locale, catalog] of [
        ["ko", ko as Catalog],
        ["en", en as Catalog],
      ] as const) {
        expect(typeof at(catalog, key), `${locale} ${key}`).toBe("string");
      }
    }
  });
});
