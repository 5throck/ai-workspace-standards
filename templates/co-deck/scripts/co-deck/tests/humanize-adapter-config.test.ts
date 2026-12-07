/**
 * Adapter materialization tests for scripts/co-deck/humanize-adapter.ts —
 * the external-LLM config step (T-20261129-001 — spec
 * docs/designs/2026-11-28-external-llm-config-design.md §8 adapter leg,
 * D3/D4):
 *
 *   - symlink created (RELATIVE target into the project, survives moves)
 *   - idempotent re-run; stale/wrong-target symlink repaired fresh
 *   - re-fetch simulation (clone dir deleted and recreated) re-materializes
 *   - real-file found → WARN naming both surfaces, NO overwrite
 *   - not-declared (dormant default) → no-op, zero output
 *   - optional-degrade + absent → one-line degrade notice
 *   - required + absent → typed error naming config.path and .env.sample
 *   - CLI: required-missing exits with the DISTINCT code 4 (before any
 *     lifecycle/probe — deterministic offline); config present + --url →
 *     advisory exit 0 unchanged; value-blindness canary in no output
 *
 * v1.0.1 (2026-12-07, spec docs/designs/2026-12-07-project-ahead-backport-adjudication-design.md
 *   §3.1): envLink() normalizes Windows backslash separators before comparing,
 *   so the POSIX-relative link assertions hold on windows-latest.
 *
 * @version 1.0.1
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  REQUIRED_CONFIG_EXIT,
  degradedConfigMessage,
  materializeConfig,
  readConfigDeclaration,
  realFileConfigWarning,
  readConfigDeclaration as readDecl,
} from '../humanize-adapter.ts';

const CANARY = 'sk-canary-DO-NOT-EMIT-codeck';
const CONFIG_PATH = 'external-config/humanize.env';

const dirs: string[] = [];

interface FixtureOpts {
  mode?: 'required' | 'optional-degrade' | 'none';
  withConfig?: boolean;
  withClone?: boolean;
  envBody?: string;
}

function fixture(opts: FixtureOpts = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'codeck-ha-config-'));
  dirs.push(dir);
  const mode = opts.mode ?? 'required';
  const deps: Array<Record<string, unknown>> = [
    {
      id: 'humanize',
      repo: 'https://github.com/example/Humanize',
      pin: 'v1.0.2',
      install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
      install_dir: 'external/humanize',
      propagation: 'never',
      license: 'MIT',
      usage: 'as-is',
      adapter: 'scripts/co-deck/humanize-adapter.ts',
      ...(mode === 'none'
        ? {}
        : {
            config: {
              path: CONFIG_PATH,
              requires: ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL'],
              mode,
              materialize: 'clone-env',
            },
          }),
    },
  ];
  writeFileSync(join(dir, 'external-deps.json'), JSON.stringify({ schema_version: 2, dependencies: deps }));
  if (opts.withClone !== false) {
    mkdirSync(join(dir, 'external', 'humanize'), { recursive: true });
    writeFileSync(join(dir, 'external', 'humanize', 'serve.ts'), '// fixture clone entry — never executed\n');
  }
  if (opts.withConfig !== false) {
    mkdirSync(join(dir, 'external-config'), { recursive: true });
    writeFileSync(
      join(dir, CONFIG_PATH),
      opts.envBody ?? `LLM_PROVIDER=zai\nLLM_API_KEY=${CANARY}\nLLM_MODEL=gpt-5.2\n`,
    );
  }
  return dir;
}

function envLink(dir: string): string | null {
  const p = join(dir, 'external', 'humanize', '.env');
  try {
    // Windows returns the link target with backslashes; the assertions below
    // compare against POSIX-relative literals, so normalize before comparing.
    return readlinkSync(p).replace(/\\/g, '/');
  } catch {
    return null;
  }
}

function runCli(dir: string, args: string[]): { status: number; out: string } {
  const adapter = join(import.meta.dir, '..', 'humanize-adapter.ts');
  const input = join(dir, 'input.md');
  if (!existsSync(input)) writeFileSync(input, '본 보고서는 분석한다.\n');
  const r = spawnSync(process.execPath, [adapter, 'analyze', input, '--project', dir, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

describe('readConfigDeclaration (tolerant, dormant default)', () => {
  test('reads the declared config block', () => {
    const dir = fixture();
    expect(readDecl(dir)).toEqual({
      path: CONFIG_PATH,
      requires: ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL'],
      mode: 'required',
    });
  });

  test('no manifest / no entry / no config block → null (D3 dormant no-op)', () => {
    const bare = fixture({ mode: 'none' });
    expect(readConfigDeclaration(bare)).toBeNull();
    expect(materializeConfig(bare)).toEqual({ status: 'not-declared' });
    expect(existsSync(join(bare, 'external', 'humanize', '.env'))).toBe(false);
  });

  test('unreadable manifest → null', () => {
    const dir = fixture();
    writeFileSync(join(dir, 'external-deps.json'), '{ not json');
    expect(readConfigDeclaration(dir)).toBeNull();
  });
});

describe('materializeConfig — symlink lifecycle (D3)', () => {
  test('creates a RELATIVE symlink <install_dir>/.env → config file', () => {
    const dir = fixture();
    const r = materializeConfig(dir);
    expect(r.status).toBe('materialized');
    const link = envLink(dir)!;
    // Relative, not absolute — survives moving the whole project directory.
    expect(link).toBe('../../external-config/humanize.env');
    // And it resolves to the real config file.
    expect(readFileSync(join(dir, 'external', 'humanize', '.env'), 'utf8')).toContain('LLM_PROVIDER=zai');
  });

  test('idempotent: re-run re-creates the same link (still a symlink)', () => {
    const dir = fixture();
    materializeConfig(dir);
    const first = envLink(dir);
    const r = materializeConfig(dir);
    expect(r.status).toBe('materialized');
    expect(envLink(dir)).toBe(first);
    expect(lstatSync(join(dir, 'external', 'humanize', '.env')).isSymbolicLink()).toBe(true);
  });

  test('stale/wrong-target symlink is repaired fresh (idempotent every serve)', () => {
    const dir = fixture();
    const envPath = join(dir, 'external', 'humanize', '.env');
    symlinkSync('../somewhere-stale.env', envPath);
    const r = materializeConfig(dir);
    expect(r.status).toBe('materialized');
    expect(envLink(dir)).toBe('../../external-config/humanize.env');
  });

  test('re-fetch simulation: clone deleted + recreated → link re-created', () => {
    const dir = fixture();
    materializeConfig(dir);
    // Pin re-fetch stranding simulation: the clone (and the link with it) is gone.
    rmSync(join(dir, 'external', 'humanize'), { recursive: true, force: true });
    expect(existsSync(join(dir, 'external', 'humanize'))).toBe(false);
    mkdirSync(join(dir, 'external', 'humanize'), { recursive: true });
    writeFileSync(join(dir, 'external', 'humanize', 'serve.ts'), '// fresh clone\n');
    const r = materializeConfig(dir);
    expect(r.status).toBe('materialized');
    expect(envLink(dir)).toBe('../../external-config/humanize.env');
  });

  test('real file at .env → WARN naming both surfaces, NO overwrite', () => {
    const dir = fixture();
    const envPath = join(dir, 'external', 'humanize', '.env');
    writeFileSync(envPath, 'LLM_API_KEY=written-by-upstream-ui\n');
    const r = materializeConfig(dir);
    expect(r.status).toBe('real-file');
    expect(r.status === 'real-file' && r.message).toBe(realFileConfigWarning(CONFIG_PATH));
    // Untouched — the upstream UI owns that state.
    expect(readFileSync(envPath, 'utf8')).toBe('LLM_API_KEY=written-by-upstream-ui\n');
    expect(lstatSync(envPath).isSymbolicLink()).toBe(false);
  });
});

describe('D4 startup posture', () => {
  test('required + absent → typed error naming config.path and .env.sample', () => {
    const dir = fixture({ withConfig: false });
    const r = materializeConfig(dir);
    expect(r.status).toBe('required-missing');
    expect(r.status === 'required-missing' && r.message).toContain(CONFIG_PATH);
    expect(r.status === 'required-missing' && r.message).toContain('external/humanize/.env.sample');
    expect(existsSync(join(dir, 'external', 'humanize', '.env'))).toBe(false);
  });

  test('optional-degrade + absent → one-line degrade notice, no .env', () => {
    const dir = fixture({ mode: 'optional-degrade', withConfig: false });
    const r = materializeConfig(dir);
    expect(r.status).toBe('degraded');
    expect(r.status === 'degraded' && r.message).toBe(degradedConfigMessage(CONFIG_PATH));
    expect(existsSync(join(dir, 'external', 'humanize', '.env'))).toBe(false);
  });
});

describe('CLI wiring (analyze pre-lifecycle gate, D4 distinct exit code)', () => {
  test('required-missing → exit 4 with the typed error on stderr, BEFORE any lifecycle', () => {
    const dir = fixture({ withConfig: false });
    const r = runCli(dir, []);
    expect(r.status).toBe(REQUIRED_CONFIG_EXIT);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain(CONFIG_PATH);
    expect(r.out).toContain('external/humanize/.env.sample');
    // No server spawn artifacts: the message is the typed config error only.
    expect(r.out).toContain('LLM config required by external-deps.json');
  });

  test('config present + --url override → advisory exit 0 AND the symlink materialized', () => {
    const dir = fixture();
    const r = runCli(dir, ['--url', 'http://127.0.0.1:1']);
    expect(r.status).toBe(0);
    expect(r.out).toContain('humanize: lint unavailable (server unreachable)');
    // Materialization happened even on the override path (analyze lifecycle gate).
    expect(envLink(dir)).toBe('../../external-config/humanize.env');
  });

  test('optional-degrade absent → degrade notice printed, advisory exit 0', () => {
    const dir = fixture({ mode: 'optional-degrade', withConfig: false });
    const r = runCli(dir, ['--url', 'http://127.0.0.1:1']);
    expect(r.status).toBe(0);
    expect(r.out).toContain(degradedConfigMessage(CONFIG_PATH));
  });

  test('VALUE-BLINDNESS CANARY: the secret appears in NO stdout/stderr surface', () => {
    const dir = fixture();
    for (const args of [[], ['--url', 'http://127.0.0.1:1']]) {
      const r = runCli(dir, args);
      expect(`${r.out}`).not.toContain(CANARY);
    }
    // And the CLI selftest contract constant is untouched by config handling.
    expect(REQUIRED_CONFIG_EXIT).toBe(4);
  });
});

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
