// @version 2.0.0
// Trusted client-identity source for every unauthenticated surface that needs
// a per-caller bucket: authentication, self-registration, OAuth dynamic client
// registration, and public share-link lookup.
//
// T-20261208-006 class 1 made `CF-Connecting-IP` the only forwarding header
// considered (never `X-Forwarded-For` / `X-Real-IP`). T-20261208-007 item 1
// closes the remaining gap: header *presence* is not proof the header came
// from the edge. A caller that reaches the origin directly can send its own
// `CF-Connecting-IP` and mint a fresh limiter/lockout bucket each request.
//
// Mechanism chosen: an edge-injected shared secret (candidate (b)).
//
//   - Cloudflare (the tunnel's edge) adds `X-Co-Newbiz-Edge: <secret>` to every
//     proxied request with a Transform Rule. The value is `CO_NEWBIZ_EDGE_SECRET`
//     in the deployment environment.
//   - `CF-Connecting-IP` is honoured only when
//     `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` AND the edge secret header
//     matches `CO_NEWBIZ_EDGE_SECRET` (timing-safe compare).
//   - Anything else — trust not declared, secret unconfigured, header missing,
//     wrong, or a different length — collapses to the single shared
//     `untrusted-direct` bucket. That is the fail-closed target: a forged
//     `CF-Connecting-IP` can never obtain its own bucket.
//
// Why not candidate (a), a loopback/trusted-peer check? The production origin
// is a Docker container whose host port is loopback-bound behind the
// Cloudflare tunnel (`127.0.0.1:7749:7749`, docs/runbooks/deployment.md §8).
// Inside the container the socket peer is the Docker bridge gateway, not
// loopback, and a Next.js Route Handler exposes no socket peer at all — only
// the Web `Request` (no `remoteAddress`). A peer-address gate therefore cannot
// be implemented at this layer: it would either always fail (throttling every
// caller together) or require trusting another client-supplied header, which
// is the defect being fixed. Loopback binding also does not stop a process on
// the operator workstation from reaching 127.0.0.1:7749 directly. The shared
// secret authenticates the edge for every peer, including loopback.
//
// DEPLOYMENT PRECONDITION (docs/runbooks/deployment.md §8): the Cloudflare
// zone must add the `X-Co-Newbiz-Edge` header with the configured secret, and
// `CO_NEWBIZ_EDGE_SECRET` must contain that same value. If the secret is unset
// or the Transform Rule is missing, every caller shares one bucket — the rate
// limits still hold (no bypass), but legitimate callers are throttled together
// and OAuth DCR is limited to the shared global rate. Rotate the secret by
// updating the zone rule and `.env.prod` together; a mismatch fails closed.

import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { normalizeIp, rateKey } from "./ip.ts";

/** Bucket shared by every caller when no trusted proxy is declared. */
export const UNTRUSTED_IDENTITY = "untrusted-direct";

/** Header the Cloudflare edge injects to authenticate itself to the origin. */
export const EDGE_SECRET_HEADER = "x-co-newbiz-edge";

export interface ClientIdentity {
  /** Stable, bounded rate-limit bucket key (IPv4 address or IPv6 /64). */
  key: string;
  /** Normalized source address when the trusted edge supplied one. */
  ip: string | null;
  /** True only when the address was authored by the declared trusted proxy. */
  trusted: boolean;
}

/** True when the operator declared Cloudflare as the trusted edge. */
export function trustsCloudflareProxy(): boolean {
  return (process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS ?? "").trim().toLowerCase() === "cloudflare";
}

/** True when an edge secret is configured (the second half of trust). */
export function hasEdgeSecretConfigured(): boolean {
  return edgeSecret().length > 0;
}

function edgeSecret(): string {
  return (process.env.CO_NEWBIZ_EDGE_SECRET ?? "").trim();
}

/** Constant-time comparison of a caller-supplied string against the edge secret. */
function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  // timingSafeEqual requires equal lengths; a length mismatch is already a
  // non-match and leaks only the secret length, which the operator controls.
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * True only when the request carries the edge-injected secret. Rejects an
 * unconfigured secret, a missing header, and any mismatch.
 */
export function hasValidEdgeSecret(request: Request): boolean {
  const expected = edgeSecret();
  if (!expected) return false;
  const provided = (request.headers.get(EDGE_SECRET_HEADER) ?? "").trim();
  if (!provided) return false;
  return secretsMatch(provided, expected);
}

/**
 * True only when the deployment declares Cloudflare as the trusted edge AND
 * this request proves it came through that edge. Both halves are required.
 */
export function isTrustedEdgeRequest(request: Request): boolean {
  return trustsCloudflareProxy() && hasValidEdgeSecret(request);
}

let warnedMissingSecret = false;

/**
 * Resolve the caller's identity from a header an unauthenticated client cannot
 * spoof. `CF-Connecting-IP` is considered only when the request also carries a
 * valid edge secret; anything missing, oversized, or not an IP literal falls
 * into the shared untrusted bucket (never a caller-supplied forwarding value).
 */
export function resolveClientIdentity(request: Request): ClientIdentity {
  if (
    trustsCloudflareProxy() &&
    !hasEdgeSecretConfigured() &&
    process.env.NODE_ENV === "production" &&
    !warnedMissingSecret
  ) {
    warnedMissingSecret = true;
    console.warn(
      JSON.stringify({
        event: "edge_secret_missing",
        message:
          "CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare but CO_NEWBIZ_EDGE_SECRET is unset; CF-Connecting-IP is ignored and all callers share one fail-closed bucket.",
      }),
    );
  }

  if (isTrustedEdgeRequest(request)) {
    const raw = request.headers.get("cf-connecting-ip")?.trim() ?? "";
    // The header is a bare address; bound it and reject non-IP literals so a
    // garbage value cannot become its own unbounded bucket.
    if (raw && raw.length <= 64) {
      const cleaned = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
      if (isIP(cleaned)) {
        const ip = normalizeIp(cleaned) ?? cleaned;
        return { key: rateKey(ip), ip, trusted: true };
      }
    }
  }
  return { key: UNTRUSTED_IDENTITY, ip: null, trusted: false };
}

/** Convenience wrapper for limiter maps keyed by the trusted bucket. */
export function clientIdentityKey(request: Request): string {
  return resolveClientIdentity(request).key;
}
