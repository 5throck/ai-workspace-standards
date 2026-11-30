import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Date-family verify + init collision guard (T-20261130-002 — design
// docs/designs/2026-11-30-run-manifest-date-family-design.md). manifestPath keys
// ONE plain ledger per calendar date (--run never enters the name), so on
// 2026-11-29 the runner's ledger survived only as run-manifest-2026-11-29-unified.json
// while merge-train-20261129c's init re-keyed the plain file and
// `verify --date 2026-11-29 --profile full` false-alarmed on all 10 components.
// verify now scans the whole family; init refuses (or archives via --force-rekey)
// instead of colliding. Synthetic fixtures mirror the 2026-11-29 file shape; the
// script runs its CLI at import time, so every rule is pinned through exit codes.

const SCRIPT = join(import.meta.dir, '..', '..', 'scripts', 'run-manifest.ts');
const DATE = '2026-11-29'; // the incident date

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-manifest-family-'));
  mkdirSync(join(root, '.pipeline-state'), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    run: 'unified-2026-11-29',
    started: '2026-11-28T18:00:03.000Z',
    prerunHeads: {},
    mergedPRs: [],
    sanctionedRepairs: [],
    billingWallEvidence: [],
    skippedBudget: [],
    steps: [],
    projectReviews: [],
    gateChecks: [],
    ...overrides,
  };
}

/** Write a ledger into the fixture family. `file` is the full filename. */
function writeLedger(file: string, overrides: Record<string, unknown> = {}): void {
  writeFileSync(join(root, '.pipeline-state', file), `${JSON.stringify(manifest(overrides), null, 1)}\n`);
}

function runCli(args: string[]): { exit: number; stdout: string; stderr: string } {
  const res = Bun.spawnSync(['bun', SCRIPT, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  return { exit: res.exitCode, stdout: res.stdout.toString(), stderr: res.stderr.toString() };
}

const ALL = ['STEP_A', 'STEP_B', 'STEP_C', 'STEP_D', 'STEP_E', 'STEP_F', 'STEP_G', 'STEP_H', 'STEP_I', 'STEP_J'];
const stepsFor = (...names: string[]) => names.map((step) => ({ step, status: 'complete', at: 'x', reason: null }));
const reviews = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ project: `co-p${i}`, tier: 'baseline-only', outcome: 'pass', basis: null, at: 'x' }));
const gateRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ gate: 'STEP_I_PRE_REVIEW', project: `co-p${i}`, verdict: 'pass', detail: 'fresh', at: 'x' }));
const mergeRows = (n: number, firstPr = 100) =>
  Array.from({ length: n }, (_, i) => ({
    pr: String(firstPr + i),
    repo: 'ai_workspace',
    sha: 'a'.repeat(8),
    kind: 'real',
    at: 'x',
    order: i + 1,
  }));

/** The 2026-11-29 incident shape: plain file re-keyed by a merge train (no step
 *  rows), the runner's intact ledger in the -unified sibling, and a prior
 *  scheduled night (Friday 2026-11-27 — 11-29 itself is a Sunday) plain ledger
 *  for the missed-nights arm. */
function writeIncidentShape(): void {
  writeLedger(`run-manifest-${DATE}.json`, { run: 'merge-train-20261129c', mergedPRs: mergeRows(20, 2200) });
  writeLedger(`run-manifest-${DATE}-unified.json`, {
    run: 'unified-2026-11-29',
    steps: stepsFor(...ALL),
    mergedPRs: mergeRows(2, 2100),
    skippedBudget: [{ step: 'STEP_X', reason: 'budget', at: 'x' }],
    projectReviews: reviews(15),
    gateChecks: gateRows(15),
  });
  writeLedger('run-manifest-2026-11-27.json', { run: 'unified-2026-11-27' });
}

describe('verify scans the date family', () => {
  test('the 2026-11-29 shape: re-keyed plain (no step rows) + intact -unified sibling exits 0', () => {
    writeIncidentShape();
    const res = runCli(['verify', '--date', DATE, '--profile', 'full', '--nights', '1']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('date family 2 file(s)');
    expect(res.stdout).toContain('run-manifest-2026-11-29-unified.json');
    expect(res.stdout).toContain('union across family');
    expect(res.stdout).toContain('2026-11-27 ← run-manifest-2026-11-27.json');
  });

  test('the union covers components split across siblings', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a' });
    writeLedger(`run-manifest-${DATE}-a.json`, { run: 'train-a1', steps: stepsFor(...ALL.slice(0, 5)) });
    writeLedger(`run-manifest-${DATE}-b.archived.json`, { run: 'train-a2', steps: stepsFor(...ALL.slice(5)) });
    const res = runCli(['verify', '--date', DATE, '--profile', 'full']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('-a.json (5/10)');
    expect(res.stdout).toContain('-b.archived.json (5/10)');
  });

  test('a component missing from the whole family exits 5', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a', steps: stepsFor(...ALL.filter((s) => s !== 'STEP_D')) });
    writeLedger(`run-manifest-${DATE}-b.json`, { run: 'train-b', steps: stepsFor('STEP_A') });
    const res = runCli(['verify', '--date', DATE, '--profile', 'full']);
    expect(res.exit).toBe(5);
    expect(res.stderr).toContain('STEP_D');
    expect(res.stderr).toContain('in ANY of the 2 date-family ledger(s)');
  });

  test('a missing plain file with a valid sibling still verifies', () => {
    writeLedger(`run-manifest-${DATE}-unified.json`, { run: 'unified', steps: stepsFor(...ALL) });
    const res = runCli(['verify', '--date', DATE, '--profile', 'full']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('date family 1 file(s)');
  });

  test('a schema-invalid plain file stays fatal even with a valid sibling (exit 2)', () => {
    const raw = JSON.stringify({ run: 'broken', started: 'x', prerunHeads: {} }); // missing required arrays
    writeFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}.json`), `${raw}\n`);
    writeLedger(`run-manifest-${DATE}-unified.json`, { run: 'unified', steps: stepsFor(...ALL) });
    const res = runCli(['verify', '--date', DATE]);
    expect(res.exit).toBe(2);
    expect(res.stderr).toContain('missing required array');
  });

  test('an unparsable sibling is reported and excluded, never fatal', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a', steps: stepsFor('STEP_A', 'STEP_E', 'STEP_J') });
    writeFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}-garbage.json`), 'not json {');
    const res = runCli(['verify', '--date', DATE, '--profile', 'fast']);
    expect(res.exit).toBe(0);
    expect(res.stderr).toContain('⚠ sibling run-manifest-2026-11-29-garbage.json unparsable');
    expect(res.stdout).toContain('(excluded)');
  });

  test('no ledger at all exits 1', () => {
    const res = runCli(['verify', '--date', DATE]);
    expect(res.exit).toBe(1);
    // path separator is platform-dependent (join()); pin the parts, not the join
    expect(res.stderr).toContain('no manifest at');
    expect(res.stderr).toContain('run-manifest-2026-11-29.json');
  });

  test('family files exist but none is valid exits 2', () => {
    // plain absent; the only member is an unparsable archive sibling
    writeFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}-old.archived.json`), 'not json {');
    const res = runCli(['verify', '--date', DATE]);
    expect(res.exit).toBe(2);
    expect(res.stderr).toContain('no parsable, schema-valid ledger in the date family');
  });
});

describe('arm semantics over the family', () => {
  test('--require-merged is satisfied by a sibling with merges', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a', mergedPRs: [] });
    writeLedger(`run-manifest-${DATE}-train.json`, { run: 'train-b', mergedPRs: mergeRows(2) });
    const res = runCli(['verify', '--date', DATE, '--require-merged']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('satisfied by run-manifest-2026-11-29-train.json (2 merge(s))');
  });

  test('--require-merged with no member holding merges exits 3', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a' });
    writeLedger(`run-manifest-${DATE}-train.json`, { run: 'train-b' });
    const res = runCli(['verify', '--date', DATE, '--require-merged']);
    expect(res.exit).toBe(3);
    expect(res.stderr).toContain('across the whole date family');
  });

  test('gate coverage satisfied by a sibling when the plain member fails it', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a', projectReviews: reviews(8), gateChecks: [] });
    writeLedger(`run-manifest-${DATE}-unified.json`, {
      run: 'unified',
      projectReviews: reviews(8),
      gateChecks: gateRows(8),
    });
    const res = runCli(['verify', '--date', DATE]);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('8/8 project(s) gate-covered — satisfied by run-manifest-2026-11-29-unified.json');
  });

  test('gate coverage failing on every member exits 4 with per-member numbers', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a', projectReviews: reviews(8), gateChecks: [] });
    writeLedger(`run-manifest-${DATE}-b.json`, { run: 'train-b', projectReviews: reviews(5), gateChecks: gateRows(2) });
    const res = runCli(['verify', '--date', DATE]);
    expect(res.exit).toBe(4);
    expect(res.stderr).toContain('FAILED across the date family');
    expect(res.stderr).toContain('0 project(s) carry a STEP_I_PRE_REVIEW row, 8 expected');
    expect(res.stderr).toContain('2 project(s) carry a STEP_I_PRE_REVIEW row, 5 expected');
  });

  test('a scheduled night proven only by a sibling passes the missed-night arm', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a' });
    writeLedger('run-manifest-2026-11-27-unified.json', { run: 'unified-2026-11-27' });
    const res = runCli(['verify', '--date', DATE, '--nights', '1']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('2026-11-27 ← run-manifest-2026-11-27-unified.json');
  });

  test('a scheduled night with no family file exits 6', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'train-a' });
    const res = runCli(['verify', '--date', DATE, '--nights', '1']);
    expect(res.exit).toBe(6);
    expect(res.stderr).toContain('2026-11-27');
    expect(res.stderr).toContain('in their date family');
  });
});

describe('init collision guard', () => {
  test('init refuses to re-key a plain file owned by a different run and names the remedies', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'merge-train-20261129c' });
    const res = runCli(['init', '--run', 'merge-train-20261129d', '--date', DATE]);
    expect(res.exit).toBe(1);
    expect(res.stderr).toContain('date collision');
    expect(res.stderr).toContain("run 'merge-train-20261129c'");
    expect(res.stderr).toContain(`--date ${DATE}-merge-train-20261129d`);
    expect(res.stderr).toContain('--force-rekey');
    // the owning ledger is untouched
    const m = JSON.parse(readFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}.json`), 'utf8'));
    expect(m.run).toBe('merge-train-20261129c');
  });

  test('init with the same run id still refuses as a live ledger', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'merge-train-20261129c' });
    const res = runCli(['init', '--run', 'merge-train-20261129c', '--date', DATE]);
    expect(res.exit).toBe(1);
    expect(res.stderr).toContain('refusing to overwrite a live ledger');
  });

  test('an unparsable plain file is owned by "(unidentified ledger)"', () => {
    writeFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}.json`), 'not json {');
    const res = runCli(['init', '--run', 'train-b', '--date', DATE]);
    expect(res.exit).toBe(1);
    expect(res.stderr).toContain('(unidentified ledger)');
  });

  test('--force-rekey archives the prior ledger and writes the new one', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'unified-2026-11-29', steps: stepsFor(...ALL) });
    const res = runCli(['init', '--run', 'merge-train-20261129c', '--date', DATE, '--force-rekey']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('archived prior ledger');
    const archive = join(root, '.pipeline-state', `run-manifest-${DATE}-unified-2026-11-29.archived.json`);
    expect(existsSync(archive)).toBe(true);
    expect((JSON.parse(readFileSync(archive, 'utf8')) as { run: string }).run).toBe('unified-2026-11-29');
    const plain = JSON.parse(readFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}.json`), 'utf8')) as {
      run: string;
    };
    expect(plain.run).toBe('merge-train-20261129c');
  });

  test('--force-rekey refuses when the archive target already exists', () => {
    writeLedger(`run-manifest-${DATE}.json`, { run: 'unified-2026-11-29' });
    writeLedger(`run-manifest-${DATE}-unified-2026-11-29.archived.json`, { run: 'older-archive' });
    const res = runCli(['init', '--run', 'train-b', '--date', DATE, '--force-rekey']);
    expect(res.exit).toBe(1);
    expect(res.stderr).toContain('archive target already exists');
    const m = JSON.parse(readFileSync(join(root, '.pipeline-state', `run-manifest-${DATE}.json`), 'utf8'));
    expect(m.run).toBe('unified-2026-11-29'); // untouched
  });

  test('archive-first flow end-to-end: collision → force-rekey → merges land → family verify passes', () => {
    // Night one: the runner's plain ledger, all components covered.
    writeLedger(`run-manifest-${DATE}.json`, { run: 'unified-2026-11-29', steps: stepsFor(...ALL) });
    // Night two train: refuses, then archives and re-keys.
    expect(runCli(['init', '--run', 'merge-train-c', '--date', DATE]).exit).toBe(1);
    expect(runCli(['init', '--run', 'merge-train-c', '--date', DATE, '--force-rekey']).exit).toBe(0);
    // The train records its merges into the (now its own) plain ledger.
    const merged = runCli(['merge', '--pr', '42', '--repo', 'ai_workspace', '--sha', 'b'.repeat(8), '--date', DATE]);
    expect(merged.exit).toBe(0);
    // Family verify: the runner's components come from the archive, the merge from the plain ledger.
    const res = runCli(['verify', '--date', DATE, '--profile', 'full', '--require-merged']);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain('date family 2 file(s)');
    expect(res.stdout).toContain('-unified-2026-11-29.archived.json');
    expect(res.stdout).toContain('satisfied by run-manifest-2026-11-29.json (1 merge(s))');
  });
});
