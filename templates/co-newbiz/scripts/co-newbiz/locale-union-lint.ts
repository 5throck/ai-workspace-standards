#!/usr/bin/env bun
// @version 1.0.1
/**
 * locale-union-lint — closed-union guard (ADR-0230 decision 1, design
 * 2026-12-16-llm-output-locale §11.4). The supported locale set lives in
 * app/web-next/i18n/locales.json and `Locale` is a validated string type;
 * new `"ko" | "en"` union types or literal `=== "ko"`/`=== "en"` locale
 * comparisons in the web app would re-close that set in code.
 *
 * Allowlisted modules (search-language / glossary term languages, which are
 * not UI locales and keep their own type):
 *   - lib/s1-search-locale.ts
 *   - lib/s1-query-expansion.ts
 *   - lib/s1-reference-resolver.ts
 *   - lib/glossary-form.ts
 * Everything under app/web-next/i18n/ is exempt.
 *
 * Existing offenders outside the allowlist are recorded in
 * locale-union-lint.baseline.json with per-file counts. The baseline may
 * only shrink: a file not listed, or above its recorded count, fails.
 * `--update` rewrites the baseline but refuses to add a file or raise a count.
 *
 * Wired into `bun run lint:i18n` (package.json) and
 * tests/unit/locale-union-lint.test.ts.
 *
 * Usage:
 *   bun scripts/co-newbiz/locale-union-lint.ts            # check (exit 1 on violations)
 *   bun scripts/co-newbiz/locale-union-lint.ts --update   # lower/remove baseline entries only
 *   bun scripts/co-newbiz/locale-union-lint.ts --json     # machine-readable result
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
// TypeScript 5.9 compiler API lives under app/web-next/node_modules (the root
// devDependency is TypeScript 7, whose classic compiler API is not exposed);
// path import follows the established intl-messageformat pattern in tests.
import ts from "../../app/web-next/node_modules/typescript-legacy/lib/typescript.js";

const ROOT = resolve(import.meta.dirname, "..", "..");
const WEB_ROOT = join(ROOT, "app", "web-next");
const SCAN_ROOTS = ["app", "components", "lib"];
const BASELINE_FILE = join(import.meta.dirname, "locale-union-lint.baseline.json");

/** Paths (repo-root-relative, posix separators) exempt from the closed-union rule. */
export const ALLOWLISTED_MODULES: Readonly<Record<string, string>> = {
  "app/web-next/lib/s1-search-locale.ts": "search-language module (not a UI locale)",
  "app/web-next/lib/s1-query-expansion.ts": "search-language module (not a UI locale)",
  "app/web-next/lib/s1-reference-resolver.ts": "search-language module (not a UI locale)",
  "app/web-next/lib/glossary-form.ts": "glossary term-language fields (not a UI locale)",
};

const EXEMPT_PREFIXES = ["app/web-next/i18n/"];

export type LocaleUnionFindingKind = "closed-union" | "locale-comparison";

export interface LocaleUnionFinding {
  file: string;
  line: number;
  kind: LocaleUnionFindingKind;
  text: string;
}

export interface LocaleUnionLintResult {
  findings: LocaleUnionFinding[];
  counts: Record<string, number>;
  violations: string[];
  shrunk: string[];
  scannedFiles: number;
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

export function isExemptPath(file: string): boolean {
  const normalized = toPosix(file).replace(/^\.\//, "");
  if (EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  return normalized in ALLOWLISTED_MODULES;
}

const COMPARISON_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

const LOCALE_LITERALS = new Set(["ko", "en"]);

/** AST scan of one source text. Exported for the detector fixture tests. */
export function findLocaleUnionFindings(sourceText: string, file: string): LocaleUnionFinding[] {
  if (isExemptPath(file)) return [];
  const sourceFile = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: LocaleUnionFinding[] = [];
  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const visit = (node: ts.Node): void => {
    if (ts.isUnionTypeNode(node)) {
      const literals = node.types
        .filter(ts.isLiteralTypeNode)
        .map((t) => (ts.isStringLiteral(t.literal) ? t.literal.text : null))
        .filter((v): v is string => v !== null);
      if (literals.includes("ko") && literals.includes("en")) {
        findings.push({
          file,
          line: lineOf(node),
          kind: "closed-union",
          text: node.getText(sourceFile).replace(/\s+/g, " ").slice(0, 80),
        });
      }
    }
    if (ts.isBinaryExpression(node) && COMPARISON_OPERATORS.has(node.operatorToken.kind)) {
      const sides = [node.left, node.right];
      if (sides.some((side) => ts.isStringLiteral(side) && LOCALE_LITERALS.has(side.text))) {
        findings.push({
          file,
          line: lineOf(node),
          kind: "locale-comparison",
          text: node.getText(sourceFile).replace(/\s+/g, " ").slice(0, 80),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      yield* walk(p);
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".generated.ts") && !/\.test\.(ts|tsx)$/.test(name)) {
      yield p;
    }
  }
}

export function scanLocaleUnions(): {
  findings: LocaleUnionFinding[];
  counts: Record<string, number>;
  scannedFiles: number;
} {
  const findings: LocaleUnionFinding[] = [];
  let scannedFiles = 0;
  for (const root of SCAN_ROOTS) {
    for (const file of walk(join(WEB_ROOT, root))) {
      const rel = toPosix(relative(ROOT, file));
      scannedFiles += 1;
      const src = readFileSync(file, "utf8");
      for (const finding of findLocaleUnionFindings(src, rel)) {
        findings.push(finding);
      }
    }
  }
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.file] = (counts[f.file] ?? 0) + 1;
  return { findings, counts, scannedFiles };
}

export function loadBaseline(file: string = BASELINE_FILE): Record<string, number> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>) : {};
}

export function lintLocaleUnions(baseline: Record<string, number> = loadBaseline()): LocaleUnionLintResult {
  const { findings, counts, scannedFiles } = scanLocaleUnions();
  const violations: string[] = [];
  const shrunk: string[] = [];
  for (const [file, count] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
    const allowed = baseline[file];
    if (allowed === undefined) {
      violations.push(`${file}: ${count} closed-union/locale-comparison finding(s), file not in baseline`);
    } else if (count > allowed) {
      violations.push(`${file}: ${count} finding(s) exceeds baseline ${allowed}`);
    } else if (count < allowed) {
      shrunk.push(`${file}: ${count} below baseline ${allowed} (run --update to tighten)`);
    }
  }
  for (const file of Object.keys(baseline).sort()) {
    if (counts[file] === undefined) {
      shrunk.push(`${file}: baseline entry no longer has findings (run --update to remove)`);
    }
  }
  return { findings, counts, violations, shrunk, scannedFiles };
}

function writeBaseline(next: Record<string, number>): void {
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
}

if (import.meta.main) {
  const result = lintLocaleUnions();
  if (process.argv.includes("--update")) {
    const current = loadBaseline();
    const refused: string[] = [];
    for (const [file, count] of Object.entries(result.counts)) {
      const old = current[file];
      if (old === undefined) refused.push(`${file}: refusing to add a new baseline entry (${count})`);
      else if (count > old) refused.push(`${file}: refusing to raise baseline ${old} → ${count}`);
    }
    if (refused.length > 0) {
      for (const r of refused) console.log(`locale-union-lint  ${r}`);
      console.log("\nlocale-union-lint: FAIL — the baseline may only shrink.");
      process.exit(1);
    }
    writeBaseline(result.counts);
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    console.log(
      `locale-union-lint: baseline updated — ${Object.keys(result.counts).length} file(s), ${total} finding(s).`,
    );
    process.exit(0);
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const v of result.violations) console.log(`locale-union-lint  ${v}`);
    for (const f of result.findings.filter((x) => !(x.file in loadBaseline()))) {
      console.log(`locale-union-lint  ${f.file}:${f.line}  [${f.kind}] ${f.text}`);
    }
    for (const s of result.shrunk) console.log(`locale-union-lint (shrink) ${s}`);
    console.log(
      `\nlocale-union-lint: ${result.violations.length === 0 ? "PASS" : "FAIL"} — ${result.scannedFiles} file(s) scanned, ` +
        `${result.findings.length} finding(s) in ${Object.keys(result.counts).length} baselined file(s).`,
    );
  }
  process.exit(result.violations.length === 0 ? 0 : 1);
}
