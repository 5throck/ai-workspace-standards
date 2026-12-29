import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';
import { verifySnapshot } from '../../scripts/verify-fleet-snapshot.ts';

const date = '2026-12-29';
const ref = 'refs/remotes/origin/main';
const path = `memory/skill-graph-metrics/snapshot-${date}.json`;
const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: gitCleanEnv() as NodeJS.ProcessEnv }).toString().trim();
const payload = () => ({ date, projects: { one: { nodes: 1, edges: 0, skills: 1 } }, fleetPresence: { foo: 1 }, missingFromProjects: { one: [] }, jaccard: { one: 1 } });

test('verifies refreshed integration commit and fails closed on invalid evidence and content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-fixture-'));
  try {
    const origin = join(dir, 'origin.git'), work = join(dir, 'work'), check = join(dir, 'check');
    assertCallerEnvSafeForGitFixtures(dir);
    run(dir, 'init', '--bare', origin); run(dir, 'init', '-b', 'main', work); assertFixtureGitIdentity(work);
    run(work, 'config', 'user.email', 'test@example.invalid'); run(work, 'config', 'user.name', 'Test');
    mkdirSync(join(work, 'memory/skill-graph-metrics'), { recursive: true });
    const file = join(work, path); writeFileSync(file, JSON.stringify(payload()));
    run(work, 'add', path); run(work, 'commit', '-m', 'snapshot'); run(work, 'remote', 'add', 'origin', origin); run(work, 'push', 'origin', 'main');
    run(dir, 'clone', '--no-checkout', origin, check);
    const oid = run(work, 'rev-parse', `HEAD:${path}`);
    const options = { repo: check, date, ref, allowRefs: [ref], expectedObjectId: oid };
    expect(verifySnapshot(options).verdict).toBe('pass');
    expect(verifySnapshot({ ...options, expectedObjectId: undefined }).verdict).toBe('unverifiable');
    expect(verifySnapshot({ ...options, expectedObjectId: '0'.repeat(40) }).verdict).toBe('mismatch');
    expect(verifySnapshot({ ...options, allowRefs: [] }).verdict).toBe('unverifiable');
    expect(verifySnapshot({ ...options, date: '2026-12-28' }).verdict).toBe('missing');
    const bad = payload(); bad.projects.one.nodes = -1;
    writeFileSync(file, JSON.stringify(bad)); run(work, 'add', path); run(work, 'commit', '-m', 'invalid'); run(work, 'push', 'origin', 'main');
    expect(verifySnapshot(options).verdict).toBe('unverifiable');
    run(check, 'fetch', 'origin', 'main:refs/remotes/origin/main');
    expect(verifySnapshot(options).verdict).toBe('invalid');
    writeFileSync(file, JSON.stringify(payload())); run(work, 'add', path); run(work, 'commit', '-m', 'restore'); run(work, 'push', 'origin', 'main');
    run(check, 'fetch', 'origin', 'main:refs/remotes/origin/main');
    expect(verifySnapshot(options).verdict).toBe('pass');
    writeFileSync(file, Buffer.from([0xff])); run(work, 'add', path); run(work, 'commit', '-m', 'bad utf8'); run(work, 'push', 'origin', 'main');
    run(check, 'fetch', 'origin', 'main:refs/remotes/origin/main');
    expect(verifySnapshot(options).verdict).toBe('invalid');
    // Create the Git tree entry directly, including on Windows without symlink privileges.
    const linkBlob = run(work, 'hash-object', '-w', '--stdin');
    run(work, 'update-index', '--add', '--cacheinfo', '120000', linkBlob, path);
    run(work, 'commit', '-m', 'symlink'); run(work, 'push', 'origin', 'main');
    run(check, 'fetch', 'origin', 'main:refs/remotes/origin/main');
    expect(verifySnapshot(options).verdict).toBe('invalid');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('fetch is shallow, noninteractive, and bounded when transport hangs', () => {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(join(tmpdir(), 'fleet-fetch-'));
  const oldPath = process.env.PATH;
  try {
    const origin = join(dir, 'origin.git'), work = join(dir, 'work'), bin = join(dir, 'bin');
    assertCallerEnvSafeForGitFixtures(dir);
    run(dir, 'init', '--bare', origin); run(dir, 'init', '-b', 'main', work); assertFixtureGitIdentity(work);
    run(work, 'config', 'user.email', 'test@example.invalid'); run(work, 'config', 'user.name', 'Test');
    writeFileSync(join(work, 'file'), 'fixture'); run(work, 'add', 'file'); run(work, 'commit', '-m', 'fixture');
    run(work, 'remote', 'add', 'origin', origin); run(work, 'push', 'origin', 'main'); run(work, 'fetch', 'origin');
    const git = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    mkdirSync(bin);
    const wrapper = join(bin, 'git');
    writeFileSync(wrapper, `#!/bin/sh\nif [ "$1" = fetch ]; then\n  case " $* " in *" --depth=1 "*) ;; *) exit 10;; esac\n  [ "$GIT_TERMINAL_PROMPT" = 0 ] || exit 11\n  exec sleep 10\nfi\nexec "${git}" "$@"\n`, { mode: 0o755 });
    process.env.PATH = `${bin}:${oldPath}`;
    const started = Date.now();
    const result = verifySnapshot({ repo: work, date, ref, allowRefs: [ref], expectedObjectId: '0'.repeat(40), fetchTimeoutMs: 100 });
    expect(result.verdict).toBe('unverifiable'); expect(Date.now() - started).toBeLessThan(5000);
  } finally { process.env.PATH = oldPath; rmSync(dir, { recursive: true, force: true }); }
});
