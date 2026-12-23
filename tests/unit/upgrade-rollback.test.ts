/**
 * upgrade-project --rollback: apply refuses a dirty tree, and rollback restores
 * exactly the delivered paths (design 2026-12-23-variant-upgrade-tool-defects §1).
 *
 * @version 1.0.0
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, test } from 'bun:test';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import {
  beginRollbackRecord,
  finalizeRollbackRecord,
  rollbackLastUpgrade,
} from '../../scripts/helpers/upgrade-rollback.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const upgradeScript = resolve(import.meta.dir, '..', '..', 'scripts', 'upgrade-project.ts');
const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
  spawnSync('git', ['-C', dir, ...args], { env: gitCleanEnv(), encoding: 'utf8' }).stdout ?? '';

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-rollback-'));
  tmpDirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  spawnSync('git', ['init', '-q'], { cwd: dir, env: gitCleanEnv() });
  assertFixtureGitIdentity(dir);
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  mkdirSync(join(dir, '.claude'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'template-version.txt'), 'variant=co-develop\nversion=0.0.0\ncountry=none\n');
  writeFileSync(join(dir, 'kept.txt'), 'original\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'seed');
  return dir;
}

const status = (dir: string) => git(dir, 'status', '--porcelain', '-uall');

function upgrade(dir: string, ...extra: string[]) {
  const r = spawnSync('bun', [upgradeScript, dir, '--variant', 'co-develop', '--yes', ...extra], {
    encoding: 'utf8',
    timeout: 300000,
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

describe('upgrade-project engine', () => {
  test('apply refuses a dirty tree and writes nothing', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, 'scratch.txt'), 'local\n');
    const before = status(dir);
    const r = upgrade(dir);
    expect(r.status).toBe(1);
    expect(r.out).toContain('uncommitted file(s)');
    expect(status(dir)).toBe(before);
    expect(git(dir, 'stash', 'list')).toBe('');
  }, 300000);

  test('--rollback removes every delivered change', () => {
    const dir = makeRepo();
    upgrade(dir);
    expect(status(dir)).not.toBe('');
    const r = upgrade(dir, '--rollback');
    expect(r.status).toBe(0);
    expect(status(dir)).toBe('');
    expect(readFileSync(join(dir, 'kept.txt'), 'utf8')).toBe('original\n');
  }, 300000);
});

describe('rollback record refusals', () => {
  function delivered(): string {
    const dir = makeRepo();
    beginRollbackRecord(dir);
    writeFileSync(join(dir, 'kept.txt'), 'delivered\n');
    mkdirSync(join(dir, 'new'), { recursive: true });
    writeFileSync(join(dir, 'new', 'file.md'), 'delivered\n');
    finalizeRollbackRecord(dir);
    return dir;
  }

  test('restores modified and added paths, leaving later unrelated work alone', () => {
    const dir = delivered();
    writeFileSync(join(dir, 'mine.txt'), 'mine\n');
    expect(rollbackLastUpgrade(dir).ok).toBe(true);
    expect(readFileSync(join(dir, 'kept.txt'), 'utf8')).toBe('original\n');
    expect(existsSync(join(dir, 'new'))).toBe(false);
    expect(status(dir).trim()).toBe('?? mine.txt');
  });

  test('restores the exact line endings under core.autocrlf=true', () => {
    const dir = makeRepo();
    git(dir, 'config', 'core.autocrlf', 'true');
    writeFileSync(join(dir, 'windows.txt'), 'one\r\ntwo\r\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'crlf file');
    beginRollbackRecord(dir);
    writeFileSync(join(dir, 'kept.txt'), 'delivered\n');
    writeFileSync(join(dir, 'windows.txt'), 'delivered\n');
    finalizeRollbackRecord(dir);
    expect(rollbackLastUpgrade(dir).ok).toBe(true);
    expect(readFileSync(join(dir, 'kept.txt'), 'utf8')).toBe('original\n');
    expect(readFileSync(join(dir, 'windows.txt'), 'utf8')).toBe('one\r\ntwo\r\n');
    expect(status(dir)).toBe('');
  });

  test('refuses when a delivered file was edited afterwards', () => {
    const dir = delivered();
    writeFileSync(join(dir, 'kept.txt'), 'hand edit\n');
    const r = rollbackLastUpgrade(dir);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('kept.txt');
    expect(existsSync(join(dir, 'new', 'file.md'))).toBe(true);
  });

  test('refuses when HEAD moved', () => {
    const dir = delivered();
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'delivery');
    expect(rollbackLastUpgrade(dir).ok).toBe(false);
  });

  test('refuses without a record', () => {
    expect(rollbackLastUpgrade(makeRepo()).ok).toBe(false);
  });
});

describe('dry run writes nothing', () => {
  test('a variant with its own scripts leaves the project tree clean', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, '.claude', 'template-version.txt'), 'variant=co-safety\nversion=0.0.0\ncountry=none\n');
    mkdirSync(join(dir, 'scripts', 'co-safety'), { recursive: true });
    writeFileSync(join(dir, 'scripts', 'co-safety', 'local.ts'), '// @version 1.0.0\n');
    writeFileSync(join(dir, 'scripts', 'SCRIPTS.md'), '| Script | Layer |\n|---|---|\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'variant scripts');
    spawnSync('bun', [upgradeScript, dir, '--variant', 'co-safety', '--yes', '--dry-run'], { timeout: 300000 });
    expect(status(dir)).toBe('');
  }, 300000);
});
