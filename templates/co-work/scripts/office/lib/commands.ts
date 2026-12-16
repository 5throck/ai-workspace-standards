#!/usr/bin/env bun
/**
 * Command implementations for the Office adapter (OfficeCLI document engine).
 * @version 1.1.0
 *
 * Design: docs/designs/2026-11-11-officecli-adoption-design.md
 * Pivot surface extension: docs/designs/2026-11-15-office-pivottable-surface-design.md
 *
 * Role split (D1): OfficeCLI is the DOCX/XLSX full-pipeline engine and the PPTX
 * inspect/edit/render surface + NON-DECK fallback generator (PPTX-MASTER-FIRST
 * ladder — pptx-create requires a recorded routing rationale). The binary is
 * consumed verbatim behind this boundary; all coupling is one-directional.
 *
 * Encoded discipline (D5):
 *  (a) every spawn appends officecli's global --json (deterministic envelopes;
 *      the spike proved byte-identical repeats) — outputs may be diffed.
 *  (b) officecli's structured error envelopes are surfaced VERBATIM
 *      (CliOperationError carries error.code and error.suggestion when
 *      present — suggestion is never assumed to exist), exit 1.
 *  (c) ALL writes go through `batch` (atomic by default — any failed item
 *      rolls the whole batch back) + an immediate read-back: one transaction.
 *  (d) resident discipline: ANY officecli invocation on a file may auto-start
 *      a per-file resident (observed for create AND plain reads), so every
 *      command function ends by closing every file it touched; mutating flows
 *      save first (flush), then close; close runs on ALL exit paths (finally)
 *      — no leaked resident processes. Closes are idempotent and flushing
 *      (close = flush + stop), so liberal closing is always safe.
 *  (e) the officecli path-addressing grammar is passed through verbatim
 *      (/body/p[@paraId=..], /body/tbl[1]/tr[2], /Sheet1/D6,
 *      /slide[2]/group[@id=18]/shape[@id=15]).
 *  (f) merge (--data JSON, {{key}} replacement) is the standard form-filling
 *      path; unresolved placeholders fail the command (GateFailureError).
 *  (g) after every xlsx write the adapter asserts `view issues` = 0 AND
 *      evaluated:true on every formula cell written (GateFailureError
 *      otherwise) — formula evaluation is verified-on-write, checked AFTER
 *      save (the flush is what materializes computed values).
 *  (h) xlsx screenshots are an Excel UI mock with column truncation — VALUE
 *      inspection goes through view text/issues, never screenshots (the
 *      screenshot command's JSON output carries this caveat).
 *
 * Pivot discipline (2026-11-15 design, D2 rules (i)-(iii), probe-verified on
 * the pinned v1.0.161 binary):
 *  (i) refresh = remove+re-add transaction preserving the full captured prop
 *      set. Never a bare `set`: upstream set cannot carry the add-only props
 *      (topN/labelFilter/calculatedField{N}/showDrill/mergeLabels — set fails
 *      them outright), so a set-based refresh would silently drop them.
 *  (ii) remove-before-add is mandatory: the overlap guard
 *      (invalid_value, "output range overlaps existing pivot") precedes field
 *      validation, so a re-add at an occupied anchor fails before any field
 *      error can surface.
 *  (iii) pivot writes gate on issues:0 + validate no-errors + a
 *      MATERIALIZED-values readback: the pivot output range must carry
 *      materialized numeric cells (and the grand-total row when grand totals
 *      are on) — a success envelope alone is not acceptance.
 *
 * D3: screenshot/pptx-render are the ONLY browser-dependent paths; they run a
 * chrome-family browser preflight first and raise RenderDomainError (separate
 * failure domain) when absent. Every other path never touches the render
 * helper.
 *
 * D4: officeRun asserts the verb whitelist at spawn time (defense in depth —
 * a bare `officecli` invocation, i.e. a stdio MCP server, is structurally
 * impossible from this adapter); batch files are verb-checked item by item.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import {
  CliOperationError,
  GateFailureError,
  PipelineError,
  RefusedCommandError,
  RenderDomainError,
  UsageError,
} from "./errors.ts";
import { formatDetail, run, type RunResult } from "./exec.ts";
import { detectChromeFamilyBrowser, RENDER_FALLBACK_REMEDIATION, type DetectedBrowser } from "./browser.ts";
import {
  ALLOWED_OFFICECLI_VERBS,
  assertAllowedVerb,
  assertCopyGuard,
  isUnderDeliverablePresentations,
  resolvePinnedBin,
} from "./paths.ts";

// ── low-level officecli runner (D4/D5a/D5b) ──────────────────────────────────

/** officecli --json envelope shapes (grammar-lab verified; spike report §7). */
export interface OfficeEnvelope {
  success: boolean;
  data?: unknown;
  message?: string;
  error?: { error?: string; code?: string; suggestion?: string };
}

export interface OfficeRun {
  result: RunResult;
  envelope: OfficeEnvelope | null;
  /** Parsed stdout when it is valid JSON (envelope OR raw array). */
  json: unknown;
}

function parseJsonLoose(stdout: string): unknown {
  const t = stdout.trim();
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

function isOfficeEnvelope(v: unknown): v is OfficeEnvelope {
  return typeof v === "object" && v !== null && typeof (v as { success?: unknown }).success === "boolean";
}

/**
 * Run officecli with the verb whitelist asserted (D4) and the global --json
 * appended (D5a). Non-zero exits map to CliOperationError when the stdout
 * carries the structured error envelope ({success:false,error:{...}}) — relayed
 * VERBATIM (D5b) — and to PipelineError otherwise (e.g. the atomic-batch
 * failure envelope, which carries data but no error object).
 */
async function officeRun(argv: string[], opts: { timeoutMs?: number } = {}): Promise<OfficeRun> {
  assertAllowedVerb(argv);
  const withJson = argv.includes("--json") ? argv : [...argv, "--json"];
  const result = await run(withJson, opts);
  const json = parseJsonLoose(result.stdout);
  const envelope = isOfficeEnvelope(json) ? json : null;

  if (!result.ok) {
    const envErr = envelope?.error;
    if (envelope && envelope.success === false && envErr?.error) {
      throw new CliOperationError(
        envErr.error,
        envErr.code ?? "unknown",
        typeof envErr.suggestion === "string" ? envErr.suggestion : null, // D5b: suggestion is NOT assumed
        formatDetail(result),
      );
    }
    throw new PipelineError(
      `officecli ${argv[1]} failed (exit ${result.exitCode})`,
      "Inspect the detail block; see `officecli help <verb>` (help reading is permitted, D4).",
      formatDetail(result),
    );
  }
  if (!json) {
    throw new PipelineError(
      `officecli ${argv[1]} exited 0 but produced non-JSON stdout (D5a requires deterministic envelopes)`,
      "Re-run and inspect raw stdout; if it persists, hold the pin and file against the adapter.",
      formatDetail(result),
    );
  }
  return { result, envelope, json };
}

/** Best-effort `close` — used on every exit path so no resident leaks (D5d). */
async function closeBestEffort(file: string): Promise<boolean> {
  try {
    const { bin } = resolvePinnedBin();
    await officeRun([bin, "close", file]);
    return true;
  } catch {
    return false;
  }
}

// ── envelope readers (shape-checked; never guessed) ─────────────────────────

interface BatchSummary {
  total: number;
  executed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  atomicRolledBack?: boolean;
}

interface BatchItemResult {
  index: number;
  success: boolean;
  output?: string;
  error?: string;
  code?: string;
  warnings?: Array<{ message: string; code?: string }>;
}

/** Flatten a view --json envelope into the plain text a reader would see. */
export function textFromViewEnvelope(env: OfficeEnvelope): string {
  const d = env.data;
  if (typeof d === "string") return d;
  if (typeof d !== "object" || d === null) return "";
  const data = d as Record<string, unknown>;
  if (Array.isArray(data.elements)) {
    // docx text mode: {totalElements, elements:[{path,type,text}]}
    return (data.elements as Array<{ text?: string }>).map((e) => e.text ?? "").join("\n");
  }
  if (Array.isArray(data.slides)) {
    // pptx text mode: {totalSlides, slides:[{index,path,texts[]}]}
    return (data.slides as Array<{ texts?: string[] }>)
      .map((s) => (s.texts ?? []).join("\n"))
      .join("\n\n");
  }
  if (Array.isArray(data.sheets)) {
    // xlsx text mode: {sheets:[{name,rows:[{row,cells:{A1:v}}]}]}
    const lines: string[] = [];
    for (const sheet of data.sheets as Array<{ name?: string; rows?: Array<{ cells?: Record<string, unknown> }> }>) {
      lines.push(`=== Sheet: ${sheet.name ?? "?"} ===`);
      for (const row of sheet.rows ?? []) {
        const cells = Object.entries(row.cells ?? {}).map(([k, v]) => `${k}=${String(v)}`);
        lines.push(cells.join("\t"));
      }
    }
    return lines.join("\n");
  }
  throw new PipelineError(
    "unrecognized view --json envelope shape (D5a determinism requires known shapes)",
    "Hold the pin and re-verify the envelope shape against `officecli help view`.",
    JSON.stringify(d).slice(0, 800),
  );
}

/** Issue count from a `view issues --json` envelope (shape-checked). */
export function issueCountFromEnvelope(env: OfficeEnvelope): number {
  const d = env.data as { count?: unknown; issues?: unknown } | undefined;
  if (typeof d?.count === "number") return d.count;
  if (Array.isArray(d?.issues)) return (d.issues as unknown[]).length;
  throw new PipelineError(
    "unrecognized `view issues --json` envelope shape",
    "Hold the pin and re-verify against `officecli help view`.",
    JSON.stringify(d).slice(0, 400),
  );
}

// ── batch machinery (D5c) ────────────────────────────────────────────────────

export interface BatchOp {
  command: string;
  parent?: string;
  path?: string;
  path2?: string;
  type?: string;
  props?: Record<string, string>;
  selector?: string;
  to?: string;
  after?: string;
  before?: string;
  index?: number;
}

/**
 * Read a batch ops file and refuse any item whose verb is off the D4 allowlist.
 * The one extra item command accepted is "meta" — the dump replay header
 * ({"command":"meta","dumpVersion":2}), which is batch-format metadata, not an
 * officecli verb.
 */
export function readBatchOps(batchPath: string): BatchOp[] {
  if (!existsSync(batchPath)) {
    throw new UsageError(`batch ops file not found: ${batchPath}`, "Pass an existing JSON array of batch items.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(batchPath, "utf8"));
  } catch (e) {
    throw new UsageError(`batch ops file is not valid JSON: ${batchPath}`, "Fix the JSON array.", String(e));
  }
  if (!Array.isArray(parsed)) {
    throw new UsageError(`batch ops file must be a JSON array: ${batchPath}`, "See `officecli help batch`.");
  }
  for (const item of parsed as BatchOp[]) {
    const cmd = item?.command;
    const isMeta = typeof cmd === "string" && cmd === "meta";
    if (!item || typeof cmd !== "string" || (!isMeta && !ALLOWED_OFFICECLI_VERBS.has(cmd))) {
      // D4: a batch file is just another way to spell an argv — same whitelist.
      throw new RefusedCommandError(
        `batch item command ${JSON.stringify(cmd)} is not on the D4 verb whitelist`,
        "Every batch item's \"command\" must be one of: " + [...ALLOWED_OFFICECLI_VERBS].join(", ") +
          ' (plus the dump replay header "meta").',
      );
    }
  }
  return parsed as BatchOp[];
}

/**
 * Derive a deterministic read-back target from the batch (D5c read-back duty).
 * Preference: the last `set` (target survives the transaction), then the last
 * `add`'s parent, then a `move` target. Removed targets are skipped — the node
 * no longer exists, so reading it back would be meaningless.
 */
function deriveReadBackPath(ops: BatchOp[]): string | null {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]!;
    if (op.command === "set" && op.path) return op.path;
  }
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]!;
    if (op.command === "add" && op.parent) return op.parent;
    if (op.command === "move" && op.path) return op.path;
  }
  return null;
}

async function runBatch(file: string, batchPath: string): Promise<{ summary: BatchSummary; results: BatchItemResult[] }> {
  const { bin } = resolvePinnedBin();
  const runRes = await officeRun([bin, "batch", file, "--input", batchPath]);
  const data = runRes.envelope?.data as { results?: BatchItemResult[]; summary?: BatchSummary } | undefined;
  if (!data?.summary) {
    throw new PipelineError(
      "batch --json envelope carried no summary (unexpected shape)",
      "Re-run and inspect the raw envelope; hold the pin if it persists.",
      formatDetail(runRes.result),
    );
  }
  if (data.summary.failed > 0 || runRes.envelope?.success === false) {
    throw new PipelineError(
      `batch transaction failed: ${data.summary.failed} item(s) failed${data.summary.atomicRolledBack ? " — the whole batch was rolled back (atomic default, D5c)" : ""}`,
      "Fix the failing items; the atomic default leaves the document untouched on failure.",
      formatDetail(runRes.result),
    );
  }
  return { summary: data.summary, results: data.results ?? [] };
}

// ── gates (D5g) ──────────────────────────────────────────────────────────────

export interface FormulaCellProof {
  path: string;
  formula: string;
  computedValue: string | null;
  evaluated: boolean;
}

/** Issue gate: `view issues` must report at most `max` (default 0) issues (D5g). */
export async function assertIssuesGate(file: string, max = 0): Promise<number> {
  const { bin } = resolvePinnedBin();
  const runRes = await officeRun([bin, "view", file, "issues"]);
  const count = issueCountFromEnvelope(runRes.envelope!);
  if (count > max) {
    throw new GateFailureError(
      `xlsx issues gate FAILED: view issues reported ${count} issue(s) (allowed: ${max}) — design D5g`,
      "Inspect `view issues` output (formula_not_evaluated / formula_cache_stale / ...), repair, and re-run the write transaction.",
      formatDetail(runRes.result),
    );
  }
  return count;
}

/**
 * Formula gate: every batch item carrying props.formula + props.ref must read
 * back with format.evaluated === true (D5g: verified-on-write). Run AFTER save
 * — the flush is what materializes computed values. `sheet` is the worksheet
 * NAME used in get paths (e.g. /Sheet1/D6).
 */
export async function assertFormulaGate(file: string, ops: BatchOp[], sheet: string): Promise<FormulaCellProof[]> {
  const { bin } = resolvePinnedBin();
  const formulaOps = ops
    .filter((o) => o.command === "add" || o.command === "set")
    .filter((o) => o.props?.formula && o.props?.ref);
  const proofs: FormulaCellProof[] = [];
  for (const op of formulaOps) {
    const cellPath = `/${sheet}/${op.props!.ref}`;
    const runRes = await officeRun([bin, "get", file, cellPath]);
    const results =
      (runRes.envelope?.data as { results?: Array<{ path?: string; text?: string; format?: Record<string, unknown> }> } | undefined)
        ?.results ?? [];
    const node = results[0];
    if (!node) {
      throw new GateFailureError(
        `formula gate FAILED: get ${cellPath} returned no node — design D5g`,
        "Check the sheet name (--sheet) and the cell ref in the batch ops.",
        formatDetail(runRes.result),
      );
    }
    const evaluated = node.format?.evaluated === true;
    const proof: FormulaCellProof = {
      path: node.path ?? cellPath,
      formula: String(node.format?.formula ?? op.props!.formula),
      computedValue: typeof node.format?.computedValue === "string" ? node.format.computedValue : (node.text ?? null),
      evaluated,
    };
    if (!evaluated) {
      throw new GateFailureError(
        `formula gate FAILED: ${cellPath} (${proof.formula}) is not evaluated after save — design D5g`,
        "officecli computes formulas at save; ensure `save` ran and the formula references resolve. See `view issues --type formula_*`.",
        formatDetail(runRes.result),
      );
    }
    proofs.push(proof);
  }
  return proofs;
}

// ── create (docx/xlsx/pptx) ──────────────────────────────────────────────────

export type OfficeKind = "docx" | "xlsx" | "pptx";

export interface CreateOptions {
  output: string;
  batchPath?: string;
  /** Locale tag passthrough (officecli create --locale). Fixtures use "ko" for determinism. */
  locale?: string;
  force?: boolean;
  /** Worksheet NAME for the xlsx formula gate get-paths (default Sheet1). */
  sheet?: string;
}

export interface CreateResult {
  output: string;
  kind: OfficeKind;
  batch: { summary: BatchSummary } | null;
  /** D5g evidence for xlsx writes (null for non-xlsx). */
  issues: number | null;
  formulaCells: FormulaCellProof[];
  /** D5d evidence: the resident was closed (no leaked processes). */
  closed: boolean;
  locale?: string;
}

export async function createDocument(kind: OfficeKind, opts: CreateOptions): Promise<CreateResult> {
  const { bin } = resolvePinnedBin();
  const argv = [bin, "create", opts.output];
  if (opts.locale) argv.push("--locale", opts.locale);
  if (opts.force) argv.push("--force");
  await officeRun(argv);

  let batch: { summary: BatchSummary } | null = null;
  let issues: number | null = null;
  let formulaCells: FormulaCellProof[] = [];
  let closed = false;
  try {
    if (opts.batchPath) {
      const ops = readBatchOps(opts.batchPath);
      batch = await runBatch(opts.output, opts.batchPath);
      await officeRun([bin, "save", opts.output]); // D5d: flush — formulas compute at save
      if (kind === "xlsx") {
        issues = await assertIssuesGate(opts.output);
        formulaCells = await assertFormulaGate(opts.output, ops, opts.sheet ?? "Sheet1");
      }
    } else {
      await officeRun([bin, "save", opts.output]);
    }
  } finally {
    closed = await closeBestEffort(opts.output);
  }
  if (!existsSync(opts.output)) {
    throw new PipelineError(
      `create reported success but the output file is missing: ${opts.output}`,
      "Inspect officecli stdout; verify the path is writable.",
    );
  }
  return { output: opts.output, kind, batch, issues, formulaCells, closed, locale: opts.locale };
}

// ── edit (batch transaction: batch -> save -> gates -> read-back -> close) ───

export interface EditOptions {
  input: string;
  batchPath: string;
  /** Explicit read-back target (default: derived from the last write item). */
  readBackPath?: string;
  sheet?: string;
}

export interface EditResult {
  input: string;
  batch: { summary: BatchSummary };
  readBack: { path: string | null; text: string | null; node: unknown };
  issues: number | null;
  formulaCells: FormulaCellProof[];
  closed: boolean;
}

/**
 * The D5c write transaction: batch (atomic) -> save -> (xlsx: gates) ->
 * read-back -> close, one transaction. In-place edits of files under
 * deliverables/presentations/ are refused (copy-first guard) — edit an
 * explicit copy instead.
 */
export async function editDocument(kind: OfficeKind, opts: EditOptions): Promise<EditResult> {
  assertCopyGuard(opts.input);
  const { bin } = resolvePinnedBin();
  const ops = readBatchOps(opts.batchPath);

  let result: EditResult | null = null;
  try {
    const batch = await runBatch(opts.input, opts.batchPath);
    await officeRun([bin, "save", opts.input]); // D5d flush before gates/read-back consumers
    let issues: number | null = null;
    let formulaCells: FormulaCellProof[] = [];
    if (kind === "xlsx") {
      issues = await assertIssuesGate(opts.input);
      formulaCells = await assertFormulaGate(opts.input, ops, opts.sheet ?? "Sheet1");
    }
    // D5c: mandatory read-back before declaring the transaction done.
    const rbPath = opts.readBackPath ?? deriveReadBackPath(ops);
    let readBack: { path: string | null; text: string | null; node: unknown };
    if (rbPath) {
      readBack = { path: rbPath, text: null, node: await getNode(opts.input, rbPath) };
    } else {
      const viewRes = await officeRun([bin, "view", opts.input, "text", "--max-lines", "40"]);
      readBack = { path: null, text: textFromViewEnvelope(viewRes.envelope!), node: viewRes.envelope?.data ?? null };
    }
    result = { input: opts.input, batch, readBack, issues, formulaCells, closed: false };
    return result;
  } finally {
    const closed = await closeBestEffort(opts.input); // D5d: every exit path closes
    if (result) result.closed = closed;
  }
}

// ── read / view / query / dump ───────────────────────────────────────────────

export interface ReadResult {
  input: string;
  mode: string;
  text: string;
  /** Issue count when mode === "issues". */
  issues: number | null;
  /** Raw envelope data (shape varies per mode — deterministic per D5a). */
  data: unknown;
}

export async function viewDocument(
  file: string,
  mode: "text" | "outline" | "stats" | "issues",
  flags: { start?: string; end?: string; maxLines?: string; range?: string; type?: string; limit?: string } = {},
): Promise<ReadResult> {
  const { bin } = resolvePinnedBin();
  if (!existsSync(file)) {
    throw new UsageError(`view input not found: ${file}`, "Pass an existing .docx/.xlsx/.pptx path.");
  }
  const argv = [bin, "view", file, mode];
  if (flags.start) argv.push("--start", flags.start);
  if (flags.end) argv.push("--end", flags.end);
  if (flags.maxLines) argv.push("--max-lines", flags.maxLines);
  if (flags.range) argv.push("--range", flags.range);
  if (flags.type) argv.push("--type", flags.type);
  if (flags.limit) argv.push("--limit", flags.limit);
  const runRes = await officeRun(argv);
  await closeBestEffort(file); // reads may auto-start a resident too (D5d)
  return {
    input: file,
    mode,
    text: mode === "issues" ? "" : textFromViewEnvelope(runRes.envelope!),
    issues: mode === "issues" ? issueCountFromEnvelope(runRes.envelope!) : null,
    data: runRes.envelope?.data ?? null,
  };
}

export async function getNode(file: string, path: string): Promise<unknown> {
  const { bin } = resolvePinnedBin();
  const runRes = await officeRun([bin, "get", file, path]);
  const results = (runRes.envelope?.data as { results?: unknown[] } | undefined)?.results ?? [];
  if (results.length === 0) {
    await closeBestEffort(file);
    throw new PipelineError(
      `get returned no node for ${path}`,
      "Check the path grammar (D5e); consume officecli errors only through the envelope (D5b).",
      formatDetail(runRes.result),
    );
  }
  await closeBestEffort(file); // reads may auto-start a resident too (D5d)
  return results[0];
}

export interface QueryResult {
  selector: string;
  matches: number | null;
  data: unknown;
}

export async function queryElements(
  file: string,
  selector: string,
  opts: { compact?: boolean; fields?: string } = {},
): Promise<QueryResult> {
  const { bin } = resolvePinnedBin();
  const argv = [bin, "query", file, selector];
  if (opts.compact) argv.push("--compact");
  if (opts.fields) argv.push("--fields", opts.fields);
  const runRes = await officeRun(argv);
  await closeBestEffort(file); // reads may auto-start a resident too (D5d)
  const data = runRes.envelope?.data as { matches?: number } | undefined;
  return { selector, matches: typeof data?.matches === "number" ? data.matches : null, data: runRes.envelope?.data ?? null };
}

export interface DumpResult {
  input: string;
  path: string;
  items: unknown[];
  itemCount: number;
  writtenTo: string | null;
}

/** dump = replayable batch array (enveloped under --json; meta item first). */
export async function dumpSubtree(file: string, dumpPath: string, out?: string): Promise<DumpResult> {
  const { bin } = resolvePinnedBin();
  const runRes = await officeRun([bin, "dump", file, dumpPath]);
  const d = runRes.envelope?.data;
  const items = Array.isArray(d)
    ? d
    : Array.isArray((d as { items?: unknown[] } | undefined)?.items)
      ? (d as { items: unknown[] }).items
      : null;
  if (!items) {
    throw new PipelineError(
      "dump --json envelope carried no array (unexpected shape)",
      "Hold the pin and re-verify against `officecli help dump`.",
      formatDetail(runRes.result),
    );
  }
  if (out) await Bun.write(out, JSON.stringify(items, null, 2) + "\n");
  await closeBestEffort(file); // reads may auto-start a resident too (D5d)
  return { input: file, path: dumpPath, items, itemCount: items.length, writtenTo: out ?? null };
}

// ── merge (D5f standard form-filling path) ───────────────────────────────────

export interface MergeOptions {
  template: string;
  data: string; // JSON file path with the {{key}} values
  output: string;
  force?: boolean;
}

export interface MergeResult {
  output: string;
  replacedKeys: number | null;
  unresolvedPlaceholders: string[];
  readBackText: string;
  closed: boolean;
}

export async function mergeTemplate(opts: MergeOptions): Promise<MergeResult> {
  const { bin } = resolvePinnedBin();
  for (const f of [opts.template, opts.data]) {
    if (!existsSync(f)) {
      throw new UsageError(`merge input not found: ${f}`, "Pass an existing template document and a JSON values file.");
    }
  }
  const argv = [bin, "merge", opts.template, opts.output, "--data", opts.data];
  if (opts.force) argv.push("--force");
  const runRes = await officeRun(argv);
  await closeBestEffort(opts.template); // merge touches the template too (D5d)
  const d = (runRes.envelope?.data ?? {}) as { output?: string; replacedKeys?: number; unresolvedPlaceholders?: string[] };
  const unresolved = Array.isArray(d.unresolvedPlaceholders) ? d.unresolvedPlaceholders : [];
  if (unresolved.length > 0) {
    throw new GateFailureError(
      `merge left ${unresolved.length} unresolved placeholder(s): ${unresolved.join(", ")} — the standard fill path must fully resolve (D5f)`,
      "Add the missing keys to the --data JSON and re-run.",
      formatDetail(runRes.result),
    );
  }
  // Read-back: the merged output must contain none of the provided {{key}} literals.
  const values = JSON.parse(readFileSync(opts.data, "utf8")) as Record<string, unknown>;
  const viewRes = await officeRun([bin, "view", opts.output, "text"]);
  const text = textFromViewEnvelope(viewRes.envelope!);
  for (const key of Object.keys(values)) {
    if (text.includes(`{{${key}}}`)) {
      throw new GateFailureError(
        `merge read-back still contains {{${key}}} — the placeholder did not resolve (D5f)`,
        "Check the key spelling in the template document and the values JSON.",
        formatDetail(viewRes.result),
      );
    }
  }
  const closed = await closeBestEffort(opts.output);
  return {
    output: opts.output,
    replacedKeys: typeof d.replacedKeys === "number" ? d.replacedKeys : null,
    unresolvedPlaceholders: unresolved,
    readBackText: text,
    closed,
  };
}

// ── CSV import (xlsx) ────────────────────────────────────────────────────────

export interface ImportOptions {
  input: string;
  sheet: string; // sheet path e.g. /Sheet1
  csv: string;
  header?: boolean;
  startCell?: string;
  delimiter?: string;
}

export interface ImportResult {
  input: string;
  message: string;
  issues: number;
  closed: boolean;
}

export async function importCsv(opts: ImportOptions): Promise<ImportResult> {
  assertCopyGuard(opts.input); // import writes into the xlsx in place
  const { bin } = resolvePinnedBin();
  if (!existsSync(opts.csv)) {
    throw new UsageError(`import CSV not found: ${opts.csv}`, "Pass an existing .csv/.tsv file.");
  }
  const argv = [bin, "import", opts.input, opts.sheet, opts.csv];
  if (opts.header) argv.push("--header");
  if (opts.startCell) argv.push("--start-cell", opts.startCell);
  if (opts.delimiter) argv.push("--delimiter", opts.delimiter);
  const runRes = await officeRun(argv);
  const message = typeof runRes.envelope?.message === "string" ? runRes.envelope.message : String(runRes.envelope?.data ?? "");
  let issues: number;
  let closed = false;
  try {
    await officeRun([bin, "save", opts.input]);
    issues = await assertIssuesGate(opts.input); // D5g applies to xlsx writes incl. import
  } finally {
    closed = await closeBestEffort(opts.input);
  }
  return { input: opts.input, message, issues, closed };
}

// ── validate (machine gate) ──────────────────────────────────────────────────

export interface ValidateResult {
  input: string;
  message: string;
}

export async function validateDocument(file: string): Promise<ValidateResult> {
  const { bin } = resolvePinnedBin();
  if (!existsSync(file)) {
    throw new UsageError(`validate input not found: ${file}`, "Pass an existing .docx/.xlsx/.pptx path.");
  }
  const result = await run([bin, "validate", file, "--json"]);
  await closeBestEffort(file); // validate may auto-start a resident too (D5d)
  const json = parseJsonLoose(result.stdout) as OfficeEnvelope | null;
  const message =
    typeof json?.message === "string" ? json.message : typeof json?.data === "string" ? json.data : result.stdout.trim();
  const ok = result.exitCode === 0 && json?.success === true;
  if (!ok) {
    throw new GateFailureError(
      `validate gate FAILED (exit ${result.exitCode}) — OpenXML schema check: ${message || "(no message)"}`,
      "Repair the document before delivery; inspect the validate output for schema errors.",
      formatDetail(result),
    );
  }
  return { input: file, message };
}

// ── render axis (D3 preflight + separate failure domain; D8 proxy role) ──────

export interface RenderOptions {
  input: string;
  output: string;
  page?: string;
  range?: string;
  width?: string;
  height?: string;
  /** Test seam: inject the browser preflight (defaults to detectChromeFamilyBrowser). */
  browserCheck?: () => DetectedBrowser | null;
}

export interface RenderResult {
  output: string;
  bytes: number;
  page?: string;
  browser: DetectedBrowser;
  /** D8: pre-delivery acceptance proxy — never user acceptance. */
  role: string;
  /** D5h caveat for xlsx inputs. */
  limitation?: string;
}

/**
 * Screenshot render. D3: chrome-family preflight FIRST; absence raises
 * RenderDomainError (separate failure domain) pointing at the view text/issues
 * fallback. Document ops never reach this function.
 */
export async function screenshotRender(opts: RenderOptions): Promise<RenderResult> {
  const browser = (opts.browserCheck ?? detectChromeFamilyBrowser)();
  if (!browser) {
    throw new RenderDomainError(
      `browser preflight failed: no chrome-family browser found — render axis unavailable for ${opts.input}`,
      RENDER_FALLBACK_REMEDIATION,
    );
  }
  const { bin } = resolvePinnedBin();
  const ext = opts.input.toLowerCase().split(".").pop() ?? "";
  const argv = [bin, "view", opts.input, "screenshot", "-o", opts.output];
  if (opts.page) argv.push("--page", opts.page);
  if (opts.range) argv.push("--range", opts.range);
  if (opts.width) argv.push("--screenshot-width", opts.width);
  if (opts.height) argv.push("--screenshot-height", opts.height);
  const result = await run(argv, { timeoutMs: 180_000 }); // first render warms the browser (~6s observed)
  if (!result.ok) {
    await closeBestEffort(opts.input);
    throw new RenderDomainError(
      `screenshot render failed (exit ${result.exitCode})`,
      RENDER_FALLBACK_REMEDIATION,
      formatDetail(result),
    );
  }
  if (!existsSync(opts.output) || statSync(opts.output).size === 0) {
    await closeBestEffort(opts.input);
    throw new RenderDomainError(
      `screenshot reported success but the PNG is missing/empty: ${opts.output}`,
      RENDER_FALLBACK_REMEDIATION,
      formatDetail(result),
    );
  }
  await closeBestEffort(opts.input); // render may auto-start a resident too (D5d)
  return {
    output: opts.output,
    bytes: statSync(opts.output).size,
    page: opts.page,
    browser,
    role: "pre-delivery acceptance proxy (D8) — not user acceptance",
    limitation:
      ext === "xlsx"
        ? "xlsx screenshots are an Excel UI mock with column truncation — value inspection goes through view text/issues, never screenshots (D5h)"
        : undefined,
  };
}

// ── pptx-specific surfaces (D1 role b) ───────────────────────────────────────

export interface PptxCreateOptions {
  output: string;
  /** REQUIRED routing rationale (D1 rule 2): why ppt-master is unsuitable here. */
  rationale: string;
  batchPath?: string;
  locale?: string;
  force?: boolean;
}

export interface PptxCreateResult {
  output: string;
  /** The rationale echoed back for task-log capture (D1 rule 2). */
  rationale: string;
  routing: string;
  slides: number;
  closed: boolean;
}

/**
 * PPTX generation — FALLBACK-ONLY (D1 rule 2, DEC-20261111-02). Deck
 * deliverables route to the ppt-master chain exclusively; generation here is
 * permitted only for non-deck utility/internal artifacts, with the rationale
 * recorded per use (echoed into the command's JSON output for task-log
 * capture). An --out under deliverables/presentations/ is refused outright:
 * that location marks a deck deliverable (D1 rule 1).
 */
export async function pptxCreate(opts: PptxCreateOptions): Promise<PptxCreateResult> {
  if (!opts.rationale || opts.rationale.trim().length === 0) {
    throw new RefusedCommandError(
      "pptx-create refused: PPTX generation is FALLBACK-ONLY under the PPTX-MASTER-FIRST ladder (design D1 rule 2, DEC-20261111-02)",
      "Deck deliverables route to the ppt-master chain (SVG -> ppt-master; see the deck-emitter doctrine). " +
        "For a non-deck utility/internal artifact, re-run with --rationale \"<why ppt-master is unsuitable>\" — " +
        "the rationale is echoed into the JSON output for task-log capture.",
    );
  }
  if (isUnderDeliverablePresentations(opts.output)) {
    throw new RefusedCommandError(
      "pptx-create refused: --out resolves under deliverables/presentations/ — that is a DECK deliverable location (D1 rule 1)",
      "Deck deliverables are ppt-master-exclusive. Generate utility artifacts outside deliverables/presentations/ (e.g. tests/fixtures, deliverables/drafts probes).",
    );
  }
  const created = await createDocument("pptx", {
    output: opts.output,
    batchPath: opts.batchPath,
    locale: opts.locale,
    force: opts.force,
  });
  const outline = await viewOutlineQuick(opts.output);
  return {
    output: opts.output,
    rationale: opts.rationale.trim(),
    routing: "pptx-master-first fallback (D1 rule 2): non-deck utility artifact",
    slides: outline.slides,
    closed: created.closed,
  };
}

export interface OutlineQuick {
  slides: number;
  data: unknown;
}

/** Cheap outline read used as structural evidence (slide count). */
export async function viewOutlineQuick(file: string): Promise<OutlineQuick> {
  const { bin } = resolvePinnedBin();
  const runRes = await officeRun([bin, "view", file, "outline"]);
  await closeBestEffort(file); // reads may auto-start a resident too (D5d)
  const d = (runRes.envelope?.data ?? {}) as { totalSlides?: number; slides?: unknown[] };
  const slides = typeof d.totalSlides === "number" ? d.totalSlides : Array.isArray(d.slides) ? d.slides.length : 0;
  return { slides, data: runRes.envelope?.data ?? null };
}

// ── pivottable surface (2026-11-15 design D1/D2; probe-verified v1.0.161) ────
//
// pivottable is an ELEMENT, not a verb (design D1/D4 unchanged): every pivot
// operation below rides the already-allowlisted generic verbs
// add/get/query/remove on /<Sheet>/pivottable[N] paths. The adapter never
// constructs a `pivottable` verb (none exists upstream) and never uses `set`
// on a pivot path (D2 rule (i)).

/** Canonical add-prop emission order (D5a determinism — argv bytes are stable). */
const PIVOT_PROP_ORDER = [
  "source",
  "position",
  "rows",
  "cols",
  "filters",
  "values",
  "aggregate",
  "showDataAs",
  "topN",
  "labelFilter",
  "calculatedField",
  "sort",
  "layout",
  "name",
  "style",
  "grandTotals",
  "grandTotalCaption",
  "subtotals",
  "repeatLabels",
] as const;

/** Prop names that get/readback cannot recover (add-only upstream, probe+help verified). */
export const PIVOT_ADD_ONLY_PROPS: ReadonlyArray<string> = [
  "topN",
  "labelFilter",
  "calculatedField",
  "showDrill",
  "mergeLabels",
];

export interface PivotAddOptions {
  input: string;
  /** Worksheet NAME (e.g. Sheet1) — the pivot hangs under /<sheet>. */
  sheet: string;
  /** Source range, e.g. Sheet1!A1:D9 (required upstream). */
  source: string;
  /** Comma-separated row-axis field names. */
  rows?: string;
  /** Comma-separated column-axis field names. */
  cols?: string;
  /** Comma-separated Field:agg tuples (agg ∈ sum/avg/count/max/min/product/stdev/stdevp/var/varp/countNums). */
  values?: string;
  /** Anchor cell (e.g. F1); auto-placed after source when omitted. */
  position?: string;
  /** Comma-separated page/filter-axis field names. */
  filters?: string;
  /** Default aggregate when a values tuple omits ":agg". */
  aggregate?: string;
  /** Display mode: normal/percentOfTotal/percentOfRow/percentOfCol/runningTotal. */
  showDataAs?: string;
  /** ADD-ONLY: keep top-N row keys (pre-cache). */
  topN?: string;
  /** ADD-ONLY: pre-cache label filter 'field:type:value'. */
  labelFilter?: string;
  /** ADD-ONLY, repeatable: 'Name:=Formula' user-defined fields. */
  calculatedFields?: string[];
  /** Axis-label sort: asc/desc/locale/locale-desc/none. */
  sort?: string;
  /** Report layout: compact/outline/tabular. */
  layout?: string;
  /** Pivot table name (identifier). */
  name?: string;
  /** Built-in or custom pivot style name. */
  style?: string;
  /** Grand-total visibility: both/none/rows/cols/on/off/true/false. */
  grandTotals?: string;
  /** Caption text for the grand total (default 'Grand Total'). */
  grandTotalCaption?: string;
  /** Outer-level subtotals: on/off (upstream enum). */
  subtotals?: string;
  /** Repeat outer-axis item labels (fillDown). */
  repeatLabels?: string;
}

export interface PivotMaterialized {
  /** The range the readback was taken over, e.g. Sheet1!F1:G6. */
  range: string;
  /** view text slice of the materialized region (envelope folded to text). */
  text: string;
  /** Structural evidence for the D2(iii) gate. */
  nonEmptyCells: number;
  numericCells: number;
  /** Last non-empty row's caption + numeric total when present (grand-total row). */
  grandTotalRow: { caption: string; value: string } | null;
}

export interface PivotAddResult {
  input: string;
  sheet: string;
  source: string;
  /** The exact prop map sent to `add` (insertion order = emission order, D5a). */
  props: Record<string, string>;
  /** The add envelope's data string ("Added pivottable at /Sheet1/pivottable[1]"). */
  addOutput: string;
  /** Parsed pivot element path from addOutput. */
  pivotPath: string;
  /** The get definition node (post-write). */
  definition: unknown;
  /** D5g issues gate count (0 expected). */
  issues: number;
  /** D2(iii) validate gate message. */
  validateMessage: string;
  /** D2(iii) materialized-values readback evidence. */
  materialized: PivotMaterialized;
  closed: boolean;
}

export interface PivotGetResult {
  input: string;
  pivotPath: string;
  /** The full get definition node (path/type/childCount/format). */
  definition: unknown;
  /** view text slice over the definition's location range. */
  materialized: PivotMaterialized;
  closed: boolean;
}

export interface PivotRefreshResult {
  input: string;
  sheet: string;
  /** 1-based pivot index that was refreshed. */
  index: number;
  /** The element path that was removed. */
  removedPath: string;
  /** Props captured from the get definition and reapplied on re-add. */
  capturedProps: Record<string, string>;
  /** Add-only props that get/readback cannot recover on this pin (recorded, D2(i)). */
  unrecoverableAddOnlyProps: ReadonlyArray<string>;
  addOutput: string;
  /** The re-added pivot's element path. */
  pivotPath: string;
  /** The re-added pivot's materialized location (definition readback). */
  newLocation: string;
  issues: number;
  validateMessage: string;
  materialized: PivotMaterialized;
  closed: boolean;
}

/** Cell values from a `view text --json` envelope keyed "A1" -> string (shape-checked). */
function cellsFromViewEnvelope(env: OfficeEnvelope): Array<{ row: number; cells: Record<string, string> }> {
  const d = env.data as { sheets?: Array<{ rows?: Array<{ row?: number; cells?: Record<string, unknown> }> }> } | undefined;
  const sheets = d?.sheets;
  if (!Array.isArray(sheets)) {
    throw new PipelineError(
      "unrecognized `view text --json` envelope shape (expected sheets[].rows[].cells)",
      "Hold the pin and re-verify the envelope shape against `officecli help view`.",
      JSON.stringify(env.data).slice(0, 400),
    );
  }
  const rows: Array<{ row: number; cells: Record<string, string> }> = [];
  for (const sheet of sheets) {
    for (const r of sheet.rows ?? []) {
      const cells: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.cells ?? {})) cells[k] = String(v);
      rows.push({ row: typeof r.row === "number" ? r.row : rows.length + 1, cells });
    }
  }
  return rows;
}

function isNumericCell(v: string): boolean {
  const t = v.trim();
  if (t === "") return false;
  return Number.isFinite(Number(t));
}

/**
 * Fold a `view text --json` envelope over a pivot location range into the
 * PivotMaterialized evidence block (pure — shared by the D2(iii) gate and the
 * xlsx-pivot-get readback slice).
 */
function materializedFromViewEnvelope(range: string, env: OfficeEnvelope): PivotMaterialized {
  const rows = cellsFromViewEnvelope(env);
  let nonEmpty = 0;
  let numeric = 0;
  let grandTotalRow: PivotMaterialized["grandTotalRow"] = null;
  const nonEmptyRows = rows.filter((r) => Object.values(r.cells).some((v) => v.trim() !== ""));
  for (const r of rows) {
    for (const v of Object.values(r.cells)) {
      if (v.trim() === "") continue;
      nonEmpty++;
      if (isNumericCell(v)) numeric++;
    }
  }
  if (nonEmptyRows.length > 0) {
    const last = nonEmptyRows[nonEmptyRows.length - 1]!;
    const entries = Object.entries(last.cells).filter(([, v]) => v.trim() !== "");
    const numericEntry = entries.find(([, v]) => isNumericCell(v));
    const captionEntry = entries.find(([, v]) => !isNumericCell(v));
    if (numericEntry && captionEntry) {
      grandTotalRow = { caption: captionEntry[1], value: numericEntry[1] };
    }
  }
  return {
    range,
    text: textFromViewEnvelope(env),
    nonEmptyCells: nonEmpty,
    numericCells: numeric,
    grandTotalRow,
  };
}

/**
 * D2(iii) materialized-values readback: view text over the pivot's location
 * range and prove ordinary worksheet cells carry values — at least one numeric
 * cell, plus the grand-total row (caption + numeric total) when grand totals
 * are enabled. The pivot output is readable as plain cells (get/query report
 * childCount 0), which is what makes this gate implementable.
 */
async function readbackMaterializedPivot(
  file: string,
  sheetName: string,
  location: string,
  grandTotalsEnabled: boolean,
  bin: string,
): Promise<PivotMaterialized> {
  const range = `${sheetName}!${location}`;
  const viewRes = await officeRun([bin, "view", file, "text", "--range", range]);
  const materialized = materializedFromViewEnvelope(range, viewRes.envelope!);
  const failures: string[] = [];
  if (materialized.numericCells < 1) failures.push(`no materialized numeric cell in ${range}`);
  if (grandTotalsEnabled && !materialized.grandTotalRow) {
    failures.push(`grand-total row not found at the end of ${range} (grand totals enabled)`);
  }
  if (failures.length > 0) {
    throw new GateFailureError(
      `pivot materialized-values gate FAILED (D2(iii)): ${failures.join("; ")} — the success envelope alone is not acceptance`,
      "Inspect `view text --range` over the pivot location; verify the source range carries data rows and the add props are valid.",
      formatDetail(viewRes.result),
    );
  }
  return materialized;
}

/** Grand totals are disabled only for the explicit off enum (none/off/false). */
function grandTotalsDisabled(v: string | undefined): boolean {
  return v === "none" || v === "off" || v === "false";
}

/** Build the `add --type pivottable` argv from an ordered prop map (D4: argv array, no shell). */
function buildPivotAddArgv(bin: string, file: string, sheet: string, props: Record<string, string>): string[] {
  const argv = [bin, "add", file, `/${sheet}`, "--type", "pivottable"];
  for (const key of PIVOT_PROP_ORDER) {
    const value = props[key];
    if (value !== undefined && !key.startsWith("calculatedField")) argv.push("--prop", `${key}=${value}`);
  }
  // Repeatable user-defined fields: 1 occurrence -> calculatedField, N -> calculatedField1..N
  // (upstream help: both spellings accepted; numbering mirrors calculatedField1/calculatedField2).
  const calculated = Object.entries(props).filter(([k]) => /^calculatedField\d*$/.test(k));
  if (calculated.length === 1 && calculated[0]![0] === "calculatedField") {
    argv.push("--prop", `calculatedField=${calculated[0]![1]}`);
  } else {
    for (const [k, v] of calculated) argv.push("--prop", `${k}=${v}`);
  }
  return argv;
}

/** Parse the pivot element path from the add envelope data ("Added pivottable at /Sheet1/pivottable[1]"). */
function pivotPathFromAddOutput(data: string): string {
  const m = /Added pivottable at (\S+)/.exec(data);
  if (!m) {
    throw new PipelineError(
      `add --type pivottable succeeded but the envelope carried no pivot path: ${JSON.stringify(data)}`,
      "Hold the pin and re-verify the add envelope shape against `officecli help excel pivottable`.",
    );
  }
  return m[1]!;
}

/**
 * Capture re-addable props from a get definition (D2 rule (i) first half).
 * Mapping is probe/help-verified on v1.0.161: rows/cols/filters echo verbatim,
 * values are rebuilt from dataField{N} ("Avg of 금액:average:3" -> "금액:average"),
 * showDataAs from dataField{N}.showAs (snake_case -> camelCase), position from
 * the location's start cell, sort from sortByField's direction token, and
 * grandTotals from rowGrandTotals/colGrandTotals. Add-only props
 * (topN/labelFilter/calculatedField/showDrill/mergeLabels) are NOT
 * definition-visible — recorded as unrecoverable, never guessed.
 */
export function capturePivotProps(format: Record<string, unknown>): {
  props: Record<string, string>;
  unrecoverable: ReadonlyArray<string>;
} {
  const props: Record<string, string> = {};
  const str = (k: string): string | undefined => {
    const v = format[k];
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const source = str("source");
  if (!source) {
    throw new PipelineError(
      "pivot definition carries no source field — cannot capture props for re-add (D2(i))",
      "Hold the pin and re-verify the get envelope shape against `officecli help excel pivottable`.",
      JSON.stringify(format).slice(0, 400),
    );
  }
  props.source = source;
  const location = str("location");
  if (location) props.position = location.split(":")[0]!;
  for (const [defKey, propKey] of [["rows", "rows"], ["cols", "cols"], ["filters", "filters"]] as const) {
    const v = str(defKey);
    if (v) props[propKey] = v;
  }
  const dataFieldCount = typeof format.dataFieldCount === "number" ? format.dataFieldCount : 0;
  const valueTuples: string[] = [];
  let showAs: string | undefined;
  for (let n = 1; n <= dataFieldCount; n++) {
    const label = str(`dataField${n}`);
    const srcField = str(`dataField${n}.srcField`);
    if (!label || !srcField) {
      throw new PipelineError(
        `pivot definition dataField${n} is incomplete — cannot rebuild the values prop (D2(i))`,
        "Hold the pin and re-verify the get envelope shape against `officecli help excel pivottable`.",
        JSON.stringify(format).slice(0, 400),
      );
    }
    const m = /^[^:]+ of (.+):([A-Za-z]+):\d+$/.exec(label);
    if (!m) {
      throw new PipelineError(
        `unrecognized dataField${n} label shape: ${JSON.stringify(label)} — cannot rebuild the values prop (D2(i))`,
        "Hold the pin and re-verify against `officecli help excel pivottable`.",
      );
    }
    valueTuples.push(`${srcField}:${m[2]}`);
    const rawShowAs = str(`dataField${n}.showAs`);
    if (rawShowAs && !showAs) {
      const camel = rawShowAs.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
      if (camel !== "normal") showAs = camel;
    }
  }
  if (valueTuples.length > 0) props.values = valueTuples.join(",");
  if (showAs) props.showDataAs = showAs;
  for (const [defKey, propKey] of [
    ["name", "name"],
    ["layout", "layout"],
    ["style", "style"],
    ["grandTotalCaption", "grandTotalCaption"],
    ["subtotals", "subtotals"],
    ["repeatLabels", "repeatLabels"],
  ] as const) {
    const v = str(defKey);
    if (v) props[propKey] = v;
  }
  const rowGrand = str("rowGrandTotals");
  const colGrand = str("colGrandTotals");
  if (rowGrand === "false" && colGrand === "false") props.grandTotals = "none";
  else if (rowGrand === "false") props.grandTotals = "cols";
  else if (colGrand === "false") props.grandTotals = "rows";
  const sortByField = str("sortByField");
  if (sortByField) {
    const dir = sortByField.slice(sortByField.lastIndexOf(":") + 1);
    if (dir && dir !== "none") props.sort = dir;
  }
  // Reorder into the canonical emission order (insertion order = argv order, D5a).
  const ordered: Record<string, string> = {};
  for (const key of PIVOT_PROP_ORDER) {
    const v = props[key];
    if (v !== undefined) ordered[key] = v;
  }
  return { props: ordered, unrecoverable: PIVOT_ADD_ONLY_PROPS };
}

/** Resolve a pivot element path from sheet name + 1-based index. */
function pivotElementPath(sheet: string, index: number): string {
  if (!Number.isInteger(index) || index < 1) {
    throw new UsageError(`pivot --index must be a positive integer (got ${index})`, "Pass --index N with N >= 1.");
  }
  return `/${sheet}/pivottable[${index}]`;
}

/**
 * Shared pivot write transaction tail (D5d + D5g + D2(iii)): save -> issues
 * gate -> validate gate -> definition get -> materialized-values readback ->
 * close. Runs on BOTH xlsx-pivot-add and the refresh re-add.
 */
async function finishPivotWrite(
  file: string,
  sheetName: string,
  props: Record<string, string>,
  addOutput: string,
  pivotPath: string,
  bin: string,
): Promise<{ definition: unknown; issues: number; validateMessage: string; materialized: PivotMaterialized; location: string }> {
  try {
    await officeRun([bin, "save", file]); // D5d: flush before gate consumers
    const issues = await assertIssuesGate(file);
    const validated = await validateDocument(file); // D2(iii): OpenXML schema gate
    const node = (await getNode(file, pivotPath)) as {
      format?: Record<string, unknown>;
    };
    const format = node.format ?? {};
    const location = typeof format.location === "string" ? format.location : null;
    if (!location) {
      throw new PipelineError(
        `pivot definition at ${pivotPath} carries no location — cannot run the materialized-values readback (D2(iii))`,
        "Hold the pin and re-verify the get envelope shape against `officecli help excel pivottable`.",
      );
    }
    const materialized = await readbackMaterializedPivot(
      file,
      sheetName,
      location,
      !grandTotalsDisabled(props.grandTotals),
      bin,
    );
    return { definition: node, issues, validateMessage: validated.message, materialized, location };
  } finally {
    const closed = await closeBestEffort(file); // D5d: every exit path closes
    if (!closed) {
      // close is idempotent and best-effort; a failed close is surfaced, never silent.
      console.error(`[office-adapter:pivot] warning: best-effort close failed for ${file}`);
    }
  }
}

/**
 * xlsx-pivot-add — create a pivottable through the allowlisted `add` verb
 * (D1). Write gate (D2(iii)): issues:0 + validate no-errors + a
 * materialized-values readback over the definition's location range.
 * Re-adding at an occupied anchor is refused UPSTREAM by the overlap guard
 * before field validation (D2 rule (ii)) — the structured invalid_value
 * envelope surfaces verbatim (exit 1); remove the pivot first (see
 * pivotRefresh for the sanctioned remove+re-add transaction).
 */
export async function pivotAdd(opts: PivotAddOptions): Promise<PivotAddResult> {
  assertCopyGuard(opts.input);
  const fieldAxes = [opts.rows, opts.cols, opts.values].filter((v) => v !== undefined && v.trim() !== "");
  if (fieldAxes.length === 0) {
    throw new UsageError(
      "pivot add requires at least one field axis: --rows, --cols or --values",
      "Pass at least one of --rows <f,..> / --cols <f,..> / --values <Field:agg,..>.",
    );
  }
  const { bin } = resolvePinnedBin();
  if (!existsSync(opts.input)) {
    throw new UsageError(`pivot add input not found: ${opts.input}`, "Pass an existing .xlsx path.");
  }
  // Canonical prop order (PIVOT_PROP_ORDER) — insertion order here IS argv order.
  const props: Record<string, string> = { source: opts.source };
  if (opts.position) props.position = opts.position;
  if (opts.rows) props.rows = opts.rows;
  if (opts.cols) props.cols = opts.cols;
  if (opts.filters) props.filters = opts.filters;
  if (opts.values) props.values = opts.values;
  if (opts.aggregate) props.aggregate = opts.aggregate;
  if (opts.showDataAs) props.showDataAs = opts.showDataAs;
  if (opts.topN) props.topN = opts.topN;
  if (opts.labelFilter) props.labelFilter = opts.labelFilter;
  (opts.calculatedFields ?? []).forEach((cf, i) => {
    props[i === 0 ? "calculatedField" : `calculatedField${i + 1}`] = cf;
  });
  if (opts.sort) props.sort = opts.sort;
  if (opts.layout) props.layout = opts.layout;
  if (opts.name) props.name = opts.name;
  if (opts.style) props.style = opts.style;
  if (opts.grandTotals) props.grandTotals = opts.grandTotals;
  if (opts.grandTotalCaption) props.grandTotalCaption = opts.grandTotalCaption;
  if (opts.subtotals) props.subtotals = opts.subtotals;
  if (opts.repeatLabels) props.repeatLabels = opts.repeatLabels;

  const argv = buildPivotAddArgv(bin, opts.input, opts.sheet, props);
  try {
    const addRes = await officeRun(argv); // non-zero exits surface as CliOperationError (D5b verbatim)
    const addOutput = typeof addRes.envelope?.data === "string" ? addRes.envelope.data : "";
    const pivotPath = pivotPathFromAddOutput(addOutput);
    const finished = await finishPivotWrite(opts.input, opts.sheet, props, addOutput, pivotPath, bin);
    return {
      input: opts.input,
      sheet: opts.sheet,
      source: opts.source,
      props,
      addOutput,
      pivotPath,
      definition: finished.definition,
      issues: finished.issues,
      validateMessage: finished.validateMessage,
      materialized: finished.materialized,
      closed: true,
    };
  } finally {
    // D5d: the add may auto-start a resident even when it FAILS (e.g. the
    // overlap-guard / not_found envelopes) — close runs on every exit path.
    await closeBestEffort(opts.input);
  }
}

/**
 * xlsx-pivot-get — the get definition node plus a view-text slice of the
 * materialized region (the definition's location range), so callers see
 * definition AND values. Read-only; the resident is closed on exit (D5d).
 */
export async function pivotGet(opts: { input: string; sheet: string; index: number }): Promise<PivotGetResult> {
  const { bin } = resolvePinnedBin();
  if (!existsSync(opts.input)) {
    throw new UsageError(`pivot get input not found: ${opts.input}`, "Pass an existing .xlsx path.");
  }
  const pivotPath = pivotElementPath(opts.sheet, opts.index);
  const node = (await getNode(opts.input, pivotPath)) as { format?: Record<string, unknown> };
  const location = typeof node.format?.location === "string" ? node.format.location : null;
  if (!location) {
    throw new PipelineError(
      `pivot definition at ${pivotPath} carries no location — cannot take the materialized slice`,
      "Hold the pin and re-verify the get envelope shape against `officecli help excel pivottable`.",
    );
  }
  const range = `${opts.sheet}!${location}`;
  const viewRes = await officeRun([bin, "view", opts.input, "text", "--range", range]);
  const materialized = materializedFromViewEnvelope(range, viewRes.envelope!);
  await closeBestEffort(opts.input); // reads may auto-start a resident too (D5d)
  return {
    input: opts.input,
    pivotPath,
    definition: node,
    materialized,
    closed: true,
  };
}

/**
 * xlsx-pivot-refresh — THE recompute transaction (D2 rule (i)): get the
 * current definition -> capture ALL props the definition can recover (the
 * add-only set is NOT definition-visible and is recorded as unrecoverable)
 * -> remove (D2 rule (ii): remove-before-add is mandatory; the upstream
 * overlap guard precedes field validation) -> re-add with the captured props
 * -> post-write gate (issues:0 + validate + materialized-values readback,
 * D2 rule (iii)). Never a bare `set`: upstream set cannot carry the add-only
 * props, so a set-based refresh would silently drop them.
 */
export async function pivotRefresh(opts: { input: string; sheet: string; index: number }): Promise<PivotRefreshResult> {
  assertCopyGuard(opts.input);
  const { bin } = resolvePinnedBin();
  if (!existsSync(opts.input)) {
    throw new UsageError(`pivot refresh input not found: ${opts.input}`, "Pass an existing .xlsx path.");
  }
  const removedPath = pivotElementPath(opts.sheet, opts.index);
  try {
    const node = (await getNode(opts.input, removedPath)) as { format?: Record<string, unknown> };
    const captured = capturePivotProps(node.format ?? {});
    await officeRun([bin, "remove", opts.input, removedPath]); // D2(ii): remove precedes add
    const argv = buildPivotAddArgv(bin, opts.input, opts.sheet, captured.props);
    const addRes = await officeRun(argv);
    const addOutput = typeof addRes.envelope?.data === "string" ? addRes.envelope.data : "";
    const pivotPath = pivotPathFromAddOutput(addOutput);
    const finished = await finishPivotWrite(opts.input, opts.sheet, captured.props, addOutput, pivotPath, bin);
    return {
      input: opts.input,
      sheet: opts.sheet,
      index: opts.index,
      removedPath,
      capturedProps: captured.props,
      unrecoverableAddOnlyProps: captured.unrecoverable,
      addOutput,
      pivotPath,
      newLocation: finished.location,
      issues: finished.issues,
      validateMessage: finished.validateMessage,
      materialized: finished.materialized,
      closed: true,
    };
  } finally {
    // D5d: remove/re-add may auto-start a resident even when they FAIL —
    // close runs on every exit path (idempotent + flushing, D5d).
    await closeBestEffort(opts.input);
  }
}

// ── pin diagnostics ──────────────────────────────────────────────────────────

export interface PinReport {
  bin: string;
  manifestPin: string;
  installedVersion: string | null;
  executable: boolean;
  bytes: number;
  browser: DetectedBrowser | null;
}

/**
 * Pinned-bin resolution + manifest pin cross-check (mirrors hwp `paths`).
 * The `--version` probe is NOT a bare invocation (a top-level documented flag;
 * the spike ran exactly this under a stripped environment, D3).
 */
export async function cmdPaths(): Promise<PinReport> {
  const { bin, manifestPin: pin } = resolvePinnedBin();
  const ver = await run([bin, "--version"]);
  const clean = ver.stdout.trim().split("\n")[0]?.trim() ?? "";
  const st = statSync(bin);
  return {
    bin,
    manifestPin: pin,
    installedVersion: ver.ok ? clean : null,
    executable: (st.mode & 0o111) !== 0,
    bytes: st.size,
    browser: detectChromeFamilyBrowser(),
  };
}
