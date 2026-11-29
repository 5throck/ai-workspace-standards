/**
 * Regression tests for dev-sync 1.57.0 session-block pre-existing exclusion
 * (spec docs/designs/2026-11-29-session-block-preexisting-exclusion-design.md,
 * ticket T-20261129-025).
 *
 * Defect — step 2's session-block `## Changes` list was built from a raw
 * `git status --short` captured at block-write time, so files that were
 * untracked or tracked-modified BEFORE the session started (leftovers of an
 * earlier session or an upgrade wave) were recorded as this session's changes.
 * Observed in co-consult PR #142's memory/2026-11-29.md (merge 7d3eb08f): the
 * T-20261129-018 block lists wave-delivered lib files the session's predecessor
 * left untracked.
 *
 * Fix shape — the block's list excludes the S0 pre-run dirty set minus the
 * agent's task-staged set (s0Paths \ agentStagedAtStart): staged task work and
 * anything that became dirty after S0 stay listed; untracked leftovers and
 * unstaged residue are dropped. Fail-open on unreadable S0 or index (empty
 * exclusion ⇒ the pre-1.57.0 list-everything behavior); a fully-excluded run
 * degrades to the pre-existing "- N/A" default.
 *
 * Test shape: dev-sync.ts is a monolithic top-level-await script (not
 * import-safe), so — like tests/unit/dev-sync-rerun-hygiene.test.ts (harness B)
 * — these tests slice the REAL step-2 block out of scripts/dev-sync.ts at run
 * time, prepend a prelude that recomputes the production free variables
 * (s0Paths / snapshotFailed / agentStagedAtStart, same command shapes as the
 * production pre-flight), and execute the verbatim production code with `bun`
 * against scratch git repos under tests/.temp/ (gitignored).
 *
 * @version 1.0.0
 */
import { describe, test, expect, afterEach } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const workspaceRoot = path.resolve(import.meta.dir, '..', '..');
const devSyncPath = path.join(workspaceRoot, 'scripts', 'dev-sync.ts');
const gitStatusLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'git-status.ts');
const unionVerifyPath = path.join(workspaceRoot, 'scripts', 'helpers', 'memory-union-verify.ts');
const scratchRoot = path.join(workspaceRoot, 'tests', '.temp', 'session-block-preexisting-test');

// ── Harness: verbatim step-2 memory session block ────────────────────────────

const MEMORY_BLOCK_START = '// Use local calendar date, not toISOString() (which is UTC)';
const MEMORY_BLOCK_END = '// 2. Update MEMORY.md index';

function extractMemoryBlock(): string {
  const src = fs.readFileSync(devSyncPath, 'utf-8');
  const start = src.indexOf(MEMORY_BLOCK_START);
  const end = src.indexOf(MEMORY_BLOCK_END);
  if (start === -1 || end === -1 || start >= end) {
    throw new Error(
      `Cannot locate the step-2 memory block in scripts/dev-sync.ts (start=${start}, end=${end}) — ` +
      `the block markers "${MEMORY_BLOCK_START}" / "${MEMORY_BLOCK_END}" moved; update this test.`,
    );
  }
  return src.slice(start, end);
}

function buildMemoryDriver(block: string): string {
  return [
    `import { $ } from 'bun';`,
    `import * as nodeFs from 'node:fs';`,
    `const fs = nodeFs;`,
    `import * as nodePath from 'node:path';`,
    `const path = nodePath;`,
    `import { parseStatusPorcelain } from ${JSON.stringify(gitStatusLibPath)};`,
    `const GREEN = '\\x1b[32m';`,
    `const RED = '\\x1b[31m';`,
    `const YELLOW = '\\x1b[33m';`,
    `const CYAN = '\\x1b[36m';`,
    `const DIM = '\\x1b[2m';`,
    `const RESET = '\\x1b[0m';`,
    `const msg = process.env.DRIVER_MSG || 'test: default subject';`,
    // Production free variables, recomputed with the production pre-flight
    // command shapes. DRIVER_SNAPSHOT_FAIL forces the fail-open path;
    // DRIVER_CREATE_AFTER_S0 creates a file between the S0 snapshot and the
    // block's own status capture (the deterministic post-S0 shape).
    `let s0Paths = new Set<string>();`,
    `let snapshotFailed = false;`,
    `try {`,
    `  const s0Res = await $\`git status --porcelain=v1 -z -uall\`.quiet().nothrow();`,
    `  if (s0Res.exitCode !== 0) throw new Error(s0Res.stderr.toString());`,
    `  s0Paths = parseStatusPorcelain(s0Res.stdout.toString());`,
    `} catch {`,
    `  snapshotFailed = true;`,
    `}`,
    `if (process.env.DRIVER_SNAPSHOT_FAIL === '1') snapshotFailed = true;`,
    `if (process.env.DRIVER_CREATE_AFTER_S0) nodeFs.writeFileSync(process.env.DRIVER_CREATE_AFTER_S0, 'after-s0\\n');`,
    `let agentStagedAtStart = null;`,
    `if (process.env.DRIVER_SNAPSHOT_FAIL !== '1') {`,
    `  const stagedRes = await $\`git diff --cached --name-only -z\`.quiet().nothrow();`,
    `  if (stagedRes.exitCode === 0) agentStagedAtStart = stagedRes.stdout.toString().split('\\0').filter(Boolean);`,
    `}`,
    `import * as __unionVerify from ${JSON.stringify(unionVerifyPath)};`,
    `const parseBlocks = __unionVerify.parseBlocks;`,
    `const owedBlocks = (__unionVerify as any).owedBlocks ?? (() => []);`,
    '',
    '// ── verbatim dev-sync step-2 memory block below ──',
    block,
  ].join('\n');
}

interface ScratchRepo { root: string; run(args: string[]): { exitCode: number; out: string } }

function makeScratchRepo(name: string): ScratchRepo {
  const root = path.join(scratchRoot, name);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const run = (args: string[]) => {
    const p = Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    return { exitCode: p.exitCode ?? 0, out: p.stdout.toString() + p.stderr.toString() };
  };
  run(['init', '-q', '.']);
  run(['config', 'user.email', 'test@example.com']);
  run(['config', 'user.name', 'test']);
  return { root, run };
}

function runMemoryDriver(
  repo: ScratchRepo,
  msg: string,
  env: Record<string, string> = {},
): { exitCode: number; stdout: string } {
  const driverPath = path.join(repo.root, '.driver-memory.ts');
  fs.writeFileSync(driverPath, buildMemoryDriver(extractMemoryBlock()));
  const proc = Bun.spawnSync([process.execPath, driverPath], {
    cwd: repo.root,
    env: { ...process.env, TZ: 'UTC', DRIVER_MSG: msg, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { exitCode: proc.exitCode ?? -1, stdout: proc.stdout.toString() + proc.stderr.toString() };
}

/** Day-log date pinned to UTC — matches the driver's TZ=UTC execution env. */
function localDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'UTC' });
}

function readDayLog(repo: ScratchRepo): string {
  return fs.readFileSync(path.join(repo.root, 'memory', `${localDate()}.md`), 'utf-8');
}

/** The block's `## Changes` body (lines between the heading and `## Decisions`). */
function changesBody(content: string): string {
  const m = content.match(/^## Changes\s*$([\s\S]*?)^## Decisions/m);
  if (!m) throw new Error('No ## Changes section found in the day log');
  return m[1] ?? '';
}

function listsPath(body: string, file: string): boolean {
  return body.includes(`- \`${file}\``);
}

afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

describe('dev-sync 1.57.0: session block excludes pre-existing tree state (T-20261129-025)', () => {
  test('P-T1 (a): pre-existing untracked file excluded; staged session edit recorded', () => {
    const repo = makeScratchRepo('pt1');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    // Pre-existing: an earlier session left junk.txt untracked in the tree.
    fs.writeFileSync(path.join(repo.root, 'junk.txt'), 'leftover\n');
    // Session work: modify base.txt and stage it (sync skill step 0).
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v2\n');
    repo.run(['add', 'base.txt']);

    const result = runMemoryDriver(repo, 'test: preexisting untracked excluded');

    expect(result.exitCode).toBe(0);
    const body = changesBody(readDayLog(repo));
    expect(listsPath(body, 'junk.txt')).toBe(false);
    expect(listsPath(body, 'base.txt')).toBe(true);
  });

  test('P-T2 (b): file created AFTER the S0 snapshot is recorded', () => {
    const repo = makeScratchRepo('pt2');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);

    // Driver-hooked creation between the S0 snapshot and the block's own
    // `git status --short` capture — post-S0 ⇒ not in the exclusion set.
    const result = runMemoryDriver(repo, 'test: post-s0 creation recorded', {
      DRIVER_CREATE_AFTER_S0: 'fresh.txt',
    });

    expect(result.exitCode).toBe(0);
    const body = changesBody(readDayLog(repo));
    expect(listsPath(body, 'fresh.txt')).toBe(true);
  });

  test('P-T3 (c): pre-existing tracked-modified (unstaged residue) excluded; staged modification recorded', () => {
    const repo = makeScratchRepo('pt3');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    fs.writeFileSync(path.join(repo.root, 'other.txt'), 'o1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    // Pre-existing residue: other.txt modified, deliberately NOT staged (it is
    // excluded from the commit by scoped staging — the block must not list it).
    fs.writeFileSync(path.join(repo.root, 'other.txt'), 'o2\n');
    // Session work: base.txt modified and staged.
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v2\n');
    repo.run(['add', 'base.txt']);

    const result = runMemoryDriver(repo, 'test: unstaged residue excluded');

    expect(result.exitCode).toBe(0);
    const body = changesBody(readDayLog(repo));
    expect(listsPath(body, 'other.txt')).toBe(false);
    expect(listsPath(body, 'base.txt')).toBe(true);
  });

  test('P-T4 (d): session-modified tracked file staged at start is recorded', () => {
    const repo = makeScratchRepo('pt4');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    // Session work only: modify a tracked file and stage it before the run.
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v2\n');
    repo.run(['add', 'base.txt']);

    const result = runMemoryDriver(repo, 'test: staged modification recorded');

    expect(result.exitCode).toBe(0);
    const body = changesBody(readDayLog(repo));
    expect(listsPath(body, 'base.txt')).toBe(true);
  });

  test('P-T5: snapshot failure fails open — pre-existing junk still listed (pre-1.57.0 behavior pinned)', () => {
    const repo = makeScratchRepo('pt5');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    fs.writeFileSync(path.join(repo.root, 'junk.txt'), 'leftover\n');

    const result = runMemoryDriver(repo, 'test: fail-open on snapshot failure', {
      DRIVER_SNAPSHOT_FAIL: '1',
    });

    expect(result.exitCode).toBe(0);
    const body = changesBody(readDayLog(repo));
    expect(listsPath(body, 'junk.txt')).toBe(true);
  });

  test('P-T6: junk-only tree (nothing staged) degrades gracefully to the - N/A default', () => {
    const repo = makeScratchRepo('pt6');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    fs.writeFileSync(path.join(repo.root, 'junk.txt'), 'leftover\n');

    const result = runMemoryDriver(repo, 'test: no-tree-change run');

    expect(result.exitCode).toBe(0);
    expect(changesBody(readDayLog(repo))).toContain('- N/A');
    expect(changesBody(readDayLog(repo))).not.toContain('junk.txt');
  });
});
