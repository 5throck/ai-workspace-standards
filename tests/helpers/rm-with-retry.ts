// @version 1.0.0
// Windows CI teardown hardening (T-20261129-026): rmSync of Temp fixture dirs
// can fail transiently with EBUSY (AV/indexer/search holding an open handle).
// A bare teardown rm then throws, poisoning the NEXT test via its own timeout
// (main run 46225506990: the EBUSY in memory-union-verify.test.ts teardown
// surfaced as an MP-T4 15000ms timeout). This wrapper retries the open-handle
// error class with a short exponential backoff and, if the handle persists,
// escalates to BEST-EFFORT: console.warn naming the leftover path and return
// without throwing — OS temp cleanup reclaims the dir eventually. Non-transient
// error codes are rethrown: only the open-handle class is swallowed, so genuine
// bugs still surface. The rm implementation and sleep are injectable seams for
// the unit pin (tests/unit/rm-with-retry.test.ts); defaults are node:fs rmSync
// and Bun.sleepSync (sync-safe in test teardown). POSIX behavior is
// byte-identical to bare rmSync (the transient class essentially never fires).
import { rmSync } from 'node:fs';

/** Windows open-handle error class a short retry can clear: EBUSY is the
 * AV/indexer shared-handle code from the ticket evidence; EPERM is its
 * delete-pending / readonly-attribute sibling (libuv maps both to "the rm
 * lost a race with another handle holder"). Everything else is rethrown. */
const TRANSIENT_RM_CODES = new Set(['EBUSY', 'EPERM']);

export interface RmWithRetryOptions {
  /** Extra attempts after the first failure (default 2 → 3 total attempts). */
  retries?: number;
  /** Base backoff in ms, doubled per retry: 50, 100 (default). */
  backoffMs?: number;
  /** Injectable sleep seam (the unit pin passes a no-op). */
  sleep?: (ms: number) => void;
  /** Injectable rm seam (the unit pin injects EBUSY throwers). */
  rm?: typeof rmSync;
}

/** rmSync(target, { recursive: true, force: true }) with EBUSY-class retry
 * (short exponential backoff) and best-effort escalation: on persistent
 * open-handle errors, warns naming the leftover path instead of throwing. */
export function rmWithRetry(target: string, options: RmWithRetryOptions = {}): void {
  const retries = options.retries ?? 2;
  const backoffMs = options.backoffMs ?? 50;
  const sleep = options.sleep ?? ((ms: number) => Bun.sleepSync(ms));
  const rm = options.rm ?? rmSync;
  for (let attempt = 0; ; attempt++) {
    try {
      rm(target, { recursive: true, force: true });
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code ?? '';
      if (!TRANSIENT_RM_CODES.has(code)) throw err; // genuine bug — surface it
      if (attempt >= retries) {
        // Escalate best-effort: never poison the next test over a Temp dir.
        console.warn(
          `[rm-with-retry] ${code} on ${target} after ${attempt + 1} attempts — ` +
          'leaving it in place (OS temp cleanup will reclaim it)',
        );
        return;
      }
      sleep(backoffMs * 2 ** attempt);
    }
  }
}
