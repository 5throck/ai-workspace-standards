/** HTTP utilities: error responses, JSON parsing, client IP resolution. */

export class HttpError extends Error {
  /** Optional machine-readable error code (ADR-0092 Addendum 17 typed errors:
   * attach_requires_docker, attach_full_delete_refused, hub_unavailable, …) — surfaced in
   * the JSON error body by handleRequest so clients can branch on it. */
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

export function jsonResponse(payload: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

/** Responses that carry a one-time credential (temp passwords) must never be cached by a
 * browser or proxy (2026-11-09 review L6). */
export const NO_STORE_HEADERS: Record<string, string> = { "cache-control": "no-store" };

/** 2026-12-19 co-workspace UI design (§Admin-only access): every admin and Atlas
 * response — API, HTML and assets — carries `Cache-Control: no-store` and `Vary: Cookie`
 * so no proxy or browser cache can replay admin data to a different or revoked principal.
 * These two headers ALWAYS win over extras (a base header set like htmlHeaders() carries
 * its own cache-control — the mandate overrides it, never the reverse). */
export function adminResponseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra, "cache-control": "no-store", vary: "Cookie" };
}

/** Wrap an existing response with the admin no-store headers (the admin and Atlas
 * dispatchers apply this so every handler inherits them without per-route boilerplate). */
export function withAdminHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("cache-control", "no-store");
  headers.set("vary", "Cookie");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "request body must be valid JSON");
  }
}

/** Client IP for rate limiting. Untrusted (default): the socket peer, "local" when unknown.
 * trustProxy: the RIGHT-most X-Forwarded-For entry — the hop the trusted proxy appended; the
 * left-most entries are client-supplied and spoofable. Falls back to the peer address. */
export function resolveClientIp(trustProxy: boolean, req: Request, peerIp?: string): string {
  if (trustProxy) {
    const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last;
  }
  return peerIp || "local";
}

/** Whether the session cookie gets `Secure` for this request. true/false force it; "auto"
 * (or unset) is Secure over an https URL, or — only when trustProxy — when the right-most
 * X-Forwarded-Proto entry (the hop the trusted proxy appended) is https. */
export function cookieSecureFor(cfg: { cookieSecure?: boolean | "auto"; trustProxy?: boolean }, req: Request): boolean {
  if (cfg.cookieSecure === true) return true;
  if (cfg.cookieSecure === false) return false;
  if (new URL(req.url).protocol === "https:") return true;
  if (cfg.trustProxy) {
    const parts = (req.headers.get("x-forwarded-proto") ?? "").split(",");
    return (parts[parts.length - 1] ?? "").trim().toLowerCase() === "https";
  }
  return false;
}

/** The single-file app ships without versioned asset URLs — `no-cache` forces revalidation
 * on every load, otherwise browsers heuristically cache the page across redeploys and run
 * stale code for days (the "nothing changed" report of 2026-09-27/28).
 *
 * CSP (2026-10-03 review M2; corrected same day — the first version omitted 'self' from
 * script-src, which blocked the app's own /app-helpers.js module and killed the entire
 * page init: theme toggle, artifacts panel, and the logged-in identity all dead):
 * the app's scripts are INLINE modules (index.html/login.html) plus one same-origin
 * module file, so script-src needs both 'unsafe-inline' and 'self'. The header still
 * blocks external-origin script/connect exfiltration, plugin content, framing, and
 * base-tag hijacking. */
export function htmlHeaders(): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    "content-security-policy":
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  };
}
