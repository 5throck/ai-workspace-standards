// @version 1.0.0
// tests/unit/ticket-restore-file.test.ts — T-20261129-021, spec
// docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-C: the
// sanctioned LOCKED byte-identical restore (restoreTicketFile). Covers: pair
// lock exclusivity (a concurrent holder of either store's lock blocks the
// restore — the before-the-fact replacement for the bump guard's
// after-the-fact defense), byte identity by construction, the live-target
// exists-refusal, the id-pattern path-escape guard, and the schema-validate
// WARN-not-refuse contract for historical bytes.
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createTicket,
  restoreTicketFile,
  resetTicketLockModeForTest,
  withTicketPairLock,
} from '../../scripts/helpers/ticket-store.ts';
import { flockAvailable } from '../../scripts/helpers/flock.ts';

let root: string;
let serviceDir: string;
let governanceDir: string;
const prevMode = process.env.TICKET_LOCK_MODE;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ticket-restore-file-'));
  serviceDir = join(root, 'tickets');
  governanceDir = join(root, 'tickets', 'governance');
  mkdirSync(serviceDir, { recursive: true });
  mkdirSync(governanceDir, { recursive: true });
  // Windows has no flock(2) (design divergence row): the restore contract is
  // mode-independent, so run flock where the kernel primitive exists and the
  // documented mkdir fallback where it does not — identical assertions.
  process.env.TICKET_LOCK_MODE = flockAvailable() ? 'flock' : 'mkdir';
  resetTicketLockModeForTest();
});

afterEach(() => {
  if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
  else process.env.TICKET_LOCK_MODE = prevMode;
  resetTicketLockModeForTest();
  rmSync(root, { recursive: true, force: true });
});

describe('restoreTicketFile (T-20261129-021 §3-C)', () => {
  test('happy path: byte-identical copy materializes and returns the parsed ticket', () => {
    const source = join(root, 'staging', 'T-20261129-501.yaml');
    mkdirSync(join(root, 'staging'), { recursive: true });
    const bytes = [
      'schemaVersion: 1',
      'id: T-20261129-501',
      'kind: manual',
      'title: restored repair ticket',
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
    writeFileSync(source, bytes, 'utf-8');
    const t = restoreTicketFile(governanceDir, source);
    expect(t.id).toBe('T-20261129-501');
    const restored = join(governanceDir, 'T-20261129-501.yaml');
    expect(existsSync(restored)).toBe(true);
    // BYTE IDENTITY: the content is copied, never re-dumped.
    expect(readFileSync(restored, 'utf-8')).toBe(bytes);
    // No temp residue.
    expect(existsSync(`${restored}.tmp-`)).toBe(false);
  });

  test('U- ids restore into the store they are pointed at (id grammar accepted)', () => {
    const source = join(root, 'U-20261129-502.yaml');
    const bytes = [
      'schemaVersion: 1',
      'id: U-20261129-502',
      'kind: manual',
      'title: restored upstream ticket',
      'priority: normal',
      'status: backlog',
      'attempts: 0',
      "created_at: '2026-11-29T00:00:00+09:00'",
      'upstream:',
      '  project: co-test',
      '  request_sha256: abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
      'history:',
      "  - at: '2026-11-29T00:00:00+09:00'",
      '    from: null',
      '    to: backlog',
      'result: null',
      'error: null',
      '',
    ].join('\n');
    writeFileSync(source, bytes, 'utf-8');
    const t = restoreTicketFile(serviceDir, source);
    expect(t.id).toBe('U-20261129-502');
    expect(readFileSync(join(serviceDir, 'U-20261129-502.yaml'), 'utf-8')).toBe(bytes);
  });

  test('path-escape guard: a basename outside the ticket id grammar is refused', () => {
    const evil = join(root, '..', 'etc-passwd.yaml');
    writeFileSync(join(root, 'etc-passwd.yaml'), 'id: X-1\n', 'utf-8');
    expect(() => restoreTicketFile(governanceDir, evil)).toThrow(/path-escape guard/);
    expect(existsSync(join(governanceDir, 'etc-passwd.yaml'))).toBe(false);
    // A valid-looking name with the wrong shape (no .yaml / short seq) too.
    const short = join(root, 'T-20261129-5.yaml');
    writeFileSync(short, 'x\n', 'utf-8');
    expect(() => restoreTicketFile(governanceDir, short)).toThrow(/path-escape guard/);
  });

  test('exists-refusal: a live target refuses the restore (restoreTicket error text)', () => {
    const live = createTicket(governanceDir, { kind: 'manual', title: 'already live', priority: 'normal' });
    const source = join(root, `${live.id}.yaml`);
    writeFileSync(source, 'schemaVersion: 1\nid: wrong\n', 'utf-8');
    expect(() => restoreTicketFile(governanceDir, source)).toThrow(/a live ticket .* already exists — nothing to restore/);
    // The live file was NOT overwritten.
    expect(readFileSync(join(governanceDir, `${live.id}.yaml`), 'utf-8')).toContain('already live');
  });

  test('schema-validate is WARN-not-refuse: historical bytes predating a schema bump restore fine', () => {
    const source = join(root, 'T-20261129-503.yaml');
    // No history array, no status — fails validateTicket against the CURRENT schema.
    const legacyBytes = 'schemaVersion: 1\nid: T-20261129-503\nkind: manual\ntitle: legacy shape\npriority: normal\n';
    writeFileSync(source, legacyBytes, 'utf-8');
    const t = restoreTicketFile(governanceDir, source);
    expect(t.id).toBe('T-20261129-503');
    // The unvalidatable copy is STILL materialized verbatim.
    expect(readFileSync(join(governanceDir, 'T-20261129-503.yaml'), 'utf-8')).toBe(legacyBytes);
  });

  test('pair-lock exclusivity: a holder of the governance lock blocks the restore (fail closed)', () => {
    const source = join(root, 'T-20261129-504.yaml');
    writeFileSync(source, 'schemaVersion: 1\nid: T-20261129-504\nkind: manual\ntitle: x\npriority: normal\n', 'utf-8');
    // Simulate an active pair-lock holder by holding the governance single lock
    // (the pair lock takes service THEN governance — a governance holder blocks
    // the pair's second acquisition regardless of mode; the canonical order is
    // what makes this airtight).
    mkdirSync(join(governanceDir, '.ticket-lock'), { recursive: true });
    writeFileSync(
      join(governanceDir, '.ticket-lock', 'owner'),
      JSON.stringify({ pid: 999999, token: 'other', holder: 'test-simulation' }),
      'utf-8',
    );
    const prevMode = process.env.TICKET_LOCK_MODE;
    const prevTimeout = process.env.TICKET_LOCK_TIMEOUT_MS;
    process.env.TICKET_LOCK_MODE = 'mkdir'; // the simulation object is a mkdir lock
    process.env.TICKET_LOCK_TIMEOUT_MS = '60';
    resetTicketLockModeForTest();
    try {
      expect(() => restoreTicketFile(governanceDir, source)).toThrow(/could not acquire the ticket lock/);
      expect(existsSync(join(governanceDir, 'T-20261129-504.yaml'))).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.TICKET_LOCK_MODE;
      else process.env.TICKET_LOCK_MODE = prevMode;
      if (prevTimeout === undefined) delete process.env.TICKET_LOCK_TIMEOUT_MS;
      else process.env.TICKET_LOCK_TIMEOUT_MS = prevTimeout;
      resetTicketLockModeForTest();
    }
  });
});
