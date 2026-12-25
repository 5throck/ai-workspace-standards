// wiki — 사용자 안내서 위키 뷰어의 서버·클라이언트 공용 라이브러리
// (2026-10-23 위키 인앱 뷰어 설계 D2/D3/D5). 데이터는 생성 정적 투영
// wiki.generated.ts(sync-wiki-projection.ts 산출물)에서만 나온다 — 클라이언트가
// 통제하는 slug·파일명은 키 집합 조회로만 해석되고 fs에 닿지 않는다(D3).
// 렌더 직전의 링크 재작성은 순수 함수(D5)이고 원본 마크다운은 절대 변형하지
// 않는다(GitHub 미러·레포 열람이 같은 원본을 본다).
import { Marked, type Tokens } from "marked";
import {
  WIKI_ALIASES,
  WIKI_BY_LOCALE,
  WIKI_CONTENT,
  WIKI_DEFAULT_LOCALE,
  WIKI_FOOTER,
  WIKI_IMAGE_FILES,
  WIKI_LIBRARY_LINKS,
  WIKI_LOCALES,
  WIKI_PAGES,
  WIKI_SIDEBAR_GROUPS,
} from "./wiki.generated.ts";
import { wikiHeadingSlug } from "./wiki-heading-slug.ts";
import { catalogText } from "./localization/prose.ts";
import { defaultLocale, defaultLocaleConfig, isLocale } from "../i18n/config.ts";

export interface WikiPageSummary {
  /** Canonical route slug (frontmatter `id` when present, else the filename slug). */
  slug: string;
  /** Shared canonical page id across locale trees. */
  id?: string;
  title: string;
  /** Numeric-prefix derived order. Home is index 0. */
  order: number;
  doc_type: string;
  stage?: string;
  tracks?: string[];
  personas?: string[];
  verified_on: string;
  /** Source locale of this page file (frontmatter `lang` or directory locale). */
  lang?: string;
  counterpart?: string;
  review_status?: string;
  source_verified_on?: string;
  verified_build?: string;
  translated_from_build?: string;
  translated_from_hash?: string;
  /** True when the master-locale counterpart changed after this translation was captured. */
  stale?: boolean;
  /** Master-locale verified_on date that triggered the stale badge. */
  stale_source_date?: string;
  translator?: string;
  scenario?: string;
  capture_ids?: string[];
  /** Non-master page references an image missing from its locale images/ tree (Korean fallback). */
  captures_pending?: boolean;
}

export interface WikiPageContent extends WikiPageSummary {
  /** frontmatter를 벗긴 본문(생성 때 한 번 벗긴다 — 렌더 시점에 하지 않는다). */
  body: string;
}

export interface WikiSidebarGroup {
  group: string;
  items: Array<{ slug: string; title: string }>;
}

export interface WikiLocaleProjection {
  pages: WikiPageSummary[];
  content: Record<string, WikiPageContent>;
  sidebarGroups: WikiSidebarGroup[];
  footer: string;
  imageFiles: string[];
  libraryLinks: Record<string, string | null>;
  /** Legacy filename slug → canonical slug aliases. */
  aliases: Record<string, string>;
}

export interface WikiLocaleInfo {
  requested: string;
  served: string;
  isFallback: boolean;
}

// ── 동적 세그먼트 해제(2026-10-23 결함 수정 — 이중 인코딩 슬러그) ─────────────

/**
 * 라우터·라우트 핸들러가 동적 세그먼트를 인코딩된 채 전달할 수 있다(실측:
 * Next가 %XX를 그대로 param에 싣는다). 한 번만 풀어 원값으로 정규화한다.
 * `%zz` 같은 malformed 시퀀스는 decodeURIComponent가 던지므로 원값을 그대로
 * 돌린다 — 핸들러·화면이 500이 아니라 키 집합 조회 실패(404)로 내려가게.
 */
export function decodePathSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// ── 키 집합 조회(D3 — never raw paths) ──────────────────────────────────────

function hasOwn(obj: object, key: string): boolean {
  return Object.hasOwn(obj, key);
}

/** Locale code chain tried for a request: requested → registry fallbacks (active) → default/master. */
export function wikiLocaleChain(requested: string): string[] {
  const code = isLocale(requested) ? requested : defaultLocale;
  const chain: string[] = [];
  const add = (candidate: string | undefined | null): void => {
    if (typeof candidate !== "string" || !isLocale(candidate) || chain.includes(candidate)) return;
    chain.push(candidate);
  };
  add(code);
  const entry = defaultLocaleConfig.getLocaleEntry(code);
  for (const fb of entry?.fallback ?? []) {
    if (defaultLocaleConfig.isActiveLocale(fb)) add(fb);
  }
  add(defaultLocaleConfig.defaultLocale);
  add(defaultLocaleConfig.masterLocale);
  return chain;
}

/** Resolve the requested locale to the first available projected locale tree. */
export function resolveWikiLocale(requested: string = defaultLocale): {
  info: WikiLocaleInfo;
  projection: WikiLocaleProjection;
} {
  const code = isLocale(requested) ? requested : defaultLocale;
  for (const candidate of wikiLocaleChain(code)) {
    if (hasOwn(WIKI_BY_LOCALE, candidate)) {
      const projection = WIKI_BY_LOCALE[candidate];
      if (projection)
        return { info: { requested: code, served: candidate, isFallback: candidate !== code }, projection };
    }
  }
  // The generator always emits the master tree; this is a typed fallback only.
  const projection: WikiLocaleProjection = {
    pages: WIKI_PAGES,
    content: WIKI_CONTENT,
    sidebarGroups: WIKI_SIDEBAR_GROUPS,
    footer: WIKI_FOOTER,
    imageFiles: WIKI_IMAGE_FILES,
    libraryLinks: WIKI_LIBRARY_LINKS,
    aliases: WIKI_ALIASES,
  };
  const served = WIKI_DEFAULT_LOCALE || defaultLocaleConfig.masterLocale;
  return { info: { requested: code, served, isFallback: served !== code }, projection };
}

/** Locale trees available in the generated projection, registry order. */
export function listWikiLocales(): string[] {
  return [...WIKI_LOCALES];
}

/** Resolve a slug against a projection's canonical keys and legacy aliases. */
export function resolveProjectedSlug(
  projection: Pick<WikiLocaleProjection, "content" | "aliases">,
  slug: string,
): { canonicalSlug: string; aliasUsed: boolean } | null {
  if (hasOwn(projection.content, slug)) return { canonicalSlug: slug, aliasUsed: false };
  if (hasOwn(projection.aliases, slug)) {
    const canonical = projection.aliases[slug];
    if (hasOwn(projection.content, canonical)) return { canonicalSlug: canonical, aliasUsed: true };
  }
  return null;
}

export interface WikiIndexData {
  pages: WikiPageSummary[];
  groups: WikiSidebarGroup[];
  footer: string;
  locale: WikiLocaleInfo;
}

/** Index payload for a locale with fallback metadata. */
export function getWikiIndex(locale: string = defaultLocale): WikiIndexData {
  const { info, projection } = resolveWikiLocale(locale);
  return { pages: projection.pages, groups: projection.sidebarGroups, footer: projection.footer, locale: info };
}

export function listWikiPages(locale: string = defaultLocale): WikiPageSummary[] {
  return resolveWikiLocale(locale).projection.pages;
}

export interface WikiResolvedPage {
  page: WikiPageContent;
  locale: WikiLocaleInfo;
  canonicalSlug: string;
  aliasUsed: boolean;
}

/**
 * Resolve a page slug for a requested locale: alias → canonical within each
 * locale tree, walking the registry fallback chain when the locale tree or page
 * is missing. Returns null when no locale chain tree has the page (404).
 */
export function resolveWikiPage(slug: string, requested: string = defaultLocale): WikiResolvedPage | null {
  const code = isLocale(requested) ? requested : defaultLocale;
  for (const candidate of wikiLocaleChain(code)) {
    if (!hasOwn(WIKI_BY_LOCALE, candidate)) continue;
    const projection = WIKI_BY_LOCALE[candidate];
    if (!projection) continue;
    const match = resolveProjectedSlug(projection, slug);
    if (!match) continue;
    const page = projection.content[match.canonicalSlug];
    if (!page) continue;
    return {
      page,
      locale: { requested: code, served: candidate, isFallback: candidate !== code },
      canonicalSlug: match.canonicalSlug,
      aliasUsed: match.aliasUsed,
    };
  }
  return null;
}

export function getWikiPage(slug: string, locale: string = defaultLocale): WikiPageContent | null {
  return resolveWikiPage(slug, locale)?.page ?? null;
}

export function getWikiSidebarGroups(locale: string = defaultLocale): WikiSidebarGroup[] {
  return resolveWikiLocale(locale).projection.sidebarGroups;
}

export function getWikiFooter(locale: string = defaultLocale): string {
  return resolveWikiLocale(locale).projection.footer;
}

/** Build a /wiki route href that preserves an explicit non-default locale. */
export function wikiHref(slug: string | null | undefined, locale: string = defaultLocale): string {
  const path = slug ? `/wiki/${slug}` : "/wiki";
  const query = locale && locale !== defaultLocale ? `?locale=${encodeURIComponent(locale)}` : "";
  return `${path}${query}`;
}

/** Shared image allowlist (union across locale trees). */
export function isWikiImageFile(file: string): boolean {
  return WIKI_IMAGE_FILES.includes(file);
}

/**
 * /api/wiki/images/[file] resolution (D4): path.basename normalization then
 * allowlist lookup. Unknown names (including ../ traversal) return null → 404.
 */
export function resolveWikiImageFile(file: string): string | null {
  const base = file.split(/[\\/]/).pop() ?? "";
  return isWikiImageFile(base) ? base : null;
}

/** Out-of-folder manual link target (e.g. ../../manuals/admin-manual_ko.md) → library doc id. */
export function getWikiLibraryLink(target: string, locale: string = defaultLocale): string | null | undefined {
  const links = resolveWikiLocale(locale).projection.libraryLinks;
  return hasOwn(links, target) ? links[target] : undefined;
}

// ── 링크 재작성(D5 — 렌더 직전, 순수 함수) ───────────────────────────────────

export interface WikiRewriteContext {
  slugs: ReadonlySet<string>;
  imageFiles: ReadonlySet<string>;
  libraryLinks: Readonly<Record<string, string | null>>;
  /** Legacy filename slug → canonical slug aliases (projection). */
  aliases?: Readonly<Record<string, string>>;
  /** Requested locale carried on rewritten /wiki links when non-default. */
  locale?: string;
}

export function defaultRewriteContext(locale: string = defaultLocale): WikiRewriteContext {
  const { info, projection } = resolveWikiLocale(locale);
  return {
    slugs: new Set([...projection.pages.map((p) => p.slug), ...Object.keys(projection.aliases)]),
    imageFiles: new Set(projection.imageFiles),
    libraryLinks: projection.libraryLinks,
    aliases: projection.aliases,
    locale: info.requested,
  };
}

const LINK_RE = /(!?)\[([^\]\n]*)\]\(([^()\s]*)(?:\s+"[^"]*")?\)/g;

/**
 * Link rewriting rules (design D5):
 *  1. In-folder `X.md` → `/wiki/X` (alias targets resolve to the canonical slug);
 *     unknown targets are left as-is (broken beats silent).
 *  2. `Home.md` → `/wiki`.
 *  3. `images/x.png` → `/api/wiki/images/x.png` (non-default locale adds ?locale=) — unknown files stay as-is.
 *  4. Out-of-folder `../../manuals/*.md` → `/library?doc=<id>`; null demotes to plain text.
 *  5. Hashes are preserved; a non-default locale adds `?locale=<locale>`.
 */
export function rewriteWikiLinks(markdown: string, ctx: WikiRewriteContext = defaultRewriteContext()): string {
  const query = ctx.locale && ctx.locale !== defaultLocale ? `?locale=${encodeURIComponent(ctx.locale)}` : "";
  return markdown.replace(LINK_RE, (whole, bang: string, text: string, target: string) => {
    if (target === "" || target.startsWith("#") || target.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(target))
      return whole;
    const hash = target.indexOf("#");
    const path = hash >= 0 ? target.slice(0, hash) : target;
    const suffix = hash >= 0 ? target.slice(hash) : "";
    if (path.startsWith("images/")) {
      const file = path.slice("images/".length);
      return ctx.imageFiles.has(file) ? `${bang}[${text}](/api/wiki/images/${file}${query})` : whole;
    }
    if (path.startsWith("../")) {
      if (!(path in ctx.libraryLinks)) return whole;
      const docId = ctx.libraryLinks[path];
      if (docId === null) return `${bang}${text}`; // plain-text demotion
      return `${bang}[${text}](/library?doc=${encodeURIComponent(docId)}${suffix})`;
    }
    const md = path.match(/^(.*)\.md$/);
    const base = (md ? md[1] : path).replace(/^\.\//, "");
    if (!md && !ctx.slugs.has(base)) return whole;
    if (!ctx.slugs.has(base)) return whole;
    const canonical = ctx.aliases?.[base] ?? base;
    if (canonical === "Home") return `${bang}[${text}](/wiki${query}${suffix})`;
    if (ctx.slugs.has(canonical)) return `${bang}[${text}](/wiki/${canonical}${query}${suffix})`;
    return whole;
  });
}

// ── Render (marked add-ons: heading ids, GitHub alert callouts) ─────────────────

// Global marked singleton is never mutated — /library shares the process instance.
function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const ALERT_KINDS = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"] as const;

function alertLabelsFor(locale: string): Record<string, string> {
  return Object.fromEntries(ALERT_KINDS.map((k) => [k, catalogText(locale, `components.wiki.alertLabel.${k}`)]));
}

/** Default full-size label from locale catalogs (no hardcoded Korean string). */
function defaultFullSizeLabel(locale: string, alt: string): string {
  return alt
    ? catalogText(locale, "pages.wiki.openFullSize", { alt })
    : catalogText(locale, "pages.wiki.openFullSizeNoAlt");
}

export interface WikiRenderOptions {
  /** Image link accessible name — callers may pass a next-intl translator result. */
  fullSizeLabel?: (alt: string) => string;
  /** Locale for alert labels and default labels (registry fallback chain). */
  locale?: string;
}

// Image → new-tab full-size link (works without JS, keyboard accessible).
function imageLink(token: Tokens.Image, label: (alt: string) => string): string {
  const alt = token.text ?? "";
  const src = escapeAttr(token.href);
  const title = token.title ? ` title="${escapeAttr(token.title)}"` : "";
  return `<a class="doc-figure-link" href="${src}" target="_blank" rel="noopener" aria-label="${escapeAttr(label(alt))}"><img src="${src}" alt="${escapeAttr(alt)}"${title} loading="lazy"></a>`;
}

function createWikiMarked(opts: WikiRenderOptions = {}): Marked {
  const locale = opts.locale && isLocale(opts.locale) ? opts.locale : defaultLocale;
  const label = opts.fullSizeLabel ?? ((alt: string) => defaultFullSizeLabel(locale, alt));
  const alertLabels = alertLabelsFor(locale);
  const instance = new Marked();
  // Per-document duplicate slug counter — same rule as the generator validation.
  const seen = new Map<string, number>();
  instance.use({
    gfm: true,
    tokenizer: {
      // Disable the GFM strikethrough tokenizer: marked's del tokenizer treats a
      // single `~` as a delimiter and breaks ranges like `S1~S4`.
      del(): undefined {
        return undefined;
      },
    },
    hooks: {
      preprocess(markdown: string): string {
        return markdown.replace(/^(> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][^\n]*\n)(?=>)/gm, "$1>\n");
      },
    },
    renderer: {
      heading({ tokens, depth, text }: Tokens.Heading): string {
        const base = wikiHeadingSlug(text);
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        const id = n === 0 ? base : `${base}-${n}`;
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      image(token: Tokens.Image): string {
        return imageLink(token, label);
      },
      paragraph(token: Tokens.Paragraph): string {
        const parts = token.tokens.filter((tk) => !(tk.type === "text" && tk.raw.trim() === ""));
        if (parts.length === 1 && parts[0].type === "image") {
          const img = parts[0] as Tokens.Image;
          const caption = img.text ? `<figcaption>${escapeAttr(img.text)}</figcaption>` : "";
          return `<figure class="doc-figure">${imageLink(img, label)}${caption}</figure>\n`;
        }
        return `<p>${this.parser.parseInline(token.tokens)}</p>\n`;
      },
      blockquote({ tokens }: Tokens.Blockquote): string {
        const first = tokens[0];
        const m =
          first?.type === "paragraph" ? first.raw.trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/) : null;
        if (m) {
          const body = this.parser.parse(tokens.slice(1));
          return `<div class="wiki-callout wiki-callout-${m[1].toLowerCase()}"><p class="wiki-callout-label">${alertLabels[m[1]]}</p>${body}</div>\n`;
        }
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`;
      },
    },
  });
  return instance;
}

/** Render wiki markdown (links already rewritten) to HTML. Trust model matches /library. */
export function renderWikiMarkdown(body: string, opts: WikiRenderOptions = {}): string {
  return createWikiMarked(opts).parse(body, { async: false }) as string;
}
