// @version 1.0.0
// Proxy-level public page two-window sliding limiter — FIND-0015 SSR limb
// (design 2026-12-18-web-assessment-residual-remediation-design §3).
//
// Bounds unauthenticated public document/page requests for one trusted client
// identity. Keyed by resolveClientIdentity().key: the edge secret authenticates
// CF-Connecting-IP; without it every caller shares the single
// `untrusted-direct` bucket, so a forged forwarding header cannot mint a fresh
// page bucket.
//
// RSC/prefetch requests cannot be distinguished here: Next's server adapter
// strips FLIGHT_HEADERS (`rsc`, `next-router-prefetch`) and internal `_rsc`
// query params BEFORE proxy invocation. The limiter therefore counts every
// non-API plain GET/HEAD page request and cannot be bypassed by adding
// RSC/prefetch headers. Two windows keep normal App Router navigation usable
// while still closing the FIND-0015 SSR burst:
//   - burst: 120 requests / 10 s (normal navigation/prefetch fan-out ~30
//     requests per page load and wayfinding ~5 req/s fit; a 600-request
//     concurrent burst is capped at 120 in the first 10 s, 480 rejected 429);
//   - sustained: 1200 requests / 60 s.
//
// In-memory, per-process (accepted residual: single container today, a restart
// widens the windows). The map is bounded: past MAX_TRACKED_PAGE_IDENTITIES new
// keys share one overflow bucket, and accepted timestamps are pruned to the
// longest window so memory stays bounded.

import { resolveClientIdentity } from "./client-identity.ts";

export const PUBLIC_PAGE_BURST_WINDOW_MS = 10_000;
export const PUBLIC_PAGE_BURST_MAX_REQUESTS = 120;
export const PUBLIC_PAGE_SUSTAINED_WINDOW_MS = 60_000;
export const PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS = 1200;
// Server-side ops/test overrides for the request-count ceilings. Production
// defaults remain strict (120/10s, 1200/60s); scenario/visual suites raise
// them on their temp servers only. Invalid/non-positive/non-integer values
// fall back to the constants.
export const PUBLIC_PAGE_BURST_MAX_ENV = "CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX";
export const PUBLIC_PAGE_SUSTAINED_MAX_ENV = "CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX";
export const MAX_TRACKED_PAGE_IDENTITIES = 10_000;
export const OVERFLOW_PAGE_KEY = "__overflow__";

const pageHits = new Map<string, number[]>();

function positiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export interface PublicTrafficLimits {
  burstWindowMs?: number;
  burstMax?: number;
  sustainedWindowMs?: number;
  sustainedMax?: number;
  maxKeys?: number;
}

export type PublicTrafficDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * True only for non-API document/page requests that can render the public SSR
 * shell: GET or HEAD, path not under /api/ (including /api/health), not one of
 * the skipped framework/asset paths. Request headers are intentionally ignored
 * (Next strips RSC/prefetch headers before the proxy runs).
 */
export function isPublicPageRequest(pathname: string, method: string): boolean {
  const m = method.toUpperCase();
  if (m !== "GET" && m !== "HEAD") return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  if (pathname.startsWith("/_next/image")) return false;
  if (pathname === "/_next/static" || pathname.startsWith("/_next/static/")) return false;
  if (pathname === "/favicon.ico") return false;
  return true;
}

function sweepExpired(now: number, windowMs: number): void {
  for (const [key, timestamps] of pageHits) {
    if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] >= windowMs) pageHits.delete(key);
  }
}

/**
 * Account one public page request for the request's trusted identity.
 * Two sliding windows: burst PUBLIC_PAGE_BURST_MAX_REQUESTS per
 * PUBLIC_PAGE_BURST_WINDOW_MS and sustained PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS
 * per PUBLIC_PAGE_SUSTAINED_WINDOW_MS. Over either limit returns the whole
 * seconds until the oldest counted request leaves the violated window (minimum
 * 1) without recording the denied hit.
 */
export function checkPublicPageTraffic(
  request: Request,
  now: number = Date.now(),
  limits: PublicTrafficLimits = {},
): PublicTrafficDecision {
  const burstWindowMs = limits.burstWindowMs ?? PUBLIC_PAGE_BURST_WINDOW_MS;
  const burstMax = limits.burstMax ?? positiveIntegerEnv(PUBLIC_PAGE_BURST_MAX_ENV, PUBLIC_PAGE_BURST_MAX_REQUESTS);
  const sustainedWindowMs = limits.sustainedWindowMs ?? PUBLIC_PAGE_SUSTAINED_WINDOW_MS;
  const sustainedMax =
    limits.sustainedMax ?? positiveIntegerEnv(PUBLIC_PAGE_SUSTAINED_MAX_ENV, PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS);
  const maxKeys = limits.maxKeys ?? MAX_TRACKED_PAGE_IDENTITIES;
  const keepWindowMs = Math.max(burstWindowMs, sustainedWindowMs);

  let key = resolveClientIdentity(request).key;
  if (!pageHits.has(key) && pageHits.size >= maxKeys) {
    sweepExpired(now, keepWindowMs);
    if (!pageHits.has(key) && pageHits.size >= maxKeys) key = OVERFLOW_PAGE_KEY;
  }

  const recent = (pageHits.get(key) ?? []).filter((t) => now - t < keepWindowMs);
  const burstHits = recent.filter((t) => now - t < burstWindowMs);
  let denied = false;
  let retryMs = 0;
  if (burstHits.length >= burstMax) {
    denied = true;
    retryMs = Math.max(retryMs, (burstHits[0] ?? now) + burstWindowMs - now);
  }
  if (recent.length >= sustainedMax) {
    denied = true;
    retryMs = Math.max(retryMs, (recent[0] ?? now) + sustainedWindowMs - now);
  }
  if (denied) {
    pageHits.set(key, recent);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
  }

  recent.push(now);
  pageHits.set(key, recent);
  return { allowed: true };
}

/** Test-only reset so page-limiter state does not leak across suites. */
export function resetPublicTrafficGuardForTest(): void {
  pageHits.clear();
}

/** Test-only tracked-key count to assert the bounded-map invariant. */
export function publicTrafficGuardTrackedKeysForTest(): number {
  return pageHits.size;
}

/** Test-only timestamp count for one tracked key (assert per-key array bound). */
export function publicTrafficGuardHitsForTest(key: string): number {
  return pageHits.get(key)?.length ?? 0;
}
