import { test, expect, describe, beforeEach, afterEach, setDefaultTimeout } from 'bun:test';
import { mkdtempSync, rmSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  parseBlocks,
  parseBlocksLiberated,
  verifyUnion,
  verifyWellFormed,
  isExemptMemoryFile,
  flatMemoryFiles,
  listMemoryMerges,
  unionScan,
  wellFormedScan,
  repairedAtHead,
  fusedHalvesSatisfiedAtHead,
  owedBlocks,
  droppedBlocks,
} from '../../scripts/helpers/memory-union-verify.ts';
import {
  acknowledgeFusedSignatures,
  fixFusedSeparatorsInContent,
  fixMemoryFileStructure,
  fusedSignatures,
  readStructureBaseline,
  unacknowledgedFusedSignatures,
} from '../../scripts/helpers/memory-structure-fix.ts';
import { rmWithRetry } from '../helpers/rm-with-retry.ts';

// Git-fixture suite: a bare `bun test <file>` (the pre-push hook) would apply the 5s default,
// which the redo-chain scans exceed on slow win32 hosts. Explicit file-level ceiling; the
// runner's per-file budget (scripts/test-runner.ts) still bounds CI.
setDefaultTimeout(60_000);

// ── Fixtures ─────────────────────────────────────────────────────────────────

/** One healthy session block in the verify-memory contract shape. */
function block(summary: string, body: string): string {
  return [
    '## Session Summary',
    '',
    summary,
    '',
    '## Changes',
    '',
    body,
    '',
    '## Decisions',
    '',
    `${summary} — decision recorded.`,
    '',
    '## Open Issues',
    '',
    'None.',
  ].join('\n');
}

let root: string;
let memoryDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'memory-union-verify-test-'));
  memoryDir = join(root, 'memory');
  mkdirSync(memoryDir, { recursive: true });
});

afterEach(() => {
  // EBUSY-retry + best-effort escalation (T-20261129-026): a bare rmSync here
  // hit Windows AV/indexer open handles (run 46225506990) and poisoned the
  // NEXT test (MP-T4 timeout) — a Temp dir left behind must never throw.
  rmWithRetry(root);
});

function git(args: string[], cwd: string = root): void {
  const res = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (res.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr.toString()}`);
  }
}

/** Write repo-local git config straight into .git/config (one fs append
 * instead of one `git config` spawn per key; spawns dominate on Windows). */
function writeGitConfig(entries: Array<[string, string]>, cwd: string = root): void {
  const sections = new Map<string, string[]>();
  for (const [key, value] of entries) {
    const dot = key.indexOf('.');
    const section = key.slice(0, dot);
    const lines = sections.get(section) ?? [];
    lines.push(`\t${key.slice(dot + 1)} = ${value}`);
    sections.set(section, lines);
  }
  let text = '';
  for (const [section, lines] of sections) text += `[${section}]\n${lines.join('\n')}\n`;
  appendFileSync(join(cwd, '.git', 'config'), text);
}
type FastImportCommit = {
  ref: string;
  from?: number; // 1-based index of an earlier commit in the list
  merge?: number;
  msg: string;
  files: Record<string, string>;
};

/** Build a whole fixture repo (init + config + history + worktree) with three
 * spawns: init, one `git fast-import`, one `reset --hard`. Commit N gets
 * mark :N; a commit without `from` continues its ref (or is a root commit).
 * Returns the tip sha of main. Replaces ~14 spawns of the checkout/merge dance. */
function fastImportRepo(commits: FastImportCommit[], cwd: string = root): string {
  git(['init', '-q', '-b', 'main'], cwd);
  writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']], cwd);
  const when = `${Math.floor(Date.now() / 1000)} +0000`;
  const ident = `test <test@example.com> ${when}`;
  const lines: string[] = [];
  commits.forEach((c, i) => {
    lines.push(`commit refs/heads/${c.ref}`, `mark :${i + 1}`, `author ${ident}`, `committer ${ident}`);
    lines.push(`data ${Buffer.byteLength(c.msg)}`, c.msg);
    if (c.from !== undefined) lines.push(`from :${c.from}`);
    if (c.merge !== undefined) lines.push(`merge :${c.merge}`);
    for (const [path, content] of Object.entries(c.files)) {
      lines.push(`M 100644 inline ${path}`, `data ${Buffer.byteLength(content)}`, content);
    }
    lines.push('');
  });
  const res = Bun.spawnSync(['git', 'fast-import', '--quiet'], {
    cwd,
    stdin: Buffer.from(lines.join('\n') + '\n'),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (res.exitCode !== 0) throw new Error(`git fast-import failed: ${res.stderr.toString()}`);
  git(['reset', '-q', '--hard', 'main'], cwd);
  return readFileSync(join(cwd, '.git', 'refs', 'heads', 'main'), 'utf8').trim();
}

/** The dropping-merge shape shared by many fixtures: base (A + tail), side
 * appends C, main appends B, and the merge resolution drops C. Same graph as
 * the former init/commit/checkout/conflict-merge sequence. */
function setupDroppingMergeRepo(): string {
  const a = block('A', 'alpha');
  const b = block('B', 'beta');
  const c = block('C', 'gamma');
  const f = 'memory/2026-11-04.md';
  return fastImportRepo([
    { ref: 'main', msg: 'base', files: { [f]: `${a}\n---\nSHARED-TAIL\n` } },
    { ref: 'side', from: 1, msg: 'side appends C', files: { [f]: `${a}\n---\n${c}\n---\nSHARED-TAIL-C\n` } },
    { ref: 'main', from: 1, msg: 'main appends B', files: { [f]: `${a}\n---\n${b}\n---\nSHARED-TAIL-B\n` } },
    { ref: 'main', from: 3, merge: 2, msg: 'merge side (resolution drops C)', files: { [f]: `${a}\n---\n${b}\n---\nSHARED-TAIL-B\n` } },
  ]);
}
/** A merge that stops on a conflict exits non-zero — that IS the success
 * signal here; the resolution write + commit below completes the merge. */
function gitAllowConflict(args: string[], cwd: string = root): void {
  Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
}

// ── parseBlocks ──────────────────────────────────────────────────────────────

describe('parseBlocks (verify-memory.ts:108-117 conventions)', () => {
  test('splits on \\n---\\n, trims, extracts heading and first line', () => {
    const content = `${block('A', 'alpha')}\n---\n${block('B', 'beta')}\n`;
    const blocks = parseBlocks(content);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].heading).toBe('Session Summary');
    // firstLine is the first CONTENT line (skips the heading line itself) —
    // otherwise the heading+firstLine fallback would match vacuously.
    expect(blocks[0].firstLine).toBe('A');
    expect(blocks[0].text.startsWith('## Session Summary')).toBe(true);
    expect(blocks[1].text).toContain('beta');
    expect(blocks[1].firstLine).toBe('B');
  });

  test('a block without a heading yields empty heading, text intact', () => {
    const blocks = parseBlocks('plain text block\n---\n## Session Summary\nx');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].heading).toBe('');
    expect(blocks[0].firstLine).toBe('plain text block');
  });

  test('empty content yields zero blocks', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(parseBlocks('   \n  \n')).toEqual([]);
  });
});

// ── verifyUnion (Arm A pure core) ────────────────────────────────────────────

describe('verifyUnion (design §5.1 rules 1-4)', () => {
  test('all parent blocks present in merged → pass (order-tolerant)', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const c = block('C', 'gamma');
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${b}\n`,
      theirs: `${a}\n---\n${c}\n`,
      merged: `${a}\n---\n${c}\n---\n${b}\n`, // reordered union is still a union
    });
    expect(findings).toEqual([]);
  });

  test('identical block in both parents deduped to one in merged → pass', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${b}\n`,
      theirs: `${a}\n---\n${b}\n`,
      merged: `${a}\n---\n${b}\n`, // deduplicated — correct union behavior
    });
    expect(findings).toEqual([]);
  });

  test('dropped block from the theirs side → dropped-block naming heading + parent', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const c = block('C', 'gamma');
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${b}\n`,
      theirs: `${a}\n---\n${c}\n`,
      merged: `${a}\n---\n${b}\n`, // C silently lost
    });
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe('dropped-block');
    expect(findings[0].file).toBe('memory/2026-11-04.md');
    expect(findings[0].detail).toContain('theirs');
    expect(findings[0].detail).toContain('Session Summary');
    expect(findings[0].detail).toContain('C'); // first content line names the block
  });

  test('dropped block from the ours side is attributed to ours', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${b}\n`,
      theirs: a,
      merged: a,
    });
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe('dropped-block');
    expect(findings[0].detail).toContain('ours');
    expect(findings[0].detail).toContain('B'); // first content line names the block
  });

  test('whitespace-reflowed block matched via heading+firstLine fallback → pass (design §5.1 rule 4)', () => {
    const a = block('A', 'alpha');
    // cosmetic whitespace change only — heading line and first content line intact
    const reflowed = block('B', 'beta').replace('\n\n## Open Issues', '\n## Open Issues');
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${block('B', 'beta')}\n`,
      theirs: a,
      merged: `${a}\n---\n${reflowed}\n`,
    });
    expect(findings).toEqual([]);
  });

  test('fused heading/separator (two Session Summary headings in one block) → fused-heading, NO phantom dropped-block (v1.10.0)', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    // the 11-04 incident shape: the '---' separator line was deleted but the
    // newline kept, so both Session Summary headings land in ONE split block
    const fused = `${a}\n${b}`;
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${b}\n`,
      theirs: a,
      merged: fused,
    });
    const kinds = findings.map((f) => f.kind);
    expect(kinds).toContain('fused-heading');
    // v1.10.0 (T-20261202-018, design
    // docs/designs/2026-12-04-memory-union-fused-block-design.md §3.1): the
    // second half's text IS verbatim-present inside the fused blob, and the
    // liberated parse resolves it — the phantom dropped-block finding the
    // strict parse produced here before v1.10.0 is GONE (the strict
    // fused-heading finding is the sole detector, and it still fires; the
    // union obligation is carried by the structural finding + its repair
    // path, not by an unrepairable phantom).
    expect(kinds).not.toContain('dropped-block');
  });

  test('separator-count violation alone → malformed-result', () => {
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    // extra separator: 2 blocks vs 2 separators (expected blocks === seps + 1)
    const bad = `${a}\n---\n---\n${b}\n`;
    const findings = verifyUnion({ file: 'memory/2026-11-04.md', ours: bad, theirs: '', merged: bad });
    expect(findings.map((f) => f.kind)).toContain('malformed-result');
  });

  // v1.3.0 (T-20261207-001, spec docs/designs/2026-12-07-citation-resolution-design.md):
  // test (v) — the chosen fix must NOT weaken Arm A. A 3.88-required block whose
  // first content line is a ticket citation passes when restored VERBATIM, and
  // still fails as a dropped block when that first line is edited ("repairing" the
  // citation). This is the exact deadlock shape the citation-resolution fix
  // removes on the 3.87 side without touching the union matcher.
  test('a required block whose first line is an edited ticket citation still fails (3.88 not weakened)', () => {
    const citingBlock = [
      '## Session Summary',
      '',
      'Closed T-20261206-004 and T-20261206-005 after the renumbering.',
      '',
      '## Changes',
      '',
      'tickets/governance/T-20261206-006.yaml — renamed',
      '',
      '## Decisions',
      '',
      'Renumber instead of restore.',
      '',
      '## Open Issues',
      '',
      'None.',
    ].join('\n');
    const a = block('A', 'alpha');

    // verbatim restore satisfies the gate
    const verbatim = verifyUnion({
      file: 'memory/2026-12-06.md',
      ours: `${a}\n---\n${citingBlock}\n`,
      theirs: a,
      merged: `${a}\n---\n${citingBlock}\n`,
    });
    expect(verbatim).toEqual([]);

    // the tempting repair — drop the dead citation from the first line — changes
    // firstLine, so heading+firstLine no longer matches: STILL a dropped block
    const edited = citingBlock.replace(
      'Closed T-20261206-004 and T-20261206-005 after the renumbering.',
      'Closed the renumbering follow-ups.',
    );
    const findings = verifyUnion({
      file: 'memory/2026-12-06.md',
      ours: `${a}\n---\n${citingBlock}\n`,
      theirs: a,
      merged: `${a}\n---\n${edited}\n`,
    });
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe('dropped-block');
    expect(findings[0].detail).toContain('ours');
    expect(findings[0].detail).toContain('T-20261206-004');
  });

  test('substantive rewrite that keeps heading+firstLine is the documented fallback blind spot, not a false drop', () => {
    const a = block('A', 'alpha');
    const rewritten = block('B', 'COMPLETELY DIFFERENT BODY').replace(
      'B — decision recorded.',
      'B — decision CHANGED.',
    );
    // heading + first line intact ('## Session Summary') → fallback matches.
    // Note: the fallback requires heading equality; both rewrite variants keep
    // the first line '## Session Summary' and heading 'Session Summary'.
    const findings = verifyUnion({
      file: 'memory/2026-11-04.md',
      ours: `${a}\n---\n${block('B', 'beta')}\n`,
      theirs: a,
      merged: `${a}\n---\n${rewritten}\n`,
    });
    expect(findings).toEqual([]);
  });
});

// ── verifyWellFormed (Arm B pure core) ───────────────────────────────────────

describe('verifyWellFormed (design §5.1 rule 3)', () => {
  test('healthy file → no findings', () => {
    const content = `${block('A', 'alpha')}\n---\n${block('B', 'beta')}\n`;
    expect(verifyWellFormed({ file: 'memory/2026-11-04.md', content })).toEqual([]);
  });

  test('empty file → vacuously well-formed', () => {
    expect(verifyWellFormed({ file: 'memory/x.md', content: '' })).toEqual([]);
    expect(verifyWellFormed({ file: 'memory/x.md', content: '  \n ' })).toEqual([]);
  });

  test('block not starting with a ## heading → malformed-result', () => {
    const content = `${block('A', 'alpha')}\n---\nplain stub without heading\n`;
    const findings = verifyWellFormed({ file: 'memory/2026-11-02.md', content });
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe('malformed-result');
    expect(findings[0].detail).toContain("## ' heading");
  });

  test('fused separator (two Session Summary headings, one block) → fused-heading', () => {
    // separator deleted, newline kept — the incident fuse shape; block and
    // separator counts both drop by one so the count invariant stays
    // consistent and fused-heading is the (correct) sole detector
    const content = `${block('A', 'alpha')}\n${block('B', 'beta')}\n`;
    const kinds = verifyWellFormed({ file: 'memory/x.md', content }).map((f) => f.kind);
    expect(kinds).toEqual(['fused-heading']);
  });

  test('extra separator → count invariant violation', () => {
    const content = `${block('A', 'alpha')}\n---\n---\n${block('B', 'beta')}\n`;
    const findings = verifyWellFormed({ file: 'memory/x.md', content });
    expect(findings.map((f) => f.kind)).toContain('malformed-result');
  });
});

// ── Scan-layer exemption (verify-memory.ts:37-42 set + archive subtree) ─────

describe('isExemptMemoryFile / flatMemoryFiles (scan-layer exemptions)', () => {
  test('verify-memory.ts exemption patterns honored', () => {
    expect(isExemptMemoryFile('memory/MEMORY.md')).toBe(true);
    expect(isExemptMemoryFile('memory/meeting-2026-11-01-review.md')).toBe(true);
    expect(isExemptMemoryFile('memory/adr-0007-x.md')).toBe(true);
    expect(isExemptMemoryFile('memory/2026-11-01-hub-meeting.md')).toBe(true);
    expect(isExemptMemoryFile('memory/archive/2026-10-01.md')).toBe(true);
    expect(isExemptMemoryFile('memory/skill-review/notes.md')).toBe(true);
  });

  test('flat session logs are NOT exempt', () => {
    expect(isExemptMemoryFile('memory/2026-11-04.md')).toBe(false);
    expect(isExemptMemoryFile('memory/2026-11-05.md')).toBe(false);
  });

  test('flatMemoryFiles lists only flat non-exempt .md files', () => {
    writeFileSync(join(memoryDir, '2026-11-04.md'), 'x');
    writeFileSync(join(memoryDir, 'MEMORY.md'), 'x');
    writeFileSync(join(memoryDir, 'meeting-x.md'), 'x');
    mkdirSync(join(memoryDir, 'archive'));
    writeFileSync(join(memoryDir, 'archive', 'old.md'), 'x');
    writeFileSync(join(memoryDir, 'notes.txt'), 'x');
    expect(flatMemoryFiles(memoryDir)).toEqual(['memory/2026-11-04.md']);
  });

  test('absent memory dir → empty list (documented no-op)', () => {
    expect(flatMemoryFiles(join(root, 'nope'))).toEqual([]);
  });
});

// ── Git plumbing (Arm A on synthetic merge shapes) ──────────────────────────

describe('unionScan on a synthetic git fixture (design §7 step-3.88 integration)', () => {
  function initRepo(): void {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
  }

  function commitAll(msg: string): void {
    git(['add', '-A']);
    git(['commit', '-q', '-m', msg]);
  }

  function setupDroppingMerge(): void {
    setupDroppingMergeRepo();
  }

  test('dropping merge → unionScan reports the dropped block with the merge commit', () => {
    setupDroppingMerge();
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].file).toBe('memory/2026-11-04.md');
    const kinds = results[0].findings.map((f) => f.kind);
    expect(kinds).toContain('dropped-block');
    // the incident-class finding: session block C, owed by the theirs side,
    // absent from the merged result (the fixture's SHARED-TAIL resolution
    // markers also legitimately appear as drops — conflict resolutions do
    // drop some theirs-side content; the gate flags, a human overrides)
    const dropC = results[0].findings.find((f) => f.kind === 'dropped-block' && f.detail.includes('"C"'));
    expect(dropC).toBeDefined();
    expect(dropC?.detail).toContain('theirs');
    expect(listMemoryMerges({ sinceDays: 365, maxCommits: 20, cwd: root })).toHaveLength(1);
  });

  test('clean union merge → no findings', () => {
    initRepo();
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n`);
    commitAll('base');
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n---\n${b}\n`);
    commitAll('side appends B');
    git(['checkout', '-q', 'main']);
    // no competing main-side change → fast-forward; force a real merge commit
    git(['merge', '--no-ff', '-q', '-m', 'merge side', 'side']);
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toEqual([]);
    expect(listMemoryMerges({ sinceDays: 365, maxCommits: 20, cwd: root })).toHaveLength(1);
  });

  test('bounded window: sinceDays=0 scans nothing even when merges exist', () => {
    setupDroppingMerge();
    expect(unionScan({ sinceDays: 0, maxCommits: 20, cwd: root })).toEqual([]);
    expect(listMemoryMerges({ sinceDays: 0, maxCommits: 20, cwd: root })).toEqual([]);
  });

  test('bounded window: maxCommits=0 scans nothing', () => {
    setupDroppingMerge();
    expect(unionScan({ sinceDays: 365, maxCommits: 0, cwd: root })).toEqual([]);
  });

  test('two-tier rollout: activation cutoff past → blocking; future → historical (ages out with the window)', () => {
    setupDroppingMerge();
    // activation in the past: the just-created merge is post-activation → blocking
    const blocking = unionScan({ sinceDays: 365, maxCommits: 20, activationIso: '2000-01-01T00:00:00Z', cwd: root });
    expect(blocking).toHaveLength(1);
    expect(blocking[0].tier).toBe('blocking');
    // activation in the future: the merge predates the gate → historical (WARN)
    const historical = unionScan({ sinceDays: 365, maxCommits: 20, activationIso: '2999-01-01T00:00:00Z', cwd: root });
    expect(historical).toHaveLength(1);
    expect(historical[0].tier).toBe('historical');
    // omitted activation = design-literal posture (everything blocking)
    const literal = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(literal[0].tier).toBe('blocking');
  });

  test('repo without a memory dir → empty scan (no-op)', () => {
    initRepo();
    writeFileSync(join(root, 'README.md'), 'x');
    commitAll('base');
    expect(unionScan({ sinceDays: 365, maxCommits: 20, cwd: root })).toEqual([]);
  });
});

// ── ENUM: redo-chain merge enumeration (T-20261129-024, v1.9.0) ──────────────
// The window behind steps 2 and 3.88 was a HEAD-rooted `git log -n maxCommits`
// prefix — a recency-ordered slice of ancestry. Interior redo merges (created
// on the PR branch by merging main INTO the branch, landed on main only via
// the final redo merge's SECOND parent — the #2235 shape) are older-dated
// than the merge flood and silently fell past the cap: their union debt was
// never scanned. v1.9.0 enumerates the whole `--since` date window (no count
// truncation) with maxCommits demoted to a LOUD hard safety valve.

describe('listMemoryMerges redo-chain enumeration (T-20261129-024, ENUM-T1..T4)', () => {
  /** Fixture git helpers with explicit commit dates — enumeration order is
   * commit-date order, so the redo-chain shape (interior merge OLDER than a
   * flood of newer merges) must be staged deterministically. */
  function gitEnv(args: string[], iso: string): void {
    const res = Bun.spawnSync(['git', ...args], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso },
    });
    if (res.exitCode !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${res.stderr.toString()}`);
    }
  }

  function initRepoLocal(): void {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
  }

  /** A conflict-stopping merge exits non-zero — that IS the success signal;
   * the resolution write + commit completes the merge. */
  function mergeAllowConflict(args: string[]): void {
    Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  }

  function commitAllAt(msg: string, iso: string): void {
    git(['add', '-A']);
    gitEnv(['commit', '-q', '-m', msg], iso);
  }

  /** ISO date `minutesAgo` minutes before now — larger = older commit. */
  function isoAt(minutesAgo: number): string {
    return new Date(Date.now() - minutesAgo * 60_000).toISOString();
  }

  function revParse(): string {
    return Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe' }).stdout.toString().trim();
  }

  /** Stream `fillers` filler-branch commits + `--no-ff` merge commits onto
   * main in a single git fast-import process, then sync the worktree. Same
   * topology and per-commit dates as the former spawn-per-step loop. */
  function fastImportFillers(fillers: number): void {
    const ident = (iso: string): string => `test <test@example.com> ${Math.floor(Date.parse(iso) / 1000)} +0000`;
    const headSha = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe' }).stdout.toString().trim();
    const lines: string[] = [];
    const data = (msg: string): void => {
      lines.push(`data ${Buffer.byteLength(msg)}`, msg);
    };
    for (let i = 0; i < fillers; i++) {
      const iso = isoAt(58 - i);
      const content = block(`F${i}`, `filler ${i}`);
      const parent = i === 0 ? headSha : `:${2 * i}`;
      lines.push(`commit refs/heads/filler-${i}`, `mark :${2 * i + 1}`);
      lines.push(`author ${ident(iso)}`, `committer ${ident(iso)}`);
      data(`filler ${i} adds file`);
      lines.push(`from ${parent}`, `M 100644 inline memory/filler-${i}.md`);
      data(content);
      lines.push('', 'commit refs/heads/main', `mark :${2 * i + 2}`);
      lines.push(`author ${ident(iso)}`, `committer ${ident(iso)}`);
      data(`merge filler ${i}`);
      lines.push(`from ${parent}`, `merge :${2 * i + 1}`, `M 100644 inline memory/filler-${i}.md`);
      data(content);
      lines.push('');
    }
    const res = Bun.spawnSync(['git', 'fast-import', '--quiet'], {
      cwd: root,
      stdin: Buffer.from(lines.join('\n') + '\n'),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    if (res.exitCode !== 0) throw new Error(`git fast-import failed: ${res.stderr.toString()}`);
    git(['reset', '-q', '--hard', 'main']);
  }
  /** The #2235 redo-chain shape: base with a shared tail; a side branch
   * appends block C; main appends block B (divergence); the INTERIOR redo
   * merge merges main INTO the side branch and drops B; `fillers` newer
   * memory-touching merges flood main (new filler files — added files
   * produce no findings, keeping the scan clean); finally the redo merge
   * merges side INTO main and drops C. Every commit gets an explicit date:
   * interior (60min ago) oldest, fillers (37-58min) middle, redo (30min)
   * newest — so the interior merge sorts at position fillers+2, past any
   * small `-n` cap. Returns the interior and redo merge SHAs. */
  function setupRedoChain(fillers: number): { interiorSha: string; redoSha: string } {
    initRepoLocal();
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const c = block('C', 'gamma');
    writeFileSync(join(memoryDir, '2026-11-29.md'), `${a}\n---\nSHARED-TAIL\n`);
    commitAllAt('base', isoAt(120));
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(memoryDir, '2026-11-29.md'), `${a}\n---\n${c}\n---\nSHARED-TAIL-C\n`);
    commitAllAt('side appends C', isoAt(119));
    git(['checkout', '-q', 'main']);
    writeFileSync(join(memoryDir, '2026-11-29.md'), `${a}\n---\n${b}\n---\nSHARED-TAIL-B\n`);
    commitAllAt('main appends B', isoAt(118));
    // interior redo merge: main INTO side, resolution drops B — the interior
    // merge carries the union debt and is reachable from main only via the
    // redo merge's second parent.
    git(['checkout', '-q', 'side']);
    gitAllowConflict(['merge', '--no-commit', '--no-ff', 'main']);
    writeFileSync(join(memoryDir, '2026-11-29.md'), `${a}\n---\n${c}\n---\nSHARED-TAIL-C\n`);
    commitAllAt('interior redo merge (drops B)', isoAt(60));
    const interiorSha = revParse();
    // flood: `fillers` memory-touching merges on main, all NEWER than the
    // interior merge. Each filler file is a WELL-FORMED block absent from
    // both parents — an added file with no parent blocks produces no
    // findings, keeping the fixture's scan clean apart from the two redo
    // merges under test.
    git(['checkout', '-q', 'main']);
    // Built in ONE `git fast-import` stream (same graph as a per-filler
    // checkout/commit/merge loop, without ~5 spawns per filler).
    if (fillers > 0) fastImportFillers(fillers);
    // redo merge: side INTO main, resolution drops C — the merge whose
    // second parent is the interior merge.
    gitAllowConflict(['merge', '--no-commit', '--no-ff', 'side']);
    writeFileSync(join(memoryDir, '2026-11-29.md'), `${a}\n---\n${b}\n---\nSHARED-TAIL-B\n`);
    commitAllAt('redo merge (drops C)', isoAt(30));
    const redoSha = revParse();
    return { interiorSha, redoSha };
  }

  test('ENUM-T1: production sizing enumerates the WHOLE date window — interior redo merge included and scanned', () => {
    // 22 fillers put the interior merge at position 24 of 24 in commit-date
    // order — the shape the v1.8.0 `-n 20` prefix silently evicted (live
    // evidence: origin/main 2026-11-29, 694bc44d at position 49 of 129).
    // v1.9.0 has no count truncation: with the production valve sizing the
    // entire window is enumerated. (The parameter semantics changed with the
    // fix — maxCommits is now the loud valve — so the cross-version RED pin
    // is ENUM-T4's loud-truncation property, not this coverage pin.)
    const { interiorSha, redoSha } = setupRedoChain(22);
    const merges = listMemoryMerges({ sinceDays: 2, maxCommits: 500, cwd: root });
    // full-window coverage: redo + 22 fillers + interior = 24 merges
    expect(merges).toHaveLength(24);
    const interior = merges.find((m) => m.commit === interiorSha);
    expect(interior).toBeDefined();
    // the interior merge's union debt is scanned: it dropped main's block B
    const results = unionScan({ sinceDays: 2, maxCommits: 500, cwd: root });
    const interiorFinding = results.find((r) => r.commit === interiorSha);
    expect(interiorFinding).toBeDefined();
    expect(interiorFinding?.findings.some((f) => f.kind === 'dropped-block')).toBe(true);
    // and the redo merge itself is still scanned (drops side's block C)
    const redoFinding = results.find((r) => r.commit === redoSha);
    expect(redoFinding).toBeDefined();
    expect(redoFinding?.findings.some((f) => f.kind === 'dropped-block')).toBe(true);
  });

  test('ENUM-T2: interior merge reachable only via the redo merge second parent is enumerated (no flood)', () => {
    const { interiorSha } = setupRedoChain(0);
    const merges = listMemoryMerges({ sinceDays: 2, maxCommits: 20, cwd: root });
    const interior = merges.find((m) => m.commit === interiorSha);
    expect(interior).toBeDefined();
    // second-parent shape: the interior merge carries TWO parents and is not
    // on main's first-parent chain
    expect(interior?.parents).toHaveLength(2);
  });

  test('ENUM-T3: bounded-window off-switch preserved on the redo-chain fixture', () => {
    setupRedoChain(22);
    expect(listMemoryMerges({ sinceDays: 0, maxCommits: 100, cwd: root })).toEqual([]);
    expect(listMemoryMerges({ sinceDays: 2, maxCommits: 0, cwd: root })).toEqual([]);
    expect(unionScan({ sinceDays: 0, maxCommits: 100, cwd: root })).toEqual([]);
  });

  test('ENUM-T4: the hard safety valve truncates loudly, never silently (RED at 1.8.0 / GREEN at 1.9.0)', () => {
    setupRedoChain(22);
    const warnings: string[] = [];
    const orig = console.warn;
    console.warn = (msg: unknown) => warnings.push(String(msg));
    let targets: ReturnType<typeof listMemoryMerges>;
    try {
      // valve at 5 < 24 enumerated merges → truncate + WARN (hard bound holds)
      targets = listMemoryMerges({ sinceDays: 2, maxCommits: 5, cwd: root });
    } finally {
      console.warn = orig;
    }
    expect(targets).toHaveLength(5);
    expect(warnings.some((w) => w.includes('hard safety valve'))).toBe(true);
    // and the off-switch still wins over the valve
    expect(listMemoryMerges({ sinceDays: 2, maxCommits: -1, cwd: root })).toEqual([]);
  });
});

// ── wellFormedScan (Arm B plumbing) ──────────────────────────────────────────

describe('wellFormedScan (Arm B worktree sweep)', () => {
  test('healthy worktree → no entries; corrupted block → one entry naming the file', () => {
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n`);
    writeFileSync(join(memoryDir, '2026-11-05.md'), `${block('B', 'beta')}\n---\nplain stub\n`);
    const results = wellFormedScan({ memoryDir });
    expect(results).toHaveLength(1);
    expect(results[0].file).toBe('memory/2026-11-05.md');
    expect(results[0].findings[0].kind).toBe('malformed-result');
  });

  test('absent memory dir → empty (documented no-op)', () => {
    expect(wellFormedScan({ memoryDir: join(root, 'nope') })).toEqual([]);
  });
});

// ── repairedAtHead + the repaired-at-head tier (T-20261105-002 v1.1.0) ───────

describe('repairedAtHead (T-20261105-002 repair-completion predicate)', () => {
  const PAUSE = 'governance ticket batch paused for tonight (user request); resumes 2026-11-03 04:00 KST';
  // v1.8.0 signature: `merged` models the merge blob the findings tier on
  // (the debt these fixtures answer is the merge-time drop of the second
  // block — the make-dropping-merge shape: one parent deletes the block,
  // the merge takes the deletion).
  const MERGE_DROPPED_SECOND = `${block('A', 'alpha')}\n`;

  test('un-headed parent block absorbed verbatim into a headed head block → repaired', () => {
    const ours = `${block('A', 'alpha')}\n---\n${PAUSE}\n`;
    const head = `${block('A', 'alpha')}\n---\n## Session Summary\n\n${PAUSE}\n\n## Changes\n\nnone.\n`;
    expect(repairedAtHead({ ours, theirs: ours, merged: MERGE_DROPPED_SECOND, head })).toBe(true);
  });

  test('block fully absent from head → not repaired', () => {
    const ours = `${block('A', 'alpha')}\n---\n${PAUSE}\n`;
    const head = `${block('A', 'alpha')}\n`;
    expect(repairedAtHead({ ours, theirs: ours, merged: MERGE_DROPPED_SECOND, head })).toBe(false);
  });

  test('headed parent block restored by heading+firstLine → repaired (strict path unchanged)', () => {
    const dropped = block('B', 'beta');
    const ours = `${block('A', 'alpha')}\n---\n${dropped}\n`;
    const head = `${block('A', 'alpha')}\n---\n${dropped}\n`;
    expect(repairedAtHead({ ours, theirs: ours, merged: MERGE_DROPPED_SECOND, head })).toBe(true);
  });

  test('headed parent block present only as a substring → NOT repaired (containment cannot fake a heading)', () => {
    const dropped = block('B', 'beta');
    const ours = `${block('A', 'alpha')}\n---\n${dropped}\n`;
    // head merely quotes B's body text inside an unrelated block — no heading match
    const head = `${block('A', 'alpha')}\n---\n## Session Summary\n\nB beta quoted: beta — decision recorded.\n`;
    expect(repairedAtHead({ ours, theirs: ours, merged: MERGE_DROPPED_SECOND, head })).toBe(false);
  });

  test('no dropped blocks → vacuously repaired', () => {
    const clean = block('A', 'alpha');
    expect(repairedAtHead({ ours: clean, theirs: clean, merged: clean, head: clean })).toBe(true);
  });
});

// ── repairedAtHead satisfaction = the PRINTED merge-time debt (v1.8.0,
//    T-20261129-019) ──────────────────────────────────────────────────────────
//
// The 2026-11-29 defect: the gate's findings enumerate drops against the
// MERGED BLOB (droppedBlocks(ours, theirs, merged) inside verifyUnion), but
// v1.1.0's satisfaction predicate enumerated drops against the FULL parent
// union vs the WORKING TREE. When a merge DELIVERED a parent block that the
// worktree later lost (the non-merge-loss class — undetectable by the gate's
// own documented limits, design §5.3), that block was never printed by the
// findings yet still failed the predicate: restoring every NAMED block left
// the finding FATAL forever — the printed Fix guidance was unsatisfiable
// (merges 694bc44d/85391583d/ef741b7db/5b0130650, two worktrees, byte-for-byte
// restores). This is the v1.5.0 head-side principle applied to the repair
// predicate: the debt that matters is what the findings print.

describe('repairedAtHead satisfaction = the printed merge-time debt (T-20261129-019)', () => {
  test('RV-T1 (the morning shape): merge-delivered block lost from the worktree does NOT block the printed debt repair', () => {
    const a = block('A', 'alpha'); // ours-only; the merge DELIVERED it (in the merged blob)
    const c = block('C', 'gamma'); // theirs-only; the merge DROPPED it — the printed finding
    const ours = `${a}`;
    const theirs = `${c}`;
    const merged = `${a}`; // side-taken resolution: delivers A, drops C
    // the guidance-following restore: C back verbatim as a top-level fragment;
    // the merge-delivered A is absent from the worktree (later non-merge loss —
    // the redo-chain class the gate never prints). v1.7.0 semantics returned
    // FALSE here (A failed the full-union check) — the unsatisfiable FATAL.
    const headRestored = `${c}`;
    expect(repairedAtHead({ ours, theirs, merged, head: headRestored })).toBe(true);
    // and the full-union posture is still honored where it IS satisfiable:
    expect(repairedAtHead({ ours, theirs, merged, head: `${a}\n---\n${c}` })).toBe(true);
    // the printed debt itself still blocks when unrestored:
    expect(repairedAtHead({ ours, theirs, merged, head: `${a}` })).toBe(false);
  });

  test('RV-T2 (comment-leading block): marker-less and marker-carrying restores both satisfy — fallback and exact paths', () => {
    const a = block('A', 'alpha');
    // the dev-sync 1.50.0 session marker: the parent blob's block carries it
    const marked = `<!-- dev-sync:session branch=x -->\n${block('C', 'gamma')}`;
    const ours = `${a}\n---\n${marked}`;
    const theirs = `${a}`;
    const merged = `${a}`; // the merge dropped the marked block
    // restore WITHOUT the marker: exact text differs → heading+firstLine
    // fallback must carry the satisfaction (verifyWellFormed's v1.3.0 comment
    // skip covers well-formedness only — the matcher never needed it, because
    // heading/firstLine extraction is comment-independent by construction)
    const headMarkerless = `${a}\n---\n${block('C', 'gamma')}`;
    expect(repairedAtHead({ ours, theirs, merged, head: headMarkerless })).toBe(true);
    // restore WITH the marker: exact-text path
    const headMarked = `${a}\n---\n${marked}`;
    expect(repairedAtHead({ ours, theirs, merged, head: headMarked })).toBe(true);
  });

  test('RV-T3 (match-rule strictness): reflow satisfies via fallback; a different first line does NOT', () => {
    const a = block('A', 'alpha');
    const c = block('C', 'gamma');
    const ours = `${a}\n---\n${c}`;
    const theirs = `${a}`;
    const merged = `${a}`; // the merge dropped C
    // cosmetic reflow: heading + first content line intact → fallback satisfies
    const reflowed = c.replace('\n\n## Open Issues', '\n## Open Issues');
    expect(repairedAtHead({ ours, theirs, merged, head: `${a}\n---\n${reflowed}` })).toBe(true);
    // same heading, DIFFERENT first content line → no match path fires → the
    // printed debt still blocks (no relaxation of the matcher). (A rewrite
    // that keeps heading+firstLine is the documented fallback blind spot —
    // accepted by design, see the verifyUnion suite.)
    const rewritten = block('OTHER SUMMARY', 'different session entirely');
    expect(repairedAtHead({ ours, theirs, merged, head: `${a}\n---\n${rewritten}` })).toBe(false);
  });
});

describe('unionScan repaired-at-head tier (T-20261105-002)', () => {
  function localGit(args: string[]): void {
    spawnSync('git', args, { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  }
  function localCommit(msg: string): void {
    localGit(['add', '-A']);
    localGit(['commit', '-q', '-m', msg]);
  }
  /** Same dropping-merge shape as setupDroppingMerge (scoped there), local here. */
  function localDroppingMerge(): void {
    setupDroppingMergeRepo();
  }

  test('a repaired worktree re-tiers the dropping merge repaired-at-head; unrepaired stays blocking', () => {
    localDroppingMerge();
    // unrepaired worktree → blocking
    const unrepaired = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(unrepaired).toHaveLength(1);
    expect(unrepaired[0].tier).toBe('blocking');
    // repair: absorb the dropped block C into a headed block in the worktree
    const c = block('C', 'gamma');
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n---\n${block('B', 'beta')}\n---\nSHARED-TAIL-B\n---\n${c}\n---\nSHARED-TAIL-C\n`);
    const repaired = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(repaired).toHaveLength(1);
    expect(repaired[0].tier).toBe('repaired-at-head');
    expect(repaired[0].findings.some((f) => f.kind === 'dropped-block')).toBe(true);
  });

  test('T19-E2E (T-20261129-019 restore-then-pass): a merge-delivered block lost by a later non-merge commit does NOT keep the printed debt FATAL', () => {
    // The 2026-11-29 morning shape end-to-end: the resolution drops C (the
    // printed debt), the merge DELIVERS A, and a later PLAIN (non-merge)
    // commit removes A from the committed state — the undetectable loss class
    // (design §5.3) that v1.7.0 satisfaction illegally re-opened as an
    // unprintable, unrepairable FATAL. The guidance-following restore names
    // exactly the printed blocks; the gate must PASS.
    localDroppingMerge();
    const mergeSha = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
      .stdout.toString()
      .trim();
    // the later non-merge loss: A vanishes from the committed state
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('B', 'beta')}\n---\nSHARED-TAIL-B\n`);
    localCommit('plain commit drops merge-delivered A (the redo-chain loss class)');
    // the guidance-following restore: exactly the PRINTED blocks (C and its
    // SHARED-TAIL-C marker) back verbatim as top-level fragments, STAGED —
    // pins that satisfaction reads the working tree, not the index shape
    const c = block('C', 'gamma');
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('B', 'beta')}\n---\nSHARED-TAIL-B\n---\n${c}\n---\nSHARED-TAIL-C\n`);
    localGit(['add', '-A']);
    // RED at v1.7.0: tier stayed 'blocking' (A failed the full-union check)
    const scan = unionScan({ sinceDays: 365, maxCommits: 20, activationIso: '2000-01-01T00:00:00Z', cwd: root });
    expect(scan).toHaveLength(1);
    expect(scan[0].commit).toBe(mergeSha);
    expect(scan[0].tier).toBe('repaired-at-head'); // GREEN: the printed debt is satisfied
    // the finding itself is still reported (INFO-tier visibility, ages out)
    expect(scan[0].findings.some((f) => f.kind === 'dropped-block' && f.detail.includes('"C"'))).toBe(true);
  });

  test('archival deletion with a MEMORY.md tombstone re-tiers repaired-at-head; clobber deletion stays blocking (v1.1.1)', () => {
    localGit(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
    const logRel = join(memoryDir, '2026-11-06.md');
    const idxRel = join(memoryDir, 'MEMORY.md');
    writeFileSync(logRel, `${block('A', 'alpha')}\n`);
    writeFileSync(idxRel, '| Date | Summary |\n|---|---|\n');
    localCommit('base');
    localGit(['checkout', '-q', '-b', 'side']);
    writeFileSync(logRel, `${block('A', 'alpha')}\n---\n${block('S', 'side')}\n`);
    localCommit('side appends S');
    localGit(['checkout', '-q', 'main']);
    rmSync(logRel); // archive-memory 7-day retention deletes the log
    localCommit('archive deletes the log');
    spawnSync('git', ['merge', '--no-commit', '--no-ff', 'side'], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    localGit(['rm', '-q', '2026-11-06.md'.replace(/^/, 'memory/')]);
    localCommit('merge side (archival deletion survives)');
    // WITH the MEMORY.md tombstone row for the deleted log → sanctioned archival
    writeFileSync(idxRel, '| Date | Summary |\n|---|---|\n| 2026-11-06 | archived — retention cycle |\n');
    const archived = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(archived).toHaveLength(1);
    expect(archived[0].tier).toBe('repaired-at-head');
    // WITHOUT the tombstone → a genuine clobber deletion stays blocking
    writeFileSync(idxRel, '| Date | Summary |\n|---|---|\n');
    const clobber = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(clobber[0].tier).toBe('blocking');
  });

  test('archive-location fallback: a repaired log that the archive step then moved re-tiers repaired-at-head (T-20261106-007)', () => {
    localDroppingMerge();
    // the documented repair first: restore the file with every parent block
    const repairedContent = [
      block('A', 'alpha'),
      block('B', 'beta'),
      'SHARED-TAIL-B',
      block('C', 'gamma'),
      'SHARED-TAIL-C',
    ].join('\n---\n');
    writeFileSync(join(memoryDir, '2026-11-04.md'), repairedContent + '\n');
    // then the archive step (former step 3.8, now a manual weekly action) moves it — the repair now lives in memory/archive/
    mkdirSync(join(memoryDir, 'archive'), { recursive: true });
    renameSync(join(memoryDir, '2026-11-04.md'), join(memoryDir, 'archive', '2026-11-04.md'));
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('repaired-at-head');
  });

  test('a log absent from BOTH the worktree and the archive stays blocking (no positive evidence)', () => {
    localDroppingMerge();
    rmSync(join(memoryDir, '2026-11-04.md'));
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('blocking');
  });

  // ── v1.4.0: the T-20261117-008 archival-provenance tier (design
  //    docs/designs/2026-11-18-memory-union-archival-tier-design.md §2) ──────
  /** The v1.4.0 shape: the file EXISTED at the dropping merge (so the v1.1.1
   * merged===null tombstone arm never runs), and a LATER housekeeping commit
   * archived the whole log — worktree file gone, MEMORY.md tombstone row left
   * behind (the archive-memory.ts documented convention). */
  function archiveLogWithTombstone(tombstone: boolean): void {
    localDroppingMerge();
    if (tombstone) {
      writeFileSync(
        join(memoryDir, 'MEMORY.md'),
        '| Date | Summary |\n|---|---|\n| 2026-11-04 | archived — retention cycle |\n',
      );
    } else {
      writeFileSync(join(memoryDir, 'MEMORY.md'), '| Date | Summary |\n|---|---|\n');
    }
    rmSync(join(memoryDir, '2026-11-04.md')); // housekeeping archival (former step 3.8, now manual)
    localCommit('housekeeping archives the dropped log');
  }

  test('block-drop on a merge whose log was LATER archived, no archive copy → historical (T-20261117-008 fresh-worktree shape)', () => {
    archiveLogWithTombstone(true);
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('historical');
    expect(results[0].findings.some((f) => f.kind === 'dropped-block')).toBe(true);
  });

  test('same archival shape WITHOUT the MEMORY.md tombstone row stays blocking (fail-closed)', () => {
    archiveLogWithTombstone(false);
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('blocking');
  });

  test('tombstone present but the archive copy is readable and damaged → blocking (readable evidence outranks provenance)', () => {
    archiveLogWithTombstone(true);
    // the archive holds what the merge produced — C is NOT in it
    mkdirSync(join(memoryDir, 'archive'), { recursive: true });
    writeFileSync(
      join(memoryDir, 'archive', '2026-11-04.md'),
      `${block('A', 'alpha')}\n---\n${block('B', 'beta')}\n---\nSHARED-TAIL-B\n`,
    );
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('blocking');
  });

  test('tombstone present and the archive copy carries the parent-union → repaired-at-head (v1.2.0 arm in the provenance context)', () => {
    archiveLogWithTombstone(true);
    mkdirSync(join(memoryDir, 'archive'), { recursive: true });
    const repairedContent = [
      block('A', 'alpha'),
      block('B', 'beta'),
      'SHARED-TAIL-B',
      block('C', 'gamma'),
      'SHARED-TAIL-C',
    ].join('\n---\n');
    writeFileSync(join(memoryDir, 'archive', '2026-11-04.md'), repairedContent + '\n');
    const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(results).toHaveLength(1);
    expect(results[0].tier).toBe('repaired-at-head');
  });
});

// ── owedBlocks (v1.5.0, T-20261118-003 — design §3.1 §4.1) ───────────────────

describe('owedBlocks (the gate debt inventory behind step-2 sparing, T-20261118-003)', () => {
  function commitAll(msg: string): void {
    git(['add', '-A']);
    git(['commit', '-q', '-m', msg]);
  }
  /** Same dropping-merge shape as localDroppingMerge, plus the merge SHA. */
  function setupOwedFixture(): string {
    setupDroppingMergeRepo();
    const res = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    return res.stdout.toString().trim();
  }

  test('OW-T1: dropping merge + worktree lacking the block → owed, parent- and commit-labeled', () => {
    const mergeSha = setupOwedFixture();
    // post-merge worktree = the merged blob (block C absent) — nothing restored yet
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(owed.length).toBeGreaterThan(0);
    const owedC = owed.find((o) => o.block.text === block('C', 'gamma'));
    expect(owedC).toBeDefined();
    expect(owedC!.parent).toBe('theirs');
    expect(owedC!.commit).toBe(mergeSha);
    expect(owedC!.file).toBe('memory/2026-11-04.md');
    expect(owedC!.block.heading).toBe('Session Summary');
    expect(owedC!.block.firstLine).toBe('C');
    // the SHARED-TAIL-C un-headed drop is owed too — same rules as droppedBlocks
    expect(owed.some((o) => o.block.text === 'SHARED-TAIL-C' && o.parent === 'theirs')).toBe(true);
  });

  test('OW-T2: worktree carrying the union → the merge-time inventory is UNCHANGED (repaired, not forgiven)', () => {
    setupOwedFixture();
    // the restoration satisfies repairedAtHead (unionScan tiers the group
    // repaired-at-head) but does NOT shrink the debt inventory: the merged
    // blob is immutable and the gate still "owes" the dropped block until the
    // merge ages out — that is exactly why DL-T1's sparing keeps working for
    // an already-restored block (head-side clarification, see helper v1.5.0).
    writeFileSync(
      join(memoryDir, '2026-11-04.md'),
      `${block('A', 'alpha')}\n---\n${block('B', 'beta')}\n---\nSHARED-TAIL-B\n---\n${block('C', 'gamma')}\n---\nSHARED-TAIL-C\n`,
    );
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(owed.some((o) => o.block.text === block('C', 'gamma') && o.parent === 'theirs')).toBe(true);
  });

  test('OW-T3: merge-touched file absent from the worktree → contributes nothing', () => {
    setupOwedFixture();
    rmSync(join(memoryDir, '2026-11-04.md'));
    // the tier arms (archive fallback, tombstone provenance) own the absent-file
    // shape — the debt inventory is worktree-scoped by contract (design §3.1)
    expect(owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root })).toEqual([]);
  });

  test('OW-T4: no in-window merges → []', () => {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com']]);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n`);
    commitAll('plain commit, no merges');
    expect(owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root })).toEqual([]);
    // zero window/maxCommits also disables the sweep (listMemoryMerges contract)
    expect(owedBlocks({ sinceDays: 0, maxCommits: 20, cwd: root })).toEqual([]);
    expect(owedBlocks({ sinceDays: 365, maxCommits: 0, cwd: root })).toEqual([]);
  });
});

// ── v1.6.0 absentOk (U-20261120-001 — design docs/designs/2026-11-20-runner-
//    hardening-integrity-design.md §3.5 + §8 PR-4 tests a-d) ──────────────────

describe('absentOk exit-128 classification (v1.6.0, U-20261120-001)', () => {
  function commitAll(msg: string): void {
    git(['add', '-A']);
    git(['commit', '-q', '-m', msg]);
  }
  /** One-side-taken merge: memory/2026-11-05.md is ADDED on the side branch
   * only — the ours-side parent blob read is the absent-path shape (exit 128)
   * that produced the 20+ anonymous WARN storm per scan. */
  function setupOneSideTakenMerge(): string {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n`);
    commitAll('base');
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(memoryDir, '2026-11-05.md'), `${block('S', 'side-only')}\n`);
    commitAll('side adds a new log');
    git(['checkout', '-q', 'main']);
    git(['merge', '--no-ff', '-q', '-m', 'merge side (one-side-taken)', 'side']);
    const res = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    return res.stdout.toString().trim();
  }

  /** Capture the module's stderr WARN / stdout INFO channels for one sweep. */
  function captureChannels(): { warns: string[]; infos: string[] } {
    const warns: string[] = [];
    const infos: string[] = [];
    const origWarn = console.warn;
    const origInfo = console.info;
    console.warn = (m: unknown) => warns.push(String(m));
    console.info = (m: unknown) => infos.push(String(m));
    return {
      warns,
      infos,
      restore: () => {
        console.warn = origWarn;
        console.info = origInfo;
      },
    };
  }

  test('(a) absent-side read emits NO warn (the 20+-row storm is gone)', () => {
    const mergeSha = setupOneSideTakenMerge();
    const cap = captureChannels();
    try {
      const results = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
      // the merge is a clean union (blocks only exist on one side) → no findings
      expect(results).toEqual([]);
      expect(listMemoryMerges({ sinceDays: 365, maxCommits: 20, cwd: root })).toHaveLength(1);
      expect(mergeSha.length).toBe(40);
      expect(cap.warns.filter((w) => w.includes('failed (exit'))).toEqual([]);
    } finally {
      cap.restore();
    }
  });

  test('(b) sweep ends with exactly ONE INFO naming the absent ref', () => {
    setupOneSideTakenMerge();
    // the absent read is the OURS-side parent blob (the file does not exist on
    // main's parent) — the INFO must name that exact <sha>:<file> ref
    const p1 = Bun.spawnSync(['git', 'rev-parse', 'HEAD^'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
      .stdout.toString()
      .trim();
    const cap = captureChannels();
    try {
      unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
      expect(cap.infos).toHaveLength(1);
      expect(cap.infos[0]).toContain('1 absent-side blob reads');
      expect(cap.infos[0]).toContain('documented no-data — file added/deleted between sides');
      expect(cap.infos[0]).toContain(`${p1}:memory/2026-11-05.md`);
    } finally {
      cap.restore();
    }
  });

  test('(c) genuine failure (non-log-sourced sweep in a non-repo) still warns with the failing ref named', () => {
    const plain = mkdtempSync(join(tmpdir(), 'muv-strict-warn-'));
    const cap = captureChannels();
    try {
      // listMemoryMerges' strict `git log` (args[1] = --merges) is NOT
      // absentOk — a genuine 128 here must WARN, now naming the ref (v1.6.0
      // item 4), instead of the old anonymous message.
      expect(listMemoryMerges({ sinceDays: 365, maxCommits: 20, cwd: plain })).toEqual([]);
      expect(cap.warns.some((w) => w.includes('git log failed (exit') && w.includes('on --merges'))).toBe(true);
      expect(cap.infos).toEqual([]); // strict failures never enter the absent collector
    } finally {
      cap.restore();
      rmWithRetry(plain); // same EBUSY-class teardown hardening (T-20261129-026)
    }
  });

  test('(d) loop-regression pin: one-side-taken merge + same-branch re-run converges in one 3.88 pass (U-20261120-001, v1.5.0 spare semantics hold)', () => {
    // The earlier same-id report: a merge resolution that took ONE side
    // (dropping the other side's blocks), the guidance-following restore, and
    // the next /sync on the same branch re-collapsing the restored block
    // because step 2 did not spare it. Convergence contract (v1.5.0 + v1.6.0):
    // owedBlocks keeps the MERGE-TIME debt (step 2 spares the restored
    // segment) while unionScan tiers the group repaired-at-head (the gate
    // PASSES — no FATAL, no re-collapse), and both stay true on the re-run.
    const a = block('A', 'alpha');
    const b = block('B', 'beta');
    const c = block('C', 'gamma');
    const mergeSha = setupDroppingMergeRepo();

    const cap = captureChannels();
    try {
      // run 1 (the sync that FATALs pre-v1.5.0): the debt is inventoried for
      // step-2 sparing AND the gate still flags the unrepaired worktree
      const owed1 = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
      expect(owed1.some((o) => o.commit === mergeSha && o.block.text === c && o.parent === 'theirs')).toBe(true);
      const scan1 = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
      expect(scan1).toHaveLength(1);
      expect(scan1[0].tier).toBe('blocking'); // the FATAL the repair answers
      // the guidance-following restore into the working tree
      writeFileSync(
        join(memoryDir, '2026-11-04.md'),
        `${a}\n---\n${b}\n---\nSHARED-TAIL-B\n---\n${c}\n---\nSHARED-TAIL-C\n`,
      );
      // run 2 (same-branch re-run): convergence — the gate passes (no
      // re-collapse FATAL) and the merge-time debt still spares the segment
      const scan2 = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
      expect(scan2).toHaveLength(1);
      expect(scan2[0].tier).toBe('repaired-at-head');
      const owed2 = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
      expect(owed2.some((o) => o.block.text === c && o.parent === 'theirs')).toBe(true);
      expect(cap.warns.filter((w) => w.includes('failed (exit'))).toEqual([]); // no storm, ever
    } finally {
      cap.restore();
    }
  });
});

// ── owedBlocks merged-present sparing (v1.7.0, T-20261123-009 — design
//    docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §2.4) ───────
//
// The PR #2160 incident: a merge DELIVERED a theirs-side branch=main session
// block into the merged blob; a non-merge loss then removed it from the
// committed state; the manual restore was re-collapsed by a retry's step-2
// same-branch replace, because owedBlocks() keyed on MERGE-TIME debt only and
// a block present in `merged` produces no entry — the restored segment had
// nothing to fingerprint-match. v1.7.0 adds the `merged-present` class: one
// entry per block of the merged blob, git-side MEMBERSHIP (no run-time
// worktree delta — the restored block IS in the worktree at the fateful run,
// so a "merged minus worktree" inventory would be empty exactly when sparing
// must fire; the same paradox v1.5.0 solved for merge-time debt).

describe('owedBlocks merged-present sparing (T-20261123-009)', () => {
  function commitAll(msg: string): void {
    git(['add', '-A']);
    git(['commit', '-q', '-m', msg]);
  }
  /** The dev-sync session marker line — a merge-delivered session block
   * carries it, and the incident restore was verbatim WITH the marker. */
  function markedBlock(summary: string, body: string): string {
    return `<!-- dev-sync:session branch=main -->\n${block(summary, body)}`;
  }
  const C_MARKED = () => markedBlock('C', 'gamma');

  /** Clean --no-ff merge that DELIVERS the theirs-side marked block C into the
   * merged blob (zero merge-drop debt), then — unless skipped — a plain
   * (non-merge) commit that removes C from committed state (the incident's
   * loss class: worktree-level loss, no memory-touching merge involved). */
  function setupMergeDeliveredFixture(opts?: { skipPlainLoss?: boolean; branch?: string }): string {
    const sideBranch = opts?.branch ?? 'side'; // distinct per sub-fixture: re-init keeps refs
    fastImportRepo([
      { ref: 'main', msg: 'base', files: { 'memory/2026-11-04.md': `${block('A', 'alpha')}\n` } },
      { ref: sideBranch, from: 1, msg: 'side appends marked C', files: { 'memory/2026-11-04.md': `${block('A', 'alpha')}\n---\n${C_MARKED()}\n` } },
      { ref: 'main', from: 1, merge: 2, msg: 'merge side (delivers C)', files: { 'memory/2026-11-04.md': `${block('A', 'alpha')}\n---\n${C_MARKED()}\n` } },
    ]);
    const res = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    const mergeSha = res.stdout.toString().trim();
    if (!opts?.skipPlainLoss) {
      writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n`);
      commitAll('plain commit drops C (non-merge loss)');
    }
    return mergeSha;
  }

  test('MP-T1: merge-delivered block + non-merge loss + verbatim restore → merged-present, sparing classification match', () => {
    const mergeSha = setupMergeDeliveredFixture();
    // the restore: C comes back VERBATIM with its marker, uncommitted — the
    // marker-carrying restore is the whole point (the marker-less workaround
    // that hid the block from step 2 must no longer be required)
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n---\n${C_MARKED()}\n`);
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    const owedC = owed.find((o) => o.source === 'merged-present' && o.block.text === C_MARKED());
    expect(owedC).toBeDefined();
    expect(owedC!.commit).toBe(mergeSha);
    expect(owedC!.file).toBe('memory/2026-11-04.md');
    // informational parent: the ours parent carries only A → "theirs"
    expect(owedC!.parent).toBe('theirs');
    // the step-2 classification contract pin (isOwedSegment rules): the
    // restored same-branch segment fingerprint-matches the entry under
    // exact-text OR heading+firstLine — this is exactly the precondition step 2
    // acted on when it re-collapsed the PR #2160 restore (the pin is FALSE at
    // 1.6.0 — the RED half of the RED/GREEN story).
    const seg = parseBlocks(C_MARKED());
    expect(seg).toHaveLength(1);
    const matched = owed.some(
      (o) =>
        o.source === 'merged-present' &&
        (o.block.text === seg[0]!.text ||
          (o.block.heading !== '' && o.block.heading === seg[0]!.heading && o.block.firstLine === seg[0]!.firstLine)),
    );
    expect(matched).toBe(true);
  });

  test('MP-T2: no non-merge loss (merged = HEAD = worktree all carry C) → C still listed (accepted over-breadth)', () => {
    setupMergeDeliveredFixture({ skipPlainLoss: true });
    // the ordinary post-merge state: the block is everywhere, yet the git-side
    // membership inventory keeps it until the merge ages out of the 7-day/
    // 20-merge window — the documented fail-safe, self-healing consequence
    // (design §2.2): content preservation outranks block-count hygiene.
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === C_MARKED())).toBe(true);
  });

  test('MP-T3: merge-drop class unchanged — dropping-merge entries carry source merge-drop with labels intact', () => {
    // the OW-T1 dropping-merge shape, local to this describe
    setupDroppingMergeRepo();
    const mergeSha = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
      .stdout.toString()
      .trim();
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    const dropC = owed.find((o) => o.block.text === block('C', 'gamma'));
    expect(dropC).toBeDefined();
    expect(dropC!.source).toBe('merge-drop');
    expect(dropC!.parent).toBe('theirs');
    expect(dropC!.commit).toBe(mergeSha);
    expect(dropC!.file).toBe('memory/2026-11-04.md');
    // disjointness by construction: C is absent from the merged blob → NO
    // merged-present entry for it (a block cannot be both absent from and
    // present in the merged blob)
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === block('C', 'gamma'))).toBe(false);
    // the merged blob's delivered blocks (A, B, SHARED-TAIL-B) DO appear merged-present
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === block('B', 'beta'))).toBe(true);
  });

  test('MP-T4: gating unchanged — absent worktree, deleted-in-merge, and zero window all contribute nothing', () => {
    // absent worktree file → [] (the tier arms own that shape)
    setupMergeDeliveredFixture({ skipPlainLoss: true, branch: 'side-a' });
    rmSync(join(memoryDir, '2026-11-04.md'));
    expect(owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root })).toEqual([]);
    // merged === null (deleted in the merge) → contributes nothing even though
    // the worktree file exists (unionScan's deleted-file arm owns that shape).
    // Wipe .git first: re-running init in the same dir does NOT orphan the
    // previous branch, and leftover history would leak the prior fixture's
    // merges into this fixture's sweep window. (The wording avoids quoting the
    // census's two literal grep substrings on purpose.)
    rmWithRetry(join(root, '.git')); // EBUSY-retry (T-20261129-026); leftover .git here would fail the pin on results, not on a poison-throw
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n`);
    commitAll('base');
    git(['checkout', '-q', '-b', 'side-b']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n---\n${block('C', 'gamma')}\n`);
    commitAll('side appends C');
    git(['checkout', '-q', 'main']);
    rmSync(join(memoryDir, '2026-11-04.md'));
    commitAll('main deletes the log');
    gitAllowConflict(['merge', '--no-commit', '--no-ff', 'side-b']); // modify/delete conflict
    git(['rm', '-q', 'memory/2026-11-04.md']); // prunes the emptied memory/ dir
    commitAll('merge side (deletion survives)');
    mkdirSync(memoryDir, { recursive: true }); // restore the worktree file behind the deleted-in-merge blob
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${block('A', 'alpha')}\n---\n${block('C', 'gamma')}\n`);
    expect(owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root })).toEqual([]);
    // zero window disables the sweep → []
    rmWithRetry(join(root, '.git')); // orphan prior sub-fixture history (EBUSY-retry, T-20261129-026)
    setupMergeDeliveredFixture({ skipPlainLoss: true, branch: 'side-c' });
    expect(owedBlocks({ sinceDays: 0, maxCommits: 20, cwd: root })).toEqual([]);
  });
});

// ── Fused-block liberated parsing + satisfaction (v1.10.0, T-20261202-018,
//    design docs/designs/2026-12-04-memory-union-fused-block-design.md §3.1-§3.2)
//    FU-T1..T8. The phantom: a merged blob that lost a `---` separator parses
//    (strictly) as ONE block carrying the FIRST half's identity, so the second
//    half — verbatim-present inside the fused blob — reported a phantom
//    dropped-block whose prescribed remedy (append the named block) could never
//    clear Arm B's fused-heading FATAL. v1.10.0 liberates the DEBT enumeration
//    (droppedBlocks both sides, owedBlocks merged-present, repairedAtHead via
//    the debt + a new fused-halves clause) while the STRICT parse stays in
//    verifyWellFormed so the structural finding keeps firing.

describe('parseBlocksLiberated + fused satisfaction (v1.10.0, T-20261202-018)', () => {
  const a = block('A', 'alpha');
  const b = block('B', 'beta');
  const fused = `${a}\n${b}`; // the fuse shape: separator lost, newline kept

  function commitAll(msg: string): void {
    git(['add', '-A']);
    git(['commit', '-q', '-m', msg]);
  }

  test('FU-T1: liberated parse yields the two halves; strict parse stays one fused block', () => {
    const strict = parseBlocks(fused);
    expect(strict).toHaveLength(1);
    expect(strict[0].heading).toBe('Session Summary');
    expect(strict[0].firstLine).toBe('A'); // first half's identity only
    const liberated = parseBlocksLiberated(fused);
    expect(liberated).toHaveLength(2);
    expect(liberated[0].text).toBe(a);
    expect(liberated[1].text).toBe(b);
    expect(liberated[1].heading).toBe('Session Summary');
    expect(liberated[1].firstLine).toBe('B');
    // well-formed content is unchanged by liberation
    expect(parseBlocksLiberated(`${a}\n---\n${b}\n`)).toEqual(parseBlocks(`${a}\n---\n${b}\n`));
    // a block legitimately QUOTING the heading as a body line but carrying only
    // ONE real heading (no fuse) is not split — the >= 2 signature bounds it
    const quotes = `## Session Summary\n\nquoted below:\n\n## Session Summary (as text)\n`;
    expect(parseBlocksLiberated(quotes)).toHaveLength(1);
  });

  test('FU-T2: fused-pair merge → NO dropped-block finding (phantom gone); genuine drops still reported', () => {
    expect(droppedBlocks(`${a}\n---\n${b}\n`, a, fused)).toEqual([]);
    // a genuinely absent third block is still owed — liberation is not amnesty
    const c = block('C', 'gamma');
    const dropped = droppedBlocks(`${a}\n---\n${b}\n---\n${c}\n`, a, fused);
    expect(dropped).toHaveLength(1);
    expect(dropped[0].parent).toBe('ours');
    expect(dropped[0].block.text).toBe(c);
  });

  test('FU-T3: separator-split head = repaired-at-head; append-duplicate head is NOT; Arm B still fails', () => {
    const ours = `${a}\n---\n${b}\n`;
    const splitHead = `${a}\n---\n${b}\n`;
    const appendHead = `${fused}\n---\n${b}\n`; // duplicate appended, blob fused
    // separator-split repair satisfies the satisfaction contract (§3.2)
    expect(repairedAtHead({ ours, theirs: a, merged: fused, head: splitHead })).toBe(true);
    // append-duplicate does NOT — the fused blob remains, so the halves are not
    // separate well-formed blocks at head
    expect(repairedAtHead({ ours, theirs: a, merged: fused, head: appendHead })).toBe(false);
    // leaving the blob untouched is equally unrepaired
    expect(repairedAtHead({ ours, theirs: a, merged: fused, head: fused })).toBe(false);
    // and Arm B (strict well-formedness) fires on BOTH unrepaired shapes while
    // the separator-split head is clean
    expect(verifyWellFormed({ file: 'memory/x.md', content: appendHead }).map((f) => f.kind)).toContain('fused-heading');
    expect(verifyWellFormed({ file: 'memory/x.md', content: fused }).map((f) => f.kind)).toContain('fused-heading');
    expect(verifyWellFormed({ file: 'memory/x.md', content: splitHead })).toEqual([]);
  });

  test('FU-T4: fusedHalvesSatisfiedAtHead — a still-fused head cannot self-satisfy its own first half', () => {
    const splitHead = `${a}\n---\n${b}\n`;
    expect(fusedHalvesSatisfiedAtHead(fused, splitHead)).toBe(true);
    // the fused head's strict block carries the FIRST half's heading+firstLine —
    // the clause filters fused head blocks out, so the blob cannot self-satisfy
    expect(fusedHalvesSatisfiedAtHead(fused, fused)).toBe(false);
    expect(fusedHalvesSatisfiedAtHead(fused, `${fused}\n---\n${b}\n`)).toBe(false);
    // non-fused merged blob → vacuously true (v1.9.0 semantics preserved for
    // every shape the v1.8.0 contract pins)
    expect(fusedHalvesSatisfiedAtHead(`${a}\n---\n${b}\n`, `${b}\n---\n${a}\n`)).toBe(true);
  });

  test('FU-T5: unionScan tiers a fused merge repaired-at-head only when head was separator-split (RED at 1.9.0)', () => {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n`);
    commitAll('base');
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n---\n${b}\n`);
    commitAll('side appends B');
    git(['checkout', '-q', 'main']);
    // the resolution loses the separator: A and B land as ONE fused segment
    gitAllowConflict(['merge', '--no-commit', '--no-ff', 'side']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), fused);
    git(['add', '-A']);
    commitAll('merge side (separator lost — fused)');
    // unrepaired head: blocking, findings carry ONLY the structural fuse
    const unrepaired = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(unrepaired).toHaveLength(1);
    expect(unrepaired[0].tier).toBe('blocking');
    expect(unrepaired[0].findings.some((f) => f.kind === 'dropped-block')).toBe(false);
    expect(unrepaired[0].findings.some((f) => f.kind === 'fused-heading')).toBe(true);
    // the append-duplicate "repair" does NOT re-tier (design §3.2 pin)
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${fused}\n---\n${b}\n`);
    const appended = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(appended).toHaveLength(1);
    expect(appended[0].tier).toBe('blocking');
    // the separator-split repair re-tiers repaired-at-head (INFO band)
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n---\n${b}\n`);
    const repaired = unionScan({ sinceDays: 365, maxCommits: 20, cwd: root });
    expect(repaired).toHaveLength(1);
    expect(repaired[0].tier).toBe('repaired-at-head');
  });

  test('FU-T6: owedBlocks merged-present enumerates the HALVES of a fused merged blob', () => {
    git(['init', '-q', '-b', 'main']);
    writeGitConfig([['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n`);
    commitAll('base');
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), `${a}\n---\n${b}\n`);
    commitAll('side appends B');
    git(['checkout', '-q', 'main']);
    gitAllowConflict(['merge', '--no-commit', '--no-ff', 'side']);
    writeFileSync(join(memoryDir, '2026-11-04.md'), fused);
    git(['add', '-A']);
    commitAll('merge side (fused)');
    const owed = owedBlocks({ sinceDays: 365, maxCommits: 20, cwd: root });
    // the fused blob no longer appears as one merged-present identity — its two
    // halves do, so step-2 sparing can match a segment inside the second half
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === fused)).toBe(false);
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === b)).toBe(true);
    expect(owed.some((o) => o.source === 'merged-present' && o.block.text === a)).toBe(true);
    // and no merge-drop debt exists for the fused pair (the phantom, gone)
    expect(owed.some((o) => o.source === 'merge-drop')).toBe(false);
  });
});

// ── --fix-structure + owner-acknowledge baseline (v1.0.0
//    helpers/memory-structure-fix.ts, T-20261202-018 design §3.4) ────────────

describe('memory-structure-fix (--fix-structure engine + baseline, T-20261202-018 §3.4)', () => {
  const a = block('A', 'alpha');
  const b = block('B', 'beta');
  const fused = `${a}\n${b}`;

  test('FU-T7: --fix-structure engine splits fused blocks with only separator lines; idempotent; byte diff reported', () => {
    const content = `${a}\n---\n${fused}\n---\n${b}\n`; // middle block fused
    const beforeBytes = Buffer.byteLength(content, 'utf-8');
    const first = fixFusedSeparatorsInContent(content);
    // exactly one separator inserted: the fused pair was joined by a bare '\n',
    // so the repair replaces that join with '\n---\n' (+4 bytes)
    expect(first.text).toBe(`${a}\n---\n${a}\n---\n${b}\n---\n${b}\n`);
    expect(Buffer.byteLength(first.text, 'utf-8')).toBeGreaterThan(beforeBytes);
    expect(first.splits).toHaveLength(1);
    // line number of the second half's heading in the ORIGINAL content: each
    // block() fixture is 15 lines, so line 1-15 = first A, 16 = '---',
    // 17-31 = the fused segment's first half (A again) and B's heading lands
    // on line 32 — the line the inserted separator now precedes
    expect(first.splits[0]).toBe(32);
    // idempotent: repairing the repaired content changes nothing
    const second = fixFusedSeparatorsInContent(first.text);
    expect(second.text).toBe(first.text);
    expect(second.splits).toHaveLength(0);
    // file-level wrapper writes only on change and reports the byte diff
    const file = join(memoryDir, '2026-12-04.md');
    writeFileSync(file, content);
    const res = fixMemoryFileStructure(file, 'memory/2026-12-04.md');
    expect(res.changed).toBe(true);
    expect(res.beforeBytes).toBe(beforeBytes);
    expect(res.afterBytes).toBe(Buffer.byteLength(first.text, 'utf-8'));
    expect(readFileSync(file, 'utf-8')).toBe(first.text);
    // second run on the repaired file: no change (idempotency at file level)
    const again = fixMemoryFileStructure(file, 'memory/2026-12-04.md');
    expect(again.changed).toBe(false);
    expect(again.splits).toHaveLength(0);
  });

  test('FU-T8: baseline acknowledge downgrades only the matching signature; edits re-arm; stale entries are harmless', () => {
    const file = join(memoryDir, '2026-12-02.md');
    writeFileSync(file, fused);
    // nothing acknowledged → the signature is unacknowledged (FATAL posture)
    expect(unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-02.md', fused)).toHaveLength(1);
    // owner action records the CURRENT signature
    const added = acknowledgeFusedSignatures(memoryDir, 'memory/2026-12-02.md', fused);
    expect(added).toHaveLength(1);
    expect(readStructureBaseline(memoryDir).entries['memory/2026-12-02.md']).toEqual(added);
    // now acknowledged → the Arm B downgrade predicate is satisfied
    expect(unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-02.md', fused)).toEqual([]);
    // ONLY the matching signature: a different file is not covered
    expect(unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-03.md', fused)).toHaveLength(1);
    // editing the fused block changes the hash → re-armed (FATAL posture back)
    const edited = `${fused}\nedited tail line\n`;
    expect(unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-02.md', edited)).toHaveLength(1);
    // a repaired (split) file matches nothing → stale entry is stale-harmless
    writeFileSync(file, `${a}\n---\n${b}\n`);
    expect(unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-02.md', `${a}\n---\n${b}\n`)).toEqual([]);
    // corrupt baseline reads as empty (fail toward FATAL), never disables —
    // the fixture is DELIBERATELY malformed JSON to exercise the corrupt-baseline
    // path, and the helper's stderr WARN is the observable half of that contract
    const corruptBaselineFixture = '{not json';
    const warnLines: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...parts: unknown[]) => warnLines.push(parts.map(String).join(' '));
    let corruptSignatures: string[];
    try {
      writeFileSync(join(memoryDir, '.structure-baseline.json'), corruptBaselineFixture);
      corruptSignatures = unacknowledgedFusedSignatures(memoryDir, 'memory/2026-12-02.md', fused);
    } finally {
      console.warn = originalWarn;
    }
    expect(corruptSignatures).toHaveLength(1); // FATAL posture kept — fail toward armed
    expect(warnLines.some((l) => l.includes('unreadable baseline') && l.includes('FATAL stays armed'))).toBe(true);
    // acknowledging a clean file records nothing
    expect(acknowledgeFusedSignatures(memoryDir, 'memory/clean.md', `${a}\n---\n${b}\n`)).toEqual([]);
  });
});
