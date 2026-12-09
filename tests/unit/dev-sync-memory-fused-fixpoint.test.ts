/**
 * U-20261209-001 — memory fused-block repair loop (co-security upstream).
 *
 * The defect (design docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md):
 *
 *   1. a merge that concatenates two EOF appends leaves a FUSED segment — two
 *      `## Session Summary` blocks with no `---` between them;
 *   2. `verify-memory.ts --fix-structure` inserted the missing separator
 *      immediately before the second HEADING. When that half is a dev-sync
 *      block its first line is the `<!-- dev-sync:session branch=... -->`
 *      marker, so the separator landed BETWEEN marker and heading: the marker
 *      was orphaned into the previous block and the true boundary stayed
 *      missing;
 *   3. the next dev-sync step-2 run saw the orphan marker as a whole segment,
 *      replaced it in place with a fresh block, and re-fused the two blocks —
 *      `[fused-heading]` at the SAME line, forever.
 *
 * Test shape: like tests/unit/dev-sync-rerun-hygiene.test.ts, the REAL step-2
 * block is sliced out of scripts/dev-sync.ts and executed with `bun` against a
 * scratch git repo; the repair engine is imported directly.
 *
 * @version 1.0.0
 */
import { describe, test, expect, afterEach } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fixFusedSeparatorsInContent } from '../../scripts/helpers/memory-structure-fix.ts';
import { verifyWellFormed, wellFormedScan } from '../../scripts/helpers/memory-union-verify.ts';

const workspaceRoot = path.resolve(import.meta.dir, '..', '..');
const devSyncPath = path.join(workspaceRoot, 'scripts', 'dev-sync.ts');
const gitStatusLibPath = path.join(workspaceRoot, 'scripts', 'lib', 'git-status.ts');
const unionVerifyPath = path.join(workspaceRoot, 'scripts', 'helpers', 'memory-union-verify.ts');
const scratchRoot = path.join(workspaceRoot, 'tests', '.temp', 'memory-fused-fixpoint');

// ── Harness: verbatim step-2 memory block, executed in a scratch repo ───────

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
    `let s0Paths = new Set<string>();`,
    `let snapshotFailed = false;`,
    `try {`,
    `  const s0Res = await $\`git status --porcelain=v1 -z -uall\`.quiet().nothrow();`,
    `  if (s0Res.exitCode !== 0) throw new Error(s0Res.stderr.toString());`,
    `  s0Paths = parseStatusPorcelain(s0Res.stdout.toString());`,
    `} catch {`,
    `  snapshotFailed = true;`,
    `}`,
    `let agentStagedAtStart = null;`,
    `{`,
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

interface ScratchRepo {
  root: string;
  run(args: string[]): { exitCode: number; out: string };
}

function makeScratchRepo(name: string, branch: string): ScratchRepo {
  const root = path.join(scratchRoot, name);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'memory'), { recursive: true });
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

/** Day-log date pinned to UTC — the driver runs with TZ=UTC (see the sibling
 * re-run-hygiene harness for the observation behind this). */
function localDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'UTC' });
}

function dayLogPath(repo: ScratchRepo): string {
  return path.join(repo.root, 'memory', `${localDate()}.md`);
}

function runDriver(repo: ScratchRepo, msg: string): { exitCode: number; stdout: string } {
  const driverPath = path.join(repo.root, '.driver-memory.ts');
  fs.writeFileSync(driverPath, buildMemoryDriver(extractMemoryBlock()));
  const proc = Bun.spawnSync([process.execPath, driverPath], {
    cwd: repo.root,
    env: { ...process.env, TZ: 'UTC', DRIVER_MSG: msg },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { exitCode: proc.exitCode ?? -1, stdout: proc.stdout.toString() + proc.stderr.toString() };
}

/** One session block, dev-sync's own emitted shape (marker included). */
function block(marker: string | null, subject: string, body: string[] = ['- `x` — modified']): string {
  return [
    ...(marker ? [`<!-- dev-sync:session branch=${marker} -->`] : []),
    '## Session Summary',
    subject,
    '',
    '## Changes',
    ...body,
    '',
    '## Decisions',
    '- None',
    '',
    '## Open Issues',
    '- None',
    '',
  ].join('\n');
}

/** An UNTERMINATED block — heading + Changes only (the shape a conflicted
 * merge resolution leaves behind; observed in co-security's 2026-12-09 log). */
function unterminatedBlock(marker: string | null, subject: string): string {
  return [
    ...(marker ? [`<!-- dev-sync:session branch=${marker} -->`] : []),
    '## Session Summary',
    subject,
    '',
    '## Changes',
    '- `x` — modified',
    '',
  ].join('\n');
}

function fusedHeadings(content: string): number[] {
  const lines: number[] = [];
  let cursor = 1;
  content.split(/\n---\n/).forEach((raw, i) => {
    if (i > 0) cursor++;
    let seen = false;
    raw.split('\n').forEach((line, j) => {
      if (line.trim() === '## Session Summary') {
        if (seen) lines.push(cursor + j);
        seen = true;
      }
    });
    cursor += raw.split('\n').length;
  });
  return lines;
}

function orphanMarkers(content: string): number[] {
  const lines = content.split('\n');
  const out: number[] = [];
  lines.forEach((line, i) => {
    if (/^<!-- dev-sync:session branch=/.test(line) && (lines[i + 1] ?? '').trim() !== '## Session Summary') {
      out.push(i + 1);
    }
  });
  return out;
}

function readDayLog(repo: ScratchRepo): string {
  return fs.readFileSync(dayLogPath(repo), 'utf-8');
}

afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

// ── T1: the repair engine splits at the canonical block boundary ─────────────

describe('fix-structure canonical boundary (U-20261209-001)', () => {
  test('T1: separator lands ABOVE the block marker, never between marker and heading', () => {
    const fused = `${block('feat/alpha', 'chore: alpha landed')}${block('feat/beta', 'chore: beta landed')}`;
    const markerLine = fused.split('\n').findIndex((l) => l.includes('branch=feat/beta')) + 1;

    const { text, splits } = fixFusedSeparatorsInContent(fused);
    // The inserted separator is reported at the marker's line, not the heading's.
    expect(splits).toEqual([markerLine]);
    // Marker adjacency survives: `---` then marker then heading.
    expect(text).toContain('---\n<!-- dev-sync:session branch=feat/beta -->\n## Session Summary');
    expect(orphanMarkers(text)).toEqual([]);
    // Only the separator's 4 bytes were added; removing it restores the input.
    expect(Buffer.byteLength(text, 'utf-8') - Buffer.byteLength(fused, 'utf-8')).toBe(4);
    expect(text.replace(/\n---\n/g, '\n')).toBe(fused);
    // The strict gate passes on the repaired content.
    expect(verifyWellFormed({ file: 'memory/x.md', content: text })).toEqual([]);
    // Idempotent.
    const again = fixFusedSeparatorsInContent(text);
    expect(again.text).toBe(text);
    expect(again.splits).toEqual([]);
  });

  test('T1b: a markerless fused pair still splits above the heading', () => {
    const fused = `${block(null, 'chore: alpha')}${block(null, 'chore: beta')}`;
    const { text, splits } = fixFusedSeparatorsInContent(fused);
    expect(splits).toHaveLength(1);
    expect(text).toContain('---\n## Session Summary');
    expect(verifyWellFormed({ file: 'memory/x.md', content: text })).toEqual([]);
  });
});

// ── T2/T3: the loop is broken and reaches a fixed point ─────────────────────

describe('dev-sync step-2 + fix-structure fixed point (U-20261209-001)', () => {
  test('T2 (RED pre-fix): replacing an orphan-marked block never re-fuses the neighbour', () => {
    // The post-defective-repair shape: the second half's marker was left ABOVE
    // the separator, i.e. orphaned at the tail of the first block.
    const repo = makeScratchRepo('t2', 'feat/beta');
    const initial = `${block('feat/alpha', 'chore: alpha landed')}<!-- dev-sync:session branch=feat/beta -->\n---\n${block(null, 'chore: beta landed')}`;
    fs.writeFileSync(dayLogPath(repo), initial);
    expect(orphanMarkers(initial)).toHaveLength(1);

    const run = runDriver(repo, 'chore: beta second run');
    expect(run.exitCode).toBe(0);
    const content = readDayLog(repo);
    // The replacement opened with its own separator: no fuse, no orphan marker.
    expect(fusedHeadings(content)).toEqual([]);
    expect(orphanMarkers(content)).toEqual([]);
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
    // Both blocks survive (content is not destroyed).
    expect(content).toContain('chore: alpha landed');
    expect(content).toContain('chore: beta second run');
  });

  test('T3: fix-structure -> dev-sync -> fix-structure reaches a stable, green fixed point', () => {
    const repo = makeScratchRepo('t3', 'feat/alpha');
    const initial = `${block('feat/alpha', 'chore: alpha landed')}${block('feat/beta', 'chore: beta landed')}`;
    fs.writeFileSync(dayLogPath(repo), initial);

    // A run on alpha appends its own separated block and warns about the fuse.
    const run1 = runDriver(repo, 'chore: alpha second run');
    expect(run1.exitCode).toBe(0);
    expect(run1.stdout).toContain('fuse another branch');
    expect(fusedHeadings(readDayLog(repo))).toEqual([14]); // still fused — the append cannot repair it

    // The documented repair.
    const repaired = fixFusedSeparatorsInContent(readDayLog(repo));
    expect(repaired.splits).toHaveLength(1);
    fs.writeFileSync(dayLogPath(repo), repaired.text);
    expect(fusedHeadings(repaired.text)).toEqual([]);
    expect(orphanMarkers(repaired.text)).toEqual([]);

    // The next dev-sync run must NOT undo it.
    const run2 = runDriver(repo, 'chore: alpha third run');
    expect(run2.exitCode).toBe(0);
    const afterRun2 = readDayLog(repo);
    expect(fusedHeadings(afterRun2)).toEqual([]);
    expect(orphanMarkers(afterRun2)).toEqual([]);
    expect(verifyWellFormed({ file: 'memory/x.md', content: afterRun2 })).toEqual([]);

    // And the repair is a no-op on the result: the fixed point holds.
    const again = fixFusedSeparatorsInContent(afterRun2);
    expect(again.text).toBe(afterRun2);
    expect(again.splits).toEqual([]);
  });

  test('T3b: a second dev-sync run after the repair never re-introduces a fused heading', () => {
    // Direct statement of the loop's invariant: dev-sync(fix(x)) is fused-free.
    const repo = makeScratchRepo('t3b', 'feat/beta');
    fs.writeFileSync(
      dayLogPath(repo),
      `${block('feat/alpha', 'chore: alpha landed')}${unterminatedBlock('feat/beta', 'chore: beta landed')}`,
    );
    const repaired = fixFusedSeparatorsInContent(readDayLog(repo));
    fs.writeFileSync(dayLogPath(repo), repaired.text);
    for (const msg of ['chore: beta run one', 'chore: beta run two', 'chore: beta run three']) {
      expect(runDriver(repo, msg).exitCode).toBe(0);
      expect(fusedHeadings(readDayLog(repo))).toEqual([]);
      expect(orphanMarkers(readDayLog(repo))).toEqual([]);
      expect(verifyWellFormed({ file: 'memory/x.md', content: readDayLog(repo) })).toEqual([]);
    }
  });
});

// ── T4/T5: the append path's separator is exactly one boundary ──────────────

describe('dev-sync step-2 append separator (U-20261209-001)', () => {
  test('T4: appending to an existing EMPTY day log adds no leading separator', () => {
    const repo = makeScratchRepo('t4', 'feat/empty');
    fs.writeFileSync(dayLogPath(repo), ''); // e.g. `touch`ed by another tool
    expect(runDriver(repo, 'chore: first block').exitCode).toBe(0);
    const content = readDayLog(repo);
    expect(content.startsWith('---')).toBe(false);
    expect(content.split('\n').filter((l) => l.trim() === '---')).toHaveLength(0);
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
  });

  test('T5: appending to a log ending on a dangling separator yields exactly one boundary', () => {
    const repo = makeScratchRepo('t5', 'feat/dangling');
    fs.writeFileSync(dayLogPath(repo), `${block('feat/other', 'chore: other landed')}---\n`);
    expect(runDriver(repo, 'chore: dangling neighbour').exitCode).toBe(0);
    const content = readDayLog(repo);
    // Two blocks, one separator — no empty segment, no doubled boundary.
    expect(content.split('\n').filter((l) => l.trim() === '---')).toHaveLength(1);
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
  });
});

// ── T6: a landed same-branch block is never rewritten in place ──────────────

describe('dev-sync step-2 landed-history guard (U-20261209-001)', () => {
  test('T6: a block already on origin/main survives a later same-branch run (append, not replace)', () => {
    const repo = makeScratchRepo('t6', 'feat/landed');
    const landed = block('feat/landed', 'docs(reports): commit the ARTEX sidecar configuration audit');
    fs.writeFileSync(dayLogPath(repo), landed);
    expect(repo.run(['add', 'memory']).exitCode).toBe(0);
    expect(repo.run(['commit', '-qm', 'land the ARTEX block']).exitCode).toBe(0);
    // The block is on the BASE branch (any PR diff shows it as pre-existing).
    expect(repo.run(['update-ref', 'refs/remotes/origin/main', 'HEAD']).exitCode).toBe(0);

    const run = runDriver(repo, 'docs(adr): amend the schema decision');
    expect(run.exitCode).toBe(0);
    // The only same-branch segment is landed → no replacement target, append.
    expect(run.stdout).toContain('is union-gate-owed, landed or fused');
    const content = readDayLog(repo);
    // The landed record is preserved verbatim and the new run appended its own.
    expect(content).toContain('docs(reports): commit the ARTEX sidecar configuration audit');
    expect(content).toContain('docs(adr): amend the schema decision');
    expect(content.includes(landed)).toBe(true);
    expect(content.split('## Session Summary').length - 1).toBe(2);
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
  });

  test('T6b: a block committed only on THIS branch is still replaced (a re-synced PR stays additive)', () => {
    // The same-PR re-run / --conclude-merge shape: HEAD carries our own earlier
    // block, but origin/main does not. Replacing it keeps one block for the
    // branch/day and keeps the PR diff free of removals.
    const repo = makeScratchRepo('t6b', 'feat/rerun');
    fs.writeFileSync(dayLogPath(repo), block('feat/rerun', 'chore: first attempt'));
    expect(repo.run(['add', 'memory']).exitCode).toBe(0);
    expect(repo.run(['commit', '-qm', 'own block on the branch']).exitCode).toBe(0);
    // origin/main resolves to the pre-memory commit — the block is branch-only.
    expect(repo.run(['update-ref', 'refs/remotes/origin/main', 'HEAD~1']).exitCode).toBe(0);

    const run = runDriver(repo, 'chore: second attempt');
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('replaced the dev-sync block');
    const content = readDayLog(repo);
    expect(content.split('## Session Summary').length - 1).toBe(1);
    expect(content).toContain('chore: second attempt');
    expect(content).not.toContain('chore: first attempt');
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
  });
});

// ── T7/T8: neighbour shapes and the pre-existing missing-sections class ─────

describe('memory structure classification (U-20261209-001)', () => {
  test('T7: an unterminated neighbour is separated and carried verbatim', () => {
    const repo = makeScratchRepo('t7', 'feat/neighbour');
    const neighbour = unterminatedBlock('feat/other', 'chore: unterminated neighbour');
    // The neighbour ends the log with no Decisions/Open Issues section (the
    // conflicted-merge shape) — the append must not run into it.
    fs.writeFileSync(dayLogPath(repo), neighbour);
    expect(runDriver(repo, 'chore: our run').exitCode).toBe(0);
    const content = readDayLog(repo);
    expect(fusedHeadings(content)).toEqual([]);
    expect(content).toContain(neighbour.trim()); // bytes preserved, only a separator added
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
  });

  test('T8: a block missing ## Decisions / ## Open Issues is NOT a structural (step-3.88) finding', () => {
    // The live 2026-12-07 class: 38 blocks without the two trailing sections.
    // verify-memory --verify reports them (audit surfaces that as a WARN), but
    // the blocking structural gate must not — this pins the classification.
    const content = `${block(null, 'chore: complete')}\n---\n${unterminatedBlock(null, 'chore: missing sections')}\n---\n${block(null, 'chore: complete again')}`;
    expect(verifyWellFormed({ file: 'memory/x.md', content })).toEqual([]);
    // And the real workspace day log carries no structural finding either.
    const scan = wellFormedScan({ memoryDir: path.join(workspaceRoot, 'memory') });
    expect(scan.filter((r) => r.file === 'memory/2026-12-07.md')).toEqual([]);
  });
});
