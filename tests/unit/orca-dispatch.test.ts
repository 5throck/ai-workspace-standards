/**
 * @version 1.1.0
 * Pins for scripts/lib/orca-dispatch-lib.ts and the scripts/orca-dispatch.ts CLI
 * (design 2026-12-04-orca-tier-model-dispatch-design, PR-1): tier→model resolution
 * against the platform catalog at dispatch time, floor-preserving fallback, refusal,
 * and the exact argv handed to Orca.
 *
 * 1.1.0 (2026-12-04, T-20261204-004 — design
 * 2026-12-04-orca-codex-unattended-launch-design §3.2/§3.3): blocked-launch pins —
 * exit-3 classification (hook evidence → 3, null → 0, absent → unchanged), timeout
 * reclassification, JSONL blocked/evidenceKind/hooksHash fields, and the hooksHash
 * re-arm warning (same hash silent, changed after unblocked warns, changed after
 * blocked silent); fake orca gains an `orchestration worker-show` branch.
 */
import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildOrcaArgs,
  classifyObservation,
  classifyWorkerShowOutput,
  computeHooksHash,
  lastTrustedHooksHash,
  parseAgentTier,
  parseAgyModels,
  parseCodexCatalog,
  probeSchedule,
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

// ── Codex unattended-launch detection helpers (design 2026-12-04-orca-codex-unattended-launch-design §3.2/§3.3) ──

describe('blocked-launch detection helpers', () => {
  test('probeSchedule: PROBE_COUNT probes evenly spread over the window', () => {
    expect(probeSchedule()).toEqual([0, 15000, 30000]);
    expect(probeSchedule(30)).toEqual([0, 15, 30]);
    expect(probeSchedule(100, 1)).toEqual([0]);
    expect(probeSchedule(0)).toEqual([0, 0, 0]);
  });

  test('classifyObservation: hook evidence blocks, null clears, absent stays unknown (never guessed)', () => {
    expect(classifyObservation({ agentWait: { kind: 'hook', prompt: 'Hooks need review: 1 hook wants to run' } })).toMatchObject({
      verdict: 'blocked',
      kind: 'hook',
      waitSeen: true,
    });
    expect(classifyObservation({ agentWait: null })).toMatchObject({ verdict: 'clear', kind: null, waitSeen: false });
    expect(classifyObservation({})).toMatchObject({ verdict: 'unknown', absentField: true, waitSeen: false });
    expect(classifyObservation(null)).toMatchObject({ verdict: 'unknown', absentField: true });
    expect(
      classifyObservation({ agentWait: { kind: 'prompt-text', prompt: 'Hooks need review before Codex runs project hooks' } }).verdict,
    ).toBe('blocked');
    expect(classifyObservation({ agentWait: { kind: 'prompt-text', prompt: 'Continue with the plan?' } })).toMatchObject({
      verdict: 'unknown',
      kind: 'prompt-text',
      waitSeen: true,
    });
    expect(classifyObservation({ agentWait: { kind: 'title', prompt: 'Waiting for approval' } })).toMatchObject({
      verdict: 'unknown',
      waitSeen: true,
    });
  });

  test('classifyWorkerShowOutput: nested result.observation tolerated; unusable output degrades to unknown without a wait', () => {
    expect(classifyWorkerShowOutput('{"result":{"observation":{"agentWait":{"kind":"hook","prompt":"Hooks need review"}}}}').verdict).toBe(
      'blocked',
    );
    expect(classifyWorkerShowOutput('{"ok":true}')).toMatchObject({ verdict: 'unknown', absentField: true, waitSeen: false });
    expect(classifyWorkerShowOutput('not json')).toMatchObject({ verdict: 'unknown', waitSeen: false });
  });

  test('computeHooksHash: entry-order independent; content and graft changes re-hash; deterministic on empty inputs', () => {
    const hooksA = '{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status"}],"Stop":[{"type":"command","command":"stop-hook"}]}}';
    const reordered =
      '{"hooks":{"Stop":[{"type":"command","command":"stop-hook"}],"SessionStart":[{"type":"command","command":"orca agent status"}]}}';
    const graft = [{ name: 'h1.sh', size: 12 }];
    const hash = computeHooksHash(hooksA, graft);
    expect(hash).toBe(computeHooksHash(reordered, graft));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(computeHooksHash('{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status --wide"}]}}', graft));
    expect(hash).not.toBe(computeHooksHash(hooksA, [{ name: 'h1.sh', size: 13 }]));
    expect(hash).not.toBe(computeHooksHash(hooksA, null));
    expect(computeHooksHash(null, null)).toBe(computeHooksHash('', []));
  });

  test('lastTrustedHooksHash: skips blocked and old-format lines, returns the last trusted hash, null without one', () => {
    const lines = [
      JSON.stringify({ blocked: false, hooksHash: 'h0' }),
      JSON.stringify({ blocked: true, hooksHash: 'h1' }),
      JSON.stringify({ agent: 'old-format' }),
      JSON.stringify({ blocked: false, hooksHash: 'h2' }),
    ];
    expect(lastTrustedHooksHash(lines)).toBe('h2');
    expect(lastTrustedHooksHash([lines[0], lines[1]])).toBe('h0');
    expect(lastTrustedHooksHash([JSON.stringify({ blocked: true, hooksHash: 'h1' })])).toBeNull();
    expect(lastTrustedHooksHash([])).toBeNull();
    expect(lastTrustedHooksHash(['garbage'])).toBeNull();
  });
});

// The fakes are POSIX shell scripts (and PATH is colon-separated), so the CLI blocks cannot run on Windows;
// the wrapper itself spawns argv arrays and is exercised on Windows by the pure-function tests above.
const describePosix = process.platform === 'win32' ? describe.skip : describe;

// ── shared CLI harness: sandbox + fake orca with an `orchestration worker-show` branch ──

const script = join(import.meta.dir, '..', '..', 'scripts', 'orca-dispatch.ts');

const LAUNCH_JSON = '{"ok":true,"result":{"operationId":"op-1"}}';
// Parked on the Codex "Hooks need review" dialog: evidence kind hook.
const PARKED_HOOK =
  '{"ok":true,"observation":{"agentWait":{"kind":"hook","prompt":"Hooks need review: 1 hook wants to run before Codex starts"}}}';

interface SandboxOptions {
  /** stdout the fake orca prints for `orchestration worker-show` calls (default: a body without observation). */
  workerShowJson?: string;
  /** extra shell the fake orca runs for launch/worktree/worker-start calls (default: print the launch JSON). */
  launchBody?: string;
  /** written to <sandbox>/codex-home/hooks.json (the CODEX_HOME the wrapper reads for §3.3). */
  hooksJson?: string;
}

function sandbox(opts: SandboxOptions = {}) {
  const root = mkdtempSync(join(tmpdir(), 'orca-dispatch-'));
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(root, 'agents'));
  mkdirSync(join(root, 'docs'));
  mkdirSync(join(root, 'codex-home'));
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
  if (opts.hooksJson !== undefined) writeFileSync(join(root, 'codex-home', 'hooks.json'), opts.hooksJson);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const argvLog = join(root, 'orca-argv.txt');
  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  fake('agy', `printf '%s\\n' 'Fetching available models...' 'gemini-4-hydrogen-high\tH' 'gemini-4-hydrogen-low\tL'`);
  fake('codex', `printf '%s' '${JSON.stringify(CODEX_JSON)}'`);
  const show = opts.workerShowJson ?? '{"ok":true}';
  const launch = opts.launchBody ?? `printf '%s' '${LAUNCH_JSON}'`;
  // Launch/worktree calls log argv and answer the launch; worker-show probes answer the probe.
  fake(
    'orca',
    [
      `case "$1 $2" in`,
      `  "orchestration worker-show") printf '%s' '${show}' ;;`,
      `  *) printf '%s\\n' "$@" > '${argvLog}'; ${launch} ;;`,
      'esac',
    ].join('\n'),
  );
  return { root, bin, argvLog, codexHome: join(root, 'codex-home') };
}

function evidence(root: string): Array<Record<string, unknown>> {
  return readFileSync(join(root, '.pipeline-state', 'orca-dispatch.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

function runIn(s: { root: string; bin: string; codexHome: string }, args: string[]) {
  const r = Bun.spawnSync(['bun', join(s.root, 'scripts', 'orca-dispatch.ts'), ...args], {
    cwd: s.root,
    env: {
      ...process.env,
      PATH: `${s.bin}:${process.env.PATH ?? ''}`,
      ORCA_BIN: join(s.bin, 'orca'),
      ORCA_DISPATCH_PROBE_SPREAD_MS: '30',
      CODEX_HOME: s.codexHome,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

function run(args: string[], opts: SandboxOptions = {}) {
  const s = sandbox(opts);
  return { s, ...runIn(s, args) };
}

describePosix('orca-dispatch CLI end to end (fake agy, codex and orca on PATH)', () => {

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

describePosix('blocked-launch detection CLI (design 2026-12-04-orca-codex-unattended-launch-design §3.2/§3.3)', () => {
  const TIMEOUT_LAUNCH = `printf '%s' '{"ok":true,"result":{"operationId":"op-1"}}'; sleep 2`;

  test('parked hook evidence exits 3 with dispatch id, parked prompt and the one-time fix; evidence records blocked', () => {
    const r = run(['hi', '--platform', 'codex', '--', 'x'], { workerShowJson: PARKED_HOOK });
    expect(r.code).toBe(3);
    expect(r.err).toContain('BLOCKED_NEEDS_HUMAN');
    expect(r.err).toContain('op-1');
    expect(r.err).toContain('Hooks need review: 1 hook wants to run before Codex starts');
    expect(r.err).toContain('Codex tab');
    expect(r.err).toContain('orca agent hooks status');
    const line = evidence(r.s.root)[0];
    expect(line).toMatchObject({ blocked: true, evidenceKind: 'hook', operationId: 'op-1' });
    expect(line.hooksHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test('prompt-text evidence naming the hooks dialog blocks; agentWait null proceeds with blocked false', () => {
    const parked = run(['hi', '--platform', 'codex', '--', 'x'], {
      workerShowJson: '{"ok":true,"observation":{"agentWait":{"kind":"prompt-text","prompt":"Codex says: Hooks need review — approve to run project hooks"}}}',
    });
    expect(parked.code).toBe(3);
    expect(evidence(parked.s.root)[0]).toMatchObject({ blocked: true, evidenceKind: 'prompt-text' });
    const clear = run(['hi', '--platform', 'codex', '--', 'x'], {
      workerShowJson: '{"ok":true,"observation":{"agentWait":null}}',
    });
    expect(clear.code).toBe(0);
    expect(evidence(clear.s.root)[0]).toMatchObject({ blocked: false, evidenceKind: null });
  });

  test('absent agentWait field (older host) keeps the old behavior: blocked unknown, never guessed', () => {
    const r = run(['hi', '--platform', 'codex', '--', 'x'], {
      workerShowJson: '{"ok":true,"observation":{"status":"running"}}',
    });
    expect(r.code).toBe(0);
    expect(r.err).not.toContain('unrecognized');
    expect(evidence(r.s.root)[0]).toMatchObject({ blocked: 'unknown', evidenceKind: null });
  });

  test('an unrecognized agentWait shape warns loudly with the quoted evidence but keeps the launch verdict', () => {
    const r = run(['hi', '--platform', 'codex', '--', 'x'], {
      workerShowJson: '{"ok":true,"observation":{"agentWait":{"kind":"title","prompt":"Waiting for approval"}}}',
    });
    expect(r.code).toBe(0);
    expect(r.err).toContain('unrecognized');
    expect(r.err).toContain('Waiting for approval');
    expect(evidence(r.s.root)[0]).toMatchObject({ blocked: 'unknown', evidenceKind: 'title' });
  });

  test('a launch timeout against a parked stub reclassifies to BLOCKED_NEEDS_HUMAN; a hung launch still fails as before', () => {
    const parked = run(['hi', '--platform', 'codex', '--launch-timeout-ms', '500', '--', 'x'], {
      workerShowJson: PARKED_HOOK,
      launchBody: TIMEOUT_LAUNCH,
    });
    expect(parked.code).toBe(3);
    expect(parked.err).toContain('BLOCKED_NEEDS_HUMAN');
    expect(evidence(parked.s.root)[0]).toMatchObject({ blocked: true, evidenceKind: 'hook' });
    const hung = run(['hi', '--platform', 'codex', '--launch-timeout-ms', '500', '--', 'x'], { launchBody: TIMEOUT_LAUNCH });
    expect(hung.code).toBe(1);
    expect(hung.err).toContain('[FAIL]');
    expect(evidence(hung.s.root)[0].blocked).toBe('unknown');
  });

  test('an invalid --launch-timeout-ms is a usage error (exit 2)', () => {
    expect(run(['hi', '--platform', 'codex', '--launch-timeout-ms', '0', '--', 'x']).code).toBe(2);
  });

  test('hooks re-arm warning: same hash silent; changed after an unblocked launch warns; hooksHash recorded per line', () => {
    const hooksA = '{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status"}]}}';
    const hooksB = '{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status --wide"}]}}';
    const s = sandbox({ hooksJson: hooksA });

    const first = runIn(s, ['hi', '--platform', 'codex', '--', 'x']); // no baseline yet: silent
    expect(first.code).toBe(0);
    expect(first.out).not.toContain('Codex hooks changed');

    const second = runIn(s, ['hi', '--platform', 'codex', '--', 'x']); // unchanged hash: silent
    expect(second.code).toBe(0);
    expect(second.out).not.toContain('Codex hooks changed');

    writeFileSync(join(s.codexHome, 'hooks.json'), hooksB);
    const third = runIn(s, ['hi', '--platform', 'codex', '--', 'x']); // changed after unblocked: warn
    expect(third.code).toBe(0);
    expect(third.out).toContain('Codex hooks changed since the last trusted launch');

    const lines = evidence(s.root);
    expect(lines).toHaveLength(3);
    expect(lines[2].hooksHash).not.toBe(lines[1].hooksHash);
    expect(lines.every((l) => typeof l.hooksHash === 'string' && /^[0-9a-f]{64}$/.test(l.hooksHash as string))).toBe(true);
  });

  test('hooks changed after a BLOCKED launch are expected: no warning', () => {
    const s = sandbox({
      hooksJson: '{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status"}]}}',
      workerShowJson: PARKED_HOOK,
    });
    const first = runIn(s, ['hi', '--platform', 'codex', '--', 'x']);
    expect(first.code).toBe(3);
    writeFileSync(
      join(s.codexHome, 'hooks.json'),
      '{"hooks":{"SessionStart":[{"type":"command","command":"orca agent status --wide"}]}}',
    );
    const second = runIn(s, ['hi', '--platform', 'codex', '--', 'x']);
    expect(second.code).toBe(3);
    expect(second.out).not.toContain('Codex hooks changed');
    expect(evidence(s.root)[1].blocked).toBe(true);
  });
});
