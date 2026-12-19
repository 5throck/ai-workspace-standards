// Atlas view scopes (2026-12-19 co-workspace UI design, Stage 1 exit check):
// "A delayed response from Team A cannot paint Team B." Two primitives:
//
//   createViewScope()   — monotonically increasing generation IDs keyed by view. A fetch
//                         started under generation N may render only while N is current.
//   createPollManager() — one timer per poll key (tenant id), never two: the double-select
//                         race that duplicated provisioning polls in the legacy app cannot
//                         recur here.
//
// Pure and injectable (timers via setInterval/clearInterval params) — unit-tested by
// tests/unit/co-workspace-ui-shell.test.ts.

/** View-generation guard. begin(key) returns the generation to check renders against. */
export function createViewScope() {
  const gens = new Map();
  return {
    /** Start a new generation for this view key; older renders for the key become stale. */
    begin(key) {
      const next = (gens.get(key) ?? 0) + 1;
      gens.set(key, next);
      return next;
    },
    /** May a result captured under `gen` still paint view `key`? */
    isCurrent(key, gen) {
      return gens.get(key) === gen;
    },
    /** Invalidate everything (sign-out, entitlement loss, principal switch). */
    invalidateAll() {
      gens.clear();
    },
  };
}

/** Single-timer-per-key poll manager. start(key, fn, intervalMs) replaces any poll under
 * the same key; stop(key) cancels; stopAll() clears every poll (sign-out). */
export function createPollManager({ setIntervalImpl = setInterval, clearIntervalImpl = clearInterval } = {}) {
  const timers = new Map();
  return {
    start(key, fn, intervalMs) {
      this.stop(key);
      const timer = setIntervalImpl(fn, intervalMs);
      timers.set(key, timer);
      return timer;
    },
    stop(key) {
      const t = timers.get(key);
      if (t !== undefined) {
        clearIntervalImpl(t);
        timers.delete(key);
        return true;
      }
      return false;
    },
    stopAll() {
      for (const t of timers.values()) clearIntervalImpl(t);
      timers.clear();
    },
    /** Test/telemetry seam: which keys currently have live polls. */
    activeKeys() {
      return [...timers.keys()];
    },
  };
}

/**
 * Abort registry: registers an AbortController under a key and aborts the previous one —
 * obsolete reads stop as soon as a newer read for the same view starts (design: "Abort
 * obsolete reads with AbortController and guard async results with view-generation IDs").
 */
export function createAbortRegistry() {
  const controllers = new Map();
  return {
    acquire(key) {
      this.abort(key);
      const ctl = new AbortController();
      controllers.set(key, ctl);
      return ctl;
    },
    abort(key) {
      const prev = controllers.get(key);
      if (prev) {
        try {
          prev.abort();
        } catch {
          /* already aborted */
        }
        controllers.delete(key);
      }
    },
    abortAll() {
      for (const key of [...controllers.keys()]) this.abort(key);
    },
  };
}
