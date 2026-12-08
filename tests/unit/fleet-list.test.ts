/**
 * Behavioral test for scripts/fleet-list.ts v1.0.0 (design
 * docs/designs/2026-11-07-fleet-membership-ssot-design.md §5/§9.2,
 * DEC-20261107-01) — the fleet membership SSOT wrapper CLI. Fixture
 * workspaces via mkdtempSync + `--root` (the CLI's root override; equivalent
 * to the design's process.chdir fixture but without mutating process state).
 */

import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO_ROOT = join(import.meta.dir, '..', '..');
const CLI = join(REPO_ROOT, 'scripts', 'fleet-list.ts');

function makeFixture(opts: { projects: string[]; registry?: string }): string {
  const root = mkdtempSync(join(tmpdir(), 'fleet-list-'));
  // v1.4.0: a fixture project is an independent checkout — a `.git` DIRECTORY.
  for (const p of opts.projects) {
    mkdirSync(join(root, 'Projects', p, '.git'), { recursive: true });
    writeFileSync(join(root, 'Projects', p, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  }
  if (opts.registry !== undefined) {
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'fleet-membership.json'), opts.registry);
  }
  return root;
}

function runCli(root: string, extraArgs: string[] = []): { stdout: string; stderr: string; status: number } {
  const r = spawnSync('bun', [CLI, '--root', root, ...extraArgs], { encoding: 'utf-8' });
  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', status: r.status ?? -1 };
}

/** A Projects/<name> directory whose `.git` is a FILE (linked worktree / submodule). */
function addLinkedWorktree(root: string, name: string): void {
  mkdirSync(join(root, 'Projects', name), { recursive: true });
  writeFileSync(join(root, 'Projects', name, '.git'), `gitdir: ${join(root, 'Projects', 'co-parent', '.git', 'worktrees', name)}\n`);
}

/** A Projects/<name> directory with NO `.git` at all (v1.4.0 husk). */
function addNoGitHusk(root: string, name: string): void {
  mkdirSync(join(root, 'Projects', name), { recursive: true });
}

describe('fleet-list CLI (§9.2 wrapper behavioral test)', () => {
  test('default output prints only member paths, one per line, sorted', () => {
    const root = makeFixture({
      projects: ['co-real', 'co-excluded-tool', 'co-another'],
      registry: JSON.stringify({
        version: 1,
        excluded: [{ id: 'co-excluded-tool', reason: 'standalone tool', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }],
      }),
    });
    try {
      const { stdout, stderr, status } = runCli(root);
      expect(status).toBe(0);
      expect(stderr).toBe('');
      expect(stdout.split('\n').filter(Boolean)).toEqual(['Projects/co-another', 'Projects/co-real']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('--json reports {"root",count,projects,excluded:[{id,decided,decision_ref}]}', () => {
    const root = makeFixture({
      projects: ['co-real', 'co-excluded-tool'],
      registry: JSON.stringify({
        version: 1,
        excluded: [{ id: 'co-excluded-tool', reason: 'standalone tool', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }],
      }),
    });
    try {
      const { stdout, status } = runCli(root, ['--json']);
      expect(status).toBe(0);
      const parsed = JSON.parse(stdout) as { root: string; count: number; projects: string[]; excluded: Array<{ id: string; decided: string; decision_ref: string }> };
      expect(parsed.root).toBe(root);
      expect(parsed.count).toBe(1);
      expect(parsed.projects).toEqual(['Projects/co-real']);
      expect(parsed.excluded).toEqual([{ id: 'co-excluded-tool', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('registry absent → historical glob behavior, exit 0', () => {
    const root = makeFixture({ projects: ['co-real', 'co-excluded-tool'] });
    try {
      const { stdout, status } = runCli(root);
      expect(status).toBe(0);
      expect(stdout.split('\n').filter(Boolean)).toEqual(['Projects/co-excluded-tool', 'Projects/co-real']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('malformed registry → exit non-zero with the malformed detail (fail-closed, §7)', () => {
    const root = makeFixture({ projects: ['co-real'], registry: '{"version": 99, "excluded": []}' });
    try {
      const { stdout, stderr, status } = runCli(root);
      expect(status).not.toBe(0);
      expect(stdout).toBe('');
      expect(stderr).toMatch(/Malformed fleet registry.*version must be 1/s);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // T-20261207-020 (spec 2026-12-07-fleet-worktree-exclusion-design §4): the
  // linked-worktree exclusion must be LOUD. The defect it closes was a silent
  // admission, so a silent exclusion would be the same failure inverted.
  test('linked-worktree husks are excluded from stdout and reported as SKIP lines on stderr', () => {
    const root = makeFixture({ projects: ['co-real'] });
    try {
      addLinkedWorktree(root, 'co-real-wt-20261207');
      const { stdout, stderr, status } = runCli(root);
      expect(status).toBe(0);
      // stdout keeps the pure one-path-per-line runner contract — 1 member only
      expect(stdout.split('\n').filter(Boolean)).toEqual(['Projects/co-real']);
      // …and the skip is named, with the structural proof and the gitdir target
      const skipLines = stderr.split('\n').filter(Boolean);
      expect(skipLines).toHaveLength(1);
      expect(skipLines[0]).toContain('SKIP Projects/co-real-wt-20261207');
      expect(skipLines[0]).toContain('linked git worktree: .git is a file');
      expect(skipLines[0]).toContain(join('co-parent', '.git', 'worktrees', 'co-real-wt-20261207'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // v1.4.0 (design 2026-12-09-fleet-delivery-integrity D3): a `.git`-less
  // directory is a husk, not a fleet member — and its skip is LOUD on stderr.
  test('a .git-less directory is excluded from stdout and reported as a no-git SKIP line on stderr', () => {
    const root = makeFixture({ projects: ['co-real'] });
    try {
      addNoGitHusk(root, 'co-security-worktrees');
      const { stdout, stderr, status } = runCli(root);
      expect(status).toBe(0);
      expect(stdout.split('\n').filter(Boolean)).toEqual(['Projects/co-real']);
      const skipLines = stderr.split('\n').filter(Boolean);
      expect(skipLines).toHaveLength(1);
      expect(skipLines[0]).toContain('SKIP Projects/co-security-worktrees');
      expect(skipLines[0]).toContain('not a git checkout');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('--json carries kind on every skip (linked-worktree vs no-git)', () => {
    const root = makeFixture({ projects: ['co-real', 'co-alpha'] });
    try {
      addLinkedWorktree(root, 'co-alpha-wt');
      addNoGitHusk(root, 'co-husk');
      const { stdout, status } = runCli(root, ['--json']);
      expect(status).toBe(0);
      const parsed = JSON.parse(stdout) as {
        count: number;
        projects: string[];
        skipped: Array<{ path: string; kind: string }>;
      };
      expect(parsed.count).toBe(2);
      expect(parsed.projects).toEqual(['Projects/co-alpha', 'Projects/co-real']);
      expect(parsed.skipped.map((s) => `${s.path}:${s.kind}`)).toEqual([
        'Projects/co-alpha-wt:linked-worktree',
        'Projects/co-husk:no-git',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('mixed fixture: --json count matches the expected fleet size and carries the skips', () => {    const root = makeFixture({
      projects: ['co-alpha', 'co-beta', 'co-excluded-tool', 'not-a-member'],
      registry: JSON.stringify({
        version: 1,
        excluded: [{ id: 'co-excluded-tool', reason: 'standalone tool', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }],
      }),
    });
    try {
      addLinkedWorktree(root, 'co-alpha-wt');
      addLinkedWorktree(root, 'co-beta-wt');
      const { stdout, stderr, status } = runCli(root, ['--json']);
      expect(status).toBe(0);
      const parsed = JSON.parse(stdout) as {
        root: string;
        count: number;
        projects: string[];
        excluded: Array<{ id: string }>;
        skipped: Array<{ id: string; path: string; reason: string }>;
      };
      // 6 directories under Projects/: 2 members + 2 worktree husks + 1 registry-
      // excluded id + 1 non-co- name. The non-co- name never enters the derivation.
      expect(parsed.count).toBe(2);
      expect(parsed.projects).toEqual(['Projects/co-alpha', 'Projects/co-beta']);
      expect(parsed.excluded).toEqual([{ id: 'co-excluded-tool', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }]);
      expect(parsed.skipped.map((s) => s.path)).toEqual(['Projects/co-alpha-wt', 'Projects/co-beta-wt']);
      expect(parsed.count + parsed.skipped.length + parsed.excluded.length).toBe(5);
      expect(stderr.split('\n').filter(Boolean)).toHaveLength(2); // one SKIP line per husk
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
