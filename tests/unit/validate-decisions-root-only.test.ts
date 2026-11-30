#!/usr/bin/env bun
// @version 1.0.0
// validate-decisions-root-only.test.ts — U-20261130-002 (spec
// docs/designs/2026-11-30-validate-decisions-variant-graceful-design.md §3).
//
// Pins the root-only knowledge_refs degradation (validate-decisions v1.5.0)
// against the CLI contract (dev-sync step 3.96b runs
// `bun scripts/validate-decisions.ts`; each test spawns the real script with
// --json against a fixture cwd). Synthetic workspaces live in os.tmpdir() so
// the REAL workspace's templates/ root can never be discovered by a fixture
// walk; each fixture is its own tiny git repo for the same pattern-isolation
// reason as the gitignore suite:
//   - RO1 co-work real shape: repo at worktree depth (ws/proj-wt/slug), DEC
//     citing the two co-work ADR refs verbatim + a variant-local design ref
//     → 2 warnings knowledge-root-only, exit 0, skippedRootOnly has both,
//     zero errors, skippedGitignored empty;
//   - RO2 shared-checkout shape: same refs, repo at depth 1 (ws/proj)
//     → same outcome;
//   - RO3 discrimination root-present/ref-absent-at-root → fatal
//     knowledge-missing carrying the fail-closed note (the ../ fall-through
//     always reaches the check-ignore 128 arm);
//   - RO4 discrimination root-absent (plain tmpdir, no discoverable root)
//     → fatal WITH the "git check-ignore unavailable — fail-closed" note
//     (today's contract preserved in rootless checkouts);
//   - RO5 precedence/orthogonality: a root-resolvable ../ ref (which
//     check-ignore cannot classify) fires ONLY knowledge-root-only — no
//     "fail-closed" text anywhere, skippedGitignored empty;
//   - RO6 self-root no-change: fixture whose OWN root holds the marker
//     (mirrors the workspace-root repo) + missing ../ ref → still fatal
//     (candidate == ROOT ⇒ same existsSync miss ⇒ falls through).

import { describe, test, expect, afterAll } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as os from 'node:os';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const WORKSPACE_ROOT = join(import.meta.dir, '..', '..');
const SCRIPT = join(WORKSPACE_ROOT, 'scripts', 'validate-decisions.ts');

const createdDirs: string[] = [];
afterAll(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Build a synthetic workspace root (templates/common/agents marker + root
 * docs/adr files) in os.tmpdir(), optionally placing a git-repo fixture inside
 * it at `relRepo` (e.g. 'proj' = shared-checkout depth 1,
 * 'proj-wt/wt-slug' = pipeline worktree depth). Returns the fixture cwd. */
function makeFixture(tag: string, opts: { relRepo?: string; adrFiles?: string[]; selfMarker?: boolean } = {}): string {
  const ws = mkdtempSync(join(os.tmpdir(), `val-dec-rootonly-ws-${tag}-`));
  createdDirs.push(ws);
  if (opts.selfMarker) {
    // marker INSIDE the fixture repo root (the workspace-root-repo mirror)
    mkdirSync(join(ws, 'templates', 'common', 'agents'), { recursive: true });
    writeFileSync(join(ws, 'templates', 'common', 'agents', '.keep'), '', 'utf8');
  } else {
    mkdirSync(join(ws, 'templates', 'common', 'agents'), { recursive: true });
  }
  if ((opts.adrFiles ?? []).length > 0) {
    mkdirSync(join(ws, 'docs', 'adr'), { recursive: true });
  }
  for (const f of opts.adrFiles ?? []) {
    writeFileSync(join(ws, 'docs', 'adr', f), '# fixture root ADR\n', 'utf8');
  }
  const repoDir = opts.relRepo ? join(ws, opts.relRepo) : ws;
  mkdirSync(join(repoDir, 'docs', 'decisions'), { recursive: true });
  assertCallerEnvSafeForGitFixtures(repoDir);
  const init = spawnSync('git', ['init', '-q'], { cwd: repoDir, env: gitCleanEnv(), encoding: 'utf-8' });
  if (init.status !== 0) throw new Error(`fixture git init failed: ${init.stderr}`);
  assertFixtureGitIdentity(repoDir);
  return repoDir;
}

function writeDecision(fixture: string, stem: string, knowledgeRefs: string[]): void {
  const body = [
    '---',
    `id: ${stem}`,
    'date: 2026-11-30',
    'agent: automation-engineer',
    'status: accepted',
    'skills_used: []',
    `knowledge_refs: [${knowledgeRefs.map((r) => `"${r}"`).join(', ')}]`,
    'evidence_refs: []',
    'rules_applied: []',
    'decision: >-',
    '  Fixture decision record for the root-only degradation matrix.',
    'alternatives: >-',
    '  (None — fixture.)',
    '---',
    '',
    '## Context',
    '',
    'Fixture.',
    '',
  ];
  writeFileSync(join(fixture, 'docs', 'decisions', `${stem}.md`), body.join('\n'), 'utf8');
}

interface JsonOut {
  errors: { file: string; check: string; message: string }[];
  warnings: { file: string; check: string; message: string }[];
  skippedGitignored: { file: string; ref: string }[];
  skippedRootOnly: { file: string; ref: string }[];
  summary: string;
}

function runValidator(fixture: string): { status: number; out: JsonOut; raw: string } {
  const r = spawnSync('bun', [SCRIPT, '--json'], { cwd: fixture, encoding: 'utf-8' });
  const start = r.stdout.indexOf('{');
  expect(start, r.stdout + r.stderr).toBeGreaterThanOrEqual(0);
  return { status: r.status ?? 0, out: JSON.parse(r.stdout.slice(start)) as JsonOut, raw: r.stdout + r.stderr };
}

const ADR_0061 = '../../docs/adr/0061-decision-record-standard.md';
const ADR_0074 = '../../docs/adr/0074-universal-design-gate.md';

describe('validate-decisions v1.5.0 — knowledge-root-only skip class (U-20261130-002)', () => {
  test('RO1: co-work real shape (3-level nesting, worktree-depth repo) → 2 root-only warnings, exit 0', () => {
    // ws/org/proj-wt/wt-slug mirrors Projects/co-work-worktrees/<slug>: the
    // naive join(ROOT, "../..") math lands at ws/org (no docs/adr there —
    // unlike the depth-2 accident, the refs genuinely miss) and only the
    // canonical discovery (walk up to the templates/ marker) resolves them.
    const fixture = makeFixture('ro1', {
      relRepo: 'org/proj-wt/wt-slug',
      adrFiles: ['0061-decision-record-standard.md', '0074-universal-design-gate.md'],
    });
    // variant-local design ref mirrors DEC-20261111-01's local knowledge refs
    mkdirSync(join(fixture, 'docs', 'designs'), { recursive: true });
    writeFileSync(join(fixture, 'docs', 'designs', '2026-11-07-local-design.md'), '# local\n', 'utf8');
    writeDecision(fixture, 'DEC-20261111-01', [ADR_0061, ADR_0074, 'docs/designs/2026-11-07-local-design.md']);
    const { status, out } = runValidator(fixture);
    expect(status).toBe(0);
    expect(out.errors).toEqual([]);
    expect(out.warnings.filter((w) => w.check === 'knowledge-root-only')).toHaveLength(2);
    expect(out.skippedRootOnly.map((s) => s.ref)).toEqual([ADR_0061, ADR_0074]);
    expect(out.skippedRootOnly.every((s) => s.file === 'DEC-20261111-01.md')).toBe(true);
    expect(out.skippedGitignored).toEqual([]);
  });

  test('RO2: shared-checkout shape (depth-1 repo) → same degradation', () => {
    const fixture = makeFixture('ro2', {
      relRepo: 'proj',
      adrFiles: ['0061-decision-record-standard.md', '0074-universal-design-gate.md'],
    });
    writeDecision(fixture, 'DEC-20261107-01', [ADR_0061, ADR_0074]);
    const { status, out } = runValidator(fixture);
    expect(status).toBe(0);
    expect(out.errors).toEqual([]);
    expect(out.warnings.filter((w) => w.check === 'knowledge-root-only')).toHaveLength(2);
    expect(out.skippedRootOnly.map((s) => s.ref)).toEqual([ADR_0061, ADR_0074]);
  });

  test('RO3: root present but ref absent at the root → fatal (fail-closed note via the 128 arm)', () => {
    const fixture = makeFixture('ro3', {
      relRepo: 'proj',
      adrFiles: ['0061-decision-record-standard.md'], // 0074 deliberately absent at the root
    });
    writeDecision(fixture, 'DEC-20261111-02', [ADR_0074]);
    const { status, out } = runValidator(fixture);
    expect(status).toBe(1);
    expect(out.errors.some((e) => e.check === 'knowledge-missing' && e.message.includes(ADR_0074))).toBe(true);
    expect(out.errors.some((e) => e.message.includes('git check-ignore unavailable — fail-closed'))).toBe(true);
    expect(out.skippedRootOnly).toEqual([]);
  });

  test('RO4: no discoverable workspace root (plain tmpdir) → fatal with the fail-closed note', () => {
    const base = mkdtempSync(join(os.tmpdir(), 'val-dec-rootonly-rootless-'));
    createdDirs.push(base);
    mkdirSync(join(base, 'docs', 'decisions'), { recursive: true });
    assertCallerEnvSafeForGitFixtures(base);
    const init = spawnSync('git', ['init', '-q'], { cwd: base, env: gitCleanEnv(), encoding: 'utf-8' });
    if (init.status !== 0) throw new Error(`fixture git init failed: ${init.stderr}`);
    assertFixtureGitIdentity(base);
    writeDecision(base, 'DEC-20261111-03', [ADR_0061]);
    const { status, out } = runValidator(base);
    expect(status).toBe(1);
    expect(out.errors.some((e) => e.check === 'knowledge-missing' && e.message.includes('fail-closed'))).toBe(true);
    expect(out.skippedRootOnly).toEqual([]);
  });

  test('RO5: precedence — root-resolvable ../ ref fires ONLY knowledge-root-only (no fail-closed text)', () => {
    const fixture = makeFixture('ro5', {
      relRepo: 'proj',
      adrFiles: ['0061-decision-record-standard.md'],
    });
    writeDecision(fixture, 'DEC-20261111-04', [ADR_0061]);
    const { status, out, raw } = runValidator(fixture);
    expect(status).toBe(0);
    expect(out.errors).toEqual([]);
    expect(raw.includes('fail-closed')).toBe(false);
    expect(out.skippedRootOnly).toEqual([{ file: 'DEC-20261111-04.md', ref: ADR_0061 }]);
    expect(out.skippedGitignored).toEqual([]);
  });

  test('RO6: self-root (marker inside the fixture, workspace-root-repo mirror) → still fatal on miss', () => {
    const fixture = makeFixture('ro6', { selfMarker: true, adrFiles: [] });
    writeDecision(fixture, 'DEC-20261111-05', ['../../docs/adr/9999-absent-everywhere.md']);
    const { status, out } = runValidator(fixture);
    expect(status).toBe(1);
    expect(out.errors.some((e) => e.check === 'knowledge-missing')).toBe(true);
    expect(out.skippedRootOnly).toEqual([]);
  });

  test('RO7: glob metacharacters in a ../ ref are exempt from BOTH skip classes (fatal on miss)', () => {
    const fixture = makeFixture('ro7', { relRepo: 'proj', adrFiles: ['0061-decision-record-standard.md'] });
    writeDecision(fixture, 'DEC-20261111-06', ['../docs/adr/ghost-*.md']);
    const { status, out, raw } = runValidator(fixture);
    expect(status).toBe(1);
    expect(out.errors.some((e) => e.check === 'knowledge-missing')).toBe(true);
    expect(raw.includes('knowledge-root-only')).toBe(false);
    expect(out.skippedRootOnly).toEqual([]);
  });
});
