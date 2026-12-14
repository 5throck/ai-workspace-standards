/**
 * Regression tests for dev-sync 1.64.0 branch-aware memory arms (T-20261207-017,
 * spec docs/designs/2026-12-07-devsync-branch-aware-memory-arms-design.md).
 *
 * The defect (measured on PR #2463): both memory arms that EDIT an existing
 * session block addressed the block by its text alone.
 *   (1) step 6.9 rewrote the summary of the FIRST block whose `## Session
 *       Summary` line equalled the step-1 message — it rewrote
 *       pr/20261207-exec-closure-merge-gate's landed block (11 -> 12 files)
 *       instead of the current branch's;
 *   (2) step 2's legacy same-subject skip then matched that same foreign text
 *       and suppressed the current branch's own block, so the run settled with
 *       the wrong block updated and its own missing.
 * A block's identity is its marker line, so both arms now resolve the owner
 * branch and act only on a block whose marker equals this run's ref; anything
 * else is skipped and logged.
 *
 * Test shape: dev-sync.ts is a monolithic top-level-await script, so — like
 * tests/unit/dev-sync-rerun-hygiene.test.ts — these tests slice the REAL code
 * regions out of scripts/dev-sync.ts, prepend a minimal prelude, and execute the
 * verbatim production code with bun against scratch git repos under tests/.temp/.
 *
 * BA-T1  step 6.9 updates only its own block when two branches' blocks share the
 *        same `## Session Summary` text (the PR #2463 shape).
 * BA-T2  step 6.9 with only a foreign / markerless match writes nothing.
 * BA-T3  step 2 does not suppress its own block on a foreign same-subject match.
 * BA-T4  the memory union gate stays green on the result (Arm B structure +
 *        merge scan).
 * BA-T5  an end-to-end /sync-shaped sequence (step 2 then step 6.9) on one day
 *        log leaves the foreign block byte-identical and the gate green.
 */
import { describe, test, expect, afterEach } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const workspaceRoot = path.resolve(import.meta.dir, '..', '..');
const devSyncPath = path.join(workspaceRoot, 'scripts', 'dev-sync.ts');
const gitStatusLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'git-status.ts');
const commitMessageLibPath = path.join(workspaceRoot, 'scripts', 'helpers', 'commit-message.ts');
const languageGuardLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'language-guard.ts');
const unionVerifyPath = path.join(workspaceRoot, 'scripts', 'helpers', 'memory-union-verify.ts');
const scratchRoot = path.join(workspaceRoot, 'tests', '.temp', 'branch-aware-memory-arms');

const HELPER_START = '// ── Session-block branch-marker helpers';
const STEP2_START = '// Use local calendar date, not toISOString() (which is UTC)';
const STEP2_END = '// 2. Update MEMORY.md index';
const STEP69_START = '// ── Step 6.9 — final message composition';
const STEP69_END = 'const syncContext = crypto.randomUUID();';

function extractBetween(start: string, end: string, label: string): string {
  const src = fs.readFileSync(devSyncPath, 'utf-8');
  const startIdx = src.indexOf(start);
  const endIdx = src.indexOf(end, startIdx === -1 ? 0 : startIdx);
  if (startIdx === -1 || endIdx === -1 || startIdx >= endIdx) {
    throw new Error(
      `Cannot locate the ${label} region in scripts/dev-sync.ts (start=${startIdx}, end=${endIdx}) — ` +
      `the block markers moved; update this test.`,
    );
  }
  return src.slice(startIdx, endIdx);
}

/** The shared marker-resolution helpers (design D1) — both arms consume them. */
function extractHelpers(): string {
  return extractBetween(HELPER_START, STEP2_START, 'branch-marker helper');
}

/** The verbatim step-2 memory-append block (design D3). */
function extractStep2(): string {
  return extractBetween(STEP2_START, STEP2_END, 'step-2 memory');
}

/** The verbatim step-6.9 final-message-composition block (design D2). */
function extractStep69(): string {
  return extractBetween(STEP69_START, STEP69_END, 'step-6.9');
}

const COLORS = [
  `const GREEN = '\\x1b[32m';`,
  `const RED = '\\x1b[31m';`,
  `const YELLOW = '\\x1b[33m';`,
  `const CYAN = '\\x1b[36m';`,
  `const DIM = '\\x1b[2m';`,
  `const RESET = '\\x1b[0m';`,
];

function buildStep2Driver(): string {
  return [
    `import { $ } from 'bun';`,
    `import * as nodeFs from 'node:fs';`,
    `const fs = nodeFs;`,
    `import * as nodePath from 'node:path';`,
    `const path = nodePath;`,
    `import { parseStatusPorcelain } from ${JSON.stringify(gitStatusLibPath)};`,
    ...COLORS,
    `const msg = process.env.DRIVER_MSG || 'chore: default subject';`,
    // T-20261129-025 free variables — recomputed with the production command shapes.
    `let s0Paths = new Set<string>();`,
    `let snapshotFailed = false;`,
    `try {`,
    `  const r = await $\`git status --porcelain=v1 -z -uall\`.quiet().nothrow();`,
    `  if (r.exitCode === 0) s0Paths = parseStatusPorcelain(r.stdout.toString());`,
    `} catch { snapshotFailed = true; }`,
    `let agentStagedAtStart: string[] | null = null;`,
    `try {`,
    `  const r = await $\`git diff --cached --name-only -z\`.quiet().nothrow();`,
    `  if (r.exitCode === 0) agentStagedAtStart = r.stdout.toString().split('\\0').filter(Boolean);`,
    `} catch { /* fail-open */ }`,
    // T-20261118-003 owed-set sparing free variables.
    `import * as __uv from ${JSON.stringify(unionVerifyPath)};`,
    `const parseBlocks = (__uv as any).parseBlocks;`,
    `const owedBlocks = (__uv as any).owedBlocks ?? (() => []);`,
    '',
    '// ── verbatim branch-marker helpers + step-2 block below ──',
    extractHelpers(),
    extractStep2(),
  ].join('\n');
}

function buildStep69Driver(): string {
  return [
    `import * as nodeFs from 'node:fs';`,
    `const fs = nodeFs;`,
    `import * as nodePath from 'node:path';`,
    `const path = nodePath;`,
    `import { composeCommitMessage } from ${JSON.stringify(commitMessageLibPath)};`,
    `import { hasNonEnglish } from ${JSON.stringify(languageGuardLibPath)};`,
    ...COLORS,
    `let msg = process.env.DRIVER_MSG || 'chore: default subject';`,
    `const originalMsg = process.env.DRIVER_ORIGINAL_MSG || 'chore: update';`,
    // Production declares sessionBranch in the step-2 region; the driver pins it.
    `const sessionBranch = process.env.DRIVER_BRANCH || '';`,
    `const date = process.env.DRIVER_DATE || '';`,
    `const memoryFile = path.join('memory', date + '.md');`,
    // The staged set is the one thing the step reads from git; every other spawn
    // is a no-op success (sync-md / git add are not under test here).
    `const STAGED = (process.env.DRIVER_STAGED || '').split(',').filter(Boolean);`,
    `const $: any = (ss: TemplateStringsArray) => {`,
    `  const cmd = ss.join('');`,
    `  const stdout = cmd.startsWith('git diff --cached --name-only -z')`,
    `    ? STAGED.map((p) => p + '\\0').join('')`,
    `    : '';`,
    `  const res = { exitCode: 0, stdout: Buffer.from(stdout), stderr: Buffer.from('') };`,
    `  const chain: any = {`,
    `    quiet: () => chain,`,
    `    nothrow: () => chain,`,
    `    then: (onF: any, onR: any) => Promise.resolve(res).then(onF, onR),`,
    `    exitCode: 0,`,
    `    stdout: res.stdout,`,
    `    stderr: res.stderr,`,
    `  };`,
    `  return chain;`,
    `};`,
    '',
    '// ── verbatim branch-marker helpers + step-6.9 block below ──',
    extractHelpers(),
    extractStep69(),
  ].join('\n');
}

interface ScratchRepo { root: string; run(args: string[]): { exitCode: number; out: string }; }

function makeScratchRepo(name: string, branch: string): ScratchRepo {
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
  fs.writeFileSync(path.join(root, 'base.txt'), 'x\n');
  run(['add', '.']);
  run(['commit', '-qm', 'init']);
  run(['checkout', '-qb', branch]);
  return { root, run };
}

/** Day-log date pinned to UTC — the driver and this helper must agree on one zone. */
function localDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'UTC' });
}

function dayLogPath(repo: ScratchRepo): string {
  return path.join(repo.root, 'memory', `${localDate()}.md`);
}

function readDayLog(repo: ScratchRepo): string {
  return fs.readFileSync(dayLogPath(repo), 'utf-8');
}

function writeDayLog(repo: ScratchRepo, content: string): void {
  fs.mkdirSync(path.join(repo.root, 'memory'), { recursive: true });
  fs.writeFileSync(dayLogPath(repo), content, 'utf8');
}

function runDriver(
  repo: ScratchRepo,
  driverName: string,
  source: string,
  env: Record<string, string>,
): { exitCode: number; stdout: string } {
  const driverPath = path.join(repo.root, driverName);
  fs.writeFileSync(driverPath, source);
  const proc = Bun.spawnSync([process.execPath, driverPath], {
    cwd: repo.root,
    env: { ...process.env, TZ: 'UTC', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { exitCode: proc.exitCode ?? -1, stdout: proc.stdout.toString() + proc.stderr.toString() };
}

function runStep2(repo: ScratchRepo, msg: string): { exitCode: number; stdout: string } {
  return runDriver(repo, '.driver-step2.ts', buildStep2Driver(), { DRIVER_MSG: msg });
}

function runStep69(
  repo: ScratchRepo,
  msg: string,
  staged: string[],
  originalMsg = 'chore: update',
  branch = OWN,
): { exitCode: number; stdout: string } {
  return runDriver(repo, '.driver-step69.ts', buildStep69Driver(), {
    DRIVER_MSG: msg,
    DRIVER_ORIGINAL_MSG: originalMsg,
    DRIVER_DATE: localDate(),
    DRIVER_STAGED: staged.join(','),
    DRIVER_BRANCH: branch,
  });
}

/** One production-shape session block (marker + the four sections). */
function sessionBlock(branch: string | null, subject: string): string {
  return [
    ...(branch === null ? [] : [`<!-- dev-sync:session branch=${branch} -->`]),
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
    '',
  ].join('\n');
}

/** Summary line of the block owned by `branch`, or null. */
function summaryOf(content: string, branch: string): string | null {
  const m = new RegExp(
    `^<!-- dev-sync:session branch=${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} -->\\n## Session Summary\\n(.*)$`,
    'm',
  ).exec(content);
  return m ? (m[1] ?? null) : null;
}

function countHeadings(content: string, heading: string): number {
  return (content.match(new RegExp(`^${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'gm')) ?? []).length;
}

const FOREIGN = 'pr/20261207-exec-closure-merge-gate';
const OWN = 'pr/20261207-devsync-branch-aware';
/** The shared step-1 subject both branches landed — the collision that bites. */
const SHARED_SUBJECT = 'chore: workspace sync (11 files)';
const FINAL_SUBJECT = 'chore(scripts): workspace sync (2 files)';

afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

describe('dev-sync 1.64.0 BA: branch-aware memory arms (T-20261207-017)', () => {
  test('BA-T1: step 6.9 updates only its own block when both branches share the summary text', () => {
    const repo = makeScratchRepo('ba-t1', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    const own = sessionBlock(OWN, SHARED_SUBJECT);
    // The foreign block sits FIRST in file order — the exact ordering that made
    // the text-only regex rewrite it (PR #2463).
    writeDayLog(repo, `${foreign}\n---\n\n${own}`);

    const result = runStep69(repo, SHARED_SUBJECT, ['scripts/a.ts', 'scripts/b.ts']);

    expect(result.exitCode).toBe(0);
    const content = readDayLog(repo);
    expect(content).toBe(`${foreign}\n---\n\n${sessionBlock(OWN, FINAL_SUBJECT)}`);
    expect(summaryOf(content, OWN)).toBe(FINAL_SUBJECT);
    expect(summaryOf(content, FOREIGN)).toBe(SHARED_SUBJECT);
    expect(content).toContain(foreign); // byte-identical foreign block
    expect(result.stdout).toContain(`memory session-summary header updated for branch '${OWN}'`);
    expect(result.stdout).not.toContain('NOT updated');
  });

  test('BA-T2: step 6.9 with only a foreign (or markerless) match writes nothing', () => {
    const repo = makeScratchRepo('ba-t2', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    const before = `${foreign}\n`;
    writeDayLog(repo, before);

    const foreignRun = runStep69(repo, SHARED_SUBJECT, ['scripts/a.ts', 'scripts/b.ts']);
    expect(foreignRun.exitCode).toBe(0);
    expect(readDayLog(repo)).toBe(before); // byte-identical, no write
    expect(foreignRun.stdout).toContain('memory session-summary header NOT updated');
    expect(foreignRun.stdout).toContain(`branch '${FOREIGN}'`);
    expect(foreignRun.stdout).toContain('left byte-identical');
    expect(foreignRun.stdout).not.toContain('header updated for branch');

    // A markerless (legacy) match is indeterminate too — same skip, named as such.
    const markerless = sessionBlock(null, SHARED_SUBJECT);
    const beforeMarkerless = `${markerless}\n`;
    writeDayLog(repo, beforeMarkerless);
    const markerlessRun = runStep69(repo, SHARED_SUBJECT, ['scripts/a.ts', 'scripts/b.ts']);
    expect(markerlessRun.exitCode).toBe(0);
    expect(readDayLog(repo)).toBe(beforeMarkerless);
    expect(markerlessRun.stdout).toContain('memory session-summary header NOT updated');
    expect(markerlessRun.stdout).toContain('<no branch marker>');
  });

  test('BA-T3: step 2 does not suppress its own block on a foreign same-subject match', () => {
    const repo = makeScratchRepo('ba-t3', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    writeDayLog(repo, `${foreign}\n`);

    const result = runStep2(repo, SHARED_SUBJECT);

    expect(result.exitCode).toBe(0);
    const content = readDayLog(repo);
    // This branch's own block is present despite the foreign same-subject text.
    expect(content).toContain(`<!-- dev-sync:session branch=${OWN} -->`);
    expect(countHeadings(content, '## Session Summary')).toBe(2);
    expect(summaryOf(content, OWN)).toBe(SHARED_SUBJECT);
    // The foreign block is untouched — same summary, same bytes.
    expect(summaryOf(content, FOREIGN)).toBe(SHARED_SUBJECT);
    expect(content).toContain(foreign);
    // The skip decision is stated, not silent.
    expect(result.stdout).toContain('legacy same-subject skip NOT applied');
    expect(result.stdout).toContain(`branch '${FOREIGN}'`);
    expect(result.stdout).not.toContain('already logged');
  });

  test('BA-T4: the memory union gate stays green on the resulting log', async () => {
    const repo = makeScratchRepo('ba-t4', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    writeDayLog(repo, `${foreign}\n`);

    expect(runStep2(repo, SHARED_SUBJECT).exitCode).toBe(0);
    expect(runStep69(repo, SHARED_SUBJECT, ['scripts/a.ts', 'scripts/b.ts']).exitCode).toBe(0);
    const content = readDayLog(repo);

    const { verifyWellFormed, wellFormedScan, unionScan } = await import(unionVerifyPath);
    expect(verifyWellFormed({ file: `memory/${localDate()}.md`, content })).toEqual([]);
    expect(wellFormedScan({ memoryDir: path.join(repo.root, 'memory') })).toEqual([]);
    // Arm A: no memory-touching merges exist in the scratch repo → no debt at all.
    expect(
      unionScan({
        sinceDays: 7,
        maxCommits: 500,
        activationIso: '2000-01-01T00:00:00+00:00',
        cwd: repo.root,
      }),
    ).toEqual([]);
  });

  test('BA-T6: fused adjacency — a foreign marker directly after our block is never swallowed', () => {
    const repo = makeScratchRepo('ba-t6', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    const own = sessionBlock(OWN, 'chore: run one');
    // The merge-produced shape: our marker-block immediately followed by the
    // foreign marker with NO '---' separator between them (observed live on
    // PR #2470). A separator-terminated segment scan reads this as ONE segment
    // and the replace would delete the foreign block.
    writeDayLog(repo, `${own}${foreign}\n`);

    const result = runStep2(repo, 'chore: run two');

    expect(result.exitCode).toBe(0);
    const content = readDayLog(repo);
    // The foreign block survives byte-identically.
    expect(content).toContain(foreign);
    expect(summaryOf(content, FOREIGN)).toBe(SHARED_SUBJECT);
    expect((content.match(/<!-- dev-sync:session branch=pr\/20261207-exec-closure-merge-gate -->/g) ?? []).length).toBe(1);
    // Our original (fused) block is left verbatim too — nothing destroyed — and
    // the run falls through to the append path with a fresh block.
    expect(content).toContain(own);
    expect(content).toContain('chore: run two');
    expect((content.match(new RegExp(`<!-- dev-sync:session branch=${OWN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} -->`, 'g')) ?? []).length).toBe(2);
    expect(result.stdout).toContain("fuse another branch's marker");
    expect(result.stdout).toContain('union-gate-owed, landed or fused — appending a fresh block');
    expect(result.stdout).not.toContain('collapsed 1 stray');
  });

  test('BA-T7: a detached HEAD emits a ref-like marker, never branch=HEAD (U-20261214-002)', () => {
    const repo = makeScratchRepo('ba-t7', OWN);
    repo.run(['checkout', '-q', '--detach']);
    const shortSha = repo.run(['rev-parse', '--short', 'HEAD']).out.trim();
    expect(shortSha).not.toBe('');

    const result = runStep2(repo, SHARED_SUBJECT);

    expect(result.exitCode).toBe(0);
    const content = readDayLog(repo);
    expect(content).not.toContain('branch=HEAD');
    expect(content).toContain(`<!-- dev-sync:session branch=detached-${shortSha} -->`);
    expect(summaryOf(content, `detached-${shortSha}`)).toBe(SHARED_SUBJECT);

    // The synthetic key is stable, so a re-run replaces rather than appends.
    expect(runStep2(repo, FINAL_SUBJECT).exitCode).toBe(0);
    const rerun = readDayLog(repo);
    expect(countHeadings(rerun, '## Session Summary')).toBe(1);
    expect(summaryOf(rerun, `detached-${shortSha}`)).toBe(FINAL_SUBJECT);
  });

  test('BA-T5: /sync-shaped sequence — own summary re-derived, foreign block byte-identical, gate green', async () => {
    const repo = makeScratchRepo('ba-t5', OWN);
    const foreign = sessionBlock(FOREIGN, SHARED_SUBJECT);
    writeDayLog(repo, `${foreign}\n`);

    // Step 2 first (writes this branch's block with the step-1 message), then
    // step 6.9 re-derives the message from the final staged set.
    expect(runStep2(repo, SHARED_SUBJECT).exitCode).toBe(0);
    const afterStep2 = readDayLog(repo);
    expect(summaryOf(afterStep2, OWN)).toBe(SHARED_SUBJECT);
    expect(countHeadings(afterStep2, '## Session Summary')).toBe(2);

    const result = runStep69(repo, SHARED_SUBJECT, ['scripts/a.ts', 'scripts/b.ts']);
    expect(result.exitCode).toBe(0);

    const content = readDayLog(repo);
    expect(summaryOf(content, OWN)).toBe(FINAL_SUBJECT);
    expect(summaryOf(content, FOREIGN)).toBe(SHARED_SUBJECT);
    expect(content).toContain(foreign); // foreign block never touched
    expect(countHeadings(content, '## Session Summary')).toBe(2);

    const { verifyWellFormed, unionScan } = await import(unionVerifyPath);
    expect(verifyWellFormed({ file: `memory/${localDate()}.md`, content })).toEqual([]);
    expect(
      unionScan({
        sinceDays: 7,
        maxCommits: 500,
        activationIso: '2000-01-01T00:00:00+00:00',
        cwd: repo.root,
      }),
    ).toEqual([]);
  });
});
