#!/usr/bin/env bun
/**
 * hwp-adapter.ts — the adapter boundary over the pinned kordoc + rhwp CLIs.
 * @version 1.1.0
 *
 * Role split (design D1): kordoc is the AGENT PIPELINE ENGINE (generate/read/
 * patch/compare/validate/lint/fill/render + PDF/OCR ingestion); rhwp is the
 * HUMAN-FACING surface (info/exports/HWP5 reverse conversion). Both are consumed
 * verbatim behind this boundary — never modified; all coupling is one-directional.
 *
 * Invocation rules:
 *  - D2/D3: the LOCAL PINNED binaries are always invoked by absolute path
 *    (external/kordoc/node_modules/.bin/kordoc, external/rhwp/rhwp). Never
 *    `bunx kordoc`, never `kordoc setup`, never rhwp `mcp-serve` (D4). The
 *    version-pin is inherited from the materialized install; kordoc executes
 *    under Node via its own shebang — never forced onto Bun.
 *  - D4/D5: no shell string interpolation — argv arrays only (lib/exec.ts);
 *    exit codes captured pipe-free; kordoc compare exit 1 = success-with-diff.
 *
 * Usage:
 *   bun scripts/hwp/hwp-adapter.ts <command> [options]
 *
 * Commands (kordoc pipeline):
 *   generate    --in <md> --out <hwpx> [--preset <n>] [--org <n>] [--summary <t>]
 *   read        --in <doc> [--out <md>] [--ocr]
 *   patch       --original <hwpx> --edited <md> --out <hwpx>      (D5a transaction)
 *   compare     --a <doc> --b <doc> [--json-out <p>]
 *   singu       --compare <compare.json> [--out <md>] [--title <t>] [--include-unchanged]
 *   lint        --in <md|doc> [--gate]
 *   fill        (--template gian | --in <hwpx>) --fields <k=v,...> --out <hwpx>
 *   validate    --in <hwpx>
 *   render      --in <doc> --format png|svg|pdf --out <file> [--pages <r>]
 *   audit       --in <hwpx> [--body-size 1000] [--deny <s,...>] [--gate]   (no binary needed)
 *   check-ocr-models                                                (D5d preflight)
 *   ocr         --in <image|pdf> [--out <md>]                       (PDF/OCR domain, D5e)
 *   pdf-read    --in <pdf> [--out <md>]                             (PDF/OCR domain, D5e)
 *   pdf         --in <hwpx> --pdf <file> [--read-out <md>]          (fallback chain, D5e)
 * Commands (rhwp surface):
 *   info        --in <hwpx|hwpx-doc>
 *   export      --kind svg|png --in <doc> --out <dir> [--page <n>]   (D5f: -o grammar)
 *   export-pdf  --in <doc> --out <file.pdf>
 *   reverse     --in <hwpx> --out <hwp>                              (gates: --verify --verify-pages)
 * Commands (diagnostics):
 *   paths       — pinned binary paths + installed vs manifest pins
 *
 * Global flag: --json   print the structured result as JSON on stdout
 *
 * Refused by design (D4): setup, mcp, mcp-serve.
 */

import { HwpAdapterError, UsageError } from "./lib/errors.ts";
import { REFUSED_COMMANDS } from "./lib/paths.ts";
import * as C from "./lib/commands.ts";

// ── tiny argv parser (no shell, no interpolation) ───────────────────────────

interface ParsedArgs {
  flags: Map<string, string>;
  booleans: Set<string>;
  positionals: string[];
}

function parseArgs(argv: string[], booleanFlags: Set<string>): ParsedArgs {
  const flags = new Map<string, string>();
  const booleans = new Set<string>();
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--json" ) { booleans.add("json"); continue; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        flags.set(a.slice(2, eq), a.slice(eq + 1));
        continue;
      }
      const name = a.slice(2);
      if (booleanFlags.has(name)) {
        booleans.add(name);
      } else {
        const value = argv[++i];
        if (value === undefined) {
          throw new UsageError(`flag --${name} requires a value`, "Pass --<flag> <value>.");
        }
        flags.set(name, value);
      }
    } else {
      positionals.push(a);
    }
  }
  return { flags, booleans, positionals };
}

function requireFlag(flags: Map<string, string>, name: string, aliases: string[] = []): string {
  const names = [name, ...aliases];
  for (const n of names) {
    const v = flags.get(n);
    if (v !== undefined) return v;
  }
  throw new UsageError(`missing required flag --${name}`, `Usage: pass --${name} <value>.`);
}

const HELP = `hwp-adapter — adapter over the pinned kordoc + rhwp CLIs (design 2026-11-07-kordoc-rhwp-adoption-hwp-domain-design.md)

See the header comment of this file for the full command table.
Diagnostics: 'bun scripts/hwp/hwp-adapter.ts paths'.

Design invariants baked into this adapter (D1/D3/D4/D5/D8):
  - pinned local binaries by absolute path; never bunx, never setup, never mcp-serve
  - argv arrays only; exit codes captured pipe-free; compare exit 1 = success-with-diff
  - patch = one transaction (patch -> read-back -> compare stats); original never overwritten
  - compare yields diff DATA; the singu-daejopyo document is assembled by this adapter
  - OCR models preloaded via check-ocr-models before first OCR use
  - PDF/OCR is a separate failure domain (PdfOcrDomainError) with the fallback
    chain rhwp export-pdf -> kordoc read
  - rhwp exports use -o (never --out-dir); generate warnings are log-only, the gate is lint --gate
  - structural-only visual contract: no pixel-equality assertions anywhere (D8)`;

interface CommandSpec {
  run: (args: ParsedArgs, json: boolean) => Promise<unknown>;
  booleanFlags?: Set<string>;
}

const COMMANDS: Record<string, CommandSpec> = {
  generate: {
    booleanFlags: new Set(["no-cover"]),
    run: async (a) => {
      const result = await C.cmdGenerate({
        input: requireFlag(a.flags, "in"),
        output: requireFlag(a.flags, "out"),
        preset: a.flags.get("preset"),
        org: a.flags.get("org"),
        summary: a.flags.get("summary"),
        date: a.flags.get("date"),
        cover: a.booleans.has("no-cover") ? false : undefined,
      });
      return { ...result, warningsCount: result.warnings.length };
    },
  },
  read: {
    booleanFlags: new Set(["ocr"]),
    run: async (a) => {
      const result = await C.cmdRead({
        input: requireFlag(a.flags, "in"),
        output: a.flags.get("out"),
        ocr: a.booleans.has("ocr"),
      });
      return { output: result.output, bytes: result.markdown.length };
    },
  },
  patch: {
    run: async (a) =>
      C.patchTransaction({
        original: requireFlag(a.flags, "original"),
        editedMarkdown: requireFlag(a.flags, "edited"),
        output: requireFlag(a.flags, "out"),
      }),
  },
  compare: {
    run: async (a) =>
      C.cmdCompare({
        a: requireFlag(a.flags, "a"),
        b: requireFlag(a.flags, "b"),
        jsonOut: a.flags.get("json-out"),
      }),
  },
  singu: {
    booleanFlags: new Set(["include-unchanged"]),
    run: async (a) => {
      const result = await C.cmdSingu({
        compareJsonPath: a.flags.get("compare"),
        compareJsonRaw: a.flags.get("compare-raw"),
        out: a.flags.get("out"),
        title: a.flags.get("title"),
        includeUnchanged: a.booleans.has("include-unchanged"),
      });
      return { output: result.output, markdown: result.markdown };
    },
  },
  lint: {
    booleanFlags: new Set(["gate"]),
    run: async (a) => C.cmdLint(requireFlag(a.flags, "in"), a.booleans.has("gate")),
  },
  fill: {
    run: async (a) =>
      C.cmdFill({
        input: a.flags.get("in"),
        template: a.flags.get("template"),
        fields: requireFlag(a.flags, "fields"),
        output: requireFlag(a.flags, "out"),
      }),
  },
  validate: {
    run: async (a) => C.cmdValidate(requireFlag(a.flags, "in")),
  },
  audit: {
    booleanFlags: new Set(["gate"]),
    run: async (a) => {
      const rawBody = a.flags.get("body-size");
      const deny = a.flags.get("deny");
      return C.cmdAudit({
        input: requireFlag(a.flags, "in"),
        bodySize: rawBody === undefined ? undefined : Number(rawBody),
        deny: deny === undefined ? undefined : deny.split(",").map((s) => s.trim()).filter(Boolean),
        gate: a.booleans.has("gate"),
      });
    },
  },
  render: {
    run: async (a) =>
      C.cmdRender({
        input: requireFlag(a.flags, "in"),
        format: requireFlag(a.flags, "format") as "png" | "svg" | "pdf" | "html" | "jpeg",
        out: requireFlag(a.flags, "out"),
        pages: a.flags.get("pages"),
      }),
  },
  "check-ocr-models": {
    run: async () => C.cmdCheckOcrModels(),
  },
  ocr: {
    run: async (a) => {
      const result = await C.cmdOcr(requireFlag(a.flags, "in"), a.flags.get("out"));
      return { output: result.output, bytes: result.markdown.length, preflight: result.preflight };
    },
  },
  "pdf-read": {
    run: async (a) => {
      const result = await C.cmdPdfRead(requireFlag(a.flags, "in"), a.flags.get("out"));
      return { output: result.output, bytes: result.markdown.length };
    },
  },
  pdf: {
    run: async (a) => {
      const result = await C.cmdPdfChain(
        requireFlag(a.flags, "in"),
        requireFlag(a.flags, "pdf"),
        a.flags.get("read-out"),
      );
      return {
        pdf: result.pdf,
        readBackBytes: result.readBack.length,
        readBackPreview: result.readBack.slice(0, 400),
      };
    },
  },
  info: {
    run: async (a) => C.cmdRhwpInfo(requireFlag(a.flags, "in")),
  },
  export: {
    run: async (a) =>
      C.cmdRhwpExport(requireFlag(a.flags, "kind") as "svg" | "png", {
        input: requireFlag(a.flags, "in"),
        out: requireFlag(a.flags, "out"),
        page: a.flags.get("page"),
      }),
  },
  "export-pdf": {
    run: async (a) => C.cmdRhwpExportPdf(requireFlag(a.flags, "in"), requireFlag(a.flags, "out")),
  },
  reverse: {
    run: async (a) =>
      C.cmdReverseConvert(requireFlag(a.flags, "in"), requireFlag(a.flags, "out")),
  },
  paths: {
    run: async () => C.cmdPaths(),
  },
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "help" || argv[0] === "-h") {
    console.log(HELP);
    process.exit(0);
  }

  const command = argv[0]!;

  // D4: refused commands — explicit error, never passed through to the CLI.
  if (REFUSED_COMMANDS.has(command)) {
    throw new HwpAdapterError(
      "REFUSED",
      `Command "${command}" is refused by the HWP adapter (design D4).`,
      command === "setup"
        ? "kordoc setup writes global agent configurations; the adapter invokes the pinned CLI directly. MCP registration is a separate, explicitly gated decision."
        : "Only kordoc's MCP server may ever be registered in any agent config; rhwp mcp-serve MUST NOT be registered (tool-space duplication).",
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
  if (typeof obj.readBack === "string") obj.readBack = `<${obj.readBack.length} chars>`;
  if (typeof obj.markdown === "string") obj.markdown = `<${(obj.markdown as string).length} chars>`;
  if (obj.compare && typeof obj.compare === "object") obj.compare = "(see --json)";
  return obj;
}

main().catch((err: Error) => {
  if (err instanceof HwpAdapterError) {
    console.error(`[hwp-adapter:${err.code}] ${err.message}`);
    if (err.remediation) console.error(`  remediation: ${err.remediation}`);
    if (err.detail) console.error(err.detail);
    process.exit(err.code === "GATE" ? 3 : err.code === "REFUSED" ? 4 : 1);
  }
  console.error(`[hwp-adapter] unexpected error: ${err.message}`);
  process.exit(1);
});
