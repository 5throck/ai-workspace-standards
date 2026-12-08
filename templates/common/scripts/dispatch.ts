#!/usr/bin/env bun
/**
 * Agent Dispatcher CLI
 * @version 1.2.0
 * Main entry point for agent dispatch operations
 *
 * Usage:
 *   bun scripts/dispatch.ts parallel [--task "Description:role:task:priority"]
 *   bun scripts/dispatch.ts serial [--dry-run] [--no-pipeline | --pipeline file.ts]
 *                                  [--continue-on-error] [--verbose]
 *   bun scripts/dispatch.ts help
 *
 * Serial execution has no host Agent bridge in a CLI process (see
 * scripts/dispatch-serial.ts EXECUTION CONTRACT). `--dry-run` is the only mode
 * that completes; any other serial run exits 3 with the named cause.
 *
 * @module dispatch
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { EXECUTOR_LIMITATION, EXIT_NO_EXECUTOR } from "./dispatch-serial.ts";

const scriptDir = path.dirname(import.meta.path);
const projectRoot = path.resolve(scriptDir, "..");

// ─── Exit codes (stable contract; mirrors scripts/dispatch-serial.ts) ───
export const EXIT_OK = 0;
export const EXIT_TASK_FAILURE = 1;
/** Invalid argv — e.g. a rejected `--pipeline` value. Named diagnostic printed. */
export const EXIT_USAGE = 2;
/** No executor bridge to the host Agent tool exists in a CLI process. */
export { EXIT_NO_EXECUTOR };

interface PipelineSelection {
  source: "default" | "file";
  file?: string;
}

function failUsage(reason: string, value?: string): never {
  console.error(
    [
      `❌ dispatch: --pipeline rejected — ${reason}`,
      `   Rejected value: ${value === undefined ? "(missing value)" : JSON.stringify(value)}`,
      `   Expected:       a repository-relative TypeScript file inside ${projectRoot}`,
      `                   (e.g. --pipeline scripts/my-pipeline.ts)`,
      `   Accepted alternatives:`,
      `                   --no-pipeline        use the built-in default serial pipeline`,
      `                   --pipeline -         same as --no-pipeline`,
      `   Nothing was executed. Exit code: ${EXIT_USAGE}.`,
    ].join("\n"),
  );
  process.exit(EXIT_USAGE);
}

/**
 * Resolve the `--pipeline` argv into the built-in default pipeline or a
 * validated absolute file path. Rejections happen BEFORE any dispatch work and
 * name both the rejected value and the expected shape.
 */
export function selectPipeline(args: string[], root: string = projectRoot): PipelineSelection {
  const hasNoPipeline = args.includes("--no-pipeline");
  const index = args.indexOf("--pipeline");
  if (index === -1) return { source: "default" };

  const raw = args[index + 1];
  if (raw === undefined || raw.startsWith("--")) {
    failUsage("--pipeline requires a value", undefined);
  }
  if (hasNoPipeline && raw !== "-") {
    failUsage("--no-pipeline conflicts with --pipeline <file>", raw);
  }
  if (raw === "-") return { source: "default" };

  if (path.isAbsolute(raw) || /^[A-Za-z]:/.test(raw)) {
    failUsage("absolute paths are not accepted; the pipeline must live inside the repository", raw);
  }

  const resolved = path.resolve(root, raw);
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (!resolved.startsWith(rootPrefix)) {
    failUsage(`the resolved path escapes the repository root (${resolved})`, raw);
  }
  if (path.extname(resolved) !== ".ts") {
    failUsage("the pipeline file must be a TypeScript module (*.ts)", raw);
  }
  if (!existsSync(resolved)) {
    failUsage(`file not found at ${resolved}`, raw);
  }

  return { source: "file", file: resolved };
}

// ─── Minimal interfaces (matching dispatch-parallel.ts / dispatch-serial.ts) ───

interface ParallelAgentTask {
  description: string;
  role: string;
  task: string;
  context?: string[];
  outputFormat?: string;
  priority?: "high" | "medium" | "low";
}

interface SerialAgentTask {
  description: string;
  role: string;
  task: string;
  dependsOn?: string;
  verifyOutput?: boolean;
  continueOnError?: boolean;
}

interface SerialExecutionOptions {
  stopOnError?: boolean;
  verbose?: boolean;
  dryRun?: boolean;
}

interface CliOptions {
  mode: string;
  args: string[];
}

interface ParallelDispatchResult {
  status: "dispatched" | "completed" | "failed";
}

/**
 * Display help information (exported so variant dispatch routers can reuse it)
 */
export function showHelp(): void {
  console.log(`
╭─────────────────────────────────────────────────────────────╮
│              Agent Dispatcher CLI v1.2.0                    │
╰─────────────────────────────────────────────────────────────╯

USAGE:
  bun scripts/dispatch.ts <mode> [options]

MODES:
  parallel    Dispatch multiple read-only agents simultaneously
              Use for: codebase analysis, documentation, health checks

  serial      Plan and sequence agents with dependency tracking
              Use for: implementation pipelines, multi-phase workflows
              ⚠ No host Agent bridge exists in a CLI process (see below).
              Only --dry-run completes; any other serial run exits 3 with the
              named cause. Execute phases from the PM/orchestrator session.

  help        Show this help message

PARALLEL OPTIONS:
  --task <desc:role:task[:priority]>
              Add a custom task to the dispatch queue
              Priority: high | medium | low (default: medium)

              Example:
                --task "Audit code:code-auditor:Check quality:high"

  --dry-run
              Validate and print the dispatch plan without invoking agents

SERIAL OPTIONS:
  --dry-run
              Validate argv + the pipeline and print the plan (exit 0).
              This is the only serial mode a CLI caller can complete.

  --no-pipeline
              Use the built-in default serial pipeline (no pipeline file)

  --pipeline -
              Same as --no-pipeline

  --pipeline <file.ts>
              Load a repository-relative TypeScript module that exports an
              array as \`default\` or \`pipeline\`.
              Example: --pipeline scripts/my-pipeline.ts

              Any other value (absolute path, path outside the repository,
              non-.ts file, missing file) is rejected BEFORE any work with a
              named cause and exit code 2.

  --continue-on-error
              Continue pipeline execution even if a task fails

  --verbose, -v
              Show detailed output for each task

EXIT CODES:
  0  Success (or dry run completed)
  1  A dispatched task failed
  2  Invalid arguments (e.g. rejected --pipeline value)
  3  No host Agent executor in this process (serial without --dry-run)

EXAMPLES:
  # Run default parallel dispatch
  bun scripts/dispatch.ts parallel

  # Run custom parallel tasks
  bun scripts/dispatch.ts parallel \\
    --task "Analyze code:analyst:Review structure:high" \\
    --task "Check docs:doc-checker:Verify MD files"

  # Validate the default serial pipeline (the executable serial mode)
  bun scripts/dispatch.ts serial --dry-run

  # Validate a custom pipeline
  bun scripts/dispatch.ts serial --dry-run --pipeline scripts/my-pipeline.ts

CONFIGURATION:
  Default tasks are defined in:
  - scripts/dispatch-parallel.ts (parallel mode)
  - scripts/dispatch-serial.ts (serial mode)

  Customize by editing the defaultTasks/pipeline arrays
  or provide your own via command line options.

╭─────────────────────────────────────────────────────────────╮
│  Contract details: scripts/README.md (Multi-Agent Scripts)   │
╰─────────────────────────────────────────────────────────────╯
`);
}

/**
 * Execute parallel dispatch mode
 */
async function runParallel(args: string[]): Promise<void> {
  console.log("🚀 Parallel Dispatch Mode\n");

  // Build task list from --task arguments
  const tasks: ParallelAgentTask[] = [];
  const dryRun = args.includes("--dry-run");

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--task" && args[i + 1]) {
      const parts = args[i + 1].split(":");
      if (parts.length >= 3) {
        tasks.push({
          description: parts[0],
          role: parts[1],
          task: parts[2],
          priority: (parts[3] || "medium") as ParallelAgentTask["priority"],
        });
      }
      i++;
    }
  }

  // Import and run - pass tasks or undefined for defaults
  const dispatchModule = await import("./dispatch-parallel.ts");

  if (tasks.length > 0) {
    const results: ParallelDispatchResult[] = await dispatchModule.dispatchParallel(tasks, { dryRun });
    if (results.some((result) => result.status === "failed")) process.exit(EXIT_TASK_FAILURE);
  } else {
    // Use the runDispatcher helper that handles empty arrays
    const results: ParallelDispatchResult[] = await dispatchModule.runDispatcher(undefined, { dryRun });
    if (results.some((result) => result.status === "failed")) process.exit(EXIT_TASK_FAILURE);
  }
}

/**
 * Execute serial dispatch mode
 */
async function runSerial(args: string[]): Promise<void> {
  console.log("🔄 Serial Dispatch Mode\n");

  if (args.includes("--help") || args.includes("-h")) {
    showHelp();
    return;
  }

  const options: SerialExecutionOptions = {
    stopOnError: !args.includes("--continue-on-error"),
    verbose: args.includes("--verbose") || args.includes("-v"),
    dryRun: args.includes("--dry-run"),
  };

  // Validation happens before any work. A rejected --pipeline exits 2 with the
  // value and the accepted shape printed; it never reaches the pipeline loader.
  const selection = selectPipeline(args);
  let pipeline: SerialAgentTask[] | undefined;

  if (selection.source === "file" && selection.file) {
    try {
      const pipelineModule = await import(selection.file);
      const loaded = pipelineModule.default || pipelineModule.pipeline;
      if (!Array.isArray(loaded)) {
        failUsage("the pipeline module must export an array as `default` or `pipeline`", selection.file);
      }
      pipeline = loaded;
    } catch (error) {
      console.error(
        `❌ dispatch: failed to load pipeline ${JSON.stringify(selection.file)}: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      console.error(
        "   Expected: a repository-relative TypeScript module exporting an array as `default` or `pipeline`.",
      );
      process.exit(EXIT_USAGE);
    }
  }

  // serial phases have no Agent bridge in a CLI process. Name the cause now
  // rather than booting and failing every phase generically.
  if (!options.dryRun) {
    console.error(`❌ dispatch: ${EXECUTOR_LIMITATION}`);
    console.error(`   Nothing was executed. Exit code: ${EXIT_NO_EXECUTOR}.`);
    process.exit(EXIT_NO_EXECUTOR);
  }

  // Import dispatch module and run with pipeline or defaults
  const dispatchModule = await import("./dispatch-serial.ts");

  if (pipeline) {
    const results = await dispatchModule.dispatchSerial(pipeline, options);
    if (results.some((result: { status: string }) => result.status === "failed")) process.exit(EXIT_TASK_FAILURE);
  } else {
    // Use default pipeline from module
    const results = await dispatchModule.runDispatcher(options);
    if (results.some((result: { status: string }) => result.status === "failed")) process.exit(EXIT_TASK_FAILURE);
  }
}

/**
 * Main CLI entry point
 */
async function main(): Promise<void> {
  const mode = process.argv[2] || "help";
  const args = process.argv.slice(3);

  try {
    switch (mode) {
      case "parallel":
        await runParallel(args);
        break;

      case "serial":
        await runSerial(args);
        break;

      case "help":
      case "--help":
      case "-h":
      default:
        showHelp();
        break;
    }
  } catch (error) {
    console.error("\n❌ Dispatch failed:", error instanceof Error ? error.message : error);
    process.exit(EXIT_TASK_FAILURE);
  }
}

// Run if executed directly
if (import.meta.main) {
  main();
}

export { main };
