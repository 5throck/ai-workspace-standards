#!/usr/bin/env bun
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
/**
 * Serial Agent Dispatcher
 * @version 1.2.0
 * Automates dispatching subagents that must run sequentially
 *
 * This dispatcher is for tasks with dependencies:
 * - Code generation → Review → Test
 * - Implementation → Audit → Deploy
 * - Multi-phase workflows with handoffs
 *
 * EXECUTION CONTRACT (read before using this module)
 * --------------------------------------------------
 * This module plans, orders and reports a serial pipeline. It CANNOT execute a
 * pipeline phase: a plain `bun` process has no bridge to the host Agent tool,
 * and `dispatchSerial()` accepts no executor callback. There is deliberately no
 * hidden fallback executor, so a phase is never silently "run".
 *
 *   --dry-run                 Validate argv + the pipeline and print the plan.
 *                             This is the only mode a CLI caller can complete;
 *                             exits 0.
 *   default (no --dry-run)    Exits EXIT_NO_EXECUTOR (3) with
 *                             EXECUTOR_LIMITATION before any phase is attempted.
 *                             Execute phases from the PM/orchestrator session
 *                             that owns the Agent tool.
 *   programmatic callers      dispatchSerial() returns one named failure result
 *                             per phase carrying the same EXECUTOR_LIMITATION,
 *                             so a host session can render the cause.
 *
 * @module dispatch-serial
 */

interface SerialAgentTask {
  description: string;
  role: string;
  task: string;
  dependsOn?: string;
  verifyOutput?: boolean;
  continueOnError?: boolean;
}

interface SerialPipelineResult {
  task: SerialAgentTask;
  status: "completed" | "failed" | "skipped";
  output?: string;
  error?: string;
  timestamp: Date;
  duration: number;
}

interface SerialExecutionOptions {
  stopOnError?: boolean;
  verbose?: boolean;
  dryRun?: boolean;
}

// ─── Exit codes (stable contract; also re-used by scripts/dispatch.ts) ───
export const EXIT_OK = 0;
export const EXIT_TASK_FAILURE = 1;
/** Invalid argv — e.g. a rejected `--pipeline` value. Named diagnostic printed. */
export const EXIT_USAGE = 2;
/** No executor bridge to the host Agent tool exists in a CLI process. */
export const EXIT_NO_EXECUTOR = 3;

/**
 * The single documented cause for every serial phase failure. Kept in one place
 * so the script header, --help, the CLI preflight and per-task results cannot
 * drift apart.
 */
export const EXECUTOR_LIMITATION =
  "The serial pipeline cannot invoke the host Agent tool: a plain bun process has no bridge to it, " +
  "and this module accepts no executor callback. Run with --dry-run to validate the plan, or " +
  "dispatch the phases from the PM/orchestrator session that owns the Agent tool.";

/**
 * Default serial pipeline for workspace development workflow.
 * Roles map to agent definitions in agents/ directory.
 */
const defaultPipeline: SerialAgentTask[] = [
  {
    description: "Implement feature",
    role: "automation-engineer",
    task: "Implement the new feature following the approved specification",
    verifyOutput: true,
  },
  {
    description: "Review implementation",
    role: "architect",
    task: "Review the implemented feature for correctness and quality",
    dependsOn: "Implement feature",
    verifyOutput: true,
  },
  {
    description: "Run quality gate",
    role: "auditor",
    task: "Run bun scripts/audit.ts and verify all checks pass",
    dependsOn: "Review implementation",
    verifyOutput: true,
  },
  {
    description: "Generate documentation",
    role: "docs-writer",
    task: "Update documentation to reflect the implemented changes",
    dependsOn: "Run quality gate",
    continueOnError: true,
  },
  {
    description: "Lifecycle update",
    role: "lifecycle-manager",
    task: "Bump versions and update SCRIPTS.md / AGENTS.md as required",
    dependsOn: "Generate documentation",
  },
];

/**
 * Execute a single serial agent task
 */
async function executeSerialTask(
  task: SerialAgentTask,
  options: SerialExecutionOptions,
): Promise<SerialPipelineResult> {
  const startTime = Date.now();

  if (options.dryRun) {
    console.log(`   [DRY RUN] Would execute: ${task.description}`);
    return {
      task,
      status: "completed",
      timestamp: new Date(),
      duration: 0,
    };
  }

  try {
    console.log(`\n📤 Step: ${task.description}`);
    console.log(`   Role: ${task.role}`);
    console.log(`   Task: ${task.task}`);

    if (task.dependsOn) {
      console.log(`   Depends on: ${task.dependsOn}`);
    }

    const duration = Date.now() - startTime;
    const errMsg = EXECUTOR_LIMITATION;
    console.log(`   ❌ Failed: ${errMsg} (${duration}ms)\n`);
    return {
      task,
      status: "failed",
      error: errMsg,
      timestamp: new Date(),
      duration,
    };
  } catch (error) {
    const duration = Date.now() - startTime;
    console.log(`   ❌ Failed: ${error instanceof Error ? error.message : String(error)}\n`);

    return {
      task,
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      timestamp: new Date(),
      duration,
    };
  }
}

/**
 * Execute a serial pipeline with dependency management
 */
export async function dispatchSerial(
  pipeline: SerialAgentTask[],
  options: SerialExecutionOptions = {},
): Promise<SerialPipelineResult[]> {
  const { stopOnError = true, verbose = false, dryRun = false } = options;

  console.log(`\n🔄 Serial Agent Dispatcher`);
  console.log(`📋 Executing pipeline of ${pipeline.length} tasks`);
  if (dryRun) console.log(`   [DRY RUN MODE - No actual execution]`);
  console.log(`\n━${"━".repeat(60)}`);

  const results: SerialPipelineResult[] = [];
  const startTime = Date.now();
  let completedCount = 0;

  for (const task of pipeline) {
    // Check dependencies
    if (task.dependsOn) {
      const dependency = results.find((r) => r.task.description === task.dependsOn);

      if (!dependency) {
        console.log(`\n⚠️  Skipping "${task.description}": dependency not found`);
        results.push({
          task,
          status: "skipped",
          timestamp: new Date(),
          duration: 0,
        });
        continue;
      }

      if (dependency.status === "failed") {
        console.log(`\n⚠️  Skipping "${task.description}": dependency failed`);
        results.push({
          task,
          status: "skipped",
          timestamp: new Date(),
          duration: 0,
        });
        continue;
      }
    }

    // Execute task
    const result = await executeSerialTask(task, { ...options, verbose });
    results.push(result);

    if (result.status === "completed") {
      completedCount++;
    } else if (result.status === "failed" && stopOnError && !task.continueOnError) {
      console.log(`\n⛔ Pipeline stopped due to failure in "${task.description}"`);
      break;
    }
  }

  const elapsed = Date.now() - startTime;
  const failedCount = results.filter((r) => r.status === "failed").length;
  const skippedCount = results.filter((r) => r.status === "skipped").length;

  console.log(`\n━${"━".repeat(60)}`);
  console.log(`\n📊 Pipeline Results:`);
  console.log(`   ✅ Completed: ${completedCount}/${pipeline.length}`);
  console.log(`   ❌ Failed: ${failedCount}/${pipeline.length}`);
  console.log(`   ⏭️  Skipped: ${skippedCount}/${pipeline.length}`);
  console.log(`   ⏱️  Total time: ${elapsed}ms`);

  if (results.length > 0) {
    const avgDuration = results.reduce((sum, r) => sum + r.duration, 0) / results.length;
    console.log(`   📈 Average per task: ${Math.round(avgDuration)}ms`);
  }

  console.log();

  return results;
}

/**
 * Workspace root resolved from this module, never from cwd — a service caller
 * may invoke the script from any working directory.
 */
const workspaceRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

interface PipelineSelection {
  source: "default" | "file";
  file?: string;
}

function failUsage(reason: string, value?: string): never {
  console.error(
    [
      `❌ dispatch-serial: --pipeline rejected — ${reason}`,
      `   Rejected value: ${value === undefined ? "(missing value)" : JSON.stringify(value)}`,
      `   Expected:       a repository-relative TypeScript file inside ${workspaceRoot}`,
      `                   (e.g. --pipeline scripts/my-pipeline.ts)`,
      `   Accepted alternatives:`,
      `                   --no-pipeline        use the built-in default pipeline`,
      `                   --pipeline -         same as --no-pipeline`,
      `   Nothing was executed. Exit code: ${EXIT_USAGE}.`,
    ].join("\n"),
  );
  process.exit(EXIT_USAGE);
}

/**
 * Resolve the `--pipeline` argv into either the built-in default pipeline or a
 * validated absolute file path. Every rejection names the value AND the shape
 * the caller must supply. Exported so a variant wrapper can reuse the rules.
 */
export function selectPipeline(args: string[], root: string = workspaceRoot): PipelineSelection {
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

/**
 * Display the serial-dispatcher contract, including what it cannot execute.
 */
export function showHelp(): void {
  console.log(`
╭─────────────────────────────────────────────────────────────╮
│          Serial Agent Dispatcher v1.2.0                     │
╰─────────────────────────────────────────────────────────────╯

USAGE:
  bun scripts/dispatch-serial.ts [--dry-run] [--no-pipeline | --pipeline <file.ts>]
                                 [--continue-on-error] [--verbose]

EXECUTION CONTRACT:
  This script plans and validates a serial pipeline. It CANNOT invoke the host
  Agent tool: a plain bun process has no bridge to it, and no executor callback
  is injectable. There is no fallback executor.

    --dry-run        Validate argv + pipeline and print the plan. Exit 0.
    (no --dry-run)   Exit 3 (no executor) with the documented cause, before any
                     phase is attempted. Execute phases from the PM/orchestrator
                     session that owns the Agent tool.

PIPELINE SELECTION:
  --no-pipeline           Use the built-in default pipeline
  --pipeline -            Same as --no-pipeline
  --pipeline <file.ts>    Load a repository-relative TypeScript module that
                          exports an array as \`default\` or \`pipeline\`
                          (e.g. --pipeline scripts/my-pipeline.ts)

  Anything else is an argument error: exit 2, naming the rejected value and the
  expected shape. No phase runs.

EXIT CODES:
  0  Dry run completed (plan printed)
  1  A phase failed (programmatic/embedded use only)
  2  Invalid arguments (e.g. rejected --pipeline value)
  3  No host Agent executor in this process

EXAMPLES:
  bun scripts/dispatch-serial.ts --dry-run
  bun scripts/dispatch-serial.ts --dry-run --no-pipeline --verbose
  bun scripts/dispatch-serial.ts --dry-run --pipeline scripts/my-pipeline.ts
`);
}

/**
 * CLI entry point, also callable by variant wrappers (ADR-0050 Part 1).
 * `args` defaults to process.argv; `defaults` lets a variant supply its own
 * default pipeline while reusing the common option parsing and execution.
 */
export async function runCli(
  args: string[] = process.argv.slice(2),
  defaults: SerialAgentTask[] = defaultPipeline,
): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    showHelp();
    return;
  }

  const options: SerialExecutionOptions = {
    stopOnError: !args.includes("--continue-on-error"),
    verbose: args.includes("--verbose") || args.includes("-v"),
    dryRun: args.includes("--dry-run"),
  };

  const selection = selectPipeline(args);
  let pipeline = defaults;

  if (selection.source === "file" && selection.file) {
    try {
      const loaded = await import(selection.file).then((m) => m.default || m.pipeline);
      if (!Array.isArray(loaded)) {
        failUsage("the pipeline module must export an array as `default` or `pipeline`", selection.file);
      }
      pipeline = loaded;
    } catch (error) {
      console.error(
        `❌ dispatch-serial: failed to load pipeline ${JSON.stringify(selection.file)}: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      console.error(
        `   Expected: a repository-relative TypeScript module exporting an array as \`default\` or \`pipeline\`.`,
      );
      process.exit(EXIT_USAGE);
    }
  }

  // Serial phases have no Agent bridge in a CLI process. Fail fast and name the
  // cause instead of booting the pipeline and failing every phase generically.
  if (!options.dryRun) {
    console.error(`❌ dispatch-serial: ${EXECUTOR_LIMITATION}`);
    console.error(`   Nothing was executed. Exit code: ${EXIT_NO_EXECUTOR}.`);
    process.exit(EXIT_NO_EXECUTOR);
  }

  try {
    const results = await dispatchSerial(pipeline, options);
    const hasFailures = results.some((r) => r.status === "failed");

    process.exit(hasFailures ? EXIT_TASK_FAILURE : EXIT_OK);
  } catch (error) {
    console.error("❌ Pipeline execution failed:", error);
    process.exit(EXIT_TASK_FAILURE);
  }
}

/**
 * CLI entry point
 */
async function main() {
  await runCli();
}

// Run if executed directly
if (import.meta.main) {
  main();
}

/**
 * Export for direct module use - handles undefined pipeline by using defaults
 */
export async function runDispatcher(options?: SerialExecutionOptions): Promise<SerialPipelineResult[]> {
  return dispatchSerial(defaultPipeline, options);
}

export { dispatchSerial as default, type SerialAgentTask, type SerialPipelineResult };
