#!/usr/bin/env bun
/**
 * office-adapter.ts — the adapter boundary over the pinned OfficeCLI binary.
 * @version 1.1.0
 *
 * Role split (design D1, DEC-20261111-02): OfficeCLI is the DOCX/XLSX
 * full-pipeline engine; for PPTX it is the inspect/edit/render surface of
 * EXISTING files, and a FALLBACK-ONLY generator for non-deck utility artifacts
 * under the PPTX-MASTER-FIRST ladder (deck deliverables route to the
 * ppt-master chain exclusively). The binary is consumed verbatim behind this
 * boundary — never modified; all coupling is one-directional.
 *
 * Invocation rules:
 *  - D2: the LOCAL PINNED binary is always invoked by absolute path
 *    (external/officecli/officecli). Never a bare `officecli` — a bare call
 *    with no subcommand starts the stdio MCP server (blocks on stdin); the
 *    adapter never constructs one (assertAllowedVerb guards every spawn).
 *  - D4/D5: no shell string interpolation — argv arrays only (lib/exec.ts);
 *    exit codes captured pipe-free; officecli's global --json is appended to
 *    every invocation (D5a determinism).
 *  - D3: screenshot/pptx-render run a chrome-family browser preflight FIRST
 *    and raise RenderDomainError (a separate failure domain) when absent —
 *    fallback is `view text` / `view issues`. Every other command is a
 *    browser-independent code path.
 *  - D5d: create auto-starts a per-file resident process; every mutating
 *    command ends save + close, close runs on all exit paths — no leaked
 *    residents.
 *  - Copy-first guard: in-place edits (docx/xlsx/pptx-edit, xlsx-import) of
 *    files under deliverables/presentations/ are REFUSED — make an explicit
 *    copy and edit the copy (the original stays hash-invariant).
 *  - Pivot discipline (2026-11-15 design, D2 rules (i)-(iii)): pivottable is
 *    an ELEMENT, not a verb — the D4 verb whitelist is unchanged and pivot
 *    ops ride the allowlisted add/get/query/remove verbs on
 *    /Sheet/pivottable[N] paths. Refresh = remove+re-add transaction with the
 *    full captured prop set (never a bare `set` — set cannot carry the
 *    add-only props). Remove-before-add is mandatory: the upstream overlap
 *    guard (invalid_value "output range overlaps existing pivot") precedes
 *    field validation, so a re-add at an occupied anchor fails before any
 *    field error can surface — generic set/remove on pivot paths reachable
 *    through the xlsx-edit passthrough carry this same overlap-guard caveat.
 *    Pivot writes gate on issues:0 + validate no-errors + a MATERIALIZED-
 *    values readback (grand-total row / numeric cells in the output range) —
 *    a success envelope alone is not acceptance.
 *
 * Usage:
 *   bun scripts/office/office-adapter.ts <command> [options]
 *
 * DOCX (full pipeline):
 *   docx-create  --out <file.docx> [--batch <ops.json>] [--locale ko] [--force]
 *   docx-read    --in <file.docx> [--mode text|outline|stats] [--max-lines N]
 *   docx-edit    --in <file.docx> --batch <ops.json> [--read-back-path <path>]
 *   merge        --in <template.docx> --data <values.json> --out <out.docx> [--force]
 *                 ({{key}} <- JSON template merge — the standard form-filling path, D5f)
 * XLSX (full pipeline; writes carry the D5g gates — issues:0 + evaluated:true):
 *   xlsx-create  --out <file.xlsx> [--batch <ops.json>] [--sheet Sheet1] [--locale ko] [--force]
 *   xlsx-read    --in <file.xlsx> [--mode text|issues] [--range Sheet1!A1:C3] [--max-lines N]
 *   xlsx-import  --in <file.xlsx> --csv <file.csv> [--sheet /Sheet1] [--header] [--start-cell A1]
 *   xlsx-edit    --in <file.xlsx> --batch <ops.json> [--sheet Sheet1] [--read-back-path <path>]
 * XLSX pivottable (2026-11-15 design D1/D2; element surface over allowlisted verbs):
 *   xlsx-pivot-add     --in <file.xlsx> --sheet Sheet1 --source Sheet1!A1:D9
 *                      (--rows <f,..> | --cols <f,..> | --values <Field:agg,..> — at least one)
 *                      optional: --position --filters --aggregate --show-data-as --top-n
 *                      --label-filter --calculated-field (repeatable) --sort --layout
 *                      --name --style --grand-totals --grand-total-caption --subtotals
 *                      --repeat-labels
 *                      (post-write gate: issues:0 + validate + materialized readback, D2(iii))
 *   xlsx-pivot-get     --in <file.xlsx> --sheet Sheet1 [--index N]
 *                      (definition object + view-text slice of the materialized range)
 *   xlsx-pivot-refresh --in <file.xlsx> --sheet Sheet1 [--index N]
 *                      (THE recompute path, D2(i): capture props -> remove -> re-add ->
 *                       post-write gate; never a bare `set` — the xlsx `refresh` verb is
 *                       docx-only and stays refused per D4)
 * Cross-format:
 *   validate     --in <file>            (OpenXML schema gate)
 *   view         --in <file> [--mode text|outline|stats|issues] [--range R] [--max-lines N]
 *                 (value/formula inspection axis — D5h: for XLSX, screenshots are
 *                  an Excel UI mock with column truncation; use view text/issues)
 *   screenshot   --in <file> --out <png> [--page N] [--range R] [--width N] [--height N]
 *                 (render axis; D3 browser preflight; D8 pre-delivery proxy)
 * PPTX (PPTX-MASTER-FIRST ladder):
 *   pptx-inspect --in <deck.pptx> [--mode outline|text] [--selector <css>] [--compact]
 *   pptx-edit    --in <deck-COPY.pptx> --batch <ops.json> [--read-back-path <path>]
 *   pptx-render  --in <deck.pptx> --out <png> [--page N]   (pre-delivery acceptance proxy, D8)
 *   pptx-dump    --in <deck.pptx> [--path /slide[2]] [--out <file>]
 *   pptx-create  --out <file.pptx> --rationale "<why ppt-master is unsuitable>" [--batch <ops.json>]
 *                 (FALLBACK-ONLY, D1 rule 2: deck deliverables route to ppt-master;
 *                  utility/internal artifacts only — the rationale is echoed into
 *                  the JSON output for task-log capture; an --out under
 *                  deliverables/presentations/ is refused outright)
 * Diagnostics:
 *   paths        — pinned binary resolution + manifest pin cross-check + render-axis browser probe
 *
 * Global flag: --json   print the full structured result as JSON on stdout
 *              (default output is a summarized JSON — bulk fields trimmed)
 *
 * Exit codes: 0 ok · 1 pipeline/CLI/render-domain error (structured) ·
 *             3 gate failure (validate, D5g issues/formula gates) ·
 *             4 refusal (D4 verb whitelist, PPTX-MASTER-FIRST gate, copy-first guard)
 *
 * Refused by design (D4): install, mcp (bare or with any subcommand), skills,
 * plugins, watch, and any verb off the allowlist — structured
 * RefusedCommandError, exit 4.
 */

import { OfficeAdapterError, UsageError } from "./lib/errors.ts";
import { REFUSED_COMMANDS } from "./lib/paths.ts";
import * as C from "./lib/commands.ts";

// ── tiny argv parser (no shell, no interpolation) ───────────────────────────

interface ParsedArgs {
  flags: Map<string, string>;
  /** Every occurrence of every value flag, in order (repeatable flags, e.g. --calculated-field). */
  repeated: Map<string, string[]>;
  booleans: Set<string>;
  positionals: string[];
}

function parseArgs(argv: string[], booleanFlags: Set<string>): ParsedArgs {
  const flags = new Map<string, string>();
  const repeated = new Map<string, string[]>();
  const booleans = new Set<string>();
  const positionals: string[] = [];
  const recordValue = (name: string, value: string) => {
    flags.set(name, value); // last occurrence wins for single-value reads
    const list = repeated.get(name);
    if (list) list.push(value);
    else repeated.set(name, [value]);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--json") {
      booleans.add("json");
      continue;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        recordValue(a.slice(2, eq), a.slice(eq + 1));
        continue;
      }
      const name = a.slice(2);
      if (booleanFlags.has(name)) {
        booleans.add(name);
      } else {
        const value = argv[++i];
        if (value === undefined) {
          throw new UsageError(`flag --${name} requires a value`, `Usage: pass --${name} <value>.`);
        }
        recordValue(name, value);
      }
    } else {
      positionals.push(a);
    }
  }
  return { flags, repeated, booleans, positionals };
}

/** All occurrences of a repeatable value flag, in order (empty when absent). */
function repeatedFlag(args: ParsedArgs, name: string): string[] {
  return args.repeated.get(name) ?? [];
}

function requireFlag(flags: Map<string, string>, name: string, aliases: string[] = []): string {
  const names = [name, ...aliases];
  for (const n of names) {
    const v = flags.get(n);
    if (v !== undefined) return v;
  }
  throw new UsageError(`missing required flag --${name}`, `Usage: pass --${name} <value>.`);
}

const HELP = `office-adapter — adapter over the pinned OfficeCLI binary (design 2026-11-11-officecli-adoption-design.md)

See the header comment of this file for the full command table.
Diagnostics: 'bun scripts/office/office-adapter.ts paths'.

Design invariants baked into this adapter (D1/D3/D4/D5/D8):
  - pinned local binary by absolute path; never a bare 'officecli' (a bare call
    starts the stdio MCP server — refused by construction), never install/mcp/
    skills/plugins/watch (D4 verb whitelist, exit 4)
  - argv arrays only; exit codes captured pipe-free; officecli --json everywhere (D5a)
  - structured error envelopes surfaced verbatim (code + suggestion when present, D5b)
  - all writes are batch transactions (atomic) + mandatory read-back (D5c)
  - open->work->save->close discipline; close runs on every exit path (D5d)
  - xlsx writes are gated: view issues = 0 AND formula cells evaluated:true (D5g)
  - pivot writes are gated: view issues = 0 + validate no-errors + a
    MATERIALIZED-values readback of the pivot output range (D2(iii)); refresh
    is the remove+re-add transaction with full prop capture (D2(i)) — never a
    bare 'set'; remove-before-add is mandatory, the overlap guard precedes
    field validation (D2(ii)) — the same caveat applies to generic set/remove
    on pivot paths through the xlsx-edit passthrough
  - xlsx screenshots are an Excel UI mock with column truncation — value
    inspection goes through view text/issues, never screenshots (D5h;
    the xlsx-screenshot caveat stays)
  - render axis (screenshot / pptx-render) requires a chrome-family browser
    (D3 preflight; separate failure domain) and is a PRE-delivery acceptance
    proxy, never user acceptance (D8)
  - pptx-create is FALLBACK-ONLY (D1 rule 2): requires --rationale, refused otherwise;
    deck deliverables route to the ppt-master chain (D1 rule 1)
  - copy-first guard: no in-place edits under deliverables/presentations/`;

interface CommandSpec {
  run: (args: ParsedArgs, json: boolean) => Promise<unknown>;
  booleanFlags?: Set<string>;
}

const COMMANDS: Record<string, CommandSpec> = {
  "docx-create": {
    booleanFlags: new Set(["force"]),
    run: async (a) =>
      C.createDocument("docx", {
        output: requireFlag(a.flags, "out"),
        batchPath: a.flags.get("batch"),
        locale: a.flags.get("locale"),
        force: a.booleans.has("force"),
      }),
  },
  "docx-read": {
    run: async (a) => {
      const r = await C.viewDocument(requireFlag(a.flags, "in"), readMode(a, "docx-read"), viewFlags(a));
      return { input: r.input, mode: r.mode, text: r.text, data: r.data };
    },
  },
  "docx-edit": {
    run: async (a) =>
      C.editDocument("docx", {
        input: requireFlag(a.flags, "in"),
        batchPath: requireFlag(a.flags, "batch"),
        readBackPath: a.flags.get("read-back-path"),
      }),
  },
  merge: {
    booleanFlags: new Set(["force"]),
    run: async (a) =>
      C.mergeTemplate({
        template: requireFlag(a.flags, "in"),
        data: requireFlag(a.flags, "data"),
        output: requireFlag(a.flags, "out"),
        force: a.booleans.has("force"),
      }),
  },
  "xlsx-create": {
    booleanFlags: new Set(["force"]),
    run: async (a) =>
      C.createDocument("xlsx", {
        output: requireFlag(a.flags, "out"),
        batchPath: a.flags.get("batch"),
        sheet: a.flags.get("sheet"),
        locale: a.flags.get("locale"),
        force: a.booleans.has("force"),
      }),
  },
  "xlsx-read": {
    run: async (a) => {
      const r = await C.viewDocument(requireFlag(a.flags, "in"), readMode(a, "xlsx-read"), viewFlags(a));
      return { input: r.input, mode: r.mode, text: r.text, issues: r.issues, data: r.data };
    },
  },
  "xlsx-import": {
    booleanFlags: new Set(["header"]),
    run: async (a) =>
      C.importCsv({
        input: requireFlag(a.flags, "in"),
        sheet: a.flags.get("sheet") ?? "/Sheet1",
        csv: requireFlag(a.flags, "csv"),
        header: a.booleans.has("header"),
        startCell: a.flags.get("start-cell"),
        delimiter: a.flags.get("delimiter"),
      }),
  },
  "xlsx-edit": {
    run: async (a) =>
      C.editDocument("xlsx", {
        input: requireFlag(a.flags, "in"),
        batchPath: requireFlag(a.flags, "batch"),
        sheet: a.flags.get("sheet"),
        readBackPath: a.flags.get("read-back-path"),
      }),
  },
  "xlsx-pivot-add": {
    run: async (a) =>
      C.pivotAdd({
        input: requireFlag(a.flags, "in"),
        sheet: requireFlag(a.flags, "sheet"),
        source: requireFlag(a.flags, "source"),
        rows: a.flags.get("rows"),
        cols: a.flags.get("cols"),
        values: a.flags.get("values"),
        position: a.flags.get("position"),
        filters: a.flags.get("filters"),
        aggregate: a.flags.get("aggregate"),
        showDataAs: a.flags.get("show-data-as"),
        topN: a.flags.get("top-n"),
        labelFilter: a.flags.get("label-filter"),
        calculatedFields: repeatedFlag(a, "calculated-field"),
        sort: a.flags.get("sort"),
        layout: a.flags.get("layout"),
        name: a.flags.get("name"),
        style: a.flags.get("style"),
        grandTotals: a.flags.get("grand-totals"),
        grandTotalCaption: a.flags.get("grand-total-caption"),
        subtotals: a.flags.get("subtotals"),
        repeatLabels: a.flags.get("repeat-labels"),
      }),
  },
  "xlsx-pivot-get": {
    run: async (a) =>
      C.pivotGet({
        input: requireFlag(a.flags, "in"),
        sheet: requireFlag(a.flags, "sheet"),
        index: Number(a.flags.get("index") ?? "1"),
      }),
  },
  "xlsx-pivot-refresh": {
    run: async (a) =>
      C.pivotRefresh({
        input: requireFlag(a.flags, "in"),
        sheet: requireFlag(a.flags, "sheet"),
        index: Number(a.flags.get("index") ?? "1"),
      }),
  },
  validate: {
    run: async (a) => C.validateDocument(requireFlag(a.flags, "in")),
  },
  view: {
    run: async (a) => {
      const r = await C.viewDocument(requireFlag(a.flags, "in"), readMode(a, "view"), viewFlags(a));
      return { input: r.input, mode: r.mode, text: r.text, issues: r.issues, data: r.data };
    },
  },
  screenshot: {
    run: async (a) =>
      C.screenshotRender({
        input: requireFlag(a.flags, "in"),
        output: requireFlag(a.flags, "out"),
        page: a.flags.get("page"),
        range: a.flags.get("range"),
        width: a.flags.get("width"),
        height: a.flags.get("height"),
      }),
  },
  "pptx-inspect": {
    booleanFlags: new Set(["compact"]),
    run: async (a) => {
      const input = requireFlag(a.flags, "in");
      const selector = a.flags.get("selector");
      if (selector) {
        const q = await C.queryElements(input, selector, {
          compact: a.booleans.has("compact"),
          fields: a.flags.get("fields"),
        });
        return { input, kind: "query", selector: q.selector, matches: q.matches, data: q.data };
      }
      const mode = a.flags.get("mode") === "text" ? "text" : "outline";
      const r = await C.viewDocument(input, mode, viewFlags(a));
      return { input, kind: `view:${mode}`, text: r.text, data: r.data };
    },
  },
  "pptx-edit": {
    run: async (a) =>
      C.editDocument("pptx", {
        input: requireFlag(a.flags, "in"),
        batchPath: requireFlag(a.flags, "batch"),
        readBackPath: a.flags.get("read-back-path"),
      }),
  },
  "pptx-render": {
    run: async (a) =>
      C.screenshotRender({
        input: requireFlag(a.flags, "in"),
        output: requireFlag(a.flags, "out"),
        page: a.flags.get("page") ?? "1",
        width: a.flags.get("width"),
        height: a.flags.get("height"),
      }),
  },
  "pptx-dump": {
    run: async (a) =>
      C.dumpSubtree(requireFlag(a.flags, "in"), a.flags.get("path") ?? "/", a.flags.get("out")),
  },
  "pptx-create": {
    booleanFlags: new Set(["force"]),
    run: async (a) =>
      C.pptxCreate({
        output: requireFlag(a.flags, "out"),
        rationale: a.flags.get("rationale") ?? "",
        batchPath: a.flags.get("batch"),
        locale: a.flags.get("locale"),
        force: a.booleans.has("force"),
      }),
  },
  paths: {
    run: async () => C.cmdPaths(),
  },
};

function readMode(a: ParsedArgs, command: string): "text" | "outline" | "stats" | "issues" {
  const mode = a.flags.get("mode");
  if (!mode) return "text";
  const allowed = command === "xlsx-read" ? ["text", "issues"] : ["text", "outline", "stats", "issues"];
  if (!allowed.includes(mode)) {
    throw new UsageError(`${command} --mode must be one of: ${allowed.join(", ")}`, `Got: ${mode}.`);
  }
  return mode as "text" | "outline" | "stats" | "issues";
}

function viewFlags(a: ParsedArgs): { start?: string; end?: string; maxLines?: string; range?: string; type?: string; limit?: string } {
  return {
    start: a.flags.get("start"),
    end: a.flags.get("end"),
    maxLines: a.flags.get("max-lines"),
    range: a.flags.get("range"),
    type: a.flags.get("type"),
    limit: a.flags.get("limit"),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "help" || argv[0] === "-h") {
    console.log(HELP);
    process.exit(0);
  }

  const command = argv[0]!;

  // D4: refused commands — explicit error, never passed through to the CLI.
  // `mcp` is refused bare AND with any subcommand (a bare officecli mcp starts
  // a stdio server that blocks on stdin — the spike's §7.5 observation).
  if (REFUSED_COMMANDS.has(command)) {
    throw new OfficeAdapterError(
      "REFUSED",
      `Command "${command}" is refused by the Office adapter (design D4 verb whitelist).`,
      command === "install"
        ? "officecli install writes skills + MCP registrations into detected agent platforms — skill authoring and MCP registration are workspace-owned; never run."
        : command === "mcp"
          ? "officecli mcp registers an MCP client and a BARE `officecli mcp` starts a stdio server that blocks on stdin; the adapter never constructs either. No MCP server registration in this round (DEC-20261111-01 ruling 3)."
          : command === "watch" || command === "unwatch"
            ? "officecli watch starts a live-preview server — a residual-process surface the adapter must not own (D4)."
            : "This verb is off the D4 allowlist (create/add/set/get/query/remove/move/swap/view/dump/validate/save/close/batch/import/merge/raw/raw-set/add-part/help); the adapter never constructs it.",
    );
  }

  const spec = COMMANDS[command];
  if (!spec) {
    throw new UsageError(
      `unknown command: ${command}`,
      `Known commands: ${Object.keys(COMMANDS).join(", ")}. Or see --help.`,
    );
  }

  const args = parseArgs(argv.slice(1), spec.booleanFlags ?? new Set());
  const result = await spec.run(args, args.booleans.has("json"));

  if (args.booleans.has("json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    // Human summary — keep it to the essentials; full data via --json.
    console.log(JSON.stringify(summarize(result), null, 2));
  }
}

/** Trim bulky fields for human-readable (non --json) output. */
function summarize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const obj = { ...(value as Record<string, unknown>) };
  if (typeof obj.text === "string") obj.text = `<${obj.text.length} chars>`;
  if (typeof obj.readBackText === "string") obj.readBackText = `<${obj.readBackText.length} chars>`;
  if (obj.readBack && typeof obj.readBack === "object") {
    const rb = { ...(obj.readBack as Record<string, unknown>) };
    if (typeof rb.text === "string") rb.text = `<${(rb.text as string).length} chars>`;
    obj.readBack = rb;
  }
  if (obj.data && typeof obj.data === "object") obj.data = "(see --json)";
  if (obj.items && Array.isArray(obj.items)) obj.items = `<${obj.items.length} items>`;
  return obj;
}

main().catch((err: Error) => {
  if (err instanceof OfficeAdapterError) {
    console.error(`[office-adapter:${err.code}] ${err.message}`);
    const cli = err as OfficeAdapterError & { opCode?: string; suggestion?: string | null };
    if (cli.opCode !== undefined) {
      console.error(`  code: ${cli.opCode}`);
      if (cli.suggestion) console.error(`  suggestion: ${cli.suggestion}`); // D5b: surfaced verbatim when present
    }
    if (err.remediation) console.error(`  remediation: ${err.remediation}`);
    if (err.detail && process.env.OFFICE_ADAPTER_DEBUG === "1") console.error(err.detail);
    const exit =
      err.code === "REFUSED" || err.code === "COPY_GUARD" ? 4 : err.code === "GATE" ? 3 : 1;
    process.exit(exit);
  }
  console.error(`[office-adapter] unexpected error: ${err.message}`);
  process.exit(1);
});
