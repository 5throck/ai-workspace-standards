import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';
import { preflight } from '../../scripts/fleet-snapshot-preflight.ts';

const date = '2026-12-29';
const payload = JSON.stringify({ date, projects: { one: { nodes: 1, edges: 0, skills: 1 } }, fleetPresence: { foo: 1 }, missingFromProjects: { one: [] }, jaccard: { one: 1 } });
test('retains bytes and reconciles interruptions without consulting review state', () => {
  const root = mkdtempSync(join(tmpdir(), 'preflight-test-'));
  try {
    const repo = join(root, 'repo'), stateDir = join(root, 'state'); mkdirSync(repo);
    assertCallerEnvSafeForGitFixtures(root);
    execFileSync('git', ['init', '-q', repo], { env: gitCleanEnv() as NodeJS.ProcessEnv });
    assertFixtureGitIdentity(repo);
    const opts = { repo, stateDir, date, runId: 'run-1' };
    const destination = join(repo, 'memory/skill-graph-metrics', `snapshot-${date}.json`);
    const receipt = join(stateDir, 'fleet-snapshot', date, 'receipt.json');
    let calls = 0;
    const generate = (stage: string) => { calls++; writeFileSync(join(stage, `snapshot-${date}.json`), payload); };
    expect(() => preflight({ ...opts, date: '2026-02-29' }, generate)).toThrow();
    expect(existsSync(stateDir)).toBe(false);
    const first = preflight(opts, generate);
    expect(first.status).toBe('complete'); expect(calls).toBe(1);
    const pending = { ...first, status: 'pending' }; writeFileSync(receipt, JSON.stringify(pending));
    expect(preflight(opts, generate).status).toBe('complete'); expect(calls).toBe(1);
    unlinkSync(destination); writeFileSync(receipt, JSON.stringify(pending));
    expect(preflight(opts, generate).objectId).toBe(first.objectId);
    expect(readFileSync(destination, 'utf8')).toBe(payload);
    writeFileSync(destination, payload + ' ');
    expect(() => preflight(opts, generate)).toThrow('conflicts');
    expect(readFileSync(destination, 'utf8')).toBe(payload + ' ');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('rejects state within checkout and preserves a UTF-8 BOM through recovery', () => {
  const root = mkdtempSync(join(tmpdir(), 'preflight-bytes-'));
  try {
    const repo = join(root, 'repo'); mkdirSync(repo); assertCallerEnvSafeForGitFixtures(root);
    execFileSync('git', ['init', '-q', repo], { env: gitCleanEnv() as NodeJS.ProcessEnv }); assertFixtureGitIdentity(repo);
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(payload)]);
    const opts = { repo, stateDir: join(root, 'state'), date, runId: 'bytes' };
    expect(() => preflight({ ...opts, stateDir: join(repo, 'nested', 'state') })).toThrow('outside');
    const receipt = preflight(opts, stage => writeFileSync(join(stage, `snapshot-${date}.json`), bytes));
    const dest = join(repo, 'memory/skill-graph-metrics', `snapshot-${date}.json`);
    expect(readFileSync(dest)).toEqual(bytes);
    unlinkSync(dest);
    expect(preflight(opts).objectId).toBe(receipt.objectId);
    expect(readFileSync(dest)).toEqual(bytes);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
