import { test, expect, describe, beforeEach, afterEach, spyOn } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { driftCheck, reportDriftFindings, type DriftReport } from '../../scripts/helpers/ticket-drift.ts';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

/** Root-level ticket id that lives in a store, cited from memory —
 * resolveTicketLocation checks file existence (live store + archive), so the
 * fixture only needs the .yaml present, not schema-valid content. */
let root: string;
let memoryDir: string;
let serviceDir: string;
let governanceDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ticket-drift-test-'));
  memoryDir = join(root, 'memory');
  serviceDir = join(root, 'tickets');
  governanceDir = join(root, 'tickets', 'governance');
  mkdirSync(memoryDir, { recursive: true });
  mkdirSync(serviceDir, { recursive: true });
  mkdirSync(governanceDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeTicket(dir: string, id: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.yaml`), `id: ${id}\n`);
}

function writeMemory(name: string, lines: string[]): string {
  const path = join(memoryDir, name);
  writeFileSync(path, lines.join('\n') + '\n', 'utf-8');
  return path;
}

describe('driftCheck (v1.0.0, T-20261104-004 item 3 — project-loss-hardening design §5.3b)', () => {
  test('cited ids resolving in the live service store are not findings', async () => {
    writeTicket(serviceDir, 'T-20261105-001');
    writeMemory('2026-11-05.md', [
      '# Session log',
      'filed: T-20261105-001',
    ]);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(1);
    expect(report.unresolved).toEqual([]);
  });

  test('cited ids resolving in the governance store (T- and U- forms) are not findings', async () => {
    writeTicket(governanceDir, 'T-20261105-002');
    writeTicket(governanceDir, 'U-20261105-003');
    writeMemory('2026-11-05.md', [
      'manual ticket: T-20261105-002',
      'upstream request: U-20261105-003',
    ]);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(2);
    expect(report.unresolved).toEqual([]);
  });

  test('cited ids resolving only in an archive are not findings', async () => {
    // Archived tickets leave the live store but keep resolving
    // (resolveTicketLocation falls back to <store>/archive).
    writeTicket(join(serviceDir, 'archive'), 'T-20261028-013');
    writeMemory('2026-11-05.md', ['archived: T-20261028-013']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(1);
    expect(report.unresolved).toEqual([]);
  });

  test('a cited id resolving NOWHERE is a finding with id + file + line', async () => {
    // The original T-20261104-004 vanish shape: id cited in memory, gone from
    // every store and archive.
    writeTicket(serviceDir, 'T-20261105-009');
    const path = writeMemory('2026-11-04.md', [
      '# Morning session',
      'resolves fine: T-20261105-009',
      'ticket filed: T-20261104-999 — vanished',
    ]);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(2);
    expect(report.unresolved).toHaveLength(1);
    expect(report.unresolved[0].id).toBe('T-20261104-999');
    expect(report.unresolved[0].file).toBe(path);
    expect(report.unresolved[0].line).toBe(3);
  });

  test('repeated citations of the same id are deduplicated to the first sighting', async () => {
    writeMemory('2026-11-04.md', [
      'first: T-20261104-555',
      'second: T-20261104-555',
    ]);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(1);
    expect(report.unresolved).toHaveLength(1);
    expect(report.unresolved[0].line).toBe(1);
  });

  test('memory files without citations and an absent memoryDir are no-ops', async () => {
    writeMemory('2026-11-05.md', ['no ticket ids in this file at all']);
    const withMemory = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(withMemory).toEqual({ cited: 0, unresolved: [], ambiguous: [], historical: [] });

    const absent = await driftCheck({
      memoryDir: join(root, 'does-not-exist'),
      serviceDir,
      governanceDir,
    });
    expect(absent).toEqual({ cited: 0, unresolved: [], ambiguous: [], historical: [] });
  });

  test('4-digit seq ids match the citation pattern', async () => {
    writeTicket(serviceDir, 'T-20261105-1000');
    writeMemory('2026-11-05.md', ['four digits: T-20261105-1000']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(1);
    expect(report.unresolved).toEqual([]);
  });
});

// v1.1.0 (T-20261127-001a, spec docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md
// §3.2): a cited id resolving in MULTIPLE stores is AMBIGUITY (provenance problem — the
// ticket exists, twice), NOT a silent loss. The 2026-11-26 incident: 7 ids flagged as
// "resolve in NO store or archive" whose true condition was cross-store duplication,
// FATALing every sync with a misleading diagnostic.
describe('driftCheck AMBIGUOUS arm (v1.1.0, T-20261127-001a)', () => {
  test('an id double-resident in BOTH stores is an ambiguous finding naming both paths, NOT unresolved', async () => {
    // The observed incident shape: T-20261126-001 in the tracked governance store AND
    // the gitignored local service store, cited from memory.
    writeTicket(governanceDir, 'T-20261126-001');
    writeTicket(serviceDir, 'T-20261126-001');
    writeMemory('2026-11-26.md', ['merge concluded: T-20261126-001']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(1);
    expect(report.unresolved).toEqual([]);
    expect(report.ambiguous).toHaveLength(1);
    const a = report.ambiguous[0];
    expect(a.id).toBe('T-20261126-001');
    expect(a.scope).toBe('stores');
    expect(a.locations).toEqual([join(governanceDir, 'T-20261126-001.yaml'), join(serviceDir, 'T-20261126-001.yaml')]);
    expect(a.file.endsWith('2026-11-26.md')).toBe(true);
    expect(a.line).toBe(1);
  });

  test('an id double-resident in BOTH archives reports scope "archives"', async () => {
    writeTicket(join(serviceDir, 'archive'), 'U-20261120-004');
    writeTicket(join(governanceDir, 'archive'), 'U-20261120-004');
    writeMemory('2026-11-26.md', ['upstream: U-20261120-004']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.unresolved).toEqual([]);
    expect(report.ambiguous).toHaveLength(1);
    expect(report.ambiguous[0].scope).toBe('archives');
    expect(report.ambiguous[0].locations).toEqual([
      join(governanceDir, 'archive', 'U-20261120-004.yaml'),
      join(serviceDir, 'archive', 'U-20261120-004.yaml'),
    ]);
  });

  test('mixed report: ambiguous ids stay out of the unresolved (fatal) set', async () => {
    writeTicket(governanceDir, 'T-20261126-002');
    writeTicket(serviceDir, 'T-20261126-002');
    writeMemory('2026-11-26.md', ['ambiguous: T-20261126-002', 'vanished: T-20261126-999']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.cited).toBe(2);
    expect(report.ambiguous.map((x) => x.id)).toEqual(['T-20261126-002']);
    expect(report.unresolved.map((x) => x.id)).toEqual(['T-20261126-999']);
  });
});

// v1.3.0 (T-20261207-001, spec docs/designs/2026-12-07-citation-resolution-design.md):
// the HISTORY resolution stage. Real fixture repositories (git init + commits) — the
// stage's whole point is evidence from actual commits, so stubbing git would test nothing.
function git(dir: string, ...args: string[]): string {
  const res: { status: number | null; stdout: string; stderr: string } = runGit(dir, args);
  if (res.status !== 0) throw new Error(`git ${args.join(' ')} failed (${res.status}): ${res.stderr}`);
  return res.stdout;
}

function runGit(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: {
      ...gitCleanEnv(),
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function initRepo(dir: string): void {
  assertCallerEnvSafeForGitFixtures(dir); // FM1 — before any fixture git call
  git(dir, 'init', '-q', '-b', 'main');
  assertFixtureGitIdentity(dir); // FM2 — right after git init
  git(dir, 'config', 'user.name', 'Fixture');
  git(dir, 'config', 'user.email', 'fixture@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
}

describe('driftCheck HISTORY arm (v1.3.0, T-20261207-001)', () => {
  // T-20261206-004/-005 shape: committed, then renamed to another id. The old id
  // resolves in no live store and no archive, but HEAD-reachable history holds it.
  test('an id whose ticket file a HEAD-reachable commit added resolves as historical (add + remove)', async () => {
    initRepo(root);
    writeTicket(governanceDir, 'T-20261206-004');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'file T-20261206-004');
    const addSha = git(root, 'rev-parse', 'HEAD').trim();
    // the renumbering shape: the file is gone at HEAD, the id survives only in history
    git(root, 'rm', '-q', join('tickets', 'governance', 'T-20261206-004.yaml'));
    git(root, 'commit', '-q', '-m', 'renumber to T-20261206-006');
    expect(existsSync(join(governanceDir, 'T-20261206-004.yaml'))).toBe(false);
    // `git rm` prunes the directory it emptied; a live store always continues to
    // exist, so recreate the store dirs (they are the history probe's anchor).
    mkdirSync(governanceDir, { recursive: true });
    mkdirSync(serviceDir, { recursive: true });

    const path = writeMemory('2026-12-06.md', ['- block: cites T-20261206-004 from the merge']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });

    expect(report.unresolved).toEqual([]);
    expect(report.historical).toHaveLength(1);
    const h = report.historical[0];
    expect(h.id).toBe('T-20261206-004');
    expect(h.commit).toBe(addSha);
    expect(h.path).toBe('tickets/governance/T-20261206-004.yaml');
    expect(h.file).toBe(path);
    expect(h.line).toBe(1);
  });

  test('an id that NEVER existed in any commit stays unresolved (FATAL) even in a rich-history repo', async () => {
    initRepo(root);
    writeTicket(governanceDir, 'T-20261206-004');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'file one ticket');
    git(root, 'rm', '-q', join('tickets', 'governance', 'T-20261206-004.yaml'));
    git(root, 'commit', '-q', '-m', 'remove it again');

    writeMemory('2026-12-06.md', ['fabricated: T-20990101-001']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });

    expect(report.historical).toEqual([]);
    expect(report.unresolved.map((f) => f.id)).toEqual(['T-20990101-001']);
  });

  test('a live store row still wins over history (no accidental double resolution)', async () => {
    initRepo(root);
    writeTicket(governanceDir, 'T-20261206-010');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'file it');
    writeMemory('2026-12-06.md', ['cites T-20261206-010']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.historical).toEqual([]);
    expect(report.unresolved).toEqual([]);
  });

  test('a store outside any git repository degrades to unresolved (no history evidence)', async () => {
    writeMemory('2026-12-06.md', ['cites T-20261206-011']);
    const report = await driftCheck({ memoryDir, serviceDir, governanceDir });
    expect(report.historical).toEqual([]);
    expect(report.unresolved.map((f) => f.id)).toEqual(['T-20261206-011']);
  });
});

describe('reportDriftFindings historical arm (v1.3.0)', () => {
  test('historical-only → "historical" verdict, INFO lines name commit + path, no FATAL', () => {
    const log: string[] = [];
    const l = spyOn(console, 'log').mockImplementation((...a: unknown[]) => log.push(a.join(' ')));
    const errLog: string[] = [];
    const e = spyOn(console, 'error').mockImplementation((...a: unknown[]) => errLog.push(a.join(' ')));
    try {
      const verdict = reportDriftFindings({
        cited: 1,
        unresolved: [],
        ambiguous: [],
        historical: [
          {
            id: 'T-20261206-004',
            file: 'memory/2026-12-06.md',
            line: 12,
            commit: 'c1f3ac3560000000000000000000000000000000',
            path: 'tickets/governance/T-20261206-004.yaml',
          },
        ],
      });
      expect(verdict).toBe('historical');
      const out = log.join('\n');
      expect(out).toContain('resolve only in this repository');
      expect(out).toContain('T-20261206-004 cited at memory/2026-12-06.md:12');
      expect(out).toContain('c1f3ac356000');
      expect(out).toContain('tickets/governance/T-20261206-004.yaml');
      expect(out).toContain('1 historical — see note above');
      expect(errLog.join('')).not.toContain('resolve in NO store');
    } finally {
      l.mockRestore();
      e.mockRestore();
    }
  });
});

describe('reportDriftFindings verdicts (v1.1.0, spec §3.2 — one gate definition)', () => {
  function makeReport(partial: Partial<DriftReport>): DriftReport {
    return { cited: 2, unresolved: [], ambiguous: [], historical: [], ...partial };
  }

  test('unresolved > 0 → "fatal" and the FATAL block prints (wording unchanged)', () => {
    const errLog: string[] = [];
    const e = spyOn(console, 'error').mockImplementation((...a: unknown[]) => errLog.push(a.join(' ')));
    const log: string[] = [];
    const l = spyOn(console, 'log').mockImplementation((...a: unknown[]) => log.push(a.join(' ')));
    try {
      const verdict = reportDriftFindings(
        makeReport({ unresolved: [{ id: 'T-20261126-999', file: 'memory/2026-11-26.md', line: 4 }] }),
      );
      expect(verdict).toBe('fatal');
      expect(errLog.join('\n')).toContain('resolve in NO store or archive');
      expect(errLog.join('\n')).toContain('T-20261126-999 cited at memory/2026-11-26.md:4');
    } finally {
      e.mockRestore();
      l.mockRestore();
    }
  });

  test('ambiguous-only → "ambiguous" with the AMBIGUOUS non-fatal lines naming both paths', () => {
    const warnLog: string[] = [];
    const w = spyOn(console, 'warn').mockImplementation((...a: unknown[]) => warnLog.push(a.join(' ')));
    const log: string[] = [];
    const l = spyOn(console, 'log').mockImplementation((...a: unknown[]) => log.push(a.join(' ')));
    const errLog: string[] = [];
    const e = spyOn(console, 'error').mockImplementation((...a: unknown[]) => errLog.push(a.join(' ')));
    try {
      const verdict = reportDriftFindings(
        makeReport({
          ambiguous: [
            {
              id: 'T-20261126-001',
              file: 'memory/2026-11-26.md',
              line: 12,
              locations: [join(governanceDir, 'T-20261126-001.yaml'), join(serviceDir, 'T-20261126-001.yaml')],
              scope: 'stores',
            },
          ],
        }),
      );
      expect(verdict).toBe('ambiguous');
      const out = warnLog.join('\n');
      expect(out).toContain('resolve in MULTIPLE stores (AMBIGUOUS — provenance problem, not a loss)');
      expect(out).toContain('T-20261126-001 cited at memory/2026-11-26.md:12');
      expect(out).toContain('governance');
      expect(out).toContain('service');
      expect(out).toContain('Non-fatal');
      // the pass line still prints (annotated), and no FATAL block
      expect(log.join('\n')).toContain('1 AMBIGUOUS — see warning above');
      expect(errLog.join('')).not.toContain('resolve in NO store');
    } finally {
      w.mockRestore();
      l.mockRestore();
      e.mockRestore();
    }
  });

  test('clean report → "pass"', () => {
    const log: string[] = [];
    const l = spyOn(console, 'log').mockImplementation((...a: unknown[]) => log.push(a.join(' ')));
    try {
      expect(reportDriftFindings(makeReport({}))).toBe('pass');
      expect(log.join('\n')).toContain('all resolve');
    } finally {
      l.mockRestore();
    }
  });
});
