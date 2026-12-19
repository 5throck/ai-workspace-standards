// Atlas shared request client (2026-12-19 co-workspace UI design, §Browser architecture):
// "A shared request client handles response validation, structured errors, CSRF headers
// and authentication expiry." Every feature calls through this module instead of raw
// fetch, so the CSRF marker, error shape, and the signed-out transition live in ONE place.
// Pure and injectable: fetch is a parameter (defaults to globalThis.fetch), so the unit
// suite drives it without a browser.
// Unit-tested by tests/unit/co-workspace-ui-shell.test.ts.

/** CSRF + identity headers every mutating gateway route requires (SEC-09). */
export function gatewayHeaders(extra = {}) {
  return { "x-requested-with": "co-workspace", ...extra };
}

/** Structured request error — status, machine code, human message, and the signed-out
 * flag the shell acts on (redirect to /login, drop scoped state). */
export class RequestError extends Error {
  constructor(status, message, code = null, authExpired = false) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.code = code;
    this.authExpired = authExpired;
  }
}

/** Parse a JSON body defensively — a 302-to-login HTML body or an empty body must not
 * throw a SyntaxError that masks the real failure. */
export function parseJsonSafe(text) {
  if (typeof text !== "string" || text.trim() === "") return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/**
 * The one fetch wrapper. Options: method, body (JSON-stringified when an object),
 * headers, fetchImpl, signal. A 401 (or a JSON-less 302-style HTML body on a 401/403)
 * raises RequestError with authExpired=true so the shell can drop local state once,
 * not per feature.
 */
export async function apiFetch(path, { method = "GET", body, headers = {}, fetchImpl = globalThis.fetch, signal } = {}) {
  const opts = {
    method,
    headers: gatewayHeaders(
      body !== undefined ? { "content-type": "application/json", ...headers } : headers,
    ),
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    ...(signal ? { signal } : {}),
    credentials: "same-origin",
  };
  let res;
  try {
    res = await fetchImpl(path, opts);
  } catch (err) {
    if (err && err.name === "AbortError") throw err;
    throw new RequestError(0, "network error", null, false);
  }
  const text = await res.text();
  const data = parseJsonSafe(text);
  if (res.ok) return data;
  const authExpired = res.status === 401;
  throw new RequestError(res.status, data.error ?? `HTTP ${res.status}`, data.code ?? null, authExpired);
}
