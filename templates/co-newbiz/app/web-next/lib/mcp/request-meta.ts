// @version 1.0.0
// Request metadata helpers for the public OAuth surface (ADR-0154; design
// 2026-11-19-oauth-manual-client-registration §3b e1/g1).
//
// - clientIp(): the rate-limit key. Delegates to the shared resolver
//   (lib/client-identity.ts): CF-Connecting-IP is honoured only when the
//   deployment declares Cloudflare as the trusted edge
//   (CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare) AND the request carries the
//   edge-injected secret (X-Co-Newbiz-Edge == CO_NEWBIZ_EDGE_SECRET). Without
//   both, every caller shares one fail-closed bucket. Header presence alone is
//   not trust (T-20261208-007 item 1).
// - requestId(): always a server-generated UUID (an inbound value is
//   caller-controlled and must not become the correlation key);
//   clientRequestId() returns the sanitized inbound value for separate recording.
// - ipHash(): keyed pseudonym (HMAC-SHA256, CO_NEWBIZ_AUDIT_IP_HMAC_KEY) of the
//   normalized IP, truncated to 16 hex. Not reversible without the key. In
//   production without a key no hash is produced (null) rather than falling
//   back to an unkeyed hash, which would be brute-forceable over IPv4.
// - rateKey()/rateCheck(): bounded in-memory sliding-window limiter helpers.

import { createHmac, randomUUID } from "node:crypto";
import { resolveClientIdentity } from "../client-identity.ts";
import { normalizeIp, rateKey } from "../ip.ts";

// Re-exported for existing importers (tests and the OAuth routes import these
// from request-meta); the implementation lives in lib/ip.ts.
export { normalizeIp, rateKey };

const WARNED = Symbol.for("co-newbiz.oauth.clientIpWarned");
type WarnHolder = { [WARNED]?: boolean };

export function trustsCloudflare(): boolean {
  return (process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS ?? "").trim().toLowerCase() === "cloudflare";
}

/**
 * Rate-limit key for the OAuth surface. Delegates to the shared trusted
 * resolver (lib/client-identity.ts): CF-Connecting-IP only when the deployment
 * declares Cloudflare as the trusted edge AND the request carries the matching
 * edge secret, otherwise the shared untrusted bucket. X-Forwarded-For /
 * X-Real-IP are not consulted (T-20261208-006, T-20261208-007 item 1).
 */
export function clientIp(request: Request): string {
  const identity = resolveClientIdentity(request);
  if (identity.ip) return identity.ip;
  const holder = globalThis as WarnHolder;
  if (!holder[WARNED]) {
    holder[WARNED] = true;
    console.warn("[oauth] no trusted client IP; unidentified callers share one rate-limit bucket.");
  }
  return "untrusted-direct";
}

const HMAC_WARNED = Symbol.for("co-newbiz.oauth.ipHmacWarned");
// Clearly labelled non-production key; never used when NODE_ENV=production.
const DEV_HMAC_KEY = "co-newbiz-dev-only-ip-hmac-key-NOT-FOR-PRODUCTION";

/** Keyed 16-hex pseudonym of the normalized IP; null when no key is configured in production. */
export function ipHash(ip: string): string | null {
  let key = process.env.CO_NEWBIZ_AUDIT_IP_HMAC_KEY?.trim();
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      const h = globalThis as { [HMAC_WARNED]?: boolean };
      if (!h[HMAC_WARNED]) {
        h[HMAC_WARNED] = true;
        console.warn("[oauth] CO_NEWBIZ_AUDIT_IP_HMAC_KEY is not set; audit rows carry no ip_hash.");
      }
      return null;
    }
    key = DEV_HMAC_KEY;
  }
  return createHmac("sha256", key)
    .update(normalizeIp(ip) ?? ip)
    .digest("hex")
    .slice(0, 16);
}

/** Server-generated correlation id; always a fresh UUID. */
export function requestId(_request?: Request): string {
  return randomUUID();
}

/** Inbound x-request-id when short and safe (recorded separately, never trusted as the id). */
export function clientRequestId(request: Request): string | null {
  const inbound = request.headers.get("x-request-id")?.trim();
  return inbound && /^[A-Za-z0-9._-]{1,64}$/.test(inbound) ? inbound : null;
}

export const OVERFLOW_KEY = "__overflow__";
let calls = 0;

/** Drop keys whose newest hit is outside the window. */
export function sweepWindow(hits: Map<string, number[]>, now: number, windowMs: number): void {
  for (const [k, v] of hits) {
    if (v.length === 0 || now - v[v.length - 1] >= windowMs) hits.delete(k);
  }
}

/**
 * Sliding-window check with bounded memory: empty entries are deleted, a sweep
 * runs every 256 calls, and past `maxKeys` new keys share one overflow bucket.
 * Returns the bucket actually used and whether it is over the limit.
 */
export function rateCheck(
  hits: Map<string, number[]>,
  key: string,
  now: number,
  opts: { windowMs: number; max: number; maxKeys: number },
): { limited: boolean; key: string } {
  if (++calls % 256 === 0) sweepWindow(hits, now, opts.windowMs);
  let k = key;
  if (!hits.has(k) && hits.size >= opts.maxKeys) {
    sweepWindow(hits, now, opts.windowMs);
    if (!hits.has(k) && hits.size >= opts.maxKeys) k = OVERFLOW_KEY;
  }
  const recent = (hits.get(k) ?? []).filter((t) => now - t < opts.windowMs);
  if (recent.length >= opts.max) {
    hits.set(k, recent);
    return { limited: true, key: k };
  }
  recent.push(now);
  hits.set(k, recent);
  return { limited: false, key: k };
}

/** Cloudflare Ray ID when present and well-formed (joins app rows to CF Security Events). */
export function cfRay(request: Request): string | null {
  const ray = request.headers.get("cf-ray")?.trim();
  return ray && /^[A-Za-z0-9-]{1,64}$/.test(ray) ? ray : null;
}

export function withRequestId(res: Response, id: string): Response {
  res.headers.set("x-request-id", id);
  return res;
}
