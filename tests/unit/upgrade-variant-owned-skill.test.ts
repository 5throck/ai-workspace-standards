// upgrade-variant-owned-skill.test.ts — a skill the variant ships wins over the
// common copy of the same name (design
// docs/designs/2026-12-27-upgrade-variant-owned-skill-precedence-design.md).
// Uses the real co-work / common project-review pair: same version, different
// bytes. Engine runs execute at DESCRIBE scope (upgrade-template-advance pattern).

import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, test } from 'bun:test';

import { baselineKeyFor } from '../../scripts/lib/upgrade-policy.ts';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const upgradeScript = join(workspaceRoot, 'scripts', 'upgrade-project.ts');
const VARIANT = 'co-work';
const REL = 'skills/project-review/SKILL.md';
const common = readFileSync(join(workspaceRoot, 'templates', 'common', REL), 'utf8');
const owned = readFileSync(join(workspaceRoot, 'templates', VARIANT, REL), 'utf8');

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  spawnSync('git', ['-C', cwd, 'config', '--unset', 'core.hooksPath'], { env: gitCleanEnv(), stdio: 'ignore' });
  const r = spawnSync('git', ['-C', cwd, ...args], { env: gitCleanEnv(), stdio: 'ignore' });
  expect(r.status).toBe(0);
}

function commitAll(tmp: string, msg: string): void {
  const st = spawnSync('git', ['-C', tmp, 'status', '--porcelain'], { encoding: 'utf8', env: gitCleanEnv() });
  if (!(st.stdout ?? '').trim()) return;
  git(tmp, 'add', '-A');
  git(tmp, 'commit', '-q', '-m', msg);
}

function freshProject(): string {
  const tmp = mkdtempSync(join(tmpdir(), 'upgrade-variant-owned-'));
  tmpDirs.push(tmp);
  assertCallerEnvSafeForGitFixtures(tmp);
  spawnSync('git', ['init', '-q'], { cwd: tmp, env: gitCleanEnv(), stdio: 'ignore' });
  assertFixtureGitIdentity(tmp);
  git(tmp, 'config', 'user.email', 'test@example.com');
  git(tmp, 'config', 'user.name', 'Test');
  mkdirSync(join(tmp, '.claude'), { recursive: true });
  writeFileSync(join(tmp, '.claude', 'template-version.txt'), `variant=${VARIANT}\nversion=0.0.0\ncountry=none\n`);
  mkdirSync(join(tmp, 'scripts'), { recursive: true });
  writeFileSync(join(tmp, 'scripts', 'SCRIPTS.md'), readFileSync(join(workspaceRoot, 'scripts', 'SCRIPTS.md')));
  commitAll(tmp, 'seed');
  return tmp;
}

function runUpgrade(tmp: string): void {
  spawnSync('bun', [upgradeScript, tmp, '--variant', VARIANT, '--yes'], {
    encoding: 'utf-8',
    timeout: 300000,
    stdio: 'ignore',
  });
}

const skillOf = (tmp: string) => readFileSync(join(tmp, ...REL.split('/')), 'utf8');
const manifestOf = (tmp: string) => join(tmp, '.claude', 'last-upgrade-delivery.json');

describe('upgrade-project: a variant-owned skill wins over the common copy', () => {
  // The pair must stay distinct, or every scene below passes vacuously.
  test('the fixture pair differs', () => {
    expect(owned).not.toBe(common);
  });

  const base = freshProject();
  runUpgrade(base);
  const first = skillOf(base);
  commitAll(base, 'wave 1 delivery');

  // Upgrade a clone whose project copy is `text`, recorded as the delivered bytes.
  const upgradeFrom = (text: string): string => {
    const tmp = mkdtempSync(join(tmpdir(), 'upgrade-variant-owned-c-'));
    tmpDirs.push(tmp);
    cpSync(base, tmp, { recursive: true });
    writeFileSync(join(tmp, ...REL.split('/')), text);
    const manifest = JSON.parse(readFileSync(manifestOf(tmp), 'utf8'));
    manifest.baselines[REL] = { ...manifest.baselines[REL], hash: baselineKeyFor(REL, text) };
    writeFileSync(manifestOf(tmp), JSON.stringify(manifest, null, 2));
    commitAll(tmp, 'recorded delivery');
    runUpgrade(tmp);
    return skillOf(tmp);
  };
  const untouched = upgradeFrom(owned);
  const damaged = upgradeFrom(common); // an earlier wave overwrote it

  test('first delivery writes the variant copy', () => {
    expect(first).toBe(owned);
  });

  test('an untouched variant copy is not overwritten by the common copy', () => {
    expect(untouched).toBe(owned);
  });

  test('an earlier overwrite is restored to the variant copy', () => {
    expect(damaged).toBe(owned);
  });
});
