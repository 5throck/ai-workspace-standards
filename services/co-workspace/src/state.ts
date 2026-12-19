/** Gateway state: configuration, registries, and rate limiters. */

import { mkdirSync } from "node:fs";
import { GatewayConfig, loadConfig, loadTurnOverrides } from "./config";
import { TenantRegistry } from "./registry-db";
import { TurnStore } from "./tenant-files";
import { UserStore } from "./users";
import { AuditLog, RateLimiter } from "./hardening";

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
  loginLimiter: RateLimiter;
  signupLimiter: RateLimiter;
  sessionLimiter: RateLimiter;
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
  return {
    turnOverrides,
    cfg,
    turns: new TurnStore(cfg.dataDir),
    users: new UserStore(cfg.dataDir, cfg.sessionTtlMs, cfg.sessionIdleMs),
    audit: new AuditLog(cfg.dataDir),
    loginLimiter: new RateLimiter(10, 15 * 60 * 1000),
    signupLimiter: new RateLimiter(5, 3600 * 1000),
    sessionLimiter: new RateLimiter(10, 3600 * 1000),
    registry: new TenantRegistry(cfg.dataDir),
    provisioning: new Map(),
    chatLocks: new Map(),
    activeProcs: new Map(),
    runs: new Map(),
    idempotency: new Map(),
  };
}
