// @version 1.0.0
/**
 * Process-local registry of market-sizing analysis runs currently executing in
 * this process.
 *
 * A dev-server / process restart leaves the registry empty, which is the signal
 * the rerun route uses to recover a row abandoned mid-pipeline immediately
 * (after a tiny race grace) instead of waiting for a 10–30 minute stale timeout.
 *
 * The registry is process-local by design: runs hosted by another process
 * (e.g. the serial queue worker spawned by watch:run) are not registered here,
 * so time-based recovery in `market-sizing-pipeline.ts` remains the fallback
 * for them.
 *
 * Backed by a `globalThis` Symbol.for slot so separate Turbopack route module
 * copies (or duplicated module instances) share the same Set.
 */

const ACTIVE_RUNS_KEY = Symbol.for("co-newbiz.market-sizing-active-runs");

function activeRuns(): Set<string> {
  const g = globalThis as unknown as Record<symbol, Set<string> | undefined>;
  let set = g[ACTIVE_RUNS_KEY];
  if (!set) {
    set = new Set<string>();
    g[ACTIVE_RUNS_KEY] = set;
  }
  return set;
}

export function markActiveRun(analysisId: string): void {
  activeRuns().add(analysisId);
}

export function unmarkActiveRun(analysisId: string): void {
  activeRuns().delete(analysisId);
}

export function isActiveRun(analysisId: string): boolean {
  return activeRuns().has(analysisId);
}

export function clearActiveRunsForTests(): void {
  activeRuns().clear();
}
