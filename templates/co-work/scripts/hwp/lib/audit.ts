#!/usr/bin/env bun
/**
 * audit.ts — adapter-side structural + style audit for an HWPX deliverable.
 * @version 1.0.0
 *
 * Why this exists: `rhwp convert --verify` proves the IR is unchanged, and
 * `kordoc validate` proves the package is structurally sound — neither says a
 * word about what a template leaked into the finished document. Two classes of
 * defect survive both gates because they are *valid* documents:
 *
 *  1. Template residue — sample URLs, hint sentences and placeholder marks that
 *     the authoring template carried and the fill step never replaced. In the
 *     HWPX they are ordinary runs; in print they are the first thing a recipient
 *     notices. They are almost always styled differently from the body (a
 *     non-black textColor, most often red), so colour is a reliable tell.
 *  2. Style drift — italic runs and off-body font sizes introduced by copying
 *     content in from another document.
 *
 * This module reads the package directly (fflate) and answers with data: counts,
 * colour/italic findings with samples, and a size histogram. It needs no external
 * binary, so it runs in CI where the pinned kordoc/rhwp installs are absent.
 *
 * What it deliberately does NOT do: page count, blank-page detection and
 * overflow detection all require layout. Those belong to the rhwp export / real
 * Hancom acceptance step (see references/hwpx-layout-pitfalls.md in the skill).
 */

import { existsSync, readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { GateFailureError, UsageError } from "./errors.ts";

export type FindingKind = "non-black-text" | "italic-text" | "size-outlier" | "denied-text";

export interface AuditFinding {
  kind: FindingKind;
  /** charPr that produced the finding (null for text-level findings). */
  charPrId: string | null;
  detail: string;
  /** Number of runs carrying the style (or occurrences, for text findings). */
  runs: number;
  /** Distinct truncated text samples — enough to locate the run in the document. */
  samples: string[];
}

export interface AuditCounts {
  sections: number;
  paragraphs: number;
  characters: number;
  tables: number;
  /** Cells with colSpan > 1 or rowSpan > 1. */
  mergedCells: number;
  /** Tables whose ancestor is a table cell (nested tables). */
  nestedTables: number;
  images: number;
}

export interface AuditOptions {
  input: string;
  /** Expected body size in HWPUNIT (10pt = 1000). Default 1000. */
  bodySize?: number;
  /** Substrings that must not appear anywhere in the text (template residue). */
  deny?: string[];
  /** Characters kept per sample. Default 40. */
  sampleChars?: number;
}

export interface AuditResult {
  input: string;
  /** False when a BLOCKING finding exists (non-black text, italic, denied text). */
  ok: boolean;
  bodySize: number;
  counts: AuditCounts;
  /** Font-size histogram of used charPr styles, ascending by size. */
  sizes: { size: number; runs: number }[];
  findings: AuditFinding[];
  warnings: string[];
}

const BLACK = "#000000";
const TRANSPARENT = "#FFFFFFFF";

type XmlNode = Record<string, unknown>;

interface CharPr {
  id: string;
  height: number;
  color: string;
  italic: boolean;
}

/** Attribute bag of a preserveOrder node. */
function attrsOf(node: XmlNode): Record<string, string> {
  return (node[":@"] ?? {}) as Record<string, string>;
}

/** Tag name of a preserveOrder entry (the single non-":@" key). */
function tagOf(node: XmlNode): string | null {
  for (const key of Object.keys(node)) if (key !== ":@") return key;
  return null;
}

/** Text carried directly by a run — its own <hp:t> children only.
 *  Nested content (a table inside a run) has its own run elements; including it
 *  here would double-count both characters and samples. */
function directText(node: XmlNode, tag: string): string {
  const children = (node[tag] ?? []) as XmlNode[];
  let out = "";
  for (const child of children) {
    if (tagOf(child) !== "t") continue;
    const texts = (child["t"] ?? []) as XmlNode[];
    for (const t of texts) if (typeof t["#text"] === "string") out += t["#text"];
  }
  return out;
}

interface WalkState {
  insideCell: boolean;
  paragraphDepth: number;
}

/** Depth-first walk over a preserveOrder tree, carrying cell context. */
function walk(nodes: unknown, state: WalkState, visit: (tag: string, node: XmlNode, state: WalkState) => void): void {
  if (!Array.isArray(nodes)) return;
  for (const raw of nodes) {
    const node = raw as XmlNode;
    const tag = tagOf(node);
    if (tag === null) continue;
    const next: WalkState = {
      insideCell: state.insideCell || tag === "tc",
      paragraphDepth: state.paragraphDepth + (tag === "p" ? 1 : 0),
    };
    visit(tag, node, next);
    walk(node[tag], next, visit);
  }
}

function parseXml(xml: string): XmlNode[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
    preserveOrder: true,
    trimValues: false,
    parseTagValue: false,
    parseAttributeValue: false,
  });
  return parser.parse(xml) as XmlNode[];
}

function readCharPrs(headerXml: string): Map<string, CharPr> {
  const out = new Map<string, CharPr>();
  walk(parseXml(headerXml), { insideCell: false, paragraphDepth: 0 }, (tag, node) => {
    if (tag !== "charPr") return;
    const a = attrsOf(node);
    const id = a["@_id"];
    if (!id) return;
    const children = (node[tag] ?? []) as XmlNode[];
    out.set(id, {
      id,
      height: Number(a["@_height"] ?? "0"),
      color: (a["@_textColor"] ?? BLACK).toUpperCase(),
      italic: children.some((c) => tagOf(c) === "italic"),
    });
  });
  return out;
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`;
}

/**
 * Audit one HWPX package. Throws UsageError when the path is missing or is not
 * an HWPX (no Contents/section0.xml), and GateFailureError when `gate` is set
 * and a blocking finding exists.
 */
export function auditHwpx(opts: AuditOptions): AuditResult {
  const input = opts.input;
  if (!existsSync(input)) {
    throw new UsageError(`audit input not found: ${input}`, "Pass an existing .hwpx path.");
  }
  const bodySize = opts.bodySize ?? 1000;
  if (!Number.isFinite(bodySize) || bodySize <= 0) {
    throw new UsageError(`invalid --body-size: ${opts.bodySize}`, "Pass the body size in HWPUNIT (10pt = 1000).");
  }
  const sampleChars = opts.sampleChars ?? 40;
  const deny = (opts.deny ?? []).filter((s) => s.length > 0);

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(readFileSync(input)));
  } catch {
    throw new UsageError(`audit input is not a readable HWPX package: ${input}`, "Pass a .hwpx (OWPML zip) file.");
  }

  const sectionNames = Object.keys(entries)
    .filter((n) => /^Contents\/section\d+\.xml$/.test(n))
    .sort();
  if (sectionNames.length === 0) {
    throw new UsageError(
      `audit input has no Contents/section*.xml: ${input}`,
      "Pass an HWPX (OWPML) file; legacy .hwp binary is not supported by this audit.",
    );
  }

  const warnings: string[] = [];
  const headerEntry = entries["Contents/header.xml"];
  if (!headerEntry) {
    warnings.push("Contents/header.xml missing — colour/italic/size checks skipped.");
  }
  const charPrs = headerEntry ? readCharPrs(strFromU8(headerEntry)) : new Map<string, CharPr>();

  const counts: AuditCounts = {
    sections: sectionNames.length,
    paragraphs: 0,
    characters: 0,
    tables: 0,
    mergedCells: 0,
    nestedTables: 0,
    images: 0,
  };

  interface RunRecord { charPrId: string; text: string }
  const runs: RunRecord[] = [];

  for (const name of sectionNames) {
    walk(parseXml(strFromU8(entries[name]!)), { insideCell: false, paragraphDepth: 0 }, (tag, node, state) => {
      switch (tag) {
        case "p":
          counts.paragraphs += 1;
          break;
        case "tbl":
          counts.tables += 1;
          if (state.insideCell) counts.nestedTables += 1;
          break;
        case "cellSpan": {
          const a = attrsOf(node);
          if (Number(a["@_colSpan"] ?? "1") > 1 || Number(a["@_rowSpan"] ?? "1") > 1) counts.mergedCells += 1;
          break;
        }
        case "pic":
          counts.images += 1;
          break;
        case "run": {
          const id = attrsOf(node)["@_charPrIDRef"];
          if (id) runs.push({ charPrId: id, text: directText(node, tag) });
          break;
        }
        default:
          break;
      }
    });
  }

  counts.characters = runs.reduce((sum, r) => sum + r.text.length, 0);

  // ── style findings, grouped by the charPr that carries them ────────────────
  const byCharPr = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const list = byCharPr.get(r.charPrId) ?? [];
    list.push(r);
    byCharPr.set(r.charPrId, list);
  }

  const findings: AuditFinding[] = [];
  const sizeTally = new Map<number, number>();

  for (const [id, list] of byCharPr) {
    const cp = charPrs.get(id);
    if (!cp) continue; // header missing / dangling ref — already warned above
    sizeTally.set(cp.height, (sizeTally.get(cp.height) ?? 0) + list.length);
    const samples = [...new Set(list.map((r) => truncate(r.text, sampleChars)).filter((s) => s.length > 0))].slice(0, 3);

    if (cp.color !== BLACK && cp.color !== TRANSPARENT) {
      findings.push({
        kind: "non-black-text",
        charPrId: id,
        detail: `textColor ${cp.color} at ${cp.height / 100}pt`,
        runs: list.length,
        samples,
      });
    }
    if (cp.italic) {
      findings.push({ kind: "italic-text", charPrId: id, detail: `italic at ${cp.height / 100}pt`, runs: list.length, samples });
    }
    if (cp.height !== bodySize) {
      findings.push({
        kind: "size-outlier",
        charPrId: id,
        detail: `${cp.height / 100}pt vs body ${bodySize / 100}pt`,
        runs: list.length,
        samples,
      });
    }
  }

  for (const needle of deny) {
    const hits = runs.filter((r) => r.text.includes(needle));
    if (hits.length === 0) continue;
    findings.push({
      kind: "denied-text",
      charPrId: null,
      detail: `contains "${needle}"`,
      runs: hits.length,
      samples: [...new Set(hits.map((r) => truncate(r.text, sampleChars)))].slice(0, 3),
    });
  }

  const blocking = findings.filter((f) => f.kind !== "size-outlier");
  const ok = blocking.length === 0;
  const sizes = [...sizeTally.entries()].map(([size, n]) => ({ size, runs: n })).sort((a, b) => a.size - b.size);

  const result: AuditResult = {
    input,
    ok,
    bodySize,
    counts,
    sizes: sizes.sort((a, b) => b.runs - a.runs || a.size - b.size),
    findings,
    warnings,
  };

  if (opts.gate && !ok) {
    const summary = blocking.map((f) => `${f.kind}(${f.runs})`).join(", ");
    throw new GateFailureError(
      `HWPX audit gate FAILED — ${blocking.length} blocking finding(s): ${summary}`,
      "Replace template residue / restore body styling, then re-run audit. size-outlier findings are advisory and never block.",
      JSON.stringify({ findings: blocking }, null, 2),
    );
  }

  return result;
}
