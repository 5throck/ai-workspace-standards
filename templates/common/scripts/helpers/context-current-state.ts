#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-14, context-document current-state rule): pure detection of
//           dated history masquerading as current-state prose in context
//           documents (docs/context.md, docs/<variant>.context.md), plus the
//           single-line footer parser/bump the rule depends on. Context files
//           are current-state documents: dated implementation logs, numbered
//           "Wave N" markers, post-Wave notes, dated wave markers, and
//           multi-version footers (`previous:` chains or a `— description`)
//           belong in memory/YYYY-MM-DD.md or CHANGELOG.md instead. The old
//           footer form is still ACCEPTED (readable) — new writes emit the
//           single-line `*context.md version: X.Y*` form. Consumed by
//           validate-templates.ts (template tree) and audit.ts (fleet projects);
//           promote-context-section.ts delegates its footer bump here so the
//           parser is unit-testable without running the CLI.

export interface ContextFooterInfo {
  /** The raw footer line (may carry a trailing CR on CRLF files). */
  line: string;
  /** Footer file name, e.g. `context.md` or `co-deck.context.md`. */
  fileName: string;
  /** `X.Y` version as written. */
  version: string;
  /** True when the footer carries a `— description` suffix. */
  hasDescription: boolean;
  /** True when the footer carries a `previous:` version chain. */
  hasPreviousChain: boolean;
}

/**
 * Trailing single-line version footer, e.g.
 *   `*context.md version: 2.30*`                     (current form)
 *   `*context.md version: 2.30 — description*`       (legacy form)
 *   `*co-deck.context.md version: 5.6 — …; previous: 5.5 — …*` (legacy chain)
 */
const CONTEXT_FOOTER_RE = /^\s*\*([^*\n]*?\bcontext\.md) version:\s*(\d+)\.(\d+)([^*\n]*)\*\s*$/;

export interface HistoryPattern {
  /** Human-readable violation class named in the finding. */
  label: string;
  /** Detection regex; `m[0]` is quoted in the finding. */
  re: RegExp;
}

/**
 * Current-state violations. Each pattern carries a number or a date so ordinary
 * prose ("wave systems", "the wave of adoption") never matches.
 */
export const CONTEXT_HISTORY_PATTERNS: HistoryPattern[] = [
  { label: "dated implementation log", re: /Implementation status\s*\([^)\n]*\)?/i },
  { label: "wave-numbered history marker", re: /\b[Ww]ave\s+\d+(?:\.\d+)*/ },
  { label: "post-Wave history marker", re: /\bpost-[Ww]ave\b/i },
  { label: "dated wave marker", re: /\b\d{4}-\d{2}-\d{2}\s+[Ww]ave\b/ },
];

const HISTORY_FIX_HINT =
  "move the history to memory/YYYY-MM-DD.md or CHANGELOG.md and keep only current-state prose here";

/** Parse the first context version footer found in `content` (null when absent). */
export function parseContextVersionFooter(content: string): ContextFooterInfo | null {
  for (const line of content.split("\n")) {
    const m = line.match(CONTEXT_FOOTER_RE);
    if (!m) continue;
    const suffix = m[4] ?? "";
    return {
      line,
      fileName: m[1].trim(),
      version: `${m[2]}.${m[3]}`,
      hasDescription: /—/.test(suffix),
      hasPreviousChain: /\bprevious:/i.test(suffix),
    };
  }
  return null;
}

/**
 * Bump the context version footer by one minor version and rewrite it in the
 * single-line current-state form: `*<name>.context.md version: X.Y*`.
 * Accepts the legacy form (` — description`, `previous:` chains) so existing
 * documents migrate on the next bump. Returns null when no footer exists (the
 * caller keeps its "no footer found" warning).
 */
export function bumpContextFooterVersion(content: string): { content: string; from: string; to: string } | null {
  const info = parseContextVersionFooter(content);
  if (!info) return null;
  const [major, minor] = info.version.split(".").map(Number);
  const to = `${major}.${minor + 1}`;
  const eol = info.line.endsWith("\r") ? "\r" : "";
  const bareLine = eol ? info.line.slice(0, -1) : info.line;
  const indent = bareLine.match(/^\s*/)?.[0] ?? "";
  const newLine = `${indent}*${info.fileName} version: ${to}*${eol}`;
  return { content: content.replace(bareLine, newLine), from: info.version, to };
}

/**
 * Scan a context document for dated/versioned history that violates the
 * current-state rule. Returns one WARN-style message per finding (the `[WARN]`
 * prefix is part of each string; callers that print through their own WARN
 * reporter strip it). Every message names the file, the line, the matched
 * marker, and the fix: move history to memory/YYYY-MM-DD.md or CHANGELOG.md.
 *
 * Deliberately NOT flagged: `wave systems` (no digit) and ordinary prose that
 * mentions "wave" without a number.
 */
export function findContextHistoryFindings(content: string, file: string): string[] {
  const findings: string[] = [];
  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    for (const pattern of CONTEXT_HISTORY_PATTERNS) {
      const m = line.match(pattern.re);
      if (!m) continue;
      findings.push(`[WARN] ${file}:${lineNo} ${pattern.label} ("${m[0].trim()}") — ${HISTORY_FIX_HINT}`);
    }

    const footer = line.match(CONTEXT_FOOTER_RE);
    if (footer) {
      const suffix = footer[4] ?? "";
      if (/\bprevious:/i.test(suffix)) {
        findings.push(
          `[WARN] ${file}:${lineNo} version footer chains multiple versions ("previous:") — ${HISTORY_FIX_HINT}`,
        );
      } else if (/—/.test(suffix)) {
        findings.push(
          `[WARN] ${file}:${lineNo} version footer carries a description/history ("— description") — ${HISTORY_FIX_HINT}`,
        );
      }
    }
  }

  return findings;
}
