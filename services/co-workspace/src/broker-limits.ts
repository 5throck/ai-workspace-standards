/**
 * Gateway client for the broker's internal policy-limits route (design 2026-12-19
 * co-workspace environment variables §3 item 11). A gateway-only recreate can pair a new
 * gateway with an older broker, so every injecting Docker turn requires a fresh matching
 * answer from `GET /coworkspace/limits`. The cache is per gateway state/process and is
 * refreshed at boot and whenever it is older than 60 seconds.
 *
 * A stale cached answer never authorizes an injecting turn: when refresh fails or the
 * reported caps/policy version differ from the local constants, the turn is refused with
 * a typed `503 broker_policy_mismatch`.
 */

import { HttpError } from "./http";
import {
  BROKER_POLICY_VERSION,
  MAX_CREATE_BODY_BYTES,
  MAX_ENV_TOTAL_CHARS,
} from "./docker-broker-policy";

export const BROKER_LIMITS_TTL_MS = 60_000;
export const BROKER_LIMITS_PATH = "/coworkspace/limits";

export interface BrokerLimits {
  policyVersion: number;
  maxCreateBodyBytes: number;
  maxEnvTotalChars: number;
}

export interface BrokerLimitsClientOptions {
  /** Injectable clock (ms since epoch). */
  now?: () => number;
  /** Injectable fetch for tests and callers; defaults to the global fetch. */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Injectable env source (DOCKER_HOST + CO_WORKSPACE_BROKER_TOKEN). */
  env?: () => Record<string, string | undefined>;
  ttlMs?: number;
  timeoutMs?: number;
}

export type BrokerLimitsFetchResult =
  | { ok: true; limits: BrokerLimits }
  | { ok: false; reason: string };

function parseBrokerLimits(value: unknown): BrokerLimits | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (o.ok !== true) return null;
  if (
    typeof o.policyVersion !== "number" ||
    typeof o.maxCreateBodyBytes !== "number" ||
    typeof o.maxEnvTotalChars !== "number"
  ) {
    return null;
  }
  return {
    policyVersion: o.policyVersion,
    maxCreateBodyBytes: o.maxCreateBodyBytes,
    maxEnvTotalChars: o.maxEnvTotalChars,
  };
}

function parseBrokerHost(
  dockerHost: string | undefined,
): { host: string; port: number } | null {
  const m = (dockerHost ?? "").match(/^tcp:\/\/([^/:]+)(?::(\d+))?$/);
  if (!m) return null;
  return { host: m[1]!, port: m[2] ? Number(m[2]) : 2375 };
}

export class BrokerLimitsClient {
  private readonly now: () => number;
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly env: () => Record<string, string | undefined>;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private cache: { limits: BrokerLimits; at: number } | null = null;

  constructor(opts: BrokerLimitsClientOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => fetch(url, init));
    this.env = opts.env ?? (() => process.env);
    this.ttlMs = opts.ttlMs ?? BROKER_LIMITS_TTL_MS;
    this.timeoutMs = opts.timeoutMs ?? 5_000;
  }

  /** Read the route once from the broker (same DOCKER_HOST parsing/token as volume mode). */
  async fetchLimits(): Promise<BrokerLimitsFetchResult> {
    const env = this.env();
    const addr = parseBrokerHost(env.DOCKER_HOST);
    if (!addr) {
      return { ok: false, reason: "DOCKER_HOST=tcp://<broker>:<port> is required" };
    }
    const token = env.CO_WORKSPACE_BROKER_TOKEN;
    let res: Response;
    try {
      res = await this.fetchImpl(`http://${addr.host}:${addr.port}${BROKER_LIMITS_PATH}`, {
        method: "GET",
        headers: {
          ...(token ? { "x-co-workspace-token": token } : {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "fetch failed";
      return { ok: false, reason: `broker limits unreachable: ${message.slice(0, 200)}` };
    }
    if (res.status !== 200) {
      return { ok: false, reason: `broker limits status ${res.status}` };
    }
    let parsed: unknown;
    try {
      parsed = await res.json();
    } catch {
      return { ok: false, reason: "broker limits answer is not JSON" };
    }
    const limits = parseBrokerLimits(parsed);
    if (!limits) return { ok: false, reason: "broker limits answer has an unexpected shape" };
    return { ok: true, limits };
  }

  /** Human-readable mismatch, or null when the reported caps match this gateway's policy. */
  mismatchReason(limits: BrokerLimits): string | null {
    if (limits.policyVersion !== BROKER_POLICY_VERSION) {
      return `broker policy version ${limits.policyVersion} != gateway ${BROKER_POLICY_VERSION}`;
    }
    if (limits.maxCreateBodyBytes !== MAX_CREATE_BODY_BYTES) {
      return `broker maxCreateBodyBytes ${limits.maxCreateBodyBytes} != gateway ${MAX_CREATE_BODY_BYTES}`;
    }
    if (limits.maxEnvTotalChars !== MAX_ENV_TOTAL_CHARS) {
      return `broker maxEnvTotalChars ${limits.maxEnvTotalChars} != gateway ${MAX_ENV_TOTAL_CHARS}`;
    }
    return null;
  }

  /** Boot read: stores a valid-shape answer (even a mismatched one); never throws. */
  async refresh(): Promise<BrokerLimitsFetchResult> {
    const result = await this.fetchLimits();
    if (result.ok) this.cache = { limits: result.limits, at: this.now() };
    return result;
  }

  /** Returns the cached answer only while fresh (age <= 60s); stale never authorizes. */
  private freshCached(): BrokerLimits | null {
    if (!this.cache) return null;
    const age = this.now() - this.cache.at;
    if (age < 0 || age > this.ttlMs) return null;
    return this.cache.limits;
  }

  /**
   * Fresh matching answer required for an injecting Docker turn. Refreshes when the cache
   * is missing/stale; a fresh cached mismatch is refetched once before refusing (a broker
   * roll may have swapped the cached older answer). A failed refresh or a persistent
   * cap/version mismatch throws `503 broker_policy_mismatch`. Stale cached answers are
   * never trusted.
   */
  async requireFreshMatching(): Promise<BrokerLimits> {
    let limits = this.freshCached();
    const fromCache = limits !== null;
    if (!limits) {
      const fresh = await this.refresh();
      if (!fresh.ok) {
        throw new HttpError(503, `broker policy mismatch: ${fresh.reason}`, "broker_policy_mismatch");
      }
      limits = fresh.limits;
    }
    let mismatch = this.mismatchReason(limits);
    if (mismatch && fromCache) {
      const fresh = await this.refresh();
      if (!fresh.ok) {
        throw new HttpError(503, `broker policy mismatch: ${fresh.reason}`, "broker_policy_mismatch");
      }
      limits = fresh.limits;
      mismatch = this.mismatchReason(limits);
    }
    if (mismatch) {
      throw new HttpError(503, `broker policy mismatch: ${mismatch}`, "broker_policy_mismatch");
    }
    return limits;
  }

  /** True when a cached answer exists and is within the TTL (tests/diagnostics). */
  hasFreshCache(): boolean {
    return this.freshCached() !== null;
  }
}

/**
 * Boot-time read for Docker + inject mode (best effort; a failure only logs a warning —
 * injecting turns retry and refuse if still unavailable/mismatched).
 */
export async function primeBrokerLimits(state: {
  cfg: { isolation: string; variablesMode: string };
  brokerLimits: BrokerLimitsClient;
  log?: (line: string) => void;
}): Promise<void> {
  if (state.cfg.isolation !== "docker" || state.cfg.variablesMode !== "inject") return;
  const log = state.log ?? ((line: string) => console.warn(line));
  const result = await state.brokerLimits.refresh();
  if (!result.ok) {
    log(`[co-workspace] broker limits boot read failed: ${result.reason}`);
    return;
  }
  const mismatch = state.brokerLimits.mismatchReason(result.limits);
  if (mismatch) log(`[co-workspace] broker limits boot read mismatch: ${mismatch}`);
}
