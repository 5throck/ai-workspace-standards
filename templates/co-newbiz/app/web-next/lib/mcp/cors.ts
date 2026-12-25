// @version 2.0.0
// Public OAuth endpoints (metadata, DCR, token, revoke) carry no cookies and
// no ambient authority — but they must not advertise a wildcard origin
// (FIND-0032). The allowlist is request-aware and derives from
// allowedOrigins(request) (lib/mcp/config.ts): CO_NEWBIZ_PUBLIC_ORIGIN plus
// CO_NEWBIZ_MCP_ALLOWED_ORIGINS, with the same trailing-slash normalization
// as originAllowed(). /oauth/authorize and /api/mcp do NOT use this
// (cookie / their own Origin allowlist).
//
// - Allowed request Origin: echo that exact origin in
//   Access-Control-Allow-Origin.
// - Absent or non-allowlisted Origin: no Access-Control-Allow-Origin (the
//   non-browser client still works; a browser origin is blocked).
// - Every response carries `Vary: Origin` (deduplicated) so a shared cache
//   never mixes variants.
// - Never emit `Access-Control-Allow-Origin: *` or
//   `Access-Control-Allow-Credentials`.
import { allowedOrigins } from "./config.ts";

const ALLOW_METHODS = "GET, POST, OPTIONS";
const ALLOW_HEADERS = "Content-Type, Authorization, MCP-Protocol-Version";
const MAX_AGE = "600";

/** The request's allowed Origin (echoed verbatim), or null when absent/denied. */
function allowedRequestOrigin(request: Request): string | null {
  const raw = request.headers.get("origin");
  if (!raw) return null;
  const normalized = raw.trim().replace(/\/+$/, "");
  // Never echo a wildcard marker, even if misconfigured into the allowlist.
  if (!normalized || normalized === "*") return null;
  // Echo the normalized value that matched allowedOrigins(), never the raw
  // header text (avoids trailing-slash / whitespace mismatch in the browser).
  return allowedOrigins(request).includes(normalized) ? normalized : null;
}

function appendVaryOrigin(headers: Headers): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("Vary", "Origin");
    return;
  }
  const parts = existing
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === "origin")) parts.push("Origin");
  headers.set("Vary", parts.join(", "));
}

export function withCors(res: Response, request: Request): Response {
  appendVaryOrigin(res.headers);
  const origin = allowedRequestOrigin(request);
  if (origin) res.headers.set("Access-Control-Allow-Origin", origin);
  return res;
}

export function preflight(request: Request): Response {
  const headers = new Headers();
  appendVaryOrigin(headers);
  const origin = allowedRequestOrigin(request);
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", ALLOW_METHODS);
    headers.set("Access-Control-Allow-Headers", ALLOW_HEADERS);
    headers.set("Access-Control-Max-Age", MAX_AGE);
  }
  return new Response(null, { status: 204, headers });
}
