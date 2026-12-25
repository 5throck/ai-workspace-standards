#!/usr/bin/env bun
/**
 * @version 1.0.0
 */
// sync-training-docs-projection.ts — full regeneration generator for the
// training documentation set: docs/training/{ko,en,ja}/**\/*.md and the
// English root index docs/training/README.md are projected into
// app/web-next/lib/training-docs.generated.ts (design
// 2026-12-19-training-demo-scenarios-design §12.5 / PR-7a). The wiki itself
// stays untouched; the generated module is client-safe (no Node fs import) and
// the runtime resolves pages through its key sets only.
//
// Validation performed before writing (fail loud with file:line):
//   - locale directories are exactly ko/en/ja with the required file set and
//     identical relative paths across locales;
//   - frontmatter fields (title, lang, doc_type, updated, review_status) are
//     present, doc_type is one of the training document types and lang matches
//     the locale directory;
//   - every top-level # heading exists and becomes the projected title;
//   - relative links resolve to existing repository files and every internal
//     relative link is rewritten to its in-app route (/wiki/training/...,
//     /wiki/... or /library?doc=...). Repo files with no in-app surface are
//     demoted to plain text instead of leaving dead links.
//
// Usage:
//   bun scripts/co-newbiz/sync-training-docs-projection.ts           # regenerate
//   bun scripts/co-newbiz/sync-training-docs-projection.ts --check   # exit 1 if stale
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import * as yaml from "js-yaml";

const ROOT = join(import.meta.dir, "..", "..");
const TRAINING_DIR = join(ROOT, "docs", "training");
const WIKI_DIR = join(ROOT, "docs", "wiki", "ko");
const OUT = join(ROOT, "app", "web-next", "lib", "training-docs.generated.ts");
const CHECK = process.argv.includes("--check");

export const TRAINING_DOC_LOCALES = ["ko", "en", "ja"] as const;
export const REQUIRED_TRAINING_FILES = [
  "README.md",
  "setup.md",
  "guidelines.md",
  "scenarios/brownfield.md",
  "scenarios/greenfield.md",
] as const;
export const TRAINING_DOC_TYPES = [
  "training-index",
  "training-setup",
  "training-guidelines",
  "training-scenario",
] as const;
/** Root docs/training/README.md is the English entry index; it has its own slug. */
export const ROOT_README_TARGET = { locale: "en", slug: "overview" } as const;

// ── Pure helpers (unit-tested with fixtures) ───────────────────────────────

export interface TrainingFrontmatter {
  attrs: Record<string, unknown>;
  body: string;
}

export function parseTrainingFrontmatter(raw: string): TrainingFrontmatter {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return { attrs: {}, body: normalized };
  const end = normalized.indexOf("\n---", 4);
  if (end < 0) return { attrs: {}, body: normalized };
  const head = normalized.slice(4, end);
  const body = normalized.slice(normalized.indexOf("\n", end + 1) + 1).replace(/^\n+/, "");
  const attrs = (yaml.load(head, { schema: yaml.JSON_SCHEMA }) ?? {}) as Record<string, unknown>;
  return { attrs, body };
}

export interface TrainingDocumentHead {
  attrs: Record<string, unknown>;
  title: string;
  body: string;
}

/** Strip frontmatter and the leading H1; the H1 text becomes the projected title. */
export function splitTrainingDocument(raw: string, fileLabel: string): TrainingDocumentHead {
  let parsed: TrainingFrontmatter;
  try {
    parsed = parseTrainingFrontmatter(raw);
  } catch (error) {
    throw new Error(
      `${fileLabel} — invalid frontmatter YAML: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const normalized = parsed.body.replace(/^\n+/, "");
  const match = normalized.match(/^#\s+(.+?)\s*\n/);
  if (!match) throw new Error(`${fileLabel} — missing a leading top-level "# " heading`);
  return {
    attrs: parsed.attrs,
    title: match[1].trim(),
    body: normalized.slice(match[0].length).replace(/^\n+/, ""),
  };
}

/** Relative markdown path under a locale directory → route slug. */
export function deriveTrainingSlug(relativeMdPath: string): string {
  const normalized = relativeMdPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized.endsWith(".md")) throw new Error(`training document path must end in .md: ${relativeMdPath}`);
  const noExt = normalized.slice(0, -3);
  const segments = noExt.split("/").filter(Boolean);
  if (segments.length === 0) throw new Error(`training document path is empty: ${relativeMdPath}`);
  const last = segments.pop() as string;
  const slugSegments = [...segments, last].map((segment) =>
    segment.toLowerCase() === "readme" ? "readme" : segment.toLowerCase(),
  );
  return slugSegments.join("/");
}

/** Build slug → source path map for one locale, failing clearly on collisions. */
export function buildTrainingSlugMap(relativePaths: ReadonlyArray<string>, labelPrefix = ""): Map<string, string> {
  const bySlug = new Map<string, string>();
  for (const rel of [...relativePaths].sort()) {
    const slug = deriveTrainingSlug(rel);
    const existing = bySlug.get(slug);
    if (existing !== undefined) {
      throw new Error(
        `duplicate training document slug "${labelPrefix}${slug}" from "${existing}" and "${rel}" — rename one source file`,
      );
    }
    bySlug.set(slug, rel);
  }
  return bySlug;
}

export interface TrainingLinkTarget {
  locale: string;
  slug: string;
}

export interface TrainingLinkContext {
  /** Repo-relative posix path of the document being rewritten. */
  sourcePath: string;
  /** docs/training file path → projected locale/slug. */
  docsByPath: ReadonlyMap<string, TrainingLinkTarget>;
  /** docs/wiki/ko page slug set (validates cross-links into the user guide). */
  wikiSlugs: ReadonlySet<string>;
  /** repo file path → library document id. */
  libraryDocsByFile: ReadonlyMap<string, string>;
  /** Existence predicate for repo-relative files. */
  exists: (repoPath: string) => boolean;
}

export interface TrainingLinkRewriteResult {
  markdown: string;
  errors: string[];
  /** Repo-only targets demoted to plain text (no in-app surface). */
  demoted: string[];
}

const TRAINING_LINK_RE = /(!?)\[([^\]\n]*)\]\(([^()\s]*)(?:\s+"[^"]*")?\)/g;

function encodedTrainingPath(locale: string, slug: string): string {
  const path = slug
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/wiki/training/${encodeURIComponent(locale)}/${path}`;
}

/**
 * Rewrite every relative markdown link/image in a training document to its
 * in-app route. Pure over the context; returns errors for missing targets
 * instead of silently keeping a broken relative link.
 */
export function rewriteTrainingLinks(markdown: string, ctx: TrainingLinkContext): TrainingLinkRewriteResult {
  const errors: string[] = [];
  const demoted: string[] = [];
  const rewritten = markdown.replace(
    TRAINING_LINK_RE,
    (whole: string, bang: string, text: string, target: string, offset: number) => {
      if (target === "" || target.startsWith("#") || target.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
        return whole;
      }
      const line = markdown.slice(0, offset).split("\n").length;
      const hashIndex = target.indexOf("#");
      const pathPart = hashIndex >= 0 ? target.slice(0, hashIndex) : target;
      const suffix = hashIndex >= 0 ? target.slice(hashIndex) : "";
      const stack = posix.dirname(ctx.sourcePath).split("/").filter(Boolean);
      let escapes = false;
      for (const segment of pathPart.split("/")) {
        if (segment === "" || segment === ".") continue;
        if (segment === "..") {
          if (stack.length === 0) {
            escapes = true;
            break;
          }
          stack.pop();
        } else {
          stack.push(segment);
        }
      }
      if (escapes) {
        errors.push(`${ctx.sourcePath}:${line} — relative link escapes the repository: ${target}`);
        return whole;
      }
      const resolved = stack.join("/");
      if (!ctx.exists(resolved)) {
        errors.push(`${ctx.sourcePath}:${line} — relative link target does not exist: ${target}`);
        return whole;
      }
      const projected = ctx.docsByPath.get(resolved);
      if (projected) {
        return `${bang}[${text}](${encodedTrainingPath(projected.locale, projected.slug)}${suffix})`;
      }
      if (resolved.startsWith("docs/wiki/ko/") && resolved.endsWith(".md")) {
        const slug = resolved.slice("docs/wiki/ko/".length, -3);
        if (!ctx.wikiSlugs.has(slug)) {
          errors.push(`${ctx.sourcePath}:${line} — wiki link is not a projected wiki page: ${target}`);
          return whole;
        }
        const href = slug === "Home" ? "/wiki" : `/wiki/${slug}`;
        return `${bang}[${text}](${href}${suffix})`;
      }
      const libraryId = ctx.libraryDocsByFile.get(resolved);
      if (libraryId !== undefined) {
        return `${bang}[${text}](/library?doc=${encodeURIComponent(libraryId)}${suffix})`;
      }
      // No in-app surface (e.g. design or ADR source): demote to plain text
      // rather than emit a dead relative link in the viewer.
      demoted.push(target);
      return text;
    },
  );
  return { markdown: rewritten, errors, demoted };
}

// ── Projection builder ─────────────────────────────────────────────────────

function listMarkdownFiles(baseDir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(baseDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listMarkdownFiles(join(baseDir, entry.name), rel));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(rel);
  }
  return out.sort();
}

function requiredFrontmatterString(attrs: Record<string, unknown>, key: string, label: string): string {
  const value = attrs[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} — frontmatter "${key}" must be a non-empty string`);
  }
  return value.trim();
}

interface ProjectedSource {
  repoPath: string;
  label: string;
  locale: string;
  slug: string;
  expectedLang: string;
}

function collectTrainingSources(): ProjectedSource[] {
  if (!existsSync(TRAINING_DIR)) throw new Error("docs/training directory is missing");
  const topLevel = readdirSync(TRAINING_DIR).sort();
  const allowedDirs = new Set<string>(TRAINING_DOC_LOCALES);
  for (const entry of topLevel) {
    if (entry === "README.md") continue;
    if (allowedDirs.has(entry)) {
      const full = join(TRAINING_DIR, entry);
      if (!readdirSync(full, { withFileTypes: true }).some((child) => child.isDirectory())) {
        throw new Error(`docs/training/${entry} is not a directory`);
      }
      continue;
    }
    throw new Error(
      `docs/training/${entry} — unexpected entry (allowed: README.md, ${TRAINING_DOC_LOCALES.join(", ")})`,
    );
  }
  if (!existsSync(join(TRAINING_DIR, "README.md"))) {
    throw new Error("docs/training/README.md is missing");
  }

  const localeFiles: Record<string, string[]> = {};
  for (const locale of TRAINING_DOC_LOCALES) {
    const localeDir = join(TRAINING_DIR, locale);
    if (!existsSync(localeDir)) throw new Error(`docs/training/${locale}/ is missing`);
    localeFiles[locale] = listMarkdownFiles(localeDir);
  }
  const baseline = localeFiles[TRAINING_DOC_LOCALES[0]];
  for (const locale of TRAINING_DOC_LOCALES.slice(1)) {
    const files = localeFiles[locale];
    if (files.join("\n") !== baseline.join("\n")) {
      const missing = baseline.filter((f) => !files.includes(f));
      const extra = files.filter((f) => !baseline.includes(f));
      throw new Error(
        `docs/training locale file-set parity broken (${TRAINING_DOC_LOCALES[0]} vs ${locale}): missing=${missing.join(",") || "none"} extra=${extra.join(",") || "none"}`,
      );
    }
  }
  for (const required of REQUIRED_TRAINING_FILES) {
    for (const locale of TRAINING_DOC_LOCALES) {
      if (!localeFiles[locale].includes(required)) {
        throw new Error(`docs/training/${locale}/${required} is required but missing`);
      }
    }
  }

  const sources: ProjectedSource[] = [];
  for (const locale of TRAINING_DOC_LOCALES) {
    buildTrainingSlugMap(localeFiles[locale], `${locale}/`);
    for (const rel of localeFiles[locale]) {
      sources.push({
        repoPath: `docs/training/${locale}/${rel}`,
        label: `docs/training/${locale}/${rel}`,
        locale,
        slug: deriveTrainingSlug(rel),
        expectedLang: locale,
      });
    }
  }
  sources.push({
    repoPath: "docs/training/README.md",
    label: "docs/training/README.md",
    locale: ROOT_README_TARGET.locale,
    slug: ROOT_README_TARGET.slug,
    expectedLang: "en",
  });
  // Collision check across the projected locale maps (root README shares en).
  const combined = new Map<string, string>();
  for (const source of sources) {
    const key = `${source.locale}/${source.slug}`;
    const existing = combined.get(key);
    if (existing) {
      throw new Error(`duplicate training document slug "${key}" from "${existing}" and "${source.repoPath}"`);
    }
    combined.set(key, source.repoPath);
  }
  return sources;
}

function readWikiSlugs(): Set<string> {
  if (!existsSync(WIKI_DIR)) return new Set();
  return new Set(
    readdirSync(WIKI_DIR)
      .filter((name) => name.endsWith(".md") && !name.startsWith("_"))
      .map((name) => name.slice(0, -3)),
  );
}

async function buildProjection(): Promise<string> {
  const sources = collectTrainingSources();
  const library = await import(join(ROOT, "app", "web-next", "lib", "library.generated.ts"));
  const libraryDocsByFile = new Map<string, string>();
  for (const doc of library.LIBRARY_DOCS as Array<{ id: string; file: string }>) {
    libraryDocsByFile.set(doc.file, doc.id);
  }
  const wikiSlugs = readWikiSlugs();

  const docsByPath = new Map<string, TrainingLinkTarget>();
  for (const source of sources) {
    docsByPath.set(source.repoPath, { locale: source.locale, slug: source.slug });
  }

  const errors: string[] = [];
  const pagesByLocale: Record<string, Record<string, Record<string, string>>> = {};
  for (const locale of TRAINING_DOC_LOCALES) pagesByLocale[locale] = {};

  const sortedSources = [...sources].sort(
    (a, b) =>
      TRAINING_DOC_LOCALES.indexOf(a.locale as (typeof TRAINING_DOC_LOCALES)[number]) -
        TRAINING_DOC_LOCALES.indexOf(b.locale as (typeof TRAINING_DOC_LOCALES)[number]) || a.slug.localeCompare(b.slug),
  );

  for (const source of sortedSources) {
    const raw = readFileSync(join(ROOT, source.repoPath), "utf-8");
    let head: TrainingDocumentHead;
    try {
      head = splitTrainingDocument(raw, source.label);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    try {
      requiredFrontmatterString(head.attrs, "title", source.label);
      const lang = requiredFrontmatterString(head.attrs, "lang", source.label);
      if (lang !== source.expectedLang) {
        throw new Error(`${source.label} — frontmatter lang "${lang}" does not match locale "${source.expectedLang}"`);
      }
      const docType = requiredFrontmatterString(head.attrs, "doc_type", source.label);
      if (!TRAINING_DOC_TYPES.includes(docType as (typeof TRAINING_DOC_TYPES)[number])) {
        throw new Error(
          `${source.label} — frontmatter doc_type "${docType}" must be one of ${TRAINING_DOC_TYPES.join(", ")}`,
        );
      }
      requiredFrontmatterString(head.attrs, "updated", source.label);
      requiredFrontmatterString(head.attrs, "review_status", source.label);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    const linkResult = rewriteTrainingLinks(head.body, {
      sourcePath: source.repoPath,
      docsByPath,
      wikiSlugs,
      libraryDocsByFile,
      exists: (repoPath) => existsSync(join(ROOT, repoPath)),
    });
    errors.push(...linkResult.errors);
    pagesByLocale[source.locale][source.slug] = {
      locale: source.locale,
      slug: source.slug,
      title: head.title,
      doc_type: requiredFrontmatterString(head.attrs, "doc_type", source.label),
      updated: requiredFrontmatterString(head.attrs, "updated", source.label),
      review_status: requiredFrontmatterString(head.attrs, "review_status", source.label),
      lang: requiredFrontmatterString(head.attrs, "lang", source.label),
      body: linkResult.markdown,
    };
  }

  if (errors.length > 0) {
    console.error(`[sync-training-docs-projection] validation failed (${errors.length} issue(s)):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  // Sort map keys deterministically by slug for stable generated output.
  const sortedPages: Record<string, Record<string, Record<string, string>>> = {};
  for (const locale of TRAINING_DOC_LOCALES) {
    const pages: Record<string, Record<string, string>> = {};
    for (const slug of Object.keys(pagesByLocale[locale]).sort()) {
      pages[slug] = pagesByLocale[locale][slug];
    }
    sortedPages[locale] = pages;
  }

  return (
    `// Generated from docs/training/ (ko/en/ja trees + root README) by scripts/co-newbiz/sync-training-docs-projection.ts (full regeneration).\n` +
    `// Do not edit by hand; fix the training source under docs/training/ and re-run the generator (--check guards drift).\n` +
    `import type { TrainingDocPage } from "./training-docs.ts";\n\n` +
    `export const TRAINING_DOC_LOCALES: string[] = ${JSON.stringify([...TRAINING_DOC_LOCALES], null, 2)};\n\n` +
    `export const TRAINING_DOCS: Record<string, Record<string, TrainingDocPage>> = ${JSON.stringify(sortedPages, null, 2)};\n`
  );
}

async function main() {
  const next = await buildProjection();
  let current: string | null = null;
  try {
    current = readFileSync(OUT, "utf-8");
  } catch {
    current = null;
  }
  if (current === next) {
    console.log("training-docs.generated.ts is up to date.");
  } else if (CHECK) {
    console.error("training-docs.generated.ts is stale — run: bun scripts/co-newbiz/sync-training-docs-projection.ts");
    process.exit(1);
  } else {
    writeFileSync(OUT, next);
    console.log(`training-docs.generated.ts refreshed (${next.length} bytes).`);
  }
}

if (import.meta.main) {
  await main();
}
