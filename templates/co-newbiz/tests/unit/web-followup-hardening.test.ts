// @version 1.0.0
/**
 * T-20261208-007 — regression suite for the three remaining co-newbiz web
 * findings from the co-security retest (authorization AUTH-2026-CO-NEWBIZ-2).
 *
 *   1. trusted-edge identity is authenticated by an edge-injected secret, not
 *      by header presence: a forged CF-Connecting-IP collapses to the single
 *      shared bucket unless the request also carries the configured secret;
 *   2. a malformed percent-encoding on a public dynamic route is a 400, not a
 *      5xx (the proxy rejects it before route-matching decodes `params`);
 *   3. the security-header baseline is present on error responses too — a 4xx
 *      and a 5xx both carry the full set.
 *
 * The 4xx/5xx assertions below are made on real Response objects built by the
 * same helpers the app uses (`fail`, the `route` wrapper, the proxy), so
 * the header path is the production path, not a hand-built fixture.
 */
import { beforeEach, describe, expect, test } from "bun:test";

import {
  EDGE_SECRET_HEADER,
  UNTRUSTED_IDENTITY,
  resolveClientIdentity,
} from "../../app/web-next/lib/client-identity.ts";
import { hasMalformedPercentEncoding } from "../../app/web-next/lib/request-path.ts";
import { proxy } from "../../app/web-next/proxy.ts";
import { resetPublicTrafficGuardForTest } from "../../app/web-next/lib/public-traffic-guard.ts";
import { securityHeaders } from "../../app/web-next/lib/security-headers.ts";
import { fail } from "../../app/web-next/lib/envelope.ts";
import { route } from "../../app/web-next/lib/route.ts";
import { EDGE_SECRET } from "./helpers/edge-identity.ts";

const BASELINE_KEYS = [
  "content-security-policy",
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "strict-transport-security",
  "permissions-policy",
];

function expectBaseline(response: Response): void {
  const expected = new Map(
    securityHeaders(process.env.NODE_ENV === "production").map((h) => [h.key.toLowerCase(), h.value]),
  );
  for (const key of BASELINE_KEYS) {
    expect(response.headers.get(key)).toBe(expected.get(key) ?? null);
    expect(response.headers.get(key)).not.toBeNull();
  }
  expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("strict-transport-security")).toMatch(/^max-age=\d+/);
  expect(response.headers.get("permissions-policy")).toContain("camera=()");
}

/** Request as an unauthenticated caller can send it (no edge secret). */
const callerRequest = (headers: Record<string, string>) => new Request("http://localhost/api/auth/login", { headers });

/**
 * The proxy reads `nextUrl.pathname` plus standard Request headers/method (the
 * page limiter needs them), so build a real Request with the NextRequest shape.
 */
const nextReq = (pathname: string) => {
  const req = new Request(new URL(pathname, "http://localhost"), { method: "GET" });
  return Object.assign(req, { nextUrl: { pathname } }) as never;
};

beforeEach(() => resetPublicTrafficGuardForTest());

/** Run `fn` with the two trust env vars set to the given values, then restore. */
function withTrustEnv<T>(env: { trust?: string; secret?: string }, fn: () => T): T {
  const previous = {
    trust: process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS,
    secret: process.env.CO_NEWBIZ_EDGE_SECRET,
  };
  const setOrDelete = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  setOrDelete("CO_NEWBIZ_TRUST_PROXY_HEADERS", env.trust);
  setOrDelete("CO_NEWBIZ_EDGE_SECRET", env.secret);
  try {
    return fn();
  } finally {
    setOrDelete("CO_NEWBIZ_TRUST_PROXY_HEADERS", previous.trust);
    setOrDelete("CO_NEWBIZ_EDGE_SECRET", previous.secret);
  }
}

// ── item 1: authenticated trusted edge ───────────────────────────────────

describe("item 1 — trusted-edge identity requires proof, not presence", () => {
  test("a matching edge secret plus CF-Connecting-IP yields a per-caller bucket", () => {
    withTrustEnv({ trust: "cloudflare", secret: EDGE_SECRET }, () => {
      const id = resolveClientIdentity(
        callerRequest({ "cf-connecting-ip": "203.0.113.10", [EDGE_SECRET_HEADER]: EDGE_SECRET }),
      );
      expect(id).toEqual({ key: "203.0.113.10", ip: "203.0.113.10", trusted: true });
    });
  });

  test("a forged CF-Connecting-IP with no edge secret collapses to the shared bucket", () => {
    withTrustEnv({ trust: "cloudflare", secret: EDGE_SECRET }, () => {
      const a = resolveClientIdentity(callerRequest({ "cf-connecting-ip": "203.0.113.11" }));
      const b = resolveClientIdentity(callerRequest({ "cf-connecting-ip": "203.0.113.12" }));
      expect(a.key).toBe(UNTRUSTED_IDENTITY);
      expect(b.key).toBe(UNTRUSTED_IDENTITY);
      expect(a.key).toBe(b.key);
    });
  });

  test("a forged CF-Connecting-IP with a wrong or truncated secret collapses to the shared bucket", () => {
    withTrustEnv({ trust: "cloudflare", secret: EDGE_SECRET }, () => {
      for (const forged of ["wrong-secret", EDGE_SECRET.slice(0, -1), `${EDGE_SECRET}x`, ""]) {
        const id = resolveClientIdentity(
          callerRequest({ "cf-connecting-ip": "203.0.113.13", [EDGE_SECRET_HEADER]: forged }),
        );
        expect(id.key).toBe(UNTRUSTED_IDENTITY);
      }
    });
  });

  test("trust declared without a configured secret fails closed (header ignored)", () => {
    withTrustEnv({ trust: "cloudflare", secret: undefined }, () => {
      const id = resolveClientIdentity(
        callerRequest({ "cf-connecting-ip": "203.0.113.14", [EDGE_SECRET_HEADER]: EDGE_SECRET }),
      );
      expect(id.key).toBe(UNTRUSTED_IDENTITY);
    });
  });

  test("a valid secret without the trust declaration is still not trusted", () => {
    withTrustEnv({ trust: undefined, secret: EDGE_SECRET }, () => {
      const id = resolveClientIdentity(
        callerRequest({ "cf-connecting-ip": "203.0.113.15", [EDGE_SECRET_HEADER]: EDGE_SECRET }),
      );
      expect(id.key).toBe(UNTRUSTED_IDENTITY);
    });
  });

  test("X-Forwarded-For still cannot change the bucket when the edge is authenticated", () => {
    withTrustEnv({ trust: "cloudflare", secret: EDGE_SECRET }, () => {
      const a = resolveClientIdentity(
        callerRequest({
          "cf-connecting-ip": "203.0.113.16",
          "x-forwarded-for": "1.1.1.1",
          [EDGE_SECRET_HEADER]: EDGE_SECRET,
        }),
      );
      const b = resolveClientIdentity(
        callerRequest({
          "cf-connecting-ip": "203.0.113.16",
          "x-forwarded-for": "2.2.2.2, 3.3.3.3",
          [EDGE_SECRET_HEADER]: EDGE_SECRET,
        }),
      );
      expect(a.key).toBe("203.0.113.16");
      expect(b.key).toBe("203.0.113.16");
    });
  });
});

// ── item 2: malformed percent-encoding is a 4xx ──────────────────────────

describe("item 2 — malformed percent-encoding is rejected before routing", () => {
  test("the path guard classifies broken escapes and leaves valid UTF-8 alone", () => {
    for (const bad of ["/%E0%A4%A", "/%zz", "/%", "/%E0", "/api/share/%E0%A4%A"]) {
      expect(hasMalformedPercentEncoding(bad)).toBe(true);
    }
    for (const ok of ["/api/share/01JABCDEF", "/wiki/%EC%95%88%EB%85%95", "/api/a%20b", "/plain"]) {
      expect(hasMalformedPercentEncoding(ok)).toBe(false);
    }
  });

  // One case per public dynamic route shape the retest can reach.
  for (const path of [
    "/api/share/%E0%A4%A",
    "/wiki/%E0%A4%A",
    "/.well-known/openid-configuration/%E0%A4%A",
    "/.well-known/oauth-authorization-server/%E0%A4%A",
  ]) {
    test(`proxy turns ${path} into a 400 with the header baseline`, () => {
      const res = proxy(nextReq(path));
      expect(res.status).toBe(400);
      expectBaseline(res);
    });
  }

  test("a well-formed path passes through and still carries the baseline", () => {
    const res = proxy(nextReq("/wiki/%EC%95%88%EB%85%95"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expectBaseline(res);
  });
});

// ── item 3: header baseline on error responses ───────────────────────────

describe("item 3 — the security-header baseline is on error responses", () => {
  test("a 4xx envelope carries the full baseline", () => {
    expectBaseline(fail(400, "invalid_path", "Malformed percent-encoding in the request path."));
  });

  test("a 5xx envelope carries the full baseline", () => {
    expectBaseline(fail(500, "internal_error", "Internal server error."));
  });

  test("an uncaught route-handler error (the real 5xx path) carries the full baseline", async () => {
    const handler = route(async () => {
      throw new Error("boom");
    });
    const res = await handler(new Request("http://localhost/api/probe"), undefined as never);
    expect(res.status).toBe(500);
    expectBaseline(res);
  });

  test("the proxy's own 400 carries the full baseline (error responses bypass next.config headers)", () => {
    expectBaseline(proxy(nextReq("/%zz")));
  });
});
