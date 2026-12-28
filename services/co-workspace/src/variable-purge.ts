/**
 * Admin transcript purge (design 2026-12-19 co-workspace environment variables §5, §10
 * stage 4).
 *
 * Destroys a scrub-sealed team's runtime session stores and clears its scrub markers:
 *  - precondition: the team holds a sealed `variable_scrub_pending` marker;
 *  - never waits for a turn: `state.chatPending` (queued/running turns) or
 *    `state.activeProcs` refuses with `409 turn_active`;
 *  - lock handoff is one synchronous step: read the counter, increment it and set the
 *    purge's own pending promise as the team's `state.chatLocks` tail;
 *  - intent audit `variables.transcript_purge` runs before clearing `conversationId` and
 *    before any deletion;
 *  - only the exact design §3 item 10 paths are removed; every other file stays untouched;
 *  - completion clears every marker (unseals) and audits `variables.transcript_purge.done`;
 *  - a deletion failure stops immediately, keeps the markers/seal, audits
 *    `variables.transcript_purge.failed` with the deleted count, and is retryable.
 *
 * Volume mode is refused (`409 secrets_require_scrub_access`) until the broker gains a
 * path-limited scrub/purge operation.
 */

import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { GatewayState } from "./state";
import type { TenantRecord } from "./tenant";
import {
  RUNTIME_PURGE_PATHS,
  clearScrubSnapshotsForTenant,
  resolveTenantRuntimeHomes,
} from "./variable-scrub";
import { HttpError } from "./http";

export interface TranscriptPurgeResult {
  tenantId: string;
  deleted: number;
  files: number;
  runtimes: string[];
  clearedMarkers: number;
}

/** Deletion failure after k paths: carries the count for the route JSON body. */
export class TranscriptPurgeError extends HttpError {
  constructor(
    message: string,
    readonly deleted: number,
  ) {
    super(500, message, "transcript_purge_failed");
  }
}

export interface TranscriptPurgeHookInfo {
  tenantId: string;
  runtime: string;
  path: string;
  index: number;
  total: number;
}

export interface TranscriptPurgeTestHooks {
  beforeDelete?: (info: TranscriptPurgeHookInfo) => void | Promise<void>;
  afterDelete?: (info: TranscriptPurgeHookInfo) => void | Promise<void>;
  /** Optional replacement deletion hook (tests may simulate fs failures). */
  removePath?: (info: TranscriptPurgeHookInfo) => void | Promise<void>;
}

let purgeTestHooks: TranscriptPurgeTestHooks | null = null;

/** Test-only hook setter for deterministic failure injection. */
export function setTranscriptPurgeTestHooks(hooks: TranscriptPurgeTestHooks | null): void {
  purgeTestHooks = hooks;
}
export const setPurgeTestHooks = setTranscriptPurgeTestHooks;

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function failureReason(err: unknown): string {
  const raw =
    err && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";
  if (/^[A-Za-z0-9_.-]{1,48}$/.test(raw)) return raw.toLowerCase();
  return "delete_failed";
}

interface PurgeTarget {
  runtime: string;
  path: string;
}

/**
 * Purge a scrub-sealed tenant's runtime session stores. All precondition checks and the
 * lock handoff are synchronous before any await; work then runs while holding the tail.
 */
export async function purgeTenantTranscripts(
  state: GatewayState,
  recOrTenantId: TenantRecord | string,
  actor: string,
): Promise<TranscriptPurgeResult> {
  const rawId = typeof recOrTenantId === "string" ? recOrTenantId : recOrTenantId.tenantId;
  const rec =
    typeof recOrTenantId === "string"
      ? state.registry.get(recOrTenantId)
      : (state.registry.get(recOrTenantId.tenantId) ?? recOrTenantId);
  if (!rec) throw new HttpError(404, `tenant ${rawId} not found`);
  const tenantId = rec.tenantId;

  // ── synchronous precondition + lock handoff (no await before the tail is set) ──
  const sealedMarkers = state.variables
    .listScrubPending()
    .filter((m) => m.tenantId === tenantId && m.sealedAt !== null);
  if (sealedMarkers.length === 0) {
    throw new HttpError(409, "team is not scrub-sealed", "not_scrub_sealed");
  }
  if (state.cfg.dataVolume) {
    throw new HttpError(
      409,
      "transcript purge requires scrub access in volume mode",
      "secrets_require_scrub_access",
    );
  }
  if ((state.chatPending.get(tenantId) ?? 0) > 0 || state.activeProcs.has(tenantId)) {
    throw new HttpError(409, "a turn is active or queued for this team", "turn_active");
  }
  const prev = (state.chatLocks.get(tenantId) ?? Promise.resolve()).catch(() => undefined);
  let releaseLock!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const purgeTail = prev.then(() => gate);
  state.chatPending.set(tenantId, (state.chatPending.get(tenantId) ?? 0) + 1);
  state.chatLocks.set(tenantId, purgeTail);

  try {
    // Let any request that arrives during the purge observe the held lock/counter and
    // chain behind the tail (the lock handoff above was already a single sync step).
    await new Promise<void>((resolve) => setImmediate(resolve));
    // Existing runtime homes the purge touches, in stable order (hermes, claude, codex).
    const homes = resolveTenantRuntimeHomes(rec);
    const runtimes = homes.map((h) => h.runtime);
    const targets: PurgeTarget[] = [];
    for (const home of homes) {
      const paths = RUNTIME_PURGE_PATHS[home.runtime] ?? [];
      for (const rel of paths) {
        const full = join(home.home, rel);
        if (pathExists(full)) targets.push({ runtime: home.runtime, path: full });
      }
    }

    // Intent audit first: if this throws, nothing was cleared or deleted.
    state.audit.record(
      actor,
      "variables.transcript_purge",
      `team:${tenantId}`,
      `tenant=${tenantId} runtime=${runtimes.join(",")} files=${targets.length}`,
    );

    // Slice 2 (ADR 0119): clear saved questions AND answer text in ONE transaction while
    // the lock is held — AFTER the intent audit (an audit failure leaves all rows intact
    // and the seal holds for an idempotent retry) and BEFORE the first deletion / seal
    // clear. Counters, attribution, usage and audit records survive; empty purged
    // answers render as absent in the transcript view.
    state.turns.purgeConversationText(tenantId);

    // Clear resume state after intent audit and before the first deletion.
    if (typeof recOrTenantId !== "string" && recOrTenantId.conversationId !== undefined) {
      delete recOrTenantId.conversationId;
    }
    if (rec.conversationId !== undefined || typeof recOrTenantId !== "string") {
      delete rec.conversationId;
      state.registry.upsert(rec);
    }

    let deleted = 0;
    try {
      for (let index = 0; index < targets.length; index++) {
        const target = targets[index]!;
        const info: TranscriptPurgeHookInfo = {
          tenantId,
          runtime: target.runtime,
          path: target.path,
          index,
          total: targets.length,
        };
        const hooks = purgeTestHooks;
        if (hooks?.beforeDelete) await hooks.beforeDelete(info);
        if (hooks?.removePath) await hooks.removePath(info);
        else rmSync(target.path, { recursive: true, force: true });
        deleted += 1;
        if (hooks?.afterDelete) await hooks.afterDelete(info);
      }
    } catch (err) {
      const reason = failureReason(err);
      state.audit.record(
        actor,
        "variables.transcript_purge.failed",
        `team:${tenantId}`,
        `tenant=${tenantId} deleted=${deleted} reason=${reason}`,
      );
      throw new TranscriptPurgeError(
        `transcript purge failed after deleting ${deleted} path(s)`,
        deleted,
      );
    }

    // Every deletion succeeded: clear all markers (unseal) and in-memory snapshots.
    const clearedMarkers = state.variables.clearScrubPendingForTenant(tenantId);
    clearScrubSnapshotsForTenant(state.scrubSnapshots, tenantId);
    state.audit.record(
      actor,
      "variables.transcript_purge.done",
      `team:${tenantId}`,
      `tenant=${tenantId} deleted=${deleted}`,
    );
    return {
      tenantId,
      deleted,
      files: targets.length,
      runtimes,
      clearedMarkers,
    };
  } finally {
    const pending = state.chatPending.get(tenantId);
    if (pending !== undefined) {
      const next = Math.max(0, pending - 1);
      if (next === 0) state.chatPending.delete(tenantId);
      else state.chatPending.set(tenantId, next);
    }
    if (state.chatLocks.get(tenantId) === purgeTail) state.chatLocks.delete(tenantId);
    releaseLock();
  }
}
