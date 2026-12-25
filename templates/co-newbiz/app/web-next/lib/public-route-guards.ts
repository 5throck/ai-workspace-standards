// @version 1.0.0
// Request-size, concurrency and read-timeout ceilings for public
// (unauthenticated) Route Handlers — T-20261208-006 class 3.
//
// Next.js does not bound Route Handler request bodies the way it bounds
// Server Action bodies, so each public handler opts in explicitly here:
//   - declared Content-Length is rejected before any body is read (413);
//   - the body read is raced against a read timeout (408) — but see the
//     reachability note below: the 408 only bounds a body the runtime has
//     already handed to the handler, it does not bound a stalled upload;
//   - the materialized body is byte-capped (413) for chunked uploads that
//     omit Content-Length;
//   - concurrent requests per trusted identity (and globally) are capped, so
//     one caller cannot exhaust the worker with parallel expensive requests.
//
// All ceilings fail 4xx — never 5xx — and the helpers return a typed result so
// a route composes its envelope instead of throwing.

export const DEFAULT_JSON_BODY_LIMIT_BYTES = 64 * 1024;
export const DEFAULT_READ_TIMEOUT_MS = 5_000;
export const MAX_CONCURRENT_PER_IDENTITY = 8;
export const MAX_CONCURRENT_GLOBAL = 200;
export const MAX_TRACKED_IDENTITIES = 10_000;

export type BodyReadResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 408 | 413; code: string; message: string };

/** Race a promise against a timeout; clears the timer on either settle. */
export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("request_read_timeout")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Read and JSON-parse a request body within the ceilings. The body is read as
 * text first (so a declared/actual size can be enforced before parsing), and
 * parse errors become 400 rather than an unhandled exception.
 */
export async function readJsonBodyWithinLimits(
  request: Request,
  opts: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<BodyReadResult> {
  const maxBytes = opts.maxBytes ?? DEFAULT_JSON_BODY_LIMIT_BYTES;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_READ_TIMEOUT_MS;

  const declared = request.headers.get("content-length");
  if (declared && Number.isFinite(Number(declared)) && Number(declared) > maxBytes) {
    return { ok: false, status: 413, code: "payload_too_large", message: "Request body is too large." };
  }

  let text: string;
  try {
    text = await withTimeout(request.text(), timeoutMs);
  } catch (error) {
    if (error instanceof Error && error.message === "request_read_timeout") {
      return { ok: false, status: 408, code: "request_timeout", message: "Request body read timed out." };
    }
    return { ok: false, status: 400, code: "invalid_request", message: "Request body could not be read." };
  }

  if (byteLength(text) > maxBytes) {
    return { ok: false, status: 413, code: "payload_too_large", message: "Request body is too large." };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, code: "invalid_json", message: "JSON body required." };
  }
}

// ── Concurrency ceiling ──────────────────────────────────────────────────

const inFlight = new Map<string, number>();
let inFlightTotal = 0;

function bucketKey(scope: string, identity: string): string {
  return `${scope}:${identity}`;
}

/**
 * Try to reserve a concurrency slot for `identity` in `scope`. Returns a
 * release function, or null when the per-identity or global ceiling is hit.
 * The map is bounded: past MAX_TRACKED_IDENTITIES new keys share one bucket.
 */
export function tryAcquireSlot(
  scope: string,
  identity: string,
  opts: { perIdentity?: number; global?: number } = {},
): (() => void) | null {
  const perIdentity = opts.perIdentity ?? MAX_CONCURRENT_PER_IDENTITY;
  const globalMax = opts.global ?? MAX_CONCURRENT_GLOBAL;
  if (inFlightTotal >= globalMax) return null;

  let key = bucketKey(scope, identity);
  if (!inFlight.has(key) && inFlight.size >= MAX_TRACKED_IDENTITIES) key = bucketKey(scope, "__overflow__");
  const current = inFlight.get(key) ?? 0;
  if (current >= perIdentity) return null;

  inFlight.set(key, current + 1);
  inFlightTotal += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (inFlight.get(key) ?? 1) - 1;
    if (next <= 0) inFlight.delete(key);
    else inFlight.set(key, next);
    inFlightTotal = Math.max(0, inFlightTotal - 1);
  };
}

/** Test-only reset so concurrency assertions do not leak across suites. */
export function resetRouteGuardsForTest(): void {
  inFlight.clear();
  inFlightTotal = 0;
}
