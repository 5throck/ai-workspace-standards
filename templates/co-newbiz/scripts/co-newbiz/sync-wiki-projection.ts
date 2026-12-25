#!/usr/bin/env bun
/**
 * @version 2.3.0
 */
// v2.2.0 (2026-12-21): localized capture availability — a non-master page
// carries `captures_pending: true` when it references an image absent from its
// own locale images/ directory (the viewer then shows the capture-pending notice).
// sync-wiki-projection.ts — full regeneration generator for the user-guide wiki
// locale source trees under docs/wiki/<locale>/ (multilingual coverage design
// 2026-12-19 §9). Locales come from app/web-next/i18n/locales.json: every
// non-retired registry locale whose docs/wiki/<locale>/ directory exists is
// projected into app/web-next/lib/wiki.generated.ts; absent optional locale
// trees are reported and fall back at runtime to the registry fallback chain.
//
// The generator is data-driven: no hardcoded `ko` locale directory. Each tree
// is validated independently (internal .md links, images against the shared
// image allowlist, anchors against the renderer's heading slugs, H1 contract,
// sidebar/footer parsing, frontmatter `id`/`lang`/`counterpart` coherence).
// Shared canonical ASCII `id` frontmatter is supported for all trees: a page
// whose filename slug differs from `id` is indexed by `id` and the old slug is
// emitted as a legacy alias. Existing ko pages without `id` keep their current
// slugs and URLs unchanged.
//
// Out-of-folder manual links (../../manuals/*.md) resolve against
// app/web-next/lib/library.generated.ts LIBRARY_DOCS file paths to a
// /library?doc=<id> mapping per locale (en maps to the English manual, ja to
// the Japanese counterpart, falling back to the Korean manual).
//
// Usage:
//   bun scripts/co-newbiz/sync-wiki-projection.ts           # regenerate the projection
//   bun scripts/co-newbiz/sync-wiki-projection.ts --check   # exit 1 if it is stale
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as yaml from "js-yaml";
import { wikiHeadingSlugs } from "../../app/web-next/lib/wiki-heading-slug.ts";
import { TRAINING_TOKENS } from "../../app/web-next/lib/training/tokens.ts";
import type { WikiPageContent, WikiPageSummary, WikiSidebarGroup } from "../../app/web-next/lib/wiki.ts";

const ROOT = join(import.meta.dir, "..", "..");
const WIKI_ROOT = join(ROOT, "docs", "wiki");
const REGISTRY_PATH = join(ROOT, "app", "web-next", "i18n", "locales.json");
const LOCALES_DIR = join(ROOT, "app", "web-next", "locales");
const OUT = join(ROOT, "app", "web-next", "lib", "wiki.generated.ts");
const CHECK = process.argv.includes("--check");

// ── Pure helpers (unit-tested — tests/unit/wiki-projection-sync.test.ts) ──

export interface WikiFrontmatter {
  attrs: Record<string, unknown>;
  body: string;
}

/** Strip the leading `--- ... ---` frontmatter with js-yaml (JSON_SCHEMA keeps dates as strings). */
export function parseFrontmatter(raw: string): WikiFrontmatter {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return { attrs: {}, body: normalized };
  const end = normalized.indexOf("\n---", 4);
  if (end < 0) return { attrs: {}, body: normalized };
  const head = normalized.slice(4, end);
  const body = normalized.slice(normalized.indexOf("\n", end + 1) + 1).replace(/^\n+/, "");
  const attrs = (yaml.load(head, { schema: yaml.JSON_SCHEMA }) ?? {}) as Record<string, unknown>;
  return { attrs, body };
}

function headField(field: unknown): string | undefined {
  const v = typeof field === "string" ? field.trim() : undefined;
  return v === "" ? undefined : v;
}

/** Numeric prefix slug (e.g. `31-공통-S9-실사`) → order. Home is index 0. */
export function pageOrder(slug: string): number {
  if (slug === "Home") return 0;
  const m = slug.match(/^(\d+)/);
  return m ? Number.parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

export interface PageIdentity {
  /** Canonical route slug: frontmatter `id` when present, else the filename slug. */
  slug: string;
  /** Legacy filename slug (always kept as an alias when it differs from `slug`). */
  fileSlug: string;
  /** True when frontmatter `id` differs from the filename slug. */
  aliased: boolean;
}

/** Resolve a page's canonical identity from its filename slug and frontmatter. */
export function pageIdentity(fileSlug: string, attrs: Record<string, unknown>): PageIdentity {
  const id = headField(attrs.id);
  if (id === undefined) return { slug: fileSlug, fileSlug, aliased: false };
  return { slug: id, fileSlug, aliased: id !== fileSlug };
}

export interface MasterWikiDriftSource {
  body: string;
  verified_on?: string;
  verified_build?: string;
}

export interface TranslatedWikiDriftMeta {
  translatedFromHash?: string;
  sourceVerifiedOn?: string;
  translatedFromBuild?: string;
}

/** Reasons a translated wiki page is stale against its current master page. */
export function translationDriftReasons(translated: TranslatedWikiDriftMeta, master: MasterWikiDriftSource): string[] {
  const reasons: string[] = [];
  if (translated.translatedFromHash) {
    const currentHash = createHash("sha256").update(master.body).digest("hex");
    if (translated.translatedFromHash !== currentHash) reasons.push("source body hash changed");
  }
  if (translated.sourceVerifiedOn && master.verified_on && translated.sourceVerifiedOn !== master.verified_on) {
    reasons.push(`source verified_on changed (${translated.sourceVerifiedOn} -> ${master.verified_on})`);
  }
  if (
    translated.translatedFromBuild &&
    master.verified_build &&
    translated.translatedFromBuild !== master.verified_build
  ) {
    reasons.push(`source verified_build changed (${translated.translatedFromBuild} -> ${master.verified_build})`);
  }
  return reasons;
}

/** Resolve a counterpart id (canonical id or legacy alias) in the master projection. */
export function resolveMasterWikiPageId(
  counterpart: string,
  master: { content: Record<string, unknown>; aliases: Record<string, string> },
): string | null {
  if (Object.hasOwn(master.content, counterpart)) return counterpart;
  const alias = Object.hasOwn(master.aliases, counterpart) ? master.aliases[counterpart] : undefined;
  if (alias && Object.hasOwn(master.content, alias)) return alias;
  return null;
}

export interface SidebarParseResult {
  groups: WikiSidebarGroup[];
  /** Projected pages (canonical slugs) absent from every sidebar group; generator appends an orphan group. */
  orphans: string[];
  /** Violations (empty = pass). */
  errors: string[];
}

/**
 * Parse _Sidebar.md: bold lines are groups, list items `- [label](target.md)` are pages.
 * A bold line that is itself a single link (home chrome) is skipped. `resolveSlug`
 * maps a raw link target (e.g. a legacy filename slug) to its canonical page slug.
 */
export function parseSidebarGroups(
  sidebar: string,
  pageSlugs: ReadonlySet<string>,
  resolveSlug: (slug: string) => string = (slug) => slug,
): SidebarParseResult {
  const groups: WikiSidebarGroup[] = [];
  const referenced = new Set<string>();
  const errors: string[] = [];
  let current: WikiSidebarGroup | null = null;

  for (const [idx, line0] of sidebar.replace(/\r\n/g, "\n").split("\n").entries()) {
    const line = line0.trim();
    if (line === "") continue;
    const bold = line.match(/^\*\*(.+)\*\*$/);
    if (bold) {
      if (/^\[[^\]]*\]\([^)]+\)$/.test(bold[1])) continue;
      current = { group: bold[1], items: [] };
      groups.push(current);
      continue;
    }
    const item = line.match(/^-\s+\[([^\]]*)\]\(([^)]+)\)$/);
    if (item) {
      const rawSlug = item[2].replace(/\.md$/, "");
      const slug = resolveSlug(rawSlug);
      if (!pageSlugs.has(slug)) {
        errors.push(`_Sidebar.md:${idx + 1} — sidebar link is not a projected page: ${item[2]}`);
        continue;
      }
      referenced.add(slug);
      current?.items.push({ slug, title: item[1] });
    }
  }
  // Home is special-cased as the index (/wiki) and is not an orphan without a group entry.
  const orphans = [...pageSlugs].filter((s) => s !== "Home" && !referenced.has(s)).sort();
  return { groups, orphans, errors };
}

/**
 * Collect heading texts top-to-bottom. Lines inside fenced code blocks are skipped
 * (parity with marked's CommonMark fence handling).
 */
export function extractHeadings(body: string): string[] {
  const out: string[] = [];
  let fence: { char: string; len: number } | null = null;
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const fenceMark = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMark) {
      const char = fenceMark[1][0];
      if (fence === null) fence = { char, len: fenceMark[1].length };
      else if (fence.char === char && fenceMark[1].length >= fence.len) fence = null;
      continue;
    }
    if (fence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) out.push(m[2]);
  }
  return out;
}

const LINK_RE = /(!?)\[([^\]\n]*)\]\(([^()\s]*)(?:\s+"[^"]*")?\)/g;

export interface PageLinkReport {
  internalMd: string[];
  outsideMd: string[];
  images: string[];
  anchors: Array<{ anchor: string; line: number }>;
  crossAnchors: Array<{ target: string; anchor: string; line: number }>;
}

/** Classify every inline link/image target in a page body. */
export function classifyPageLinks(body: string): PageLinkReport {
  const report: PageLinkReport = { internalMd: [], outsideMd: [], images: [], anchors: [], crossAnchors: [] };
  for (const [idx, line] of body.replace(/\r\n/g, "\n").split("\n").entries()) {
    for (const m of line.matchAll(LINK_RE)) {
      const target = m[3];
      if (target === "") continue;
      if (target.startsWith("#")) {
        report.anchors.push({ anchor: target.slice(1), line: idx + 1 });
        continue;
      }
      const hash = target.indexOf("#");
      const path = hash >= 0 ? target.slice(0, hash) : target;
      const anchor = hash >= 0 ? target.slice(hash + 1) : null;
      if (path.startsWith("../")) {
        if (anchor) report.crossAnchors.push({ target: path, anchor, line: idx + 1 });
        else if (!report.outsideMd.includes(path)) report.outsideMd.push(path);
        continue;
      }
      if (path.startsWith("images/")) {
        report.images.push(path.slice("images/".length));
        continue;
      }
      // Absolute app routes and training-token links are resolved at read time
      // (the wiki API resolves training tokens against the active run).
      if (path.startsWith("/") || path.startsWith("training-token:")) continue;
      const normalized = path.replace(/^\.\//, "").replace(/\.md$/, "");
      if (anchor) report.crossAnchors.push({ target: normalized, anchor, line: idx + 1 });
      else report.internalMd.push(normalized);
    }
  }
  return report;
}

export interface VerifyContext {
  slugs: ReadonlySet<string>;
  imageFiles: ReadonlySet<string>;
  headingSlugs: ReadonlyMap<string, string[]>;
  /** Source locale tree label for error messages (defaults to "ko"). */
  locale?: string;
}

/** Built-in generator validation — violation messages (empty = pass). */
export function verifyPageBody(slug: string, body: string, ctx: VerifyContext): string[] {
  const locale = ctx.locale ?? "ko";
  const errors: string[] = [];
  const report = classifyPageLinks(body);
  for (const match of body.matchAll(/training-token:\{([A-Za-z0-9_]+)\}/g)) {
    if (!Object.hasOwn(TRAINING_TOKENS, match[1])) {
      errors.push(`docs/wiki/${locale}/${slug}.md — unknown training token '{${match[1]}}'`);
    }
  }
  for (const target of report.internalMd) {
    if (!ctx.slugs.has(target))
      errors.push(`docs/wiki/${locale}/${slug}.md — in-folder link is not a projected page: ${target}.md`);
  }
  for (const file of report.images) {
    if (!ctx.imageFiles.has(file))
      errors.push(`docs/wiki/${locale}/${slug}.md — image reference is not in the allowlist: images/${file}`);
  }
  const own = ctx.headingSlugs.get(slug) ?? [];
  for (const { anchor, line } of report.anchors) {
    if (!own.includes(anchor)) {
      errors.push(
        `docs/wiki/${locale}/${slug}.md:${line} — in-page anchor #${anchor} is not a heading slug of this page; 렌더러가 아니라 원본 링크를 고치세요 (heading slugs: ${own.join(", ") || "none"})`,
      );
    }
  }
  for (const { target, anchor, line } of report.crossAnchors) {
    const targetSlugs = ctx.headingSlugs.get(target) ?? [];
    if (targetSlugs.length > 0 && !targetSlugs.includes(anchor)) {
      errors.push(
        `docs/wiki/${locale}/${slug}.md:${line} — cross-page anchor ${target}.md#${anchor} is not a heading slug of the target page`,
      );
    }
  }
  return errors;
}

/**
 * Resolve out-of-folder manual link targets to library.generated.ts LIBRARY_DOCS
 * ids. When a non-master locale tree links to the master manual (`*_ko.md`), map
 * to that locale's counterpart (`*_<locale>.md`, or the unprefixed English manual)
 * and fall back to the master manual when no counterpart exists.
 */
export function buildLibraryLinks(
  outsideTargets: string[],
  libraryDocs: ReadonlyArray<{ id: string; file: string; lang?: string }>,
  locale = "ko",
  masterLocale = "ko",
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const findDoc = (file: string) => libraryDocs.find((d) => d.file === file);
  const resolveRepoPath = (target: string): string => {
    const segs = `docs/wiki/${locale}/${target}`.split("/");
    const stack: string[] = [];
    for (const seg of segs) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") stack.pop();
      else stack.push(seg);
    }
    return stack.join("/");
  };
  for (const target of [...outsideTargets].sort()) {
    const resolved = resolveRepoPath(target);
    const direct = findDoc(resolved);
    if (!direct) {
      out[target] = null;
      continue;
    }
    if (locale === masterLocale || !resolved.endsWith(`_${masterLocale}.md`)) {
      out[target] = direct.id;
      continue;
    }
    const stem = resolved.slice(0, -`_${masterLocale}.md`.length);
    const candidates = [`${stem}_${locale}.md`, `${stem}.md`];
    let mapped: { id: string; lang?: string } | undefined;
    for (const candidate of candidates) {
      const doc = findDoc(candidate);
      if (doc && (doc.lang === undefined || doc.lang === locale)) {
        mapped = doc;
        break;
      }
    }
    out[target] = (mapped ?? direct).id;
  }
  return out;
}

/** Resolve a dotted catalog key along a locale fallback chain (ko/en/ja JSON files). */
function resolveCatalogMessage(key: string, chain: readonly string[]): string | undefined {
  for (const code of chain) {
    const file = join(LOCALES_DIR, `${code}.json`);
    if (!existsSync(file)) continue;
    try {
      const catalog = JSON.parse(readFileSync(file, "utf-8")) as Record<string, unknown>;
      let cur: unknown = catalog;
      let ok = true;
      for (const seg of key.split(".")) {
        if (cur !== null && typeof cur === "object" && Object.hasOwn(cur, seg)) {
          cur = (cur as Record<string, unknown>)[seg];
        } else {
          ok = false;
          break;
        }
      }
      if (ok && typeof cur === "string") return cur;
    } catch {
      // malformed catalog — fall through to the next chain entry
    }
  }
  return undefined;
}

interface RegistryEntry {
  code: string;
  status?: string;
  fallback?: string[];
}

interface RegistryFile {
  defaultLocale?: string;
  masterLocale?: string;
  locales: RegistryEntry[];
}

function localeChain(requested: string, registry: RegistryFile): string[] {
  const entries = registry.locales.filter((entry) => entry.status !== "retired");
  const byCode = new Map(entries.map((entry) => [entry.code, entry]));
  const active = new Set(entries.filter((entry) => entry.status === "active").map((entry) => entry.code));
  const chain: string[] = [];
  const add = (code: string | undefined): void => {
    if (typeof code !== "string" || !byCode.has(code) || chain.includes(code)) return;
    chain.push(code);
  };
  add(requested);
  for (const fb of byCode.get(requested)?.fallback ?? []) {
    if (active.has(fb)) add(fb);
  }
  add(registry.defaultLocale);
  add(registry.masterLocale);
  for (const entry of entries) add(entry.code);
  return chain;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function buildProjection(): Promise<string> {
  const mod = await import(join(ROOT, "app", "web-next", "lib", "library.generated.ts"));
  const LIBRARY_DOCS: Array<{ id: string; file: string; lang?: string }> = mod.LIBRARY_DOCS;

  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf-8")) as RegistryFile;
  const masterLocale = registry.masterLocale ?? "ko";
  const defaultLocale = registry.defaultLocale ?? masterLocale;
  const registryCodes = registry.locales.filter((entry) => entry.status !== "retired").map((entry) => entry.code);

  const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();
  const treeDir = (locale: string): string => join(WIKI_ROOT, locale);
  const availableLocales = registryCodes.filter((code) => isDir(treeDir(code)));
  if (!availableLocales.includes(masterLocale)) {
    throw new Error(`docs/wiki/${masterLocale}/ — master locale source tree is missing`);
  }
  for (const code of registryCodes) {
    if (!availableLocales.includes(code)) {
      console.warn(
        `[sync-wiki-projection] no source tree for locale "${code}" (docs/wiki/${code}/ absent) — runtime falls back`,
      );
    }
  }

  // Image allowlist: union of every locale tree's images/ directory; each
  // locale's own capture set decides whether localized screens are available.
  const localeImages = new Map<string, Set<string>>();
  const imageSet = new Set<string>();
  for (const locale of availableLocales) {
    const dir = join(treeDir(locale), "images");
    const own = new Set<string>();
    if (isDir(dir)) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".png")) continue;
        own.add(file);
        imageSet.add(file);
      }
    }
    localeImages.set(locale, own);
  }
  const imageFiles = [...imageSet].sort();
  const sharedImages = new Set(imageFiles);

  interface BuiltLocale {
    pages: WikiPageSummary[];
    content: Record<string, WikiPageContent>;
    sidebarGroups: WikiSidebarGroup[];
    footer: string;
    libraryLinks: Record<string, string | null>;
    aliases: Record<string, string>;
    headingSlugs: Map<string, string[]>;
  }

  const built = new Map<string, BuiltLocale>();
  const errors: string[] = [];

  for (const locale of availableLocales) {
    const wikiDir = treeDir(locale);
    const pageFiles = readdirSync(wikiDir)
      .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
      .sort();

    interface Page {
      summary: WikiPageSummary;
      body: string;
    }
    const pages: Page[] = [];
    const headings = new Map<string, string[]>();
    const aliases: Record<string, string> = {};
    const canonicalSet = new Set<string>();
    const acceptedSlugs = new Set<string>();

    for (const file of pageFiles) {
      const raw = readFileSync(join(wikiDir, file), "utf-8");
      let parsed: WikiFrontmatter;
      try {
        parsed = parseFrontmatter(raw);
      } catch (error) {
        errors.push(
          `docs/wiki/${locale}/${file} — invalid frontmatter YAML: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
      const { attrs, body } = parsed;
      const fileSlug = file.replace(/\.md$/, "");
      const identity = pageIdentity(fileSlug, attrs);
      if (headField(attrs.id) !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(identity.slug)) {
        errors.push(
          `docs/wiki/${locale}/${file} — frontmatter id "${identity.slug}" must be a shared ASCII slug ([A-Za-z0-9._-], starting alphanumeric)`,
        );
        continue;
      }
      if (canonicalSet.has(identity.slug)) {
        errors.push(`docs/wiki/${locale}/${file} — duplicate page id/slug "${identity.slug}" within the locale tree`);
        continue;
      }
      canonicalSet.add(identity.slug);
      acceptedSlugs.add(identity.slug);
      if (identity.aliased) {
        aliases[fileSlug] = identity.slug;
        acceptedSlugs.add(fileSlug);
      }
      const lang = headField(attrs.lang);
      if (lang !== undefined && lang !== locale) {
        errors.push(
          `docs/wiki/${locale}/${file} — frontmatter lang "${lang}" does not match locale directory "${locale}"`,
        );
      }
      const titleMatch = body.match(/^#\s+(.+?)\s*$/m);
      if (!titleMatch) {
        errors.push(`docs/wiki/${locale}/${file} — missing a leading level-1 "# " heading (page title contract)`);
        continue;
      }
      const tracks = Array.isArray(attrs.tracks) ? (attrs.tracks as string[]) : undefined;
      const personas = Array.isArray(attrs.personas) ? (attrs.personas as string[]) : undefined;
      const captureIds = Array.isArray(attrs.capture_ids) ? (attrs.capture_ids as string[]) : undefined;
      const localizedImages = localeImages.get(locale) ?? new Set<string>();
      const capturesPending =
        locale !== masterLocale && classifyPageLinks(body).images.some((file) => !localizedImages.has(file));
      const slug = identity.slug;
      const canonicalOrder = pageOrder(slug);
      const summary: WikiPageSummary = {
        slug,
        id: slug,
        title: titleMatch[1],
        order: canonicalOrder === Number.MAX_SAFE_INTEGER ? pageOrder(fileSlug) : canonicalOrder,
        doc_type: headField(attrs.doc_type) ?? "explanation",
        ...(headField(attrs.stage) !== undefined ? { stage: headField(attrs.stage) } : {}),
        ...(tracks !== undefined ? { tracks } : {}),
        ...(personas !== undefined ? { personas } : {}),
        verified_on: headField(attrs.verified_on) ?? "",
        lang: lang ?? locale,
        ...(headField(attrs.counterpart) !== undefined ? { counterpart: headField(attrs.counterpart) } : {}),
        ...(headField(attrs.review_status) !== undefined ? { review_status: headField(attrs.review_status) } : {}),
        ...(headField(attrs.source_verified_on) !== undefined
          ? { source_verified_on: headField(attrs.source_verified_on) }
          : {}),
        ...(headField(attrs.verified_build) !== undefined ? { verified_build: headField(attrs.verified_build) } : {}),
        ...(headField(attrs.translated_from_build) !== undefined
          ? { translated_from_build: headField(attrs.translated_from_build) }
          : {}),
        ...(headField(attrs.translated_from_hash) !== undefined
          ? { translated_from_hash: headField(attrs.translated_from_hash) }
          : {}),
        ...(headField(attrs.translator) !== undefined ? { translator: headField(attrs.translator) } : {}),
        ...(headField(attrs.scenario) !== undefined ? { scenario: headField(attrs.scenario) } : {}),
        ...(captureIds !== undefined ? { capture_ids: captureIds } : {}),
        ...(capturesPending ? { captures_pending: true } : {}),
      };
      pages.push({ summary, body });
      const slugsForPage = wikiHeadingSlugs(extractHeadings(body));
      headings.set(slug, slugsForPage);
      if (identity.aliased) headings.set(fileSlug, slugsForPage);
    }

    pages.sort((a, b) => a.summary.order - b.summary.order || a.summary.slug.localeCompare(b.summary.slug));
    const ctx: VerifyContext = { slugs: acceptedSlugs, imageFiles: sharedImages, headingSlugs: headings, locale };
    const outsideTargets: string[] = [];
    for (const page of pages) {
      errors.push(...verifyPageBody(page.summary.slug, page.body, ctx));
      outsideTargets.push(...classifyPageLinks(page.body).outsideMd);
    }

    const sidebarPath = join(wikiDir, "_Sidebar.md");
    if (!existsSync(sidebarPath)) {
      errors.push(`docs/wiki/${locale}/_Sidebar.md — missing sidebar source`);
    }
    const sidebarRaw = existsSync(sidebarPath) ? readFileSync(sidebarPath, "utf-8") : "";
    const sidebar = parseSidebarGroups(sidebarRaw, canonicalSet, (rawSlug) => aliases[rawSlug] ?? rawSlug);
    errors.push(...sidebar.errors);
    if (sidebar.orphans.length > 0) {
      const chain = localeChain(locale, registry);
      const orphanLabel = resolveCatalogMessage("pages.wiki.orphanGroup", chain) ?? "Other";
      sidebar.groups.push({
        group: orphanLabel,
        items: sidebar.orphans.map((slug) => ({
          slug,
          title: pages.find((p) => p.summary.slug === slug)?.summary.title ?? slug,
        })),
      });
    }

    const footerPath = join(wikiDir, "_Footer.md");
    if (!existsSync(footerPath)) {
      errors.push(`docs/wiki/${locale}/_Footer.md — missing footer source`);
    }
    const footerRaw = existsSync(footerPath) ? parseFrontmatter(readFileSync(footerPath, "utf-8")).body : "";
    const libraryLinks = buildLibraryLinks(outsideTargets, LIBRARY_DOCS, locale, masterLocale);

    const content: Record<string, WikiPageContent> = {};
    for (const p of pages) content[p.summary.slug] = { ...p.summary, body: p.body };

    built.set(locale, {
      pages: pages.map((p) => p.summary),
      content,
      sidebarGroups: sidebar.groups,
      footer: footerRaw,
      libraryLinks,
      aliases,
      headingSlugs: headings,
    });
  }

  // Counterpart validation: a translated page must declare its master counterpart,
  // and every counterpart must resolve in the master tree.
  const masterBuilt = built.get(masterLocale);
  if (masterBuilt) {
    const masterAccepted = new Set<string>([...Object.keys(masterBuilt.content), ...Object.keys(masterBuilt.aliases)]);
    for (const [locale, projection] of built) {
      if (locale === masterLocale) continue;
      for (const page of projection.pages) {
        if (!page.counterpart) {
          errors.push(`docs/wiki/${locale}/${page.slug}.md — missing frontmatter counterpart (master locale id)`);
          continue;
        }
        if (!masterAccepted.has(page.counterpart)) {
          errors.push(
            `docs/wiki/${locale}/${page.slug}.md — counterpart "${page.counterpart}" does not exist in docs/wiki/${masterLocale}/`,
          );
          continue;
        }
        const masterId = resolveMasterWikiPageId(page.counterpart, masterBuilt);
        const masterPage = masterId ? masterBuilt.content[masterId] : undefined;
        if (!masterPage) {
          errors.push(
            `docs/wiki/${locale}/${page.slug}.md — counterpart "${page.counterpart}" could not be resolved in docs/wiki/${masterLocale}/`,
          );
          continue;
        }
        // Drift: body hash, source verified date and source build compared against
        // the current master page; any change marks the translated page stale.
        const reasons = translationDriftReasons(
          {
            translatedFromHash: page.translated_from_hash,
            sourceVerifiedOn: page.source_verified_on,
            translatedFromBuild: page.translated_from_build,
          },
          { body: masterPage.body, verified_on: masterPage.verified_on, verified_build: masterPage.verified_build },
        );
        if (reasons.length > 0) {
          page.stale = true;
          page.stale_source_date = masterPage.verified_on || undefined;
          const existingContent = projection.content[page.slug];
          if (existingContent) {
            existingContent.stale = true;
            existingContent.stale_source_date = masterPage.verified_on || undefined;
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[sync-wiki-projection] wiki source validation failed (${errors.length}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const byLocale: Record<string, Record<string, unknown>> = {};
  for (const locale of availableLocales) {
    const projection = built.get(locale);
    if (!projection) continue;
    byLocale[locale] = {
      pages: projection.pages,
      content: projection.content,
      sidebarGroups: projection.sidebarGroups,
      footer: projection.footer,
      imageFiles,
      libraryLinks: projection.libraryLinks,
      aliases: projection.aliases,
    };
  }

  // Shared page index by canonical id across locale trees.
  const pageIndex: Record<string, { id: string; locales: string[]; slugs: Record<string, string> }> = {};
  for (const locale of availableLocales) {
    const projection = built.get(locale);
    if (!projection) continue;
    for (const page of projection.pages) {
      const id = page.id ?? page.slug;
      if (!Object.hasOwn(pageIndex, id)) pageIndex[id] = { id, locales: [], slugs: {} };
      pageIndex[id].locales.push(locale);
      pageIndex[id].slugs[locale] = page.slug;
    }
  }

  const fallbackProjection = built.get(masterLocale) ?? built.get(defaultLocale);
  const defaultPages = fallbackProjection?.pages ?? [];
  const defaultContent = fallbackProjection?.content ?? {};
  const defaultGroups = fallbackProjection?.sidebarGroups ?? [];
  const defaultFooter = fallbackProjection?.footer ?? "";
  const defaultLinks = fallbackProjection?.libraryLinks ?? {};
  const defaultAliases = fallbackProjection?.aliases ?? {};

  return (
    `// Generated from docs/wiki/<locale>/ (${availableLocales.join(", ")}) by scripts/co-newbiz/sync-wiki-projection.ts (full regeneration).\n` +
    `// Do not edit by hand; fix the wiki source and re-run the generator (--check guards drift).\n` +
    `import type { WikiLocaleProjection, WikiPageContent, WikiPageSummary, WikiSidebarGroup } from "./wiki.ts";\n\n` +
    `export const WIKI_LOCALES: string[] = ${JSON.stringify(availableLocales)};\n` +
    `export const WIKI_DEFAULT_LOCALE: string = ${JSON.stringify(masterLocale)};\n\n` +
    `export const WIKI_BY_LOCALE: Record<string, WikiLocaleProjection> = ${JSON.stringify(byLocale, null, 2)};\n\n` +
    `export const WIKI_PAGE_INDEX: Record<string, { id: string; locales: string[]; slugs: Record<string, string> }> = ${JSON.stringify(
      pageIndex,
      null,
      2,
    )};\n\n` +
    `// Backward-compatible default (master) locale exports.\n` +
    `export const WIKI_PAGES: WikiPageSummary[] = ${JSON.stringify(defaultPages, null, 2)};\n\n` +
    `export const WIKI_CONTENT: Record<string, WikiPageContent> = ${JSON.stringify(defaultContent, null, 2)};\n\n` +
    `export const WIKI_SIDEBAR_GROUPS: WikiSidebarGroup[] = ${JSON.stringify(defaultGroups, null, 2)};\n\n` +
    `export const WIKI_FOOTER: string = ${JSON.stringify(defaultFooter)};\n\n` +
    `export const WIKI_IMAGE_FILES: string[] = ${JSON.stringify(imageFiles, null, 2)};\n\n` +
    `export const WIKI_LIBRARY_LINKS: Record<string, string | null> = ${JSON.stringify(defaultLinks, null, 2)};\n\n` +
    `export const WIKI_ALIASES: Record<string, string> = ${JSON.stringify(defaultAliases, null, 2)};\n`
  );
}

async function main() {
  const translateRequested = process.argv.includes("--translate");
  const noTranslate = process.argv.includes("--no-translate");
  if (!CHECK && !noTranslate) {
    const { translateWiki } = await import("./translate-wiki.ts");
    const preview = await translateWiki({ dryRun: true });
    if (preview.pages.length > 0) {
      const { isLlmConfigured } = await import("../../app/web-next/lib/llm.ts");
      if (isLlmConfigured()) {
        const result = await translateWiki({});
        if (result.translated > 0) {
          console.log(`wiki auto-translation: ${result.translated} page(s) updated`);
        }
      } else if (translateRequested) {
        console.error("[sync-wiki-projection] --translate requested but no LLM provider is configured.");
        process.exit(1);
      } else {
        console.warn(
          `[sync-wiki-projection] ${preview.pages.length} stale/missing wiki translation(s); no LLM provider configured — keeping the current translated pages.`,
        );
      }
    }
  }
  const next = await buildProjection();
  let src: string | null = null;
  try {
    src = readFileSync(OUT, "utf-8");
  } catch {
    src = null;
  }
  if (src === next) {
    console.log("wiki.generated.ts is up to date.");
  } else if (CHECK) {
    console.error("wiki.generated.ts is stale — run: bun scripts/co-newbiz/sync-wiki-projection.ts");
    process.exit(1);
  } else {
    writeFileSync(OUT, next);
    console.log(`wiki.generated.ts refreshed (${next.length} bytes).`);
  }
}

if (import.meta.main) {
  await main();
}
