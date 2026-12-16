#!/usr/bin/env bun
/**
 * Singu-daejopyo (신구대조표, old-vs-new amendment comparison table) assembler.
 * @version 1.0.1
 *
 * Design D5(b): `kordoc compare --json` yields diff DATA only (stats + block-level
 * before/after + similarity); it has no file output. Assembling the actual
 * comparison-table document is ADAPTER work. This module renders that data as a
 * markdown amendment table; callers can hand the markdown to `kordoc generate`
 * to produce a form-table HWPX (the document-assembly step).
 */

export interface CompareBlock {
  type: string;
  level?: number;
  text: string;
  pageNumber?: number;
}

export interface CompareDiff {
  type: "added" | "removed" | "modified" | "unchanged" | string;
  before: CompareBlock;
  after: CompareBlock;
  similarity?: number;
}

export interface CompareStats {
  added: number;
  removed: number;
  modified: number;
  unchanged: number;
}

export interface CompareJson {
  stats: CompareStats;
  diffs: CompareDiff[];
}

export interface SinguOptions {
  /** Document title line (default: 신구대조표). */
  title?: string;
  /** Include unchanged blocks as rows (default false). */
  includeUnchanged?: boolean;
}

/** Human-readable label for a compared block type. */
function blockLabel(block: CompareBlock): string {
  switch (block.type) {
    case "heading":
      return block.level === 1 ? "제목" : "조/장 제목";
    case "listItem":
      return "항목";
    case "table":
      return "표";
    case "paragraph":
    default:
      return "문단";
  }
}

/** Single-line flattening of block text for table cells (pipes and newlines escaped). */
function cellText(block: CompareBlock): string {
  const text = (block.text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
  return text.length > 0 ? text : "—";
}

function cellFor(diff: CompareDiff, side: "before" | "after"): string {
  const block = side === "before" ? diff.before : diff.after;
  const exists =
    side === "before" ? diff.type !== "added" : diff.type !== "removed";
  if (!exists) return side === "before" ? "— (삭제)" : "— (신설)";
  return cellText(block);
}

/**
 * Render a kordoc compare --json payload as a 신구대조표 markdown document.
 * Pure function over the diff data — no document I/O here (D5b separation).
 */
export function buildSinguDaejopyo(compareJson: CompareJson, opts: SinguOptions = {}): string {
  const title = opts.title ?? "신구대조표";
  const lines: string[] = [`# ${title}`, ""];
  const { stats } = compareJson;
  lines.push(
    `총 ${stats.added + stats.removed + stats.modified}건 변경 (신설 ${stats.added}, 삭제 ${stats.removed}, 수정 ${stats.modified}) — 미변경 ${stats.unchanged}블록`,
    "",
  );
  lines.push("| 순번 | 구분 | 구(舊) | 신(新) | 비고 |");
  lines.push("|---|---|---|---|---|");

  let seq = 0;
  for (const diff of compareJson.diffs) {
    if (diff.type === "unchanged") {
      if (!opts.includeUnchanged) continue;
      lines.push(
        `| — | ${blockLabel(diff.before)} | ${cellFor(diff, "before")} | ${cellFor(diff, "after")} | 미변경 |`,
      );
      continue;
    }
    seq += 1;
    const kind = diff.type === "added" ? "신설" : diff.type === "removed" ? "삭제" : "수정";
    const remark =
      diff.type === "modified" && typeof diff.similarity === "number"
        ? `유사도 ${diff.similarity.toFixed(2)}`
        : kind;
    lines.push(
      `| ${seq} | ${blockLabel(diff.after ?? diff.before)} | ${cellFor(diff, "before")} | ${cellFor(diff, "after")} | ${remark} |`,
    );
  }

  lines.push("", "끝.");
  return lines.join("\n");
}

/** Parse a kordoc compare stdout JSON payload with a clear failure message. */
export function parseCompareJson(raw: string): CompareJson {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `kordoc compare --json stdout was not parseable JSON: ${(err as Error).message}`,
    );
  }
  const obj = parsed as Partial<CompareJson>;
  if (!obj || typeof obj !== "object" || !obj.stats || !Array.isArray(obj.diffs)) {
    throw new Error("kordoc compare --json payload is missing stats/diffs fields");
  }
  return parsed as CompareJson;
}
