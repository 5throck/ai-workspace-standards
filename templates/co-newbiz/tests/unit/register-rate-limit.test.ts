// L1: self-registration throttle uses the shared trusted identity source
// (T-20261208-006 class 1) and stays bounded.
import { describe, expect, test } from "bun:test";
import {
  SHARED_BUCKET,
  allowRegisterAttempt,
  trustedClientAddress,
  type AttemptMap,
} from "../../app/web-next/lib/register-rate-limit.ts";
import { declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const req = (headers: Record<string, string>) =>
  new Request("http://x/api/auth/register", { headers: edgeHeaders(headers) });

function withCloudflare<T>(fn: () => T): T {
  const previous = {
    trust: process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS,
    secret: process.env.CO_NEWBIZ_EDGE_SECRET,
  };
  declareTrustedEdge();
  try {
    return fn();
  } finally {
    if (previous.trust === undefined) delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    else process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previous.trust;
    if (previous.secret === undefined) delete process.env.CO_NEWBIZ_EDGE_SECRET;
    else process.env.CO_NEWBIZ_EDGE_SECRET = previous.secret;
  }
}

describe("register rate limit (L1)", () => {
  test("uses CF-Connecting-IP and ignores a spoofed X-Forwarded-For", () => {
    withCloudflare(() => {
      expect(trustedClientAddress(req({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4" }))).toBe(
        "203.0.113.9",
      );
      expect(trustedClientAddress(req({ "x-forwarded-for": "1.2.3.4" }))).toBe(SHARED_BUCKET);
    });
  });

  test("missing, oversized or non-IP trusted header falls back to the shared bucket", () => {
    withCloudflare(() => {
      expect(trustedClientAddress(req({}))).toBe(SHARED_BUCKET);
      expect(trustedClientAddress(req({ "cf-connecting-ip": "a".repeat(200) }))).toBe(SHARED_BUCKET);
      expect(trustedClientAddress(req({ "cf-connecting-ip": "not-an-ip" }))).toBe(SHARED_BUCKET);
    });
  });

  test("without a declared trusted proxy, no header can mint a bucket", () => {
    const previous = process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    try {
      expect(trustedClientAddress(req({ "cf-connecting-ip": "203.0.113.9" }))).toBe(SHARED_BUCKET);
      expect(trustedClientAddress(req({ "x-forwarded-for": "1.2.3.4" }))).toBe(SHARED_BUCKET);
    } finally {
      if (previous !== undefined) process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previous;
    }
  });

  test("a forged CF-Connecting-IP without the edge secret collapses to the shared bucket", () => {
    withCloudflare(() => {
      const forged = (cf: string) =>
        new Request("http://x/api/auth/register", { headers: { "cf-connecting-ip": cf } });
      expect(trustedClientAddress(forged("203.0.113.50"))).toBe(SHARED_BUCKET);
      expect(trustedClientAddress(forged("203.0.113.51"))).toBe(SHARED_BUCKET);
    });
  });

  test("rotating X-Forwarded-For cannot dodge the limit", () => {
    withCloudflare(() => {
      const m: AttemptMap = new Map();
      const results = Array.from({ length: 7 }, (_, i) =>
        allowRegisterAttempt(m, trustedClientAddress(req({ "x-forwarded-for": `10.0.0.${i}` })), 1000 + i),
      );
      expect(results).toEqual([true, true, true, true, true, false, false]);
    });
  });

  test("window expiry re-admits an address", () => {
    const m: AttemptMap = new Map();
    for (let i = 0; i < 5; i++) allowRegisterAttempt(m, "a", 0);
    expect(allowRegisterAttempt(m, "a", 1)).toBe(false);
    expect(allowRegisterAttempt(m, "a", 16 * 60_000)).toBe(true);
  });

  test("the map is bounded by a size cap with eviction", () => {
    const m: AttemptMap = new Map();
    for (let i = 0; i < 50; i++) allowRegisterAttempt(m, `ip-${i}`, 100 + i, { maxTracked: 10 });
    expect(m.size).toBeLessThanOrEqual(10);
    expect(m.has("ip-49")).toBe(true);
    expect(m.has("ip-0")).toBe(false);
  });
});
