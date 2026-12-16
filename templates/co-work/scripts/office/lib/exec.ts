#!/usr/bin/env bun
/**
 * Pipe-free argv-array process runner for the Office adapter.
 * @version 1.0.0
 *
 * Design D4/D5: no shell, no string interpolation, no pipes. Every pinned-CLI
 * invocation is a direct argv-array spawn (`sh -c` is never constructed), exit
 * codes are captured pipe-free and inspected as DATA against the tool's
 * documented contract (officecli: exit 0 ok / exit 1 structured error envelope
 * / exit 2 per help contract — never inferred from a pipe tail).
 *
 * D5d defense-in-depth lives in lib/commands.ts (assertAllowedVerb): a bare
 * invocation (no subcommand) would start officecli's stdio MCP server, which
 * blocks on stdin — the runner refuses to spawn such an argv by construction.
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
  /** Convenience: exitCode === 0. NOT the semantic success test for every verb. */
  ok: boolean;
}

const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Spawn an argv array directly (no shell), capture stdout/stderr and the real
 * exit code. Never throws for non-zero exits — exit codes are DATA here (D4/D5).
 * Throws only if the process could not be spawned at all.
 */
export async function run(argv: string[], opts: RunOptions = {}): Promise<RunResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const proc = Bun.spawn(argv, {
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore", // a resident/stdio server must never hang on our stdin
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

/** Format a RunResult as a compact human-readable detail block for error messages. */
export function formatDetail(result: RunResult): string {
  const parts = [`command: ${result.argv.join(" ")}`, `exit code: ${result.exitCode}`];
  if (result.stdout.trim()) parts.push(`stdout:\n${result.stdout.trim()}`);
  if (result.stderr.trim()) parts.push(`stderr:\n${result.stderr.trim()}`);
  return parts.join("\n");
}
