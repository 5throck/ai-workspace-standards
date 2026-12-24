#!/usr/bin/env bun
// @version 1.0.0
/**
 * locale-debt-census — report-only sizing tool for the Korean code-line debt
 * (ADR-0230 / design 2026-12-16-llm-output-locale §5.6). Reuses the
 * comment-stripped Korean-line scan of i18n-lint.ts and classifies each
 * Korean code line by syntactic context:
 *
 *   A prompt             inside an R1-R4 prompt-literal-lint hit
 *   B payload prose      assigned to a payload-bound key (note, summary,
 *                        detail, reason, tolerance, label, message, warning,
 *                        basis, pendingInputs, title, text, changelog,
 *                        rationale, caveat) or pushed into a payload array
 *   C error / diagnostic throw, failure reason, console.*, envelope message
 *   D vocabulary map     Record<..., string> enum-to-label map
 *   E Korean domain data regexes/dictionaries parsing Korean source text,
 *                        market search templates, country names (stays)
 *
 * Report-only: never fails, never edits code. Output is CSV
 * `file,A,B,C,D,E` rows plus a TOTAL row.
 *
 * Usage:
 *   bun scripts/co-newbiz/locale-debt-census.ts              # CSV to stdout
 *   bun scripts/co-newbiz/locale-debt-census.ts --out x.csv  # write CSV file
 *   bun scripts/co-newbiz/locale-debt-census.ts --json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scanKoreanLines, stripCommentsAndStringsKeepStructure } from "./i18n-lint.ts";
import { scanPromptLiterals } from "./prompt-literal-lint.ts";

export type CensusClass = "A" | "B" | "C" | "D" | "E";

export interface CensusRow {
  file: string;
  counts: Record<CensusClass, number>;
}

const PAYLOAD_KEY_RE =
  /["']?\b(?:note|summary|detail|reason|tolerance|label|message|warning|basis|pendingInputs|title|text|changelog|rationale|caveat)\b["']?\s*[:=]/;
const ERROR_RE = /\bthrow\b|\bconsole\.|\bnew Error\s*\(|^\s*["']?(?:error|message|reason)["']?\s*:/;
const PUSH_RE = /\.push\s*\(/;
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const RECORD_MAP_RE = /Record\s*<\s*[^,<>]+,\s*string\s*>\s*=\s*\{/g;

/** 1-based inclusive line ranges occupied by Record<..., string> label maps. */
export function recordMapRanges(src: string): Array<[number, number]> {
  const code = stripCommentsAndStringsKeepStructure(src);
  const ranges: Array<[number, number]> = [];
  for (const m of code.matchAll(RECORD_MAP_RE)) {
    const open = m.index === undefined ? -1 : m.index + m[0].length - 1;
    if (open < 0) continue;
    let depth = 0;
    let end = code.length - 1;
    for (let i = open; i < code.length; i++) {
      const c = code[i];
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const startLine = code.slice(0, m.index ?? 0).split("\n").length;
    const endLine = code.slice(0, end).split("\n").length;
    ranges.push([startLine, endLine]);
  }
  return ranges;
}

export function classifyKoreanLine(args: {
  lineText: string;
  line: number;
  /** lines classified as prompt-literal hits in this file */
  promptLines: Set<number>;
  /** Record<..., string> map ranges in this file */
  mapRanges: Array<[number, number]>;
}): CensusClass {
  const { lineText, line, promptLines, mapRanges } = args;
  if (promptLines.has(line)) return "A";
  if (mapRanges.some(([start, end]) => line >= start && line <= end)) return "D";
  if (ERROR_RE.test(lineText)) return "C";
  if (PAYLOAD_KEY_RE.test(lineText) || PUSH_RE.test(lineText)) return "B";
  if (HANGUL_RE.test(lineText)) return "E";
  return "E";
}

export function buildCensus(projectRoot?: string): {
  rows: CensusRow[];
  totals: Record<CensusClass, number>;
  total: number;
} {
  const scan = scanKoreanLines(projectRoot);
  const lint = scanPromptLiterals();
  const promptLinesByFile = new Map<string, Set<number>>();
  for (const f of lint.findings) {
    const set = promptLinesByFile.get(f.file) ?? new Set<number>();
    set.add(f.line);
    promptLinesByFile.set(f.file, set);
  }

  const rows: CensusRow[] = [];
  const totals: Record<CensusClass, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  let total = 0;
  const root = projectRoot ?? join(import.meta.dirname, "..", "..");
  for (const file of Object.keys(scan.byFile).sort()) {
    const lines = scan.byFile[file];
    const src = readFileSync(join(root, file), "utf8");
    const sourceLines = src.split("\n");
    const mapRanges = recordMapRanges(src);
    const promptLines = promptLinesByFile.get(file) ?? new Set<number>();
    const counts: Record<CensusClass, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
    for (const line of lines) {
      const cls = classifyKoreanLine({
        lineText: sourceLines[line - 1] ?? "",
        line,
        promptLines,
        mapRanges,
      });
      counts[cls] += 1;
      totals[cls] += 1;
      total += 1;
    }
    rows.push({ file, counts });
  }
  return { rows, totals, total };
}

export function toCsv(result: { rows: CensusRow[]; totals: Record<CensusClass, number> }): string {
  const lines = ["file,A,B,C,D,E"];
  for (const row of result.rows) {
    lines.push(`${row.file},${row.counts.A},${row.counts.B},${row.counts.C},${row.counts.D},${row.counts.E}`);
  }
  lines.push(`TOTAL,${result.totals.A},${result.totals.B},${result.totals.C},${result.totals.D},${result.totals.E}`);
  return `${lines.join("\n")}\n`;
}

if (import.meta.main) {
  const result = buildCensus();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  }
  const csv = toCsv(result);
  const outIdx = process.argv.indexOf("--out");
  if (outIdx >= 0 && process.argv[outIdx + 1]) {
    writeFileSync(process.argv[outIdx + 1], csv, "utf8");
    console.log(
      `locale-debt-census: ${result.rows.length} file(s), ${result.total} Korean code line(s) -> ${process.argv[outIdx + 1]}`,
    );
  } else {
    process.stdout.write(csv);
  }
  process.exit(0);
}
