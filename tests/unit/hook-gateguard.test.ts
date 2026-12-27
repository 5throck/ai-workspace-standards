import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const HOOK_PATH = join(import.meta.dir, '../../scripts/hooks/gateguard-fact-force.ts');
const ROOT = resolve(import.meta.dir, '../..');

// Both files have importers in this repository.
const TARGET = 'scripts/lib/ssrf.ts';
const OTHER_TARGET = 'scripts/helpers/skills-registry.ts';

let stateDir = '';

beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), 'gateguard-test-'));
});

afterEach(() => {
  rmSync(stateDir, { recursive: true, force: true });
});

interface HookResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Spawn the GateGuard hook script with the given stdin JSON and extra args.
 */
function runHook(stdinJson: string, extraArgs: string[] = []): HookResult {
  const result = spawnSync('bun', [HOOK_PATH, ...extraArgs], {
    input: stdinJson,
    encoding: 'utf-8',
    timeout: 10000,
    cwd: ROOT,
    env: { ...process.env, GATEGUARD_STATE_DIR: stateDir },
  });

  return {
    exitCode: result.status ?? -1,
    stdout: (result.stdout as string) || '',
    stderr: (result.stderr as string) || '',
  };
}

describe('GateGuard hook script', () => {
  // Each test uses its own state directory, so markers never carry over.

  test('safe path (memory/) — allow, exit 0', () => {
    const input = JSON.stringify({
      tool_name: 'Write',
      tool_input: { file_path: 'memory/2026-08-01.md', content: 'test' },
    });
    const result = runHook(input);

    expect(result.exitCode).toBe(0);
    // No stdout output for safe paths (silent pass-through)
  });

  test('safe path (CHANGELOG.md) — allow, exit 0', () => {
    const input = JSON.stringify({
      tool_name: 'Edit',
      tool_input: { file_path: 'CHANGELOG.md', old_string: 'x', new_string: 'y' },
    });
    const result = runHook(input);

    expect(result.exitCode).toBe(0);
  });

  test('first edit + importers found + ask mode (default Claude) — ask, exit 0', () => {
    // scripts/lib/ssrf.ts has known importers (ingest-external-skills.ts, etc.)
    const input = JSON.stringify({
      tool_name: 'Edit',
      tool_input: {
        file_path: 'scripts/lib/ssrf.ts',
        old_string: 'x',
        new_string: 'y',
      },
    });
    const result = runHook(input);

    // Exit 0 for ask mode
    expect(result.exitCode).toBe(0);
    // Supported PreToolUse shape: hookSpecificOutput.permissionDecision (top-level `decision: "ask"`
    // is schema-invalid and surfaces as "PreToolUse:Edit hook failed")
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBeUndefined();
    expect(parsed.hookSpecificOutput.hookEventName).toBe('PreToolUse');
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('ask');
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain('GATEGUARD');
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain('importer');
  });

  test('first edit + deny mode — deny, exit 2', () => {
    // scripts/lib/ssrf.ts has known importers
    const input = JSON.stringify({
      session_id: 'session-a',
      tool_name: 'Edit',
      tool_input: {
        file_path: 'scripts/lib/ssrf.ts',
        old_string: 'x',
        new_string: 'y',
      },
    });
    const result = runHook(input, ['--mode', 'deny']);

    // Exit 2 for Claude deny mode: the reason travels on stderr, stdout stays empty
    expect(result.exitCode).toBe(2);
    expect(result.stdout.trim()).toBe('');
    expect(result.stderr).toContain('GATEGUARD');
  });

  test('no file_path — allow, exit 0', () => {
    const input = JSON.stringify({
      tool_name: 'Edit',
      tool_input: { old_string: 'x', new_string: 'y' },
    });
    const result = runHook(input);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  test('Gemini platform — deny mode regardless of --mode flag', () => {
    const input = JSON.stringify({
      session_id: 'session-a',
      tool_name: 'write_file',
      tool_input: {
        file_path: 'scripts/lib/ssrf.ts',
        content: 'test',
      },
    });
    // Even with --mode ask, Gemini should use deny
    const result = runHook(input, ['--platform', 'gemini', '--mode', 'ask']);

    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('deny');
    expect(parsed.reason).toContain('GATEGUARD');
  });

  test('malformed stdin JSON — allow, exit 0 (graceful)', () => {
    const result = runHook('{not valid json');

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  test('empty stdin — allow, exit 0', () => {
    const result = runHook('');

    expect(result.exitCode).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Session state: one marker per session and file
// (docs/designs/2026-12-27-gateguard-session-state-design.md, cases 1-13)
// ---------------------------------------------------------------------------

/** Claude payload for one Edit; `extra` overrides or adds top-level fields. */
function payload(filePath: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    session_id: 'session-a',
    cwd: ROOT,
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: filePath, old_string: 'x', new_string: 'y' },
    ...extra,
  });
}

function record(filePath: string, extra: Record<string, unknown> = {}): HookResult {
  return runHook(payload(filePath, { hook_event_name: 'PostToolUse', ...extra }), ['--record']);
}

function expectAsk(result: HookResult): void {
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.trim()).hookSpecificOutput.permissionDecision).toBe('ask');
}

function expectSilent(result: HookResult): void {
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe('');
}

describe('GateGuard session state', () => {
  test('1: a denied edit (no --record) asks again', () => {
    expectAsk(runHook(payload(TARGET)));
    expectAsk(runHook(payload(TARGET)));
    expect(readdirSync(stateDir)).toEqual([]);
  });

  test('2: after --record the same edit is silent', () => {
    expectAsk(runHook(payload(TARGET)));
    const recorded = record(TARGET);
    expectSilent(recorded);
    expect(recorded.stderr).toBe('');
    expectSilent(runHook(payload(TARGET)));
  });

  test('3: the marker covers one session and one file', () => {
    record(TARGET);
    expectAsk(runHook(payload(TARGET, { session_id: 'session-b' })));
    expectAsk(runHook(payload(OTHER_TARGET)));
  });

  test('4: missing, empty or numeric session_id always asks and stores nothing', () => {
    for (const session_id of [undefined, '', 42]) {
      expectAsk(runHook(payload(TARGET, { session_id })));
      expectSilent(record(TARGET, { session_id }));
      expectAsk(runHook(payload(TARGET, { session_id })));
    }
    expect(readdirSync(stateDir)).toEqual([]);
  });

  test('5: relative and absolute paths of one file share a marker', () => {
    record(TARGET);
    expectSilent(runHook(payload(join(ROOT, TARGET))));
    record(join(ROOT, TARGET));
    expect(readdirSync(stateDir)).toHaveLength(1);
  });

  test('6: hostile session_id and file_path stay inside the state directory', () => {
    const base = stateDir;
    stateDir = join(base, 'a', 'state');
    try {
      record('scripts/../../../x/../y.ts', { session_id: '../../x' });
      expect(readdirSync(base)).toEqual(['a']);
      expect(readdirSync(join(base, 'a'))).toEqual(['state']);
      const names = readdirSync(stateDir);
      expect(names).toHaveLength(1);
      expect(names[0]).toMatch(/^[0-9a-f]{64}\.marker$/);
    } finally {
      stateDir = base;
    }
  });

  test('7: an empty, damaged, expired or future marker asks', () => {
    record(TARGET);
    const [name] = readdirSync(stateDir);
    const marker = join(stateDir, name as string);
    const eightDays = 8 * 24 * 60 * 60 * 1000;
    for (const content of ['', 'not-a-number', String(Date.now() - eightDays), String(Date.now() + 60_000)]) {
      writeFileSync(marker, content, 'utf-8');
      expectAsk(runHook(payload(TARGET)));
    }
    writeFileSync(marker, String(Date.now()), 'utf-8');
    expectSilent(runHook(payload(TARGET)));
  });

  // A regular file, not permission bits: those do not stop the root user in CI containers.
  test('8: unusable state directory, ask mode — still asks, exit 0', () => {
    const base = stateDir;
    stateDir = join(base, 'not-a-directory');
    writeFileSync(stateDir, 'x', 'utf-8');
    try {
      expectSilent(record(TARGET));
      expectAsk(runHook(payload(TARGET)));
    } finally {
      stateDir = base;
    }
  });

  test('9: unusable state directory, deny mode — allows with a warning', () => {
    const base = stateDir;
    stateDir = join(base, 'not-a-directory');
    writeFileSync(stateDir, 'x', 'utf-8');
    try {
      const result = runHook(payload(TARGET), ['--mode', 'deny']);
      expectSilent(result);
      expect(result.stderr).toContain('could not be written');
    } finally {
      stateDir = base;
    }
  });

  test(
    '10: 20 parallel --record calls for different files write 20 valid markers',
    async () => {
      const files = Array.from({ length: 20 }, (_, i) => `scripts/parallel-${i}.ts`);
      const codes = await Promise.all(
        files.map((file) => {
          const child = Bun.spawn([process.execPath, HOOK_PATH, '--record'], {
            stdin: new TextEncoder().encode(payload(file, { hook_event_name: 'PostToolUse' })),
            stdout: 'ignore',
            stderr: 'ignore',
            cwd: ROOT,
            env: { ...process.env, GATEGUARD_STATE_DIR: stateDir },
          });
          return child.exited;
        }),
      );
      expect(codes).toEqual(files.map(() => 0));

      const expected = files.map(
        (file) =>
          `${createHash('sha256')
            .update(`session-a\0${resolve(ROOT, file).replace(/\\/g, '/')}`)
            .digest('hex')}.marker`,
      );
      expect(readdirSync(stateDir).sort()).toEqual(expected.sort());
      for (const name of expected) {
        expect(readFileSync(join(stateDir, name), 'utf-8')).toMatch(/^\d+$/);
      }
    },
    60_000,
  );

  test('11: Gemini — the first attempt is denied, the retry passes', () => {
    const input = JSON.stringify({
      session_id: 'session-a',
      cwd: ROOT,
      hook_event_name: 'BeforeTool',
      tool_name: 'write_file',
      tool_input: { file_path: TARGET, content: 'test' },
    });
    const first = runHook(input, ['--platform', 'gemini']);
    expect(first.exitCode).toBe(0);
    expect(JSON.parse(first.stdout.trim()).decision).toBe('deny');
    expectSilent(runHook(input, ['--platform', 'gemini']));
  });

  test('12: Claude --mode deny — the first attempt is denied, the retry passes', () => {
    const first = runHook(payload(TARGET), ['--mode', 'deny']);
    expect(first.exitCode).toBe(2);
    expect(first.stderr).toContain('retry');
    expectSilent(runHook(payload(TARGET), ['--mode', 'deny']));
  });

  test('13: --record ignores malformed input and other events', () => {
    for (const input of ['{not valid json', '', 'null', payload(TARGET)]) {
      const result = runHook(input, ['--record']);
      expectSilent(result);
      expect(result.stderr).toBe('');
    }
    expect(readdirSync(stateDir)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Gemini contract and deny-mode lock prevention
// (docs/designs/2026-12-27-gateguard-platform-coverage-design.md, cases 1-7, 10)
// ---------------------------------------------------------------------------

/** Gemini BeforeTool payload for one edit; `extra` overrides or adds top-level fields. */
function geminiPayload(toolName: string, filePath: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    session_id: 'session-a',
    cwd: ROOT,
    hook_event_name: 'BeforeTool',
    tool_name: toolName,
    tool_input: { file_path: filePath, old_string: 'x', new_string: 'y' },
    ...extra,
  });
}

function runGemini(input: string): HookResult {
  return runHook(input, ['--platform', 'gemini']);
}

function expectGeminiDeny(result: HookResult): void {
  expect(result.exitCode).toBe(0);
  const parsed = JSON.parse(result.stdout.trim());
  expect(parsed.decision).toBe('deny');
  expect(parsed.reason).toContain('[GATEGUARD]');
  expect(parsed.reason).toEndWith('Then retry the edit.');
}

describe('GateGuard Gemini contract and lock prevention', () => {
  test('1: a replace with file_path is denied once, then passes', () => {
    expectGeminiDeny(runGemini(geminiPayload('replace', TARGET)));
    const retry = runGemini(geminiPayload('replace', TARGET));
    expectSilent(retry);
    expect(retry.stderr).toBe('');
  });

  test('2: a retry with the absolute path passes', () => {
    expectGeminiDeny(runGemini(geminiPayload('replace', TARGET)));
    expectSilent(runGemini(geminiPayload('replace', join(ROOT, TARGET))));
  });

  test('3: a file without importers passes and stores nothing', () => {
    // The name is assembled, so this test file holds no import of it.
    expectSilent(runGemini(geminiPayload('write_file', `scripts/${['no', 'importers', 'here'].join('-')}.ts`)));
    expect(readdirSync(stateDir)).toEqual([]);
  });

  test('4: Gemini without session_id allows with a warning, every time', () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = runGemini(geminiPayload('replace', TARGET, { session_id: undefined }));
      expectSilent(result);
      expect(result.stderr).toContain('no session_id');
    }
    expect(readdirSync(stateDir)).toEqual([]);
  });

  test('5: Claude --mode deny without session_id allows with a warning', () => {
    const result = runHook(payload(TARGET, { session_id: undefined }), ['--mode', 'deny']);
    expectSilent(result);
    expect(result.stderr).toContain('no session_id');
  });

  test('6: Claude ask mode without session_id still asks every time', () => {
    expectAsk(runHook(payload(TARGET, { session_id: undefined })));
    expectAsk(runHook(payload(TARGET, { session_id: undefined })));
  });

  test('7: Gemini with an unusable state directory allows with a warning', () => {
    const base = stateDir;
    stateDir = join(base, 'not-a-directory');
    writeFileSync(stateDir, 'x', 'utf-8');
    try {
      const result = runGemini(geminiPayload('replace', TARGET));
      expectSilent(result);
      expect(result.stderr).toContain('could not be written');
    } finally {
      stateDir = base;
    }
  });

  // No other test reads the settings file: a wrong matcher left the gate silent.
  test('10: the root Gemini matchers match the Gemini CLI edit tools only', () => {
    const settings = JSON.parse(readFileSync(join(ROOT, '.gemini/settings.json'), 'utf-8')) as {
      hooks: Record<string, Array<{ matcher?: string; hooks?: Array<{ command: string }> }>>;
    };
    for (const [event, script] of [
      ['BeforeTool', 'gateguard-fact-force.ts'],
      ['AfterTool', 'post-write-lifecycle-check.ts'],
    ] as const) {
      const entry = settings.hooks[event]?.find((e) => e.hooks?.some((h) => h.command.includes(script)));
      expect(entry?.matcher).toBeDefined();
      const matcher = new RegExp(entry?.matcher as string);
      for (const tool of ['write_file', 'replace']) expect(matcher.test(tool)).toBe(true);
      for (const tool of ['read_file', 'mcp_x_replace']) expect(matcher.test(tool)).toBe(false);
    }
  });
});
