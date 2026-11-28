/**
 * Negative control for the V11 config gate in the upgrade-project EXTERNAL
 * DEPS pass (T-20261129-001 — design
 * docs/designs/2026-11-28-external-llm-config-design.md §8 negative control +
 * acceptance criterion 3):
 *
 *   - fixture project whose humanize dep declares config.mode "required",
 *     config file ABSENT → the pass FAILs the dep: pin HELD, remediation
 *     message recorded, compatibility_test NOT run (the gate bites);
 *   - same fixture WITH the config file present → NO config-gate failure
 *     (the dep proceeds to the per-dependency upstream check — offline here,
 *     so it holds for the UNRELATED offline reason; the distinguishing proof
 *     is the absence of the V11 hold message and the presence of the
 *     gitignore coverage for the config path).
 *
 * Engine run as a subprocess (`upgrade-project.ts --external-deps-only --yes`)
 * against a temp project — the upgrade-overwrite-protection pattern (same
 * harness family as external-deps-reconcile-adoption.test.ts). Fully offline:
 * the V11 gate runs BEFORE the per-dependency upstream check, so the hold
 * verdict never depends on network state.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const upgradeScript = join(workspaceRoot, 'scripts', 'upgrade-project.ts');

const CONFIG_PATH = 'external-config/humanize.env';
const CANARY = 'sk-canary-DO-NOT-EMIT-negative-control';

const dirs: string[] = [];

function fixtureProject(withConfig: boolean): string {
  const tmp = mkdtempSync(join(tmpdir(), 'external-deps-v11-gate-'));
  dirs.push(tmp);
  assertCallerEnvSafeForGitFixtures(tmp);
  spawnSync('git', ['init', '-q'], { cwd: tmp, env: gitCleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  assertFixtureGitIdentity(tmp);
  mkdirSync(join(tmp, 'docs'), { recursive: true });
  writeFileSync(join(tmp, 'template-version.txt'), 'variant=co-deck\nversion=0.0.0\ncountry=none\n');
  writeFileSync(join(tmp, 'variant.json'), JSON.stringify({ name: 'co-deck', version: '0.0.0' }));
  // Project manifest declares the config on its OWN humanize entry (project
  // declarations are project facts — independent of the seed, which declares
  // nothing per OQ1/dormancy).
  writeFileSync(
    join(tmp, 'external-deps.json'),
    JSON.stringify({
      schema_version: 2,
      dependencies: [
        {
          id: 'humanize',
          repo: 'https://github.com/5throck/Humanize',
          pin: 'v1.0.2',
          commit: '051fa7a5944bd328c3853aec02e598237dd459a3',
          install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
          install_dir: 'external/humanize',
          consumer: 'negative-control fixture',
          compatibility_test: 'bun scripts/co-deck/humanize-adapter.ts selftest',
          propagation: 'never',
          license: 'MIT',
          usage: 'as-is',
          adapter: 'scripts/co-deck/humanize-adapter.ts',
          config: {
            path: CONFIG_PATH,
            requires: ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL'],
            mode: 'required',
            materialize: 'clone-env',
          },
        },
      ],
    }),
  );
  if (withConfig) {
    mkdirSync(join(tmp, 'external-config'), { recursive: true });
    writeFileSync(join(tmp, CONFIG_PATH), `LLM_PROVIDER=zai\nLLM_API_KEY=${CANARY}\nLLM_MODEL=gpt-5.2\n`);
  }
  return tmp;
}

function runPass(projectDir: string): { status: number; out: string } {
  const r = spawnSync(process.execPath, [upgradeScript, projectDir, '--external-deps-only', '--yes'], {
    encoding: 'utf8',
    cwd: workspaceRoot,
    env: gitCleanEnv(),
    timeout: 180_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function manifestPin(projectDir: string): string {
  const doc = JSON.parse(readFileSync(join(projectDir, 'external-deps.json'), 'utf8')) as {
    dependencies: Array<Record<string, unknown>>;
  };
  return doc.dependencies[0].pin as string;
}

describe('upgrade-project EXTERNAL DEPS pass — V11 config gate (negative control, criterion 3)', () => {
  test('required config ABSENT → dep FAILs: pin HELD, selftest NOT run, remediation recorded', () => {
    const tmp = fixtureProject(false);
    const run = runPass(tmp);
    // The V11 hold message names the config path and the .env.sample remediation.
    expect(run.out).toContain('external-config/humanize.env');
    expect(run.out).toContain('external/humanize/.env.sample');
    expect(run.out).toContain('compatibility test not run (V11)');
    expect(run.out).toContain('pin v1.0.2 HELD');
    // The selftest was NOT run — no compatibility-test pass/fail row for the dep.
    expect(run.out).not.toContain('compatibility test passed');
    expect(run.out).not.toContain('seed pin v1.0.2 REJECTED');
    // The pin is untouched (no fetch, no manifest rewrite).
    expect(manifestPin(tmp)).toBe('v1.0.2');
    // D2 still ran (step 3 precedes the loop): the config path is gitignored.
    const gi = readFileSync(join(tmp, '.gitignore'), 'utf8');
    expect(gi).toContain('external/humanize/');
    expect(gi).toContain(`${CONFIG_PATH}`);
  });

  test('required config PRESENT → no V11 hold; the dep proceeds past the gate', () => {
    const tmp = fixtureProject(true);
    const run = runPass(tmp);
    // The gate passed with the INFO row (the canary VALUE never echoed —
    // asserted below; the INFO wording itself mentions only key presence).
    expect(run.out).toContain('INFO   humanize: LLM config present at external-config/humanize.env');
    // The gate did NOT bite — no remediation message, no config-gate hold.
    expect(run.out).not.toContain('compatibility test not run (V11)');
    expect(run.out).not.toContain('failed the V11 presence gate');
    expect(run.out).not.toContain('.env.sample');
    // The dep produced its per-dependency upstream-arm verdict (network state
    // dependent: current-pin hold, offline failure, or a compat-gated move —
    // any of which proves the pass REACHED it past the config gate).
    expect(
      /pin v1\.0\.2 is current|upstream tag check FAILED|compatibility test/i.test(run.out),
      `expected the dep to reach its upstream arm; output:\n${run.out}`,
    ).toBe(true);
    // The canary NEVER reaches pass output.
    expect(run.out).not.toContain(CANARY);
  });

  test('idempotent: the absent-config fixture re-run holds again with the same verdict', () => {
    const tmp = fixtureProject(false);
    const first = runPass(tmp);
    const manifestBefore = readFileSync(join(tmp, 'external-deps.json'), 'utf8');
    const second = runPass(tmp);
    expect(second.out).toContain('compatibility test not run (V11)');
    expect(readFileSync(join(tmp, 'external-deps.json'), 'utf8')).toBe(manifestBefore);
    expect(first.status).toBeDefined();
  });
});

import { afterAll } from 'bun:test';
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
