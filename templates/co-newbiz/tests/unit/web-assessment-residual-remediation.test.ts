// @version 1.0.0
/**
 * Design 2026-12-18-web-assessment-residual-remediation — unit tests:
 *   1. `/_next/image` block (404 envelope + security baseline) and matcher
 *   2. public page sliding-window limiter (limits, slide, reset, skips, shared
 *      untrusted bucket)
 *   3. explicit CORS allowlist for public OAuth endpoints
 *   4. next.config.ts images.unoptimized / poweredByHeader
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { config as proxyConfig, proxy, proxyAt } from "../../app/web-next/proxy.ts";
import { securityHeaders } from "../../app/web-next/lib/security-headers.ts";
import {
  checkPublicPageTraffic,
  isPublicPageRequest,
  PUBLIC_PAGE_BURST_MAX_REQUESTS,
  PUBLIC_PAGE_BURST_WINDOW_MS,
  PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS,
  PUBLIC_PAGE_SUSTAINED_WINDOW_MS,
  publicTrafficGuardHitsForTest,
  publicTrafficGuardTrackedKeysForTest,
  resetPublicTrafficGuardForTest,
} from "../../app/web-next/lib/public-traffic-guard.ts";
import { preflight, withCors } from "../../app/web-next/lib/mcp/cors.ts";
import { EDGE_SECRET, edgeHeaders } from "./helpers/edge-identity.ts";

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
}

/** Real Request with the NextRequest `nextUrl` shape the proxy reads. */
function pageReq(path: string, opts: { method?: string; headers?: Record<string, string> } = {}): never {
  const url = new URL(path, "http://localhost:7748");
  const req = new Request(url, { method: opts.method ?? "GET", headers: opts.headers });
  return Object.assign(req, { nextUrl: { pathname: url.pathname } }) as never;
}

function withTrustEnv<T>(fn: () => T): T {
  const previous = {
    trust: process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS,
    secret: process.env.CO_NEWBIZ_EDGE_SECRET,
  };
  process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = "cloudflare";
  process.env.CO_NEWBIZ_EDGE_SECRET = EDGE_SECRET;
  try {
    return fn();
  } finally {
    if (previous.trust === undefined) delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    else process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previous.trust;
    if (previous.secret === undefined) delete process.env.CO_NEWBIZ_EDGE_SECRET;
    else process.env.CO_NEWBIZ_EDGE_SECRET = previous.secret;
  }
}

beforeEach(() => resetPublicTrafficGuardForTest());
afterEach(() => resetPublicTrafficGuardForTest());

// ── 1. `/_next/image` block ──────────────────────────────────────────────

describe("proxy blocks /_next/image", () => {
  test("the matcher no longer excludes _next/image", () => {
    expect(proxyConfig.matcher).toEqual(["/((?!_next/static|favicon.ico).*)"]);
  });

  test("the bare path returns 404 not_found with baseline and no pass-through", async () => {
    const res = proxy(pageReq("/_next/image"));
    expect(res.status).toBe(404);
    expect(res.headers.get("x-middleware-next")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expectBaseline(res);
    const body = (await res.json()) as { data: null; error: { code: string } };
    expect(body.data).toBeNull();
    expect(body.error.code).toBe("not_found");
  });

  test("the backslash SSRF probe query returns 404 with baseline", async () => {
    const res = proxy(pageReq("/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth&w=640&q=75"));
    expect(res.status).toBe(404);
    expect(res.headers.get("x-middleware-next")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expectBaseline(res);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("not_found");
  });

  test("prefix variants matched by Next's optimizer handler are blocked too", async () => {
    for (const path of [
      "/_next/image?url=x",
      "/_next/imageX?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth",
      "/_next/image%2Fx?url=x",
    ]) {
      const res = proxy(pageReq(path));
      expect(res.status).toBe(404);
      expect(res.headers.get("x-middleware-next")).toBeNull();
      expect(res.headers.get("cache-control")).toBe("no-store");
      expectBaseline(res);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("not_found");
    }
  });

  test("subpaths are blocked too and never reach the limiter (404 not 429)", () => {
    const headers = edgeHeaders({ "cf-connecting-ip": "203.0.113.70" });
    for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
      expect(proxy(pageReq("/", { headers })).headers.get("x-middleware-next")).toBe("1");
    }
    expect(proxy(pageReq("/", { headers })).status).toBe(429);
    const res = proxy(pageReq("/_next/image/x", { headers }));
    expect(res.status).toBe(404);
  });

  test("malformed path still 400 and normal docs still pass through", () => {
    expect(proxy(pageReq("/wiki/%E0%A4%A")).status).toBe(400);
    const normal = proxy(pageReq("/wiki/%EC%95%88%EB%85%95"));
    expect(normal.headers.get("x-middleware-next")).toBe("1");
    expectBaseline(normal);
  });
});

// ── 2. public page limiter ───────────────────────────────────────────────

describe("public page sliding-window limiter", () => {
  const identity = (ip: string) => edgeHeaders({ "cf-connecting-ip": ip });

  test("constants and request classification", () => {
    expect(PUBLIC_PAGE_BURST_MAX_REQUESTS).toBe(120);
    expect(PUBLIC_PAGE_BURST_WINDOW_MS).toBe(10_000);
    expect(PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS).toBe(1200);
    expect(PUBLIC_PAGE_SUSTAINED_WINDOW_MS).toBe(60_000);
    expect(isPublicPageRequest("/", "GET")).toBe(true);
    expect(isPublicPageRequest("/wiki/foo", "HEAD")).toBe(true);
    expect(isPublicPageRequest("/_next/static/chunk.js", "GET")).toBe(false);
    expect(isPublicPageRequest("/favicon.ico", "GET")).toBe(false);
    expect(isPublicPageRequest("/_next/image", "GET")).toBe(false);
    expect(isPublicPageRequest("/_next/imageX", "GET")).toBe(false);
    expect(isPublicPageRequest("/_next/image%2Fx", "GET")).toBe(false);
    expect(isPublicPageRequest("/api/health", "GET")).toBe(false);
    expect(isPublicPageRequest("/api/projects", "GET")).toBe(false);
    expect(isPublicPageRequest("/", "POST")).toBe(false);
    expect(isPublicPageRequest("/", "OPTIONS")).toBe(false);
  });

  test("env overrides adjust defaults; invalid values are ignored; explicit limits still win", () => {
    const prevBurst = process.env.CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX;
    const prevSustained = process.env.CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX;
    const restoreEnv = () => {
      if (prevBurst === undefined) delete process.env.CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX;
      else process.env.CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX = prevBurst;
      if (prevSustained === undefined) delete process.env.CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX;
      else process.env.CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX = prevSustained;
    };
    try {
      process.env.CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX = "150";
      process.env.CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX = "1000000";
      withTrustEnv(() => {
        const headers = identity("203.0.113.87");
        const t = 3_000_000;
        for (let i = 0; i < 150; i++) {
          expect(proxyAt(pageReq("/", { headers }), t).headers.get("x-middleware-next")).toBe("1");
        }
        const denied = proxyAt(pageReq("/", { headers }), t);
        expect(denied.status).toBe(429);
        expect(denied.headers.get("retry-after")).toBe("10");
        // Explicit limits passed by a caller still override the env default.
        const make = new Request("http://localhost/page", {
          headers: { "cf-connecting-ip": "203.0.113.88", ...edgeHeaders({}) },
        });
        expect(checkPublicPageTraffic(make, t, { burstMax: 2 })).toEqual({ allowed: true });
        expect(checkPublicPageTraffic(make, t, { burstMax: 2 })).toEqual({ allowed: true });
        expect(checkPublicPageTraffic(make, t, { burstMax: 2 })).toEqual({
          allowed: false,
          retryAfterSeconds: 10,
        });
      });
      resetPublicTrafficGuardForTest();
      // Invalid / non-positive values are ignored -> strict defaults apply.
      for (const [burst, sustained] of [
        ["not-a-number", "-5"],
        ["0", "1.5"],
        ["", "abc"],
      ] as const) {
        process.env.CO_NEWBIZ_PUBLIC_PAGE_BURST_MAX = burst;
        process.env.CO_NEWBIZ_PUBLIC_PAGE_SUSTAINED_MAX = sustained;
        resetPublicTrafficGuardForTest();
        withTrustEnv(() => {
          const headers = identity("203.0.113.89");
          const t = 4_000_000;
          for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
            expect(proxyAt(pageReq("/", { headers }), t).headers.get("x-middleware-next")).toBe("1");
          }
          const denied = proxyAt(pageReq("/", { headers }), t);
          expect(denied.status).toBe(429);
          expect(denied.headers.get("retry-after")).toBe("10");
        });
      }
    } finally {
      restoreEnv();
      resetPublicTrafficGuardForTest();
    }
  });

  test("spoofed RSC / Next-Router-Prefetch headers do not bypass the limiter", () => {
    withTrustEnv(() => {
      const headers = identity("203.0.113.86");
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        const variant = i % 2 === 0 ? { ...headers, rsc: "1" } : { ...headers, "next-router-prefetch": "1" };
        expect(proxy(pageReq(`/page-${i}`, { headers: variant })).headers.get("x-middleware-next")).toBe("1");
      }
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(1);
      const denied = proxy(pageReq("/page-over", { headers: { ...headers, rsc: "1", "next-router-prefetch": "1" } }));
      expect(denied.status).toBe(429);
      expect(denied.headers.get("retry-after")).not.toBeNull();
      expect(publicTrafficGuardHitsForTest("203.0.113.86")).toBe(PUBLIC_PAGE_BURST_MAX_REQUESTS);
    });
  });

  test("120 pass, 121st is 429 rate_limited with Retry-After and baseline", async () => {
    const res = withTrustEnv(() => {
      const headers = identity("203.0.113.81");
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        const passed = proxy(pageReq(`/page-${i}`, { headers }));
        expect(passed.status).toBe(200);
        expect(passed.headers.get("x-middleware-next")).toBe("1");
      }
      return proxy(pageReq("/page-over", { headers }));
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("x-middleware-next")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    const retryAfter = Number(res.headers.get("retry-after"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(10);
    expectBaseline(res);
    const body = (await res.json()) as {
      data: null;
      meta: Record<string, unknown>;
      error: { code: string; message: string };
    };
    expect(body.data).toBeNull();
    expect(body.meta).toEqual({});
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.message.toLowerCase()).toContain("too many requests");
  });

  test("burst window slides: oldest request leaving restores capacity and Retry-After is exact", () => {
    withTrustEnv(() => {
      const headers = identity("203.0.113.82");
      const t0 = 1_000_000;
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        expect(proxyAt(pageReq("/", { headers }), t0).headers.get("x-middleware-next")).toBe("1");
      }
      expect(proxyAt(pageReq("/", { headers }), t0).status).toBe(429);
      const midway = proxyAt(pageReq("/", { headers }), t0 + 5_000);
      expect(midway.status).toBe(429);
      expect(midway.headers.get("retry-after")).toBe("5");
      // Once 10 s has elapsed the burst window empties (sustained count 120 < 1200).
      const restored = proxyAt(pageReq("/", { headers }), t0 + PUBLIC_PAGE_BURST_WINDOW_MS);
      expect(restored.headers.get("x-middleware-next")).toBe("1");
      // One request recorded at t0+10s, so the next 119 still pass and 121st limits.
      for (let i = 1; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        expect(
          proxyAt(pageReq("/", { headers }), t0 + PUBLIC_PAGE_BURST_WINDOW_MS).headers.get("x-middleware-next"),
        ).toBe("1");
      }
      const burstAgain = proxyAt(pageReq("/", { headers }), t0 + PUBLIC_PAGE_BURST_WINDOW_MS);
      expect(burstAgain.status).toBe(429);
      expect(burstAgain.headers.get("retry-after")).toBe("10");
    });
  });

  test("Next adapter extra event argument cannot break the limiter clock", () => {
    withTrustEnv(() => {
      expect(proxy.length).toBe(1);
      const headers = identity("203.0.113.85");
      const adapterCall = proxy as unknown as (request: Request, event: { waitUntil: () => void }) => Response;
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        const passed = adapterCall(pageReq(`/adapter-${i}`, { headers }), { waitUntil() {} });
        expect(passed.status).toBe(200);
        expect(passed.headers.get("x-middleware-next")).toBe("1");
      }
      const denied = adapterCall(pageReq("/adapter-over", { headers }), { waitUntil() {} });
      expect(denied.status).toBe(429);
      expect(denied.headers.get("x-middleware-next")).toBeNull();
      expect(denied.headers.get("retry-after")).not.toBeNull();
    });
  });

  test("reset helper clears state", () => {
    withTrustEnv(() => {
      const headers = identity("203.0.113.83");
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) proxy(pageReq("/", { headers }));
      expect(proxy(pageReq("/", { headers })).status).toBe(429);
      resetPublicTrafficGuardForTest();
      expect(proxy(pageReq("/", { headers })).headers.get("x-middleware-next")).toBe("1");
    });
  });

  test("skip list and non-GET/HEAD/API paths are not counted", () => {
    withTrustEnv(() => {
      const headers = identity("203.0.113.84");
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) proxy(pageReq("/", { headers }));
      expect(proxy(pageReq("/", { headers })).status).toBe(429);
      for (const [path, method] of [
        ["/_next/static/chunk.js", "GET"],
        ["/favicon.ico", "GET"],
        ["/api/health", "GET"],
        ["/api/projects", "GET"],
        ["/wiki/doc", "POST"],
        ["/wiki/doc", "OPTIONS"],
      ] as const) {
        const res = proxy(pageReq(path, { method, headers }));
        expect(res.status).toBe(200);
        expect(res.headers.get("x-middleware-next")).toBe("1");
      }
      // HEAD still counts as a page request.
      expect(proxy(pageReq("/doc", { method: "HEAD", headers })).status).toBe(429);
    });
  });

  test("untrusted requests share one fail-closed bucket (no forwarding-header bypass)", () => {
    const previousTrust = process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    const previousSecret = process.env.CO_NEWBIZ_EDGE_SECRET;
    delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    delete process.env.CO_NEWBIZ_EDGE_SECRET;
    try {
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        const res = proxy(
          pageReq(`/p-${i}`, {
            headers: {
              "cf-connecting-ip": `203.0.113.${(i % 200) + 1}`,
              "x-forwarded-for": `198.51.100.${(i % 200) + 1}`,
              "x-real-ip": `192.0.2.${(i % 200) + 1}`,
            },
          }),
        );
        expect(res.headers.get("x-middleware-next")).toBe("1");
      }
      const denied = proxy(
        pageReq("/p-over", {
          headers: { "cf-connecting-ip": "203.0.113.250", "x-forwarded-for": "198.51.100.250" },
        }),
      );
      expect(denied.status).toBe(429);
      expect(denied.headers.get("retry-after")).not.toBeNull();
    } finally {
      if (previousTrust === undefined) delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
      else process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = previousTrust;
      if (previousSecret === undefined) delete process.env.CO_NEWBIZ_EDGE_SECRET;
      else process.env.CO_NEWBIZ_EDGE_SECRET = previousSecret;
    }
  });

  test("injectable time/limits: denied hits are not recorded and per-key timestamps stay bounded", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const t = 5_000;
      const opts = { burstWindowMs: 1000, burstMax: 2, sustainedWindowMs: 1000, sustainedMax: 1000 };
      expect(checkPublicPageTraffic(make("203.0.113.90"), t, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.90"), t, opts)).toEqual({ allowed: true });
      for (let i = 0; i < 500; i++) {
        const denied = checkPublicPageTraffic(make("203.0.113.90"), t + 100, opts);
        expect(denied.allowed).toBe(false);
        if (!denied.allowed) expect(denied.retryAfterSeconds).toBe(1);
      }
      // The denied burst did not append to the timestamp array.
      expect(publicTrafficGuardHitsForTest("203.0.113.90")).toBe(2);
      // Oldest recorded hits leave the window; capacity restores immediately.
      expect(checkPublicPageTraffic(make("203.0.113.90"), t + 1000, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardHitsForTest("203.0.113.90")).toBe(1);
    });
  });

  test("burst window denies at its max and Retry-After counts from oldest burst hit", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const t = 1_000_000;
      for (let i = 0; i < PUBLIC_PAGE_BURST_MAX_REQUESTS; i++) {
        expect(checkPublicPageTraffic(make("203.0.113.120"), t)).toEqual({ allowed: true });
      }
      const deniedAtT = checkPublicPageTraffic(make("203.0.113.120"), t);
      expect(deniedAtT).toEqual({ allowed: false, retryAfterSeconds: 10 });
      const deniedMid = checkPublicPageTraffic(make("203.0.113.120"), t + 4_500);
      expect(deniedMid).toEqual({ allowed: false, retryAfterSeconds: 6 });
      // Oldest 10 s burst hit leaves; sustained count is only 120 (< 1200).
      expect(checkPublicPageTraffic(make("203.0.113.120"), t + PUBLIC_PAGE_BURST_WINDOW_MS)).toEqual({
        allowed: true,
      });
    });
  });

  test("default sustained window denies past 1200/60s and Retry-After counts from oldest hit", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const t = 2_000_000;
      // High burstMax isolates the default sustained window (1200 / 60 s).
      const opts = { burstMax: 1_000_000 };
      for (let i = 0; i < PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS; i++) {
        expect(checkPublicPageTraffic(make("203.0.113.121"), t, opts)).toEqual({ allowed: true });
      }
      expect(publicTrafficGuardHitsForTest("203.0.113.121")).toBe(PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS);
      expect(checkPublicPageTraffic(make("203.0.113.121"), t, opts)).toEqual({
        allowed: false,
        retryAfterSeconds: 60,
      });
      expect(checkPublicPageTraffic(make("203.0.113.121"), t + 30_000, opts)).toEqual({
        allowed: false,
        retryAfterSeconds: 30,
      });
      expect(publicTrafficGuardHitsForTest("203.0.113.121")).toBe(PUBLIC_PAGE_SUSTAINED_MAX_REQUESTS);
      expect(checkPublicPageTraffic(make("203.0.113.121"), t + PUBLIC_PAGE_SUSTAINED_WINDOW_MS, opts)).toEqual({
        allowed: true,
      });
      expect(publicTrafficGuardHitsForTest("203.0.113.121")).toBe(1);
    });
  });

  test("sustained window denies traffic spread below the burst ceiling", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const opts = { burstWindowMs: 1000, burstMax: 100, sustainedWindowMs: 5000, sustainedMax: 5 };
      for (let i = 0; i < 3; i++) {
        expect(checkPublicPageTraffic(make("203.0.113.122"), 0, opts)).toEqual({ allowed: true });
      }
      // A later burst-window batch stays under burstMax=100 but reaches sustainedMax=5.
      expect(checkPublicPageTraffic(make("203.0.113.122"), 1100, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.122"), 1100, opts)).toEqual({ allowed: true });
      const denied = checkPublicPageTraffic(make("203.0.113.122"), 1200, opts);
      expect(denied).toEqual({ allowed: false, retryAfterSeconds: 4 });
      expect(publicTrafficGuardHitsForTest("203.0.113.122")).toBe(5);
      // At t=5000 the three t=0 hits leave the 5 s sustained window.
      expect(checkPublicPageTraffic(make("203.0.113.122"), 5000, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardHitsForTest("203.0.113.122")).toBe(3);
    });
  });

  test("bounded map: maxKeys caps tracked keys and extra identities share one overflow bucket", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const t = 10_000;
      const opts = { burstWindowMs: 1000, burstMax: 2, sustainedWindowMs: 1000, sustainedMax: 1000, maxKeys: 1 };
      expect(checkPublicPageTraffic(make("203.0.113.100"), t, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.100"), t, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(1);
      expect(publicTrafficGuardHitsForTest("203.0.113.100")).toBe(2);

      // Map is full: next identities share the single overflow bucket.
      expect(checkPublicPageTraffic(make("203.0.113.101"), t, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.102"), t, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(2); // own key + overflow
      expect(publicTrafficGuardHitsForTest("__overflow__")).toBe(2);
      // Overflow bucket limit is shared across distinct identities.
      expect(checkPublicPageTraffic(make("203.0.113.103"), t, opts)).toEqual({
        allowed: false,
        retryAfterSeconds: 1,
      });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(2);
      expect(publicTrafficGuardHitsForTest("__overflow__")).toBe(2);
    });
  });

  test("expired keys are swept when the map is full so fresh identities get their own bucket", () => {
    const make = (ip: string) =>
      new Request("http://localhost/page", {
        headers: { "cf-connecting-ip": ip, ...edgeHeaders({}) },
      });
    withTrustEnv(() => {
      const t = 20_000;
      const opts = { burstWindowMs: 1000, burstMax: 2, sustainedWindowMs: 1000, sustainedMax: 1000, maxKeys: 1 };
      expect(checkPublicPageTraffic(make("203.0.113.110"), t, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.110"), t, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(1);

      // At t+window the old key is expired. Without the sweep, B would land in
      // overflow and its second call would fill overflow (leaving C denied).
      expect(checkPublicPageTraffic(make("203.0.113.111"), t + 1000, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(1);
      expect(checkPublicPageTraffic(make("203.0.113.111"), t + 1000, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardHitsForTest("203.0.113.111")).toBe(2);
      // Only once the map is full again does the next identity overflow.
      expect(checkPublicPageTraffic(make("203.0.113.112"), t + 1000, opts)).toEqual({ allowed: true });
      expect(checkPublicPageTraffic(make("203.0.113.113"), t + 1000, opts)).toEqual({ allowed: true });
      expect(publicTrafficGuardTrackedKeysForTest()).toBe(2);
      expect(checkPublicPageTraffic(make("203.0.113.114"), t + 1000, opts)).toEqual({
        allowed: false,
        retryAfterSeconds: 1,
      });
    });
  });
});

// ── 3. CORS allowlist ────────────────────────────────────────────────────

describe("explicit CORS allowlist", () => {
  const PUBLIC_ORIGIN = "https://newbiz.example";
  const EXTRA_ORIGIN = "https://chatgpt.com";
  const prevPublic = process.env.CO_NEWBIZ_PUBLIC_ORIGIN;
  const prevExtra = process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS;

  function withCorsEnv<T>(fn: () => T): T {
    process.env.CO_NEWBIZ_PUBLIC_ORIGIN = PUBLIC_ORIGIN;
    process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS = `${EXTRA_ORIGIN}, https://client.example/`;
    try {
      return fn();
    } finally {
      if (prevPublic === undefined) delete process.env.CO_NEWBIZ_PUBLIC_ORIGIN;
      else process.env.CO_NEWBIZ_PUBLIC_ORIGIN = prevPublic;
      if (prevExtra === undefined) delete process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS;
      else process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS = prevExtra;
    }
  }

  const corsReq = (origin?: string) =>
    new Request(`${PUBLIC_ORIGIN}/api/oauth/token`, {
      headers: origin === undefined ? {} : { origin },
    });

  test("allowed Origin echoes exactly with Vary: Origin", () => {
    withCorsEnv(() => {
      for (const origin of [PUBLIC_ORIGIN, EXTRA_ORIGIN, "https://client.example"]) {
        const res = withCors(new Response("{}"), corsReq(origin));
        expect(res.headers.get("access-control-allow-origin")).toBe(origin);
        expect(res.headers.get("vary")).toContain("Origin");
        expect(res.headers.get("access-control-allow-origin")).not.toBe("*");
        expect(res.headers.get("access-control-allow-credentials")).toBeNull();
      }
      // A literal wildcard Origin request is never echoed as ACAO: *.
      const wildcardReq = new Request(`${PUBLIC_ORIGIN}/api/oauth/token`, { headers: { origin: "*" } });
      const wildcardRes = withCors(new Response("{}"), wildcardReq);
      expect(wildcardRes.headers.get("access-control-allow-origin")).toBeNull();
    });
  });

  test("allowed Origin echoes its normalized value (trailing slash stripped)", () => {
    withCorsEnv(() => {
      const res = withCors(new Response("{}"), corsReq("https://client.example/"));
      expect(res.headers.get("access-control-allow-origin")).toBe("https://client.example");
      const pf = preflight(corsReq("https://client.example/"));
      expect(pf.status).toBe(204);
      expect(pf.headers.get("access-control-allow-origin")).toBe("https://client.example");
    });
  });

  test("denied and absent Origin get no ACAO but always Vary: Origin", () => {
    withCorsEnv(() => {
      for (const req of [corsReq("https://evil.example"), corsReq(undefined)]) {
        const res = withCors(new Response("{}"), req);
        expect(res.headers.get("access-control-allow-origin")).toBeNull();
        expect(res.headers.get("access-control-allow-credentials")).toBeNull();
        expect(res.headers.get("vary")).toBe("Origin");
      }
    });
  });

  test("Vary: Origin is appended and deduplicated", () => {
    withCorsEnv(() => {
      const r1 = withCors(new Response("{}", { headers: { vary: "Accept-Encoding" } }), corsReq(PUBLIC_ORIGIN));
      expect(r1.headers.get("vary")).toBe("Accept-Encoding, Origin");
      const r2 = withCors(new Response("{}", { headers: { vary: "Accept-Encoding, origin" } }), corsReq(PUBLIC_ORIGIN));
      expect(r2.headers.get("vary")).toBe("Accept-Encoding, origin");
      const r3 = withCors(new Response("{}"), corsReq(PUBLIC_ORIGIN));
      const r4 = withCors(r3, corsReq(PUBLIC_ORIGIN));
      const parts = (r4.headers.get("vary") ?? "").split(",").map((s) => s.trim().toLowerCase());
      expect(parts.filter((p) => p === "origin")).toHaveLength(1);
    });
  });

  test("OPTIONS preflight: 204 with allow headers only for an allowed Origin", () => {
    withCorsEnv(() => {
      for (const origin of [PUBLIC_ORIGIN, EXTRA_ORIGIN]) {
        const res = preflight(corsReq(origin));
        expect(res.status).toBe(204);
        expect(res.headers.get("access-control-allow-origin")).toBe(origin);
        expect(res.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
        expect(res.headers.get("access-control-allow-headers")).toBe(
          "Content-Type, Authorization, MCP-Protocol-Version",
        );
        expect(res.headers.get("access-control-max-age")).toBe("600");
        expect(res.headers.get("vary")).toContain("Origin");
        expect(res.headers.get("access-control-allow-credentials")).toBeNull();
        expect(res.headers.get("access-control-allow-origin")).not.toBe("*");
      }
      for (const req of [corsReq("https://evil.example"), corsReq(undefined)]) {
        const res = preflight(req);
        expect(res.status).toBe(204);
        expect(res.headers.get("vary")).toBe("Origin");
        expect(res.headers.get("access-control-allow-origin")).toBeNull();
        expect(res.headers.get("access-control-allow-methods")).toBeNull();
        expect(res.headers.get("access-control-allow-headers")).toBeNull();
        expect(res.headers.get("access-control-max-age")).toBeNull();
      }
    });
  });

  test("well-known route handlers pass the request through to CORS", async () => {
    const asMeta = await import("../../app/web-next/app/.well-known/oauth-authorization-server/[[...path]]/route.ts");
    const oidc = await import("../../app/web-next/app/.well-known/openid-configuration/[[...path]]/route.ts");
    const prMeta = await import("../../app/web-next/app/.well-known/oauth-protected-resource/[[...path]]/route.ts");
    await withCorsEnvAsync(async () => {
      for (const route of [asMeta, oidc, prMeta]) {
        const getRes = await route.GET(corsReq(EXTRA_ORIGIN), { params: Promise.resolve({}) });
        expect(getRes.headers.get("access-control-allow-origin")).toBe(EXTRA_ORIGIN);
        expect(getRes.headers.get("vary")).toContain("Origin");
        expect(getRes.headers.get("access-control-allow-origin")).not.toBe("*");
        const optRes = await route.OPTIONS(corsReq(EXTRA_ORIGIN));
        expect(optRes.status).toBe(204);
        expect(optRes.headers.get("access-control-allow-origin")).toBe(EXTRA_ORIGIN);
        expect(optRes.headers.get("vary")).toContain("Origin");
        const deniedGet = await route.GET(corsReq("https://evil.example"), { params: Promise.resolve({}) });
        expect(deniedGet.headers.get("access-control-allow-origin")).toBeNull();
        expect(deniedGet.headers.get("vary")).toContain("Origin");
      }
    });
  });
});

// ── 3b. CORS wiring on the real DB-backed OAuth routes ───────────────────

const ROUTE_TEST_DB_PATH = testDataPath("test-web-assessment-residual-cors.sqlite");

describe("public OAuth route handlers wire the CORS allowlist", () => {
  const PUBLIC_ORIGIN = "https://newbiz.example";
  const EXTRA_ORIGIN = "https://chatgpt.com";
  const DENIED_ORIGIN = "https://evil.example";
  let previousEnv: Record<string, string | undefined> = {};
  let registerRoute: typeof import("../../app/web-next/app/api/oauth/register/route.ts");
  let tokenRoute: typeof import("../../app/web-next/app/api/oauth/token/route.ts");
  let revokeRoute: typeof import("../../app/web-next/app/api/oauth/revoke/route.ts");

  const routeReq = (path: string, init: RequestInit = {}, origin?: string) => {
    const headers = new Headers(init.headers);
    if (origin !== undefined) headers.set("origin", origin);
    return new Request(`${PUBLIC_ORIGIN}${path}`, { ...init, headers });
  };

  function expectNoWildcardOrCredentials(res: Response): void {
    expect(res.headers.get("access-control-allow-origin")).not.toBe("*");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  }

  beforeAll(async () => {
    previousEnv = {
      CO_NEWBIZ_DB_PATH: process.env.CO_NEWBIZ_DB_PATH,
      CO_NEWBIZ_PUBLIC_ORIGIN: process.env.CO_NEWBIZ_PUBLIC_ORIGIN,
      CO_NEWBIZ_MCP_ALLOWED_ORIGINS: process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS,
      CO_NEWBIZ_TRUST_PROXY_HEADERS: process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS,
      CO_NEWBIZ_EDGE_SECRET: process.env.CO_NEWBIZ_EDGE_SECRET,
      CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST: process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST,
    };
    process.env.CO_NEWBIZ_DB_PATH = ROUTE_TEST_DB_PATH;
    process.env.CO_NEWBIZ_PUBLIC_ORIGIN = PUBLIC_ORIGIN;
    process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS = EXTRA_ORIGIN;
    delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
    delete process.env.CO_NEWBIZ_EDGE_SECRET;
    delete process.env.CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST;
    for (const s of ["", "-wal", "-shm"]) {
      if (existsSync(ROUTE_TEST_DB_PATH + s)) rmSync(ROUTE_TEST_DB_PATH + s);
    }
    const { resetDb, getDb } = await import("../../db/client.ts");
    const { runMigrations } = await import("../../db/migrate.ts");
    resetDb();
    runMigrations(ROUTE_TEST_DB_PATH);
    getDb(ROUTE_TEST_DB_PATH);
    registerRoute = await import("../../app/web-next/app/api/oauth/register/route.ts");
    tokenRoute = await import("../../app/web-next/app/api/oauth/token/route.ts");
    revokeRoute = await import("../../app/web-next/app/api/oauth/revoke/route.ts");
  });

  afterAll(async () => {
    const { resetDb } = await import("../../db/client.ts");
    resetDb();
    for (const s of ["", "-wal", "-shm"]) {
      if (existsSync(ROUTE_TEST_DB_PATH + s)) rmSync(ROUTE_TEST_DB_PATH + s);
    }
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("OPTIONS on register/token/revoke", async () => {
    const targets = [
      { path: "/api/oauth/register", options: registerRoute.OPTIONS },
      { path: "/api/oauth/token", options: tokenRoute.OPTIONS },
      { path: "/api/oauth/revoke", options: revokeRoute.OPTIONS },
    ];
    for (const { path, options } of targets) {
      const allowed = await options(routeReq(path, { method: "OPTIONS" }, EXTRA_ORIGIN));
      expect(allowed.status).toBe(204);
      expect(allowed.headers.get("access-control-allow-origin")).toBe(EXTRA_ORIGIN);
      expect(allowed.headers.get("vary")).toContain("Origin");
      expect(allowed.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
      expect(allowed.headers.get("access-control-allow-headers")).toContain("MCP-Protocol-Version");
      expect(allowed.headers.get("access-control-max-age")).toBe("600");
      expectNoWildcardOrCredentials(allowed);

      for (const origin of [DENIED_ORIGIN, undefined]) {
        const res = await options(routeReq(path, { method: "OPTIONS" }, origin));
        expect(res.status).toBe(204);
        expect(res.headers.get("access-control-allow-origin")).toBeNull();
        expect(res.headers.get("access-control-allow-methods")).toBeNull();
        expect(res.headers.get("vary")).toContain("Origin");
        expectNoWildcardOrCredentials(res);
      }
    }
  });

  test("POST /api/oauth/revoke echoes only an allowed Origin", async () => {
    for (const origin of [EXTRA_ORIGIN, DENIED_ORIGIN, undefined]) {
      const res = await revokeRoute.POST(
        routeReq(
          "/api/oauth/revoke",
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "token=nope&client_id=nope",
          },
          origin,
        ),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin === EXTRA_ORIGIN ? origin : null);
      expect(res.headers.get("vary")).toContain("Origin");
      expectNoWildcardOrCredentials(res);
    }
  });

  test("POST /api/oauth/token error response echoes only an allowed Origin", async () => {
    for (const origin of [EXTRA_ORIGIN, DENIED_ORIGIN, undefined]) {
      const res = await tokenRoute.POST(
        routeReq(
          "/api/oauth/token",
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "grant_type=client_credentials",
          },
          origin,
        ),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("unsupported_grant_type");
      expect(res.headers.get("access-control-allow-origin")).toBe(origin === EXTRA_ORIGIN ? origin : null);
      expect(res.headers.get("vary")).toContain("Origin");
      expectNoWildcardOrCredentials(res);
    }
  });

  test("POST /api/oauth/register refusal (refuse helper) echoes only an allowed Origin", async () => {
    for (const origin of [EXTRA_ORIGIN, DENIED_ORIGIN, undefined]) {
      const res = await registerRoute.POST(
        routeReq(
          "/api/oauth/register",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify([1, 2]),
          },
          origin,
        ),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string; error_description?: string };
      expect(body.error).toBe("invalid_client_metadata");
      expect(res.headers.get("access-control-allow-origin")).toBe(origin === EXTRA_ORIGIN ? origin : null);
      expect(res.headers.get("vary")).toContain("Origin");
      expectNoWildcardOrCredentials(res);
    }
  });
});

async function withCorsEnvAsync<T>(fn: () => Promise<T>): Promise<T> {
  const prevPublic = process.env.CO_NEWBIZ_PUBLIC_ORIGIN;
  const prevExtra = process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS;
  process.env.CO_NEWBIZ_PUBLIC_ORIGIN = "https://newbiz.example";
  process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS = "https://chatgpt.com, https://client.example/";
  try {
    return await fn();
  } finally {
    if (prevPublic === undefined) delete process.env.CO_NEWBIZ_PUBLIC_ORIGIN;
    else process.env.CO_NEWBIZ_PUBLIC_ORIGIN = prevPublic;
    if (prevExtra === undefined) delete process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS;
    else process.env.CO_NEWBIZ_MCP_ALLOWED_ORIGINS = prevExtra;
  }
}

// ── 4. next.config.ts ────────────────────────────────────────────────────

describe("next.config.ts hardening", () => {
  // Source-text assertions only: importing next.config.ts would pull
  // `next/types/global.d.ts` into the root tsconfig program and alter
  // NodeJS.ProcessEnv.NODE_ENV for unrelated baseline files.
  test("source keeps poweredByHeader: false, images.unoptimized and security headers()", () => {
    const source = readFileSync(join(import.meta.dirname, "..", "..", "app/web-next/next.config.ts"), "utf8");
    expect(source).toMatch(/poweredByHeader:\s*false/);
    expect(source).toMatch(/images:\s*\{\s*unoptimized:\s*true\s*\}/);
    expect(source).toMatch(/securityHeaderRules\(\)/);
  });

  test("security-header baseline is unchanged", () => {
    const headers = securityHeaders(true).map((h) => h.key);
    expect(headers).toEqual([
      "Content-Security-Policy",
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Strict-Transport-Security",
      "Permissions-Policy",
    ]);
  });
});
