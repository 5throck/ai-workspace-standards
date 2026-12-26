#!/usr/bin/env bun
/**
 * Common responsibility and disclaimer notice: one marked block per README.
 * @version 1.0.0
 * v1.0.0 (2026-12-26, design docs/designs/2026-12-26-project-disclaimer-delivery-design.md)
 *
 * The source is the marked block in templates/common/README.md and README_ko.md.
 * upgrade-project.ts and new-project.ts write it into a project's README pair;
 * `--templates` writes it into the template READMEs. Project text is safe: a
 * write happens only at the end of a file or between one valid marker pair.
 *
 * Usage: bun scripts/sync-disclaimer.ts --templates
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { computeContentHash } from "./verify-readme-sync.ts";

export const README_PAIR = ["README.md", "README_ko.md"] as const;
export type ReadmeName = (typeof README_PAIR)[number];

/** Template files that carry a copy besides each variant's README pair. */
export const README_TEMPLATES: Record<ReadmeName, string> = {
  "README.md": "common/docs/README.template.md",
  "README_ko.md": "common/docs/README_ko.template.md",
};

export type DisclaimerResult =
  "inserted" | "updated" | "current" | "held-edited" | "held-own-notice" | "held-malformed" | "held-pair";

export interface SourceBlock {
  /** Text between the markers, LF line endings, one trailing newline per line. */
  inner: string;
  hash: string;
}

const START_RE = /^<!-- COMMON-DISCLAIMER:START sha256=([0-9a-f]{12}) -->\s*$/;
const END_RE = /^<!-- COMMON-DISCLAIMER:END -->\s*$/;
const MARKER_RE = /^\s*<!--\s*COMMON-DISCLAIMER:/;
// A heading that announces a notice of the project's own. The general words
// "responsibility" / "책임" alone are not matched: they head role sections.
const NOTICE_RE = /disclaimer|limitation of liability|면책|책임\s*(의\s*)?(제한|한계)/i;

export function blockHash(inner: string): string {
  return createHash("sha256").update(inner.replace(/\r\n/g, "\n"), "utf-8").digest("hex").slice(0, 12);
}

interface Parsed {
  /** Lines with their terminators; joining them gives the input back. */
  lines: string[];
  starts: number[];
  ends: number[];
  badMarker: boolean;
  openFence: boolean;
  /** Line indexes of headings that match NOTICE_RE. */
  notices: number[];
}

function parse(text: string): Parsed {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const out: Parsed = { lines, starts: [], ends: [], badMarker: false, openFence: false, notices: [] };
  let fence = "";
  let previous = "";
  lines.forEach((raw, i) => {
    const line = raw.replace(/^﻿/, "").replace(/\r?\n$/, "");
    const mark = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (mark && mark[1].startsWith(fence) && mark[2].trim() === "") fence = "";
      previous = "";
      return;
    }
    if (mark) {
      fence = mark[1];
      previous = "";
      return;
    }
    if (MARKER_RE.test(line)) {
      if (START_RE.test(line)) out.starts.push(i);
      else if (END_RE.test(line)) out.ends.push(i);
      else out.badMarker = true;
    }
    const atx = line.match(/^ {0,3}#{1,6}\s+(.*)$/);
    if (atx && NOTICE_RE.test(atx[1])) out.notices.push(i);
    // Setext heading: a paragraph line underlined with = or -.
    if (/^ {0,3}(=+|-+)\s*$/.test(line) && previous && NOTICE_RE.test(previous)) out.notices.push(i - 1);
    previous = /^\s*([#>|*+-]|<!--)/.test(line) ? "" : line.trim();
  });
  out.openFence = fence !== "";
  return out;
}

function hasOneBlock(p: Parsed): boolean {
  return !p.badMarker && p.starts.length === 1 && p.ends.length === 1 && p.starts[0] < p.ends[0];
}

function innerOf(p: Parsed): string {
  return p.lines
    .slice(p.starts[0] + 1, p.ends[0])
    .join("")
    .replace(/\r\n/g, "\n");
}

/** The block a README carries, or null when it has not exactly one marker pair. */
export function readBlock(text: string): (SourceBlock & { markerHash: string; noticeOutside: boolean }) | null {
  const p = parse(text);
  if (!hasOneBlock(p)) return null;
  const inner = innerOf(p);
  return {
    inner,
    hash: blockHash(inner),
    markerHash: p.lines[p.starts[0]].match(START_RE)?.[1] ?? "",
    noticeOutside: p.notices.some((i) => i < p.starts[0] || i > p.ends[0]),
  };
}

function renderBlock(source: SourceBlock, eol: string): string {
  return [
    `<!-- COMMON-DISCLAIMER:START sha256=${source.hash} -->`,
    ...source.inner.replace(/\n$/, "").split("\n"),
    "<!-- COMMON-DISCLAIMER:END -->",
  ].join(eol);
}

/**
 * Place the source block in one README text.
 * `replaceEdited` is for template files only, where the source is authoritative.
 */
export function applyDisclaimer(
  text: string,
  source: SourceBlock,
  opts: { replaceEdited?: boolean } = {},
): { result: DisclaimerResult; text: string } {
  const p = parse(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (p.starts.length === 0 && p.ends.length === 0 && !p.badMarker) {
    // An open fence would swallow the block, and the next run would add it again.
    if (p.openFence) return { result: "held-malformed", text };
    if (p.notices.length > 0) return { result: "held-own-notice", text };
    const gap = text === "" || text.endsWith(`${eol}${eol}`) ? "" : text.endsWith("\n") ? eol : `${eol}${eol}`;
    return { result: "inserted", text: `${text}${gap}${renderBlock(source, eol)}${eol}` };
  }
  if (!hasOneBlock(p)) return { result: "held-malformed", text };
  const [start, end] = [p.starts[0], p.ends[0]];
  const markerHash = p.lines[start].match(START_RE)?.[1] ?? "";
  const inner = innerOf(p);
  if (inner === source.inner && (!opts.replaceEdited || markerHash === source.hash)) {
    return { result: "current", text };
  }
  if (!opts.replaceEdited && blockHash(inner) !== markerHash) return { result: "held-edited", text };
  const tail = p.lines[end].match(/\r?\n$/)?.[0] ?? "";
  const next = [...p.lines.slice(0, start), renderBlock(source, eol) + tail, ...p.lines.slice(end + 1)].join("");
  return { result: "updated", text: next };
}

export function isHeld(result: DisclaimerResult): boolean {
  return result.startsWith("held-");
}

/** The source blocks of templates/common; a language without one is absent. */
export function readSourceBlocks(commonDir: string): Partial<Record<ReadmeName, SourceBlock>> {
  const sources: Partial<Record<ReadmeName, SourceBlock>> = {};
  for (const name of README_PAIR) {
    const path = join(commonDir, name);
    if (!existsSync(path)) continue;
    const block = readBlock(readFileSync(path, "utf-8"));
    if (block) sources[name] = { inner: block.inner, hash: block.hash };
  }
  return sources;
}

const HASH_FIELD: Record<ReadmeName, string> = {
  "README.md": "content_hash",
  "README_ko.md": "translated_from_hash",
};

function frontmatterField(text: string, key: string): string | null {
  const fm = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0];
  return fm?.match(new RegExp(`^${key}:[ \\t]*([^\\r\\n]*?)[ \\t]*\\r?$`, "m"))?.[1] ?? null;
}

function setFrontmatterField(path: string, key: string, value: string): void {
  const text = readFileSync(path, "utf-8");
  writeFileSync(path, text.replace(new RegExp(`^(${key}:[ \\t]*)[^\\r\\n]*`, "m"), `$1${value}`), "utf-8");
}

/** Which hash fields of the pair in `dir` are valid now. */
function validHashes(dir: string): { en: boolean; ko: boolean } {
  const enPath = join(dir, "README.md");
  const koPath = join(dir, "README_ko.md");
  if (!existsSync(enPath)) return { en: false, ko: false };
  const stored = frontmatterField(readFileSync(enPath, "utf-8"), HASH_FIELD["README.md"]);
  const en = stored !== null && stored === computeContentHash(enPath);
  const ko =
    en && existsSync(koPath) && frontmatterField(readFileSync(koPath, "utf-8"), HASH_FIELD["README_ko.md"]) === stored;
  return { en, ko };
}

function writeHashes(dir: string, fields: { en: boolean; ko: boolean }): ReadmeName[] {
  const enPath = join(dir, "README.md");
  const touched: ReadmeName[] = [];
  if (!fields.en && !fields.ko) return touched;
  const hash = computeContentHash(enPath);
  for (const name of README_PAIR) {
    if (!(name === "README.md" ? fields.en : fields.ko)) continue;
    const path = join(dir, name);
    const stored = frontmatterField(readFileSync(path, "utf-8"), HASH_FIELD[name]);
    // A missing field is not added, and PLACEHOLDER means tracking is off (ADR-0013).
    if (stored === null || stored === "PLACEHOLDER" || stored === hash) continue;
    setFrontmatterField(path, HASH_FIELD[name], hash);
    touched.push(name);
  }
  return touched;
}

export interface DeliveryRow {
  file: ReadmeName;
  result: DisclaimerResult;
  /** True when the file is (or in a dry run would be) rewritten. */
  changed: boolean;
}

/**
 * Deliver the block to a project's README pair. Missing files are not created.
 * If either file is held, neither is written. A hash field is refreshed only if
 * it was valid before; a stale one stays stale so an old translation shows.
 */
export function deliverDisclaimer(
  projectDir: string,
  commonDir: string,
  opts: { write: boolean; today: string },
): DeliveryRow[] {
  const sources = readSourceBlocks(commonDir);
  const planned = README_PAIR.flatMap((file) => {
    const source = sources[file];
    const path = join(projectDir, file);
    if (!source || !existsSync(path)) return [];
    return [{ file, path, ...applyDisclaimer(readFileSync(path, "utf-8"), source) }];
  });
  const held = planned.some((p) => isHeld(p.result));
  const rows: DeliveryRow[] = planned.map((p) => {
    const writes = p.result === "inserted" || p.result === "updated";
    return { file: p.file, result: held && writes ? "held-pair" : p.result, changed: writes && !held };
  });
  if (!opts.write) return rows;

  const valid = validHashes(projectDir);
  for (const p of planned) {
    if (!rows.find((r) => r.file === p.file)?.changed) continue;
    // Stamp the date the commit hook would stamp, before the hash is taken.
    const text =
      p.file === "README.md"
        ? p.text.replace(/Last Updated: \d{4}-\d{2}-\d{2}/g, `Last Updated: ${opts.today}`)
        : p.text;
    writeFileSync(p.path, text, "utf-8");
  }
  if (rows.some((r) => r.changed)) {
    for (const file of writeHashes(projectDir, valid)) {
      const row = rows.find((r) => r.file === file);
      if (row) row.changed = true;
    }
  }
  return rows;
}

/** Write the source block into every template README. Returns changed and held paths. */
export function syncTemplates(templatesDir: string): { changed: string[]; held: string[] } {
  const commonDir = join(templatesDir, "common");
  const sources = readSourceBlocks(commonDir);
  const changed: string[] = [];
  const held: string[] = [];
  const missing = README_PAIR.filter((name) => !sources[name]);
  if (missing.length > 0) return { changed, held: missing.map((name) => `common/${name} (no source block)`) };

  const write = (rel: string, name: ReadmeName): void => {
    const path = join(templatesDir, rel);
    if (!existsSync(path)) return;
    const res = applyDisclaimer(readFileSync(path, "utf-8"), sources[name] as SourceBlock, { replaceEdited: true });
    if (isHeld(res.result)) held.push(`${rel} (${res.result})`);
    else if (res.result !== "current") {
      writeFileSync(path, res.text, "utf-8");
      changed.push(rel);
    }
  };
  const refresh = (dir: string, fields: { en: boolean; ko: boolean }): void => {
    for (const name of writeHashes(join(templatesDir, dir), fields)) {
      if (!changed.includes(`${dir}/${name}`)) changed.push(`${dir}/${name}`);
    }
  };

  // The source pair: its marker hash is restamped after an edit of the text, so
  // its hash fields are refreshed even though that edit made them stale.
  const sourceBefore = changed.length;
  for (const name of README_PAIR) write(`common/${name}`, name);
  const enStored = frontmatterField(readFileSync(join(commonDir, "README.md"), "utf-8"), "content_hash");
  const edited = changed.length > sourceBefore || enStored !== computeContentHash(join(commonDir, "README.md"));
  if (edited) refresh("common", { en: true, ko: true });

  for (const name of README_PAIR) write(README_TEMPLATES[name], name);
  for (const variant of templateVariants(templatesDir)) {
    const valid = validHashes(join(templatesDir, variant));
    for (const name of README_PAIR) write(`${variant}/${name}`, name);
    refresh(variant, valid);
  }
  return { changed, held };
}

function templateVariants(templatesDir: string): string[] {
  return readdirSync(templatesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith("co-"))
    .map((e) => e.name)
    .sort();
}

/**
 * Template READMEs that do not carry the source block exactly (validate-templates WS-13).
 * A missing variant README is another check's job; a missing source block is reported.
 */
export function findTemplateDrift(templatesDir: string): { rel: string; problem: string }[] {
  const drift: { rel: string; problem: string }[] = [];
  for (const name of README_PAIR) {
    const sourcePath = join(templatesDir, "common", name);
    const source = existsSync(sourcePath) ? readBlock(readFileSync(sourcePath, "utf-8")) : null;
    if (!source || source.markerHash !== source.hash || source.noticeOutside) {
      drift.push({ rel: `common/${name}`, problem: "has no valid COMMON-DISCLAIMER source block" });
      continue;
    }
    for (const rel of [...templateVariants(templatesDir).map((v) => `${v}/${name}`), README_TEMPLATES[name]]) {
      const path = join(templatesDir, rel);
      if (!existsSync(path)) continue;
      const block = readBlock(readFileSync(path, "utf-8"));
      if (!block) drift.push({ rel, problem: "lacks the COMMON-DISCLAIMER block (or its markers are broken)" });
      else if (block.inner !== source.inner || block.markerHash !== source.hash) {
        drift.push({ rel, problem: "carries a COMMON-DISCLAIMER block that differs from templates/common" });
      } else if (block.noticeOutside) {
        drift.push({ rel, problem: "has a disclaimer heading outside the COMMON-DISCLAIMER block" });
      }
    }
  }
  return drift;
}

if (import.meta.main) {
  if (!process.argv.includes("--templates")) {
    console.error("Usage: bun scripts/sync-disclaimer.ts --templates");
    process.exit(2);
  }
  const { changed, held } = syncTemplates(resolve(import.meta.dir, "..", "templates"));
  for (const rel of changed) console.log(`  UPDATED templates/${rel}`);
  for (const rel of held) console.error(`  HELD    templates/${rel}`);
  console.log(`disclaimer sync: ${changed.length} updated, ${held.length} held`);
  if (held.length > 0) process.exit(1);
}
