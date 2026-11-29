/**
 * Tests for scripts/prune-merged-branches.ts v1.0.0 (design
 * docs/designs/2026-11-29-prune-merged-branches-design.md §7, ticket
 * T-20261129-022) — candidate-selection logic against REAL fixture git
 * repos (the git-aware-scan.test.ts fixture pattern: sanitize the ambient
 * GIT_* context for the suite, `git init -b main`, `-c` identity commits),
 * rooted at <mkdtemp>/Projects/co-fixture-* so the fleet-list membership
 * enumeration path runs for real.
 */

import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';
import { selectPruneCandidates } from '../../scripts/prune-merged-branches.ts';

const REPO_ROOT = join(import.meta.dir, '..', '..');
const CLI = join(REPO_ROOT, 'scripts', 'prune-merged-branches.ts');

// Fixture-git adoption (FM1+FM2, spec
// docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §3.5): a
// direct `bun test` may inherit a redirecting GIT_DIR from the calling shell;
// every git spawn here goes through gitCleanEnv() so fixtures can never
// redirect into the outer repository, and the FM1/FM2 probes convert a
// broken harness into a loud setup failure before any write happens.

// CI runners carry no global git identity — every fixture git spawn (init,
// commit, MERGE especially: a failed `git merge --no-ff` silently un-merges a
// branch and flips the whole candidate set) injects the identity per command.
const IDENTITY = ['-c', 'user.email=t@t', '-c', 'user.name=t'];

/** git inside a fixture repo; identity is injected per command. */
function git(dir: string, args: string[]): { status: number; stdout: string; stderr: string } {
  const r = spawnSync('git', ['-C', dir, ...IDENTITY, ...args], { encoding: 'utf-8', env: gitCleanEnv() });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  const r = git(dir, ['commit', '-qm', message]);
  if (r.status !== 0) throw new Error(`fixture commit failed in ${dir}: ${r.stderr}`);
}

/** A fresh fleet-member repo at <root>/Projects/<name> on `main` with one seed commit. */
function makeRepo(root: string, name: string, branch = 'main'): string {
  const dir = join(root, 'Projects', name);
  mkdirSync(dir, { recursive: true });
  assertCallerEnvSafeForGitFixtures(dir); // FM1 — before any fixture git call
  const init = git(dir, ['init', '-q', '-b', branch]);
  if (init.status !== 0) throw new Error(`fixture init failed (${branch}): ${init.stderr}`);
  assertFixtureGitIdentity(dir); // FM2 — right after git init
  writeFileSync(join(dir, 'README.md'), `# ${name}\n`);
  commitAll(dir, 'seed');
  return dir;
}

/** Branch from main with one commit; `merge` controls whether it is merged back. */
function makeBranch(dir: string, name: string, opts: { merge: boolean }): void {
  git(dir, ['checkout', '-q', '-b', name]);
  writeFileSync(join(dir, `${name}.txt`), name);
  commitAll(dir, `work on ${name}`);
  git(dir, ['checkout', '-q', 'main']);
  if (opts.merge) git(dir, ['merge', '--no-ff', '-qm', `merge ${name}`, name]);
}

function branchExists(dir: string, name: string): boolean {
  return git(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]).status === 0;
}

function runCli(root: string, extraArgs: string[]): { stdout: string; stderr: string; status: number } {
  const r = spawnSync(process.execPath, [CLI, '--root', root, ...extraArgs], { encoding: 'utf-8', env: gitCleanEnv() });
  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', status: r.status ?? -1 };
}

interface RepoJson {
  repo: string;
  default_branch: string | null;
  current_branch: string | null;
  candidates: string[];
  deleted: string[];
  failed: Array<{ branch: string; detail: string }>;
  skipped: Array<{ branch: string; reason: string }>;
  warnings: string[];
  skip_reason: string | null;
}

// ── Pure selection unit (the exclusion rails, table-driven) ────────────────

describe('selectPruneCandidates (pure rails)', () => {
  const base = { defaultBranch: 'main', currentBranch: null as string | null, protectedBranches: new Set<string>() };

  test('default branch and current branch are excluded with typed reasons', () => {
    const { candidates, skipped } = selectPruneCandidates(['main', 'done-feat', 'wip-feat'], {
      ...base,
      currentBranch: 'wip-feat',
    });
    expect(candidates).toEqual(['done-feat']);
    expect(skipped).toEqual([
      { branch: 'main', reason: 'default-branch' },
      { branch: 'wip-feat', reason: 'currently-checked-out' },
    ]);
  });

  test('worktree-checked-out branches are excluded; output stays sorted', () => {
    const { candidates, skipped } = selectPruneCandidates(['z-feat', 'a-feat', 'wt-feat'], {
      ...base,
      protectedBranches: new Set(['wt-feat']),
    });
    expect(candidates).toEqual(['a-feat', 'z-feat']);
    expect(skipped).toEqual([{ branch: 'wt-feat', reason: 'checked-out-in-worktree' }]);
  });

  // The merged-only property itself comes from `git branch --merged <default>`
  // being the sole input source (design §3 rail 4) — pinned end-to-end below.
  test('names absent from the merged list never become candidates', () => {
    const { candidates } = selectPruneCandidates([], base);
    expect(candidates).toEqual([]);
  });
});

// ── End-to-end fixture repos (fleet-list enumeration + git behavior) ───────

describe('prune-merged-branches CLI (fixture fleet repos)', () => {
  test('dry run: merged-only candidates; default/current/worktree excluded; nothing deleted', () => {
    const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
    try {
      const dir = makeRepo(root, 'co-fixture-a');
      makeBranch(dir, 'merged-feat', { merge: true });
      makeBranch(dir, 'unmerged-feat', { merge: false });
      makeBranch(dir, 'checkout-feat', { merge: true });
      makeBranch(dir, 'worktree-feat', { merge: true });
      git(dir, ['checkout', '-q', 'checkout-feat']); // rail 2: current branch
      // origin pointing at a nonexistent path → fetch --prune fails but must
      // NOT block the run (design §3 rail 4: warning, candidate math reads
      // local refs only)
      git(dir, ['remote', 'add', 'origin', join(root, 'nonexistent-remote.git')]);
      const wt = join(root, 'wt-fixture-a');
      const wtAdd = git(dir, ['worktree', 'add', '-q', wt, 'worktree-feat']); // rail 3
      if (wtAdd.status !== 0) throw new Error(`worktree add failed: ${wtAdd.stderr}`);

      const { stdout, status } = runCli(root, ['--json']);
      expect(status).toBe(0);
      const parsed = JSON.parse(stdout) as { mode: string; repos: RepoJson[] };
      expect(parsed.mode).toBe('dry-run');
      expect(parsed.repos).toHaveLength(1);
      const repo = parsed.repos[0]!;
      expect(repo.repo).toBe('Projects/co-fixture-a');
      expect(repo.default_branch).toBe('main');
      expect(repo.skip_reason).toBeNull();
      // merged-only (rail 4) minus default/current (rail 2) minus worktree (rail 3)
      expect(repo.candidates).toEqual(['merged-feat']);
      expect(repo.skipped).toEqual([
        { branch: 'checkout-feat', reason: 'currently-checked-out' },
        { branch: 'main', reason: 'default-branch' },
        { branch: 'worktree-feat', reason: 'checked-out-in-worktree' },
      ]);
      expect(repo.deleted).toEqual([]);
      // fresh fixture repos have no remote → fetch --prune warns, not fails
      expect(repo.warnings.some((w) => w.includes('fetch --prune failed'))).toBe(true);
      // dry run deleted nothing
      expect(branchExists(dir, 'merged-feat')).toBe(true);
      expect(branchExists(dir, 'unmerged-feat')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('--apply deletes exactly the candidate set; protected branches survive', () => {
    const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
    try {
      const dir = makeRepo(root, 'co-fixture-b');
      makeBranch(dir, 'merged-feat', { merge: true });
      makeBranch(dir, 'unmerged-feat', { merge: false });
      makeBranch(dir, 'worktree-feat', { merge: true });
      const wt = join(root, 'wt-fixture-b');
      git(dir, ['worktree', 'add', '-q', wt, 'worktree-feat']);

      const { status } = runCli(root, ['--json', '--apply']);
      expect(status).toBe(0);
      expect(branchExists(dir, 'merged-feat')).toBe(false);
      expect(branchExists(dir, 'unmerged-feat')).toBe(true); // -d refuses unmerged; never selected anyway
      expect(branchExists(dir, 'worktree-feat')).toBe(true); // rail 3
      expect(branchExists(dir, 'main')).toBe(true); // rail 2
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('rebase/merge guards: REBASE_HEAD or MERGE_HEAD skips the repo entirely (rail 5)', () => {
    for (const guard of ['REBASE_HEAD', 'MERGE_HEAD'] as const) {
      const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
      try {
        const dir = makeRepo(root, `co-fixture-${guard.toLowerCase()}`);
        makeBranch(dir, 'merged-feat', { merge: true });
        writeFileSync(join(dir, '.git', guard), 'fixture-guard');
        const { stdout, status } = runCli(root, ['--json']);
        expect(status).toBe(0);
        const repo = (JSON.parse(stdout) as { repos: RepoJson[] }).repos[0]!;
        expect(repo.skip_reason).toBe('rebase-or-merge-in-progress');
        expect(repo.candidates).toEqual([]);
        expect(branchExists(dir, 'merged-feat')).toBe(true);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test('dirty tracked tree does NOT skip — a merged branch is still pruned (rail 5)', () => {
    const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
    try {
      const dir = makeRepo(root, 'co-fixture-dirty');
      makeBranch(dir, 'merged-feat', { merge: true });
      writeFileSync(join(dir, 'README.md'), 'uncommitted tracked change\n');
      const { stdout, status } = runCli(root, ['--json', '--apply']);
      expect(status).toBe(0);
      const repo = (JSON.parse(stdout) as { repos: RepoJson[] }).repos[0]!;
      expect(repo.skip_reason).toBeNull();
      expect(repo.deleted).toEqual(['merged-feat']);
      expect(branchExists(dir, 'merged-feat')).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('no main branch and no origin/HEAD → repo skipped (no-default-branch)', () => {
    const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
    try {
      makeRepo(root, 'co-fixture-nodefault', 'develop');
      const { stdout, status } = runCli(root, ['--json']);
      expect(status).toBe(0);
      const repo = (JSON.parse(stdout) as { repos: RepoJson[] }).repos[0]!;
      expect(repo.skip_reason).toBe('no-default-branch');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('fleet loop covers every member; --repo narrows to one; non-member --repo exits 2', () => {
    const root = mkdtempSync(join(tmpdir(), 'prune-merged-'));
    try {
      const a = makeRepo(root, 'co-fixture-multi-a');
      makeBranch(a, 'merged-feat', { merge: true });
      makeRepo(root, 'co-fixture-multi-b');

      const fleet = runCli(root, ['--json']);
      const repos = (JSON.parse(fleet.stdout) as { repos: RepoJson[] }).repos;
      expect(repos.map((r) => r.repo)).toEqual(['Projects/co-fixture-multi-a', 'Projects/co-fixture-multi-b']);

      const single = runCli(root, ['--json', '--repo', 'Projects/co-fixture-multi-a']);
      const singleRepos = (JSON.parse(single.stdout) as { repos: RepoJson[] }).repos;
      expect(singleRepos).toHaveLength(1);
      expect(singleRepos[0]!.candidates).toEqual(['merged-feat']);

      const bad = runCli(root, ['--repo', 'Projects/co-not-a-member']);
      expect(bad.status).toBe(2);
      expect(bad.stderr).toMatch(/not a fleet member/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
