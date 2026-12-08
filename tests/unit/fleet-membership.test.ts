/**
 * Tests for scripts/lib/fleet.ts v1.0.0 (design
 * docs/designs/2026-11-07-fleet-membership-ssot-design.md §4-§5, §9.1,
 * DEC-20261107-01) — the fleet membership SSOT helpers:
 * loadFleetRegistry (absent-file = historical behavior, malformed =
 * fail-closed), fleetExclusions / excludedFleetIds, isFleetMember,
 * listFleetProjects (sorted Projects/<name> paths), isFleetProjectPath,
 * exclusionForName / exclusionNotice. All fixtures are mkdtempSync
 * workspaces — no real Projects/ dependency.
 */

import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import {
  exclusionForName,
  exclusionNotice,
  excludedFleetIds,
  fleetExclusions,
  isFleetMember,
  isFleetProjectPath,
  isGitCheckoutDir,
  isLinkedWorktree,
  linkedWorktreeReason,
  listFleetProjects,
  loadFleetRegistry,
  skippedFleetDirs,
  skippedLinkedWorktrees,
  validateFleetRegistryPayload,
} from '../../scripts/lib/fleet.ts';

function makeWorkspace(opts?: {
  /** Ordinary checkouts: a Projects/<name> dir whose `.git` is a DIRECTORY (v1.4.0:
   *  the ONLY shape that is a fleet member). */
  projects?: string[];
  files?: string[];
  registry?: string;
  /** Linked-worktree husks: a Projects/<name> dir whose `.git` is a FILE. */
  worktrees?: string[];
  /** Explicit `.git`-DIRECTORY checkouts (a subset of `projects` when both are given). */
  gitDirs?: string[];
  /** `.git`-less husks (v1.4.0): a Projects/<name> dir with NO `.git` at all. */
  noGit?: string[];
}): string {
  const root = mkdtempSync(join(tmpdir(), 'fleet-membership-'));
  // v1.4.0: a `projects` fixture IS an independent checkout — give it a `.git`
  // DIRECTORY (the only shape that is a fleet member). Use `noGit` for a husk.
  for (const p of opts?.projects ?? []) {
    mkdirSync(join(root, 'Projects', p, '.git'), { recursive: true });
    writeFileSync(join(root, 'Projects', p, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  }
  for (const wt of opts?.worktrees ?? []) {
    mkdirSync(join(root, 'Projects', wt), { recursive: true });
    writeFileSync(
      join(root, 'Projects', wt, '.git'),
      `gitdir: ${join(root, 'Projects', 'co-parent', '.git', 'worktrees', wt)}\n`,
    );
  }
  for (const gd of opts?.gitDirs ?? []) {
    mkdirSync(join(root, 'Projects', gd, '.git'), { recursive: true });
    writeFileSync(join(root, 'Projects', gd, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  }
  for (const ng of opts?.noGit ?? []) mkdirSync(join(root, 'Projects', ng), { recursive: true });
  for (const f of opts?.files ?? []) {
    mkdirSync(join(root, 'Projects'), { recursive: true });
    writeFileSync(join(root, 'Projects', f), 'plain file, not a directory');
  }
  if (opts?.registry !== undefined) {
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'fleet-membership.json'), opts.registry);
  }
  return root;
}

const VALID_REGISTRY = JSON.stringify({
  version: 1,
  excluded: [
    {
      id: 'co-excluded-tool',
      reason: 'standalone tool distribution, not a template variant project',
      decided: '2026-11-07',
      decision_ref: 'DEC-20261107-01',
    },
  ],
});

const suites: string[] = [];
void suites; // individual tests clean their own fixtures

describe('loadFleetRegistry (§4 failure semantics)', () => {
  test('absent file → {ok:false, error:"absent-file"} (consumers proceed with zero exclusions)', () => {
    const root = makeWorkspace();
    try {
      const result = loadFleetRegistry(root);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toBe('absent-file');
      // the historical-behavior wrappers surface absence as zero exclusions
      expect(fleetExclusions(root)).toEqual([]);
      expect(excludedFleetIds(root).size).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('valid file parses all four fields and drops unknown keys', () => {
    const root = makeWorkspace({
      registry: JSON.stringify({
        version: 1,
        _comment: 'future-proof note',
        excluded: [{ id: 'co-excluded-tool', reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01', futureKey: 42 }],
      }),
    });
    try {
      const result = loadFleetRegistry(root);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.registry.version).toBe(1);
        expect(result.registry.excluded).toEqual([
          { id: 'co-excluded-tool', reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' },
        ]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const malformedCases: Array<[string, string, RegExp]> = [
    ['bad version', JSON.stringify({ version: 2, excluded: [] }), /version must be 1/],
    ['non-array excluded', JSON.stringify({ version: 1, excluded: {} }), /'excluded' must be an array/],
    ['bad id shape (no co- prefix)', JSON.stringify({ version: 1, excluded: [{ id: 'foo', reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }] }), /id must match/],
    ['bad id shape (uppercase)', JSON.stringify({ version: 1, excluded: [{ id: 'CO-X', reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }] }), /id must match/],
    ['bad id shape (over-long)', JSON.stringify({ version: 1, excluded: [{ id: `co-${'a'.repeat(50)}`, reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }] }), /id must match/],
    ['empty reason', JSON.stringify({ version: 1, excluded: [{ id: 'co-x', reason: '  ', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }] }), /reason must be a non-empty string/],
    ['bad decided (slashes)', JSON.stringify({ version: 1, excluded: [{ id: 'co-x', reason: 'r', decided: '2026/11/07', decision_ref: 'DEC-20261107-01' }] }), /decided must be a valid YYYY-MM-DD/],
    ['bad decided (impossible calendar date)', JSON.stringify({ version: 1, excluded: [{ id: 'co-x', reason: 'r', decided: '2026-02-31', decision_ref: 'DEC-20261107-01' }] }), /decided must be a valid YYYY-MM-DD/],
    ['bad decision_ref (ticket id)', JSON.stringify({ version: 1, excluded: [{ id: 'co-x', reason: 'r', decided: '2026-11-07', decision_ref: 'T-20261107-001' }] }), /decision_ref must match/],
    ['duplicate id', JSON.stringify({ version: 1, excluded: [{ id: 'co-x', reason: 'r', decided: '2026-11-07', decision_ref: 'DEC-20261107-01' }, { id: 'co-x', reason: 'r2', decided: '2026-11-07', decision_ref: 'DEC-20261107-02' }] }), /duplicate exclusion id/],
    ['invalid JSON', '{not json', /not valid JSON/],
  ];

  for (const [label, registry, detailRe] of malformedCases) {
    test(`malformed (${label}) → {ok:false, error:"malformed"} with a useful detail`, () => {
      const root = makeWorkspace({ registry });
      try {
        const result = loadFleetRegistry(root);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toBe('malformed');
          expect(result.detail).toMatch(detailRe);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  test('fleetExclusions THROWS on a malformed file (fail-closed contract, §4)', () => {
    const root = makeWorkspace({ registry: JSON.stringify({ version: 9, excluded: [] }) });
    try {
      expect(() => fleetExclusions(root)).toThrow(/Malformed fleet registry/);
      expect(() => excludedFleetIds(root)).toThrow(/Malformed fleet registry/);
      expect(() => listFleetProjects(root)).toThrow(/Malformed fleet registry/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('validateFleetRegistryPayload directly accepts the shipped docs/fleet-membership.json shape', () => {
    const shippedRoot = join(import.meta.dir, '..', '..');
    const shipped = JSON.parse(readFileSync(join(shippedRoot, 'docs', 'fleet-membership.json'), 'utf-8')) as unknown;
    const result = validateFleetRegistryPayload(shipped);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.registry.excluded[0]?.id).toBe('co-abap-plugin');
  });
});

describe('listFleetProjects / isFleetMember (§5 membership derivation)', () => {
  test('member included; excluded id dropped; non-co- directory dropped; plain file dropped; output sorted', () => {
    const root = makeWorkspace({
      projects: ['co-real', 'co-excluded-tool', 'co-alpha', 'not-a-member'],
      files: ['co-loose-file'],
      registry: VALID_REGISTRY,
    });
    try {
      expect(listFleetProjects(root)).toEqual(['Projects/co-alpha', 'Projects/co-real']);
      expect(isFleetMember('co-real', excludedFleetIds(root))).toBe(true);
      expect(isFleetMember('co-excluded-tool', excludedFleetIds(root))).toBe(false);
      expect(isFleetMember('not-a-member', excludedFleetIds(root))).toBe(false);
      // default exclusions parameter: absence of a registry in THIS test's cwd
      // must not matter — pass the set explicitly for hot-loop use.
      expect(isFleetMember('co-real', new Set())).toBe(true);
      expect(isFleetMember('plain')).toBe(false); // no co- prefix → never a member
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('Projects/ absent → []', () => {
    const root = makeWorkspace({ registry: VALID_REGISTRY });
    try {
      expect(listFleetProjects(root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('absent registry keeps the historical glob behavior (16+1 rollout proof, §10)', () => {
    const root = makeWorkspace({ projects: ['co-real', 'co-excluded-tool'] });
    try {
      // no docs/fleet-membership.json on disk
      expect(listFleetProjects(root)).toEqual(['Projects/co-excluded-tool', 'Projects/co-real']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('linked-worktree exclusion (T-20261207-020, spec 2026-12-07-fleet-worktree-exclusion-design)', () => {
  const HUSK = 'co-security-wt-20261207-svg-rail';
  // The membership path shape is forward-slash normalized on every OS
  // (lib/fleet.ts deriveFleet), so the expected value is a literal, never a
  // join() — a join would carry backslashes on Windows and fail the pin.
  const HUSK_PATH = `Projects/${HUSK}`;

  test('(a) a linked-worktree husk under Projects/ is excluded AND reported with the .git-file proof', () => {
    const root = makeWorkspace({ projects: ['co-real'], worktrees: [HUSK] });
    try {
      // the structural fact the rule reads: .git is a FILE, not a directory
      expect(isLinkedWorktree(join(root, 'Projects', HUSK))).toBe(true);
      // excluded from membership even though the name matches ^co-…
      expect(listFleetProjects(root)).toEqual(['Projects/co-real']);
      // …and reported, never silently dropped
      const skipped = skippedLinkedWorktrees(root);
      expect(skipped).toHaveLength(1);
      expect(skipped[0]?.id).toBe(HUSK);
      expect(skipped[0]?.path).toBe(HUSK_PATH);
      expect(skipped[0]?.reason).toContain('linked git worktree: .git is a file');
      expect(skipped[0]?.reason).toContain(join('co-parent', '.git', 'worktrees', HUSK));
      // the path-form write guard agrees with the derived list (one derivation, two views)
      expect(isFleetProjectPath(join(root, 'Projects', HUSK), root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('(b) a member is an independent checkout — .git DIRECTORY; a .git-less husk is skipped and reported', () => {
    const root = makeWorkspace({ projects: ['co-real'], noGit: ['co-husk'] });
    try {
      expect(isGitCheckoutDir(join(root, 'Projects', 'co-real'))).toBe(true);
      expect(isGitCheckoutDir(join(root, 'Projects', 'co-husk'))).toBe(false);
      expect(listFleetProjects(root)).toEqual(['Projects/co-real']);
      const skips = skippedFleetDirs(root);
      expect(skips.map((s) => s.id)).toEqual(['co-husk']);
      expect(skips[0]?.kind).toBe('no-git');
      expect(skips[0]?.reason).toContain('not a git checkout');
      expect(skippedLinkedWorktrees(root)).toEqual([]); // a husk is not a worktree skip
      // the path-form write guard agrees: a .git-less / non-existent path is never a member path
      expect(isFleetProjectPath(join(root, 'Projects', 'co-real'), root)).toBe(true);
      expect(isFleetProjectPath(join(root, 'Projects', 'co-husk'), root)).toBe(false);
      expect(isFleetProjectPath(join(root, 'Projects', 'does-not-exist'), root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('(c) the docs/fleet-membership.json exclusions still apply alongside the structural rule', () => {
    const root = makeWorkspace({
      projects: ['co-real', 'co-excluded-tool'],
      worktrees: [HUSK],
      registry: VALID_REGISTRY,
    });
    try {
      expect(listFleetProjects(root)).toEqual(['Projects/co-real']);
      // registry exclusion first, then the structural rule: the record owns the id,
      // so it is not re-reported as a worktree skip (v1.2.0 exclusion behavior kept)
      expect(skippedLinkedWorktrees(root).map((s) => s.id)).toEqual([HUSK]);
      expect(isFleetMember('co-excluded-tool', excludedFleetIds(root))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('(d) member count for a mixed fixture equals the expected fleet size', () => {
    // 3 real members + 1 registry-excluded id + 1 non-co- directory + 1 plain file
    // + 2 worktree husks → fleet size 3, skips 2.
    const root = makeWorkspace({
      projects: ['co-alpha', 'co-beta', 'co-gamma', 'co-excluded-tool', 'not-a-member'],
      files: ['co-loose-file'],
      worktrees: ['co-alpha-wt', 'co-beta-wt'],
      registry: VALID_REGISTRY,
    });
    try {
      const members = listFleetProjects(root);
      expect(members).toEqual(['Projects/co-alpha', 'Projects/co-beta', 'Projects/co-gamma']);
      expect(members).toHaveLength(3);
      expect(skippedLinkedWorktrees(root).map((s) => s.id)).toEqual(['co-alpha-wt', 'co-beta-wt']);
      // every path under Projects/ is accounted for: a member, a skip, or excluded
      expect(new Set([...members, ...skippedLinkedWorktrees(root).map((s) => s.path)]).size).toBe(5);
      expect(linkedWorktreeReason(join(root, 'Projects', 'co-alpha-wt'))).toContain('not an independent project');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a `.git` file that is not a gitdir pointer is still structurally a linked worktree (unreadable target)', () => {
    const root = makeWorkspace({ noGit: ['co-odd'] });
    try {
      writeFileSync(join(root, 'Projects', 'co-odd', '.git'), 'nonsense\n');
      expect(isLinkedWorktree(join(root, 'Projects', 'co-odd'))).toBe(true);
      expect(linkedWorktreeReason(join(root, 'Projects', 'co-odd'))).toContain('gitdir target unreadable');
      expect(listFleetProjects(root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('fleet member = independent git checkout (v1.4.0, design 2026-12-09-fleet-delivery-integrity D3)', () => {
  const PHANTOM = 'co-security-worktrees';

  test('three shapes: `.git` DIRECTORY admits, `.git` FILE skips (worktree), NO `.git` skips (husk) — all reported', () => {
    const root = makeWorkspace({ projects: ['co-real'], worktrees: ['co-real-wt'], noGit: [PHANTOM] });
    try {
      expect(isGitCheckoutDir(join(root, 'Projects', 'co-real'))).toBe(true);
      expect(isLinkedWorktree(join(root, 'Projects', 'co-real-wt'))).toBe(true);
      expect(isGitCheckoutDir(join(root, 'Projects', PHANTOM))).toBe(false);

      // the phantom husk no longer inflates the fleet
      expect(listFleetProjects(root)).toEqual(['Projects/co-real']);

      // both rejects are REPORTED, each with its kind and its structural proof
      const skips = skippedFleetDirs(root);
      expect(skips.map((s) => `${s.path}:${s.kind}`)).toEqual([
        `Projects/co-real-wt:linked-worktree`,
        `Projects/${PHANTOM}:no-git`,
      ]);
      expect(skips[1]!.reason).toContain('not a git checkout');

      // skippedLinkedWorktrees keeps its v1.3.0 contract (worktree skips only)
      expect(skippedLinkedWorktrees(root).map((s) => s.id)).toEqual(['co-real-wt']);

      // the write-side guard agrees with the list for every shape
      expect(isFleetProjectPath(join(root, 'Projects', 'co-real'), root)).toBe(true);
      expect(isFleetProjectPath(join(root, 'Projects', 'co-real-wt'), root)).toBe(false);
      expect(isFleetProjectPath(join(root, 'Projects', PHANTOM), root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a submodule-shaped `.git` FILE is a linked worktree skip, not a husk', () => {
    const root = makeWorkspace({ noGit: ['co-sub'] });
    try {
      writeFileSync(join(root, 'Projects', 'co-sub', '.git'), 'gitdir: ../co-parent/.git/modules/co-sub\n');
      const skips = skippedFleetDirs(root);
      expect(skips).toHaveLength(1);
      expect(skips[0]!.kind).toBe('linked-worktree');
      expect(listFleetProjects(root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('isFleetProjectPath (path-form guard for B-class tools, §6)', () => {  test('absolute path and repo-relative path of a member → true', () => {
    const root = makeWorkspace({ projects: ['co-real', 'co-excluded-tool'], registry: VALID_REGISTRY });
    try {
      expect(isFleetProjectPath(join(root, 'Projects', 'co-real'), root)).toBe(true);
      expect(isFleetProjectPath('Projects/co-real', root)).toBe(true);
      // trailing separator is normalized by resolve()
      expect(isFleetProjectPath(join(root, 'Projects', 'co-real') + '/', root)).toBe(true);
      // excluded member → false
      expect(isFleetProjectPath(join(root, 'Projects', 'co-excluded-tool'), root)).toBe(false);
      // non-member name → false
      expect(isFleetProjectPath(join(root, 'Projects', 'other'), root)).toBe(false);
      // outside Projects/ → false
      expect(isFleetProjectPath(join(root, 'templates', 'co-real'), root)).toBe(false);
      // the workspace root itself → false
      expect(isFleetProjectPath(root, root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('bare name is rejected — it is a path guard, not a name guard', () => {
    const root = makeWorkspace({ projects: ['co-real'], registry: VALID_REGISTRY });
    try {
      expect(isFleetProjectPath('co-real', root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('malformed registry → throws (callers refuse fail-closed, §6.2)', () => {
    const root = makeWorkspace({ projects: ['co-real'], registry: '{broken' });
    try {
      expect(() => isFleetProjectPath(join(root, 'Projects', 'co-real'), root)).toThrow(/Malformed fleet registry/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('exclusionForName / exclusionNotice (§6.3/§6.4/§6.7 surfaces)', () => {
  test('exclusionForName returns the record for an excluded name, null otherwise', () => {
    const root = makeWorkspace({ registry: VALID_REGISTRY });
    try {
      const row = exclusionForName('co-excluded-tool', root);
      expect(row?.decision_ref).toBe('DEC-20261107-01');
      expect(exclusionForName('co-real', root)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('exclusionNotice emits the exact §6.7 WARN line for an excluded member path only', () => {
    const root = makeWorkspace({ projects: ['co-excluded-tool', 'co-real'], registry: VALID_REGISTRY });
    try {
      expect(exclusionNotice(join(root, 'Projects', 'co-excluded-tool'), root)).toBe(
        'co-excluded-tool is not a fleet member (docs/fleet-membership.json) — proceeding read-only',
      );
      expect(exclusionNotice(join(root, 'Projects', 'co-real'), root)).toBeNull();
      expect(exclusionNotice('co-excluded-tool', root)).toBeNull(); // bare name is not a path
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('adoption-time exclusion rows (adopt-project v1.8.0 registration shape — design §5.7)', () => {
  // The exact row shape adopt-project.ts writes on adopting into an adoption-only
  // variant (consumption:"adoption-only", spec 2026-11-21-co-utility-dedup-and-adoption-role-design.md):
  const ADOPTION_ROW = {
    id: 'co-adopted-utility',
    reason:
      'Adoption-only variant project (adopted into templates/co-utility, variant.json "consumption": "adoption-only") — registered at adoption time by adopt-project so the resync-audit scan and the backport batteries stay blind (delivery goes through the curated upgrade-project path: --confirm-curated, dry-run default, --surfaces selection). Design: docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.7.',
    decided: '2026-11-21',
    decision_ref: 'DEC-20261107-01',
  };
  const ADOPTION_REGISTRY = JSON.stringify({ version: 1, excluded: [ADOPTION_ROW] });

  test('the adoption row removes the adopted project from listFleetProjects (loop consumers blinded)', () => {
    const root = makeWorkspace({ projects: ['co-adopted-utility', 'co-real'], registry: ADOPTION_REGISTRY });
    try {
      expect(listFleetProjects(root)).toEqual(['Projects/co-real']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('exclusionForName finds the adoption row (the adopt-project collision-guard path)', () => {
    const root = makeWorkspace({ registry: ADOPTION_REGISTRY });
    try {
      expect(exclusionForName('co-adopted-utility', root)?.decision_ref).toBe('DEC-20261107-01');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a non-co-* adopted name cannot carry a row (namespace rule adopt-project relies on to skip registration)', () => {
    // adopt-project registers only co-* names: anything else is structurally invisible
    // to listFleetProjects(), and writing a non-conforming row would fail-closed-break
    // every fleet tool. The validator must reject such a row.
    const root = makeWorkspace({
      registry: JSON.stringify({ version: 1, excluded: [{ ...ADOPTION_ROW, id: 'quickdl' }] }),
    });
    try {
      const loaded = loadFleetRegistry(root);
      expect(loaded.ok).toBe(false);
      if (!loaded.ok) expect(loaded.error).toBe('malformed');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
