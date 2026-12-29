/**
 * Browser reconnect (docs/designs/2026-12-28-co-workspace-browser-reconnect-design.md).
 *
 * Eligibility is opt-in and default-off: only the authenticated modular browser flow
 * (cookie session + explicit client capability header + CO_WORKSPACE_BROWSER_RECONNECT)
 * keeps its ORIGINAL run alive across a response-transport loss for a fixed grace window.
 * Nothing here stores prompts, answers, attachments, or durable recovery mappings: the
 * in-memory RunRecord carries the association (run → stored turn UUID) and the answer is
 * read from the existing redacted, bounded TurnStore row on demand.
 */

import type { GatewayState, RunRecord } from "./state";
import { clearRunRecoveryTimers, isTerminal, killRunProcess } from "./runs";

/** Fixed grace period after the FIRST transport loss. Reconnect reads never extend it. */
export const RECOVERY_GRACE_MS = 30_000;
/** Live authorization re-check interval during grace (the existing ≤5s stream guard). */
export const RECOVERY_GUARD_MS = 5_000;
/** Existing TurnStore answer bound (turns.final_text is stored.slice(0, 4000)). */
export const RECOVERY_ANSWER_LIMIT = 4000;
/** Explicit client capability header value (modular browser only). */
export const RECOVERY_CAPABILITY = "browser-reconnect";
export const RECOVERY_CAPABILITY_HEADER = "x-co-workspace-capabilities";
/** Successful eligible chat response advertises recovery support with this header. */
export const RECOVERY_RESPONSE_HEADER = "x-co-workspace-reconnect";

export interface RecoveryResponse {
  runId: string;
  state: RunRecord["state"];
  /** Present ONLY for a settled, successful run whose exact stored row is available. */
  answer: string | null;
  /** True when the stored excerpt is at the 4,000-character bound (potentially clipped). */
  truncated: boolean;
  /** True when a completed run has no publishable stored answer (missing/purged/unknown exit). */
  unavailable?: boolean;
}

function timing(state: GatewayState): { graceMs: number; guardMs: number } {
  const t = state.recoveryTiming ?? {};
  return {
    graceMs: typeof t.graceMs === "number" && t.graceMs > 0 ? t.graceMs : RECOVERY_GRACE_MS,
    guardMs: typeof t.guardMs === "number" && t.guardMs > 0 ? t.guardMs : RECOVERY_GUARD_MS,
  };
}

function unrefTimer(t: unknown): void {
  try {
    (t as { unref?: () => void }).unref?.();
  } catch {
    /* non-node timer handle */
  }
}

/** Explicit client capability — accepted only together with the flag and a cookie session. */
export function hasReconnectCapability(req: Request): boolean {
  const raw = req.headers.get(RECOVERY_CAPABILITY_HEADER) ?? "";
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(RECOVERY_CAPABILITY);
}

/** Associate an eligible run with the existing server-generated stored turn UUID. */
export function markRunRecoveryEligible(state: GatewayState, run: RunRecord, turnId: string): void {
  if (!state.cfg.browserReconnect) return;
  run.turnId = turnId;
  run.recovery = { eligible: true };
  state.recoveryStats.eligibleRuns += 1;
}

/** Called by chat.ts ONLY after TurnStore.record durably committed this run's row inside
 * the per-team chat lock. Until then the mapping is not publishable: a terminal run whose
 * row was never committed (seal/deleted tenant/write failure) stays unavailable. */
export function markRecoveryPersisted(state: GatewayState, runId: string | undefined, turnId: string): void {
  if (!runId) return;
  const run = state.runs.get(runId);
  if (!run?.recovery?.eligible) return;
  if (run.turnId !== turnId) return;
  run.recovery.persistedTurnId = turnId;
}

/**
 * Request exact-run cancellation on the SAME paths the Stop route uses: cancelRequested
 * prevents a queued spawn, a running runtime is killed, and cancelRequested wins over a
 * later successful runtime exit (finishRun reports "cancelled").
 */
export function cancelRunFromRecovery(state: GatewayState, run: RunRecord, reason: "deadline" | "revoked", actor = "system"): void {
  if (isTerminal(run.state) || run.cancelRequested) {
    clearRunRecoveryTimers(run);
    return;
  }
  if (run.recovery) run.recovery.cancelReason = reason;
  run.cancelRequested = true;
  clearRunRecoveryTimers(run);
  if (run.state === "running") killRunProcess(state, run); // exact-run ownership only
  if (reason === "deadline") state.recoveryStats.graceCancelled += 1;
  else state.recoveryStats.graceRevoked += 1;
  state.audit.record(actor, reason === "deadline" ? "run.recovery.deadline" : "run.recovery.revoked", run.runId, `tenant=${run.tenantId} reason=${reason}`);
}

/**
 * First transport loss of an eligible run: arm the FIXED grace deadline and the live
 * authorization guard (≤5s). The caller keeps the original run/Runtime alive; this module
 * only owns the server timers. Every terminal path clears the timers (finishRun).
 */
export function armTransportLossRecovery(state: GatewayState, run: RunRecord, guard?: () => boolean): boolean {
  if (!state.cfg.browserReconnect) return false;
  if (!run.recovery?.eligible) return false;
  if (isTerminal(run.state) || run.cancelRequested) return false;
  if (run.recovery.transportLostAtMs !== undefined) return false; // fixed deadline — never extended
  const now = Date.now();
  const { graceMs, guardMs } = timing(state);
  run.recovery.transportLostAtMs = now;
  run.recovery.graceDeadlineMs = now + graceMs;
  state.recoveryStats.transportLosses += 1;
  console.log(`[co-workspace] run recovery: transport lost run=${run.runId} tenant=${run.tenantId} graceMs=${graceMs}`);
  run.graceTimer = setTimeout(() => {
    delete run.graceTimer;
    if (isTerminal(run.state) || run.cancelRequested) return;
    cancelRunFromRecovery(state, run, "deadline");
  }, graceMs);
  unrefTimer(run.graceTimer);
  run.guardTimer = setInterval(() => {
    if (isTerminal(run.state) || run.cancelRequested) {
      clearRunRecoveryTimers(run);
      return;
    }
    let ok = false;
    try {
      ok = typeof guard === "function" ? guard() : false;
    } catch {
      ok = false; // fail closed
    }
    if (!ok) cancelRunFromRecovery(state, run, "revoked");
  }, guardMs);
  unrefTimer(run.guardTimer);
  return true;
}

/**
 * Read-only recovery view for an ALREADY-AUTHORIZED + run-matched request. Never starts
 * work, never extends the grace deadline, never returns prompts or attachments, and
 * publishes the stored bounded answer only after the exact run settled successfully and
 * its matching stored row (tenant + turn UUID + acting principal + exit 0) is available.
 */
export function buildRecoveryView(state: GatewayState, run: RunRecord): RecoveryResponse {
  const reads = state.recoveryStats.reads;
  const outState: RunRecord["state"] = run.cancelRequested ? "cancelled" : run.state;
  if (outState === "queued" || outState === "running") {
    reads.queuedOrRunning += 1;
    return { runId: run.runId, state: outState, answer: null, truncated: false };
  }
  if (outState === "cancelled") {
    reads.cancelled += 1;
    return { runId: run.runId, state: "cancelled", answer: null, truncated: false };
  }
  if (outState === "failed") {
    reads.failed += 1;
    return { runId: run.runId, state: "failed", answer: null, truncated: false };
  }
  // completed: publish ONLY after this exact run durably committed its stored row inside
  // the per-team lock (persistedTurnId gate), and the row itself matches the run (tenant +
  // server turn UUID + acting principal + known successful exit + non-empty excerpt).
  const persisted = Boolean(run.turnId) && run.recovery?.persistedTurnId === run.turnId;
  const row = persisted && run.turnId ? state.turns.findByTurnId(run.tenantId, run.turnId) : null;
  const usable =
    persisted &&
    row !== null &&
    row.actingPrincipal === run.principal &&
    row.turnId === run.turnId &&
    row.exitCode === 0 &&
    typeof row.finalText === "string" &&
    row.finalText.length > 0;
  if (!usable) {
    reads.completedUnavailable += 1;
    return { runId: run.runId, state: "completed", answer: null, truncated: false, unavailable: true };
  }
  reads.completed += 1;
  const answer = row!.finalText;
  return { runId: run.runId, state: "completed", answer, truncated: answer.length >= RECOVERY_ANSWER_LIMIT };
}
