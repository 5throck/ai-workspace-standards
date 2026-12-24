// Self-registration throttle (review L1; T-20261208-006 class 1). The client
// identity comes from lib/client-identity.ts: Cloudflare's `CF-Connecting-IP`
// when the deployment declares it as the trusted edge and the request carries
// the edge-injected secret, otherwise one shared `untrusted-direct` bucket.
// X-Forwarded-For is never consulted. The map is
// bounded: expired entries are swept and, past the cap, the oldest entry is
// evicted.

import { clientIdentityKey } from "./client-identity.ts";

export const REGISTER_WINDOW_MS = 15 * 60_000;
export const REGISTER_MAX = 5;
export const REGISTER_MAX_TRACKED_ADDRESSES = 5_000;
export const SHARED_BUCKET = "untrusted-direct";

export type AttemptMap = Map<string, number[]>;

export function trustedClientAddress(request: Request): string {
  return clientIdentityKey(request);
}

/** Record an attempt; returns false when the address is over the limit. */
export function allowRegisterAttempt(
  attempts: AttemptMap,
  address: string,
  now: number,
  opts: { windowMs?: number; max?: number; maxTracked?: number } = {},
): boolean {
  const windowMs = opts.windowMs ?? REGISTER_WINDOW_MS;
  const max = opts.max ?? REGISTER_MAX;
  const maxTracked = opts.maxTracked ?? REGISTER_MAX_TRACKED_ADDRESSES;
  if (attempts.size >= maxTracked) {
    for (const [key, times] of attempts) {
      if (times.every((t) => now - t >= windowMs)) attempts.delete(key);
    }
    // Still full after the sweep: evict the oldest insertion (Map keeps insertion order).
    while (attempts.size >= maxTracked) {
      const oldest = attempts.keys().next().value;
      if (oldest === undefined) break;
      attempts.delete(oldest);
    }
  }
  const recent = (attempts.get(address) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    attempts.delete(address);
    attempts.set(address, recent); // re-insert so active offenders are evicted last
    return false;
  }
  recent.push(now);
  attempts.delete(address);
  attempts.set(address, recent);
  return true;
}
