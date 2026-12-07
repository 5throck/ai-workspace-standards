/**
 * Root-target guards added after the 2026-09-12 root-upgrade incident
 * (memory/2026-09-12.md): an upgrade-project run aimed at the workspace ROOT
 * delivered the whole template/L1 tree into the repo root, and new-project
 * scaffolded bare names directly into the root. These tests pin the guards:
 *
 *   - scripts/upgrade-project.ts rejects a workspace-ROOT <project-path>
 *   - scripts/new-project.ts resolves bare names under Projects/
 *   - scripts/new-project.ts rejects targets that escape the workspace
 *   - tests/reflect-skill-graph-to-project.ts rejects the workspace ROOT
 *
 * v1.2.0 (T-20261128-001): per-test budgets only — every inline per-test
 *         ceiling raised 30000 → 60000ms and the file joins the test-runner
 *         FILE_TIME_BUDGETS table (suite 300s / test 60s, engine-spawn
 *         family). Measured windows-latest evidence: main run 46003145206
 *         (2026-11-27T12:58Z) killed the "new-project.ts resolves bare names
 *         under Projects/" test at 30018.44ms against its 30000ms inline
 *         ceiling (the spawned new-project.ts full pipeline — bun install +
 *         graft index + post-scaffold audit — needs more than 30s on a loaded
 *         2-core runner); PR #2212 recorded the same kill at 30005.04ms and
 *         the ticket records a rerun reaching the 120000ms unit file wall.
 *         Healthy windows file totals 6773ms (run 46030252124) / 18330ms (run
 *         46012256221) — 60s is ≥3x headroom, 300s suite ≥2.5x. The inline
 *         raise is required because bun prefers the inline third argument
 *         over the runner's --timeout. No test deleted, no assertion loosened.
 * v1.1.0: H14 negative coverage (design
 *         docs/designs/2026-09-16-upgrade-target-realpath-guard-design.md,
 *         tickets T-20260916-006/-007): a symlink resolving to the workspace
 *         root must hit the root guard via fs.realpathSync canonicalization;
 *         outside-Projects targets must fail closed without explicit consent
 *         (EOF/n abort exit 1; 'y' or --yes passes the guard into pre-flight);
 *         inside-Projects targets never prompt; a missing target still errors
 *         before canonicalization. Symlink cases skip gracefully where the
 *         platform cannot create symlinks (Windows CI without privileges).
 *
 * @version 1.2.0
 */
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { rmdirIfEmpty } from '../helpers/rmdir-if-empty';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');

describe('root-target guards (incident 2026-09-12)', () => {
  beforeAll(() => {
    // `Projects/` is gitignored (.gitignore: `/*/  Projects`), so it does not
    // exist on a fresh checkout (CI, new clones). The next test's pre-flight
    // path assumes it already exists to fail fast on the "already exists"
    // check; without it, new-project.ts falls through and runs a REAL scaffold
    // (bun install, graft index build with a tree-sitter-cli download) that
    // takes well over the 30s test/file timeout — the CI TIMEOUT this guards
    // against. Creating an empty Projects/ here restores the documented
    // fast-fail pre-flight path deterministically, on any machine.
    if (!existsSync(join(workspaceRoot, 'Projects'))) {
      mkdirSync(join(workspaceRoot, 'Projects'), { recursive: true });
      // T-20261104-003: we just created the parent — keep it NON-EMPTY for the
      // suite's duration so the concurrently running hygiene pin never observes
      // the deceptive empty-parent state mid-run. Removed again in afterAll.
      writeFileSync(join(workspaceRoot, 'Projects', '.target-guard-sentinel'), 'project-target-guards fixture — removable\n');
    }
  });

  afterAll(() => {
    // T-20261104-003: never leave the parent we may have created behind on a
    // fresh checkout — drop the sentinel, then the parent if (and only if) it is
    // empty. On a dev machine with a populated Projects/ both steps are no-ops.
    rmSync(join(workspaceRoot, 'Projects', '.target-guard-sentinel'), { force: true });
    rmdirIfEmpty(join(workspaceRoot, 'Projects'));
  });

  test('upgrade-project.ts rejects the workspace ROOT as <project-path>', () => {
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', '.'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('workspace ROOT');
    expect(out).toContain('L0, not a project');
  }, 60000);

  test('new-project.ts resolves bare names under Projects/ (existence pre-flight path)', () => {
    // The name `.` resolves to <root>/Projects. beforeAll() above guarantees
    // it exists (it's gitignored, so a fresh checkout won't have it) — so the
    // pre-flight fails fast with the resolved path BEFORE any scaffold side
    // effects run. Under pre-1.16.0 behavior the message would have named the
    // workspace root.
    const result = spawnSync(
      'bun',
      ['scripts/new-project.ts', '.', '--variant', 'co-develop'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('Directory already exists');
    expect(out).toContain(join(workspaceRoot, 'Projects'));
  }, 60000);

  test('new-project.ts rejects targets that escape the workspace', () => {
    // An absolute path-like name resolves outside the workspace — the containment
    // guard must reject it before any filesystem work.
    const result = spawnSync(
      'bun',
      ['scripts/new-project.ts', '/tmp/project-target-guard-escape', '--variant', 'co-develop'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('escapes the workspace');
  }, 60000);

  test('reflect-skill-graph-to-project.ts rejects the workspace ROOT', () => {
    const result = spawnSync(
      'bun',
      ['tests/reflect-skill-graph-to-project.ts', '.', 'co-develop'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 30000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('workspace ROOT');
  }, 60000);
});

// ── H14 negative coverage (design 2026-09-16-upgrade-target-realpath-guard) ────

/** Recursively count files under dir (descends into .git — the fixture's only content). */
function countFiles(dir: string): number {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countFiles(join(dir, entry.name));
    else count += 1;
  }
  return count;
}

describe('upgrade-project realpath + outside-Projects guards (H14)', () => {
  const uid = `upgrade-guard-${process.pid}-${Date.now().toString(36)}`;
  // Outside fixture: a REAL git repo under tests/.temp/ (gitignored), so the run
  // would otherwise proceed past every pre-flight check — only the guard stops it.
  const outsideDir = join(workspaceRoot, 'tests', '.temp', uid);
  const outsideCanonical = () => realpathSync(outsideDir);
  // Inside fixture: an existing but non-git dir under Projects/ — past the guard
  // (which must NOT prompt), stopped fast by the git-repo check.
  const insideDir = join(workspaceRoot, 'Projects', `.${uid}-inside`);
  // Symlink fixture: Projects/<link> -> workspaceRoot. --dry-run is deliberate
  // belt-and-suspenders: the guard fires before any mode check, and if it ever
  // regressed, this run degrades to a no-write dry-run instead of a live
  // whole-tree delivery into the root.
  const linkPath = join(workspaceRoot, 'Projects', `.${uid}-link`);
  let canSymlink = false;

  beforeAll(() => {
    mkdirSync(outsideDir, { recursive: true });
    // Fixture-suite self-assertion (spec 2026-11-09-repo-integrity-mode1-detector-design
    // §3.5): FM1 first — a hostile caller env fails LOUDLY here, before the git init
    // below could be redirected into the workspace checkout (2026-11-09 incident class).
    assertCallerEnvSafeForGitFixtures(outsideDir);
    // T-20261104-003: parent + first child are created back-to-back so the
    // empty-parent window between them stays at zero (the git init below is
    // the slow step and must not sit inside that window).
    mkdirSync(join(workspaceRoot, 'Projects'), { recursive: true });
    mkdirSync(insideDir, { recursive: true });
    const init = spawnSync('git', ['init', '-q', outsideDir], { encoding: 'utf-8' });
    if (init.status !== 0) throw new Error(`git init failed for guard fixture: ${init.stderr}`);
    // FM2 — end-to-end proof the fixture repo resolves INSIDE the fixture root.
    assertFixtureGitIdentity(outsideDir);
    try {
      symlinkSync(workspaceRoot, linkPath, 'dir');
      canSymlink = true;
    } catch {
      // Windows CI without symlink privileges — symlink cases skip gracefully.
      canSymlink = false;
    }
  });

  afterAll(() => {
    // The link is a symlink: rmSync unlinks it without touching its target.
    if (existsSync(linkPath)) rmSync(linkPath, { force: true });
    if (existsSync(insideDir)) rmSync(insideDir, { recursive: true, force: true });
    if (existsSync(outsideDir)) rmSync(outsideDir, { recursive: true, force: true });
    // T-20261104-003: the parent is swept only when this suite emptied it —
    // never when a real fleet checkout (or the first describe's sentinel) fills it.
    rmdirIfEmpty(join(workspaceRoot, 'Projects'));
  });

  test('symlink resolving to the workspace ROOT hits the root guard (canonicalization)', () => {
    if (!canSymlink) return; // platform cannot create symlinks — skip gracefully
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', `Projects/.${uid}-link`, '--dry-run'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('workspace ROOT');
    expect(out).toContain('L0, not a project');
  }, 60000);

  test('outside-Projects with closed stdin (EOF) aborts with exit 1 before pre-flight', () => {
    const before = countFiles(outsideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', outsideDir],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: '' }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('WARN: Target is outside');
    // The prompt names the CANONICAL target.
    expect(out).toContain(outsideCanonical());
    expect(out).toContain('Outside-Projects target refused');
    expect(out).toContain('--yes');
    // Aborted at the guard — pre-flight never ran.
    expect(out).not.toContain('template-version.txt not found');
    // No delivery happened.
    expect(countFiles(outsideDir)).toBe(before);
  }, 60000);

  test('outside-Projects with stdin "n" aborts with exit 1 before pre-flight', () => {
    const before = countFiles(outsideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', outsideDir],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: 'n\n' }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('Outside-Projects target refused');
    expect(out).not.toContain('template-version.txt not found');
    expect(countFiles(outsideDir)).toBe(before);
  }, 60000);

  test('outside-Projects with stdin "y" passes the guard into pre-flight', () => {
    const before = countFiles(outsideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', outsideDir],
      // Two 'y' lines: first answers the guard confirm, second answers the
      // missing-template-version.txt confirm — then variant detection hard-errors
      // BEFORE any delivery pass. Reaching that error proves the gate passed.
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: 'y\ny\n' }
    );
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).not.toContain('Outside-Projects target refused');
    expect(out).toContain('Could not detect variant');
    expect(result.status).toBe(1);
    expect(countFiles(outsideDir)).toBe(before);
  }, 60000);

  test('outside-Projects with --yes passes the guard without prompting', () => {
    const before = countFiles(outsideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', outsideDir, '--yes'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: '' }
    );
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).not.toContain('Outside-Projects target refused');
    expect(out).not.toContain('Proceed with upgrade into');
    expect(out).toContain('Could not detect variant');
    expect(result.status).toBe(1);
    expect(countFiles(outsideDir)).toBe(before);
  }, 60000);

  test('outside-Projects dry-run --yes never waits for an open stdin', async () => {
    // A CI harness may leave stdin open indefinitely. The existing --yes
    // consent token must suppress both prompts without relaxing the guard.
    const before = countFiles(outsideDir);
    const child = spawn('bun', ['scripts/upgrade-project.ts', outsideDir, '--dry-run', '--yes'], {
      cwd: workspaceRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    const result = await new Promise<number | null>((resolveExit, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error('dry-run waited for open stdin')); }, 30000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('close', code => { clearTimeout(timer); resolveExit(code); });
    });
    expect(result).toBe(1); // no variant marker; reaches the preflight error
    expect(output).toContain('WARN: Target is outside');
    expect(output).toContain('Could not detect variant');
    expect(output).not.toContain('Proceed with upgrade into');
    expect(output).not.toContain('Outside-Projects target refused');
    expect(countFiles(outsideDir)).toBe(before);
  }, 60000);

  test('inside-Projects target never prompts the outside confirm (proceeds silently to pre-flight)', () => {
    // The fixture lives under Projects/, i.e. inside the workspace's own git
    // work tree, so the git-repo check passes and the run continues into
    // pre-flight — which is exactly the point: with empty stdin it reaches the
    // missing-template-version.txt optional prompt (EOF → declined) WITHOUT any
    // outside-target warning or confirm anywhere. The outside guard must stay
    // silent for in-Projects targets.
    // DEC-20261107-01 (fleet membership SSOT): the fixture is a NON-member
    // (dot-prefixed name, not Projects/co-*), so the default membership
    // refusal would fire — --allow-non-member is the sanctioned override,
    // which emits a WARN row and proceeds into pre-flight exactly as before.
    // T-20261207-020: the declined missing-baseline prompt is now a REFUSAL
    // (exit 1 + framing + no-write assurance), not the old bare "Aborted."
    // exit 0 that a scripted caller read as success.
    const before = countFiles(insideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', insideDir, '--allow-non-member'],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: '' }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('is not a fleet member (docs/fleet-membership.json, DEC-20261107-01)');
    expect(out).toContain('WARNING: template-version.txt not found');
    expect(out).toContain('no upgrade baseline, refusing the upgrade.');
    expect(out).toContain('project files were not modified.');
    expect(out).not.toContain('WARN: Target is outside');
    expect(out).not.toContain('Proceed with upgrade into');
    expect(out).not.toContain('Outside-Projects target refused');
    expect(countFiles(insideDir)).toBe(before);
  }, 60000);

  test('inside-Projects NON-MEMBER target refused by default (fleet membership SSOT, DEC-20261107-01)', () => {
    // Design docs/designs/2026-11-07-fleet-membership-ssot-design.md §6.2: an
    // inside-Projects target that is not a fleet member is refused in every
    // mode — the refusal names the registry + DEC and the override flag, and
    // fires BEFORE the git-repo / template-version prompts.
    const before = countFiles(insideDir);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', insideDir],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000, input: '' }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('is not a fleet member (docs/fleet-membership.json, DEC-20261107-01)');
    expect(out).toContain('--allow-non-member');
    expect(out).not.toContain('WARNING: template-version.txt not found');
    expect(out).not.toContain('WARN: Target is outside');
    expect(countFiles(insideDir)).toBe(before);
  }, 60000);

  test('missing target still errors before canonicalization (not-found message unchanged)', () => {
    const missing = join(workspaceRoot, `definitely-not-here-${uid}`);
    const result = spawnSync(
      'bun',
      ['scripts/upgrade-project.ts', missing],
      { cwd: workspaceRoot, encoding: 'utf-8', timeout: 60000 }
    );
    expect(result.status).toBe(1);
    const out = (result.stderr ?? '') + (result.stdout ?? '');
    expect(out).toContain('Project directory not found');
    expect(out).toContain(missing);
  }, 60000);
});
