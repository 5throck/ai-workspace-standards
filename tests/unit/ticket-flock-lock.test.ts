// @version 1.0.0
// tests/unit/ticket-flock-lock.test.ts — T-20261129-021, spec
// docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-A/§3-B/§3-D/§3-E:
// the flock-primary lock path. (1) The death-safety regression, mirroring the
// design's two-process probe (§2 probe 2, re-verified for this landing on
// Bun 1.4.5 darwin arm64): a spawned holder takes kernel flock(LOCK_EX), a
// spawned contender's LOCK_EX|LOCK_NB fails cross-process, the holder is
// kill -9'd, and the contender then acquires cleanly — the kernel releases on
// death, no takeover heuristic anywhere. (2) Mode resolution (auto/flock/
// mkdir/invalid). (3) Backoff schedule pins (loose bounds — jittered).
// (4) Store-level flock mutual exclusion + failure text unchanged.
// (5) Async pair-lock parity: concurrent async acquisitions serialize the same
// way (no critical-section overlap, all complete). (6) inspectTicketLocks
// shape incl. free + stale owner after death. (7) doctor's Locks section.
import { test, expect, describe, beforeAll, afterAll, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  withTicketLock,
  withTicketPairLockAsync,
  resolveTicketLockMode,
  resetTicketLockModeForTest,
  ticketLockBackoffMs,
  inspectTicketLocks,
  createTicket,
} from '../../scripts/helpers/ticket-store.ts';
import { tryLockExclusive, unlockExclusive, flockAvailable } from '../../scripts/helpers/flock.ts';

// Windows has no flock(2) — the design's documented mkdir-fallback platform.
// Every kernel-flock-dependent test is gated on flockAvailable() so the suite
// runs everywhere and exercises flock exactly where it exists; mkdir-mode
// coverage runs on every platform (the triage + id-guard suites force mkdir).
const FLOCK_OK = flockAvailable();

let dir: string;
const prevMode = process.env.TICKET_LOCK_MODE;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ticket-flock-lock-'));
  process.env.TICKET_LOCK_MODE = 'flock';
  resetTicketLockModeForTest();
});

afterEach(() => {
  if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
  else process.env.TICKET_LOCK_MODE = prevMode;
  resetTicketLockModeForTest();
  rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!FLOCK_OK)('flock helper (kernel primitive)', () => {
  test('same-process nested acquisition on a NEW fd blocks (NOT re-entrant per open-file-description)', () => {
    const lockPath = join(dir, 'probe.flock');
    const fd = tryLockExclusive(lockPath);
    expect(fd).not.toBeNull();
    try {
      const second = tryLockExclusive(lockPath);
      expect(second).toBeNull();
    } finally {
      unlockExclusive(fd as number);
    }
    const third = tryLockExclusive(lockPath);
    expect(third).not.toBeNull();
    unlockExclusive(third as number);
  });

  test('TWO-PROCESS death safety (design §2 probe 2 regression): kill -9 holder → contender acquires', async () => {
    // Spawned scripts: the holder takes the kernel lock and parks; the
    // contender probes LOCK_EX|LOCK_NB and reports the outcome via exit code.
    const lockPath = join(dir, 'death.flock');
    const holderScript = join(dir, 'holder.ts');
    const contenderScript = join(dir, 'contender.ts');
    writeFileSync(
      holderScript,
      [
        `import { tryLockExclusive, unlockExclusive } from ${JSON.stringify(join(import.meta.dir, '../../scripts/helpers/flock.ts'))};`,
        `import { writeFileSync } from 'node:fs';`,
        `const fd = tryLockExclusive(${JSON.stringify(lockPath)});`,
        'if (fd === null) process.exit(2);',
        `writeFileSync(${JSON.stringify(join(dir, 'held.marker'))}, 'held');`,
        '// park until killed — the lock is kernel-held for the whole window',
        'setTimeout(() => {}, 30000);',
      ].join('\n'),
      'utf-8',
    );
    writeFileSync(
      contenderScript,
      [
        `import { tryLockExclusive, unlockExclusive } from ${JSON.stringify(join(import.meta.dir, '../../scripts/helpers/flock.ts'))};`,
        `import { writeFileSync } from 'node:fs';`,
        `const fd = tryLockExclusive(${JSON.stringify(lockPath)});`,
        'if (fd === null) process.exit(1); // EWOULDBLOCK — held',
        `writeFileSync(${JSON.stringify(join(dir, 'acquired.marker'))}, 'acquired');`,
        'unlockExclusive(fd);',
        'process.exit(0);',
      ].join('\n'),
      'utf-8',
    );
    const holder = Bun.spawn(['bun', 'run', holderScript], { stdout: 'pipe', stderr: 'pipe' });
    // Wait until the holder actually holds (marker written after flock rc=0).
    const deadline = Date.now() + 10000;
    while (!existsSync(join(dir, 'held.marker'))) {
      if (Date.now() > deadline) throw new Error('holder never took the lock');
      await Bun.sleep(20);
    }
    // Contender while held → blocked (exit 1).
    const blocked = Bun.spawnSync(['bun', 'run', contenderScript]);
    expect(blocked.exitCode).toBe(1);
    expect(existsSync(join(dir, 'acquired.marker'))).toBe(false);
    // Death while holding: kernel auto-releases.
    holder.kill(9);
    await holder.exited;
    const after = Bun.spawnSync(['bun', 'run', contenderScript]);
    expect(after.exitCode).toBe(0);
    expect(existsSync(join(dir, 'acquired.marker'))).toBe(true);
  }, 30000);
});

describe('lock-mode resolution (TICKET_LOCK_MODE)', () => {
  test('explicit flock / mkdir are honored; invalid values throw', () => {
    process.env.TICKET_LOCK_MODE = 'flock';
    resetTicketLockModeForTest();
    expect(resolveTicketLockMode()).toBe('flock');
    process.env.TICKET_LOCK_MODE = 'mkdir';
    resetTicketLockModeForTest();
    expect(resolveTicketLockMode()).toBe('mkdir');
    process.env.TICKET_LOCK_MODE = 'bogus';
    resetTicketLockModeForTest();
    expect(() => resolveTicketLockMode()).toThrow(/invalid TICKET_LOCK_MODE/);
  });

  test('auto resolves per platform: flock where the FFI loads, mkdir where it does not (Windows)', () => {
    process.env.TICKET_LOCK_MODE = 'auto';
    resetTicketLockModeForTest();
    expect(resolveTicketLockMode()).toBe(FLOCK_OK ? 'flock' : 'mkdir');
  });
});

describe('backoff schedule (design §3-E, loose bounds)', () => {
  test('attempt 0 sits in [10,20]ms at base 20; ceiling pins at [100,200]ms', () => {
    delete process.env.TICKET_LOCK_POLL_MS;
    for (let i = 0; i < 40; i++) {
      const d0 = ticketLockBackoffMs(0);
      expect(d0).toBeGreaterThanOrEqual(10);
      expect(d0).toBeLessThanOrEqual(20);
    }
    for (let i = 0; i < 40; i++) {
      const deep = ticketLockBackoffMs(10);
      expect(deep).toBeGreaterThanOrEqual(100); // ceiling 200 * 0.5
      expect(deep).toBeLessThanOrEqual(200); // ceiling 200 * 1.0
    }
    // attempt 3: min(160, 200) * [0.5, 1] = [80, 160]
    for (let i = 0; i < 40; i++) {
      const d3 = ticketLockBackoffMs(3);
      expect(d3).toBeGreaterThanOrEqual(80);
      expect(d3).toBeLessThanOrEqual(160);
    }
  });

  test('TICKET_LOCK_POLL_MS env override shifts the base (name kept per design)', () => {
    process.env.TICKET_LOCK_POLL_MS = '100';
    for (let i = 0; i < 20; i++) {
      const d = ticketLockBackoffMs(0);
      expect(d).toBeGreaterThanOrEqual(50);
      expect(d).toBeLessThanOrEqual(100);
    }
    delete process.env.TICKET_LOCK_POLL_MS;
  });
});

describe.skipIf(!FLOCK_OK)('store-level flock mode (mutual exclusion + owner file + observability)', () => {
  test('withTicketLock in flock mode: nested acquisition fails closed with the PINNED error text; owner file lifecycle', async () => {
    const root = dir;
    mkdirSync(join(root, 'tickets'), { recursive: true });
    process.env.TICKET_LOCK_MODE = 'flock';
    resetTicketLockModeForTest();
    createTicket(join(root, 'tickets'), { kind: 'service', service: 'audit', priority: 'normal' });
    // The flock FILE persists after release (state lives in the kernel); no
    // mkdir lock dir and no leftover owner file after a clean release.
    expect(existsSync(join(root, 'tickets', '.ticket-lock.flock'))).toBe(true);
    expect(existsSync(join(root, 'tickets', '.ticket-lock'))).toBe(false);
    expect(existsSync(join(root, 'tickets', '.ticket-lock.owner'))).toBe(false);

    const prevTimeout = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_TIMEOUT_MS = '60';
    try {
      withTicketLock(join(root, 'tickets'), 'outer-holder', () => {
        // Nested acquisition (NOT re-entrant): the inner open-file-description
        // blocks on the outer's kernel lock — fail-closed at the deadline.
        expect(() => withTicketLock(join(root, 'tickets'), 'inner-holder', () => 'never')).toThrow(
          /could not acquire the ticket lock/,
        );
        expect(existsSync(join(root, 'tickets', '.ticket-lock.owner'))).toBe(true);
        const owner = JSON.parse(readFileSync(join(root, 'tickets', '.ticket-lock.owner'), 'utf-8')) as {
          holder?: string;
          mode?: string;
        };
        expect(owner.holder).toBe('outer-holder');
        expect(owner.mode).toBe('flock');
        return 'ok';
      });
    } finally {
      if (prevTimeout === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prevTimeout;
    }
    expect(existsSync(join(root, 'tickets', '.ticket-lock.owner'))).toBe(false);
  });

  test('inspectTicketLocks: free default, held flock report, free + stale owner after crashed holder', () => {
    // Empty store → synthesized free report.
    const empty = inspectTicketLocks(join(dir, 'no-such-store'));
    expect(empty).toHaveLength(1);
    expect(empty[0].kind).toBe('free');
    expect(empty[0].held).toBe(false);
    expect(empty[0].stale).toBe(false);

    const store = join(dir, 'store-a');
    mkdirSync(store, { recursive: true });
    // Unheld flock object + stale owner file = free + stale (crashed holder).
    writeFileSync(join(store, '.ticket-lock.flock'), '', 'utf-8');
    writeFileSync(
      join(store, '.ticket-lock.owner'),
      JSON.stringify({ pid: 999999, token: 'dead', holder: 'crashed-process', at: '2026-11-29T00:00:00+09:00', mode: 'flock' }),
      'utf-8',
    );
    const staleReport = inspectTicketLocks(store);
    expect(staleReport).toHaveLength(1);
    expect(staleReport[0].kind).toBe('free');
    expect(staleReport[0].held).toBe(false);
    expect(staleReport[0].stale).toBe(true);
    expect(staleReport[0].holder).toBe('crashed-process');
    expect(staleReport[0].mode).toBe('flock');

    // Held: an out-of-process holder is simulated by taking the kernel lock on
    // a separate open file description and keeping it while inspecting.
    const fd = tryLockExclusive(join(store, '.ticket-lock.flock'));
    expect(fd).not.toBeNull();
    rmSync(join(store, '.ticket-lock.owner'), { force: true });
    writeFileSync(
      join(store, '.ticket-lock.owner'),
      JSON.stringify({ pid: process.pid, token: 'live', holder: 'simulated-holder', mode: 'flock' }),
      'utf-8',
    );
    const heldReport = inspectTicketLocks(store);
    expect(heldReport).toHaveLength(1);
    expect(heldReport[0].kind).toBe('flock');
    expect(heldReport[0].held).toBe(true);
    expect(heldReport[0].stale).toBe(false);
    expect(heldReport[0].holder).toBe('simulated-holder');
    unlockExclusive(fd as number);
  });

  test('doctor Locks section: subprocess output shape', async () => {
    const root = dir;
    mkdirSync(join(root, 'tickets'), { recursive: true });
    mkdirSync(join(root, 'tickets', 'governance'), { recursive: true });
    mkdirSync(join(root, 'memory'), { recursive: true });
    const out = Bun.spawnSync(['bun', 'run', join(import.meta.dir, '../../scripts/ticket.ts'), 'doctor'], {
      cwd: root,
      env: { ...process.env, TICKET_WORKSPACE_ROOT: root, TICKET_LOCK_MODE: 'flock' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdout = new TextDecoder().decode(out.stdout);
    expect(out.exitCode).toBe(0);
    expect(stdout).toMatch(/Locks \(mode=flock\):/);
    // Both stores report — free (no lock objects yet).
    expect(stdout).toContain(`${join(root, 'tickets')}: free`);
    expect(stdout).toContain(`${join(root, 'tickets', 'governance')}: free`);
  });
});

describe('async pair lock parity (design §3-B)', () => {
  test.skipIf(!FLOCK_OK)('concurrent async acquisitions serialize: no critical-section overlap, all complete', async () => {
    const store = join(dir, 'store-async');
    mkdirSync(store, { recursive: true });
    const sections: Array<{ start: number; end: number; id: number }> = [];
    const run = (id: number) =>
      withTicketPairLockAsync(store, `async-${id}`, async () => {
        const start = Date.now();
        await Bun.sleep(60); // hold the pair lock across an await — the exact MCP shape
        sections.push({ start, end: Date.now(), id });
        return id;
      });
    const results = await Promise.all([run(1), run(2), run(3)]);
    expect(results.sort()).toEqual([1, 2, 3]);
    expect(sections).toHaveLength(3);
    // Mutual exclusion: no two critical sections overlap.
    const sorted = [...sections].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
    }
    // And they actually serialized (each waited for the previous one).
    expect(sorted[1].start).toBeGreaterThanOrEqual(sorted[0].end);
    expect(sorted[2].start).toBeGreaterThanOrEqual(sorted[1].end);
  });

  test('async lock fails closed under a held mkdir lock in mkdir mode (parity of the fallback)', () => {
    process.env.TICKET_LOCK_MODE = 'mkdir';
    resetTicketLockModeForTest();
    const store = join(dir, 'store-mkdir-async');
    mkdirSync(join(store, '.ticket-lock'), { recursive: true });
    writeFileSync(
      join(store, '.ticket-lock', 'owner'),
      JSON.stringify({ pid: 999999, token: 'other', holder: 'test-simulation' }),
      'utf-8',
    );
    const prevTimeout = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_TIMEOUT_MS = '60';
    try {
      expect(withTicketPairLockAsync(store, 'async-contender', () => 'never')).rejects.toThrow(
        /could not acquire the ticket lock/,
      );
    } finally {
      if (prevTimeout === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prevTimeout;
    }
  });
});
