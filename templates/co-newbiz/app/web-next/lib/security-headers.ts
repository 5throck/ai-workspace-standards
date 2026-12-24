// @version 1.0.0
// Security response-header baseline applied to every route by next.config.ts
// (T-20261208-006 class 5). Kept as a pure module so a unit test can assert the
// exact header set without importing the Next config wrapper.
//
// CSP notes: the app is a Next.js App Router build that emits inline bootstrap
// scripts; without a per-request nonce (which needs middleware and a dynamic
// render) a strict `script-src 'self'` would break hydration. The production
// baseline therefore allows `'unsafe-inline'` for scripts/styles but keeps the
// high-value directives locked: `frame-ancestors 'none'` (clickjacking),
// `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`. Development adds
// `'unsafe-eval'` because the Turbopack dev runtime evaluates modules.
//
// HSTS is emitted on every response; browsers honour it only over HTTPS. The
// production origin reaches users through the Cloudflare tunnel
// (https://newbiz.example.org), so the public origin is HTTPS.

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
].join("; ");

/** Development-only variant: Turbopack's dev runtime needs eval. */
export const DEV_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.replace(
  "script-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
);

export interface HeaderRule {
  key: string;
  value: string;
}

/**
 * Baseline for every route. `frame-ancestors` is also carried by CSP; the
 * X-Frame-Options header stays for older agents that do not read CSP.
 */
export function securityHeaders(isProduction: boolean): HeaderRule[] {
  return [
    { key: "Content-Security-Policy", value: isProduction ? CONTENT_SECURITY_POLICY : DEV_CONTENT_SECURITY_POLICY },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}

/** The rule set next.config.ts registers for `/:path*`. */
export function securityHeaderRules(): Array<{ source: string; headers: HeaderRule[] }> {
  return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV === "production") }];
}

/**
 * Set the baseline on an already-built Response. Used by middleware (all
 * responses, including error responses `headers()` does not reach — T-20261208-007
 * item 3) and by the route-handler error envelope (`fail()`), so a 4xx and a
 * 5xx both carry the header set.
 */
export function applySecurityHeaders<T extends Response>(
  response: T,
  isProduction: boolean = process.env.NODE_ENV === "production",
): T {
  for (const { key, value } of securityHeaders(isProduction)) response.headers.set(key, value);
  return response;
}
