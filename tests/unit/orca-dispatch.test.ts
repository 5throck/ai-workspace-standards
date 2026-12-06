/**
 * @version 2.0.0
 * Pins for scripts/lib/orca-dispatch-lib.ts and the scripts/orca-dispatch.ts CLI
 * (designs 2026-12-04-orca-tier-model-dispatch-design and
 * 2026-12-07-orca-multi-tool-tier-routing-design; ADR-0114): tier→model resolution
 * against the route's catalog at dispatch time, floor-preserving fallback, route
 * selection/fallback, unpinnable refusal + opt-in, the dsh chat-surface rule, and
 * the exact argv + evidence line handed to / written for Orca.
 *
 * 2.0.0 (2026-12-07): route-era CLI pins — §16.1 items 13-22. The fake `orca`
 * gains an `agent models --agent <id> --json` branch serving per-agent catalogs;
 * the fixture schema carries the 9-platform vocabulary and the real `orca_routes`
 * block.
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
  parseOrcaModels,
  probeSchedule,
  registryModels,
  type Tier,
} from '../../scripts/lib/orca-dispatch-lib.ts';

const CLAUDE_REGISTRY: Record<Tier, string> = {
  high: 'claude-opus-5-5',
  medium: 'claude-sonnet-5-5',
  low: 'claude-haiku-5-5',
};
const CODEX_REGISTRY: Record<Tier, string> = { high: 'gpt-6.2-sol', medium: 'gpt-6.1-terra', low: 'gpt-6-luna' };
const AGY_REGISTRY: Record<Tier, string> = {
  high: 'gemini-4-carbon',
  medium: 'gemini-4-hydrogen',
  low: 'gemini-3.8-flash',
};
const ZAI_REGISTRY: Record<Tier, string> = { high: 'glm-5.4', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' };
const DEEPSEEK_REGISTRY: Record<Tier, string> = {
  high: 'deepseek-v4-pro',
  medium: 'deepseek-flash',
  low: 'deepseek-flash',
};

// ── catalog fixtures (shapes copied from live `orca agent models --json`) ────

const EFFORTS = (...values: string[]) => values.map((value) => ({ value, label: value }));

const CLAUDE_CATALOG = {
  ok: true,
  result: {
    agent: 'claude',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      { id: 'claude-opus-5-5', efforts: EFFORTS('low', 'medium', 'high', 'xhigh', 'max') },
      { id: 'claude-sonnet-5-5', efforts: EFFORTS('low', 'medium', 'high', 'xhigh', 'max') },
      { id: 'claude-haiku-5-5', efforts: EFFORTS('low', 'medium', 'high') },
    ],
  },
};

const CODEX_CATALOG = {
  ok: true,
  result: {
    agent: 'codex',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      { id: 'gpt-6.2-sol', efforts: EFFORTS('low', 'medium', 'high', 'xhigh') },
      { id: 'gpt-6.1-terra', efforts: EFFORTS('low', 'medium', 'high') },
      { id: 'gpt-6-luna', efforts: EFFORTS('low', 'medium') },
    ],
  },
};

// This account lists only the Hydrogen family (the reproduced §6 state).
const ANTIGRAVITY_CATALOG = {
  ok: true,
  result: {
    agent: 'antigravity',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [{ id: 'gemini-4-hydrogen', defaultEffort: 'high', efforts: EFFORTS('low', 'medium', 'high', 'xhigh') }],
  },
};

const OPENCODE_CATALOG = {
  ok: true,
  result: {
    agent: 'opencode',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      { id: 'zai-coding-plan/glm-5.4', efforts: EFFORTS('low', 'high', 'max', 'default') },
      { id: 'zai-coding-plan/glm-5.3-flash', efforts: EFFORTS('low', 'high', 'max', 'default') },
      { id: 'opencode/deepseek-v4-pro', efforts: EFFORTS('high', 'max', 'default') },
      { id: 'opencode/deepseek-v4.1-flash', efforts: EFFORTS('low', 'high', 'max', 'default') },
    ],
  },
};

const dshModel = (provider: string, id: string) => ({
  id: JSON.stringify([provider, id]),
  efforts: EFFORTS('off', 'low', 'high', 'max'),
});
const DSH_CATALOG = {
  ok: true,
  result: {
    agent: 'dsh',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      dshModel('deepseek-official', 'deepseek-v4-flash'),
      dshModel('deepseek-official', 'deepseek-flash'),
      dshModel('deepseek-official', 'deepseek-v4-pro'),
      dshModel('deepseek-account', 'deepseek-flash'),
      dshModel('deepseek-account', 'deepseek-v4-pro'),
    ],
  },
};

/** dsh down for this account: neither the V4.1 Flash id nor the tier-above Pro id. */
const DSH_CATALOG_NO_FLASH = {
  ok: true,
  result: {
    agent: 'dsh',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [dshModel('deepseek-official', 'deepseek-v4-flash')],
  },
};

/** dsh as a harness whose catalog reports no effort levels at all (QA M2). */
const DSH_CATALOG_NO_EFFORTS = {
  ok: true,
  result: {
    agent: 'dsh',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      { id: JSON.stringify(['deepseek-official', 'deepseek-v4-pro']) },
      { id: JSON.stringify(['deepseek-official', 'deepseek-flash']) },
    ],
  },
};

/** An agent whose catalog Orca refuses to enumerate (QA L7). */
const CATALOG_UNAVAILABLE = {
  ok: false,
  error: { code: 'model_catalog_unavailable', message: 'No model catalog for agent zcode.' },
};

const ORCA_ROUTES = {
  platforms: {
    claude: [{ route: 'claude', agent: 'claude', pinnable: true, model_form: 'registry-id' }],
    gemini: [],
    antigravity: [{ route: 'antigravity', agent: 'antigravity', pinnable: true, model_form: 'registry-id' }],
    'gemini-cli': [],
    codex: [{ route: 'codex', agent: 'codex', pinnable: true, model_form: 'registry-id' }],
    deepseek: [
      {
        route: 'dsh',
        agent: 'dsh',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'deepseek-official',
        effort_surface: 'chat',
        effort_policy: 'tier',
      },
      {
        route: 'dsh-account',
        agent: 'dsh',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'deepseek-account',
        effort_surface: 'chat',
        effort_policy: 'tier',
      },
      {
        route: 'opencode-deepseek',
        agent: 'opencode',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'opencode',
        effort_policy: 'tier',
        model_aliases: { 'deepseek-flash': 'deepseek-v4.1-flash' },
      },
    ],
    hermes: [
      {
        route: 'hermes',
        agent: 'hermes',
        pinnable: false,
        evidence:
          'orca agent models --agent hermes --json → capability_unsupported (2026-12-07): Agent hermes does not support --model at launch.',
      },
    ],
    zai: [
      {
        route: 'opencode-zai',
        agent: 'opencode',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'zai-coding-plan',
        effort_policy: 'fixed:high',
      },
      {
        route: 'zcode',
        agent: 'zcode',
        pinnable: false,
        effort_policy: 'tier',
        evidence:
          'orca agent models --agent zcode --json → capability_unsupported (2026-12-07): Agent zcode does not support --model at launch.',
      },
    ],
    zcode: [
      {
        route: 'zcode',
        agent: 'zcode',
        pinnable: false,
        evidence: 'same harness as zai.zcode; models.zcode mirrors models.zai (2026-10-31 registry vocabulary design §R2.4)',
      },
    ],
  },
};

const SCHEMA = {
  models: {
    claude: CLAUDE_REGISTRY,
    gemini: { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
    antigravity: AGY_REGISTRY,
    'gemini-cli': { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
    codex: CODEX_REGISTRY,
    deepseek: DEEPSEEK_REGISTRY,
    hermes: CLAUDE_REGISTRY,
    zai: ZAI_REGISTRY,
    zcode: ZAI_REGISTRY,
  },
  orca_routes: ORCA_ROUTES,
};

const DEFAULT_CATALOGS: Record<string, unknown> = {
  claude: CLAUDE_CATALOG,
  codex: CODEX_CATALOG,
  antigravity: ANTIGRAVITY_CATALOG,
  opencode: OPENCODE_CATALOG,
  dsh: DSH_CATALOG,
};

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

  test('the route-era catalog normalizes dsh array-form ids before resolution', () => {
    const parsed = parseOrcaModels(DSH_CATALOG);
    expect(parsed.ok).toBe(true);
    expect(parsed.catalog?.models.has('deepseek-official/deepseek-v4-pro')).toBe(true);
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

  test('an unpinned launch carries neither --model nor --effort (design §7)', () => {
    const argv = buildOrcaArgs({ ...base, mode: 'launch', model: undefined, effort: undefined });
    expect(argv).not.toContain('--model');
    expect(argv).not.toContain('--effort');
    expect(argv[argv.indexOf('--agent') + 1]).toBe('codex');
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

// ── shared CLI harness: sandbox + fake orca with catalog / worker-show / launch branches ──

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
  /** per-agent catalog payloads served by `orca agent models --agent <id>` (default: DEFAULT_CATALOGS). */
  catalogs?: Record<string, unknown>;
  /** schema override (e.g. a pre-routes workspace for the §17.2 legacy path). */
  schema?: unknown;
}

function sandbox(opts: SandboxOptions = {}) {
  const root = mkdtempSync(join(tmpdir(), 'orca-dispatch-'));
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(root, 'agents'));
  mkdirSync(join(root, 'docs'));
  mkdirSync(join(root, 'codex-home'));
  const catalogsDir = join(root, 'catalogs');
  mkdirSync(catalogsDir);
  for (const [agent, payload] of Object.entries(opts.catalogs ?? DEFAULT_CATALOGS)) {
    writeFileSync(join(catalogsDir, `${agent}.json`), JSON.stringify(payload));
  }
  const real = join(import.meta.dir, '..', '..', 'scripts');
  writeFileSync(join(root, 'scripts', 'orca-dispatch.ts'), readFileSync(script, 'utf8'));
  writeFileSync(join(root, 'scripts', 'lib', 'orca-dispatch-lib.ts'), readFileSync(join(real, 'lib', 'orca-dispatch-lib.ts'), 'utf8'));
  writeFileSync(join(root, 'docs', 'workspace-schema.json'), JSON.stringify(opts.schema ?? SCHEMA));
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
  const show = opts.workerShowJson ?? '{"ok":true}';
  const launch = opts.launchBody ?? `printf '%s' '${LAUNCH_JSON}'`;
  // Catalog branch answers `agent models --agent <id> --json` from <catalogsDir>;
  // a missing file is Orca's invalid_argument shape. Everything else logs argv and
  // answers the launch; worker-show probes answer the probe.
  fake(
    'orca',
    [
      'if [ "$1" = "agent" ] && [ "$2" = "models" ]; then',
      `  f='${catalogsDir}/'"$4"'.json'`,
      '  if [ -f "$f" ]; then cat "$f"; exit 0; fi',
      `  printf '{"ok":false,"error":{"code":"invalid_argument","message":"Unknown TUI agent \\"%s\\""}}' "$4"; exit 1`,
      'fi',
      'case "$1 $2" in',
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

/** argv of the launch call as a flat array. */
function argvOf(s: { argvLog: string }): string[] {
  return readFileSync(s.argvLog, 'utf8').trim().split('\n');
}

function valueOf(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i === -1 ? undefined : argv[i + 1];
}

describePosix('orca-dispatch CLI end to end (fake orca, per-agent catalogs)', () => {
  test('1. claude high: route claude, registry id verbatim, real catalog probed (no unchecked path)', () => {
    const r = run(['hi', '--platform', 'claude', '--', 'review the diff']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('route claude (agent claude)');
    expect(r.out).toContain('model claude-opus-5-5 effort high (registry');
    const argv = argvOf(r.s);
    expect(valueOf(argv, '--model')).toBe('claude-opus-5-5');
    expect(valueOf(argv, '--effort')).toBe('high');
    expect(valueOf(argv, '--agent')).toBe('claude');
    expect(argv).not.toContain('unchecked');
  });

  test('2. codex high: registry model + tier effort + evidence line', () => {
    const r = run(['hi', '--platform', 'codex', '--', 'x']);
    expect(r.code).toBe(0);
    const argv = argvOf(r.s);
    expect(valueOf(argv, '--model')).toBe('gpt-6.2-sol');
    expect(valueOf(argv, '--effort')).toBe('high');
    expect(evidence(r.s.root)[0]).toMatchObject({
      agent: 'hi',
      tier: 'high',
      platform: 'codex',
      route: 'codex',
      agentId: 'codex',
      pinnable: true,
      requestedModel: 'gpt-6.2-sol',
      model: 'gpt-6.2-sol',
      effortRequested: 'high',
      effort: 'high',
      effortPolicy: 'tier',
      effortSubstituted: false,
      source: 'registry',
      operationId: 'op-1',
    });
  });

  test('3. antigravity: low falls up to the only listed model; high is refused with the §6 message', () => {
    const low = run(['lo', '--platform', 'antigravity', '--', 'x']);
    expect(low.code).toBe(0);
    expect(low.out).toContain('model gemini-4-hydrogen effort low (fallback-higher');

    const high = run(['hi', '--platform', 'antigravity', '--', 'x']);
    expect(high.code).toBe(2);
    expect(high.err).toContain('[REFUSED] hi (tier high, antigravity via route antigravity)');
    expect(high.err).toContain('gemini-4-carbon is not in this account');
    expect(high.err).toContain('orca agent models --agent antigravity --json');
    expect(high.err).toContain('gemini-4-hydrogen (efforts: low, medium, high, xhigh; default high)');
    expect(high.err).toContain('no effort level substitutes for a missing model');
    expect(high.err).toContain('--allow-lower');
  });

  test('4. antigravity --allow-lower: hydrogen at the tier effort, recorded degraded', () => {
    const r = run(['hi', '--platform', 'antigravity', '--allow-lower', '--', 'x']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('model gemini-4-hydrogen effort high (degraded');
    expect(evidence(r.s.root)[0]).toMatchObject({ source: 'degraded', model: 'gemini-4-hydrogen', effort: 'high' });
  });

  test('5. zai: default route opencode-zai; high → glm-5.4, medium/low → glm-5.3-flash at fixed effort high', () => {
    const high = run(['hi', '--platform', 'zai', '--', 'x']);
    expect(high.code).toBe(0);
    expect(high.out).toContain('route opencode-zai (agent opencode) model zai-coding-plan/glm-5.4 effort high');
    expect(evidence(high.s.root)[0]).toMatchObject({
      route: 'opencode-zai',
      agentId: 'opencode',
      provider: 'zai-coding-plan',
      effortPolicy: 'fixed:high',
      effortSubstituted: false,
    });

    const medium = run(['mid', '--platform', 'zai', '--', 'x']);
    expect(medium.code).toBe(0);
    expect(medium.out).toContain('model zai-coding-plan/glm-5.3-flash effort high');
    expect(evidence(medium.s.root)[0]).toMatchObject({
      requestedModel: 'glm-5.3-flash',
      model: 'zai-coding-plan/glm-5.3-flash',
      effortRequested: 'medium',
      effort: 'high',
      effortPolicy: 'fixed:high',
      effortSubstituted: true,
    });

    const low = run(['lo', '--platform', 'zai', '--', 'x']);
    expect(evidence(low.s.root)[0]).toMatchObject({ effortRequested: 'low', effort: 'high', effortSubstituted: true });
  });

  test('6/7. zai --route zcode: refused by default; --allow-unpinned launches without --model/--effort', () => {
    const refused = run(['hi', '--platform', 'zai', '--route', 'zcode', '--', 'x']);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain('[REFUSED] hi (tier high, zai via route zcode)');
    expect(refused.err).toContain('capability_unsupported');
    expect(refused.err).toContain('Agent zcode does not support --model at launch.');
    expect(refused.err).toContain('The tier would use glm-5.4');
    expect(refused.err).toContain('--route opencode-zai to pin zai-coding-plan/glm-5.4');
    expect(refused.err).toContain('--allow-unpinned');

    const allowed = run(['hi', '--platform', 'zai', '--route', 'zcode', '--allow-unpinned', '--', 'x']);
    expect(allowed.code).toBe(0);
    const argv = argvOf(allowed.s);
    expect(argv).not.toContain('--model');
    expect(argv).not.toContain('--effort');
    expect(valueOf(argv, '--agent')).toBe('zcode');
    expect(allowed.err).toContain('the tier is advisory for this launch');
    expect(evidence(allowed.s.root)[0]).toMatchObject({
      route: 'zcode',
      agentId: 'zcode',
      pinnable: false,
      requestedModel: 'glm-5.4',
      model: null,
      effort: null,
      source: 'unpinned',
    });
  });

  test('8. deepseek default: route dsh, provider-prefixed id, chat surface', () => {
    const r = run(['hi', '--platform', 'deepseek', '--', 'x']);
    expect(r.code).toBe(0);
    const argv = argvOf(r.s);
    expect(valueOf(argv, '--agent')).toBe('dsh');
    expect(valueOf(argv, '--model')).toBe('deepseek-official/deepseek-v4-pro');
    expect(valueOf(argv, '--effort')).toBe('high');
    expect(valueOf(argv, '--surface')).toBe('chat');
    expect(evidence(r.s.root)[0]).toMatchObject({
      route: 'dsh',
      provider: 'deepseek-official',
      model: 'deepseek-official/deepseek-v4-pro',
      surface: 'chat',
    });
  });

  test('9. deepseek --route opencode-deepseek: aliased flash id on a terminal surface', () => {
    const high = run(['hi', '--platform', 'deepseek', '--route', 'opencode-deepseek', '--', 'x']);
    expect(high.code).toBe(0);
    expect(valueOf(argvOf(high.s), '--model')).toBe('opencode/deepseek-v4-pro');
    expect(valueOf(argvOf(high.s), '--surface')).toBe('terminal');

    const medium = run(['mid', '--platform', 'deepseek', '--route', 'opencode-deepseek', '--', 'x']);
    expect(medium.code).toBe(0);
    expect(valueOf(argvOf(medium.s), '--model')).toBe('opencode/deepseek-v4.1-flash');
  });

  test('10/11. dsh refuses a terminal surface and worker mode (effort would be silently dropped)', () => {
    const terminal = run(['hi', '--platform', 'deepseek', '--surface', 'terminal', '--', 'x']);
    expect(terminal.code).toBe(2);
    expect(terminal.err).toContain('Orca applies --effort on dsh in Chat mode only');
    expect(terminal.err).toContain('silently drop effort high');
    expect(terminal.err).toContain('--surface chat');
    expect(terminal.err).toContain('--route opencode-deepseek');

    const worker = run(['hi', '--platform', 'deepseek', '--mode', 'worker', '--', 'x']);
    expect(worker.code).toBe(2);
    expect(worker.err).toContain('worker-start');
    expect(worker.err).toContain('--mode launch --surface chat');
  });

  test('12. gemini is a typed no-route refusal; an unknown platform stays a usage error', () => {
    const gemini = run(['hi', '--platform', 'gemini', '--', 'x']);
    expect(gemini.code).toBe(2);
    expect(gemini.err).toContain('no Orca route is defined for this platform');
    expect(gemini.err).toContain('--platform antigravity');
    expect(gemini.err).toContain('Unknown TUI agent "gemini"');

    const cli = run(['hi', '--platform', 'gemini-cli', '--', 'x']);
    expect(cli.code).toBe(2);
    expect(cli.err).toContain('--platform antigravity');

    const bogus = run(['hi', '--platform', 'bogus', '--', 'x']);
    expect(bogus.code).toBe(2);
    expect(bogus.err).toContain('--platform must be one of');
  });

  test('13. route fallback: dsh lacks the medium model, opencode-deepseek lists it', () => {
    const r = run(['mid', '--platform', 'deepseek', '--', 'x'], {
      catalogs: { ...DEFAULT_CATALOGS, dsh: DSH_CATALOG_NO_FLASH },
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('route opencode-deepseek (agent opencode) model opencode/deepseek-v4.1-flash');
    expect(r.out).toContain('route-fallback');
    // M1: the surface follows the route that actually launches — the fallback route
    // is a terminal route, so no chat surface may leak through from dsh.
    expect(valueOf(argvOf(r.s), '--surface')).toBe('terminal');
    const line = evidence(r.s.root)[0];
    expect(line).toMatchObject({
      route: 'opencode-deepseek',
      routeFrom: 'dsh',
      source: 'route-fallback',
      model: 'opencode/deepseek-v4.1-flash',
      effortRequested: 'medium',
      effort: 'high',
      effortSubstituted: true,
      surface: 'terminal',
    });
  });

  test('14. an explicit --route disables cross-route fallback', () => {
    const r = run(['mid', '--platform', 'deepseek', '--route', 'dsh', '--', 'x'], {
      catalogs: { ...DEFAULT_CATALOGS, dsh: DSH_CATALOG_NO_FLASH },
    });
    expect(r.code).toBe(2);
    expect(r.err).toContain('[REFUSED]');
    expect(r.err).toContain('deepseek-flash is not in this account');
    expect(r.err).toContain('--allow-lower');
  });

  test('15. hermes: refused by default naming the intended model; --allow-unpinned records unpinned', () => {
    const refused = run(['hi', '--platform', 'hermes', '--', 'x']);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain('[REFUSED] hi (tier high, hermes via route hermes)');
    expect(refused.err).toContain('The tier would use claude-opus-5-5');
    expect(refused.err).toContain('--allow-unpinned');

    const allowed = run(['hi', '--platform', 'hermes', '--allow-unpinned', '--', 'x']);
    expect(allowed.code).toBe(0);
    expect(argvOf(allowed.s)).not.toContain('--model');
    expect(evidence(allowed.s.root)[0]).toMatchObject({
      platform: 'hermes',
      pinnable: false,
      source: 'unpinned',
      requestedModel: 'claude-opus-5-5',
      model: null,
    });
  });

  test('16. zcode is a recognized platform (not a usage error) and refuses by default', () => {
    const r = run(['hi', '--platform', 'zcode', '--', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).not.toContain('--platform must be one of');
    expect(r.err).toContain('via route zcode');
    expect(r.err).toContain('--allow-unpinned');
  });

  test('17. --route and --agent are aliases: agreeing is one route, disagreeing is a usage error', () => {
    const agree = run(['hi', '--platform', 'deepseek', '--route', 'opencode-deepseek', '--agent', 'opencode-deepseek', '--', 'x']);
    expect(agree.code).toBe(0);
    expect(valueOf(argvOf(agree.s), '--model')).toBe('opencode/deepseek-v4-pro');

    const disagree = run(['hi', '--platform', 'deepseek', '--route', 'opencode-deepseek', '--agent', 'dsh', '--', 'x']);
    expect(disagree.code).toBe(2);
    expect(disagree.err).toContain('name different routes');

    const unknown = run(['hi', '--platform', 'deepseek', '--route', 'nope', '--', 'x']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('not a route of --platform deepseek');
  });

  test('18. the evidence line carries every §12 field; hooksHash stays 64 hex', () => {
    const r = run(['hi', '--platform', 'deepseek', '--', 'x']);
    expect(r.code).toBe(0);
    const line = evidence(r.s.root)[0];
    for (const key of [
      'at',
      'agent',
      'tier',
      'platform',
      'route',
      'agentId',
      'provider',
      'catalogSource',
      'catalogFetchedAt',
      'pinnable',
      'requestedModel',
      'model',
      'effortRequested',
      'effort',
      'effortPolicy',
      'effortSubstituted',
      'source',
      'reason',
      'routeFrom',
      'mode',
      'surface',
      'orcaExit',
      'operationId',
      'blocked',
      'evidenceKind',
      'hooksHash',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(line, key)).toBe(true);
    }
    expect(line.catalogSource).toBe('orca-agent-models');
    expect(line.catalogFetchedAt).toBe(1796578168941);
    expect(line.hooksHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test('19. a pre-routes schema keeps claude working and refuses zai with the upgrade hint', () => {
    const legacySchema = { models: SCHEMA.models };
    const claude = run(['hi', '--platform', 'claude', '--', 'x'], { schema: legacySchema });
    expect(claude.code).toBe(0);
    expect(claude.out).toContain('route claude (agent claude) model claude-opus-5-5');

    const zai = run(['hi', '--platform', 'zai', '--', 'x'], { schema: legacySchema });
    expect(zai.code).toBe(2);
    expect(zai.err).toContain('has no orca_routes block');
    expect(zai.err).toContain('upgrade-project.ts');
  });

  test('20. an agent without a tier is refused, never launched on a default', () => {
    const r = run(['none', '--platform', 'claude', '--', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('no usable tier');
  });

  test('21. --dry-run probes and prints argv but writes no evidence line', () => {
    const r = run(['mid', '--platform', 'claude', '--dry-run', '--', 'hello world']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('model claude-sonnet-5-5');
    expect(r.out).toContain('dry run: orca agent launch');
    expect(() => evidence(r.s.root)).toThrow();
  });

  test('22. a missing prompt and a bad --launch-timeout-ms stay usage errors', () => {
    expect(run(['hi', '--platform', 'claude']).code).toBe(2);
    expect(run(['hi', '--platform', 'codex', '--launch-timeout-ms', '0', '--', 'x']).code).toBe(2);
  });
});

describePosix('QA regressions (H2 / M1 / M2 / L1 / L2 / L3 / L7)', () => {
  // H2: Orca documents that `--surface chat` may fall back to a terminal when chat
  // support cannot be checked; the response carries outcome.kind / receipt.detail.
  const SURFACE_FALLBACK_LAUNCH = `printf '%s' '{"ok":true,"result":{"outcome":{"kind":"terminal"},"receipt":{"detail":"chat surface unavailable in this workspace; ran terminal"}}}'`;

  test('H2: a chat route that ran on terminal records effort null + surfaceFallback and exits 2', () => {
    const r = run(['hi', '--platform', 'deepseek', '--', 'x'], { launchBody: SURFACE_FALLBACK_LAUNCH });
    expect(r.code).toBe(2);
    expect(r.err).toContain('launched on the "terminal" surface, not chat');
    expect(r.err).toContain('dropped effort high');
    expect(r.err).toContain('launched but unverified');
    const line = evidence(r.s.root)[0];
    expect(line).toMatchObject({
      route: 'dsh',
      effortRequested: 'high',
      effort: null,
      effortSubstituted: false,
      surface: 'terminal',
      surfaceFallback: 'chat surface unavailable in this workspace; ran terminal',
    });
  });

  test('H2: the same launch on a chat surface keeps the effort and exits 0', () => {
    const r = run(['hi', '--platform', 'deepseek', '--', 'x'], {
      launchBody: `printf '%s' '{"ok":true,"result":{"outcome":{"kind":"chat"},"receipt":{"detail":"chat"}}}'`,
    });
    expect(r.code).toBe(0);
    expect(evidence(r.s.root)[0]).toMatchObject({ effort: 'high', surface: 'chat', surfaceFallback: null });
  });

  test('M2: a catalog with no effort list launches without --effort and says so in evidence', () => {
    const r = run(['hi', '--platform', 'deepseek', '--', 'x'], {
      catalogs: { ...DEFAULT_CATALOGS, dsh: DSH_CATALOG_NO_EFFORTS },
    });
    expect(r.code).toBe(0);
    const argv = argvOf(r.s);
    expect(valueOf(argv, '--model')).toBe('deepseek-official/deepseek-v4-pro');
    expect(argv).not.toContain('--effort');
    const line = evidence(r.s.root)[0];
    expect(line).toMatchObject({ effort: null, effortSubstituted: false, effortRequested: 'high' });
    expect(String(line.reason)).toContain('catalog reports no efforts for deepseek-official/deepseek-v4-pro');
  });

  test('L1: --surface is validated against terminal|chat (a capitalized value is a usage error)', () => {
    const r = run(['hi', '--platform', 'deepseek', '--surface', 'Chat', '--', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--surface must be terminal or chat');
  });

  test('L2: worker mode records surface null (worker-start takes no --surface)', () => {
    const r = run(['hi', '--platform', 'deepseek', '--route', 'opencode-deepseek', '--mode', 'worker', '--', 'x']);
    expect(r.code).toBe(0);
    expect(argvOf(r.s)).not.toContain('--surface');
    expect(evidence(r.s.root)[0]).toMatchObject({ mode: 'worker', surface: null });
  });

  test('L3: a pre-routes schema missing the platform row names upgrade-project', () => {
    const legacyModels = { ...SCHEMA.models } as Record<string, unknown>;
    delete legacyModels.deepseek;
    const r = run(['hi', '--platform', 'deepseek', '--', 'x'], { schema: { models: legacyModels } });
    expect(r.code).toBe(2);
    expect(r.err).toContain('no complete models.deepseek');
    expect(r.err).toContain('upgrade-project.ts');
  });

  test('L7: --allow-unpinned on a model_catalog_unavailable route prints Orca\'s exact message first', () => {
    const schema = {
      models: { ...SCHEMA.models, zcode: ZAI_REGISTRY },
      orca_routes: {
        platforms: {
          ...ORCA_ROUTES.platforms,
          zcode: [
            {
              route: 'zcode',
              agent: 'zcode',
              pinnable: false,
              evidence:
                'orca agent models --agent zcode --json → model_catalog_unavailable (2026-12-07): No model catalog for agent zcode.',
            },
          ],
        },
      },
    };
    const r = run(['hi', '--platform', 'zcode', '--allow-unpinned', '--', 'x'], {
      schema,
      catalogs: { ...DEFAULT_CATALOGS, zcode: CATALOG_UNAVAILABLE },
    });
    expect(r.code).toBe(0);
    expect(r.err).toContain('model_catalog_unavailable');
    expect(r.err).toContain('No model catalog for agent zcode.');
    expect(argvOf(r.s)).not.toContain('--model');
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
    expect(lines[2]!.hooksHash).not.toBe(lines[1]!.hooksHash);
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
    expect(evidence(s.root)[1]!.blocked).toBe(true);
  });
});
