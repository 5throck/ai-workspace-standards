import { test, expect } from 'bun:test';
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const source = resolve(import.meta.dir, '../..');
const date = '2026-12-29';
test('standalone dated preflight generates without a review, rejects incomplete fleet, and recovers its receipt', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-entry-'));
  try {
    const repo = join(root, 'repo'), projects = join(root, 'external-projects'), state = join(root, 'state');
    mkdirSync(join(repo, 'docs'), { recursive: true }); mkdirSync(join(projects, 'co-fixture', 'docs'), { recursive: true });
    try {
      symlinkSync(join(source, 'scripts'), join(repo, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      cpSync(join(source, 'scripts'), join(repo, 'scripts'), { recursive: true });
    }
    copyFileSync(join(source, 'docs/skill-graph.json'), join(repo, 'docs/skill-graph.json'));
    copyFileSync(join(source, 'docs/skill-graph.json'), join(projects, 'co-fixture/docs/skill-graph.json'));
    assertCallerEnvSafeForGitFixtures(root);
    for (const dir of [repo, join(projects, 'co-fixture')]) { execFileSync('git', ['init', '-q', dir], { env: gitCleanEnv() as NodeJS.ProcessEnv }); assertFixtureGitIdentity(dir); }
    const roster = join(root, 'roster.json'); writeFileSync(roster, JSON.stringify(['co-fixture', 'co-missing']));
    const run = () => spawnSync(process.execPath, [join(source, 'scripts/fleet-snapshot-preflight.ts'), '--repo', repo, '--state-dir', state, '--date', date, '--run-id', 'budget-skipped', '--projects-dir', projects, '--fleet-manifest', roster], { encoding: 'utf8', env: { ...gitCleanEnv(), GIT_DIR: join(root, 'nonexistent-git-dir') } as NodeJS.ProcessEnv, timeout: 120000 });
    expect(run().status).not.toBe(0);
    mkdirSync(join(projects, 'co-missing')); expect(run().status).not.toBe(0);
    writeFileSync(roster, JSON.stringify(['co-fixture']));
    const first = run(); expect(first.status).toBe(0);
    const receipt = JSON.parse(first.stdout), dest = join(repo, 'memory/skill-graph-metrics', `snapshot-${date}.json`), bytes = readFileSync(dest);
    expect(JSON.parse(bytes.toString()).date).toBe(date);
    unlinkSync(dest);
    const recovered = run(); expect(recovered.status).toBe(0); expect(JSON.parse(recovered.stdout).objectId).toBe(receipt.objectId); expect(readFileSync(dest)).toEqual(bytes);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 120000);
