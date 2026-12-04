/**
 * @version 1.0.0
 * Pins for scripts/lib/orca-dispatch-lib.ts and the scripts/orca-dispatch.ts CLI
 * (design 2026-12-04-orca-tier-model-dispatch-design, PR-1): tier→model resolution
 * against the platform catalog at dispatch time, floor-preserving fallback, refusal,
 * and the exact argv handed to Orca.
 */
import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildOrcaArgs,
  parseAgentTier,
  parseAgyModels,
  parseCodexCatalog,
  registryModels,
  resolveModel,
  type Tier,
} from '../../scripts/lib/orca-dispatch-lib.ts';

const AGY_OUTPUT = [
  'Fetching available models...',
  'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)',
  'gemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)',
  'gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)',
  'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
  '',
].join('\n');

const AGY_REGISTRY: Record<Tier, string> = {
  high: 'gemini-4-carbon',
  medium: 'gemini-4-hydrogen',
  low: 'gemini-3.8-flash',
};
const CODEX_REGISTRY: Record<Tier, string> = { high: 'gpt-6.2-sol', medium: 'gpt-6.1-terra', low: 'gpt-6-luna' };
const CLAUDE_REGISTRY: Record<Tier, string> = {
  high: 'claude-opus-5-5',
  medium: 'claude-sonnet-5-5',
  low: 'claude-haiku-5-5',
};

const CODEX_JSON = [
  { slug: 'gpt-6.2-sol', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }, { effort: 'xhigh' }] },
  { slug: 'gpt-6.1-terra', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] },
  { slug: 'gpt-6-luna', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }] },
];

describe('frontmatter and registry readers', () => {
  test('scalar tier, uniform legacy block, mixed/absent/invalid', () => {
    expect(parseAgentTier('---\nname: x\ntier: High\n---\nbody')).toBe('high');
    expect(parseAgentTier('---\ntier:\n  claude: medium\n  codex: medium\n---\n')).toBe('medium');
    expect(parseAgentTier('---\ntier:\n  claude: medium\n  codex: high\n---\n')).toBeNull();
    expect(parseAgentTier('---\nname: x\n---\n')).toBeNull();
    expect(parseAgentTier('---\ntier: turbo\n---\n')).toBeNull();
    expect(parseAgentTier('no frontmatter')).toBeNull();
  });

  test('registryModels returns the three tiers or null', () => {
    const schema = { models: { claude: { high: 'a', medium: 'b', low: 'c' }, codex: { high: 'a', medium: 'b' } } };
    expect(registryModels(schema, 'claude')).toEqual({ high: 'a', medium: 'b', low: 'c' });
    expect(registryModels(schema, 'codex')).toBeNull();
    expect(registryModels(schema, 'gemini')).toBeNull();
  });
});

describe('catalog parsers', () => {
  test('agy models: effort-suffixed ids register the base id with its efforts', () => {
    const c = parseAgyModels(AGY_OUTPUT);
    expect(c.has('gemini-4-hydrogen-low')).toBe(true);
    expect([...(c.get('gemini-4-hydrogen') ?? [])].sort()).toEqual(['high', 'low', 'medium', 'xhigh']);
    expect(c.has('Fetching')).toBe(false);
    expect(c.has('gemini-4-carbon')).toBe(false);
  });

  test('codex catalog: slugs and supported efforts', () => {
    const c = parseCodexCatalog(CODEX_JSON);
    expect(c.get('gpt-6-luna')).toEqual(['low', 'medium']);
    expect(parseCodexCatalog({ models: CODEX_JSON }).size).toBe(3);
  });
});

describe('resolveModel (dispatch-time availability, floor semantics)', () => {
  test('registry model present: used as is with the tier effort', () => {
    const r = resolveModel({ tier: 'medium', registry: CODEX_REGISTRY, catalog: parseCodexCatalog(CODEX_JSON) });
    expect(r).toMatchObject({ ok: true, source: 'registry', model: 'gpt-6.1-terra', effort: 'medium' });
  });

  test('claude has no catalog: registry id is used and marked unchecked', () => {
    const r = resolveModel({ tier: 'low', registry: CLAUDE_REGISTRY, catalog: null });
    expect(r).toMatchObject({ ok: true, source: 'unchecked', model: 'claude-haiku-5-5', effort: 'low' });
  });

  test('antigravity medium: the base id is accepted and the effort stays', () => {
    const r = resolveModel({ tier: 'medium', registry: AGY_REGISTRY, catalog: parseAgyModels(AGY_OUTPUT) });
    expect(r).toMatchObject({ ok: true, source: 'registry', model: 'gemini-4-hydrogen', effort: 'medium' });
  });

  test('antigravity low: flash is missing, the higher-tier model stands in and the reason is recorded', () => {
    const r = resolveModel({ tier: 'low', registry: AGY_REGISTRY, catalog: parseAgyModels(AGY_OUTPUT) });
    expect(r).toMatchObject({ ok: true, source: 'fallback-higher', model: 'gemini-4-hydrogen', effort: 'low' });
    expect(r.reason).toContain('gemini-3.8-flash is not available');
  });

  test('antigravity high: no model at or above the tier, so the dispatch is refused with the available list', () => {
    const r = resolveModel({ tier: 'high', registry: AGY_REGISTRY, catalog: parseAgyModels(AGY_OUTPUT) });
    expect(r.ok).toBe(false);
    expect(r.source).toBe('refused');
    expect(r.model).toBeUndefined();
    expect(r.reason).toContain('--allow-lower');
    expect(r.reason).toContain('gemini-4-hydrogen');
  });

  test('--allow-lower accepts a lower-capability model and says so', () => {
    const r = resolveModel({ tier: 'high', registry: AGY_REGISTRY, catalog: parseAgyModels(AGY_OUTPUT), allowLower: true });
    expect(r).toMatchObject({ ok: true, source: 'degraded', model: 'gemini-4-hydrogen' });
    expect(r.reason).toContain('--allow-lower');
  });

  test('an effort the model does not support moves to the nearest supported one at or above the wish', () => {
    const r = resolveModel({ tier: 'medium', registry: CODEX_REGISTRY, catalog: parseCodexCatalog(CODEX_JSON), effort: 'xhigh' });
    expect(r.effort).toBe('high');
    expect(r.reason).toContain('xhigh not supported');
    const lowOnly = resolveModel({ tier: 'low', registry: CODEX_REGISTRY, catalog: parseCodexCatalog(CODEX_JSON), effort: 'ultra' });
    expect(lowOnly.effort).toBe('medium');
  });
});

describe('buildOrcaArgs', () => {
  const base = { agentId: 'codex', model: 'gpt-6-luna', effort: 'low', prompt: 'do the thing; rm -rf / && echo $HOME' };

  test('launch keeps the prompt as ONE argv element (no shell interpolation)', () => {
    const argv = buildOrcaArgs({ ...base, mode: 'launch', worktree: 'path:/tmp/w' });
    expect(argv.slice(0, 2)).toEqual(['agent', 'launch']);
    expect(argv).toContain('--model');
    expect(argv[argv.indexOf('--model') + 1]).toBe('gpt-6-luna');
    expect(argv[argv.indexOf('--effort') + 1]).toBe('low');
    expect(argv[argv.indexOf('--prompt') + 1]).toBe(base.prompt);
    expect(argv[argv.indexOf('--worktree') + 1]).toBe('path:/tmp/w');
  });

  test('worktree mode needs --name; worker mode uses --spec', () => {
    expect(() => buildOrcaArgs({ ...base, mode: 'worktree' })).toThrow('--name');
    const wt = buildOrcaArgs({ ...base, mode: 'worktree', name: 'w1', repo: 'name:r' });
    expect(wt.slice(0, 3)).toEqual(['worktree', 'create', '--name']);
    const worker = buildOrcaArgs({ ...base, mode: 'worker' });
    expect(worker.slice(0, 2)).toEqual(['orchestration', 'worker-start']);
    expect(worker[worker.indexOf('--spec') + 1]).toBe(base.prompt);
  });
});

// The fakes are POSIX shell scripts (and PATH is colon-separated), so this block cannot run on Windows;
// the wrapper itself spawns argv arrays and is exercised on Windows by the pure-function tests above.
const describePosix = process.platform === 'win32' ? describe.skip : describe;

describePosix('orca-dispatch CLI end to end (fake agy, codex and orca on PATH)', () => {
  const script = join(import.meta.dir, '..', '..', 'scripts', 'orca-dispatch.ts');

  function sandbox() {
    const root = mkdtempSync(join(tmpdir(), 'orca-dispatch-'));
    mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
    mkdirSync(join(root, 'agents'));
    mkdirSync(join(root, 'docs'));
    const real = join(import.meta.dir, '..', '..', 'scripts');
    writeFileSync(join(root, 'scripts', 'orca-dispatch.ts'), readFileSync(script, 'utf8'));
    writeFileSync(join(root, 'scripts', 'lib', 'orca-dispatch-lib.ts'), readFileSync(join(real, 'lib', 'orca-dispatch-lib.ts'), 'utf8'));
    writeFileSync(
      join(root, 'docs', 'workspace-schema.json'),
      JSON.stringify({ models: { claude: CLAUDE_REGISTRY, codex: CODEX_REGISTRY, antigravity: AGY_REGISTRY } }),
    );
    writeFileSync(join(root, 'agents', 'hi.md'), '---\nname: hi\ntier: high\n---\n');
    writeFileSync(join(root, 'agents', 'mid.md'), '---\nname: mid\ntier: medium\n---\n');
    writeFileSync(join(root, 'agents', 'lo.md'), '---\nname: lo\ntier: low\n---\n');
    writeFileSync(join(root, 'agents', 'none.md'), '---\nname: none\n---\n');
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const argvLog = join(root, 'orca-argv.txt');
    const fake = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    fake('agy', `printf '%s\\n' 'Fetching available models...' 'gemini-4-hydrogen-high\tH' 'gemini-4-hydrogen-low\tL'`);
    fake('codex', `printf '%s' '${JSON.stringify(CODEX_JSON)}'`);
    fake('orca', `printf '%s\\n' "$@" > '${argvLog}'; printf '%s' '{"ok":true,"result":{"operationId":"op-1"}}'`);
    return { root, bin, argvLog };
  }

  function run(args: string[]) {
    const s = sandbox();
    const r = Bun.spawnSync(['bun', join(s.root, 'scripts', 'orca-dispatch.ts'), ...args], {
      cwd: s.root,
      env: { ...process.env, PATH: `${s.bin}:${process.env.PATH ?? ''}`, ORCA_BIN: join(s.bin, 'orca') },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    return { s, code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  }

  test('codex high: launches with the registry model and the tier effort, and records evidence', () => {
    const r = run(['hi', '--platform', 'codex', '--', 'review the diff']);
    expect(r.code).toBe(0);
    const argv = readFileSync(r.s.argvLog, 'utf8').split('\n');
    expect(argv[argv.indexOf('--model') + 1]).toBe('gpt-6.2-sol');
    expect(argv[argv.indexOf('--effort') + 1]).toBe('high');
    expect(argv[argv.indexOf('--agent') + 1]).toBe('codex');
    const line = JSON.parse(readFileSync(join(r.s.root, '.pipeline-state', 'orca-dispatch.jsonl'), 'utf8').trim());
    expect(line).toMatchObject({ agent: 'hi', tier: 'high', platform: 'codex', model: 'gpt-6.2-sol', source: 'registry', operationId: 'op-1' });
  });

  test('antigravity low falls up to the available higher-tier model; high is refused', () => {
    const low = run(['lo', '--platform', 'antigravity', '--', 'x']);
    expect(low.code).toBe(0);
    expect(low.out).toContain('model gemini-4-hydrogen effort low (fallback-higher');
    const high = run(['hi', '--platform', 'antigravity', '--', 'x']);
    expect(high.code).toBe(2);
    expect(high.err).toContain('[REFUSED]');
  });

  test('claude is unchecked but still pinned to the registry id; dry-run launches nothing', () => {
    const r = run(['mid', '--platform', 'claude', '--dry-run', '--', 'hello world']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('model claude-sonnet-5-5');
    expect(r.out).toContain('no model catalog command');
    expect(r.out).toContain('dry run: orca agent launch');
  });

  test('an agent without a tier is refused, never launched on a default', () => {
    const r = run(['none', '--platform', 'claude', '--', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('no usable tier');
  });

  test('an unsupported platform and a missing prompt are usage errors', () => {
    expect(run(['hi', '--platform', 'gemini', '--', 'x']).code).toBe(2);
    expect(run(['hi', '--platform', 'claude']).code).toBe(2);
  });
});
