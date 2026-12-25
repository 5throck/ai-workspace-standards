// In-memory per-user sliding-window throttle for POST /api/agents/query
// (design 2026-12-21-agents-full-domain-workspace-design §3, G3). Modelled on
// lib/register-rate-limit.ts: bounded map, expired entries swept, oldest entry
// evicted past the cap. Resets on process restart (single-instance deployment).
export const AGENT_QUERY_WINDOW_MS = 5 * 60_000;
export const AGENT_QUERY_MAX = 20;
export const AGENT_QUERY_DAILY_MAX = 200;
export const AGENT_QUERY_MAX_TRACKED_USERS = 5_000;

interface Bucket {
  recent: number[];
  dayKey: string;
  dayCount: number;
}

const buckets = new Map<string, Bucket>();

export interface AgentRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkAgentQueryRateLimit(
  userId: string,
  nowMs: number = Date.now(),
  opts: {
    windowMs?: number;
    max?: number;
    dailyMax?: number;
    maxTracked?: number;
  } = {},
): AgentRateLimitResult {
  const windowMs = opts.windowMs ?? AGENT_QUERY_WINDOW_MS;
  const max = opts.max ?? AGENT_QUERY_MAX;
  const dailyMax = opts.dailyMax ?? AGENT_QUERY_DAILY_MAX;
  const maxTracked = opts.maxTracked ?? AGENT_QUERY_MAX_TRACKED_USERS;
  if (buckets.size >= maxTracked) {
    for (const [key, bucket] of buckets) {
      const staleRecent = bucket.recent.every((t) => nowMs - t >= windowMs);
      const staleDay = bucket.dayKey !== new Date(nowMs).toISOString().slice(0, 10);
      if (staleRecent && staleDay) buckets.delete(key);
    }
    while (buckets.size >= maxTracked) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  const existing = buckets.get(userId) ?? { recent: [], dayKey, dayCount: 0 };
  const recent = existing.recent.filter((t) => nowMs - t < windowMs);
  const dayCount = existing.dayKey === dayKey ? existing.dayCount : 0;
  if (recent.length >= max) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    buckets.set(userId, { recent, dayKey, dayCount });
    return { allowed: false, retryAfterSeconds };
  }
  if (dayCount >= dailyMax) {
    const nextDay = Date.parse(`${dayKey}T00:00:00.000Z`) + 86_400_000;
    const retryAfterSeconds = Math.max(1, Math.ceil((nextDay - nowMs) / 1000));
    buckets.set(userId, { recent, dayKey, dayCount });
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(nowMs);
  buckets.set(userId, { recent, dayKey, dayCount: dayCount + 1 });
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Test hook: clear all throttle buckets. */
export function resetAgentQueryRateLimit(): void {
  buckets.clear();
}
