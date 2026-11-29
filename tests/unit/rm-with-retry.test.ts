// Unit pin for the EBUSY-resilient teardown helper (T-20261129-026).
// Seams are injected — no real filesystem, no sleeps, no git (outside the
// fixture-git census). Pins the three contract arms:
//   1. a transient EBUSY clears within the retry budget (3 attempts, backoff
//      sequence 50→100, no warn);
//   2. persistent EBUSY escalates BEST-EFFORT: returns without throwing and
//      warns naming the leftover path (the teardown contract — a Temp dir
//      left behind must never poison the next test);
//   3. non-transient codes rethrow (the wrapper must not swallow real bugs).
import { describe, expect, test } from 'bun:test';
import { rmWithRetry } from '../helpers/rm-with-retry.ts';
import type { RmWithRetryOptions } from '../helpers/rm-with-retry.ts';

function captureWarn(): { warns: string[]; restore: () => void } {
  const warns: string[] = [];
  const orig = console.warn;
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '));
  };
  return { warns, restore: () => { console.warn = orig; } };
}

/** Scripted rm double: throws `errFactory(i)` for call i (0-based) until the
 * script runs out, then succeeds. Returns the call log. */
function scriptedRm(errors: string[]): { rm: RmWithRetryOptions['rm']; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    rm: (p: string) => {
      calls.push(p);
      const code = errors.shift();
      if (code) throw Object.assign(new Error(`simulated ${code}`), { code });
    },
  };
}

describe('rmWithRetry (teardown EBUSY hardening, T-20261129-026)', () => {
  test('retries through transient EBUSY until the rm succeeds', () => {
    const { rm, calls } = scriptedRm(['EBUSY', 'EBUSY']);
    const sleeps: number[] = [];
    const { warns, restore } = captureWarn();
    try {
      expect(() =>
        rmWithRetry('/tmp/leftover', { rm, sleep: (ms) => sleeps.push(ms) }),
      ).not.toThrow();
    } finally {
      restore();
    }
    expect(calls).toHaveLength(3); // first try + 2 retries (default retries=2)
    expect(sleeps).toEqual([50, 100]); // 50ms base doubled per retry
    expect(warns).toEqual([]); // recovered — no escalation warn
  });

  test('persistent EBUSY escalates best-effort: no throw, warn names the leftover', () => {
    const { rm, calls } = scriptedRm(['EBUSY', 'EBUSY', 'EBUSY', 'EBUSY']);
    const sleeps: number[] = [];
    const { warns, restore } = captureWarn();
    try {
      expect(() =>
        rmWithRetry('/tmp/memory-union-verify-test-leftover', {
          rm,
          sleep: (ms) => sleeps.push(ms),
        }),
      ).not.toThrow(); // THE contract arm: teardown never throws EBUSY upward
    } finally {
      restore();
    }
    expect(calls).toHaveLength(3); // budget exhausted, then escalation
    expect(sleeps).toEqual([50, 100]);
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain('EBUSY');
    expect(warns[0]).toContain('/tmp/memory-union-verify-test-leftover');
    expect(warns[0]).toContain('leaving it in place');
  });

  test('non-transient error codes rethrow — real bugs are not swallowed', () => {
    const { rm } = scriptedRm(['ENOTEMPTY']);
    expect(() =>
      rmWithRetry('/tmp/some-fixture', { rm, sleep: () => {} }),
    ).toThrow('simulated ENOTEMPTY');
  });
});
