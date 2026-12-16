#!/usr/bin/env bun
/**
 * Command implementations for the HWP adapter (kordoc pipeline engine + rhwp surface).
 * @version 1.1.0
 *
 * Design: docs/designs/2026-11-07-kordoc-rhwp-adoption-hwp-domain-design.md
 *
 * Encoded discipline (D5):
 *  (a) patch is ONE transaction: patch -> read-back -> compare --json stats;
 *      all three artifacts are reported, the original is never overwritten.
 *  (b) compare yields diff DATA; the singu-daejopyo document is adapter-assembled
 *      (lib/singu.ts) from that data.
 *  (c) exit codes are captured pipe-free (lib/exec.ts). kordoc compare exit 1 =
 *      success-with-diff by documented contract.
 *  (d) OCR models preloaded via check-ocr-models before the first OCR use.
 *  (e) PDF/OCR is a separate failure domain (PdfOcrDomainError) with the fallback
 *      chain rhwp export-pdf -> kordoc read.
 *  (f) grammar pins: rhwp exports use `-o` (never --out-dir); kordoc generate
 *      inline-style warnings are non-blocking, log-only.
 *  (g) generate warnings are logged, never gate; the gate is `lint --gate`.
 *
 * D4: setup / mcp / mcp-serve are never constructed here (refused at dispatch).
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { GateFailureError, PdfOcrDomainError, PipelineError, UsageError } from "./errors.ts";
import { formatDetail, run, runChecked, type RunResult } from "./exec.ts";
import { auditHwpx, type AuditResult } from "./audit.ts";
import { resolvePinnedBins } from "./paths.ts";
import { buildSinguDaejopyo, parseCompareJson } from "./singu.ts";

const OCR_REMEDIATION =
  "OCR models are missing or the OCR path failed. Remediation: run " +
  "`bun scripts/hwp/hwp-adapter.ts check-ocr-models` (downloads PP-OCRv5 det+rec, ~19MB), " +
  "or side-load models offline via `kordoc models` (SHA-256 verified). See design D5(d).";

// ── kordoc: generate ────────────────────────────────────────────────────────

export interface GenerateOptions {
  input: string;
  output: string;
  preset?: string;
  org?: string;
  summary?: string;
  /** Cover date ('YYYY. M. D.') — pass a FIXED value when reproducibility matters. */
  date?: string;
  /** Suppress the cover page (--no-cover). Note: a cover-bearing document makes
   *  kordoc patch fall back to its rewrite path for whole-cover edits (exit 2). */
  cover?: boolean;
}

export interface GenerateResult {
  output: string;
  preset: string;
  /** Non-blocking generate-time warnings (D5g) — logged, never gate. */
  warnings: string[];
}

export async function cmdGenerate(opts: GenerateOptions): Promise<GenerateResult> {
  const { kordocBin } = resolvePinnedBins();
  const argv = [kordocBin, "generate", opts.input, "-o", opts.output];
  const preset = opts.preset ?? "보고서";
  argv.push("--preset", preset);
  if (opts.org) argv.push("--org", opts.org);
  if (opts.summary) argv.push("--summary", opts.summary);
  if (opts.date) argv.push("--date", opts.date);
  if (opts.cover === false) argv.push("--no-cover");

  const result = await run(argv);
  // Warnings ride stdout/stderr with exit 0 — non-blocking, log-only (D5g).
  const warnings = `${result.stdout}\n${result.stderr}`
    .split("\n")
    .filter((line) => line.includes("⚠") || line.includes("⚠️"))
    .map((line) => line.trim());

  if (!result.ok) {
    throw new PipelineError(
      `kordoc generate failed (exit ${result.exitCode})`,
      "Check the markdown source and preset name; see `kordoc generate --help`.",
      formatDetail(result),
    );
  }
  if (!existsSync(opts.output)) {
    throw new PipelineError(
      `kordoc generate reported success but the output file is missing: ${opts.output}`,
      "Inspect kordoc stdout; verify the -o path is writable.",
      formatDetail(result),
    );
  }
  if (warnings.length > 0) {
    // D5(g): log-only signal. The gate is lint --gate, not "generate warnings = 0".
    console.error(`[hwp-adapter] generate warnings (non-blocking, D5g): ${warnings.length}`);
    for (const w of warnings) console.error(`  ${w}`);
  }
  return { output: opts.output, preset, warnings };
}

// ── kordoc: read (default command — plain files pass-through) ───────────────

export interface ReadOptions {
  input: string;
  output?: string;
  ocr?: boolean;
  extraFlags?: string[];
}

/** Read a document to markdown via kordoc's default (no-subcommand) conversion. */
export async function cmdRead(opts: ReadOptions): Promise<{ output: string | null; markdown: string }> {
  const { kordocBin } = resolvePinnedBins();
  const argv = [kordocBin, opts.input];
  if (opts.output) argv.push("-o", opts.output);
  if (opts.ocr) argv.push("--ocr");
  if (opts.extraFlags) argv.push(...opts.extraFlags);

  const result = await run(argv);
  if (!result.ok) {
    throw new PipelineError(
      `kordoc read failed (exit ${result.exitCode})`,
      "Verify the input document is readable; see `kordoc --help`.",
      formatDetail(result),
    );
  }
  const markdown = opts.output && existsSync(opts.output)
    ? readFileSync(opts.output, "utf8")
    : result.stdout;
  return { output: opts.output ?? null, markdown };
}

// ── kordoc: patch transaction (D5a) ─────────────────────────────────────────

export interface PatchOptions {
  original: string;
  editedMarkdown: string;
  output: string;
}

export interface PatchTransactionResult {
  /** Artifact 1: the patch result envelope from kordoc patch --json. */
  patch: {
    success: boolean;
    output: string;
    applied: number;
    skipped: string[];
    verification: { added: number; removed: number; modified: number; unchanged: number };
    /** kordoc patch exit 2 = a rewrite fallback file was also written. */
    rewriteFallback: boolean;
  };
  /** Artifact 2: read-back markdown of the patched output. */
  readBack: string;
  /** Artifact 3: compare stats (original vs patched output). */
  compareStats: { added: number; removed: number; modified: number; unchanged: number };
  compare: unknown;
}

interface KordocPatchJson {
  success?: boolean;
  output?: string;
  applied?: number;
  skipped?: unknown[];
  verification?: { added?: number; removed?: number; modified?: number; unchanged?: number };
}

/**
 * ONE verification transaction (D5a): patch -> read-back -> compare --json.
 * The original document is never overwritten: the adapter refuses an --out that
 * resolves to the --original path, and patch always writes to a new file.
 */
export async function patchTransaction(opts: PatchOptions): Promise<PatchTransactionResult> {
  const { kordocBin } = resolvePinnedBins();
  const original = resolvePath(opts.original);
  const output = resolvePath(opts.output);
  if (!existsSync(original)) {
    throw new UsageError(`patch original not found: ${original}`, "Pass an existing HWPX/HWP path.");
  }
  if (!existsSync(opts.editedMarkdown)) {
    throw new UsageError(`patch edited markdown not found: ${opts.editedMarkdown}`, "Pass an existing markdown path.");
  }
  if (output === original) {
    // D5(a): on any mismatch save a new version; NEVER overwrite the original.
    throw new UsageError(
      "patch --out must not equal the original path (the transaction never overwrites the original, D5a)",
      "Choose a different output path.",
    );
  }

  const patchArgv = [
    kordocBin, "patch", original, opts.editedMarkdown,
    "-o", output, "--json", "--silent",
  ];
  const patchResult = await run(patchArgv);
  // Exit 0 = in-place apply OK. Exit 2 = edits that could not be applied in place
  // were written to a `<output>.rewrite.hwpx` fallback; the transaction CONTINUES
  // (the output still exists) but the fallback is reported. Other codes are fatal.
  if (patchResult.exitCode !== 0 && patchResult.exitCode !== 2) {
    throw new PipelineError(
      `kordoc patch failed (exit ${patchResult.exitCode})`,
      "Inspect the edited markdown against the original document; see `kordoc patch --help`.",
      formatDetail(patchResult),
    );
  }
  if (!existsSync(output)) {
    throw new PipelineError(
      `kordoc patch reported success but the output file is missing: ${output}`,
      "Inspect kordoc patch stdout/stderr.",
      formatDetail(patchResult),
    );
  }

  let patchJson: KordocPatchJson = {};
  try {
    patchJson = JSON.parse(patchResult.stdout) as KordocPatchJson;
  } catch {
    throw new PipelineError(
      "kordoc patch --json stdout was not parseable JSON",
      "Re-run with --json and inspect raw stdout.",
      formatDetail(patchResult),
    );
  }

  // Artifact 2: read-back.
  const readBack = await cmdRead({ input: output });

  // Artifact 3: compare original vs patched output. exit 1 = differences found = expected here.
  const compare = await cmdCompare({ a: original, b: output });

  return {
    patch: {
      success: patchJson.success !== false,
      output,
      applied: patchJson.applied ?? 0,
      skipped: (patchJson.skipped ?? []) as string[],
      verification: {
        added: patchJson.verification?.added ?? 0,
        removed: patchJson.verification?.removed ?? 0,
        modified: patchJson.verification?.modified ?? 0,
        unchanged: patchJson.verification?.unchanged ?? 0,
      },
      rewriteFallback: patchResult.exitCode === 2,
    },
    readBack: readBack.markdown,
    compareStats: compare.stats,
    compare: compare.json,
  };
}

// ── kordoc: compare (D5b/D5c) ───────────────────────────────────────────────

export interface CompareOptions {
  a: string;
  b: string;
  jsonOut?: string;
}

export interface CompareResult {
  hasDifferences: boolean;
  exitCode: number;
  stats: { added: number; removed: number; modified: number; unchanged: number };
  json: unknown;
}

/**
 * Document compare. D5(c): kordoc compare exits 1 when "differences found" —
 * that is SUCCESS by the documented contract, never an adapter error.
 * (Exit codes are captured pipe-free by construction — see lib/exec.ts.)
 */
export async function cmdCompare(opts: CompareOptions): Promise<CompareResult> {
  const { kordocBin } = resolvePinnedBins();
  for (const f of [opts.a, opts.b]) {
    if (!existsSync(f)) {
      throw new UsageError(`compare input not found: ${f}`, "Pass two existing document paths.");
    }
  }
  const argv = [kordocBin, "compare", opts.a, opts.b, "--json"];
  const result = await run(argv);

  if (result.exitCode !== 0 && result.exitCode !== 1) {
    throw new PipelineError(
      `kordoc compare failed (exit ${result.exitCode}; expected 0=identical or 1=differences-found)`,
      "Verify both inputs are readable documents.",
      formatDetail(result),
    );
  }
  const parsed = parseCompareJson(result.stdout);
  if (opts.jsonOut) {
    await Bun.write(opts.jsonOut, JSON.stringify(parsed, null, 2) + "\n");
  }
  return {
    hasDifferences: result.exitCode === 1,
    exitCode: result.exitCode,
    stats: parsed.stats,
    json: parsed,
  };
}

// ── singu-daejopyo assembly (D5b) ───────────────────────────────────────────

export interface SinguCommandOptions {
  compareJsonPath?: string;
  /** Raw compare JSON string (alternative to reading a file). */
  compareJsonRaw?: string;
  out?: string;
  title?: string;
  includeUnchanged?: boolean;
}

/** Assemble the singu-daejopyo markdown from a compare payload (adapter work, D5b). */
export async function cmdSingu(opts: SinguCommandOptions): Promise<{ markdown: string; output: string | null }> {
  let raw: string;
  if (opts.compareJsonRaw !== undefined) {
    raw = opts.compareJsonRaw;
  } else if (opts.compareJsonPath) {
    if (!existsSync(opts.compareJsonPath)) {
      throw new UsageError(`compare JSON not found: ${opts.compareJsonPath}`, "Run `compare --json-out` first or pass raw JSON.");
    }
    raw = readFileSync(opts.compareJsonPath, "utf8");
  } else {
    throw new UsageError("singu requires --compare <file> or --compare-raw <json>", "Provide compare data.");
  }
  const markdown = buildSinguDaejopyo(parseCompareJson(raw), {
    title: opts.title,
    includeUnchanged: opts.includeUnchanged,
  });
  if (opts.out) {
    await Bun.write(opts.out, markdown + "\n");
    return { markdown, output: opts.out };
  }
  return { markdown, output: null };
}

// ── kordoc: lint (gate signal, D5g) ─────────────────────────────────────────

export interface LintResult {
  gate: boolean;
  passed: boolean;
  exitCode: number;
  summary: { total: number; errors: number; ok: boolean; gate?: boolean } | null;
  findings: unknown[];
  raw: unknown;
}

/** Official-document notation lint. `--gate` violations are the ONLY gate signal (D5g). */
export async function cmdLint(input: string, gate: boolean): Promise<LintResult> {
  const { kordocBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new UsageError(`lint input not found: ${input}`, "Pass an existing md/doc path.");
  }
  const argv = [kordocBin, "lint", input, "--json"];
  if (gate) argv.push("--gate");
  const result = await run(argv);
  // kordoc lint: exit 1 when errors (or gate violations) exist. That is a GATE
  // result, not an adapter failure — surface it as structured data.
  let raw: unknown = null;
  try {
    raw = JSON.parse(result.stdout);
  } catch {
    if (result.exitCode !== 0 && result.exitCode !== 1) {
      throw new PipelineError(
        `kordoc lint failed (exit ${result.exitCode})`,
        "Verify the input file type (md/txt/HWPX/HWP/PDF).",
        formatDetail(result),
      );
    }
  }
  const rawObj = (raw ?? {}) as { summary?: LintResult["summary"]; findings?: unknown[] };
  const errors = rawObj.summary?.errors ?? 0;
  const passed = result.exitCode === 0 && errors === 0;
  return {
    gate,
    passed,
    exitCode: result.exitCode,
    summary: rawObj.summary ?? null,
    findings: rawObj.findings ?? [],
    raw,
  };
}

// ── kordoc: validate ────────────────────────────────────────────────────────

export interface ValidateResult {
  valid: boolean;
  ok: boolean;
  issues: string[];
  entryCount: number | null;
}

export async function cmdValidate(input: string): Promise<ValidateResult> {
  const { kordocBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new UsageError(`validate input not found: ${input}`, "Pass an existing HWPX path.");
  }
  const result = await runChecked(
    [kordocBin, "validate", input, "--json"],
    (r) =>
      new GateFailureError(
        `kordoc validate gate FAILED (exit ${r.exitCode}) — HWPX structure check`,
        "Inspect issues in the JSON output; repair the document before delivery.",
        formatDetail(r),
      ),
  );
  const parsed = JSON.parse(result.stdout) as { ok?: boolean; issues?: string[]; entryCount?: number };
  const valid = parsed.ok === true;
  if (!valid) {
    throw new GateFailureError(
      "kordoc validate gate FAILED — document structurally invalid",
      "Repair per the issues list.",
      formatDetail(result),
    );
  }
  return { valid, ok: true, issues: parsed.issues ?? [], entryCount: parsed.entryCount ?? null };
}

// ── adapter: audit (structural + style, no external binary) ─────────────────

export interface AuditCommandOptions {
  input: string;
  bodySize?: number;
  deny?: string[];
  gate?: boolean;
}

/**
 * Read-only audit of a finished HWPX. Complements the two machine gates rather
 * than replacing them: `validate` proves the package is sound and `reverse
 * --verify` proves the IR round-trips, but only this surface reports template
 * residue (non-black text), italics and font-size drift. Runs with no pinned
 * binary — safe in CI.
 */
export async function cmdAudit(opts: AuditCommandOptions): Promise<AuditResult> {
  return auditHwpx({
    input: opts.input,
    bodySize: opts.bodySize,
    deny: opts.deny,
    gate: opts.gate,
  });
}

// ── kordoc: fill ────────────────────────────────────────────────────────────

export interface FillOptions {
  input?: string;
  template?: string; // gian | gian-simple
  fields: string; // key=value pairs (comma separated) passed verbatim as ONE argv element
  output: string;
}

export async function cmdFill(opts: FillOptions): Promise<{ output: string }> {
  const { kordocBin } = resolvePinnedBins();
  const argv = [kordocBin, "fill"];
  if (opts.template) argv.push("--template", opts.template);
  else if (opts.input) argv.push(opts.input);
  else {
    throw new UsageError("fill requires --template <name> or --in <file>", "See `kordoc fill --help`.");
  }
  // NOTE: `fields` is a single argv element — no shell splitting/interpolation (D4/D5c).
  argv.push("--fields", opts.fields);
  argv.push("-o", opts.output);

  const result = await runChecked(
    argv,
    (r) =>
      new PipelineError(
        `kordoc fill failed (exit ${r.exitCode})`,
        "Check field names via `kordoc fill --dry-run` and the -o path.",
        formatDetail(r),
      ),
  );
  if (!existsSync(opts.output)) {
    throw new PipelineError(
      `kordoc fill reported success but the output file is missing: ${opts.output}`,
      "Inspect kordoc fill output.",
      formatDetail(result),
    );
  }
  return { output: opts.output };
}

// ── kordoc: render (structural emission; D8 no pixel contract) ─────────────

export interface RenderOptions {
  input: string;
  format: "png" | "svg" | "pdf" | "html" | "jpeg";
  out: string; // single file (-o)
  pages?: string;
}

export interface RenderResult {
  output: string;
  format: string;
  bytes: number;
}

export async function cmdRender(opts: RenderOptions): Promise<RenderResult> {
  const { kordocBin } = resolvePinnedBins();
  if (!existsSync(opts.input)) {
    throw new UsageError(`render input not found: ${opts.input}`, "Pass an existing document path.");
  }
  const argv = [kordocBin, "render", opts.input, "--format", opts.format, "-o", opts.out];
  if (opts.pages) argv.push("--pages", opts.pages);
  const result = await runChecked(
    argv,
    (r) =>
      new PipelineError(
        `kordoc render failed (exit ${r.exitCode})`,
        "Verify the format/pages/out flags; see `kordoc render --help`.",
        formatDetail(r),
      ),
  );
  if (!existsSync(opts.out)) {
    throw new PipelineError(
      `kordoc render reported success but the output file is missing: ${opts.out}`,
      "Inspect kordoc render stdout (it names the emitted path).",
      formatDetail(result),
    );
  }
  return { output: opts.out, format: opts.format, bytes: statSync(opts.out).size };
}

// ── kordoc: OCR model preflight (D5d) ───────────────────────────────────────

export async function cmdCheckOcrModels(): Promise<{ ok: boolean; detail: string }> {
  const { kordocBin } = resolvePinnedBins();
  const result = await run([kordocBin, "check-ocr-models"], { timeoutMs: 600_000 });
  if (!result.ok) {
    throw new PdfOcrDomainError(
      `kordoc check-ocr-models failed (exit ${result.exitCode})`,
      OCR_REMEDIATION,
      formatDetail(result),
    );
  }
  const detail = (result.stdout + result.stderr).trim();
  return { ok: true, detail };
}

// ── PDF/OCR failure domain (D5e) ────────────────────────────────────────────

/** kordoc read of a PDF (or any PDF-shaped input) — separate failure domain. */
export async function cmdPdfRead(input: string, output?: string): Promise<{ markdown: string; output: string | null }> {
  const { kordocBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new PdfOcrDomainError(
      `PDF input not found: ${input}`,
      "This is the PDF/OCR failure domain (D5e). Verify the PDF path; if a PDF is needed from an HWPX, use the fallback chain `rhwp export-pdf` -> `kordoc read` (adapter command `pdf`).",
    );
  }
  const argv = [kordocBin, input];
  if (output) argv.push("-o", output);
  const result = await run(argv);
  if (!result.ok) {
    throw new PdfOcrDomainError(
      `kordoc PDF read failed (exit ${result.exitCode})`,
      "PDF is a reading FALLBACK, never a fidelity path (D5e). Keep the source HWPX; re-export the PDF via rhwp if it is corrupted.",
      formatDetail(result),
    );
  }
  const markdown = output && existsSync(output) ? readFileSync(output, "utf8") : result.stdout;
  return { markdown, output: output ?? null };
}

/**
 * OCR ingestion: preflight model check first (D5d), then kordoc read --ocr.
 * Failures here are PdfOcrDomainError with the model side-load remediation.
 */
export async function cmdOcr(input: string, output?: string): Promise<{ markdown: string; output: string | null; preflight: string }> {
  const { kordocBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new PdfOcrDomainError(
      `OCR input not found: ${input}`,
      "This is the PDF/OCR failure domain (D5e). Pass an existing image/PDF path.",
    );
  }
  // D5(d): preflight BEFORE first OCR use — closed-network/first-boot environments
  // must not fail mid-task.
  const preflight = await cmdCheckOcrModels();
  const argv = [kordocBin, input, "--ocr"];
  if (output) argv.push("-o", output);
  const result = await run(argv, { timeoutMs: 600_000 });
  if (!result.ok) {
    throw new PdfOcrDomainError(
      `kordoc OCR read failed (exit ${result.exitCode})`,
      OCR_REMEDIATION,
      formatDetail(result),
    );
  }
  const markdown = output && existsSync(output) ? readFileSync(output, "utf8") : result.stdout;
  return { markdown, output: output ?? null, preflight: preflight.detail };
}

// ── rhwp surface ────────────────────────────────────────────────────────────

export interface RhwpInfoResult {
  json: Record<string, unknown>;
  format: string;
  pageCount: number | null;
  title: string | null;
}

export async function cmdRhwpInfo(input: string): Promise<RhwpInfoResult> {
  const { rhwpBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new UsageError(`rhwp info input not found: ${input}`, "Pass an existing HWP/HWPX path.");
  }
  const result = await runChecked(
    [rhwpBin, "info", input, "--json"],
    (r) =>
      new PipelineError(
        `rhwp info failed (exit ${r.exitCode})`,
        "Verify the document opens in rhwp; see `rhwp info --help`.",
        formatDetail(r),
      ),
  );
  const json = JSON.parse(result.stdout) as Record<string, unknown>;
  return {
    json,
    format: String(json.format ?? ""),
    pageCount: typeof json.pageCount === "number" ? json.pageCount : null,
    title: typeof json.title === "string" ? json.title : null,
  };
}

export interface RhwpExportOptions {
  input: string;
  /** Directory for svg/png exports, file path for pdf (D5f grammar pin). */
  out: string;
  page?: string;
}

/** rhwp export-svg / export-png. Grammar pin (D5f): `-o <folder>`, never `--out-dir`. */
export async function cmdRhwpExport(kind: "svg" | "png", opts: RhwpExportOptions): Promise<{ outDir: string; files: string[] }> {
  const { rhwpBin } = resolvePinnedBins();
  if (!existsSync(opts.input)) {
    throw new UsageError(`rhwp export input not found: ${opts.input}`, "Pass an existing HWP/HWPX path.");
  }
  const argv = [rhwpBin, `export-${kind}`, opts.input, "-o", opts.out]; // D5(f): -o, never --out-dir
  if (opts.page) argv.push("-p", opts.page);
  const result = await runChecked(
    argv,
    (r) =>
      new PipelineError(
        `rhwp export-${kind} failed (exit ${r.exitCode})`,
        "Grammar pin: rhwp exports use `-o <folder>`; `--out-dir` is an unknown option (D5f).",
        formatDetail(r),
      ),
  );
  const files = [...new Bun.Glob(`*.${kind}`).scanSync({ cwd: opts.out })].sort();
  if (files.length === 0) {
    throw new PipelineError(
      `rhwp export-${kind} produced no .${kind} files in ${opts.out}`,
      "Inspect rhwp stderr; verify the -o folder path.",
      formatDetail(result),
    );
  }
  return { outDir: opts.out, files: files.map((f) => `${opts.out}/${f}`) };
}

/** rhwp export-pdf. Grammar pin (D5f): `-o <file>` for pdf. --json manifest parsed. */
export async function cmdRhwpExportPdf(input: string, outPdf: string): Promise<{ output: string; bytes: number; manifest: Record<string, unknown> }> {
  const { rhwpBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new UsageError(`rhwp export-pdf input not found: ${input}`, "Pass an existing HWP/HWPX path.");
  }
  const argv = [rhwpBin, "export-pdf", input, "-o", outPdf, "--json"]; // D5(f): -o <file>
  const result = await runChecked(
    argv,
    (r) =>
      new PdfOcrDomainError(
        `rhwp export-pdf failed (exit ${r.exitCode})`,
        "PDF export belongs to the PDF/OCR failure domain (D5e); the core HWPX pipeline is unaffected.",
        formatDetail(r),
      ),
  );
  let manifest: Record<string, unknown> = {};
  try {
    manifest = JSON.parse(result.stdout) as Record<string, unknown>;
  } catch {
    // Manifest is informational; the file check below is the hard gate.
  }
  if (!existsSync(outPdf)) {
    throw new PdfOcrDomainError(
      `rhwp export-pdf reported success but the PDF is missing: ${outPdf}`,
      "Inspect the rhwp manifest/stderr.",
      formatDetail(result),
    );
  }
  return { output: outPdf, bytes: statSync(outPdf).size, manifest };
}

export interface ReverseConvertResult {
  output: string;
  verify: { identical: boolean; diffCount: number } | null;
  verifyPages: { identical: boolean; before: number; after: number } | null;
  envelope: Record<string, unknown>;
}

/**
 * HWPX -> HWP5 reverse conversion via rhwp convert with BOTH gates
 * (`--verify` IR equality, `--verify-pages` page count). The adapter FAILS the
 * command if a gate fails (rhwp exits 3 on verify failure, 4 on page mismatch —
 * either way it is a GateFailureError here).
 */
export async function cmdReverseConvert(input: string, outHwp: string): Promise<ReverseConvertResult> {
  const { rhwpBin } = resolvePinnedBins();
  if (!existsSync(input)) {
    throw new UsageError(`reverse input not found: ${input}`, "Pass an existing HWPX path.");
  }
  const argv = [rhwpBin, "convert", input, outHwp, "--verify", "--verify-pages", "--json"];
  const result = await run(argv);
  if (result.exitCode === 3) {
    throw new GateFailureError(
      "rhwp convert --verify gate FAILED (exit 3): IR differs after re-parse",
      "The reverse conversion is not faithful — do not ship the HWP5. Keep the HWPX as the source of record.",
      formatDetail(result),
    );
  }
  if (result.exitCode === 4) {
    throw new GateFailureError(
      "rhwp convert --verify-pages gate FAILED (exit 4): page count changed across conversion",
      "The reverse conversion is not page-faithful — do not ship the HWP5.",
      formatDetail(result),
    );
  }
  if (!result.ok) {
    throw new PipelineError(
      `rhwp convert failed (exit ${result.exitCode})`,
      "See `rhwp convert --help`; gates report exit 3 (IR) / 4 (pages).",
      formatDetail(result),
    );
  }
  if (!existsSync(outHwp)) {
    throw new PipelineError(
      `rhwp convert reported success but the output is missing: ${outHwp}`,
      "Inspect the rhwp JSON envelope on stdout.",
      formatDetail(result),
    );
  }
  const envelope = JSON.parse(result.stdout) as Record<string, unknown>;
  const verify = (envelope.verify ?? null) as ReverseConvertResult["verify"];
  const verifyPages = (envelope.verifyPages ?? null) as ReverseConvertResult["verifyPages"];
  // Belt-and-braces: even with exit 0, a gate marked non-identical fails the command.
  if (verify && verify.identical === false) {
    throw new GateFailureError(
      "rhwp convert envelope reports verify.identical=false despite exit 0",
      "Treat as gate failure (design D5f gates fail the command).",
      formatDetail(result),
    );
  }
  if (verifyPages && verifyPages.identical === false) {
    throw new GateFailureError(
      "rhwp convert envelope reports verifyPages.identical=false despite exit 0",
      "Treat as gate failure (design D5f gates fail the command).",
      formatDetail(result),
    );
  }
  return { output: outHwp, verify, verifyPages, envelope };
}

// ── composite: PDF fallback chain (D5e) ─────────────────────────────────────

export interface PdfChainResult {
  pdf: { output: string; bytes: number; manifest: Record<string, unknown> };
  readBack: string;
}

/**
 * The D5(e) fallback chain for PDF-shaped needs: rhwp export-pdf -> kordoc read.
 * Both legs live in the PDF/OCR failure domain; a leg failure raises
 * PdfOcrDomainError and never implies a core-HWPX defect.
 */
export async function cmdPdfChain(input: string, outPdf: string, readBackOut?: string): Promise<PdfChainResult> {
  const pdf = await cmdRhwpExportPdf(input, outPdf);
  const readBack = await cmdPdfRead(pdf.output, readBackOut);
  return { pdf, readBack: readBack.markdown };
}

// ── pin diagnostics ─────────────────────────────────────────────────────────

export interface PinReport {
  kordoc: { bin: string; manifestPin: string; installedVersion: string | null };
  rhwp: { bin: string; manifestPin: string; installedVersion: string | null };
}/** Resolve pins and (best-effort) query the installed versions for drift. */
export async function cmdPaths(): Promise<PinReport> {
  const bins = resolvePinnedBins();
  const kordocVer = await run([bins.kordocBin, "--version"]);
  const rhwpVer = await run([bins.rhwpBin, "--version"]);
  const clean = (s: string) => s.trim().split("\n")[0]?.trim() ?? "";
  return {
    kordoc: {
      bin: bins.kordocBin,
      manifestPin: bins.kordocPin,
      installedVersion: kordocVer.ok ? clean(kordocVer.stdout) : null,
    },
    rhwp: {
      bin: bins.rhwpBin,
      manifestPin: bins.rhwpPin,
      installedVersion: rhwpVer.ok ? clean(rhwpVer.stdout) : null,
    },
  };
}
