// @version 1.0.0
// tests/unit/ticket-id-allocation-guard.test.ts — T-20261129-016: the id
// allocator must never mint (or overwrite) an existing id, and the allocation
// scan's subject (BOTH live stores — one namespace since v1.4.1/v1.16.0) must
// be covered by the mutual exclusion. The 2026-11-29 03:28/03:33 incident: two
// sequential manual creates both minted T-20261129-014 (the second overwrote
// the first). Within one tree the linkSync EEXIST retry makes an overwrite
// impossible for store-mediated writers, so the fixes target the two remaining
// gap classes: (a) the historical per-target-directory lock let a service
// create (tickets/.ticket-lock) and a governance create
// (tickets/governance/.ticket-lock) race one namespace under DIFFERENT locks —
// now create takes the pair lock (service + governance, canonical order); (b) a
// candidate whose file existsSync at write time is bumped past, never written
// (closes the TOCTOU window against non-linkSync writers: restore, repair,
// out-of-band copies — and case-collision files on case-insensitive volumes).
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTicket, resetTicketLockModeForTest } from '../../scripts/helpers/ticket-store.ts';

let root: string;
let serviceDir: string;
let governanceDir: string;

// Mirrors scripts/helpers/kst-time.ts (the store's id-prefix source). Offset is
// applied arithmetically so the result never depends on the machine TZ.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
function kstDate(): string {
  return new Date(Date.now() + KST_OFFSET_MS).toISOString().slice(0, 10);
}
const prefix = `T-${kstDate().replace(/-/g, '')}`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ticket-id-guard-'));
  serviceDir = join(root, 'tickets');
  governanceDir = join(root, 'tickets', 'governance');
  mkdirSync(serviceDir, { recursive: true });
  mkdirSync(governanceDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('createTicket id allocation guard (T-20261129-016)', () => {
  // v1.19.0 test adaptation (spec 2026-11-29-ticket-lock-semaphore-v2-design.md
  // §3-A backward-compat ruling, DEC-20261129-005 default ②): the pair-lock
  // fail-closed test below SIMULATES the mkdir lock (hand-built
  // governanceDir/.ticket-lock + owner file) — under flock-primary that object
  // does not block (flock and mkdir are different mechanisms). Setup-only:
  // force the documented fallback mode for this describe; assertions are
  // unchanged.
  const prevMode = process.env.TICKET_LOCK_MODE;
  beforeEach(() => {
    process.env.TICKET_LOCK_MODE = 'mkdir';
    resetTicketLockModeForTest();
  });
  afterEach(() => {
    if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
    else process.env.TICKET_LOCK_MODE = prevMode;
    resetTicketLockModeForTest();
  });
  // The dispatch's named repro: whatever else happens, a second sequential
  // create must mint max+1 — it must never re-mint the first create's id
  // (the scan-missed-existing-file class).
  test('create twice: the second id is the first + 1', () => {
    const first = createTicket(governanceDir, { kind: 'manual', title: 'first ticket', priority: 'normal' });
    const second = createTicket(governanceDir, { kind: 'manual', title: 'second ticket', priority: 'normal' });
    expect(first.id).toBe(`${prefix}-001`);
    expect(second.id).toBe(`${prefix}-002`);
    expect(existsSync(join(governanceDir, `${first.id}.yaml`))).toBe(true);
    expect(existsSync(join(governanceDir, `${second.id}.yaml`))).toBe(true);
  });

  test('cross-store creates share one namespace: service then governance is +1', () => {
    const service = createTicket(serviceDir, { kind: 'service', service: 'audit', priority: 'normal' });
    const manual = createTicket(governanceDir, { kind: 'manual', title: 'governance ticket', priority: 'normal' });
    expect(service.id).toBe(`${prefix}-001`);
    expect(manual.id).toBe(`${prefix}-002`);
  });

  // The lock-scope fix: a create into EITHER store now waits on BOTH store
  // locks. A governance-only holder (the old code's blind spot — a service
  // create took only tickets/.ticket-lock and never noticed) must block the
  // service create. Discriminator: under the old per-directory lock this
  // create succeeded while the governance lock was held.
  test('pair lock: a governance-only holder blocks a service create (fail closed)', () => {
    mkdirSync(join(governanceDir, '.ticket-lock'), { recursive: true });
    writeFileSync(
      join(governanceDir, '.ticket-lock', 'owner'),
      JSON.stringify({ pid: 999999, token: 'other', holder: 'test-simulation' }),
      'utf-8',
    );
    const prev = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_TIMEOUT_MS = '60';
    try {
      expect(() => createTicket(serviceDir, { kind: 'service', service: 'audit', priority: 'normal' })).toThrow(
        /could not acquire the ticket lock/,
      );
    } finally {
      if (prev === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prev;
    }
  });

  // The candidate existence guard: a same-seq file the SCAN cannot see (an
  // uppercase-.YAML sibling — nextSeqGuess's endsWith('.yaml') filter misses
  // it) must not be overwritten on a case-insensitive volume, where the
  // candidate path existsSync-true and linkSync would fail EEXIST. On a
  // case-sensitive volume the two names are distinct files, so minting the
  // candidate is correct there. The probe keeps the assertion honest on both.
  test('a scan-invisible case-collision file is bumped on case-insensitive volumes', () => {
    // Probe case sensitivity: a path that differs only by case existsSync-true
    // exactly when the volume folds case.
    writeFileSync(join(root, 'caseprobe'), 'x', 'utf-8');
    const caseInsensitive = existsSync(join(root, 'CASEPROBE'));
    writeFileSync(join(governanceDir, `${prefix}-001.YAML`), 'oddball sibling\n', 'utf-8');
    const t = createTicket(governanceDir, { kind: 'manual', title: 'after oddball', priority: 'normal' });
    if (caseInsensitive) {
      // Guard (and the EEXIST backstop) bumped past the invisible sibling.
      expect(t.id).toBe(`${prefix}-002`);
    } else {
      // Distinct file names on a case-sensitive volume — minting -001 is correct.
      expect(t.id).toBe(`${prefix}-001`);
      expect(existsSync(join(governanceDir, `${prefix}-001.YAML`))).toBe(true);
    }
  });
});
