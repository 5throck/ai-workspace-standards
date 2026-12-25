// @version 1.0.0
// HTTP side of the optional `Idempotency-Key` header (ADR-0209, design
// 2026-12-09-server-side-idempotency-design D2/D4). Shared by the two POST routes
// that adopt it. Routes call this AFTER authenticate(), the role check and
// visibleProject(), so CSRF, scope, role and membership always run before any
// replay logic.
import {
  IdempotencyKeyReusedError,
  IdempotencyResourceGoneError,
  isValidIdempotencyKey,
} from "../../../db/lib/request-idempotency.ts";
import { fail } from "./envelope.ts";

export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/** `{ key: null }` when the header is absent; a 400 response when it is malformed. */
export function readIdempotencyKey(request: Request): { key: string | null } | { response: Response } {
  const raw = request.headers.get(IDEMPOTENCY_HEADER);
  if (raw === null) return { key: null };
  const key = raw.trim();
  if (!isValidIdempotencyKey(key)) {
    return {
      response: fail(
        400,
        "invalid_idempotency_key",
        "Idempotency-Key must be 16-128 characters of letters, digits, underscore or hyphen.",
      ),
    };
  }
  return { key };
}

/** Maps the typed key errors to their envelope responses; null for any other error. */
export function idempotencyErrorResponse(err: unknown): Response | null {
  if (err instanceof IdempotencyKeyReusedError) {
    return fail(422, "idempotency_key_reused", "This Idempotency-Key was already used with a different request body.", {
      operation: err.operation,
    });
  }
  if (err instanceof IdempotencyResourceGoneError) {
    return fail(
      409,
      "idempotency_resource_gone",
      "The record created by the original request no longer exists; submit again with a new key.",
      {
        operation: err.operation,
      },
    );
  }
  return null;
}
