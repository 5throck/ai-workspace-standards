#!/usr/bin/env bun
/**
 * @version 1.0.0
 */
// wiki-baseline.ts — structural detail baseline for the Korean wiki
// (training demo scenarios design 2026-12-19 §12.6). Captures a lightweight,
// deterministic inventory of docs/wiki/ko into docs/wiki/_baseline/ko-baseline.json:
// per page headings/anchors, tables (header + row/column counts), GitHub
// callouts, code blocks, checklists, FAQ/troubleshooting entries, internal and
// manual links, change-history entries and capture ids, plus the capture set.
//
// The baseline is the comparison floor for every subsequent wiki edit across
// locales. Line counts are recorded as a warning-only ko-vs-ko signal and are
// never part of the cross-locale parity gate.
//
// Usage:
//   bun scripts/co-newbiz/wiki-baseline.ts          # write ko-baseline.json
//   bun scripts/co-newbiz/wiki-baseline.ts --check  # compare current ko vs baseline
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wikiHeadingSlug } from "../../app/web-next/lib/wiki-heading-slug.ts";
import { classifyPageLinks, parseFrontmatter } from "./sync-wiki-projection.ts";

const ROOT = join(import.meta.dir, "..", "..");
const KO_DIR = join(ROOT, "docs", "wiki", "ko");
const BASELINE_DIR = join(ROOT, "docs", "wiki", "_baseline");
const BASELINE_PATH = join(BASELINE_DIR, "ko-baseline.json");
const DEPRECATIONS_PATH = join(BASELINE_DIR, "deprecations.json");

export interface WikiHeadingMetric {
  level: number;
  text: string;
  anchor: string;
}

export interface WikiTableMetric {
  header: string[];
  rows: number;
  columns: number;
}

export interface WikiPageMetrics {
  slug: string;
  title: string;
  frontmatter: Record<string, unknown>;
  lineCount: number;
  headings: WikiHeadingMetric[];
  anchors: string[];
  anchorLinks: string[];
  tables: WikiTableMetric[];
  callouts: Record<string, number>;
  codeBlocks: number;
  checklistItems: number;
  faqItems: number;
  /** H3 subsection count (troubleshooting pages use H3 per symptom). */
  troubleshootingItems: number;
  changeHistoryEntries: number;
  internalLinks: string[];
  internalLinkCount: number;
  manualLinks: string[];
  images: string[];
  captureIds: string[];
}

export interface CaptureEntry {
  id: string;
  file: string;
  page?: string;
  caption?: string;
  url?: string;
  as?: string;
  state?: string;
  skip?: string;
}

export interface WikiBaseline {
  version: number;
  generated_by: string;
  source: string;
  pageCount: number;
  imageCount: number;
  captureEntryCount: number;
  pages: Record<string, WikiPageMetrics>;
  captures: {
    images: string[];
    entries: CaptureEntry[];
  };
}

export interface DeprecationEntry {
  page: string;
  metric?: string;
  section?: string;
  reason: string;
  approved_by: string;
  date: string;
  successor?: string;
}

export interface DeprecationLedger {
  version: number;
  entries: DeprecationEntry[];
}

export interface ParityFinding {
  page: string;
  metric: string;
  baseline: unknown;
  current: unknown;
  message: string;
}

export interface ParityResult {
  findings: ParityFinding[];
  warnings: ParityFinding[];
}

export function loadDeprecations(path: string = DEPRECATIONS_PATH): DeprecationLedger {
  if (!existsSync(path)) return { version: 1, entries: [] };
  return JSON.parse(readFileSync(path, "utf-8")) as DeprecationLedger;
}

/** Validate the deprecations ledger: every entry must carry rationale + owner approval. */
export function validateDeprecationLedger(ledger: DeprecationLedger): string[] {
  const errors: string[] = [];
  if (ledger.version !== 1) errors.push("deprecations.json: version must be 1");
  if (!Array.isArray(ledger.entries)) return [...errors, "deprecations.json: entries must be an array"];
  ledger.entries.forEach((entry, idx) => {
    const label = `deprecations.json entries[${idx}]`;
    if (!entry.page?.trim()) errors.push(`${label}: page is required`);
    if (!entry.metric?.trim()) errors.push(`${label}: metric is required`);
    if (!entry.reason?.trim()) errors.push(`${label}: reason (rationale) is required`);
    if (!entry.approved_by?.trim()) errors.push(`${label}: approved_by is required`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? "")) errors.push(`${label}: date must be YYYY-MM-DD`);
  });
  return errors;
}

/** Parse headings with levels and renderer-compatible anchors (duplicate suffixes). */
function extractHeadingMetrics(body: string): WikiHeadingMetric[] {
  const out: WikiHeadingMetric[] = [];
  const seen = new Map<string, number>();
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
    if (!m) continue;
    const text = m[2];
    const base = wikiHeadingSlug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ level: m[1].length, text, anchor: n === 0 ? base : `${base}-${n}` });
  }
  return out;
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  if (!line.includes("|") && !line.includes("-")) return false;
  const cells = splitTableCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")));
}

function extractTables(body: string): WikiTableMetric[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const tables: WikiTableMetric[] = [];
  let fence: { char: string; len: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMark = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMark) {
      const char = fenceMark[1][0];
      if (fence === null) fence = { char, len: fenceMark[1].length };
      else if (fence.char === char && fenceMark[1].length >= fence.len) fence = null;
      continue;
    }
    if (fence) continue;
    if (!line.includes("|") || i + 1 >= lines.length || !isTableSeparator(lines[i + 1])) continue;
    const header = splitTableCells(line);
    let rows = 0;
    let j = i + 2;
    while (j < lines.length && lines[j].trim() !== "" && lines[j].includes("|")) {
      if (/^ {0,3}(`{3,}|~{3,})/.test(lines[j])) break;
      rows += 1;
      j += 1;
    }
    tables.push({ header, rows, columns: header.length });
    i = j - 1;
  }
  return tables;
}

function analyzeBodyMetrics(
  slug: string,
  raw: string,
  captureIdsByPage?: ReadonlyMap<string, string[]>,
): WikiPageMetrics {
  const normalized = raw.replace(/\r\n/g, "\n");
  const { attrs, body } = parseFrontmatter(raw);
  const headings = extractHeadingMetrics(body);
  const links = classifyPageLinks(body);
  const callouts: Record<string, number> = {};
  let codeBlocks = 0;
  let checklistItems = 0;
  let faqItems = 0;
  let fence: { char: string; len: number } | null = null;
  for (const line of body.split("\n")) {
    const fenceMark = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMark) {
      const char = fenceMark[1][0];
      if (fence === null) {
        fence = { char, len: fenceMark[1].length };
        codeBlocks += 1;
      } else if (fence.char === char && fenceMark[1].length >= fence.len) {
        fence = null;
      }
      continue;
    }
    if (fence) continue;
    const callout = line.trim().match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/);
    if (callout) callouts[callout[1]] = (callouts[callout[1]] ?? 0) + 1;
    if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(line)) checklistItems += 1;
    if (/^\*\*Q[.:]\s/.test(line.trim())) faqItems += 1;
  }
  const tables = extractTables(body);
  const title = headings.find((h) => h.level === 1)?.text ?? "";
  const manualLinks = [...new Set(links.outsideMd.filter((t) => t.includes("../manuals/")))].sort();
  const images = [...new Set(links.images)].sort();
  const fmCaptureIds = Array.isArray(attrs.capture_ids) ? (attrs.capture_ids as string[]).map(String) : [];
  const manifestCaptureIds = captureIdsByPage?.get(slug) ?? [];
  // Change-history entries: the change-history page is identified by its legacy
  // `82-` slug or by a translated page's `counterpart`/`id` frontmatter pointing
  // at that canonical id, so ASCII-slugged en/ja pages count the same way.
  const isChangeHistoryPage = [slug, attrs.counterpart, attrs.id].some(
    (value) => typeof value === "string" && /^82-/.test(value.trim()),
  );
  return {
    slug,
    title,
    frontmatter: attrs,
    lineCount: normalized.split("\n").length,
    headings,
    anchors: headings.map((h) => h.anchor),
    anchorLinks: [...new Set(links.anchors.map((a) => a.anchor))].sort(),
    tables,
    callouts: Object.fromEntries(Object.entries(callouts).sort(([a], [b]) => a.localeCompare(b))),
    codeBlocks,
    checklistItems,
    faqItems,
    troubleshootingItems: headings.filter((h) => h.level === 3).length,
    changeHistoryEntries: isChangeHistoryPage ? tables.reduce((sum, t) => sum + t.rows, 0) : 0,
    internalLinks: [...new Set(links.internalMd)].sort(),
    internalLinkCount: links.internalMd.length,
    manualLinks,
    images,
    captureIds: [...new Set([...fmCaptureIds, ...manifestCaptureIds])].sort(),
  };
}

export function analyzeWikiPage(
  slug: string,
  raw: string,
  captureIdsByPage?: ReadonlyMap<string, string[]>,
): WikiPageMetrics {
  return analyzeBodyMetrics(slug, raw, captureIdsByPage);
}

function captureMapFromManifest(manifest: { captures?: CaptureEntry[] }): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const entry of manifest.captures ?? []) {
    if (!entry.page) continue;
    const slug = entry.page.replace(/\.md$/, "");
    const list = map.get(slug) ?? [];
    list.push(entry.id);
    map.set(slug, list);
  }
  return map;
}

export function loadCaptureManifest(wikiDir: string): { captures?: CaptureEntry[]; [key: string]: unknown } {
  const path = join(wikiDir, "capture-manifest.json");
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf-8")) as { captures?: CaptureEntry[]; [key: string]: unknown };
}

/** Build the deterministic baseline object from a ko wiki directory. */
export function buildWikiBaseline(wikiDir: string = KO_DIR): WikiBaseline {
  const manifest = loadCaptureManifest(wikiDir);
  const captureMap = captureMapFromManifest(manifest);
  const pageFiles = readdirSync(wikiDir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .sort();
  const pages: Record<string, WikiPageMetrics> = {};
  for (const file of pageFiles) {
    const slug = file.replace(/\.md$/, "");
    pages[slug] = analyzeWikiPage(slug, readFileSync(join(wikiDir, file), "utf-8"), captureMap);
  }
  const imageDir = join(wikiDir, "images");
  const images = existsSync(imageDir)
    ? readdirSync(imageDir)
        .filter((f) => f.endsWith(".png"))
        .sort()
    : [];
  const entries: CaptureEntry[] = (manifest.captures ?? [])
    .map((entry) => ({
      id: entry.id,
      file: entry.file,
      ...(entry.page ? { page: entry.page } : {}),
      ...(entry.caption ? { caption: entry.caption } : {}),
      ...(entry.url ? { url: entry.url } : {}),
      ...(entry.as ? { as: entry.as } : {}),
      ...(entry.state ? { state: entry.state } : {}),
      ...(entry.skip ? { skip: entry.skip } : {}),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    version: 1,
    generated_by: "scripts/co-newbiz/wiki-baseline.ts",
    source: "docs/wiki/ko",
    pageCount: Object.keys(pages).length,
    imageCount: images.length,
    captureEntryCount: entries.length,
    pages,
    captures: { images, entries },
  };
}

/** Analyze a current locale wiki tree into the same metric shape as the baseline. */
export function analyzeWikiTree(
  wikiDir: string,
  captureManifestDir: string = wikiDir,
): Record<string, WikiPageMetrics> {
  const manifest = loadCaptureManifest(captureManifestDir);
  const captureMap = captureMapFromManifest(manifest);
  const pageFiles = readdirSync(wikiDir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .sort();
  const out: Record<string, WikiPageMetrics> = {};
  for (const file of pageFiles) {
    const slug = file.replace(/\.md$/, "");
    out[slug] = analyzeWikiPage(slug, readFileSync(join(wikiDir, file), "utf-8"), captureMap);
  }
  return out;
}

function headingKey(h: WikiHeadingMetric): string {
  return `${h.level}:${h.text}`;
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) map.set(key(item), (map.get(key(item)) ?? 0) + 1);
  return map;
}

/**
 * Compare one current page's structural metrics against a baseline page.
 * `sameLocale` enables text/header/link-set checks for the master tree; other
 * locales compare locale-neutral structural counts and image coverage.
 */
export function comparePageMetrics(
  page: string,
  baseline: WikiPageMetrics,
  current: WikiPageMetrics,
  options: { sameLocale: boolean },
): ParityResult {
  const findings: ParityFinding[] = [];
  const warnings: ParityFinding[] = [];
  const push = (metric: string, b: unknown, c: unknown, message: string): void => {
    findings.push({ page, metric, baseline: b, current: c, message });
  };

  // Headings: same-locale preserves exact heading multiset; other locales preserve per-level counts.
  if (options.sameLocale) {
    const baseHeadings = countBy(baseline.headings, headingKey);
    const curHeadings = countBy(current.headings, headingKey);
    for (const [key, count] of baseHeadings) {
      const have = curHeadings.get(key) ?? 0;
      if (have < count) {
        push(
          "heading",
          key,
          have,
          `missing heading "${key.split(":").slice(1).join(":")}" (baseline ${count}, current ${have})`,
        );
      }
    }
  } else {
    const levels = [1, 2, 3, 4, 5, 6];
    for (const level of levels) {
      const baseCount = baseline.headings.filter((h) => h.level === level).length;
      const curCount = current.headings.filter((h) => h.level === level).length;
      if (curCount < baseCount) push(`heading-h${level}`, baseCount, curCount, `H${level} heading count reduced`);
    }
  }

  // Anchors: same-locale keeps every heading anchor; other locales keep the count.
  if (options.sameLocale) {
    const baseAnchors = countBy(baseline.anchors, (a) => a);
    const curAnchors = countBy(current.anchors, (a) => a);
    for (const [anchor, count] of baseAnchors) {
      const have = curAnchors.get(anchor) ?? 0;
      if (have < count) push("anchor", anchor, have, `missing anchor #${anchor}`);
    }
  } else if (current.anchors.length < baseline.anchors.length) {
    push("anchors", baseline.anchors.length, current.anchors.length, "heading anchor count reduced");
  }

  // Tables: each baseline table needs a matching current table (same columns/header for ko, rows >= baseline).
  const used = new Set<number>();
  for (const baseTable of baseline.tables) {
    const idx = current.tables.findIndex((table, i) => {
      if (used.has(i)) return false;
      if (table.columns !== baseTable.columns) return false;
      if (table.rows < baseTable.rows) return false;
      if (options.sameLocale) {
        if (table.header.length !== baseTable.header.length) return false;
        if (table.header.some((cell, ci) => cell !== baseTable.header[ci])) return false;
      }
      return true;
    });
    if (idx < 0) {
      push(
        "table",
        { columns: baseTable.columns, rows: baseTable.rows, header: baseTable.header },
        null,
        `table not preserved (columns=${baseTable.columns}, rows=${baseTable.rows})`,
      );
    } else {
      used.add(idx);
    }
  }

  for (const [kind, count] of Object.entries(baseline.callouts)) {
    const have = current.callouts[kind] ?? 0;
    if (have < count) push(`callout:${kind}`, count, have, `callout [!${kind}] count reduced`);
  }
  if (current.codeBlocks < baseline.codeBlocks) {
    push("codeBlocks", baseline.codeBlocks, current.codeBlocks, "code block count reduced");
  }
  if (current.checklistItems < baseline.checklistItems) {
    push("checklistItems", baseline.checklistItems, current.checklistItems, "checklist item count reduced");
  }
  if (current.faqItems < baseline.faqItems) {
    push("faqItems", baseline.faqItems, current.faqItems, "FAQ item count reduced");
  }
  if (current.troubleshootingItems < baseline.troubleshootingItems) {
    push(
      "troubleshootingItems",
      baseline.troubleshootingItems,
      current.troubleshootingItems,
      "troubleshooting (H3) item count reduced",
    );
  }
  if (current.changeHistoryEntries < baseline.changeHistoryEntries) {
    push(
      "changeHistoryEntries",
      baseline.changeHistoryEntries,
      current.changeHistoryEntries,
      "change-history entry count reduced",
    );
  }
  if (options.sameLocale) {
    const curManual = new Set(current.manualLinks);
    for (const link of baseline.manualLinks) {
      if (!curManual.has(link)) push("manualLink", link, null, `manual link removed: ${link}`);
    }
    const curInternal = new Set(current.internalLinks);
    for (const link of baseline.internalLinks) {
      if (!curInternal.has(link)) push("internalLink", link, null, `internal link removed: ${link}`);
    }
  } else if (current.manualLinks.length < baseline.manualLinks.length) {
    push("manualLinks", baseline.manualLinks.length, current.manualLinks.length, "manual link count reduced");
  }
  if (current.internalLinkCount < baseline.internalLinkCount) {
    push("internalLinkCount", baseline.internalLinkCount, current.internalLinkCount, "internal link count reduced");
  }
  const curImages = new Set(current.images);
  for (const image of baseline.images) {
    if (!curImages.has(image)) push("image", image, null, `image reference removed: ${image}`);
  }
  if (options.sameLocale) {
    const curCaptures = new Set(current.captureIds);
    for (const id of baseline.captureIds) {
      if (!curCaptures.has(id)) push("captureId", id, null, `capture id removed: ${id}`);
    }
  }
  // Line counts are warning-only (ko-vs-ko), never a failure.
  if (options.sameLocale && current.lineCount < baseline.lineCount) {
    warnings.push({
      page,
      metric: "lineCount",
      baseline: baseline.lineCount,
      current: current.lineCount,
      message: `line count below baseline (warning only): ${baseline.lineCount} → ${current.lineCount}`,
    });
  }
  return { findings, warnings };
}

const METRIC_PAGE = "page";

/** Apply the deprecation ledger: matching findings are recorded as approved exceptions. */
export function applyDeprecations(
  findings: readonly ParityFinding[],
  ledger: DeprecationLedger,
): { open: ParityFinding[]; deprecated: ParityFinding[] } {
  const open: ParityFinding[] = [];
  const deprecated: ParityFinding[] = [];
  for (const finding of findings) {
    const matched = ledger.entries.some(
      (entry) =>
        (entry.page === finding.page || entry.page === "*" || entry.page === METRIC_PAGE) &&
        (entry.metric === finding.metric || entry.metric === "*") &&
        entry.reason.trim() !== "" &&
        entry.approved_by.trim() !== "" &&
        /^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? ""),
    );
    if (matched) deprecated.push(finding);
    else open.push(finding);
  }
  return { open, deprecated };
}

function main(): void {
  const check = process.argv.includes("--check");
  if (!check) {
    const baseline = buildWikiBaseline(KO_DIR);
    mkdirSync(BASELINE_DIR, { recursive: true });
    writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(
      `wiki baseline written: ${Object.keys(baseline.pages).length} pages, ${baseline.imageCount} images, ${baseline.captureEntryCount} capture entries`,
    );
    return;
  }
  if (!existsSync(BASELINE_PATH)) {
    console.error(`missing baseline: ${BASELINE_PATH}`);
    process.exit(1);
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf-8")) as WikiBaseline;
  const ledger = loadDeprecations();
  const ledgerErrors = validateDeprecationLedger(ledger);
  if (ledgerErrors.length > 0) {
    for (const err of ledgerErrors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const current = analyzeWikiTree(KO_DIR);
  const findings: ParityFinding[] = [];
  const warnings: ParityFinding[] = [];
  for (const [slug, basePage] of Object.entries(baseline.pages)) {
    const curPage = current[slug];
    if (!curPage) {
      findings.push({ page: slug, metric: "page", baseline: slug, current: null, message: "page missing" });
      continue;
    }
    const result = comparePageMetrics(slug, basePage, curPage, { sameLocale: true });
    findings.push(...result.findings);
    warnings.push(...result.warnings);
  }
  const { open, deprecated } = applyDeprecations(findings, ledger);
  for (const warning of warnings) console.warn(`[wiki-baseline] warning ${warning.page}: ${warning.message}`);
  for (const finding of open) console.error(`[wiki-baseline] ${finding.page}: ${finding.metric} — ${finding.message}`);
  console.log(
    `wiki baseline check: ${open.length} open findings, ${deprecated.length} deprecated, ${warnings.length} warnings`,
  );
  if (open.length > 0) process.exit(1);
}

if (import.meta.main) main();
