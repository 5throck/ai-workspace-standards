import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { acquireSyncLock } from '../../scripts/lib/dev-sync-lock.ts';
import { gitCleanEnvForShell } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

describe('repository-wide dev-sync lock', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'dev-sync-lock-test-'));
  const repo = join(fixture, 'repo');
  const linked = join(fixture, 'linked');
  const unrelated = join(fixture, 'unrelated');
  const git = (...args: string[]) => execFileSync('git', args, { env: gitCleanEnvForShell(), stdio: 'pipe' });

  beforeAll(() => {
    assertCallerEnvSafeForGitFixtures(fixture);
    git('init', '-q', repo);
    assertFixtureGitIdentity(repo);
    git('-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
    git('-C', repo, 'worktree', 'add', '-q', '--detach', linked);
    git('init', '-q', unrelated);
    assertFixtureGitIdentity(unrelated);
  });
  afterAll(() => { rmSync(fixture, { recursive: true, force: true }); });

  test('linked worktrees contend while unrelated repositories proceed', () => {
    const lock = acquireSyncLock(repo);
    const other = acquireSyncLock(unrelated);
    try {
      expect(() => acquireSyncLock(linked)).toThrow('another dev-sync may be running');
    } finally { other.release(); lock.release(); }
    const next = acquireSyncLock(linked);
    next.release();
  });

  test('the documented no-track worktree command does not create branch upstream keys', () => {
    const branch = 'fixture/no-track';
    const worktree = join(fixture, 'no-track');
    // Model the actual origin/main start-point and force Git to auto-track
    // without --no-track. This makes the test sensitive to removing the flag.
    git('-C', repo, 'remote', 'add', 'origin', 'https://example.invalid/example.git');
    git('-C', repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('-C', repo, 'config', '--local', 'branch.autoSetupMerge', 'always');
    git('-C', repo, 'worktree', 'add', '-q', '--no-track', '-b', branch, worktree, 'refs/remotes/origin/main');
    const control = 'fixture/auto-track';
    git('-C', repo, 'worktree', 'add', '-q', '-b', control, join(fixture, 'auto-track'), 'refs/remotes/origin/main');
    const entries = execFileSync('git', ['-C', repo, 'config', '--local', '--list'], {
      env: gitCleanEnvForShell(), encoding: 'utf8',
    });
    expect(entries).not.toContain(`branch.${branch}.remote=`);
    expect(entries).not.toContain(`branch.${branch}.merge=`);
    expect(entries).toContain(`branch.${control}.remote=origin`);
    expect(entries).toContain(`branch.${control}.merge=refs/heads/main`);
  });

  test('an unknown replacement owner is never removed', () => {
    const lock = acquireSyncLock(repo);
    const owner = join(lock.path, 'owner.json');
    const original = readFileSync(owner, 'utf8');
    writeFileSync(owner, JSON.stringify({ token: 'other-owner' }));
    lock.release();
    expect(() => acquireSyncLock(repo)).toThrow('another dev-sync may be running');
    writeFileSync(owner, original);
    lock.release();
    const next = acquireSyncLock(repo);
    next.release();
  });

  test('a different process holds the lock until it exits', async () => {
    const modulePath = resolve(import.meta.dir, '../../scripts/lib/dev-sync-lock.ts');
    const source = `import { acquireSyncLock } from ${JSON.stringify(modulePath)}; ` +
      `const lock = acquireSyncLock(${JSON.stringify(repo)}); ` +
      `process.once('exit', () => lock.release()); ` +
      `process.stdin.once('data', () => process.exit(0)); process.stdin.resume(); console.log('READY');`;
    const child = Bun.spawn([process.execPath, '-e', source], { stdout: 'pipe', stderr: 'pipe', stdin: 'pipe' });
    const reader = child.stdout.getReader();
    try {
      const ready = await reader.read();
      expect(new TextDecoder().decode(ready.value)).toContain('READY');
      expect(() => acquireSyncLock(linked)).toThrow('another dev-sync may be running');
      child.stdin.write('done\n');
      child.stdin.end();
      expect(await child.exited).toBe(0);
      const next = acquireSyncLock(linked);
      next.release();
    } finally {
      reader.releaseLock();
      if (child.exitCode === null) child.kill();
    }
  }, 30000);

  test('an interrupted holder either releases or leaves a lock that cannot be stolen', async () => {
    const modulePath = resolve(import.meta.dir, '../../scripts/lib/dev-sync-lock.ts');
    const source = `import { acquireSyncLock } from ${JSON.stringify(modulePath)}; ` +
      `const lock = acquireSyncLock(${JSON.stringify(repo)}); ` +
      `process.once('exit', () => lock.release()); console.log('READY'); setTimeout(() => {}, 30000);`;
    const child = Bun.spawn([process.execPath, '-e', source], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    const reader = child.stdout.getReader();
    try {
      const ready = await reader.read();
      expect(new TextDecoder().decode(ready.value)).toContain('READY');
      child.kill();
      await child.exited;
      const lockPath = join(repo, '.git', 'dev-sync.lock');
      if (existsSync(lockPath)) {
        expect(() => acquireSyncLock(linked)).toThrow('another dev-sync may be running');
        // This fixture-owned process has exited, so test cleanup can remove only
        // the known owner record and now-empty lock directory.
        unlinkSync(join(lockPath, 'owner.json'));
        rmdirSync(lockPath);
      }
      const next = acquireSyncLock(linked);
      next.release();
    } finally {
      reader.releaseLock();
      if (child.exitCode === null) child.kill();
    }
  }, 30000);

  test('both root and delivered implementations enforce the lock at startup', () => {
    for (const path of ['scripts/dev-sync.ts', 'templates/common/scripts/dev-sync.ts']) {
      const text = readFileSync(resolve(import.meta.dir, '../..', path), 'utf8');
      expect(text.indexOf('acquireSyncLock(expectedRoot)')).toBeGreaterThan(-1);
      expect(text.indexOf('acquireSyncLock(expectedRoot)')).toBeLessThan(text.indexOf('snapshotRepoConfig(expectedRoot)'));
    }
  });
});
