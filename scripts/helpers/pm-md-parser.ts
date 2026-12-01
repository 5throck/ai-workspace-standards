#!/usr/bin/env bun
/**
 * PM.md Parser Helper
 *
 * Parses YAML frontmatter from pm.md files and extracts variant_overrides.
 * Handles both L0 (workspace root), L1 (templates/common), and L2 (templates/co-*) pm.md files.
 *
 * v1.2.0 (2026-12-02, U-20261201-002 — spec
 * docs/designs/2026-12-02-root-dependency-free-audit-chain-design.md): dropped
 * the js-yaml import — root scripts must be dependency-free (project root
 * package.json `dependencies: {}`, and the CI audit job installs only the root
 * manifest, so `bun scripts/audit.ts` failed with `Cannot find package 'js-yaml'`).
 * Replaced js-yaml with the in-file loadYamlSubset/dumpYamlSubset engine
 * covering the fleet frontmatter and governance YAML subset (plain/quoted
 * scalars, block lists, list-of-maps, nested maps, literal/folded block scalars,
 * flow collections). Behavior for all fleet frontmatter is unchanged.
 *
 * @version 1.2.0
 * @author automation-engineer
 *
 * Usage:
 *   import { parsePmMd, extractVariantOverrides } from './helpers/pm-md-parser.js';
 *
 *   const pmMdPath = 'templates/co-design/agents/pm.md';
 *   const parsed = parsePmMd(pmMdPath);
 *   const overrides = extractVariantOverrides(parsed.frontmatter);
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { readUTF8File, writeUTF8File } from "../lib/encoding-utils.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Minimal Dependency-Free YAML-Subset Engine (frontmatter-shaped)
// ─────────────────────────────────────────────────────────────────────────────
//
// Promoted from co-architect PR #429 (U-20261201-002): delivered audit-chain
// scripts must not import js-yaml because project CI audit jobs install only
// the root package.json (where dependencies are `{}`). This engine covers the
// YAML subset used across fleet agent/skill frontmatter and audit YAML inputs:
//
//   key: value                plain / 'single' / "double" scalars
//   key:                      nested block map or block list
//     - item
//   key: | / |- / |+          literal block scalars (clip / strip / keep)
//   key: > / >- / >+          folded block scalars (basic folding)
//   - key: value              list-of-maps entries (examples: blocks)
//   [a, b] / {k: v}           single-line flow collections
//
// Deliberately unsupported (none occur in fleet audit-chain YAML): anchors and
// aliases, tags, multi-document streams, multi-line flow collections,
// plain-scalar line continuation, and explicit indentation indicators.

export type YamlScalar = string | number | boolean | null;
export type YamlValue = YamlScalar | YamlValue[] | { [key: string]: YamlValue };

const BLOCK_SCALAR_RE = /^[|>][+-]?$/;

/** Extract the body of a leading quoted span; null when unterminated. */
function extractQuoted(s: string, q: "'" | '"'): string | null {
  let out = "";
  for (let k = 1; k < s.length; k++) {
    const ch = s[k];
    if (ch === "\\") {
      out += ch + (s[k + 1] ?? "");
      k++;
      continue;
    }
    if (ch === q) {
      if (q === "'" && s[k + 1] === "'") {
        out += "''";
        k++;
        continue;
      }
      return out;
    }
    out += ch;
  }
  return null;
}

/** Parse a scalar (plain / single-quoted / double-quoted). */
function parseScalar(raw: string): YamlScalar {
  const s = raw.trim();
  if (s === "") return null;
  if (s.startsWith("'")) {
    const body = extractQuoted(s, "'");
    if (body === null) throw new Error(`Unterminated single-quoted scalar: ${s.slice(0, 60)}`);
    return body.replace(/''/g, "'");
  }
  if (s.startsWith('"')) {
    const body = extractQuoted(s, '"');
    if (body === null) throw new Error(`Unterminated double-quoted scalar: ${s.slice(0, 60)}`);
    try {
      return JSON.parse(`"${body}"`) as YamlScalar;
    } catch {
      return body;
    }
  }
  // Plain scalar: strip a trailing comment (` #...`), then type-infer like the
  // YAML core schema. Dates and dotted versions stay strings (their shapes
  // never match the numeric grammar).
  const plain = s.replace(/\s+#.*$/, "").trimEnd();
  if (plain === "") return null;
  if (/^(?:~|null|Null|NULL)$/.test(plain)) return null;
  if (/^(?:true|True|TRUE)$/.test(plain)) return true;
  if (/^(?:false|False|FALSE)$/.test(plain)) return false;
  if (/^[+-]?\d+$/.test(plain)) return Number(plain);
  if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(plain)) return Number(plain);
  return plain;
}

/** Split `text` on commas at bracket depth 0 (quote-aware). */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = "";
  for (let k = 0; k < text.length; k++) {
    const ch = text[k];
    if (quote) {
      cur += ch;
      if (quote === "'" && ch === "'" && text[k + 1] === "'") {
        cur += "'";
        k++;
      } else if (ch === quote || (quote === '"' && ch === "\\")) {
        if (quote === '"' && ch === "\\") {
          cur += text[k + 1] ?? "";
          k++;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === "[" || ch === "{") {
      depth++;
      cur += ch;
    } else if (ch === "]" || ch === "}") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (quote) throw new Error(`Unterminated quote in flow collection: ${text.slice(0, 60)}`);
  parts.push(cur);
  return parts;
}

/** Strip a trailing `# comment` outside quotes/brackets. */
function stripTrailingComment(s: string): string {
  let quote: string | null = null;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (quote) {
      if (quote === "'" && ch === "'" && s[k + 1] === "'") {
        k++;
      } else if (quote === '"' && ch === "\\") {
        k++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "#" && (k === 0 || /\s/.test(s[k - 1]))) {
      return s.slice(0, k).trimEnd();
    }
  }
  return s.trimEnd();
}

/** Parse a single-line flow collection (`[...]` / `{...}`) or scalar. */
function parseFlow(text: string): YamlValue {
  const s = stripTrailingComment(text.trim());
  if (s.startsWith("[")) {
    if (!s.endsWith("]")) throw new Error(`Unsupported multi-line flow sequence: ${s.slice(0, 60)}`);
    const inner = s.slice(1, -1);
    if (inner.trim() === "") return [];
    return splitTop(inner)
      .map((p) => parseScalar(p.trim()))
      .filter((v) => v !== null || inner.trim() !== "");
  }
  if (s.startsWith("{")) {
    if (!s.endsWith("}")) throw new Error(`Unsupported multi-line flow mapping: ${s.slice(0, 60)}`);
    const inner = s.slice(1, -1);
    const map: Record<string, YamlValue> = {};
    if (inner.trim() === "") return map;
    for (const pair of splitTop(inner)) {
      const ci = pair.indexOf(":");
      if (ci === -1) throw new Error(`Malformed flow mapping entry: ${pair.trim().slice(0, 60)}`);
      const k = pair
        .slice(0, ci)
        .trim()
        .replace(/^["']|["']$/g, "");
      map[k] = parseScalar(pair.slice(ci + 1));
    }
    return map;
  }
  return parseScalar(s);
}

class YamlSubsetParser {
  private readonly lines: string[];
  private i = 0;

  constructor(text: string) {
    this.lines = text.split(/\r?\n/);
  }

  private indentOf(line: string): number {
    const m = line.match(/^[ ]*/);
    return m ? m[0].length : 0;
  }

  /** Next significant line index (non-blank, non-comment) at or after `from`. */
  private nextSignificant(from: number): number {
    for (let j = from; j < this.lines.length; j++) {
      const t = this.lines[j].trim();
      if (t === "" || t.startsWith("#")) continue;
      return j;
    }
    return -1;
  }

  /** Accumulate a quoted scalar that spans multiple lines (YAML folded quoting). */
  private readQuotedScalar(firstRaw: string): YamlScalar {
    const q = firstRaw[0] as "'" | '"';
    if (extractQuoted(firstRaw, q) !== null) return parseScalar(firstRaw);
    let combined = firstRaw;
    while (this.i < this.lines.length) {
      const next = this.lines[this.i];
      this.i++;
      const t = next.trim();
      if (t === "") {
        combined += q === '"' ? "\\n" : "\n";
      } else {
        // YAML double-quoted line-continuation: trailing `\` strips newline+indent.
        if (q === '"' && combined.endsWith("\\") && !combined.endsWith("\\\\")) {
          combined = combined.slice(0, -1) + t;
        } else {
          combined += " " + t;
        }
      }
      if (extractQuoted(combined, q) !== null) {
        return parseScalar(combined);
      }
    }
    return parseScalar(combined);
  }

  /** Parse a mapping whose entries sit at exactly `indent`. */
  private parseMapAt(indent: number): Record<string, YamlValue> {
    const map: Record<string, YamlValue> = {};
    for (;;) {
      const idx = this.nextSignificant(this.i);
      if (idx === -1) break;
      const line = this.lines[idx];
      const ind = this.indentOf(line);
      if (ind < indent) break;
      if (ind > indent) {
        throw new Error(`Unexpected indentation in YAML block near: ${line.trim().slice(0, 60)}`);
      }
      const trimmed = line.trim();
      if (trimmed === "---" || trimmed === "...") break;
      if (trimmed.startsWith("- ") || trimmed === "-") break;
      const km = trimmed.match(/^(?:"((?:[^"\\]|\\.)+)"|'((?:[^']|'')+)'|([^:\s"'][^:]*?)):(?:[ \t]+(.*))?$/);
      if (!km) {
        throw new Error(`Malformed mapping line in YAML block: ${trimmed.slice(0, 60)}`);
      }
      const key =
        km[1] !== undefined
          ? (JSON.parse(`"${km[1]}"`) as string)
          : km[2] !== undefined
            ? km[2].replace(/''/g, "'")
            : km[3].trim();
      const restRaw = km[4];
      this.i = idx + 1;
      if (restRaw === undefined || restRaw.trim() === "" || restRaw.trim().startsWith("#")) {
        map[key] = this.valueAfterBareKey(indent);
      } else {
        const rt = restRaw.trim();
        if (BLOCK_SCALAR_RE.test(rt)) {
          map[key] = this.parseBlockScalar(indent, rt);
        } else if (rt.startsWith("[") || rt.startsWith("{")) {
          map[key] = parseFlow(rt);
        } else if (rt.startsWith('"') || rt.startsWith("'")) {
          map[key] = this.readQuotedScalar(rt);
        } else {
          map[key] = parseScalar(rt);
        }
      }
    }
    return map;
  }

  /** Value for a `key:` line whose rest is empty (nested block, same-indent list, or null). */
  private valueAfterBareKey(keyIndent: number): YamlValue {
    const idx = this.nextSignificant(this.i);
    if (idx === -1) return null;
    const line = this.lines[idx];
    const ind = this.indentOf(line);
    const trimmed = line.trim();
    if (ind > keyIndent) {
      this.i = idx;
      return trimmed.startsWith("- ") || trimmed === "-" ? this.parseListAt(ind) : this.parseMapAt(ind);
    }
    if (ind === keyIndent && (trimmed.startsWith("- ") || trimmed === "-")) {
      this.i = idx;
      return this.parseListAt(ind);
    }
    return null;
  }

  /** Literal (`|`) or folded (`>`) block scalar with clip/strip/keep chomping. */
  private parseBlockScalar(keyIndent: number, indicator: string): string {
    // NOTE: no comment/blank skipping here — every raw line after the key is
    // block-scalar content, including `#`-leading lines (e.g. `## Role`).
    const literal = indicator[0] === "|";
    const chomp = indicator.includes("-") ? "strip" : indicator.includes("+") ? "keep" : "clip";
    const rawLines: string[] = [];
    let blockIndent = -1;
    while (this.i < this.lines.length) {
      const raw = this.lines[this.i];
      if (raw.trim() === "") {
        rawLines.push("");
        this.i++;
        continue;
      }
      const ind = this.indentOf(raw);
      if (ind <= keyIndent) break;
      if (blockIndent === -1) blockIndent = ind;
      if (ind < blockIndent) break;
      rawLines.push(raw.slice(blockIndent));
      this.i++;
    }
    while (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") rawLines.pop();
    let body: string;
    if (literal) {
      body = rawLines.join("\n");
    } else {
      // Basic folded: consecutive non-blank lines join with a space, blank
      // lines become paragraph breaks.
      const parts: string[] = [];
      let cur = "";
      for (const l of rawLines) {
        if (l === "") {
          parts.push(cur);
          cur = "";
        } else {
          cur = cur === "" ? l : `${cur} ${l}`;
        }
      }
      parts.push(cur);
      body = parts.join("\n");
    }
    if (chomp === "keep") return body + "\n";
    if (body === "") return "";
    return chomp === "strip" ? body : body + "\n";
  }

  /** Parse a block sequence whose `- ` items sit at exactly `indent`. */
  private parseListAt(indent: number): YamlValue[] {
    const arr: YamlValue[] = [];
    for (;;) {
      const idx = this.nextSignificant(this.i);
      if (idx === -1) break;
      const line = this.lines[idx];
      if (this.indentOf(line) !== indent) break;
      const trimmed = line.trim();
      if (!(trimmed === "-" || trimmed.startsWith("- "))) break;
      const rest = trimmed === "-" ? "" : trimmed.slice(2).trim();
      if (rest === "") {
        this.i = idx + 1;
        const nxt = this.nextSignificant(this.i);
        if (nxt !== -1 && this.indentOf(this.lines[nxt]) > indent) {
          arr.push(this.parseNodeAtLine(nxt));
        } else {
          arr.push(null);
        }
      } else if (rest.startsWith("[") || rest.startsWith("{")) {
        this.i = idx + 1;
        arr.push(parseFlow(rest));
      } else if (BLOCK_SCALAR_RE.test(rest)) {
        this.i = idx + 1;
        arr.push(this.parseBlockScalar(indent, rest));
      } else {
        const km = rest.match(/^(?:"(?:[^"\\]|\\.)+"|'(?:[^']|'')+'|[^:\s"'][^:]*?):(?:[ \t]+(.*))?$/);
        if (km) {
          // List-of-maps entry: realign the inline first key at the content
          // column (indent + 2) and parse a nested mapping from there.
          this.lines[idx] = " ".repeat(indent + 2) + rest;
          this.i = idx;
          arr.push(this.parseMapAt(indent + 2));
        } else if (rest.startsWith('"') || rest.startsWith("'")) {
          this.i = idx + 1;
          arr.push(this.readQuotedScalar(rest));
        } else {
          this.i = idx + 1;
          arr.push(parseScalar(rest));
        }
      }
    }
    return arr;
  }

  private parseNodeAtLine(idx: number): YamlValue {
    const line = this.lines[idx];
    const trimmed = line.trim();
    this.i = idx;
    const ind = this.indentOf(line);
    if (trimmed.startsWith("- ") || trimmed === "-") return this.parseListAt(ind);
    return this.parseMapAt(ind);
  }

  parseDocument(): YamlValue {
    const idx = this.nextSignificant(0);
    if (idx === -1) return null;
    return this.parseNodeAtLine(idx);
  }
}

/**
 * Parse a YAML subset (see the block comment above) into a plain JS value.
 * Throws Error on input outside the subset — callers keep js-yaml's
 * load-and-catch contract.
 */
export function loadYamlSubset(text: string): YamlValue {
  return new YamlSubsetParser(text).parseDocument();
}

/** True when the string must be quoted to round-trip as a string scalar. */
function needsQuote(s: string): boolean {
  if (s === "") return true;
  if (/^\s|\s$/.test(s)) return true;
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(s)) return true;
  if (/:(\s|$)/.test(s)) return true;
  if (/(\s)#/.test(s)) return true;
  if (/[\n\t\r\x00-\x1f\u0085\u2028\u2029]/.test(s)) return true;
  if (/^(?:true|false|null|~)$/i.test(s)) return true;
  if (/^[+-]?\d+$/.test(s)) return true;
  if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) return true;
  if (/^(?:0x[0-9a-fA-F]+|0o[0-7]+)$/.test(s)) return true;
  return false;
}

function scalarLine(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return needsQuote(v) ? JSON.stringify(v) : v;
  return String(v);
}

/** Render a value as a one-line scalar, or flag a nested block needing dumpNode. */
function inlineOrEmpty(v: unknown, indent: number): { inline?: string; block?: string } {
  if (v === null || v === undefined) return { inline: "null" };
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
    return { inline: scalarLine(v) };
  }
  if (Array.isArray(v)) return v.length === 0 ? { inline: "[]" } : { block: dumpNode(v, indent) };
  const keys = Object.keys(v as Record<string, unknown>);
  return keys.length === 0 ? { inline: "{}" } : { block: dumpNode(v, indent) };
}

function dumpNode(value: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`;
    return value
      .map((item) => {
        const r = inlineOrEmpty(item, indent + 2);
        if (r.inline !== undefined) return `${pad}- ${r.inline}`;
        // Container item: emit the dash alone, block content indented deeper.
        return `${pad}-\n${r.block}`;
      })
      .join("\n");
  }
  const map = (value ?? {}) as Record<string, unknown>;
  const keys = Object.keys(map);
  if (keys.length === 0) return `${pad}{}`;
  return keys
    .map((k) => {
      const keyPart = needsQuote(k) ? JSON.stringify(k) : k;
      const r = inlineOrEmpty(map[k], indent + 2);
      if (r.inline !== undefined) return `${pad}${keyPart}: ${r.inline}`;
      return `${pad}${keyPart}:\n${r.block}`;
    })
    .join("\n");
}

/**
 * Serialize a plain JS value to the same YAML subset {@link loadYamlSubset}
 * parses (round-trip safe). Scalars that need quoting use YAML double-quoted
 * form (JSON escaping). Key order is insertion order, like js-yaml dump.
 */
export function dumpYamlSubset(value: unknown): string {
  if (value === null || value === undefined) return "null\n";
  if (Array.isArray(value) && value.length === 0) return "[]\n";
  if (typeof value === "object" && Object.keys(value as Record<string, unknown>).length === 0) return "{}\n";
  return dumpNode(value, 0) + "\n";
}

// ─────────────────────────────────────────────────────────────────────────────
// YAML Frontmatter Parser
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface PmMdFrontmatter {
  name?: string;
  status?: string;
  formal_name?: string;
  tier?: {
    claude?: string;
    antigravity?: string;
    gemini?: string;
    gemini_cli?: string;
  };
  model?: string;
  color?: string;
  description?: string;
  examples?: Array<{ user: string; assistant: string }>;
  extends?: string;
  extends_overrides?: Record<string, unknown>;
  remove_sections?: string[];
  owner?: string;
  variant_overrides?: VariantOverrides;
  [key: string]: unknown;
}

export interface VariantOverrides {
  role?: string | Record<string, unknown> | unknown[];
  updated_role?: string | Record<string, unknown> | unknown[];
  governance_workflow?: string | Record<string, unknown> | unknown[];
  agent_roster?: string | Record<string, unknown> | unknown[];
  dispatch_protocol?: string | Record<string, unknown> | unknown[];
  phase_determination?: {
    constraints?: {
      phase_determination?: string;
    };
  };
  [key: string]: unknown;
}

export interface PmMdParseResult {
  frontmatter: PmMdFrontmatter;
  content: string;
  extendsPath?: string;
  removeSections: string[];
  variantOverrides: VariantOverrides;
  isValid: boolean;
  error?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// YAML Frontmatter Parser
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse YAML frontmatter from markdown content
 * @param content - Markdown file content
 * @param filePath - File path (for error messages)
 * @returns Parsed frontmatter and content
 */
function parseYamlFrontmatter(
  content: string,
  filePath: string,
): { frontmatter: PmMdFrontmatter; content: string; error?: string } {
  const match = content.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n?([\s\S]*)$/);

  if (!match) {
    return { frontmatter: {}, content: content.trim() };
  }

  try {
    const yamlText = match[1];
    const frontmatter = loadYamlSubset(yamlText) as PmMdFrontmatter | null;

    return {
      frontmatter: frontmatter || {},
      content: match[2] ? match[2].trim() : "",
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      frontmatter: {},
      content: content,
      error: `Failed to parse YAML frontmatter in ${filePath}: ${errorMsg}`,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Parser Function
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse pm.md file and extract all relevant information
 * @param filePath - Path to pm.md file
 * @returns Parsed result with frontmatter, content, and extracted data
 */
export function parsePmMd(filePath: string): PmMdParseResult {
  const result: PmMdParseResult = {
    frontmatter: {},
    content: "",
    removeSections: [],
    variantOverrides: {},
    isValid: false,
  };

  // Check file existence
  if (!fs.existsSync(filePath)) {
    result.error = `File not found: ${filePath}`;
    return result;
  }

  // Read file content
  let content: string;
  try {
    content = readUTF8File(filePath);
  } catch (error) {
    result.error = `Failed to read file ${filePath}: ${error instanceof Error ? error.message : String(error)}`;
    return result;
  }

  // Parse YAML frontmatter
  const { frontmatter, content: bodyContent, error: parseError } = parseYamlFrontmatter(content, filePath);

  if (parseError) {
    result.error = parseError;
    // Continue anyway with partial data
  }

  result.frontmatter = frontmatter;
  result.content = bodyContent;

  // Extract extends path
  if (frontmatter.extends) {
    result.extendsPath = path.resolve(path.dirname(filePath), frontmatter.extends);
  }

  // Extract remove_sections
  if (frontmatter.remove_sections && Array.isArray(frontmatter.remove_sections)) {
    result.removeSections = frontmatter.remove_sections;
  }

  // Extract variant_overrides
  if (frontmatter.variant_overrides) {
    result.variantOverrides = extractVariantOverrides(frontmatter);
  }

  result.isValid = !parseError;
  return result;
}

/**
 * Extract variant_overrides from frontmatter
 * @param frontmatter - Parsed frontmatter object
 * @returns Variant overrides object
 */
export function extractVariantOverrides(frontmatter: PmMdFrontmatter): VariantOverrides {
  const overrides: VariantOverrides = {};

  if (frontmatter.variant_overrides && typeof frontmatter.variant_overrides === "object") {
    const vo = frontmatter.variant_overrides as Record<string, unknown>;

    if (vo.role !== undefined) {
      overrides.role = vo.role as VariantOverrides["role"];
    }

    if (vo.updated_role !== undefined) {
      overrides.updated_role = vo.updated_role as VariantOverrides["updated_role"];
    }

    if (vo.governance_workflow !== undefined) {
      overrides.governance_workflow = vo.governance_workflow as VariantOverrides["governance_workflow"];
    }

    if (vo.agent_roster !== undefined) {
      overrides.agent_roster = vo.agent_roster as VariantOverrides["agent_roster"];
    }

    if (vo.dispatch_protocol !== undefined) {
      overrides.dispatch_protocol = vo.dispatch_protocol as VariantOverrides["dispatch_protocol"];
    }

    if (vo.phase_determination && typeof vo.phase_determination === "object") {
      overrides.phase_determination = vo.phase_determination as VariantOverrides["phase_determination"];
    }
  }

  return overrides;
}

/**
 * Resolve extends chain and collect all variant overrides
 * @param filePath - Path to pm.md file
 * @param workspaceRoot - Workspace root directory
 * @param visited - Set of visited files (for circular reference detection)
 * @returns Array of parsed pm.md files in the extends chain
 */
export function resolveExtendsChain(
  filePath: string,
  workspaceRoot: string = process.cwd(),
  visited: Set<string> = new Set(),
): PmMdParseResult[] {
  const chain: PmMdParseResult[] = [];

  // Normalize file path
  const normalizedPath = path.resolve(filePath);

  // Check for circular reference
  if (visited.has(normalizedPath)) {
    console.warn(`⚠️  Circular reference detected: ${normalizedPath}`);
    return chain;
  }

  visited.add(normalizedPath);

  // Parse current file
  const parsed = parsePmMd(normalizedPath);
  chain.push(parsed);

  // If there's an extends path, recursively resolve it
  if (parsed.extendsPath && fs.existsSync(parsed.extendsPath)) {
    const parentChain = resolveExtendsChain(parsed.extendsPath, workspaceRoot, visited);
    chain.push(...parentChain);
  }

  return chain;
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Interface (for testing)
// ─────────────────────────────────────────────────────────────────────────────

if (import.meta.main) {
  const args = process.argv.slice(2);

  if (args.length < 1) {
    console.error("Usage: bun scripts/helpers/pm-md-parser.ts <pm-md-file-path>");
    console.error("  pm-md-file-path: Path to a pm.md file");
    process.exit(1);
  }

  const pmMdPath = args[0];
  console.log(`🔍 Parsing pm.md file: ${pmMdPath}\n`);

  const result = parsePmMd(pmMdPath);

  if (!result.isValid) {
    console.error(`❌ Parse error: ${result.error}`);
    process.exit(1);
  }

  console.log(`✅ Parsed successfully\n`);
  console.log(`Frontmatter:`);
  console.log(JSON.stringify(result.frontmatter, null, 2));

  if (result.extendsPath) {
    console.log(`\nExtends: ${result.extendsPath}`);
  }

  if (result.removeSections.length > 0) {
    console.log(`\nRemove Sections:`);
    for (const section of result.removeSections) {
      console.log(`  - ${section}`);
    }
  }

  if (Object.keys(result.variantOverrides).length > 0) {
    console.log(`\nVariant Overrides:`);
    console.log(JSON.stringify(result.variantOverrides, null, 2));
  }

  console.log(`\nContent preview (first 200 chars):`);
  console.log(result.content.substring(0, 200) + "...");
}

/**
 * Generate context.md content from variant overrides
 * @param variantName - Name of the variant (e.g., 'co-design')
 * @param variantOverrides - Variant overrides object
 * @returns Formatted context.md content
 */
export function generateContextMd(variantName: string, variantOverrides: VariantOverrides): string {
  const lines: string[] = [];

  lines.push(`# ${variantName} Context`);
  lines.push("");
  lines.push(`> Generated from pm.md variant_overrides`);
  lines.push("");
  lines.push(`## Variant-Specific PM Configuration`);
  lines.push("");

  const formatOverrideValue = (val: unknown): string => {
    if (typeof val === "string") return val;
    return JSON.stringify(val, null, 2);
  };

  if (variantOverrides.updated_role) {
    lines.push(`### Updated Role`);
    lines.push("");
    lines.push(formatOverrideValue(variantOverrides.updated_role));
    lines.push("");
  }

  if (variantOverrides.governance_workflow) {
    lines.push(`### Governance Workflow`);
    lines.push("");
    lines.push(formatOverrideValue(variantOverrides.governance_workflow));
    lines.push("");
  }

  if (variantOverrides.agent_roster) {
    lines.push(`### Agent Roster`);
    lines.push("");
    lines.push(formatOverrideValue(variantOverrides.agent_roster));
    lines.push("");
  }

  if (variantOverrides.dispatch_protocol) {
    lines.push(`### Dispatch Protocol`);
    lines.push("");
    lines.push(formatOverrideValue(variantOverrides.dispatch_protocol));
    lines.push("");
  }

  if (variantOverrides.phase_determination) {
    lines.push(`### Phase Determination`);
    lines.push("");
    if (variantOverrides.phase_determination.constraints?.phase_determination) {
      lines.push(variantOverrides.phase_determination.constraints.phase_determination);
      lines.push("");
    }
  }

  return lines.join("\n");
}

/**
 * Write context.md file to variant directory.
 * If a context.md already exists (e.g. generated by Phase 4 template-based generation),
 * appends a "Variant-Specific PM Configuration" section instead of overwriting.
 * If no file exists, creates it from scratch.
 * @param variantPath - Path to variant directory
 * @param variantName - Name of the variant
 * @param variantOverrides - Variant overrides object
 */
export function writeContextMd(variantPath: string, variantName: string, variantOverrides: VariantOverrides): void {
  const contextPath = path.join(variantPath, "docs", `${variantName}.context.md`);

  try {
    fs.mkdirSync(path.dirname(contextPath), { recursive: true });

    if (fs.existsSync(contextPath)) {
      // File already exists (likely from Phase 4 template-based generation).
      // Append variant-specific PM configuration section instead of overwriting.
      const existingContent = readUTF8File(contextPath);
      const appendContent = generateContextMd(variantName, variantOverrides);
      // generateContextMd produces a full document — extract just the section body
      const sectionBody = appendContent.replace(
        /^#[^\n]*\n*\n*> [^\n]*\n*\n*## Variant-Specific PM Configuration\n*/,
        "",
      );
      if (sectionBody.trim()) {
        const separator = "\n\n---\n\n";
        const fullContent =
          existingContent.trimEnd() + separator + "## Variant-Specific PM Configuration\n\n" + sectionBody.trim();
        writeUTF8File(contextPath, fullContent);
        console.log(`✅ Appended variant-specific PM section to ${contextPath}`);
      } else {
        console.log(`ℹ️  No variant-specific PM overrides to append to ${contextPath}`);
      }
    } else {
      // No existing file — create from scratch
      const contextContent = generateContextMd(variantName, variantOverrides);
      writeUTF8File(contextPath, contextContent);
      console.log(`✅ Generated ${contextPath}`);
    }
  } catch (error) {
    console.error(`❌ Failed to write context.md: ${error}`);
  }
}
