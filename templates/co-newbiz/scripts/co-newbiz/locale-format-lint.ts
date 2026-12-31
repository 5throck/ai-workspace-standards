#!/usr/bin/env bun
// @version 1.0.1
/**
 * locale-format-lint — formatting-locale guard (ADR-0230 / design
 * 2026-12-17-locale-formatting-batch-c §3). Locale formatting must go through
 * `lib/format.ts` (explicit locale + `i18n/locales.json` intlTag) or an
 * explicit request/UI locale. Two browser-default / hard-coded patterns are
 * forbidden in app/web-next/{app,components,lib}:
 *
 *   1. locale-tag — string literals "ko-KR" / "en-US". The BCP 47 tags live
 *      in the locale registry (`app/web-next/i18n/locales.json`); call
 *      `intlTag(locale)` or a `lib/format.ts` helper instead.
 *   2. browser-default-format — `toLocaleString()` / `toLocaleDateString()` /
 *      `toLocaleTimeString()` with no argument (or an explicit `undefined`
 *      first argument), which renders in the browser/host default locale and
 *      risks server/client hydration drift. Pass a locale or use `lib/format.ts`.
 *
 * Allowlisted modules (search-language profiles, not UI display locale):
 *   - lib/s1-search-locale.ts
 * Everything under app/web-next/i18n/ is exempt (the registry/config itself).
 * Generated files (*.generated.ts) and tests are out of scope, as in
 * i18n-lint.ts / locale-union-lint.ts.
 *
 * Existing offenders outside the allowlist would be recorded in
 * locale-format-lint.baseline.json with per-file counts; the baseline may
 * only shrink: a file not listed, or above its recorded count, fails.
 * `--update` rewrites the baseline but refuses to add a file or raise a count.
 *
 * Wired into `bun run lint:i18n` (package.json) and
 * tests/unit/locale-format-lint.test.ts.
 *
 * Usage:
 *   bun scripts/co-newbiz/locale-format-lint.ts            # check (exit 1 on violations)
 *   bun scripts/co-newbiz/locale-format-lint.ts --update   # lower/remove baseline entries only
 *   bun scripts/co-newbiz/locale-format-lint.ts --json     # machine-readable result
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
const BASELINE_FILE = join(import.meta.dirname, "locale-format-lint.baseline.json");

/** Paths (repo-root-relative, posix separators) exempt from the formatting guard. */
export const ALLOWLISTED_MODULES: Readonly<Record<string, string>> = {
  "app/web-next/lib/s1-search-locale.ts":
    "search-language profiles (Serper gl/hl, Playwright locale) — not a UI display locale",
};

const EXEMPT_PREFIXES = ["app/web-next/i18n/"];
const BANNED_TAGS = new Set(["ko-KR", "en-US"]);
const TOLOCALE_METHODS = new Set(["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]);

export type LocaleFormatFindingKind = "locale-tag" | "browser-default-format";

export interface LocaleFormatFinding {
  file: string;
  line: number;
  kind: LocaleFormatFindingKind;
  text: string;
}

export interface LocaleFormatLintResult {
  findings: LocaleFormatFinding[];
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

/** AST scan of one source text. Exported for the detector fixture tests. */
export function findLocaleFormatFindings(sourceText: string, file: string): LocaleFormatFinding[] {
  if (isExemptPath(file)) return [];
  const sourceFile = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: LocaleFormatFinding[] = [];
  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (BANNED_TAGS.has(node.text)) {
        findings.push({
          file,
          line: lineOf(node),
          kind: "locale-tag",
          text: node.getText(sourceFile).slice(0, 80),
        });
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (TOLOCALE_METHODS.has(method)) {
        const first = node.arguments[0];
        const browserDefault =
          node.arguments.length === 0 || (first !== undefined && ts.isIdentifier(first) && first.text === "undefined");
        if (browserDefault) {
          findings.push({
            file,
            line: lineOf(node),
            kind: "browser-default-format",
            text: node.getText(sourceFile).replace(/\s+/g, " ").slice(0, 80),
          });
        }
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

export function scanLocaleFormat(): {
  findings: LocaleFormatFinding[];
  counts: Record<string, number>;
  scannedFiles: number;
} {
  const findings: LocaleFormatFinding[] = [];
  let scannedFiles = 0;
  for (const root of SCAN_ROOTS) {
    for (const file of walk(join(WEB_ROOT, root))) {
      const rel = toPosix(relative(ROOT, file));
      scannedFiles += 1;
      const src = readFileSync(file, "utf8");
      for (const finding of findLocaleFormatFindings(src, rel)) {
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

export function lintLocaleFormat(baseline: Record<string, number> = loadBaseline()): LocaleFormatLintResult {
  const { findings, counts, scannedFiles } = scanLocaleFormat();
  const violations: string[] = [];
  const shrunk: string[] = [];
  for (const [file, count] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
    const allowed = baseline[file];
    if (allowed === undefined) {
      violations.push(`${file}: ${count} locale-format finding(s), file not in baseline`);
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
  const result = lintLocaleFormat();
  if (process.argv.includes("--update")) {
    const current = loadBaseline();
    const refused: string[] = [];
    for (const [file, count] of Object.entries(result.counts)) {
      const old = current[file];
      if (old === undefined) refused.push(`${file}: refusing to add a new baseline entry (${count})`);
      else if (count > old) refused.push(`${file}: refusing to raise baseline ${old} → ${count}`);
    }
    if (refused.length > 0) {
      for (const r of refused) console.log(`locale-format-lint  ${r}`);
      console.log("\nlocale-format-lint: FAIL — the baseline may only shrink.");
      process.exit(1);
    }
    writeBaseline(result.counts);
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    console.log(
      `locale-format-lint: baseline updated — ${Object.keys(result.counts).length} file(s), ${total} finding(s).`,
    );
    process.exit(0);
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.violations.length > 0 ? 1 : 0);
  }
  if (result.violations.length > 0) {
    for (const v of result.violations) console.log(`locale-format-lint  ${v}`);
    for (const f of result.findings) {
      console.log(`  ${f.file}:${f.line} [${f.kind}] ${f.text}`);
    }
    console.log(`\nlocale-format-lint: FAIL — ${result.violations.length} violation(s).`);
    process.exit(1);
  }
  for (const s of result.shrunk) console.log(`locale-format-lint: shrink — ${s}`);
  console.log(
    `locale-format-lint: PASS — ${result.scannedFiles} file(s) scanned, ${result.findings.length} finding(s) in ${Object.keys(result.counts).length} baselined file(s).`,
  );
}
