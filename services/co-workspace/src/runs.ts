/**
 * Server-issued run registry (2026-12-19 UI design §"Concurrent creation and stream
 * ownership"): every queued/running turn gets a run ID bound to its tenant and the
 * submitting principal, so a targeted Stop can authorize the EXACT run — cancelling a
 * queued item (before any process exists) is distinct from terminating an active one —
 * and a repeated Stop reports the same terminal outcome.
 *
 * In-memory only (like chatLocks/activeProcs): a gateway restart loses live run handles,
 * which fail closed — an old run ID returns 404 (unknown), never a guess. Terminal
 * records are retained briefly (RUN_HISTORY_MS) for repeated-Stop idempotency and then
 * pruned opportunistically. The legacy tenant-wide `/tenants/:id/cancel` stays unchanged.
 */

import type { GatewayState, RunRecord } from "./state";
import { genId } from "./util";

export type RunOutcome = "completed" | "failed" | "cancelled";

/** Terminal run records stay readable for this long so repeated Stop is idempotent. */
export const RUN_HISTORY_MS = 15 * 60 * 1000;
const MAX_PENDING_RUNS = 500;

export function isTerminal(state: RunRecord["state"]): boolean {
  return state === "completed" || state === "failed" || state === "cancelled";
}

function pruneRuns(state: GatewayState, now = Date.now()): void {
  for (const [id, run] of state.runs) {
    if (isTerminal(run.state) && run.finishedAtMs && now - run.finishedAtMs > RUN_HISTORY_MS) state.runs.delete(id);
  }
  // Hard cap for hostile creation loops: drop the oldest terminal records first.
  if (state.runs.size > MAX_PENDING_RUNS) {
    const terminal = [...state.runs.values()].filter((r) => isTerminal(r.state)).sort((a, b) => (a.finishedAtMs ?? 0) - (b.finishedAtMs ?? 0));
    for (const r of terminal.slice(0, state.runs.size - MAX_PENDING_RUNS)) state.runs.delete(r.runId);
  }
}

/** Issue a run ID at chat dispatch: queued, bound to tenant + submitting principal. */
export function beginRun(state: GatewayState, tenantId: string, principal: string): RunRecord {
  pruneRuns(state);
  const run: RunRecord = {
    runId: genId("run"),
    tenantId,
    principal,
    state: "queued",
    cancelRequested: false,
    createdAt: new Date().toISOString(),
  };
  state.runs.set(run.runId, run);
  return run;
}

/** The queued run reached execution (its lock is held, the turn may spawn). */
export function markRunRunning(state: GatewayState, runId: string): void {
  const run = state.runs.get(runId);
  if (!run || isTerminal(run.state)) return;
  run.state = "running";
}

export function isRunCancelRequested(state: GatewayState, runId: string | undefined): boolean {
  return Boolean(runId && state.runs.get(runId)?.cancelRequested);
}

/** Record the terminal outcome. A cancel request wins over the process exit code (a
 * killed turn that settles with a non-zero exit is reported "cancelled"). */
export function finishRun(state: GatewayState, runId: string | undefined, outcome: RunOutcome): void {
  if (!runId) return;
  const run = state.runs.get(runId);
  if (!run || isTerminal(run.state)) return;
  run.state = run.cancelRequested ? "cancelled" : outcome;
  run.finishedAtMs = Date.now();
}

/** A dispatch that never reached runChat (pre-stream rejection, quota 429, scope cancel)
 * settles its queued record so a later Stop reads a terminal outcome. */
export function finishQueuedRun(state: GatewayState, runId: string | undefined, outcome: RunOutcome): void {
  const run = runId ? state.runs.get(runId) : undefined;
  if (run && run.state === "queued") finishRun(state, runId, outcome);
}

/** Outcome shape used by the cancel route and the response `x-run-id` headers. */
export function runOutcomeView(run: RunRecord): { runId: string; state: RunRecord["state"] } {
  return { runId: run.runId, state: run.state };
}
