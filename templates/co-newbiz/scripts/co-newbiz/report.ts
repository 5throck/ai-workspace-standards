#!/usr/bin/env bun
// @version 1.1.1
/**
 * report — renders a Markdown deliverable to docx / pdf / hwpx through the
 * shared AST (python/report/), with the glossary appendix auto-appended
 * from glossary/*.yaml. Design v1.0 sections 3-3 (glossary tooling
 * integration), 4-8 (document renderer + CLI command).
 *
 * All three renderers consume mdast.parse_markdown() so the formats cannot
 * drift apart in layout structure. The PDF side registers the locale's TrueType
 * pair resolved by theme.py from the registry reportFont map (Korean keeps its
 * existing chain; Japanese resolves Noto Sans JP).
 *
 * Subprocess-safety pattern reused verbatim from driver-tree.ts /
 * fin-analyze.ts (Windows shell:true + winQuote() argument escaping).
 *
 * Usage:
 *   bun scripts/co-newbiz/report.ts <markdown-path> [--format docx,pdf,hwpx]
 *                                   [--out-dir <dir>] [--no-glossary] [--locale ko|en|ja]
 *
 * `--locale` (default ko) is passed to the Python renderers, which resolve the
 * locale's report font from app/web-next/i18n/locales.json and localize the
 * glossary appendix headings/columns (design §11.4 / §10).
 */

import { spawn } from "node:child_process";
import { resolve, dirname, join } from "node:path";
import { existsSync } from "node:fs";
import localeRegistry from "../../app/web-next/i18n/locales.json";
import { quoteWindowsArg } from "../../app/web-next/lib/windows-arg.ts";

export type ReportFormat = "docx" | "pdf" | "hwpx";

export interface RenderResult {
  format: ReportFormat;
  output: string;
  headings: number;
  paragraphs: number;
  tables: number;
  bullets: number;
  glossary_terms: number;
  validation?: string;
  font?: string;
  font_source?: string;
  locale?: string;
}

export interface RenderOptions {
  outDir?: string;
  noGlossary?: boolean;
  /** Report locale code from the locale registry (default: "ko"). */
  locale?: string;
}

const REGISTRY_LOCALES = new Set(
  ((localeRegistry as { locales?: Array<{ code: string; status?: string }> }).locales ?? [])
    .filter((entry) => entry.status !== "retired")
    .map((entry) => entry.code),
);

export function resolveReportLocale(locale: string | null | undefined): string {
  const loc = typeof locale === "string" && locale.trim() ? locale.trim() : "ko";
  if (!REGISTRY_LOCALES.has(loc)) {
    throw new Error(`Unsupported report locale: ${locale} (registered: ${[...REGISTRY_LOCALES].join(", ")})`);
  }
  return loc;
}

const RENDER_SCRIPTS: Record<ReportFormat, string> = {
  docx: "render_docx.py",
  pdf: "render_pdf.py",
  hwpx: "render_hwpx.py",
};

function winQuote(path: string): string {
  return process.platform === "win32" ? quoteWindowsArg(path) : path;
}

// Prefer the project venv (python/requirements.txt) when present — PEP 668
// system pythons often lack docx/reportlab and refuse global pip installs.
function resolvePythonBin(scriptDir: string): string {
  if (process.platform !== "win32") {
    const venvBin = resolve(scriptDir, "..", "..", ".venv", "bin", "python3");
    if (existsSync(venvBin)) return venvBin;
  }
  return process.platform === "win32" ? "python" : "python3";
}

function runPythonRenderer(scriptName: string, args: string[]): Promise<string> {
  return new Promise((resolveFn, reject) => {
    const scriptDir = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
    const scriptPath = resolve(scriptDir, "..", "..", "python", "report", scriptName);
    const pythonBin = resolvePythonBin(scriptDir);
    const quotedArgs = args.map(winQuote);
    const proc = spawn(pythonBin, [scriptPath, ...quotedArgs], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
      shell: process.platform === "win32",
    });

    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`${scriptName} exited with code ${code}: ${stderr || stdout}`));
      } else {
        resolveFn(stdout);
      }
    });
  });
}

export async function renderReport(
  markdownPath: string,
  formats: ReportFormat[],
  options: RenderOptions = {},
): Promise<RenderResult[]> {
  const absInput = resolve(markdownPath);
  if (!existsSync(absInput)) {
    throw new Error(`Markdown file not found: ${absInput}`);
  }
  for (const fmt of formats) {
    if (!(fmt in RENDER_SCRIPTS)) {
      throw new Error(`Unsupported report format: ${fmt} (expected docx | pdf | hwpx)`);
    }
  }

  const locale = resolveReportLocale(options.locale);
  const outDir = options.outDir ? resolve(options.outDir) : dirname(absInput);
  const baseName = markdownPath
    .replace(/[\\/]/g, "/")
    .split("/")
    .pop()!
    .replace(/\.[^.]+$/, "");

  const results: RenderResult[] = [];
  for (const fmt of formats) {
    const outputPath = join(outDir, `${baseName}.${fmt}`);
    const args = [absInput, outputPath, "--locale", locale];
    if (options.noGlossary) {
      args.push("--no-glossary");
    }
    const stdout = await runPythonRenderer(RENDER_SCRIPTS[fmt], args);
    // The renderer prints exactly one JSON summary line on stdout.
    const jsonLine = stdout
      .trim()
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .pop();
    if (!jsonLine) {
      throw new Error(`${RENDER_SCRIPTS[fmt]} produced no JSON summary: ${stdout}`);
    }
    results.push(JSON.parse(jsonLine));
  }
  return results;
}

if (import.meta.main) {
  const [markdownPath, ...rest] = process.argv.slice(2);
  if (!markdownPath) {
    console.error(
      "Usage: bun scripts/co-newbiz/report.ts <markdown-path> [--format docx,pdf,hwpx] [--out-dir <dir>] [--no-glossary] [--locale <code>]",
    );
    process.exit(1);
  }
  const fmtIdx = rest.indexOf("--format");
  const outDirIdx = rest.indexOf("--out-dir");
  const formats = (fmtIdx >= 0 ? rest[fmtIdx + 1] : "docx,pdf,hwpx").split(",").map((s) => s.trim()) as ReportFormat[];
  const outDir = outDirIdx >= 0 ? rest[outDirIdx + 1] : undefined;
  const noGlossary = rest.includes("--no-glossary");
  const localeIdx = rest.indexOf("--locale");
  const locale = localeIdx >= 0 ? rest[localeIdx + 1] : undefined;

  try {
    const results = await renderReport(markdownPath, formats, { outDir, noGlossary, locale });
    console.log(JSON.stringify(results, null, 2));
  } catch (err) {
    console.error(`report failed: ${(err as Error).message}`);
    process.exit(1);
  }
}
