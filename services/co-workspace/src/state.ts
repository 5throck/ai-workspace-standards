/** Gateway state: configuration, registries, and rate limiters. */

import { mkdirSync } from "node:fs";
import { GatewayConfig, loadConfig, loadTurnOverrides } from "./config";
import { TenantRegistry } from "./registry-db";
import { TurnStore } from "./tenant-files";
import { UserStore } from "./users";
import { AuditLog, RateLimiter } from "./hardening";
import { parseKeyring, resolveKeyringText, type ParsedKeyring } from "./variable-ring";
import { VariableStore } from "./variable-store";

/** A server-issued turn run (design §"Concurrent creation and stream ownership"): bound to
 * the tenant and the submitting principal; terminal outcomes retained briefly so repeated
 * Stop reports the same result. */
export interface RunRecord {
  runId: string;
  tenantId: string;
  principal: string;
  state: "queued" | "running" | "completed" | "failed" | "cancelled";
  cancelRequested: boolean;
  createdAt: string;
  finishedAtMs?: number;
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
  loginLimiter: RateLimiter;
  signupLimiter: RateLimiter;
  sessionLimiter: RateLimiter;
  /** Per-principal request controls for the variables API (design 2026-12-19 §5). */
  variablesWriteLimiter: RateLimiter;
  variablesImportLimiter: RateLimiter;
  variablesStopTurnsLimiter: RateLimiter;
  provisioning: Map<string, Promise<void>>;
  chatLocks: Map<string, Promise<unknown>>;
  /** QA-07: live child processes per tenant, killable via POST /tenants/:id/cancel. */
  activeProcs: Map<string, { kill: (code?: number) => void }>;
  /** Run-scoped handles (Stage 2 stream-ownership contract): runId → record. */
  runs: Map<string, RunRecord>;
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
  return {
    turnOverrides,
    cfg,
    turns: new TurnStore(cfg.dataDir),
    users: new UserStore(cfg.dataDir, cfg.sessionTtlMs, cfg.sessionIdleMs),
    audit,
    variables,
    loginLimiter: new RateLimiter(10, 15 * 60 * 1000),
    signupLimiter: new RateLimiter(5, 3600 * 1000),
    sessionLimiter: new RateLimiter(10, 3600 * 1000),
    variablesWriteLimiter: new RateLimiter(30, 60_000),
    variablesImportLimiter: new RateLimiter(5, 60_000),
    variablesStopTurnsLimiter: new RateLimiter(10, 60_000),
    registry,
    provisioning: new Map(),
    chatLocks: new Map(),
    activeProcs: new Map(),
    runs: new Map(),
    idempotency: new Map(),
  };
}
