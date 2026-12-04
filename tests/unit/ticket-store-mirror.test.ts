// @version 1.0.0
// tests/unit/ticket-store-mirror.test.ts — T-20261129-028, spec
// docs/designs/2026-11-29-ticket-store-root-resolution-design.md §5: the
// sanctioned byte-identical store mirror for fresh-worktree trains
// (mirrorTicketStore / planTicketStoreMirror, ticket-store v1.20.0). Covers:
// byte identity across all four store subtrees with lock/tmp exclusions, the
// all-or-nothing conflict refusal, skip-identical idempotence, the lock-free
// dry-run, source pair-lock discipline, the guidance-text prescription in
// dev-sync 3.88 / ticket-drift 3.87 / the ticket.ts usage string, and the CLI
// surface end-to-end (subprocess via the TICKET_WORKSPACE_ROOT seam).
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  mirrorTicketStore,
  planTicketStoreMirror,
  resetTicketLockModeForTest,
  tryMirrorTicketStoreAbsentOnly,
} from '../../scripts/helpers/ticket-store.ts';
import { flockAvailable } from '../../scripts/helpers/flock.ts';
import { scrubConstitutionRefs } from '../../scripts/lib/constitution-scrub.ts';

let sourceRoot: string;
let targetRoot: string;
const prevMode = process.env.TICKET_LOCK_MODE;

// A ticket file's bytes are opaque to the mirror (transport, not repair) —
// realistic-looking yaml is enough; the CLI fixture uses real ticket ids.
const T_BYTES = (id: string, title: string) =>
  [
    'schemaVersion: 1',
    `id: ${id}`,
    'kind: manual',
    `title: ${title}`,
    'priority: normal',
    'status: backlog',
    'attempts: 0',
    "created_at: '2026-11-29T00:00:00+09:00'",
    'history:',
    "  - at: '2026-11-29T00:00:00+09:00'",
    '    from: null',
    '    to: backlog',
    'result: null',
    'error: null',
    '',
  ].join('\n');

beforeEach(() => {
  sourceRoot = mkdtempSync(join(tmpdir(), 'ticket-mirror-src-'));
  targetRoot = mkdtempSync(join(tmpdir(), 'ticket-mirror-dst-'));
  // Mode-independent contract (same divergence row as ticket-restore-file).
  process.env.TICKET_LOCK_MODE = flockAvailable() ? 'flock' : 'mkdir';
  resetTicketLockModeForTest();
});

afterEach(() => {
  if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
  else process.env.TICKET_LOCK_MODE = prevMode;
  resetTicketLockModeForTest();
  rmSync(sourceRoot, { recursive: true, force: true });
  rmSync(targetRoot, { recursive: true, force: true });
});

/** Seeds the source store with all four subtrees plus artifacts that must NOT
 * mirror (lock objects, tmp residue) and a file outside the four subtrees. */
function seedSourceStore(): { service: string; gov: string; svcArchive: string; govArchive: string } {
  const service = join(sourceRoot, 'tickets', 'T-20261129-701.yaml');
  const svcArchive = join(sourceRoot, 'tickets', 'archive', 'T-20261120-001.yaml');
  const gov = join(sourceRoot, 'tickets', 'governance', 'T-20261129-702.yaml');
  const govArchive = join(sourceRoot, 'tickets', 'governance', 'archive', 'U-20261121-003.yaml');
  mkdirSync(dirname(service), { recursive: true });
  writeFileSync(service, T_BYTES('T-20261129-701', 'service live'), 'utf-8');
  mkdirSync(dirname(svcArchive), { recursive: true });
  writeFileSync(svcArchive, T_BYTES('T-20261120-001', 'service archived'), 'utf-8');
  mkdirSync(dirname(gov), { recursive: true });
  writeFileSync(gov, T_BYTES('T-20261129-702', 'governance live'), 'utf-8');
  mkdirSync(dirname(govArchive), { recursive: true });
  writeFileSync(govArchive, T_BYTES('U-20261121-003', 'governance archived'), 'utf-8');
  // Lock objects + atomic-write residue in BOTH live dirs: transient state of
  // the source tree — never mirror (stale locks must not resurrect as fresh).
  // File-form artifacts only here: a live `.ticket-lock` DIRECTORY with a fresh
  // owner record would BLOCK the apply's mkdir-mode lock acquisition on
  // Windows (no flock; stale takeover needs 30s) — the mkdir-dir simulation
  // lives solely in the pair-lock-discipline test below (T-20261130 CI run
  // 46286732560 windows leg).
  for (const dir of [join(sourceRoot, 'tickets'), join(sourceRoot, 'tickets', 'governance')]) {
    writeFileSync(join(dir, '.ticket-lock.flock'), 'flock-owner-json', 'utf-8');
    writeFileSync(join(dir, '.ticket-lock.owner'), 'flock-owner-json', 'utf-8');
    writeFileSync(join(dir, 'T-20261129-701.yaml.tmp-424242-1'), 'crash residue', 'utf-8');
  }
  // Outside the mirror scope entirely: must not travel.
  mkdirSync(join(sourceRoot, 'tickets', 'subdir'), { recursive: true });
  writeFileSync(join(sourceRoot, 'tickets', 'subdir', 'nested.yaml'), 'not a store subtree', 'utf-8');
  // Non-yaml noise of the source store: must not travel (dogfood finding).
  writeFileSync(join(sourceRoot, 'tickets', '.DS_Store'), 'junk', 'utf-8');
  writeFileSync(join(sourceRoot, 'tickets', 'governance', 'notes.txt'), 'junk', 'utf-8');
  return { service, gov, svcArchive, govArchive };
}

describe('mirrorTicketStore (T-20261129-028 §5)', () => {
  test('byte-identical copy of all four subtrees; lock/tmp artifacts and out-of-scope files excluded', () => {
    const seeded = seedSourceStore();
    const plan = mirrorTicketStore(sourceRoot, targetRoot, { apply: true });
    expect(plan.copyCount).toBe(4);
    expect(plan.conflicts).toHaveLength(0);
    // BYTE IDENTITY: every mirrored file equals its source byte-for-byte.
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'), 'utf-8')).toBe(
      readFileSync(seeded.service, 'utf-8'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'archive', 'T-20261120-001.yaml'), 'utf-8')).toBe(
      readFileSync(seeded.svcArchive, 'utf-8'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml'), 'utf-8')).toBe(
      readFileSync(seeded.gov, 'utf-8'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'governance', 'archive', 'U-20261121-003.yaml'), 'utf-8')).toBe(
      readFileSync(seeded.govArchive, 'utf-8'),
    );
    // Exclusions: no lock objects, no tmp residue, nothing outside the four subtrees.
    const serviceDir = join(targetRoot, 'tickets');
    const govDir = join(serviceDir, 'governance');
    for (const dir of [serviceDir, govDir]) {
      expect(existsSync(join(dir, '.ticket-lock.flock'))).toBe(false);
      expect(existsSync(join(dir, '.ticket-lock.owner'))).toBe(false);
      expect(existsSync(join(dir, '.ticket-lock'))).toBe(false);
      expect(readdirSync(dir).some((n) => n.includes('.tmp-'))).toBe(false);
    }
    expect(existsSync(join(targetRoot, 'tickets', 'subdir'))).toBe(false);
    expect(existsSync(join(targetRoot, 'tickets', '.DS_Store'))).toBe(false);
    expect(existsSync(join(targetRoot, 'tickets', 'governance', 'notes.txt'))).toBe(false);
    // Atomic write leaves no residue in the target (the mirrored archive/ dir
    // is a legitimate directory entry — only tmp residue is forbidden).
    expect(readdirSync(govDir, { withFileTypes: true }).every((d) => !d.name.includes('.tmp-'))).toBe(
      true,
    );
  });

  test('conflict refusal is all-or-nothing: differing target file blocks the apply, nothing written', () => {
    seedSourceStore();
    // Pre-create a DIFFERING governance live file in the target (the drift a
    // mirror must never silently overwrite).
    const conflictTarget = join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml');
    mkdirSync(dirname(conflictTarget), { recursive: true });
    const conflictingBytes = T_BYTES('T-20261129-702', 'diverged in the worktree');
    writeFileSync(conflictTarget, conflictingBytes, 'utf-8');
    expect(() => mirrorTicketStore(sourceRoot, targetRoot, { apply: true })).toThrow(
      /conflicting file\(s\) — refusing \(all-or-nothing, nothing written\)/,
    );
    // The conflicting file is UNCHANGED and NO other file was copied.
    expect(readFileSync(conflictTarget, 'utf-8')).toBe(conflictingBytes);
    expect(existsSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'))).toBe(false);
    expect(existsSync(join(targetRoot, 'tickets', 'archive'))).toBe(false);
    // The conflict row carries both byte sizes for conscious resolution.
    const plan = planTicketStoreMirror(sourceRoot, targetRoot);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].relPath).toBe(join('tickets', 'governance', 'T-20261129-702.yaml'));
    expect(plan.conflicts[0].sourceBytes).toBeGreaterThan(0);
    expect(plan.conflicts[0].targetBytes).toBeGreaterThan(0);
  });

  test('skip-identical: byte-equal targets are skipped, not rewritten (idempotent re-run)', () => {
    seedSourceStore();
    // First apply copies everything.
    mirrorTicketStore(sourceRoot, targetRoot, { apply: true });
    // Second apply: all four files now skip (and no residue from run one).
    const second = mirrorTicketStore(sourceRoot, targetRoot, { apply: true });
    expect(second.copyCount).toBe(0);
    expect(second.skipCount).toBe(4);
    expect(second.conflicts).toHaveLength(0);
    expect(second.entries.every((e) => e.action === 'skip-identical')).toBe(true);
    // The skipped file's bytes are still the source's.
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-701', 'service live'),
    );
  });

  test('dry-run: plan lists exactly what apply would copy and writes NOTHING', () => {
    seedSourceStore();
    const plan = mirrorTicketStore(sourceRoot, targetRoot, { apply: false });
    expect(plan.copyCount).toBe(4);
    expect(plan.skipCount).toBe(0);
    expect(plan.conflicts).toHaveLength(0);
    const plannedPaths = plan.entries.map((e) => e.relPath).sort();
    expect(plannedPaths).toEqual(
      [
        join('tickets', 'T-20261129-701.yaml'),
        join('tickets', 'archive', 'T-20261120-001.yaml'),
        join('tickets', 'governance', 'T-20261129-702.yaml'),
        join('tickets', 'governance', 'archive', 'U-20261121-003.yaml'),
      ].sort(),
    );
    // The target tree is untouched.
    expect(existsSync(join(targetRoot, 'tickets', 'governance'))).toBe(false);
    expect(existsSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'))).toBe(false);
  });

  test('source-store refusals: missing source store and overlapping roots', () => {
    const emptyRoot = mkdtempSync(join(tmpdir(), 'ticket-mirror-empty-'));
    try {
      expect(() => mirrorTicketStore(emptyRoot, targetRoot, { apply: true })).toThrow(
        /source store not found/,
      );
      // Self-mirror and overlap refused (cross-tree aliasing guard) — the
      // source store must EXIST for the overlap branch to be reachable.
      seedSourceStore();
      expect(() => mirrorTicketStore(sourceRoot, sourceRoot, { apply: true })).toThrow(/overlap/);
      // Target store INSIDE the source store. (A sibling workspace under the
      // same root is NOT an overlap — disjoint stores mirroring into each
      // other is the sanctioned fresh-worktree use itself.)
      expect(() =>
        mirrorTicketStore(sourceRoot, join(sourceRoot, 'tickets', 'inner-root'), { apply: true }),
      ).toThrow(/overlap/);
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true });
    }
  });

  test('absent-only apply: copies target-absent files, never overwrites, conflicts listed not thrown', () => {
    seedSourceStore();
    const conflictTarget = join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml');
    mkdirSync(dirname(conflictTarget), { recursive: true });
    const conflictingBytes = T_BYTES('T-20261129-702', 'diverged in the worktree');
    writeFileSync(conflictTarget, conflictingBytes, 'utf-8');
    const plan = mirrorTicketStore(sourceRoot, targetRoot, { apply: true, absentOnly: true });
    // The conflict-free payload landed (what a fresh worktree actually lacks).
    expect(plan.copyCount).toBe(3);
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-701', 'service live'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'archive', 'T-20261120-001.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261120-001', 'service archived'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'governance', 'archive', 'U-20261121-003.yaml'), 'utf-8')).toBe(
      T_BYTES('U-20261121-003', 'governance archived'),
    );
    // The conflicting target was NOT overwritten and is reported, not thrown.
    expect(readFileSync(conflictTarget, 'utf-8')).toBe(conflictingBytes);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].relPath).toBe(join('tickets', 'governance', 'T-20261129-702.yaml'));
  });

  test('pair-lock discipline: a held source governance lock blocks the apply (fail closed)', () => {
    seedSourceStore();
    // Same mkdir-lock simulation as ticket-restore-file.test.ts: the pair lock
    // takes service THEN governance, so a governance holder blocks it.
    mkdirSync(join(sourceRoot, 'tickets', 'governance', '.ticket-lock'), { recursive: true });
    writeFileSync(
      join(sourceRoot, 'tickets', 'governance', '.ticket-lock', 'owner'),
      JSON.stringify({ pid: 999999, token: 'other', holder: 'test-simulation' }),
      'utf-8',
    );
    const prevMode = process.env.TICKET_LOCK_MODE;
    const prevTimeout = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_MODE = 'mkdir';
    process.env.TICKET_LOCK_TIMEOUT_MS = '60';
    resetTicketLockModeForTest();
    try {
      expect(() => mirrorTicketStore(sourceRoot, targetRoot, { apply: true })).toThrow(
        /could not acquire the ticket lock/,
      );
      // Nothing was written despite the lock failure.
      expect(existsSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'))).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
      else process.env.TICKET_LOCK_MODE = prevMode;
      if (prevTimeout === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prevTimeout;
      resetTicketLockModeForTest();
    }
  });
});

// ── tryMirrorTicketStoreAbsentOnly (v1.22.0, T-20261202-024 design §3.2) ─────

describe('tryMirrorTicketStoreAbsentOnly (v1.22.0, T-20261202-024 design §3.2)', () => {
  test('performs the absent-only apply and reports { ok: true, plan } (dev-sync 3.865 performed line)', () => {
    seedSourceStore();
    const res = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot);
    expect(res.ok).toBe(true);
    if (!res.ok) return; // narrowing for the type checker below
    expect(res.plan.copyCount).toBe(4);
    expect(res.plan.conflicts).toHaveLength(0);
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-701', 'service live'),
    );
    // Idempotent re-run through the try-lock entry point: absent-only skips.
    const second = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.plan.copyCount).toBe(0);
    expect(second.plan.skipCount).toBe(4);
  });

  test('never overwrites: a differing target file stays and is listed, not thrown', () => {
    seedSourceStore();
    const conflictTarget = join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml');
    mkdirSync(dirname(conflictTarget), { recursive: true });
    const conflictingBytes = T_BYTES('T-20261129-702', 'diverged in the worktree');
    writeFileSync(conflictTarget, conflictingBytes, 'utf-8');
    const res = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(readFileSync(conflictTarget, 'utf-8')).toBe(conflictingBytes);
    expect(res.plan.conflicts).toHaveLength(1);
  });

  test('lock occupation reports { ok: false, lockOccupied: true } — the caller skips with guidance', () => {
    seedSourceStore();
    // Same mkdir-lock simulation as the pair-lock-discipline test: the pair
    // lock takes service THEN governance, so a governance holder blocks it.
    mkdirSync(join(sourceRoot, 'tickets', 'governance', '.ticket-lock'), { recursive: true });
    writeFileSync(
      join(sourceRoot, 'tickets', 'governance', '.ticket-lock', 'owner'),
      JSON.stringify({ pid: 999999, token: 'other', holder: 'test-simulation' }),
      'utf-8',
    );
    const prevMode = process.env.TICKET_LOCK_MODE;
    const prevTimeout = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_MODE = 'mkdir';
    resetTicketLockModeForTest();
    try {
      // The entry point's own SHORT deadline — the caller must never wedge.
      const res = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot, { timeoutMs: 60 });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.lockOccupied).toBe(true);
      expect(res.reason).toContain('could not acquire the ticket lock');
      // Nothing was written despite the lock failure.
      expect(existsSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'))).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
      else process.env.TICKET_LOCK_MODE = prevMode;
      if (prevTimeout === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prevTimeout;
      resetTicketLockModeForTest();
    }
  });

  test('a non-lock failure reports { ok: false, lockOccupied: false } — the step failure class', () => {
    const res = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot); // no source store seeded
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.lockOccupied).toBe(false);
    expect(res.reason).toContain('source store not found');
  });

  test('the bounded deadline is restored after the call (TICKET_LOCK_TIMEOUT_MS round-trip)', () => {
    seedSourceStore();
    process.env.TICKET_LOCK_TIMEOUT_MS = '5000';
    const res = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot, { timeoutMs: 1234 });
    expect(res.ok).toBe(true);
    expect(process.env.TICKET_LOCK_TIMEOUT_MS).toBe('5000'); // restored in the finally
    delete process.env.TICKET_LOCK_TIMEOUT_MS;
    const res2 = tryMirrorTicketStoreAbsentOnly(sourceRoot, targetRoot, { timeoutMs: 1234 });
    expect(res2.ok).toBe(true);
    expect(process.env.TICKET_LOCK_TIMEOUT_MS).toBeUndefined(); // absent stays absent
  });
});

// ── Guidance-text prescription (spec §3.3: guidance-only auto-mirror ruling) ──

describe('gate guidance names mirror-store (T-20261129-028 §5.6)', () => {
  const repoRoot = join(import.meta.dir, '..', '..');

  test('dev-sync 3.88 Arm A fix string prescribes ticket.ts mirror-store --from', () => {
    const src = readFileSync(join(repoRoot, 'scripts', 'dev-sync.ts'), 'utf-8');
    expect(src).toContain('bun scripts/ticket.ts mirror-store --from <main-checkout-root>');
    expect(src).toContain('2026-11-29-ticket-store-root-resolution-design');
    // The L1 mirror carries the same guidance — equal modulo the sanctioned
    // CONSTITUTION-scrub the propagator applies to delivered copies.
    const mirror = readFileSync(join(repoRoot, 'templates', 'common', 'scripts', 'dev-sync.ts'), 'utf-8');
    expect(
      scrubConstitutionRefs(src, 'scripts/dev-sync.ts', 'templates/common/scripts/dev-sync.ts'),
    ).toBe(mirror);
  });

  test('ticket-drift 3.87 fatal fix names mirror-store and the not-loss interpretation', () => {
    const src = readFileSync(join(repoRoot, 'scripts', 'helpers', 'ticket-drift.ts'), 'utf-8');
    expect(src).toContain('bun scripts/ticket.ts mirror-store --from <main-checkout-root>');
    expect(src).toContain('usually NOT data loss');
    expect(src).toContain('--absent-only');
    const mirror = readFileSync(
      join(repoRoot, 'templates', 'common', 'scripts', 'helpers', 'ticket-drift.ts'),
      'utf-8',
    );
    expect(
      scrubConstitutionRefs(
        src,
        'scripts/helpers/ticket-drift.ts',
        'templates/common/scripts/helpers/ticket-drift.ts',
      ),
    ).toBe(mirror);
  });

  test('ticket.ts usage string lists mirror-store', () => {
    const src = readFileSync(join(repoRoot, 'scripts', 'ticket.ts'), 'utf-8');
    expect(src).toContain('|restore-file|mirror-store|repair-history');
  });
});

// ── CLI surface end-to-end (subprocess, TICKET_WORKSPACE_ROOT seam) ──

describe('ticket.ts mirror-store CLI (subprocess, T-20261129-028 §5.7)', () => {
  const ticketCli = join(import.meta.dir, '..', '..', 'scripts', 'ticket.ts');

  function runCli(args: string[], root: string) {
    const proc = Bun.spawnSync(['bun', ticketCli, ...args], {
      env: { ...process.env, TICKET_WORKSPACE_ROOT: root },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
  }

  test('apply mirrors the source store into the target workspace; dry-run writes nothing', () => {
    seedSourceStore();
    // Missing --from is a usage error (explicit, never guessed).
    const noFrom = runCli(['mirror-store'], targetRoot);
    expect(noFrom.code).toBe(1);
    expect(noFrom.err).toContain('usage: ticket.ts mirror-store --from <workspaceRoot>');

    // Dry run: exit 0, plan printed, nothing written.
    const dry = runCli(['mirror-store', '--from', sourceRoot, '--dry-run'], targetRoot);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain('dry run — nothing written');
    expect(dry.out).toContain(`[copy] ${join('tickets', 'T-20261129-701.yaml')}`);
    expect(existsSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'))).toBe(false);

    // Apply: byte-identical files land in the target workspace.
    const applied = runCli(['mirror-store', '--from', sourceRoot], targetRoot);
    expect(applied.code).toBe(0);
    expect(applied.out).toContain('4 copied');
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-701.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-701', 'service live'),
    );
    expect(readFileSync(join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-702', 'governance live'),
    );

    // Idempotent re-run: 0 copied, 4 skipped.
    const again = runCli(['mirror-store', '--from', sourceRoot], targetRoot);
    expect(again.code).toBe(0);
    expect(again.out).toContain('0 copied, 4 skipped');

    // --absent-only against a conflicting target: conflict skipped loudly, exit 0.
    const conflictPath = join(targetRoot, 'tickets', 'governance', 'T-20261129-702.yaml');
    writeFileSync(conflictPath, 'diverged', 'utf-8');
    writeFileSync(join(sourceRoot, 'tickets', 'T-20261129-709.yaml'), T_BYTES('T-20261129-709', 'new service ticket'), 'utf-8');
    const absentOnly = runCli(['mirror-store', '--from', sourceRoot, '--absent-only'], targetRoot);
    expect(absentOnly.code).toBe(0);
    expect(absentOnly.out).toContain('--absent-only: conflicts NOT applied');
    expect(absentOnly.out).toContain('1 copied');
    expect(absentOnly.out + absentOnly.err).toContain(
      `[conflict-skipped] ${join('tickets', 'governance', 'T-20261129-702.yaml')}`,
    );
    expect(readFileSync(conflictPath, 'utf-8')).toBe('diverged');
    expect(readFileSync(join(targetRoot, 'tickets', 'T-20261129-709.yaml'), 'utf-8')).toBe(
      T_BYTES('T-20261129-709', 'new service ticket'),
    );
  });

  test('a source workspace without a store is refused with the workspace-root hint', () => {
    const emptyRoot = mkdtempSync(join(tmpdir(), 'ticket-mirror-cli-empty-'));
    try {
      const res = runCli(['mirror-store', '--from', emptyRoot], targetRoot);
      expect(res.code).toBe(1);
      expect(res.err).toContain('source store not found');
      expect(res.err).toContain('WORKSPACE root');
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true });
    }
  });
});
