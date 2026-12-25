// @version 1.0.0
// translate-wiki.ts — auto-translates stale or missing wiki locale pages from
// the master tree (docs/wiki/<master>/ -> docs/wiki/<locale>/) using the
// registered i18n.localize_fields prompt and the deterministic translation
// validator (scripts/co-newbiz/lib/llm-translate.ts).
//
// What is protected from the model:
//   - frontmatter (rebuilt from the master attrs + drift metadata)
//   - fenced code blocks, inline code, HTML/SVG markup, link targets, image
//     paths, bare URLs and training tokens (replaced with [[pN]] marker tokens
//     that the validator requires to survive unchanged)
//   - only prose inside SVG <title>/<text> nodes is translated
// Internal .md link targets are rewritten to the shared canonical ASCII ids so
// the target tree passes sync-wiki-projection.ts validation. Manual links
// (../../manuals/*_ko.md) are mapped to the locale's library counterpart when
// one exists.
//
// Usage:
//   bun scripts/co-newbiz/translate-wiki.ts [--dry-run] [--check]
//       [--locale en,ja] [--page <id>] [--mark-reviewed] [--no-projection]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as yaml from "js-yaml";
import { analyzeDriftTree, buildWikiDriftReport } from "./wiki-drift-report.ts";
import { parseFrontmatter, translationDriftReasons } from "./sync-wiki-projection.ts";
import { translateStringMap, type TranslateCall } from "./lib/llm-translate.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const WIKI_ROOT = join(ROOT, "docs", "wiki");
const REGISTRY_PATH = join(ROOT, "app", "web-next", "i18n", "locales.json");

export interface WikiTranslateOptions {
  wikiRoot?: string;
  masterLocale?: string;
  locales?: string[];
  pages?: string[];
  dryRun?: boolean;
  markReviewed?: boolean;
  today?: string;
  translatorLabel?: string;
  callLlm?: TranslateCall;
  /** Optional manual link resolver: returns a replacement relative target or null. */
  resolveManualLink?: (target: string, locale: string) => string | null;
}

export interface WikiTranslatePageResult {
  id: string;
  locale: string;
  file: string;
  action: "created" | "updated" | "unchanged";
  reasons: string[];
}

export interface WikiTranslateResult {
  masterLocale: string;
  pages: WikiTranslatePageResult[];
  translated: number;
  skipped: number;
}

interface LinePlan {
  pieces: Array<{ raw: string } | { key: string }>;
}

interface Plan {
  lines: LinePlan[];
  sources: Record<string, string>;
  restores: Record<string, Map<string, string>>;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Split a markdown body into translatable prose pieces while protecting structure. */
function buildPlan(body: string): Plan {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const plan: Plan = { lines: [], sources: {}, restores: {} };
  let seq = 0;
  let placeholderSeq = 0;
  const rawLine = (raw: string): LinePlan => ({ pieces: [{ raw }] });

  const newSegment = (text: string): { key: string } => {
    const key = `seg_${seq++}`;
    const restores = new Map<string, string>();
    const protect = (match: string): string => {
      const token = `[[p${placeholderSeq++}]]`;
      restores.set(token, match);
      return token;
    };
    let protectedText = text;
    // Link/image destinations are protected; labels/alt text stay translatable.
    protectedText = protectedText.replace(/(!?\[)([^\]\n]*)(\]\()([^)\n]*)(\))/g, (_m, a, label, b, target, c) => {
      const token = `[[p${placeholderSeq++}]]`;
      restores.set(token, target);
      return `${a}${label}${b}${token}${c}`;
    });
    // Inline code, HTML tags, training tokens, bare URLs.
    protectedText = protectedText.replace(/`[^`\n]+`/g, protect);
    protectedText = protectedText.replace(/<\/?[A-Za-z][^>\n]*>/g, protect);
    protectedText = protectedText.replace(/training-token:\{[^}\n]+\}/g, protect);
    protectedText = protectedText.replace(/\bhttps?:\/\/[^\s<>"')\]]+/g, protect);
    plan.sources[key] = protectedText;
    plan.restores[key] = restores;
    return { key };
  };

  const translateInlineLine = (line: string): LinePlan => {
    // Table row: keep the pipe cells separate.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const parts = line.split(/(\|)/);
      const pieces: LinePlan["pieces"] = [];
      for (const part of parts) {
        if (part === "|" || part.trim() === "") pieces.push({ raw: part });
        else {
          const leading = part.match(/^\s*/)?.[0] ?? "";
          const trailing = part.match(/\s*$/)?.[0] ?? "";
          const core = part.slice(leading.length, part.length - trailing.length);
          pieces.push({ raw: leading }, newSegment(core), { raw: trailing });
        }
      }
      return { pieces };
    }
    // Headings keep their # prefix.
    const heading = line.match(/^(#{1,6}\s+)(.*)$/);
    if (heading) {
      const rest = heading[2];
      if (!rest.trim()) return rawLine(line);
      return { pieces: [{ raw: heading[1] }, newSegment(rest)] };
    }
    // List, checkbox and blockquote prefixes.
    const prefixMatch = line.match(/^(\s*(?:>\s*)*(?:(?:[-*+]\s+(?:\[[ xX]\]\s+)?)|(?:\d+\.\s+))?)(.*)$/);
    if (prefixMatch?.[2]?.trim()) {
      const [, prefix, rest] = prefixMatch;
      return { pieces: [{ raw: prefix }, newSegment(rest)] };
    }
    if (!line.trim()) return rawLine(line);
    return { pieces: [newSegment(line)] };
  };

  const translateSvgBlock = (block: string): LinePlan => {
    const pieces: LinePlan["pieces"] = [];
    const re = /<(title|text)([^>]*)>([\s\S]*?)<\/\1>/g;
    let last = 0;
    for (const m of block.matchAll(re)) {
      const start = m.index ?? 0;
      if (start > last) pieces.push({ raw: block.slice(last, start) });
      pieces.push({ raw: `<${m[1]}${m[2]}>` });
      if (m[3].trim()) pieces.push(newSegment(m[3]));
      else pieces.push({ raw: m[3] });
      pieces.push({ raw: `</${m[1]}>` });
      last = start + m[0].length;
    }
    if (last < block.length) pieces.push({ raw: block.slice(last) });
    return { pieces };
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      const char = fence[1][0];
      const len = fence[1].length;
      const block: string[] = [line];
      i++;
      while (i < lines.length) {
        block.push(lines[i]);
        const close = lines[i].match(/^ {0,3}(`{3,}|~{3,})/);
        if (close && close[1][0] === char && close[1].length >= len) break;
        i++;
      }
      plan.lines.push(rawLine(block.join("\n")));
      continue;
    }
    if (/^\s*<svg\b/i.test(line)) {
      const block: string[] = [line];
      while (i < lines.length && !/<\/svg>/i.test(lines[i])) {
        i++;
        if (i >= lines.length) break;
        block.push(lines[i]);
      }
      plan.lines.push(translateSvgBlock(block.join("\n")));
      continue;
    }
    // Table separator rows and horizontal rules stay verbatim.
    if (/^\s*\|?\s*:?-{3,}/.test(line) || /^\s*---+\s*$/.test(line)) {
      plan.lines.push(rawLine(line));
      continue;
    }
    plan.lines.push(translateInlineLine(line));
  }
  return plan;
}

function restoreSegment(text: string, restores: Map<string, string>): string {
  let out = text;
  for (const [token, original] of restores) out = out.split(token).join(original);
  return out;
}

function renderPlan(plan: Plan, translated: Record<string, string>): string {
  return plan.lines
    .map((line) =>
      line.pieces
        .map((piece) => {
          if ("raw" in piece) return piece.raw;
          const restores = plan.restores[piece.key] ?? new Map<string, string>();
          return restoreSegment(translated[piece.key] ?? plan.sources[piece.key], restores);
        })
        .join(""),
    )
    .join("\n");
}

function chunkSources(
  sources: Record<string, string>,
  maxEntries = 80,
  maxChars = 12000,
): Array<Record<string, string>> {
  const chunks: Array<Record<string, string>> = [];
  let current: Record<string, string> = {};
  let chars = 0;
  for (const [key, value] of Object.entries(sources)) {
    if (
      Object.keys(current).length > 0 &&
      (Object.keys(current).length >= maxEntries || chars + value.length > maxChars)
    ) {
      chunks.push(current);
      current = {};
      chars = 0;
    }
    current[key] = value;
    chars += value.length;
  }
  if (Object.keys(current).length > 0) chunks.push(current);
  return chunks;
}

function rewriteTargets(
  body: string,
  locale: string,
  masterSlugToId: Map<string, string>,
  resolveManualLink?: (target: string, locale: string) => string | null,
): string {
  return body.replace(/(!?\[[^\]\n]*\]\()([^)\n]+)(\))/g, (match, open: string, target: string, close: string) => {
    if (
      !target ||
      target.startsWith("#") ||
      target.startsWith("/") ||
      target.startsWith("http") ||
      target.startsWith("training-token:")
    ) {
      return match;
    }
    if (target.startsWith("../")) {
      const replaced = resolveManualLink ? resolveManualLink(target, locale) : null;
      return `${open}${replaced ?? target}${close}`;
    }
    if (target.startsWith("images/")) return match;
    const hashIdx = target.indexOf("#");
    const pathPart = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
    const anchor = hashIdx >= 0 ? target.slice(hashIdx) : "";
    if (!pathPart.endsWith(".md")) return match;
    const slug = pathPart.replace(/^\.\//, "").replace(/\.md$/, "");
    const canonical = masterSlugToId.get(slug) ?? slug;
    return `${open}${canonical}.md${anchor}${close}`;
  });
}

function formatFrontmatter(attrs: Record<string, unknown>): string {
  const dumped = yaml
    .dump(attrs, { schema: yaml.JSON_SCHEMA, lineWidth: -1, noRefs: true, sortKeys: false })
    .replace(/^((?:source_verified_on|verified_on): )(\d{4}-\d{2}-\d{2})$/gm, "$1'$2'");
  return `---\n${dumped}---\n`;
}

export function buildTargetAttrs(
  masterAttrs: Record<string, unknown>,
  masterId: string,
  locale: string,
  masterBody: string,
  opts: { markReviewed?: boolean; today?: string; translatorLabel?: string } = {},
): Record<string, unknown> {
  const copied: Record<string, unknown> = {};
  for (const key of ["doc_type", "tracks", "personas", "route", "stage", "scenario", "capture_ids"]) {
    if (Object.hasOwn(masterAttrs, key)) copied[key] = masterAttrs[key];
  }
  const attrs: Record<string, unknown> = {
    id: masterId,
    lang: locale,
    counterpart: masterId,
    ...copied,
  };
  if (masterAttrs.verified_on !== undefined) attrs.source_verified_on = String(masterAttrs.verified_on);
  attrs.verified_on = opts.today ?? new Date().toISOString().slice(0, 10);
  if (masterAttrs.verified_build !== undefined) {
    attrs.verified_build = masterAttrs.verified_build;
    attrs.translated_from_build = masterAttrs.verified_build;
  }
  attrs.translated_from_hash = sha256(masterBody);
  attrs.translator = `${opts.translatorLabel ?? "llm"} (AI draft)`;
  attrs.review_status = opts.markReviewed ? "reviewed" : "draft";
  return attrs;
}

async function translateChunk(
  chunk: Record<string, string>,
  targetLocale: string,
  callLlm?: TranslateCall,
  fallbackOnFailure = false,
): Promise<Record<string, string>> {
  try {
    return await translateStringMap(chunk, targetLocale, { callLlm });
  } catch (error) {
    const keys = Object.keys(chunk);
    if (keys.length <= 1) {
      if (fallbackOnFailure) return { ...chunk };
      throw error;
    }
    const mid = Math.floor(keys.length / 2);
    const left: Record<string, string> = {};
    const right: Record<string, string> = {};
    keys.forEach((key, index) => {
      if (index < mid) left[key] = chunk[key];
      else right[key] = chunk[key];
    });
    const a = await translateChunk(left, targetLocale, callLlm, fallbackOnFailure);
    const b = await translateChunk(right, targetLocale, callLlm, fallbackOnFailure);
    return { ...a, ...b };
  }
}

/** Translate one master body into targetLocale. Pure apart from the injected LLM call. */
export async function translateWikiBody(
  body: string,
  targetLocale: string,
  opts: {
    callLlm?: TranslateCall;
    masterSlugToId?: Map<string, string>;
    resolveManualLink?: (target: string, locale: string) => string | null;
    fallbackOnFailure?: boolean;
  } = {},
): Promise<string> {
  const plan = buildPlan(body);
  const translated: Record<string, string> = {};
  for (const chunk of chunkSources(plan.sources)) {
    const result = await translateChunk(chunk, targetLocale, opts.callLlm, opts.fallbackOnFailure);
    Object.assign(translated, result);
  }
  const rendered = renderPlan(plan, translated);
  const rewritten = opts.masterSlugToId
    ? rewriteTargets(rendered, targetLocale, opts.masterSlugToId, opts.resolveManualLink)
    : rendered;
  // Docs homoglyph audit: documentation prose uses half-width ASCII punctuation.
  return targetLocale === "ja"
    ? rewritten.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    : rewritten;
}

function defaultManualLinkResolver(): (target: string, locale: string) => string | null {
  // Resolve ../../manuals/... targets against the library projection when present.
  let docs: Array<{ file: string; lang?: string }> = [];
  try {
    const libPath = join(ROOT, "app", "web-next", "lib", "library.generated.ts");
    if (existsSync(libPath)) {
      const raw = readFileSync(libPath, "utf-8");
      const match = raw.match(/export const LIBRARY_DOCS: LibraryDocSummary\[\] = (\[[\s\S]*?\n\]);/);
      if (match) docs = JSON.parse(match[1]) as Array<{ file: string; lang?: string }>;
    }
  } catch {
    docs = [];
  }
  const files = new Set(docs.map((d) => d.file));
  return (target, locale) => {
    if (!target.includes("manuals/")) return null;
    if (!target.endsWith(".md")) return null;
    let base = target.slice(0, -3);
    if (base.endsWith("_ko")) base = base.slice(0, -3);
    const candidates = locale === "en" ? [`${base}.md`, `${base}_en.md`] : [`${base}_${locale}.md`];
    for (const candidate of candidates) if (files.has(candidate)) return candidate;
    return null;
  };
}

function readLocaleConfig(): { masterLocale: string; locales: string[] } {
  try {
    const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf-8")) as {
      masterLocale?: string;
      locales?: Array<{ code: string; status?: string }>;
    };
    return {
      masterLocale: registry.masterLocale ?? "ko",
      locales: (registry.locales ?? []).filter((l) => l.status !== "retired").map((l) => l.code),
    };
  } catch {
    return { masterLocale: "ko", locales: ["ko", "en", "ja"] };
  }
}

export async function translateWiki(opts: WikiTranslateOptions = {}): Promise<WikiTranslateResult> {
  const wikiRoot = opts.wikiRoot ?? WIKI_ROOT;
  const cfg = readLocaleConfig();
  const masterLocale = opts.masterLocale ?? cfg.masterLocale;
  const masterDir = join(wikiRoot, masterLocale);
  const masterPages = analyzeDriftTree(masterDir);
  const masterSlugToId = new Map<string, string>();
  for (const [id, page] of masterPages) {
    masterSlugToId.set(id, id);
    masterSlugToId.set(page.slug, id);
  }

  const targets = (opts.locales ?? cfg.locales).filter((code) => code !== masterLocale);
  const drift = buildWikiDriftReport({ wikiRoot, masterLocale });
  const resolveManualLink = opts.resolveManualLink ?? defaultManualLinkResolver();
  const result: WikiTranslateResult = { masterLocale, pages: [], translated: 0, skipped: 0 };

  for (const locale of targets) {
    const localeDir = join(wikiRoot, locale);
    if (!existsSync(localeDir)) continue;
    const localeTree = analyzeDriftTree(localeDir);
    const report = drift.locales.find((r) => r.locale === locale);
    const missingIds = new Set(report?.missing.map((m) => m.id) ?? []);
    const staleIds = new Set(report?.stale.map((s) => s.id) ?? []);

    for (const [id, masterPage] of masterPages) {
      if (opts.pages && opts.pages.length > 0 && !opts.pages.includes(id)) continue;
      const existing = localeTree.get(id);
      const reasons = existing
        ? translationDriftReasons(
            {
              translatedFromHash: existing.translated_from_hash,
              sourceVerifiedOn: existing.source_verified_on ?? existing.verifiedOn,
              translatedFromBuild: existing.translated_from_build,
            },
            { body: masterPage.body, verified_on: masterPage.verifiedOn, verified_build: masterPage.verifiedBuild },
          )
        : ["missing translated page"];
      if (reasons.length === 0 && !missingIds.has(id) && !staleIds.has(id)) continue;

      const masterRaw = readFileSync(join(masterDir, `${masterPage.slug}.md`), "utf-8");
      const { attrs: masterAttrs } = parseFrontmatter(masterRaw);
      const targetFile = existing ? `${existing.slug}.md` : `${id}.md`;
      const targetPath = join(localeDir, targetFile);
      const row: WikiTranslatePageResult = {
        id,
        locale,
        file: targetPath,
        action: existing ? "updated" : "created",
        reasons,
      };
      if (opts.dryRun) {
        result.pages.push(row);
        result.skipped++;
        continue;
      }
      const translatedBody = await translateWikiBody(masterPage.body, locale, {
        callLlm: opts.callLlm,
        masterSlugToId,
        resolveManualLink,
      });
      const attrs = buildTargetAttrs(masterAttrs, id, locale, masterPage.body, {
        markReviewed: opts.markReviewed,
        today: opts.today,
        translatorLabel: opts.translatorLabel ?? process.env.CO_NEWBIZ_LLM_MODEL,
      });
      writeFileSync(targetPath, `${formatFrontmatter(attrs)}${translatedBody}`);
      result.pages.push(row);
      result.translated++;
    }
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const check = args.includes("--check");
  const markReviewed = args.includes("--mark-reviewed");
  const noProjection = args.includes("--no-projection");
  const localeArg = args.find((a) => a.startsWith("--locale="));
  const pageArg = args.find((a) => a.startsWith("--page="));
  const locales = localeArg ? localeArg.slice("--locale=".length).split(",").filter(Boolean) : undefined;
  const pages = pageArg ? pageArg.slice("--page=".length).split(",").filter(Boolean) : undefined;

  const result = await translateWiki({ dryRun: dryRun || check, markReviewed, locales, pages });
  for (const row of result.pages) {
    const verb = check || dryRun ? "would translate" : row.action === "created" ? "created" : "updated";
    console.log(`${verb} ${row.locale}/${row.id}: ${row.reasons.join("; ")}`);
  }
  if (result.pages.length === 0) console.log("wiki translations are in sync.");
  if (check) process.exit(result.pages.length > 0 ? 1 : 0);
  if (dryRun) return;
  if (!noProjection && result.translated > 0) {
    const proc = Bun.spawnSync(["bun", join(ROOT, "scripts", "co-newbiz", "sync-wiki-projection.ts")], {
      cwd: ROOT,
      stdout: "inherit",
      stderr: "inherit",
    });
    if (proc.exitCode !== 0) process.exit(proc.exitCode ?? 1);
  }
}

if (import.meta.main) {
  await main();
}
