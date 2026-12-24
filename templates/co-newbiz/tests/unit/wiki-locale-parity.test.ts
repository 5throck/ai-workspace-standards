// @version 2.0.0
/**
 * Wiki locale infrastructure parity (multilingual coverage design 2026-12-19
 * §9): every registry locale tree is projected under WIKI_BY_LOCALE with the
 * shared canonical ASCII ids and legacy Korean filename-slug aliases, the
 * backward-compatible exports mirror the master tree, fallback chains and
 * metadata work (en/ja trees present; legacy Korean slug falls back to ko),
 * locale-aware link rewriting / alert labels / default image label, and
 * locale-aware library manual link mapping.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultRewriteContext,
  getWikiFooter,
  getWikiIndex,
  getWikiPage,
  getWikiSidebarGroups,
  listWikiLocales,
  listWikiPages,
  renderWikiMarkdown,
  resolveProjectedSlug,
  resolveWikiImageFile,
  resolveWikiLocale,
  resolveWikiPage,
  rewriteWikiLinks,
  wikiHref,
  wikiLocaleChain,
} from "../../app/web-next/lib/wiki.ts";
import {
  WIKI_ALIASES,
  WIKI_BY_LOCALE,
  WIKI_CONTENT,
  WIKI_FOOTER,
  WIKI_IMAGE_FILES,
  WIKI_LIBRARY_LINKS,
  WIKI_LOCALES,
  WIKI_PAGES,
  WIKI_PAGE_INDEX,
  WIKI_SIDEBAR_GROUPS,
} from "../../app/web-next/lib/wiki.generated.ts";
import { buildLibraryLinks, pageIdentity } from "../../scripts/co-newbiz/sync-wiki-projection.ts";

const ROOT = join(import.meta.dirname, "../..");
const CANONICAL_S9 = "31-common-s9-dd";
const LEGACY_S9 = "31-공통-S9-실사";

describe("locale trees are projected with shared canonical ids", () => {
  test("registry locales with source trees are reported (ko, en, ja)", () => {
    expect(listWikiLocales()).toEqual(["ko", "en", "ja"]);
    expect(WIKI_LOCALES).toEqual(["ko", "en", "ja"]);
    expect(Object.keys(WIKI_BY_LOCALE)).toEqual(["ko", "en", "ja"]);
  });

  test("backward-compatible exports mirror WIKI_BY_LOCALE.ko", () => {
    const ko = WIKI_BY_LOCALE.ko;
    expect(WIKI_PAGES).toEqual(ko.pages);
    expect(WIKI_CONTENT).toEqual(ko.content);
    expect(WIKI_SIDEBAR_GROUPS).toEqual(ko.sidebarGroups);
    expect(WIKI_ALIASES).toEqual(ko.aliases);
    expect(WIKI_IMAGE_FILES).toEqual(ko.imageFiles);
    expect(WIKI_LIBRARY_LINKS).toEqual(ko.libraryLinks);
    expect(WIKI_PAGES.length).toBe(42);
    expect(WIKI_PAGES[0].slug).toBe("Home");
    expect(WIKI_PAGES[0].id).toBe("Home");
    expect(WIKI_PAGES.every((p) => p.lang === "ko" && p.id === p.slug)).toBe(true);
    expect(listWikiPages("ko").length).toBe(42);
    expect(getWikiSidebarGroups("ko").length).toBeGreaterThan(0);
    expect(getWikiFooter("ko")).toBe(WIKI_FOOTER);
    expect(getWikiFooter("en").length).toBeGreaterThan(0);
    expect(getWikiFooter("ja").length).toBeGreaterThan(0);
  });

  test("every locale tree carries the same 42 canonical page ids", () => {
    const ids = (locale: "ko" | "en" | "ja") => WIKI_BY_LOCALE[locale].pages.map((p) => p.id).sort();
    expect(ids("en")).toEqual(ids("ko"));
    expect(ids("ja")).toEqual(ids("ko"));
    expect(WIKI_PAGE_INDEX.Home.locales).toEqual(["ko", "en", "ja"]);
    expect(WIKI_PAGE_INDEX[CANONICAL_S9].slugs).toEqual({
      ko: CANONICAL_S9,
      en: CANONICAL_S9,
      ja: CANONICAL_S9,
    });
    for (const locale of ["en", "ja"] as const) {
      const pages = WIKI_BY_LOCALE[locale].pages;
      expect(pages.every((p) => p.lang === locale)).toBe(true);
      // en/ja files are named <id>.md, so no filename aliases are emitted there.
      expect(Object.keys(WIKI_BY_LOCALE[locale].aliases)).toEqual([]);
    }
  });

  test("ko legacy filename slugs are aliases of the canonical ids (URLs stay readable)", () => {
    expect(WIKI_ALIASES[LEGACY_S9]).toBe(CANONICAL_S9);
    expect(WIKI_ALIASES["01-시작하기"]).toBe("01-getting-started");
    expect(WIKI_ALIASES["91-따라하기-점검표-브라운필드"]).toBe("91-walkthrough-checklist-brownfield");
    expect(getWikiPage(LEGACY_S9)?.slug).toBe(CANONICAL_S9);
    expect(getWikiPage(CANONICAL_S9)?.slug).toBe(CANONICAL_S9);
    expect(resolveWikiImageFile("common-01-login.png")).toBe("common-01-login.png");
  });

  test("projected ko content is the translated-id keyed source body; legacy target rewrites to canonical", () => {
    const ctx = defaultRewriteContext("ko");
    expect(ctx.locale).toBe("ko");
    expect(rewriteWikiLinks("[실사](31-공통-S9-실사.md)", ctx)).toBe(`[실사](/wiki/${CANONICAL_S9})`);
    expect(rewriteWikiLinks("[실사](31-공통-S9-실사.md#m-a) [홈](Home.md)", ctx)).toBe(
      `[실사](/wiki/${CANONICAL_S9}#m-a) [홈](/wiki)`,
    );
    expect(rewriteWikiLinks("[Home](Home.md)", defaultRewriteContext("en"))).toBe("[Home](/wiki?locale=en)");
    expect(rewriteWikiLinks(`[DD](${CANONICAL_S9}.md)`, defaultRewriteContext("ja"))).toBe(
      `[DD](/wiki/${CANONICAL_S9}?locale=ja)`,
    );
  });
});

describe("locale resolution and fallback metadata", () => {
  test("registry chain order: ko, en → ko, ja → en → ko", () => {
    expect(wikiLocaleChain("ko")).toEqual(["ko"]);
    expect(wikiLocaleChain("en")).toEqual(["en", "ko"]);
    expect(wikiLocaleChain("ja")).toEqual(["ja", "en", "ko"]);
  });

  test("resolveWikiLocale serves the locale tree when present", () => {
    expect(resolveWikiLocale("ko").info).toEqual({ requested: "ko", served: "ko", isFallback: false });
    expect(resolveWikiLocale("en").info).toEqual({ requested: "en", served: "en", isFallback: false });
    expect(resolveWikiLocale("ja").info).toEqual({ requested: "ja", served: "ja", isFallback: false });
    expect(resolveWikiLocale("not-a-locale").info.requested).toBe("ko");
    expect(resolveWikiLocale("not-a-locale").info.served).toBe("ko");
  });

  test("index and page lookups serve localized content", () => {
    const indexEn = getWikiIndex("en");
    expect(indexEn.locale).toEqual({ requested: "en", served: "en", isFallback: false });
    expect(indexEn.pages.length).toBe(42);
    expect(indexEn.groups.length).toBeGreaterThan(0);
    const pageEn = resolveWikiPage("Home", "en");
    expect(pageEn?.page.slug).toBe("Home");
    expect(pageEn?.page.lang).toBe("en");
    expect(pageEn?.locale).toEqual({ requested: "en", served: "en", isFallback: false });
    const pageJa = resolveWikiPage(CANONICAL_S9, "ja");
    expect(pageJa?.page.slug).toBe(CANONICAL_S9);
    expect(pageJa?.page.lang).toBe("ja");
    expect(pageJa?.locale).toEqual({ requested: "ja", served: "ja", isFallback: false });
    expect(resolveWikiPage("99-없는-문서", "en")).toBeNull();
  });

  test("a legacy Korean slug requested in en/ja falls through to the ko alias and reports fallback", () => {
    const resolved = resolveWikiPage(LEGACY_S9, "ja");
    expect(resolved?.page.slug).toBe(CANONICAL_S9);
    expect(resolved?.aliasUsed).toBe(true);
    expect(resolved?.locale).toEqual({ requested: "ja", served: "ko", isFallback: true });
  });
});

describe("legacy filename-slug aliases and canonical ids", () => {
  test("pageIdentity supports shared ASCII id frontmatter with legacy alias", () => {
    expect(pageIdentity(LEGACY_S9, { id: CANONICAL_S9 })).toEqual({
      slug: CANONICAL_S9,
      fileSlug: LEGACY_S9,
      aliased: true,
    });
    expect(pageIdentity(CANONICAL_S9, { id: CANONICAL_S9 })).toEqual({
      slug: CANONICAL_S9,
      fileSlug: CANONICAL_S9,
      aliased: false,
    });
    expect(pageIdentity(LEGACY_S9, {})).toEqual({
      slug: LEGACY_S9,
      fileSlug: LEGACY_S9,
      aliased: false,
    });
  });

  test("resolveProjectedSlug resolves aliases, canonical keys, and rejects prototypes", () => {
    const projection = {
      content: { [CANONICAL_S9]: { slug: CANONICAL_S9 } },
      aliases: { [LEGACY_S9]: CANONICAL_S9 },
    };
    expect(resolveProjectedSlug(projection as never, LEGACY_S9)).toEqual({
      canonicalSlug: CANONICAL_S9,
      aliasUsed: true,
    });
    expect(resolveProjectedSlug(projection as never, CANONICAL_S9)).toEqual({
      canonicalSlug: CANONICAL_S9,
      aliasUsed: false,
    });
    expect(resolveProjectedSlug(projection as never, "__proto__")).toBeNull();
    expect(resolveProjectedSlug(projection as never, "constructor")).toBeNull();
  });
});

describe("locale-aware rendering and links", () => {
  test("non-default requested locale adds ?locale= to rewritten wiki and image links", () => {
    const ctx = defaultRewriteContext("en");
    expect(rewriteWikiLinks("[Home](Home.md)", ctx)).toBe("[Home](/wiki?locale=en)");
    expect(rewriteWikiLinks(`[S9](${CANONICAL_S9}.md#m-a)`, ctx)).toBe(`[S9](/wiki/${CANONICAL_S9}?locale=en#m-a)`);
    expect(rewriteWikiLinks("![Login](images/common-01-login.png)", ctx)).toBe(
      "![Login](/api/wiki/images/common-01-login.png?locale=en)",
    );
    expect(rewriteWikiLinks("![Login](images/common-01-login.png)", defaultRewriteContext("ja"))).toBe(
      "![Login](/api/wiki/images/common-01-login.png?locale=ja)",
    );
    expect(wikiHref(null, "en")).toBe("/wiki?locale=en");
    expect(wikiHref(CANONICAL_S9, "en")).toBe(`/wiki/${CANONICAL_S9}?locale=en`);
    expect(wikiHref("Home", "ko")).toBe("/wiki/Home");
  });

  test("alert labels follow the locale catalogs (ko/en/ja)", () => {
    expect(renderWikiMarkdown("> [!NOTE]\n> x\n", { locale: "ko" })).toContain(">노트<");
    expect(renderWikiMarkdown("> [!WARNING]\n> x\n", { locale: "ko" })).toContain(">주의<");
    expect(renderWikiMarkdown("> [!NOTE]\n> x\n", { locale: "en" })).toContain(">Note<");
    expect(renderWikiMarkdown("> [!WARNING]\n> x\n", { locale: "en" })).toContain(">Warning<");
    expect(renderWikiMarkdown("> [!NOTE]\n> x\n", { locale: "ja" })).toContain(">ノート<");
    expect(renderWikiMarkdown("> [!WARNING]\n> x\n", { locale: "ja" })).toContain(">警告<");
    const imgEn = renderWikiMarkdown("![Login](/x.png)", { locale: "en" });
    expect(imgEn).toContain('aria-label="Open full size: Login"');
    const imgKo = renderWikiMarkdown("![로그인](/x.png)", { locale: "ko" });
    expect(imgKo).toContain('aria-label="원본 크기로 열기: 로그인"');
  });

  test("locale manual links map ko targets to the locale counterpart and fall back to ko", () => {
    const docs = [
      { id: "man-admin-manual", file: "docs/manuals/admin-manual.md", lang: "en" },
      { id: "man-admin-manual_ko", file: "docs/manuals/admin-manual_ko.md", lang: "ko" },
      { id: "man-admin-manual_ja", file: "docs/manuals/admin-manual_ja.md", lang: "ja" },
      { id: "man-ops-manual_ko", file: "docs/manuals/ops-manual_ko.md", lang: "ko" },
    ];
    const target = ["../../manuals/admin-manual_ko.md", "../../manuals/ops-manual_ko.md"];
    expect(buildLibraryLinks(target, docs, "ko")).toEqual({
      "../../manuals/admin-manual_ko.md": "man-admin-manual_ko",
      "../../manuals/ops-manual_ko.md": "man-ops-manual_ko",
    });
    expect(buildLibraryLinks(target, docs, "en")).toEqual({
      "../../manuals/admin-manual_ko.md": "man-admin-manual",
      "../../manuals/ops-manual_ko.md": "man-ops-manual_ko",
    });
    expect(buildLibraryLinks(target, docs, "ja")).toEqual({
      "../../manuals/admin-manual_ko.md": "man-admin-manual_ja",
      "../../manuals/ops-manual_ko.md": "man-ops-manual_ko",
    });
    // The projected en/ja trees link to their own manual files and resolve to their locale doc ids.
    expect(WIKI_BY_LOCALE.en.libraryLinks["../../manuals/admin-manual.md"]).toMatch(/_en$|^man-admin-manual$/);
    expect(WIKI_BY_LOCALE.ja.libraryLinks["../../manuals/admin-manual_ja.md"]).toMatch(/_ja$/);
  });

  test("localized wiki pages with localized captures carry no pending-capture flag", () => {
    for (const locale of ["en", "ja"] as const) {
      for (const page of WIKI_BY_LOCALE[locale].pages) {
        expect(page.captures_pending, `${locale}/${page.slug}`).toBeUndefined();
      }
    }
  });

  test("wiki viewer sources no longer hardcode catalogText('ko') or docs/wiki/ko path text", () => {
    const lib = readFileSync(join(ROOT, "app/web-next/lib/wiki.ts"), "utf-8");
    const indexPage = readFileSync(join(ROOT, "app/web-next/app/wiki/page.tsx"), "utf-8");
    const detailPage = readFileSync(join(ROOT, "app/web-next/app/wiki/[slug]/page.tsx"), "utf-8");
    expect(lib).not.toContain('catalogText("ko"');
    expect(indexPage).not.toContain("docs/wiki/ko");
    expect(detailPage).not.toContain("docs/wiki/ko");
    expect(indexPage).toContain("useLocale()");
    expect(detailPage).toContain("useLocale()");
    expect(indexPage).toContain("fallbackNotice");
    expect(detailPage).toContain("fallbackNotice");
    expect(indexPage).toContain("capturePending");
    expect(detailPage).toContain("capturePending");
    expect(indexPage).toContain("home.captures_pending");
    expect(detailPage).toContain("page.captures_pending");
    expect(detailPage).toContain("staleBadge");
  });

  test("wiki catalog keys exist in every locale (fallback/draft/stale/capture pending)", () => {
    for (const locale of ["ko", "en", "ja"]) {
      const catalog = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales", `${locale}.json`), "utf-8")) as {
        pages: { wiki: Record<string, string> };
        components: { wiki: Record<string, unknown> };
      };
      for (const key of ["sourcePath", "orphanGroup", "fallbackNotice", "draftBadge", "staleBadge"]) {
        expect(typeof catalog.pages.wiki[key], `${locale} pages.wiki.${key}`).toBe("string");
        expect(catalog.pages.wiki[key].length).toBeGreaterThan(0);
      }
      expect(typeof catalog.components.wiki.capturePending, `${locale} components.wiki.capturePending`).toBe("string");
    }
  });
});
