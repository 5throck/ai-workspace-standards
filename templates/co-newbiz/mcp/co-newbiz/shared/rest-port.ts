// @version 1.3.0
/**
 * RestPort — the transport-neutral seam between MCP tool handlers and the
 * co-newbiz REST API (ADR-0154 §1, design 2026-10-08-wave-m-mcp-parity §3.1).
 *
 * Two implementations exist and both run the SAME route handler code:
 *  - HttpRestPort (shared/rest-client.ts): stdio, bearer personal token.
 *  - InProcessRestPort (app/web-next/lib/mcp/in-process-port.ts): /api/mcp,
 *    invokes the Next.js route handlers directly as the delegated principal.
 *
 * Tool handlers only ever see this interface, so no business validation can
 * live in a tool (ADR-0011): permission checks, audit, and MNPI exclusion
 * stay at the REST layer.
 *
 * v1.3.0 (ADR-0230, design 2026-12-16-llm-output-locale §4.1): optional
 * per-request options carry the caller's `locale` tool argument. Both ports
 * send it as the route's explicit `locale` query parameter (and keep the
 * Accept-Language header for compatibility), so an explicit MCP locale
 * outranks the caller's stored profile preference; no new route exists.
 */
import type { Envelope } from "./rest-client.ts";

export const LOCALE_ARG_DESCRIPTION =
  "Optional BCP-47 output locale (e.g. en, ko); overrides the stored profile preference for this request.";

export interface RestRequestOptions {
  /** Optional explicit output locale (query parameter; profile is used when absent). */
  locale?: string;
  /** Optional abort signal (MCP request cancellation or async job cancel). */
  signal?: AbortSignal;
}

export interface RestPort {
  get<T = unknown>(path: string, opts?: RestRequestOptions): Promise<Envelope<T>>;
  post<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>>;
  put<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>>;
  patch<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>>;
  delete<T = unknown>(path: string, opts?: RestRequestOptions): Promise<Envelope<T>>;
}

/** Wraps a port so every call carries the locale tool argument unless the
 * tool already supplied an explicit one. Used by callTool so both route tools
 * and hand-written tools honour the shared `locale` argument uniformly. */
export function withLocale(port: RestPort, locale: string): RestPort {
  const merge = (opts?: RestRequestOptions): RestRequestOptions => ({
    ...(opts ?? {}),
    locale: opts?.locale ?? locale,
  });
  return wrapPort(port, merge);
}

/** Wraps a port so every call carries the request/job abort signal unless a tool supplied one. */
export function withSignal(port: RestPort, signal: AbortSignal): RestPort {
  const merge = (opts?: RestRequestOptions): RestRequestOptions => ({
    ...(opts ?? {}),
    signal: opts?.signal ?? signal,
  });
  return wrapPort(port, merge);
}

function wrapPort(port: RestPort, merge: (opts?: RestRequestOptions) => RestRequestOptions): RestPort {
  return {
    get: (path, opts) => port.get(path, merge(opts)),
    post: (path, body, opts) => port.post(path, body, merge(opts)),
    put: (path, body, opts) => port.put(path, body, merge(opts)),
    patch: (path, body, opts) => port.patch(path, body, merge(opts)),
    delete: (path, opts) => port.delete(path, merge(opts)),
  };
}
