// API error code → localized text resolution (design 2026-10-23-i18n-ui-adoption §3.5).
//
// The wire contract stays `{code, message}` (ADR-0109): `code` is the stable
// key, the server `message` is English developer-facing prose. Localized
// user-facing text comes from the `errors.codes.<code>` catalog keys resolved
// on the client in the active locale.
//
// lib/api.ts throws ApiError outside the React tree, so it cannot call
// next-intl hooks. The translator is captured from the React tree once at
// provider mount (ApiErrorBridge in components/ui.tsx) into this
// module-scoped registry; every later throw resolves through it.
//
// Resolution order for an envelope error:
//   1. `errors.codes.<code>` in the active locale (when the key exists)
//   2. the raw server message (English after T4 normalization)
// Client-safe: no React/next-intl imports here — only the registry contract.

export function apiErrorKey(code: string): string {
  return `errors.codes.${code}`;
}

/** ICU 값으로 쓸 수 있는 것만 남긴다(중첩 객체는 next-intl이 읽지 못한다). */
export type ApiErrorValues = Record<string, string | number>;

function toValues(details: Record<string, unknown> | undefined): ApiErrorValues | undefined {
  if (!details) return undefined;
  const out: ApiErrorValues = {};
  for (const [k, v] of Object.entries(details)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

type ApiErrorTranslator = (code: string, values?: ApiErrorValues) => string | null;

let translator: ApiErrorTranslator | null = null;

/** Installed by ApiErrorBridge on mount; `null` (SSR, tests) = raw message passthrough. */
export function setApiErrorTranslator(fn: ApiErrorTranslator | null): void {
  translator = fn;
}

/**
 * Resolve a user-facing text for an envelope error `{code, message}`.
 * `details` feeds ICU interpolation — a catalog code may name the server-provided
 * fact (`propagation_item_closed` → "already {state}"), and the wire envelope
 * already carries it in `error.details`.
 */
export function resolveApiErrorText(code: string, fallback: string, details?: Record<string, unknown>): string {
  const hit = translator ? translator(code, toValues(details)) : null;
  // A generic code such as `invalid_request` must not hide the specific
  // server detail that names the offending field (same rule as the scorecard
  // helper): append it in parentheses when the catalog text is generic.
  if (hit && code === "invalid_request" && fallback.trim() && !hit.includes(fallback.trim())) {
    return `${hit} (${fallback.trim()})`;
  }
  return hit ?? fallback;
}
