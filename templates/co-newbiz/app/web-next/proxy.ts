// @version 1.0.0
// Proxy (formerly middleware; Next 16 proxy.ts convention) — T-20261208-007 items 2 and 3.
//
// item 2: reject a malformed percent-encoding before route matching decodes a
//   dynamic segment. Without this the decode throws below the handler and the
//   caller gets a 5xx (measured: `/api/share/%E0%A4%A` and `/wiki/%E0%A4%A`
//   both returned 500 from the production container).
//
// item 3: put the security-header baseline on *every* response, including the
//   400 above and any later 5xx. `next.config.ts` `headers()` applies to normal
//   routed responses but not to error responses generated outside that
//   pipeline (measured: the production 500 above carried no CSP/nosniff/HSTS).
//   Next copies proxy response headers onto the underlying response
//   before routing continues, so they survive a handler or router error too.
//   The baseline is duplicated on route-handler error envelopes in
//   lib/envelope.ts as a belt-and-suspenders for direct handler invocation.
// item 4 (design 2026-12-18-web-assessment-residual-remediation §1/§3):
//   - block the framework image optimizer `/_next/image` with a 404 envelope
//     before pass-through so a request can never reach Next's optimizer
//     (backslash-URL allowlist bypass, FIND-0031);
//   - apply the public page sliding-window limiter
//     (lib/public-traffic-guard.ts) to non-API document/page requests so an
//     unbounded public SSR burst returns 429 with Retry-After (FIND-0015).
import { NextResponse, type NextRequest } from "next/server";
import { hasMalformedPercentEncoding } from "./lib/request-path.ts";
import { securityHeaders, type HeaderRule } from "./lib/security-headers.ts";
import { checkPublicPageTraffic, isPublicPageRequest } from "./lib/public-traffic-guard.ts";

const BASELINE: HeaderRule[] = securityHeaders(process.env.NODE_ENV === "production");

function withBaseline(response: Response): Response {
  for (const { key, value } of BASELINE) response.headers.set(key, value);
  return response;
}

function isImageEndpoint(pathname: string): boolean {
  // Next's own image handler matches by prefix (next-server `/_next/image`),
  // so block every path starting with `/_next/image` (e.g. `/_next/imageX`,
  // `/_next/image%2F...`), not only the exact route.
  return pathname.startsWith("/_next/image");
}

// Next's server adapter invokes this entrypoint as `handler(request, event)`
// (next/dist/server/web/adapter.js). Keep the exported entrypoint
// single-parameter so an adapter-injected second argument can never be
// mistaken for the limiter clock.
export function proxy(request: NextRequest): Response {
  return proxyAt(request, Date.now());
}

/** Deterministic-clock variant for tests (production `proxy` supplies Date.now()). */
export function proxyAt(request: NextRequest, now: number): Response {
  const pathname = request.nextUrl.pathname;
  if (hasMalformedPercentEncoding(pathname)) {
    return withBaseline(
      NextResponse.json(
        {
          data: null,
          meta: {},
          error: {
            code: "invalid_path",
            message: "Malformed percent-encoding in the request path.",
          },
        },
        { status: 400 },
      ),
    );
  }
  if (isImageEndpoint(pathname)) {
    return withBaseline(
      NextResponse.json(
        {
          data: null,
          meta: {},
          error: {
            code: "not_found",
            message: "The image optimizer endpoint is disabled.",
          },
        },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
  if (isPublicPageRequest(pathname, request.method)) {
    const decision = checkPublicPageTraffic(request, now);
    if (!decision.allowed) {
      return withBaseline(
        NextResponse.json(
          {
            data: null,
            meta: {},
            error: {
              code: "rate_limited",
              message: "Too many requests — try again later.",
            },
          },
          {
            status: 429,
            headers: {
              "Cache-Control": "no-store",
              "Retry-After": String(decision.retryAfterSeconds),
            },
          },
        ),
      );
    }
  }
  // Headers set on the pass-through response are applied to the final response
  // by the router, including one produced by a later thrown error.
  return withBaseline(NextResponse.next());
}

export const config = {
  // Every application path. Static assets and the favicon are excluded so the
  // header work stays off the hot asset path; `_next/image` is deliberately NOT
  // excluded so the proxy can block it before Next's optimizer sees it.
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
