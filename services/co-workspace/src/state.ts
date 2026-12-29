/** Gateway state: configuration, registries, and rate limiters. */

import { mkdirSync } from "node:fs";
import { GatewayConfig, loadConfig, loadTurnOverrides } from "./config";
import { TenantRegistry } from "./registry-db";
import { TurnStore } from "./tenant-files";
import { UserStore } from "./users";
import { AuditLog, RateLimiter } from "./hardening";
import { parseKeyring, resolveKeyringText, type ParsedKeyring } from "./variable-ring";
import { VariableStore } from "./variable-store";
import { AttachmentStore } from "./attachment-store";
import { join } from "node:path";
import { BrokerLimitsClient } from "./broker-limits";
import type { ScrubSnapshot } from "./variable-scrub";
import { loadManagedProviderKey } from "./variable-migrations";

/** A server-issued turn run (design §"Concurrent creation and stream ownership"): bound to
 * the tenant and the submitting principal; terminal outcomes retained briefly so repeated
 * Stop reports the same result. */
export interface RunRecoveryState {
  eligible: true;
  /** First transport loss (ms epoch). A fixed grace deadline is derived from it — never extended. */
  transportLostAtMs?: number;
  graceDeadlineMs?: number;
  cancelReason?: "deadline" | "revoked" | "stop";
  /** Stored turn UUID whose row this run durably recorded inside the per-team chat lock.
   * The recovery view publishes an answer ONLY when this matches run.turnId — the
   * in-memory mapping is never trusted before persistence completes. */
  persistedTurnId?: string;
}

export interface RunRecord {
  runId: string;
  tenantId: string;
  principal: string;
  state: "queued" | "running" | "completed" | "failed" | "cancelled";
  cancelRequested: boolean;
  createdAt: string;
  finishedAtMs?: number;
  /** Browser reconnect (2026-12-28 design): the existing server-generated stored turn UUID
   * this run is associated with (only set for eligible native browser runs). */
  turnId?: string;
  /** Present ONLY for eligible native browser runs; in-memory, pruned with the run record. */
  recovery?: RunRecoveryState;
  /** Server-owned grace/guard timers (in-memory only; cleared on every terminal path). */
  graceTimer?: ReturnType<typeof setTimeout>;
  guardTimer?: ReturnType<typeof setInterval>;
}

/** In-memory operational outcome counts for browser reconnect (no prompts/answers/file data). */
export interface RecoveryStats {
  eligibleRuns: number;
  transportLosses: number;
  graceCancelled: number;
  graceRevoked: number;
  reads: {
    queuedOrRunning: number;
    completed: number;
    completedUnavailable: number;
    failed: number;
    cancelled: number;
    rejected: number;
  };
}

export interface GatewayState {
  /** Turn-runtime overlay result (null = no overlay file). */
  turnOverrides: { applied: string[]; warnings: string[] } | null;
  cfg: GatewayConfig;
  registry: TenantRegistry;
  turns: TurnStore;
  users: UserStore;
  audit: AuditLog;
  /** Encrypted environment-variable store (design 2026-12-19 §2); always open for lifecycle
   * purges, writes/reads gated by CO_WORKSPACE_VARIABLES at the route layer. */
  variables: VariableStore;
  /** Broker policy-limits client/cache (design 2026-12-19 §3 item 11); per gateway state. */
  brokerLimits: BrokerLimitsClient;
  /** Chat attachment staging store (design 2026-12-20); boot cleanup clears stale uploads. */
  attachments: AttachmentStore;
  loginLimiter: RateLimiter;
  signupLimiter: RateLimiter;
  sessionLimiter: RateLimiter;
  /** Per-principal request controls for the variables API (design 2026-12-19 §5). */
  variablesWriteLimiter: RateLimiter;
  variablesImportLimiter: RateLimiter;
  variablesStopTurnsLimiter: RateLimiter;
  /** Transcript-purge request control (design §5): 3 calls per principal per 10 minutes. */
  variablesTranscriptPurgeLimiter: RateLimiter;
  provisioning: Map<string, Promise<void>>;
  chatLocks: Map<string, Promise<unknown>>;
  /**
   * Per-team chat lock bookkeeping (design §5 "Held, defined"): `runChat` increments in the
   * same synchronous step that chains the turn onto the team's lock and decrements when it
   * settles (success, failure or early return). Zero/absent means no turn is queued or
   * running; the transcript purge refuses while it is above 0.
   */
  chatPending: Map<string, number>;
  /** In-memory-only turn literal snapshots for transcript scrub retry (never persisted). */
  scrubSnapshots: Map<string, ScrubSnapshot>;
  /** QA-07: live child processes per tenant, killable via POST /tenants/:id/cancel. */
  activeProcs: Map<string, { kill: (code?: number) => void }>;
  /** Run-specific kill ownership: tenantId → runId of the child currently registered in
   * activeProcs (empty string = legacy registration with no run handle). A run-scoped
   * cancel/recovery must never kill a child owned by a different run. */
  activeProcRuns: Map<string, string>;
  /** Run-scoped handles (Stage 2 stream-ownership contract): runId → record. */
  runs: Map<string, RunRecord>;
  /** Browser reconnect operational outcome counts (in-memory; no content). */
  recoveryStats: RecoveryStats;
  /** Test-only timing override for the reconnect grace/guard timers (production default 30s/5s). */
  recoveryTiming?: { graceMs?: number; guardMs?: number };
  /** Shared-create idempotency records (Stage 2 concurrent-creation contract):
   * key `${principal}|${op}|${idempotency-key}` → stored response. */
  idempotency: Map<string, { principal: string; op: string; payloadKey: string; status: number; body: unknown; atMs: number }>;
}

export function createState(cfg: GatewayConfig = loadConfig()): GatewayState {
  mkdirSync(cfg.dataDir, { recursive: true });
  // Turn-runtime hot-swap (spec 2026-10-04-turn-runtime-hotswap-design): the operator's
  // persisted overlay (data/turn-config.json) overrides env at boot — loud on invalid.
  const turnOverrides = loadTurnOverrides(cfg, cfg.dataDir);
  const audit = new AuditLog(cfg.dataDir);
  const registry = new TenantRegistry(cfg.dataDir);
  // Variable store boot initialization: load the ring (if configured/readable), initialize
  // meta/KCV rows, record boot audits. Boot refusal itself stays in validateBootRequirements.
  const ringSource = resolveKeyringText({
    filePath: cfg.variablesKeyringFile,
    envValue: cfg.variablesKeyring,
  });
  let ring: ParsedKeyring | null = null;
  let ringError: string | null = null;
  if (ringSource.ok) {
    if (ringSource.usedEnvFallback && ringSource.warning) console.warn(ringSource.warning);
    try {
      ring = parseKeyring(ringSource.text);
    } catch (err) {
      ringError = err instanceof Error ? err.message : "invalid keyring";
    }
  }
  const variables = new VariableStore({
    dataDir: cfg.dataDir,
    audit,
    ring,
    ringError,
    ringSource: ringSource.ok ? ringSource.source : null,
    variablesMode: cfg.variablesMode,
    isolation: cfg.isolation,
    processAck: cfg.variablesProcessAck,
  });
  const state: GatewayState = {
    turnOverrides,
    cfg,
    turns: new TurnStore(cfg.dataDir),
    users: new UserStore(cfg.dataDir, cfg.sessionTtlMs, cfg.sessionIdleMs),
    audit,
    variables,
    brokerLimits: new BrokerLimitsClient(),
    attachments: new AttachmentStore(join(cfg.dataDir, "attachments")),
    loginLimiter: new RateLimiter(10, 15 * 60 * 1000),
    signupLimiter: new RateLimiter(5, 3600 * 1000),
    sessionLimiter: new RateLimiter(10, 3600 * 1000),
    variablesWriteLimiter: new RateLimiter(30, 60_000),
    variablesImportLimiter: new RateLimiter(5, 60_000),
    variablesStopTurnsLimiter: new RateLimiter(10, 60_000),
    variablesTranscriptPurgeLimiter: new RateLimiter(3, 10 * 60_000),
    registry,
    provisioning: new Map(),
    chatLocks: new Map(),
    chatPending: new Map(),
    scrubSnapshots: new Map(),
    activeProcs: new Map(),
    activeProcRuns: new Map(),
    runs: new Map(),
    recoveryStats: {
      eligibleRuns: 0,
      transportLosses: 0,
      graceCancelled: 0,
      graceRevoked: 0,
      reads: { queuedOrRunning: 0, completed: 0, completedUnavailable: 0, failed: 0, cancelled: 0, rejected: 0 },
    },
    idempotency: new Map(),
  };
  // Design §8: once the turn-config provider key has been migrated, boot applies the
  // managed platform secret to the live config (same precedence the overlay key had).
  loadManagedProviderKey(state);
  return state;
}
