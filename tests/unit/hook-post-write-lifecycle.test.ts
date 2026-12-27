import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOOK_PATH = join(import.meta.dir, '../../scripts/hooks/post-write-lifecycle-check.ts');

let stateDir = '';
// Not a git repository and without scripts/audit.ts, so the hook's other steps end at once.
let projectDir = '';

beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), 'gateguard-state-'));
  projectDir = mkdtempSync(join(tmpdir(), 'post-write-project-'));
});

afterEach(() => {
  rmSync(stateDir, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function postToolUsePayload(): string {
  return JSON.stringify({
    session_id: 'session-a',
    cwd: projectDir,
    hook_event_name: 'PostToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: 'some-file.ts', old_string: 'x', new_string: 'y' },
  });
}

interface HookResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Spawn the post-write lifecycle check hook with the given stdin JSON and extra args.
 * `timeoutMs` defaults to the hook's own spawn budget; the Claude-mode test passes a
 * larger budget because the child `bun scripts/audit.ts` alone can exceed 30s under
 * the full-suite parallel load on win32 (observed 2026-10-12; same flake family as
 * PR #785).
 */
function runHook(stdinJson: string, extraArgs: string[] = [], timeoutMs = 30000): HookResult {
  const result = spawnSync('bun', [HOOK_PATH, ...extraArgs], {
    input: stdinJson,
    encoding: 'utf-8',
    timeout: timeoutMs,
    cwd: import.meta.dir.replace(/[/\\]tests[/\\]unit$/, ''),
    env: { ...process.env, GATEGUARD_STATE_DIR: stateDir },
  });

  return {
    exitCode: result.status ?? -1,
    stdout: (result.stdout as string) || '',
    stderr: (result.stderr as string) || '',
  };
}

describe('post-write-lifecycle-check hook script', () => {
  test('Gemini mode — valid AfterTool stdin, non-blocking', () => {
    const input = JSON.stringify({
      tool_name: 'write_file',
      tool_input: {
        path: 'README.md',
        content: '# Test',
      },
    });
    const result = runHook(input, ['--platform', 'gemini']);

    // Non-blocking: exit 0
    expect(result.exitCode).toBe(0);
  });

  test('Gemini mode — no path in tool_input — non-blocking', () => {
    const input = JSON.stringify({
      tool_name: 'write_file',
      tool_input: { content: '# Test' },
    });
    const result = runHook(input, ['--platform', 'gemini']);

    expect(result.exitCode).toBe(0);
  });

  test('Gemini mode — malformed JSON — non-blocking', () => {
    const result = runHook('{broken json', ['--platform', 'gemini']);

    expect(result.exitCode).toBe(0);
  });

  test('Gemini mode — empty stdin — non-blocking', () => {
    const result = runHook('', ['--platform', 'gemini']);

    expect(result.exitCode).toBe(0);
  });

  // Claude mode always spawns `bun scripts/audit.ts` as a child (network I/O
  // included), so total latency can exceed bun's default 5s test timeout —
  // observed flaking on windows-latest CI (2026-08-30, PR #785). Match the
  // 30s spawnSync budget already used by runHook, with headroom: under the
  // full-suite parallel load on win32 the child audit.ts alone can eat the
  // 30s budget (observed 2026-10-12) — align with the runner's 120s unit
  // budget instead of racing it.
  test(
    'Claude mode (no --platform) — reads git diff',
    () => {
      const input = JSON.stringify({
        tool_name: 'Write',
        tool_input: { file_path: 'some-file.ts', content: 'test' },
      });
      // Claude mode ignores stdin and reads git diff — may take longer
      const result = runHook(input, [], 120000);

      // Non-blocking: exit 0
      expect(result.exitCode).toBe(0);
    },
    120000,
  );

  test(
    'Claude hook run — records the edit for GateGuard',
    () => {
      const result = spawnSync('bun', [HOOK_PATH], {
        input: postToolUsePayload(),
        encoding: 'utf-8',
        timeout: 30000,
        cwd: projectDir,
        env: { ...process.env, GATEGUARD_STATE_DIR: stateDir, CLAUDE_PROJECT_DIR: projectDir },
      });

      expect(result.status).toBe(0);
      const names = readdirSync(stateDir);
      expect(names).toHaveLength(1);
      expect(names[0]).toEndWith('.marker');
    },
    60000,
  );

  test(
    'run by hand (no CLAUDE_PROJECT_DIR) — no marker and no wait for stdin',
    async () => {
      const env: NodeJS.ProcessEnv = { ...process.env, GATEGUARD_STATE_DIR: stateDir };
      delete env.CLAUDE_PROJECT_DIR;
      const child = spawn('bun', [HOOK_PATH], { cwd: projectDir, env, stdio: ['pipe', 'ignore', 'ignore'] });
      // stdin is written but never closed: a script that waits for it would not exit.
      child.stdin.write(postToolUsePayload());
      const killer = setTimeout(() => child.kill('SIGKILL'), 30000);
      const code = await new Promise<number | null>((done) => child.on('exit', done));
      clearTimeout(killer);
      child.stdin.end();

      expect(code).toBe(0);
      expect(readdirSync(stateDir)).toEqual([]);
    },
    60000,
  );
});
