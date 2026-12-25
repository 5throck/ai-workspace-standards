// Login failed-attempt throttle (design 2026-11-11-admin-security-and-board-fixes
// §6, item SR3-min). The throttle key now comes from lib/client-identity.ts: the
// Cloudflare-authored `CF-Connecting-IP` when the deployment declares Cloudflare
// as the trusted edge (`CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare`) AND the
// request carries the edge-injected `X-Co-Newbiz-Edge` matching
// `CO_NEWBIZ_EDGE_SECRET`, otherwise a shared `untrusted-direct` bucket.
// X-Forwarded-For is NO LONGER used as a key —
// on a direct connection it is caller-controlled, so two spoofed values could
// mint fresh buckets; fail-closed to one bucket closes that bypass.
// Deployment precondition (loopback-bound origin behind the Cloudflare tunnel):
// docs/runbooks/deployment.md §8.
//
// Accepted-for-now (design §6 / DEC-20261111-02 follow-up): the map is
// in-memory and resets on server restart — a restart clears an offender's
// window. The durable-store swap is the §13 follow-up ADR item, to land for
// the login and register throttles together.
//
// The map is bounded: expired entries are swept and, past the cap, the oldest
// entry is evicted (same discipline as allowRegisterAttempt).

import { clientIdentityKey } from "./client-identity.ts";

export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_MAX_TRACKED_ADDRESSES = 5_000;
/** Shared bucket for requests with no usable trusted identity. */
export const LOGIN_DIRECT_BUCKET = "untrusted-direct";

const failedLoginsByAddress = new Map<string, number[]>();

/**
 * The trusted per-caller throttle key (lib/client-identity.ts). Never derived
 * from a caller-supplied forwarding header.
 */
export function trustedLoginAddress(request: Request): string {
  return clientIdentityKey(request);
}

/** Sweep/evict so the map can never grow past LOGIN_MAX_TRACKED_ADDRESSES. */
function boundMap(now: number): void {
  if (failedLoginsByAddress.size < LOGIN_MAX_TRACKED_ADDRESSES) return;
  for (const [key, times] of failedLoginsByAddress) {
    if (times.every((t) => now - t >= LOGIN_WINDOW_MS)) failedLoginsByAddress.delete(key);
  }
  // Still full after the sweep: evict the oldest insertion (Map keeps insertion order).
  while (failedLoginsByAddress.size >= LOGIN_MAX_TRACKED_ADDRESSES) {
    const oldest = failedLoginsByAddress.keys().next().value;
    if (oldest === undefined) break;
    failedLoginsByAddress.delete(oldest);
  }
}

/** True when `address` already has LOGIN_MAX_FAILURES failures inside the window. */
export function loginThrottled(address: string, now: number = Date.now()): boolean {
  const recent = (failedLoginsByAddress.get(address) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  if (recent.length > 0) {
    failedLoginsByAddress.set(address, recent);
  }
  return recent.length >= LOGIN_MAX_FAILURES;
}

/** Record one failed login for `address` (called after a non-throttled failure). */
export function recordLoginFailure(address: string, now: number = Date.now()): void {
  boundMap(now);
  const recent = (failedLoginsByAddress.get(address) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  recent.push(now);
  failedLoginsByAddress.delete(address);
  failedLoginsByAddress.set(address, recent); // re-insert so active offenders are evicted last
}
