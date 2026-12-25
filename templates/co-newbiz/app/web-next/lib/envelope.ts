// Phase 2 port of app/server/envelope.ts (ADR-0069/0070) — same
// { data, meta, error } contract, NextResponse instead of Hono's c.json.
// Kept as a near-literal port rather than a rewrite: the MCP layer and any
// future web client consume this exact shape, and re-deriving it would risk
// a silent drift from docs/architecture/api-spec.md §9.

import { NextResponse } from "next/server";
import { applySecurityHeaders } from "./security-headers.ts";

export type EnvelopeStatus =
  | 200
  | 201
  | 202
  | 400
  | 401
  | 403
  | 404
  | 408
  | 409
  | 410
  | 413
  | 422
  | 423
  | 429
  | 500
  | 503;

export interface ErrorBody {
  code: string;
  message: string;
  /** Present on 410 "moved" responses: the stage that now owns the edit surface. */
  editAt?: string;
  /** Optional machine-readable detail (ADR-0186: rationale reason code, ladder blocker). Additive; clients may ignore it. */
  details?: Record<string, unknown>;
}

export function ok<T>(data: T, status: EnvelopeStatus = 200, meta: Record<string, unknown> = {}) {
  return NextResponse.json({ data, meta: { as_of: new Date().toISOString(), ...meta }, error: null }, { status });
}

export interface Provenance {
  [key: string]: string | undefined;
  assumption_key?: string;
  source?: string;
  anchor_ref?: string;
  run_id?: string;
}

export function provenance(fields: { [K in keyof Provenance]: string | null | undefined }): Provenance {
  const out: Provenance = {};
  for (const [key, value] of Object.entries(fields) as [keyof Provenance, string | null | undefined][]) {
    if (typeof value === "string" && value.trim() !== "") out[key] = value;
  }
  return out;
}

export function fail(status: EnvelopeStatus, code: string, message: string, details?: Record<string, unknown>) {
  // Error responses bypass next.config.ts `headers()` (T-20261208-007 item 3);
  // set the baseline here too, so an API 4xx/5xx invoked directly (tests, MCP
  // in-process relay) carries it even without the middleware in the path.
  return applySecurityHeaders(
    NextResponse.json(
      {
        data: null,
        meta: { as_of: new Date().toISOString() },
        error: (details ? { code, message, details } : { code, message }) satisfies ErrorBody,
      },
      { status },
    ),
  );
}

/** 410 for an edit surface that moved (ADR-0171): the body names the stage that owns it now. */
export function moved(message: string, editAt: string) {
  return NextResponse.json(
    {
      data: null,
      meta: { as_of: new Date().toISOString() },
      error: { code: "moved", message, editAt } satisfies ErrorBody,
    },
    { status: 410 },
  );
}

export const unauthorized = (code: string, message: string) => fail(401, code, message);
export const forbidden = (code: string, message: string) => fail(403, code, message);
export const notFound = (message = "Not found.") => fail(404, "not_found", message);
export const badRequest = (code: string, message: string) => fail(400, code, message);
export const unprocessable = (code: string, message: string) => fail(422, code, message);

/** SQLite "no such table/column" from a pending migration -> 503 migration_pending; null for any other error. */
export function migrationPendingResponse(e: unknown) {
  const msg = e instanceof Error ? e.message : "";
  if (!/no such (table|column)/i.test(msg)) return null;
  return fail(503, "migration_pending", "Restart the server to apply pending migrations");
}
