#!/usr/bin/env bun
/**
 * Pipe-free argv-array process runner for the HWP adapter.
 * @version 1.0.0
 *
 * Design D5(c): exit codes must never pass through a shell pipe. Every pinned-CLI
 * invocation in this adapter is a direct argv-array spawn (no `sh -c`, no string
 * interpolation of user input, no `|`). The caller inspects `result.exitCode`
 * against the TOOL's documented contract (e.g. kordoc compare exit 1 means
 * "differences found" — success with diff), not against a pipe tail's code.
 *
 * D3: the spawned binary is the pinned bin itself; kordoc re-executes under Node
 * via its own `#!/usr/bin/env node` shebang. We never force Bun onto it.
 */

export interface RunOptions {
  /** Kill the child after this many milliseconds (default 120000). */
  timeoutMs?: number;
  /** Working directory for the child (default inherited). */
  cwd?: string;
}

export interface RunResult {
  /** The exact argv array that was spawned (for audit trails / error detail). */
  argv: string[];
  exitCode: number;
  stdout: string;
  stderr: string;
  /** Convenience: exitCode === 0. NOT the semantic success test for every tool —
   *  see exitCodeContract below. */
  ok: boolean;
}

const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Spawn an argv array directly (no shell), capture stdout/stderr and the real
 * exit code. Never throws for non-zero exits — exit codes are DATA here (D5c).
 * Throws only if the process could not be spawned at all.
 */
export async function run(argv: string[], opts: RunOptions = {}): Promise<RunResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const proc = Bun.spawn(argv, {
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
    cwd: opts.cwd,
  });

  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // already exited — nothing to kill
    }
  }, timeoutMs);

  let stdout = "";
  let stderr = "";
  try {
    [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const exitCode = await proc.exited;

  return { argv, exitCode, stdout, stderr, ok: exitCode === 0 };
}

/**
 * Spawn an argv array, throwing a typed error on non-zero exit.
 * Used by the core HWPX paths where non-zero means failure.
 * The PDF/OCR domain uses run() + its own interpretation instead.
 */
export async function runChecked(
  argv: string[],
  errorFactory: (result: RunResult) => Error,
  opts: RunOptions = {},
): Promise<RunResult> {
  const result = await run(argv, opts);
  if (!result.ok) throw errorFactory(result);
  return result;
}

/**
 * Format a RunResult as a compact human-readable detail block for error messages.
 */
export function formatDetail(result: RunResult): string {
  const parts = [`command: ${result.argv.join(" ")}`, `exit code: ${result.exitCode}`];
  if (result.stdout.trim()) parts.push(`stdout:\n${result.stdout.trim()}`);
  if (result.stderr.trim()) parts.push(`stderr:\n${result.stderr.trim()}`);
  return parts.join("\n");
}
