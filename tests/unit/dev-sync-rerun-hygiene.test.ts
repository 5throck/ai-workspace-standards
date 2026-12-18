/**
 * Regression tests for dev-sync 1.50.0 re-run hygiene (spec
 * docs/designs/2026-11-17-root-machinery-batch-design.md §2, ticket
 * U-20261116-012 defects 1+2).
 *
 * Defect 1 (B1) — ignore-aware promotion staging: a plain `git add` refuses an
 * explicitly named ignored path even when the path is TRACKED (verified on git
 * 2.56.1 — the .zcode/config.json class; `.gitignore` negations cannot fix it,
 * a negation cannot re-include a file under an excluded parent). The step-6.5
 * promotion sweep's batched add therefore exited 1 and the catch killed the
 * whole sync. The fix classifies the sweep set with two batched queries
 * (`git ls-files -z`, `git check-ignore --no-index` in line mode — two git
 * 2.56.1 behaviors the design's sketch missed: default check-ignore silently
 * excludes TRACKED paths from its report, exactly the class to find, so
 * `--no-index` is required; and `-z` is only meaningful with `--stdin` and
 * fatals 128 in the argv form) and partitions:
 *   tracked ∩ ignored  → `git add -f`, one DIM log line per path;
 *   untracked ∩ ignored → WARN + skip (never force-added);
 *   everything else     → the plain batch add, unchanged.
 *
 * Defect 2 (B2) — branch-keyed session-block replace: step 2's memory session
 * block gains a leading `<!-- dev-sync:session branch=<branch> -->` marker and
 * a same-branch same-day re-run REPLACES the marker-plus-block segment (through
 * the next `\n---\n` boundary or EOF) instead of appending a near-duplicate —
 * the old idempotency check keyed on the exact commit subject, which misses
 * whenever the derived subject differs between attempts (the normal case).
 * Legacy markerless blocks keep the exact-subject skip + plain append.
 * (v1.3.0, U-20261208-001: the skip now ADOPTS an unlanded markerless
 * same-subject ("rich") block by inserting this branch's marker — the pipeline
 * must never land its own block without the marker — and only appends beside a
 * block that already exists on the merge base, see B-T7/B-T7b. v1.2.0,
 * T-20261207-017: the skip was marker-scoped — a markerless same-subject block
 * no longer suppressed this branch's block.)
 *
 * Test shape: dev-sync.ts is a monolithic top-level-await script (not
 * import-safe), so — like tests/unit/dev-sync-scoped-staging-deletion.test.ts —
 * these tests slice the REAL blocks out of scripts/dev-sync.ts at run time,
 * prepend a minimal prelude, and execute the verbatim production code with
 * `bun` against scratch git repos under tests/.temp/ (gitignored).
 *
 * Reachability notes for the synthetic states:
 * - B-T2 (untracked ∩ ignored in the sweep): `git status` never lists ignored
 *   paths, so this class is only reachable when the path is NOT ignored at S1
 *   (it joins committable as a pipeline output) and the ignore rule arrives
 *   between S1 and the add — the ensureGitignoreCoverage-then-output channel.
 *   The driver's `$` wrapper makes that race deterministic by appending the
 *   pattern when the block reaches its `git check-ignore` call.
 * - B-T4 (tracked ∩ ignored, absent branch): the worktree deletion must happen
 *   AFTER the S0 snapshot (bytes captured) so the S0∩S1 content-overlap
 *   classifier routes the deletion into committable — same deterministic-race
 *   shape as the deletion test's T4 ghost.
 *
 * B-T8 additionally pins the memory-union-verify v1.3.0 compat: a leading
 * single-line HTML comment (the marker) does not fail the block-start
 * well-formedness rule, while prose still does.
 *
 * @version 1.3.0 (1.3.0, U-20261208-001: the rich-block skip path adopts an
 *          unlanded markerless same-subject block by inserting the branch marker
 *          (B-T7), and never claims a block already landed on the merge base
 *          (B-T7b). 1.2.0, T-20261207-017: step-2 slice start moved to the shared
 *          branch-marker helper region; B-T7 re-pinned to the marker-scoped legacy
 *          skip — a markerless same-subject block no longer suppresses this
 *          branch's block. 1.1.0: memory-driver prelude gains the T-20261129-025
 *          free variables — s0Paths/snapshotFailed/agentStagedAtStart recomputed
 *          with production command shapes, plus DRIVER_SNAPSHOT_FAIL and
 *          DRIVER_CREATE_AFTER_S0 hooks; every pre-1.1.0 case unchanged.)
 */
import { describe, test, expect, afterEach } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const workspaceRoot = path.resolve(import.meta.dir, '..', '..');
const devSyncPath = path.join(workspaceRoot, 'scripts', 'dev-sync.ts');
const gitStatusLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'git-status.ts');
const specLandingLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'spec-landing.ts');
const unionVerifyPath = path.join(workspaceRoot, 'scripts', 'helpers', 'memory-union-verify.ts');
const scratchRoot = path.join(workspaceRoot, 'tests', '.temp', 'rerun-hygiene-test');

// ── Harness A: verbatim step-6.5 scoped-staging block (B1 tests) ─────────────

const STAGING_BLOCK_START = '// 6.5 Scoped staging';
// T-20261028-012: step 6.9 sits between the staging block and the sync-context
// tmp write, so the slice ends where step 6.9 begins.
const STAGING_BLOCK_END = '// ── Step 6.9 — final message composition';

function extractStagingBlock(): string {
  const src = fs.readFileSync(devSyncPath, 'utf-8');
  const start = src.indexOf(STAGING_BLOCK_START);
  const end = src.indexOf(STAGING_BLOCK_END);
  if (start === -1 || end === -1 || start >= end) {
    throw new Error(
      `Cannot locate the step 6.5 block in scripts/dev-sync.ts (start=${start}, end=${end}) — ` +
      `the block markers "${STAGING_BLOCK_START}" / "${STAGING_BLOCK_END}" moved; update this test.`,
    );
  }
  return src.slice(start, end);
}

/**
 * Prelude for the staging block. DRIVER_WATCH_IGNORE holds a directory pattern
 * (e.g. `out/`) that is appended to .gitignore the moment the block reaches its
 * `git check-ignore` call — the deterministic S1→add ignore-rule arrival race.
 * DRIVER_DELETE holds a worktree path removed right after the S0 snapshot (and
 * its byte capture), so the content-overlap classifier routes the deletion into
 * committable and the path lands in the absent branch.
 */
function buildStagingDriver(block: string): string {
  return [
    `import { $ as bun$ } from 'bun';`,
    `import * as nodeFs from 'node:fs';`,
    `const fs = nodeFs;`,
    `import { parseCachedNameStatus, parseStatusPorcelain, parseTrackedWorktreeChanges } from ${JSON.stringify(gitStatusLibPath)};`,
    // T-20261117-015: the slice now extends through the new step 6.55 (it sits
    // between the soak else-block and the step-6.9 marker), so the driver needs the
    // spec-landing free variables the gate references.
    `import { SPEC_REGISTRY_PATH, danglingSpecRefs, parseRegistryEntries, requiredPathsForEntry } from ${JSON.stringify(specLandingLibPath)};`,
    `const GREEN = '\\x1b[32m';`,
    `const RED = '\\x1b[31m';`,
    `const YELLOW = '\\x1b[33m';`,
    `const CYAN = '\\x1b[36m';`,
    `const DIM = '\\x1b[2m';`,
    `const RESET = '\\x1b[0m';`,
    `const WATCH_IGNORE = process.env.DRIVER_WATCH_IGNORE || '';`,
    `const DELETE_AFTER_S0 = process.env.DRIVER_DELETE || '';`,
    // Delegates every invocation to the real Bun shell, logging a call marker so
    // tests can pin "no extra git calls on the happy path beyond the two
    // classification queries" (B-T3). When WATCH_IGNORE is armed, the ignore
    // pattern is appended to .gitignore right before the check-ignore
    // classification query runs.
    `const $ = (ss: TemplateStringsArray, ...vs: unknown[]) => {`,
    `  const cmd = ss.join('');`,
    `  console.log('[driver-call] ' + cmd);`,
    `  if (WATCH_IGNORE && cmd.startsWith('git check-ignore')) {`,
    `    nodeFs.appendFileSync('.gitignore', WATCH_IGNORE + '\\n');`,
    `  }`,
    `  return bun$(ss, ...vs);`,
    `};`,
    // S0 snapshot — same command shape as dev-sync's pre-flight snapshot, plus
    // the per-path byte capture (production v1.43.0 behavior).
    `let s0Paths = new Set<string>();`,
    `const s0Content = new Map<string, string>();`,
    `let snapshotFailed = false;`,
    `try {`,
    `  const s0Res = await bun$\`git status --porcelain=v1 -z -uall\`.quiet().nothrow();`,
    `  if (s0Res.exitCode === 0) s0Paths = parseStatusPorcelain(s0Res.stdout.toString());`,
    `  for (const p of s0Paths) {`,
    `    try { s0Content.set(p, nodeFs.readFileSync(p, 'utf-8')); } catch { /* absent at S0 */ }`,
    `  }`,
    `} catch {`,
    `  snapshotFailed = true;`,
    `}`,
    `if (DELETE_AFTER_S0) nodeFs.rmSync(DELETE_AFTER_S0, { force: true });`,
    `const scopedStaging = process.env.SYNC_SCOPED_STAGING === '1';`,
    // T-20261117-015: the honor set is a step-6.5 free variable — no honor opt-in
    // under test here, so the prelude supplies the empty set.
    `const honorSet = new Set<string>();`,
    '',
    '// ── verbatim dev-sync step 6.5 block below ──',
    block,
  ].join('\n');
}

interface ScratchRepo { root: string; run(args: string[]): { exitCode: number; out: string }; }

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

function runStagingDriver(repo: ScratchRepo, env: Record<string, string> = {}): { exitCode: number; stdout: string } {
  const driverPath = path.join(repo.root, '.driver.ts');
  fs.writeFileSync(driverPath, buildStagingDriver(extractStagingBlock()));
  const proc = Bun.spawnSync([process.execPath, driverPath], {
    cwd: repo.root,
    env: { ...process.env, TZ: 'UTC', SYNC_SCOPED_STAGING: '1', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { exitCode: proc.exitCode ?? -1, stdout: proc.stdout.toString() + proc.stderr.toString() };
}

// ── Harness B: verbatim step-2 memory session block (B2 tests) ───────────────

const MEMORY_BLOCK_START = '// ── Session-block branch-marker helpers';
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
    // T-20261129-025: the step-2 block now consumes the pre-flight S0 snapshot
    // (s0Paths / snapshotFailed) and the start-of-run staged set
    // (agentStagedAtStart) — free variables computed BEFORE the sliced region
    // in production. The prelude recomputes them from the scratch repo with the
    // same command shapes as the production pre-flight, so tests control them
    // by arranging the repo before the driver runs; DRIVER_SNAPSHOT_FAIL
    // forces the fail-open path, DRIVER_CREATE_AFTER_S0 creates a file between
    // the S0 snapshot and the block's own status capture (the deterministic
    // post-S0 shape).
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
    // T-20261118-003: the step-2 replace path consults the union gate's debt
    // inventory (owedBlocks) and classifies segments with parseBlocks — both
    // free variables the verbatim block references. The namespace fallback
    // keeps the harness EXECUTABLE against pre-1.5.0 helpers (the DL-T1 RED
    // run slices the pre-fix block, which never calls owedBlocks); post-fix a
    // wiring regression that drops the export turns DL-T1/T3/T4 red on
    // content, not on import errors.
    `import * as __unionVerify from ${JSON.stringify(unionVerifyPath)};`,
    `const parseBlocks = __unionVerify.parseBlocks;`,
    `const owedBlocks = (__unionVerify as any).owedBlocks ?? (() => []);`,
    '',
    '// ── verbatim dev-sync step-2 memory block below ──',
    block,
  ].join('\n');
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

/** Day-log date pinned to UTC — the bun test runner executes test files with
 * TZ=UTC (observed: a child spawned from the test computes the host-local date,
 * the test process does not), so both the driver and this helper must agree on
 * one explicit zone or the day-log filename disagrees between them. */
function localDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'UTC' });
}

function readDayLog(repo: ScratchRepo): string {
  return fs.readFileSync(path.join(repo.root, 'memory', `${localDate()}.md`), 'utf-8');
}

function countHeadings(content: string, heading: string): number {
  return (content.match(new RegExp(`^${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'gm')) ?? []).length;
}

afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

// ── B1 tests ──────────────────────────────────────────────────────────────────

describe('dev-sync 1.50.0 B1: ignore-aware promotion staging (step 6.5 block)', () => {
  test('B-T1: tracked-but-ignored dirty path → staged via -f, DIM log line, sync completes', () => {
    const repo = makeScratchRepo('bt1');
    fs.mkdirSync(path.join(repo.root, 'dir'));
    fs.writeFileSync(path.join(repo.root, 'dir', 'config.json'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    // The file becomes ignored AFTER it was committed — the tracked-status
    // intent wins. .gitignore itself stays untracked (residual, harmless).
    fs.writeFileSync(path.join(repo.root, '.gitignore'), 'dir/\n');
    fs.writeFileSync(path.join(repo.root, 'dir', 'config.json'), 'v2\n');
    // Ground truth: a plain explicit add of the tracked-but-ignored path is refused.
    expect(repo.run(['add', 'dir/config.json']).exitCode).not.toBe(0);
    // Production channel: `git add -u` stages tracked-but-ignored edits — this is
    // how the path reaches committable (taskStaged).
    expect(repo.run(['add', '-u', 'dir/config.json']).exitCode).toBe(0);

    const result = runStagingDriver(repo);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('tracked-but-ignored: staged with -f (dir/config.json)');
    expect(repo.run(['status', '--porcelain']).out).toContain('M  dir/config.json');
  });

  test('B-T2: untracked-ignored pipeline output becomes ignored mid-block → WARN + skip, exit 0', () => {
    const repo = makeScratchRepo('bt2b');
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'x\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);

    // Driver pre-step creates the pipeline output right after the S0 snapshot
    // (armed via DRIVER_WATCH_IGNORE's sibling hook in buildStagingDriver? No —
    // the output creation is folded into the wrapper's first git call.)
    const driverPath = path.join(repo.root, '.driver.ts');
    const prelude = buildStagingDriver(extractStagingBlock()).replace(
      `if (DELETE_AFTER_S0) nodeFs.rmSync(DELETE_AFTER_S0, { force: true });`,
      [
        `if (DELETE_AFTER_S0) nodeFs.rmSync(DELETE_AFTER_S0, { force: true });`,
        `if (process.env.DRIVER_CREATE_OUTPUT) {`,
        `  nodeFs.mkdirSync(nodePath.dirname(process.env.DRIVER_CREATE_OUTPUT), { recursive: true });`,
        `  nodeFs.writeFileSync(process.env.DRIVER_CREATE_OUTPUT, 'pipeline-output\\n');`,
        `}`,
      ].join('\n'),
    ).replace(
      `const DELETE_AFTER_S0 = process.env.DRIVER_DELETE || '';`,
      [
        `const DELETE_AFTER_S0 = process.env.DRIVER_DELETE || '';`,
        `import * as nodePath from 'node:path';`,
      ].join('\n'),
    );
    fs.writeFileSync(driverPath, prelude);
    const proc = Bun.spawnSync([process.execPath, driverPath], {
      cwd: repo.root,
      env: { ...process.env, TZ: 'UTC', SYNC_SCOPED_STAGING: '1', DRIVER_WATCH_IGNORE: 'out/', DRIVER_CREATE_OUTPUT: 'out/generated.txt' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const result = { exitCode: proc.exitCode ?? -1, stdout: proc.stdout.toString() + proc.stderr.toString() };

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('ignored path not staged: out/generated.txt');
    // Never force-added: the path must not be in the index.
    expect(repo.run(['ls-files']).out).not.toContain('out/generated.txt');
  });

  test('B-T3: clean path set → plain batch add, no -f, exactly the two classification queries', () => {
    const repo = makeScratchRepo('bt3');
    fs.writeFileSync(path.join(repo.root, 'src.txt'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    fs.writeFileSync(path.join(repo.root, 'src.txt'), 'v2\n');
    repo.run(['add', 'src.txt']);

    const result = runStagingDriver(repo);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('tracked-but-ignored');
    expect(result.stdout).not.toContain('ignored path not staged');
    expect(repo.run(['status', '--porcelain']).out).toContain('M  src.txt');
    // Classification is exactly two batched queries; the batch add stays plain.
    expect(result.stdout.match(/\[driver-call\] git ls-files/g) ?? []).toHaveLength(1);
    expect(result.stdout.match(/\[driver-call\] git check-ignore/g) ?? []).toHaveLength(1);
    expect(result.stdout).toContain('[driver-call] git add -- ');
    expect(result.stdout).not.toContain('git add -f');
  });

  test('B-T4: tracked-but-ignored worktree-deleted path → -f stages the deletion, exit 0', () => {
    const repo = makeScratchRepo('bt4');
    fs.mkdirSync(path.join(repo.root, 'gone'));
    fs.writeFileSync(path.join(repo.root, 'gone', 'config.json'), 'v1\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    fs.writeFileSync(path.join(repo.root, '.gitignore'), 'gone/\n');
    // The worktree deletion happens AFTER the driver's S0 snapshot so the
    // S0∩S1 content-overlap classifier routes it into committable (absent
    // branch) — the production archive-step channel.
    const result = runStagingDriver(repo, { DRIVER_DELETE: 'gone/config.json' });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('tracked-but-ignored: staged with -f (gone/config.json)');
    expect(repo.run(['status', '--porcelain']).out).toContain('D  gone/config.json');
  });

  test('WARN-soak branch and staged-deletion skip are unchanged in the block source', () => {
    const block = extractStagingBlock();
    expect(block).toContain('git add -A');
    expect(block).toContain('skipping ${skip.length} path(s)');
    expect(block).toContain('git ls-files -z');
    expect(block).toContain('git check-ignore --no-index -- ');
  });
});

// ── B2 tests ──────────────────────────────────────────────────────────────────

describe('dev-sync 1.50.0 B2: branch-keyed session-block replace (step-2 memory block)', () => {
  function makeBranchRepo(name: string, branch: string): ScratchRepo {
    const repo = makeScratchRepo(name);
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'x\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    repo.run(['checkout', '-qb', branch]);
    return repo;
  }

  test('B-T5: same branch, different subject → block replaced, exactly one Session Summary', () => {
    const repo = makeBranchRepo('bt5', 'feature/alpha');

    const run1 = runMemoryDriver(repo, 'chore: run one');
    expect(run1.exitCode).toBe(0);
    let content = readDayLog(repo);
    expect(content).toContain('<!-- dev-sync:session branch=feature/alpha -->');
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    // Marker line sits immediately before the heading.
    expect(content).toMatch(/<!-- dev-sync:session branch=feature\/alpha -->\n## Session Summary/);

    const run2 = runMemoryDriver(repo, 'chore: run two with a much longer derived subject');
    expect(run2.exitCode).toBe(0);
    expect(run2.stdout).toContain("replaced the dev-sync block for branch 'feature/alpha'");
    content = readDayLog(repo);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toContain('run two with a much longer derived subject');
    expect(content).not.toContain('run one');
  });

  test('B-T6: same day, different branch → both blocks present', () => {
    const repo = makeBranchRepo('bt6', 'feature/alpha');
    expect(runMemoryDriver(repo, 'chore: alpha run').exitCode).toBe(0);
    expect(repo.run(['checkout', '-qb', 'feature/beta']).exitCode).toBe(0);
    expect(runMemoryDriver(repo, 'chore: beta run').exitCode).toBe(0);

    const content = readDayLog(repo);
    expect(content).toContain('<!-- dev-sync:session branch=feature/alpha -->');
    expect(content).toContain('<!-- dev-sync:session branch=feature/beta -->');
    expect(countHeadings(content, '## Session Summary')).toBe(2);
    expect(content).toContain('alpha run');
    expect(content).toContain('beta run');
  });

  test('B-T7: legacy markerless rich block → marker emitted (adopted); landed markerless block left byte-identical', () => {
    const repo = makeBranchRepo('bt7', 'feature/alpha');
    const memoryDir = path.join(repo.root, 'memory');
    fs.mkdirSync(memoryDir);
    const legacy = [
      '',
      '---',
      '',
      '## Session Summary',
      'chore: legacy subject',
      '',
      '## Changes',
      '- N/A',
      '',
      '## Decisions',
      '- None',
      '',
      '## Open Issues',
      '- None',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(memoryDir, `${localDate()}.md`), legacy, 'utf8');

    // U-20261208-001: a markerless hand-written ("rich") block with the same
    // subject is this session's own draft. The rich-block skip path now ADOPTS
    // it — the marker is inserted above its heading, exactly as the append path
    // emits it — so the pipeline never lands a markerless session block (the
    // merge gate refused its own artifact with marker_mismatch before this fix).
    const sameSubjectRun = runMemoryDriver(repo, 'chore: legacy subject');
    expect(sameSubjectRun.exitCode).toBe(0);
    let content = readDayLog(repo);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toMatch(/<!-- dev-sync:session branch=feature\/alpha -->\n## Session Summary/);
    expect(content).toContain('chore: legacy subject');
    expect(sameSubjectRun.stdout).toContain("adopted this session's markerless block for branch 'feature/alpha'");
    expect(sameSubjectRun.stdout).not.toContain('legacy same-subject skip NOT applied');
    expect(sameSubjectRun.stdout).not.toContain('already logged');

    // Different subject, marker now present for the branch → replace path
    // (one block per branch per day): the adopted block is replaced, not stacked.
    expect(runMemoryDriver(repo, 'chore: new subject').exitCode).toBe(0);
    content = readDayLog(repo);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toContain('chore: new subject');
    expect(content).not.toContain('chore: legacy subject');
    expect(content).not.toContain('already logged');

    // A third same-branch run replaces our block again (dump the second subject).
    expect(runMemoryDriver(repo, 'chore: third subject').exitCode).toBe(0);
    content = readDayLog(repo);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toContain('chore: third subject');
    expect(content).not.toContain('chore: new subject');
  });

  test('B-T7b: a markerless block already LANDED on the merge base is never claimed', () => {
    const repo = makeBranchRepo('bt7b', 'feature/alpha');
    const memoryDir = path.join(repo.root, 'memory');
    fs.mkdirSync(memoryDir);
    const landed = [
      '',
      '---',
      '',
      '## Session Summary',
      'chore: landed subject',
      '',
      '## Changes',
      '- N/A',
      '',
      '## Decisions',
      '- None',
      '',
      '## Open Issues',
      '- None',
      '',
    ].join('\n');
    const dayLog = path.join(memoryDir, `${localDate()}.md`);
    fs.writeFileSync(dayLog, landed, 'utf8');
    // Land the markerless block on the branch (the merge base of HEAD), so it is
    // history, not this session's draft.
    repo.run(['add', 'memory']);
    repo.run(['commit', '-qm', 'land the markerless block']);

    const run = runMemoryDriver(repo, 'chore: landed subject');
    expect(run.exitCode).toBe(0);
    const content = readDayLog(repo);
    // The landed bytes survive verbatim and the run appends its own marked block.
    // Normalize CRLF: a Windows checkout may convert the committed bytes.
    expect(content.replace(/\r\n/g, "\n").startsWith(landed)).toBe(true);
    expect(countHeadings(content, '## Session Summary')).toBe(2);
    expect(content).toContain('<!-- dev-sync:session branch=feature/alpha -->');
    expect(run.stdout).toContain('legacy same-subject skip NOT applied');
    expect(run.stdout).toContain('<no branch marker>');
  });

  test('B-T8: marker + replaced block passes verifyWellFormed; prose-first block still fails', async () => {
    const { verifyWellFormed } = await import(unionVerifyPath);
    const repo = makeBranchRepo('bt8', 'feature/alpha');
    expect(runMemoryDriver(repo, 'chore: first attempt').exitCode).toBe(0);
    expect(runMemoryDriver(repo, 'chore: second attempt').exitCode).toBe(0);

    const content = readDayLog(repo);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    // All four required sections survive the replace (verify-memory contract).
    for (const section of ['## Session Summary', '## Changes', '## Decisions', '## Open Issues']) {
      expect(content).toContain(section);
    }
    expect(verifyWellFormed({ file: 'day.md', content })).toEqual([]);

    // Two-branch shape is well-formed too (2 blocks, 1 separator, both markers).
    expect(repo.run(['checkout', '-qb', 'feature/beta']).exitCode).toBe(0);
    expect(runMemoryDriver(repo, 'chore: beta run').exitCode).toBe(0);
    const twoBranch = readDayLog(repo);
    expect(verifyWellFormed({ file: 'day.md', content: twoBranch })).toEqual([]);

    // Narrowness pin: a block starting with prose (not a comment, not a heading)
    // still fails the block-start rule.
    const prose = `${content}\n---\n\nsome prose without a heading\n`;
    expect(verifyWellFormed({ file: 'day.md', content: prose }).length).toBeGreaterThan(0);
  });

  test('replace carries the replaced block\'s filled Skills Used section forward verbatim', () => {
    const repo = makeBranchRepo('skills', 'feature/alpha');
    expect(runMemoryDriver(repo, 'chore: run one').exitCode).toBe(0);
    // Agent fills the skeleton between runs (the documented edit-while-open flow).
    const file = path.join(repo.root, 'memory', `${localDate()}.md`);
    const filled = fs.readFileSync(file, 'utf-8').replace(
      'Remove this comment when filled. Unfilled sections are skipped by\nskill-session-review.ts (WARN only on malformed entries).\n-->',
      [
        '- skill: sync',
        '  usage: primary',
        '  outcome: completed',
        '  observations:',
        '    - "filled between runs"',
      ].join('\n'),
    );
    fs.writeFileSync(file, filled, 'utf8');

    expect(runMemoryDriver(repo, 'chore: run two').exitCode).toBe(0);
    const content = fs.readFileSync(file, 'utf-8');
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toContain('- skill: sync');
    expect(content).toContain('run two');
    expect(content).not.toContain('run one');
  });
});

// ── DL tests: step-2 sparing of union-gate-owed blocks (T-20261118-003) ───────
//
// Spec docs/designs/2026-11-18-memory-gate-step2-deadlock-design.md §4.2. The
// T-20261118-003 deadlock: step 3.88's restore guidance and step 2's
// branch-keyed replace fought over the same `branch=main` marker namespace —
// every restored gate-owed block was re-collapsed by the next run's step 2
// before the gate could credit the repair. Fix: the replace path spares
// segments the gate still owes (owedBlocks debt inventory), replaces only the
// first NON-owed segment, collapses further non-owed strays, and falls through
// to append when every same-branch segment is owed.
//
// DL-T1 is the full reproduction (RED against pre-fix code, GREEN post-fix);
// DL-T2..T4 pin the invariants around the exception.

describe('dev-sync 1.52.0 DL: step-2 sparing of union-gate-owed blocks (step-2 memory block)', () => {
  const MAIN_MARKER_RE = /<!-- dev-sync:session branch=landing -->/g;

  /** Scratch repo pinned to branch `main` (the deadlock's landing branch). */
  function makeMainRepo(name: string): ScratchRepo {
    const repo = makeScratchRepo(name);
    fs.writeFileSync(path.join(repo.root, 'base.txt'), 'x\n');
    repo.run(['add', '.']);
    repo.run(['commit', '-qm', 'init']);
    repo.run(['checkout', '-qb', 'landing']);
    return repo;
  }

  /** One production-shape session block (marker + the four sections). */
  function sessionBlock(branch: string, subject: string, skills = ''): string {
    return [
      `<!-- dev-sync:session branch=${branch} -->`,
      '## Session Summary',
      subject,
      '',
      '## Changes',
      '- N/A',
      '',
      '## Decisions',
      '- None',
      '',
      '## Open Issues',
      '- None',
      skills,
    ].join('\n');
  }

  function dayLogPath(repo: ScratchRepo): string {
    return path.join(repo.root, 'memory', `${localDate()}.md`);
  }

  /**
   * The T-20261118-003 merge shape: `main` commits a branch=main session block
   * plus a second block; `fix/x` deletes the main block; the --no-ff merge
   * back takes the deletion (ours unchanged since the base) → the merge blob
   * drops a block a parent owes. Returns { ours, theirs, merged } blob
   * contents for the repairedAtHead / unionScan assertions (merged = the
   * merge blob the v1.8.0 satisfaction debt enumerates against).
   */
  function makeDroppingMergeRepo(name: string, owed: string, other: string): { repo: ScratchRepo; ours: string; theirs: string; merged: string } {
    const repo = makeMainRepo(name);
    fs.mkdirSync(path.join(repo.root, 'memory'));
    fs.writeFileSync(dayLogPath(repo), `${owed}\n---\n${other}\n`);
    repo.run(['add', '-A']);
    repo.run(['commit', '-qm', 'base']);
    repo.run(['checkout', '-qb', 'fix/x']);
    fs.writeFileSync(dayLogPath(repo), `${other}\n`);
    repo.run(['add', '-A']);
    repo.run(['commit', '-qm', 'fix/x deletes the main session block']);
    repo.run(['checkout', '-q', 'landing']);
    expect(repo.run(['merge', '--no-ff', '-m', 'merge fix/x (drops the main block)', 'fix/x']).exitCode).toBe(0);
    const blob = (rev: string): string => {
      const p = Bun.spawnSync(['git', 'show', `${rev}:memory/${localDate()}.md`], {
        cwd: repo.root,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      return p.stdout.toString();
    };
    const ours = blob('HEAD^1');
    const theirs = blob('HEAD^2');
    const merged = blob('HEAD');
    expect(merged.includes(owed)).toBe(false); // the merge really dropped it
    return { repo, ours, theirs, merged };
  }

  test('DL-T1: restored gate-owed block survives the replace; repairedAtHead credits it; gate tiers repaired-at-head', async () => {
    const owed = sessionBlock('landing', 'chore: owed main session');
    const other = sessionBlock('feature/other', 'chore: other branch session');
    const { repo, ours, theirs, merged } = makeDroppingMergeRepo('dlt1', owed, other);
    // the guidance-prescribed repair: restore the owed block verbatim as a
    // separate '---'-delimited block in the working tree, then re-run /sync
    fs.writeFileSync(dayLogPath(repo), `${other}\n---\n${owed}\n`);

    const result = runMemoryDriver(repo, 'chore: fresh sync run subject');
    expect(result.exitCode).toBe(0);

    const content = readDayLog(repo);
    // B_owed still present verbatim — NOT replaced, NOT collapsed
    expect(content.includes(owed)).toBe(true);
    // exactly one fresh main block written (restored + fresh = 2 markers)
    expect((content.match(MAIN_MARKER_RE) ?? []).length).toBe(2);
    expect(content.split('chore: fresh sync run subject').length - 1).toBe(1);
    // the single same-branch segment is owed → all-owed fall-through appended
    // the fresh block (the sparing DIM line itself is DL-T3's pin, where a
    // spared segment coexists with a replaced draft)
    expect(result.stdout).toContain("union-gate-owed, landed or fused — appending a fresh block");

    // the full no-deadlock chain, end-to-end: the restored block satisfies the
    // repair predicate and the gate tiers the group repaired-at-head
    const { repairedAtHead, unionScan, verifyWellFormed } = await import(unionVerifyPath);
    expect(verifyWellFormed({ file: 'day.md', content })).toEqual([]);
    expect(repairedAtHead({ ours, theirs, merged, head: content })).toBe(true);
    const scan = unionScan({ sinceDays: 365, maxCommits: 20, activationIso: '2000-01-01T00:00:00+00:00', cwd: repo.root });
    expect(scan).toHaveLength(1);
    expect(scan[0].tier).toBe('repaired-at-head');
    expect(scan[0].findings.some((f) => f.kind === 'dropped-block')).toBe(true);
  });

  test('DL-T2 (invariant pin): two non-owed same-branch DRAFTS still collapse to one fresh block', () => {
    // U-20261209-001 narrowed the O-4 dedupe to drafts: a same-branch block that
    // is already committed at HEAD is LANDED history and is spared (see
    // tests/unit/dev-sync-memory-fused-fixpoint.test.ts T6). The collapse this
    // test pins is the one the dedupe actually targets — uncommitted stale
    // drafts from earlier failed runs — so the day log stays OUT of the commit.
    const repo = makeMainRepo('dlt2');
    fs.mkdirSync(path.join(repo.root, 'memory'));
    const stale1 = sessionBlock('landing', 'chore: stale draft one');
    const stale2 = sessionBlock('landing', 'chore: stale draft two');
    fs.writeFileSync(dayLogPath(repo), `${stale1}\n---\n${stale2}\n`);

    const result = runMemoryDriver(repo, 'chore: fresh sync run subject');
    expect(result.exitCode).toBe(0);

    const content = readDayLog(repo);
    expect((content.match(MAIN_MARKER_RE) ?? []).length).toBe(1);
    expect(countHeadings(content, '## Session Summary')).toBe(1);
    expect(content).toContain('chore: fresh sync run subject');
    expect(content).not.toContain('stale draft one');
    expect(content).not.toContain('stale draft two');
    expect(result.stdout).toContain('collapsed 1 stray(s)');
    expect(result.stdout).toContain('spared 0 union-owed');
  });

  test('DL-T3 (mixed): owed segment spared, stale draft replaced, skills carried from the REPLACED segment', () => {
    const owed = sessionBlock('landing', 'chore: owed main session');
    const other = sessionBlock('feature/other', 'chore: other branch session');
    const filled = '\n## Skills Used\n- skill: sync\n  usage: primary\n  outcome: completed\n';
    const stale = sessionBlock('landing', 'chore: stale draft from a failed run', filled);
    const { repo } = makeDroppingMergeRepo('dlt3', owed, other);
    // worktree: merge content + owed restored + a stale same-branch draft.
    // The owed segment comes FIRST in file order — the pre-fix code keyed the
    // skills carry-forward on the first marker match, so this ordering also
    // discriminates the carry-forward keying.
    fs.writeFileSync(dayLogPath(repo), `${other}\n---\n${owed}\n---\n${stale}\n`);

    const result = runMemoryDriver(repo, 'chore: fresh sync run subject');
    expect(result.exitCode).toBe(0);

    const content = readDayLog(repo);
    expect(content.includes(owed)).toBe(true); // spared
    expect(content).not.toContain('chore: stale draft from a failed run'); // replaced
    expect(content.split('chore: fresh sync run subject').length - 1).toBe(1);
    expect((content.match(MAIN_MARKER_RE) ?? []).length).toBe(2); // owed + fresh
    // skills carry-forward taken from the replaced (non-owed) draft
    expect(content.split('- skill: sync').length - 1).toBe(1);
    expect(content).toContain('outcome: completed');
    expect(result.stdout).toContain("spared union-gate-owed block for branch 'landing'");
    expect(result.stdout).toContain('replaced 1 / collapsed 0 stray(s) / spared 1 union-owed');
  });

  test('DL-T4 (all-owed): every same-branch segment owed → append-path fall-through, nothing destroyed', async () => {
    const owed = sessionBlock('landing', 'chore: owed main session');
    const other = sessionBlock('feature/other', 'chore: other branch session');
    const { repo, ours, theirs, merged } = makeDroppingMergeRepo('dlt4', owed, other);
    fs.writeFileSync(dayLogPath(repo), `${other}\n---\n${owed}\n`);

    const result = runMemoryDriver(repo, 'chore: fresh sync run subject');
    expect(result.exitCode).toBe(0);

    // the replace path never ran — the fall-through logged the append
    expect(result.stdout).not.toContain('replaced the dev-sync block');
    expect(result.stdout).toContain('union-gate-owed, landed or fused — appending a fresh block');
    const content = readDayLog(repo);
    expect(content.includes(owed)).toBe(true); // nothing destroyed
    expect(content.split('chore: fresh sync run subject').length - 1).toBe(1); // fresh appended
    expect((content.match(MAIN_MARKER_RE) ?? []).length).toBe(2);
    expect(countHeadings(content, '## Session Summary')).toBe(3); // other + owed + fresh
    // the append path's `## Skills Used` rule applies: neither prior block
    // carries the section → the skeleton lands in the fresh block
    expect(countHeadings(content, '## Skills Used')).toBe(1);
    // and the gate still credits the untouched restoration
    const { repairedAtHead } = await import(unionVerifyPath);
    expect(repairedAtHead({ ours, theirs, merged, head: content })).toBe(true);
  });
});
